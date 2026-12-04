/* CineHub Direct Streaming
 * Stremio-compatible addon discovery for direct HTTP media streams.
 * Torrent-only entries are intentionally ignored because the browser player
 * cannot fetch BitTorrent peers directly.
 */
(function (global) {
    'use strict';

    const STORAGE_KEY = 'ch_direct_addons_v1';
    const BUILT_IN_ADDONS = [{
        name: 'PenguPlay',
        manifestUrl: 'https://pengu.uk/%7B%22auth_token%22%3A%222W_OdIOwszBMoONoyc8Zmntc2XxT9-dVdow394564yc%22%7D/manifest.json',
        enabled: true,
        builtIn: true,
        description: 'Built-in movie and series streams from PenguPlay.'
    }, {
        name: 'NoTorrent',
        manifestUrl: 'https://addon.notorrent2.workers.dev/manifest.json',
        enabled: true,
        builtIn: true,
        description: 'Built-in direct HTTP movie and series streams from NoTorrent.'
    }, {
        name: 'AcuAnime',
        manifestUrl: 'https://acuanime.pages.dev/c/qualities=1080p,720p|dub=1|sort=dub_first/manifest.json',
        enabled: true,
        builtIn: true,
        description: 'Built-in dubbed anime streams, prioritizing 1080p and 720p sources.'
    }];
    const REMOVED_ADDON_URLS = [
        'https://muvibox.znzcloud.my.id/manifest.json',
        'https://pipe.boringways.workers.dev/manifest.json',
        'https://showbox.codiv.dpdns.org/manifest.json'
    ];
    const LEGACY_BUILT_IN_URLS = [
        'https://hdhub.thevolecitor.qzz.io/eyJ0b3Jib3giOiJ1bnNldCIsInF1YWxpdGllcyI6IjIxNjBwLDEwODBwLDcyMHAsNDgwcCIsInNvcnQiOiJkZXNjIiwiY2F0YWxvZ3MiOiJmZWF0dXJlZCxwb3B1bGFyIn0/manifest.json'
    ];
    const cache = new Map();

    function readAddons() {
        try {
            const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
            const saved = (Array.isArray(value) ? value : [])
                .filter(item => item && !LEGACY_BUILT_IN_URLS.includes(item.manifestUrl) && !REMOVED_ADDON_URLS.includes(item.manifestUrl));
            return BUILT_IN_ADDONS.map(builtin => {
                const stored = saved.find(item => item.manifestUrl === builtin.manifestUrl);
                return { ...builtin, enabled: stored ? stored.enabled !== false : builtin.enabled !== false };
            }).concat(saved.filter(item => !BUILT_IN_ADDONS.some(b => b.manifestUrl === item.manifestUrl)));
        } catch (_) {
            return BUILT_IN_ADDONS.map(addon => ({ ...addon }));
        }
    }

    function writeAddons(addons) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(addons.map(({ description, builtIn, ...item }) => item)));
    }

    function cleanManifestUrl(value) {
        const url = new URL(String(value || '').trim());
        if (!['http:', 'https:'].includes(url.protocol)) {
            throw new Error('Only HTTP or HTTPS manifest URLs are supported.');
        }
        return url.href.replace(/\/+$/, '');
    }

    function addonBase(manifestUrl) {
        return cleanManifestUrl(manifestUrl).replace(/\/manifest\.json(?:\?.*)?$/i, '');
    }

    async function fetchJson(url, signal) {
        const response = await fetch(url, { headers: { Accept: 'application/json' }, signal });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
    }

    async function fetchManifest(manifestUrl, force, signal) {
        const url = cleanManifestUrl(manifestUrl);
        if (!force && cache.has(url)) return cache.get(url);
        const manifest = await fetchJson(url, signal);
        if (!manifest || !manifest.id || !Array.isArray(manifest.resources)) {
            throw new Error('This does not look like a valid Stremio addon manifest.');
        }
        cache.set(url, manifest);
        return manifest;
    }

    function supports(manifest, type) {
        const types = Array.isArray(manifest.types) ? manifest.types : [];
        const resources = Array.isArray(manifest.resources) ? manifest.resources : [];
        // Stremio's standard TV type is "series", but some compatible
        // manifests use "tv". Accept either spelling for TV catalogues.
        const acceptedTypes = type === 'series' ? ['series', 'tv'] : [type];
        const manifestSupportsType = acceptedTypes.some(value => types.includes(value));
        const resourceSupportsType = resources.some(resource =>
            resource === 'stream' ||
            (resource && resource.name === 'stream' &&
             (!Array.isArray(resource.types) || acceptedTypes.some(value => resource.types.includes(value))))
        );
        return resourceSupportsType && manifestSupportsType;
    }

    const AddonManager = {
        list() {
            return readAddons().map(addon => ({
                name: addon.name || addon.manifestUrl,
                manifestUrl: addon.manifestUrl,
                enabled: addon.enabled !== false,
                builtIn: Boolean(addon.builtIn),
                description: addon.description || ''
            }));
        },

        add(addon) {
            const manifestUrl = cleanManifestUrl(addon && addon.manifestUrl);
            const addons = readAddons();
            const existing = addons.find(item => item.manifestUrl === manifestUrl);
            if (existing) {
                existing.enabled = true;
                if (addon.name) existing.name = String(addon.name).slice(0, 80);
            } else {
                addons.push({
                    name: String((addon && addon.name) || manifestUrl).slice(0, 80),
                    manifestUrl,
                    enabled: true
                });
            }
            writeAddons(addons);
            return true;
        },

        toggle(manifestUrl, enabled) {
            const url = cleanManifestUrl(manifestUrl);
            const addons = readAddons();
            const item = addons.find(addon => addon.manifestUrl === url);
            if (!item) return false;
            item.enabled = Boolean(enabled);
            writeAddons(addons);
            return true;
        },

        remove(manifestUrl) {
            const url = cleanManifestUrl(manifestUrl);
            if (BUILT_IN_ADDONS.some(addon => addon.manifestUrl === url)) return false;
            writeAddons(readAddons().filter(addon => addon.manifestUrl !== url));
            cache.delete(url);
            return true;
        },

        async refreshManifest(manifestUrl) {
            return fetchManifest(manifestUrl, true);
        },

        async testManifest(manifestUrl) {
            const manifest = await fetchManifest(manifestUrl, true);
            const resources = Array.isArray(manifest.resources) ? manifest.resources : [];
            return {
                name: manifest.name || manifest.id,
                supportsStream: resources.some(resource => resource === 'stream' || resource?.name === 'stream'),
                supportsMovie: supports(manifest, 'movie'),
                supportsSeries: supports(manifest, 'series')
            };
        }
    };

    function streamUrl(base, type, id) {
        return base + '/stream/' + type + '/' + id + '.json';
    }

    function inferQuality(stream) {
        const text = [stream.name, stream.title, stream.description].filter(Boolean).join(' ');
        const match = text.match(/\\b(2160|1440|1080|720|576|480|360)p\\b/i);
        if (match) return Number(match[1]);
        return /\\b4k\\b/i.test(text) ? 2160 : 0;
    }

    function detectAudioLanguage(stream) {
        // Only keep sources whose audio language is explicitly identifiable.
        // Subtitle languages are deliberately ignored.
        const explicit = String(stream.language || '').trim().toLowerCase();
        const labels = [explicit, stream.name, stream.title, stream.description]
            .filter(Boolean).join(' ').toLowerCase();

        const hasEnglish = /\\b(english|eng|en)\\b/.test(explicit) ||
            /\\b(english audio|english dub|eng dub|eng audio|\\[en\\]|\\(en\\))\\b/i.test(labels);
        const hasHindi = /\\b(hindi|hin|hi)\\b/.test(explicit) ||
            /\\b(hindi audio|hindi dub|hin dub|hin audio|\\[hi\\]|\\(hi\\))\\b/i.test(labels);

        if (hasEnglish && !hasHindi) return 'English';
        if (hasHindi && !hasEnglish) return 'Hindi';
        // Ambiguous multi-language or unlabelled sources are excluded.
        return '';
    }

    function normalizeStream(stream, addonName) {
        if (!stream || typeof stream.url !== 'string') return null;
        let url;
        try {
            url = new URL(stream.url);
        } catch (_) {
            return null;
        }
        if (!['http:', 'https:'].includes(url.protocol)) return null;

        const rawType = String(stream.type || '').toLowerCase().trim();
        const pathAndQuery = url.pathname + url.search;
        const isHls = rawType.includes('hls') || rawType.includes('mpegurl') || /\.m3u8(?:$|\?)/i.test(pathAndQuery);
        // DASH is supported through Shaka Player. Torrent/infoHash-only
        // entries have no HTTP media URL and are rejected by the URL checks above.
        const isDash = rawType.includes('dash') || /\.mpd(?:$|\?)/i.test(pathAndQuery);

        // Preserve only known, browser-relevant MIME types. Do not guess MP4
        // for signed/extensionless URLs: the server's Content-Type must decide.
        const knownMimeTypes = ['video/mp4', 'video/webm', 'video/ogg', 'application/ogg'];
        const declaredMime = rawType.split(';')[0];
        let mimeType = knownMimeTypes.includes(declaredMime) ? declaredMime : '';
        if (!mimeType) {
            if (/\.mp4(?:$|\?)/i.test(pathAndQuery)) mimeType = 'video/mp4';
            else if (/\.webm(?:$|\?)/i.test(pathAndQuery)) mimeType = 'video/webm';
            else if (/\.(?:ogv|ogg)(?:$|\?)/i.test(pathAndQuery)) mimeType = 'video/ogg';
        }

        const subtitles = Array.isArray(stream.subtitles)
            ? stream.subtitles.filter(item => item && item.url).map(item => ({
                url: item.url,
                lang: item.lang || item.language || 'Subtitle'
            }))
            : [];

        const language = detectAudioLanguage(stream);
        if (!language) return null;

        const quality = inferQuality(stream);
        return {
            url: url.href,
            provider: String(addonName || 'Direct source').slice(0, 90),
            quality,
            streamType: isHls ? 'hls' : isDash ? 'dash' : 'file',
            mimeType: isHls ? 'application/x-mpegURL' : isDash ? 'application/dash+xml' : mimeType,
            language,
            subtitles
        };
    }

    function rankStreams(streams) {
        return streams.sort((a, b) =>
            (b.quality || 0) - (a.quality || 0) ||
            (a.streamType === b.streamType ? 0 : a.streamType === 'hls' ? -1 : 1)
        );
    }

    const StreamingManager = {
        async getRecommendedStreams(request, signal) {
            if (!request || (!request.imdbId && !request.tmdbId)) return [];
            const type = request.type === 'tv' ? 'series' : 'movie';
            const addons = readAddons().filter(addon => addon.enabled !== false);

            const results = await Promise.all(addons.map(async addon => {
                try {
                    const manifest = await fetchManifest(addon.manifestUrl, false, signal);
                    if (!supports(manifest, type)) return null;

                    const streamResource = (manifest.resources || []).find(resource =>
                        resource && typeof resource === 'object' && resource.name === 'stream'
                    );
                    const prefixes = [
                        ...(Array.isArray(manifest.idPrefixes) ? manifest.idPrefixes : []),
                        ...(Array.isArray(streamResource?.idPrefixes) ? streamResource.idPrefixes : [])
                    ];
                    let contentId = '';
                    if (request.tmdbId && prefixes.includes('tmdb:')) {
                        contentId = 'tmdb:' + String(request.tmdbId);
                    } else if (
                        request.imdbId &&
                        /^tt\d+$/i.test(String(request.imdbId)) &&
                        (prefixes.includes('tt') || prefixes.length === 0)
                    ) {
                        // Some valid Stremio manifests omit idPrefixes. In that
                        // case, use the standard IMDb ID instead of silently
                        // skipping the add-on request.
                        contentId = String(request.imdbId);
                    }
                    if (!contentId) return null;

                    const itemId = type === 'series'
                        ? contentId + ':' + Number(request.season) + ':' + Number(request.episode)
                        : contentId;
                    const payload = await fetchJson(streamUrl(addonBase(addon.manifestUrl), type, itemId), signal);
                    const streams = rankStreams((Array.isArray(payload.streams) ? payload.streams : [])
                        .map(stream => normalizeStream(stream, manifest.name || addon.name))
                        .filter(Boolean));
                    if (!streams.length) return null;
                    return {
                        provider: manifest.name || addon.name,
                        streams,
                        best: streams[0]
                    };
                } catch (error) {
                    if (error.name === 'AbortError' || signal?.aborted) return null;
                    console.warn('CineHub addon failed:', addon.name, error.message);
                    return null;
                }
            }));

            return results.filter(Boolean);
        },

        async getDirectStreams(request) {
            const groups = await this.getRecommendedStreams(request);
            return groups.flatMap(group => group.streams);
        }
    };

    global.CineHubDirectStreaming = { AddonManager, StreamingManager };
})(window);
