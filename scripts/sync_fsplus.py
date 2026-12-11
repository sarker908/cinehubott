#!/usr/bin/env python3
"""Build a periodically refreshed FS Plus media index for CineHub.

Uses only Python's standard library so it runs on GitHub-hosted runners.
The crawler only follows directories under the Movies and TV/Shows roots.
"""
from __future__ import annotations

import json
import re
import sys
import time
import subprocess
from concurrent.futures import ThreadPoolExecutor, as_completed
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, unquote
from urllib.request import Request, urlopen
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://fs.plus.net.bd/"
HOST = urlsplit(BASE).netloc.lower()
VIDEO_EXTENSIONS = {".mp4", ".mkv", ".m4v", ".webm", ".avi", ".mov", ".ts"}
MEDIA_ROOTS = {"movies", "shows", "tv-series", "tvshows", "series", "tv"}
MAX_PAGES = 60000
MAX_FILES = 60000
PUBLISH_EVERY_FILES = 100
WORKERS = 8
TIMEOUT = 25
USER_AGENT = "CineHub-FSPlus-Indexer/1.0 (+https://github.com/sarker908/cinehubott)"

class LinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
    def handle_starttag(self, tag, attrs):
        if tag.lower() == "a":
            href = dict(attrs).get("href")
            if href:
                self.links.append(href)

def fetch_directory(url):
    req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,*/*"})
    with urlopen(req, timeout=TIMEOUT) as response:
        final_url = response.geturl()
        content_type = response.headers.get("Content-Type", "")
        if "text/html" not in content_type.lower():
            raise RuntimeError("Directory response was not HTML")
        raw = response.read(8 * 1024 * 1024)
    parser = LinkParser()
    parser.feed(raw.decode("utf-8", errors="replace"))
    return final_url, parser.links

def clean_url(current, href):
    href = href.strip()
    if not href or href.startswith(("#", "javascript:", "mailto:")):
        return None
    target = urljoin(current, href)
    parts = urlsplit(target)
    if parts.scheme not in ("http", "https") or parts.netloc.lower() != HOST:
        return None
    if "/_h5ai/" in parts.path:
        return None
    return target.split("?", 1)[0].split("#", 1)[0]

def title_from_filename(filename):
    stem = re.sub(r"\.[^.]+$", "", filename)
    stem = re.sub(r"^\s*\(\d+\)\s*", "", stem)
    stem = re.sub(r"\[[^\]]*(?:480p|720p|1080p|2160p|4k|bluray|web.?dl)[^\]]*\]", " ", stem, flags=re.I)
    stem = re.sub(r"\b(480p|720p|1080p|2160p|4k|8k|web.?dl|webrip|bluray|brrip|hdrip|hdtv|x264|x265|hevc|h264|h265|aac|dts|proper|repack)\b", " ", stem, flags=re.I)
    year_match = re.search(r"\b(19\d{2}|20\d{2})\b", stem)
    year = int(year_match.group(1)) if year_match else None
    if year_match:
        stem = stem[:year_match.start()] + " " + stem[year_match.end():]
    stem = re.sub(r"[._]+", " ", stem)
    stem = re.sub(r"\s+", " ", stem).strip(" -_.()[]")
    return stem, year

def parse_episode(relative_parts, filename):
    full = "/".join(relative_parts + [filename])
    match = re.search(r"(?i)\bS(\d{1,2})[ ._-]*E(\d{1,3})\b", full)
    season = episode = None
    if match:
        season, episode = int(match.group(1)), int(match.group(2))
    else:
        season_match = re.search(r"(?i)\bSeason[ ._-]*(\d{1,2})\b", full)
        ep_match = re.search(r"(?i)\b(?:Episode|Ep)[ ._-]*(\d{1,3})\b", filename)
        if season_match and ep_match:
            season, episode = int(season_match.group(1)), int(ep_match.group(1))
    if season is None or episode is None:
        return None
    season_folder_index = next((i for i, part in enumerate(relative_parts)
                                if re.search(r"(?i)\bSeason[ ._-]*\d{1,2}\b", part)), None)
    if season_folder_index is not None and season_folder_index > 0:
        show_name = relative_parts[season_folder_index - 1]
    elif len(relative_parts) >= 2:
        show_name = relative_parts[-1]
    elif relative_parts:
        show_name = relative_parts[0]
    else:
        show_name = title_from_filename(filename)[0]
    show_name = re.sub(r"(?i)[ ._-]*S\d{1,2}$", "", show_name).strip(" -_.")
    show_name = re.sub(r"(?i)[ ._-]*Season[ ._-]*\d+$", "", show_name).strip(" -_.")
    episode_title, _ = title_from_filename(filename)
    episode_title = re.sub(r"(?i)\bS\d{1,2}[ ._-]*E\d{1,3}\b", "", episode_title).strip(" -_.")
    return {"show": show_name, "season": season, "episode": episode, "episodeTitle": episode_title}


def unique(items, key):
    seen, result = set(), []
    for item in items:
        marker = item[key]
        if marker not in seen:
            seen.add(marker)
            result.append(item)
    return result

def main():
    start = time.time()
    root_final, root_links = fetch_directory(BASE)
    roots = []
    allowed_categories = {
        "movies": {"english", "hindi"},
        "shows": {"tv-shows", "indian-web-series"},
    }
    for href in root_links:
        parent_url = clean_url(root_final, href)
        if not parent_url or not urlsplit(parent_url).path.endswith("/"):
            continue
        parent_path = unquote(urlsplit(parent_url).path).strip("/")
        media_kind = parent_path.split("/", 1)[0].lower() if parent_path else ""
        if media_kind not in allowed_categories:
            continue
        _, category_links = fetch_directory(parent_url)
        for category_href in category_links:
            category_url = clean_url(parent_url, category_href)
            if not category_url or not urlsplit(category_url).path.endswith("/"):
                continue
            category_path = unquote(urlsplit(category_url).path).strip("/")
            category_name = category_path.rsplit("/", 1)[-1].lower()
            if category_name in allowed_categories[media_kind]:
                roots.append((category_url, media_kind))
    if not roots:
        raise RuntimeError("Could not discover the selected English/Hindi movie and series folders")

    queue = [(url, kind, urlsplit(url).path) for url, kind in roots]
    visited = set()
    movie_files = []
    episode_files = []
    errors = []
    last_published_count = 0

    index_path = Path("data/fsplus.json")
    try:
        previous_manifest = json.loads(index_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        previous_manifest = {}
    previous_movies = [
        item for item in previous_manifest.get("movies", [])
        if unquote(urlsplit(item.get("url", "")).path).lower().startswith(
            ("/movies/english/", "/movies/hindi/")
        )
    ]
    previous_episodes = [
        item for item in previous_manifest.get("episodes", [])
        if unquote(urlsplit(item.get("url", "")).path).lower().startswith(
            ("/shows/tv-shows/", "/shows/indian-web-series/")
        )
    ]

    def publish_manifest(status, keep_previous=False):
        movies = unique((previous_movies if keep_previous else []) + movie_files, "url")
        episodes = unique((previous_episodes if keep_previous else []) + episode_files, "url")
        manifest = {
            "schemaVersion": 1,
            "updatedAt": datetime.now(timezone.utc).isoformat(),
            "scanStatus": status,
            "source": BASE,
            "stats": {
                "directoriesScanned": len(visited),
                "movieFiles": len(movies),
                "episodeFiles": len(episodes),
                "errors": len(errors),
                "durationSeconds": round(time.time() - start, 1),
            },
            "scanProgress": {
                "directoriesScanned": len(visited),
                "newMovieFiles": len(unique(movie_files, "url")),
                "newEpisodeFiles": len(unique(episode_files, "url")),
            },
            "movies": movies,
            "episodes": episodes,
            "scanErrors": errors[:100],
        }
        index_path.parent.mkdir(parents=True, exist_ok=True)
        index_path.write_text(
            json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )
        subprocess.run(["git", "add", "data/fsplus.json"], check=True)
        changed = subprocess.run(["git", "diff", "--cached", "--quiet"])
        if changed.returncode == 0:
            return
        subprocess.run(["git", "config", "user.name", "github-actions[bot]"], check=True)
        subprocess.run(
            ["git", "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"],
            check=True,
        )
        subprocess.run(["git", "commit", "-m", f"chore: publish FS Plus scan {status} batch"], check=True)
        subprocess.run(["git", "push", "origin", "HEAD:main"], check=True)

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        while queue and len(visited) < MAX_PAGES and len(movie_files) + len(episode_files) < MAX_FILES:
            batch = []
            while queue and len(batch) < WORKERS:
                url, kind, root_path = queue.pop(0)
                if url not in visited:
                    visited.add(url)
                    batch.append((url, kind, root_path))
            futures = {pool.submit(fetch_directory, url): (url, kind, root_path) for url, kind, root_path in batch}
            discovered_dirs = []
            for future in as_completed(futures):
                requested, kind, root_path = futures[future]
                try:
                    final_url, links = future.result()
                    parent_path = unquote(urlsplit(final_url).path)
                    for href in links:
                        target = clean_url(final_url, href)
                        if not target:
                            continue
                        parts = urlsplit(target)
                        decoded_path = unquote(parts.path)
                        if not parts.path.startswith(root_path):
                            continue
                        ext = Path(decoded_path).suffix.lower()
                        if ext in VIDEO_EXTENSIONS:
                            filename = decoded_path.rstrip("/").split("/")[-1]
                            if kind == "movies":
                                title, year = title_from_filename(filename)
                                if title:
                                    movie_files.append({
                                        "title": title, "year": year,
                                        "filename": filename, "url": target,
                                        "path": decoded_path
                                    })
                            else:
                                relative = [p for p in decoded_path.split("/") if p]
                                root_name = next((i for i,p in enumerate(relative) if p.lower() in MEDIA_ROOTS), -1)
                                relative = relative[root_name + 1:] if root_name >= 0 else relative[:-1]
                                parsed = parse_episode(relative[:-1], filename)
                                if parsed:
                                    episode_files.append({
                                        **parsed, "filename": filename,
                                        "url": target, "path": decoded_path
                                    })
                        elif parts.path.endswith("/") and target not in visited:
                            discovered_dirs.append((target, kind, root_path))
                except Exception as exc:
                    errors.append({"url": requested, "error": str(exc)[:240]})
            # Stable deduplication and keep the crawler from queuing the same folder twice.
            for item in discovered_dirs:
                if item[0] not in visited and all(existing[0] != item[0] for existing in queue):
                    queue.append(item)

            discovered_count = len(unique(movie_files, "url")) + len(unique(episode_files, "url"))
            if discovered_count - last_published_count >= PUBLISH_EVERY_FILES:
                publish_manifest("running", keep_previous=True)
                last_published_count = discovered_count

    if not movie_files and not episode_files:
        raise RuntimeError("FS Plus scan returned no media files; preserving the previous index")
    if queue or len(visited) >= MAX_PAGES:
        raise RuntimeError("FS Plus scan reached its directory limit; preserving the previous index")
    if len(visited) and len(errors) / len(visited) > 0.15:
        raise RuntimeError("Too many FS Plus directory errors; preserving the previous index")

    publish_manifest("completed", keep_previous=False)
    manifest = json.loads(index_path.read_text(encoding="utf-8"))
    print(json.dumps(manifest["stats"], indent=2))
    if len(visited) >= MAX_PAGES:
        print("Warning: directory scan reached MAX_PAGES", file=sys.stderr)

if __name__ == "__main__":
    main()
