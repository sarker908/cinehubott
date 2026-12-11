/* ═══════════════════════════════════════════════════════
   CINEHUB — script.js
   Direct TMDB API + curated working streaming sources
═══════════════════════════════════════════════════════ */

// ── CONFIG ───────────────────────────────────────────
const API_KEY        = '17f0e8466113d048979b4f379b94909c';
const TMDB           = 'https://api.themoviedb.org/3';
const IMG            = 'https://image.tmdb.org/t/p/';
const PLACEHOLDER    = 'https://placehold.co/500x750/141417/555?text=No+Poster';
const PLACEHOLDER_EP = 'https://placehold.co/300x169/141417/555?text=No+Preview';
const PLACEHOLDER_AC = 'https://placehold.co/185x278/141417/555?text=No+Photo';

// ── STREAMING PLATFORM FILTER — new ──────────────────
// TMDB Watch Providers (watch/providers API — provider IDs are stable/global).
// Text-only labels; `id` matches TMDB's with_watch_providers provider ID.
const WATCH_REGION = 'US';
const STREAMING_PLATFORMS = [
    { id: '8',    label: 'Netflix',       mark: 'N' },
    { id: '337',  label: 'Disney+',       mark: 'D+' },
    { id: '9',    label: 'Prime Video',   mark: 'prime' },
    { id: '1899', label: 'Max',           mark: 'MAX' },
    { id: '350',  label: 'Apple TV+',     mark: 'tv+' },
    { id: '15',   label: 'Hulu',          mark: 'hulu' },
    { id: '386',  label: 'Peacock',       mark: 'P' },
    { id: '283',  label: 'Crunchyroll',   mark: 'CR' },
];
const PLATFORM_STORAGE_KEY = 'ch_platform'; // remembers the last selected platform id

// ── AGE RATING FILTER/BADGE — new ────────────────────
// Maps real TMDB certifications (US movie MPAA ratings + US TV Parental
// Guidelines) to the 4 categories this feature supports. Only actual TMDB
// certification values are ever mapped here — nothing is inferred from
// score, popularity, genre, year, or keywords.
const CERT_REGION = 'US'; // matches WATCH_REGION used elsewhere in this file
const CERT_MAP = {
    'G': 'G/U',    'TV-Y': 'G/U',  'TV-Y7': 'G/U', 'TV-G': 'G/U',
    'PG': 'PG',    'TV-PG': 'PG',
    'PG-13': 'PG-13', 'TV-14': 'PG-13',
    'R': 'R',  'NC-17': 'R', 'TV-MA': 'R',
};
// TMDB discover/movie supports certification filtering natively; R uses
// certification.gte so it also captures NC-17 (a stricter rating than R).
const MOVIE_CERT_DISCOVER_PARAMS = {
    'G/U':   { certification: 'G' },
    'PG':    { certification: 'PG' },
    'PG-13': { certification: 'PG-13' },
    'R': { 'certification.gte': 'R' },
};
// Maps each supported rating category to a color class for the badge
// (see .age-badge.rating-* rules in styles.css).
const CERT_COLOR_CLASS = {
    'G/U':   'rating-g',
    'PG':    'rating-pg',
    'PG-13': 'rating-pg13',
    'R':     'rating-r',
};
const CERT_CACHE_KEY = 'ch_cert_cache_v2'; // avoids re-fetching certifications already looked up (v2: bumped so stale "R/17+" cache entries from before the R rename get discarded)
let certCache = JSON.parse(localStorage.getItem(CERT_CACHE_KEY) || '{}'); // `${type}_${id}` -> category | null

// ── EMBEDDED STREAMING PROVIDERS ─────────────────────
// These are CineHub's available iframe playback providers. Each provider
// is loaded only when the viewer selects it.
//
// AutoEmbed, MoviesAPI, EmbedSu, and vidsrc.wtf have been removed from
// this active list per the current provider policy. Their old getUrl
// implementations aren't needed anymore, so they were dropped rather than
// kept dead in this file — restore them here if they need to come back.
const SOURCES = [
    {
        name: 'VidSrc.me',
        recommended: true,
        getUrl: (imdb, type, s, e) =>
            type === 'movie'
                ? `https://vidsrc.me/embed/movie?imdb=${imdb}`
                : `https://vidsrc.me/embed/tv?imdb=${imdb}&season=${s}&episode=${e}`
    },
    {
        name: 'BingeAPI',
        recommended: true,
        getUrl: (_imdb, type, s, e, tmdbId) => {
            const id = tmdbId || currentItem?.id;
            if (!id) return '';
            const base = type === 'movie'
                ? `https://bingeapi.st/embed/movie/${id}`
                : `https://bingeapi.st/embed/tv/${id}/${s || 1}/${e || 1}`;
            return `${base}?theme=dark&color=e50914&autoplay=1`;
        }
    },
    {
        name: 'VidNest',
        recommended: true,
        getUrl: (imdb, type, s, e) => {
            const tmdbId = currentItem?.id;
            return type === 'movie'
                ? `https://vidnest.fun/movie/${tmdbId}`
                : `https://vidnest.fun/tv/${tmdbId}/${s}/${e}`;
        }
    },
];

// ── DOM REFS ─────────────────────────────────────────
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

// Sections
const moviesSection   = $('movies-section');
const tvSection       = $('tvshows-section');

// Movie elements
const movieGrid       = $('movie-grid');
const fsPlusToolbar   = $('fsplus-toolbar');
const fsPlusSearchInput = $('fsplus-search');
const fsPlusCountLabel = $('fsplus-count');
const movieLoading    = $('movie-loading');
const movieLoadMore   = $('movie-load-more');
const movieSearch     = $('movie-search');
const movieSearchBtn  = $('movie-search-btn');
const movieSearchType = $('movie-search-type');
const movieSuggEl     = $('movie-suggestions');
const movieGenre      = $('movie-genre');
const movieYear       = $('movie-year');
const movieRating     = $('movie-rating');
const movieLanguage   = $('movie-language');
const movieAgeRating  = $('movie-age-rating');
const platformMenuFilters = $('platform-menu-filters');
const desktopPlatformFilters = $('desktop-platform-filters');

// TV elements
const tvGrid          = $('tv-grid');
const tvLoading       = $('tv-loading');
const tvLoadMore      = $('tv-load-more');
const tvSearch        = $('tv-search');
const tvSearchBtn     = $('tv-search-btn');
const tvSearchType    = $('tv-search-type');
const tvSuggEl        = $('tv-suggestions');
const navSearchBtn    = $('search-nav-btn');
const navSearchBtnM   = $('search-nav-btn-m');
const mobileSearchBtn = $('mobile-search-btn');
const mobileMenuBtn = $('mobile-menu-btn');
const mobileDrawer = $('mobile-drawer');
const navSearchPanel  = $('nav-search-panel');
const navSearchInput  = $('nav-search-input');
const navSearchClear  = $('nav-search-clear');
const navSearchClose  = $('nav-search-close');
const navSearchSuggEl = $('nav-search-suggestions');
let suggestionRequestId = { movie: 0, tv: 0, nav: 0 };
const tvGenre         = $('tv-genre');
const tvYear          = $('tv-year');
const tvRating        = $('tv-rating');
const tvLanguage      = $('tv-language');
const tvAgeRating     = $('tv-age-rating');
const tvPlatformFilters = null; // provider controls now live in the hamburger menu
// Modals
const episodeModal    = $('episode-modal');
const episodeModalBody= $('episode-modal-body');
const watchlistModal  = $('watchlist-modal');
const watchlistGrid   = $('watchlist-grid');
const continueModal   = $('continue-modal');
const continueGrid    = $('continue-grid');
const similarModal    = $('similar-modal');
const similarGrid     = $('similar-grid');
const statsModal      = $('stats-modal');
const statsGrid       = $('stats-grid');
const castModal       = $('cast-modal');
const castDetails     = $('cast-details');
const streamingModal  = $('streaming-modal');
const playbackLayer = $('playback-layer');
const playbackTitleLabel = $('playback-title-label');
let activeDetailRequest = 0;
let activeEpisodeRequest = 0;
let activeSeasonRequest = 0;
// Streaming
const streamingInfo   = $('streaming-info');
const episodeNavBar   = $('episode-nav-bar');
const prevEpBtn       = $('prev-ep-btn');
const nextEpBtn       = $('next-ep-btn');
const currentEpLabel  = $('current-ep-label');
const sourcesGrid     = $('sources-grid');
const sourceCountBadge= $('source-count-badge');
const playerWrap      = $('player-wrap');
const playerIframeWrap= $('player-iframe-wrap');
const nowPlayingLabel = $('now-playing-label');
const activeSourceName= $('active-source-name');
const activeQuality   = $('active-quality');
const notification    = $('notification');

// ── STATE ────────────────────────────────────────────
let moviePage = 1, movieTotalPages = 1, movieResults = [], movieQuery = '', movieKeywordQuery = '', movieKeywordId = null, movieFilters = {}, currentMovieEndpoint = 'movie/now_playing';
let tvPage    = 1, tvTotalPages    = 1, tvResults    = [], tvQuery    = '', tvKeywordQuery = '', tvKeywordId = null, tvFilters    = {}, currentTvEndpoint    = 'tv/airing_today';
let watchlist        = JSON.parse(localStorage.getItem('ch_watchlist') || '[]');
let continueWatching = JSON.parse(localStorage.getItem('ch_continue')  || '[]');
let currentItem      = null;
let fsPlusManifestPromise = null; // cached dynamic FS Plus index request
let fsPlusManifestFetchedAt = 0;
let fsPlusCatalog = [];
let fsPlusFiltered = [];
let fsPlusPage = 1;
let fsPlusSearchQuery = '';
let fsPlusCatalogLoaded = false;
const FSPLUS_PAGE_SIZE = 40;

let progressTimer     = null; // interval driving live watch-progress updates
let progressStartedAt = null; // Date.now() when the current playback session began
let progressBaseMin   = 0;    // minutes-in already "banked" (from resume point) when this session started
let progressRuntimeMin= 0;    // known/estimated runtime (minutes) for the item currently playing
let pendingPlayback   = null; // { source, url } — set when a source is picked, consumed on facade click
let movieSuggTimer   = null;
let tvSuggTimer      = null;
let trendingItems    = [];
let trendingFetchedAt = null;
let movieGenreMap    = {};   // id → name
let tvGenreMap       = {};   // id → name

// ── INIT ─────────────────────────────────────────────
async function init() {
    $('current-year').textContent = new Date().getFullYear();
    populateYears();
    setupListeners();
    await Promise.all([
        loadTrendingHeader(),
        fetchGenres('movie', movieGenre),
        fetchGenres('tv', tvGenre),
    ]);
    renderPlatformFilters();
    const savedPlatform = localStorage.getItem(PLATFORM_STORAGE_KEY) || '';
    if (savedPlatform) {
        // Restore the user's last selected streaming platform (no extra/duplicate fetch)
        movieFilters.platform = savedPlatform;
        tvFilters.platform    = savedPlatform;
        updatePlatformButtonsUI(savedPlatform);
        showLoading(movieLoading, movieGrid);
        showLoading(tvLoading, tvGrid);
        fetchMoviesDiscover();
        fetchTVDiscover();
    } else {
        fetchMovies(currentMovieEndpoint);
        fetchTVShows(currentTvEndpoint);
    }
    setInterval(loadTrendingHeader, 12000);
}

// ── TRENDING HEADER ───────────────────────────────────
let currentHeaderItem = null;

async function loadTrendingHeader() {
    try {
        const now = Date.now();
        if (!trendingItems.length || !trendingFetchedAt || (now - trendingFetchedAt) > 86400000) {
            const d = await api('trending/all/day');
            trendingItems = d.results.filter(r => r.backdrop_path);
            trendingFetchedAt = now;
        }
        if (!trendingItems.length) return;
        const item = trendingItems[Math.floor(Math.random() * trendingItems.length)];
        currentHeaderItem = item;
        const img = new Image();
        img.onload = () => {
            const h = $('dynamic-header');
            h.style.backgroundImage = `url('${IMG}original${item.backdrop_path}')`;
            // First image has arrived — the hero shimmer never shows again
            // (later rotations already have their own smooth crossfade).
            $('header-bg')?.classList.remove('skel-loading');
            const titleEl = $('header-title');
            const tagEl   = $('header-tagline');
            // Brief fade so the title/tagline change smoothly alongside the background crossfade
            if (titleEl) titleEl.style.opacity = '0';
            if (tagEl)   tagEl.style.opacity = '0';
            setTimeout(() => {
                if (titleEl) {
                    titleEl.innerHTML = `${escHtml(item.title || item.name)}<br><em>${item.release_date?.slice(0,4) || item.first_air_date?.slice(0,4) || ''}</em>`;
                    titleEl.style.opacity = '1';
                }
                if (tagEl) {
                    tagEl.textContent = item.overview ? item.overview.slice(0, 120) + '…' : 'Now Trending';
                    tagEl.style.opacity = '1';
                }
            }, 220);
            // Wire header action buttons
            const playBtn = $('header-play-btn');
            const infoBtn = $('header-info-btn');
            if (playBtn) {
                playBtn.onclick = () => {
                    if (!currentHeaderItem) return;
                    const type = currentHeaderItem.media_type;
                    if (type === 'movie') window.openMovieStream(currentHeaderItem.id);
                    else window.openTVEpisodes(currentHeaderItem.id);
                };
            }
            if (infoBtn) {
                infoBtn.onclick = () => {
                    if (!currentHeaderItem) return;
                    showCast(currentHeaderItem.id, currentHeaderItem.media_type || 'movie');
                };
            }
        };
        img.src = `${IMG}original${item.backdrop_path}`;
    } catch(e) { console.warn('Header load failed', e); }
}

// ── IMDb TOP 250 ──────────────────────────────────────
async function fetchImdbTop250(more = false) {
    if (!more) { showLoading(movieLoading, movieGrid); movieResults = []; moviePage = 1; }
    try {
        const d = await api('discover/movie', {
            sort_by: 'vote_average.desc',
            'vote_count.gte': 5000,
            'vote_average.gte': 7.5,
            page: moviePage,
        });
        movieTotalPages = d.total_pages;
        renderMovies(d.results, !more);
    } catch { notify('Failed to load IMDb Top 250', 'error'); }
    finally { hideLoading(movieLoading, movieGrid); }
}

// ── SUPERHERO MOVIES (Marvel + DC combined) ───────────
async function fetchSuperheroMovies(more = false) {
    if (!more) { showLoading(movieLoading, movieGrid); movieResults = []; moviePage = 1; }
    try {
        // Fetch Marvel (company 420) and DC (keyword 9715) in parallel
        const [marvelRes, dcRes] = await Promise.all([
            api('discover/movie', {
                sort_by: 'release_date.desc',
                with_companies: '420',    // Marvel Studios
                'vote_count.gte': 100,
                page: moviePage,
            }),
            api('discover/movie', {
                sort_by: 'release_date.desc',
                with_keywords: '9715',    // dc comics
                without_genres: '16',     // exclude Animation
                'vote_count.gte': 200,
                page: moviePage,
            }),
        ]);

        // Merge and deduplicate
        const seen = new Set();
        const merged = [];
        [...marvelRes.results, ...dcRes.results].forEach(m => {
            if (!seen.has(m.id)) { seen.add(m.id); merged.push(m); }
        });

        // Sort merged list by release date descending
        merged.sort((a, b) => {
            const da = a.release_date || '0000-00-00';
            const db = b.release_date || '0000-00-00';
            return db.localeCompare(da);
        });

        movieTotalPages = Math.max(marvelRes.total_pages, dcRes.total_pages);
        renderMovies(merged, !more);
    } catch { notify('Failed to load superhero movies', 'error'); }
    finally { hideLoading(movieLoading, movieGrid); }
}

// ── API HELPER ────────────────────────────────────────
async function api(endpoint, params = {}) {
    const url = new URL(`${TMDB}/${endpoint}`);
    url.searchParams.set('api_key', API_KEY);
    url.searchParams.set('language', 'en-US');
    Object.entries(params).forEach(([k, v]) => { if (v !== null && v !== undefined && v !== '') url.searchParams.set(k, v); });
    const r = await fetch(url);
    if (!r.ok) throw new Error(`TMDB ${r.status}`);
    return r.json();
}

// Find movies with the strongest overlap in TMDB keywords.
async function loadMovieKeywordMatches(movieId, requestId) {
    const section = streamingInfo.querySelector('[data-keyword-recommendations-section]');
    const list = section?.querySelector('[data-keyword-movie-list]');
    if (!section || !list) return;

    try {
        const keywordData = await api(`movie/${movieId}/keywords`);
        if (requestId !== activeDetailRequest || currentItem?.id != movieId) return;

        const keywords = keywordData.keywords || keywordData.results || [];
        const sourceKeywords = new Map(
            keywords
                .filter(keyword => Number.isFinite(Number(keyword.id)) && keyword.name)
                .map(keyword => [Number(keyword.id), keyword.name])
        );
        const keywordIds = [...sourceKeywords.keys()];

        if (!keywordIds.length) {
            section.remove();
            return;
        }

        // TMDB's pipe separator means OR. Use it only to gather candidates,
        // then verify each candidate's actual keyword list before displaying it.
        const matches = await api('discover/movie', {
            with_keywords: keywordIds.join('|'),
            sort_by: 'popularity.desc',
            include_adult: false,
            page: 1
        });
        if (requestId !== activeDetailRequest || currentItem?.id != movieId) return;

        const candidates = (matches.results || [])
            .filter(item => Number(item.id) !== Number(movieId) && item.poster_path);

        const minimumShared = keywordIds.length === 1
            ? 1
            : (keywordIds.length > 10 ? 3 : 2);

        const scored = await Promise.all(candidates.map(async item => {
            try {
                const data = await api(`movie/${item.id}/keywords`);
                const candidateKeywords = data.keywords || data.results || [];
                const shared = candidateKeywords
                    .map(keyword => Number(keyword.id))
                    .filter(id => sourceKeywords.has(id));
                const uniqueShared = [...new Set(shared)];
                return {
                    ...item,
                    sharedCount: uniqueShared.length,
                    sharedRatio: uniqueShared.length / keywordIds.length
                };
            } catch {
                return null;
            }
        }));

        if (requestId !== activeDetailRequest || currentItem?.id != movieId) return;

        const results = scored
            .filter(item => item && item.sharedCount >= minimumShared)
            .sort((a, b) =>
                b.sharedCount - a.sharedCount ||
                b.sharedRatio - a.sharedRatio ||
                (b.vote_count || 0) - (a.vote_count || 0) ||
                (b.popularity || 0) - (a.popularity || 0)
            )
            .slice(0, 16);

        if (!results.length) {
            list.innerHTML = '<p class="movie-muted">No strongly matching movies were found.</p>';
            return;
        }

        list.innerHTML = results.map(item => {
            const image = item.backdrop_path
                ? IMG + 'w250_and_h141_face' + item.backdrop_path
                : IMG + 'w342' + item.poster_path;
            const percentage = Math.round((Number(item.vote_average) || 0) * 10);
            return `
                <button class="movie-keyword-row" type="button" data-related-movie="${Number(item.id)}" title="Open ${escHtml(item.title || 'movie')}">
                    <img src="${image}" alt="${escHtml(item.title || 'Movie still')}" loading="lazy" onerror="this.src='${PLACEHOLDER}'">
                    <span class="movie-keyword-row-info">
                        <strong>${escHtml(item.title || 'Untitled')}</strong>
                        <span>${percentage}%</span>
                    </span>
                </button>`;
        }).join('');
    } catch (error) {
        if (requestId !== activeDetailRequest) return;
        console.warn('Could not load TMDB keyword matches:', error);
        list.innerHTML = '<p class="movie-muted">Keyword recommendations could not be loaded.</p>';
    }
}

// ── GENRES ───────────────────────────────────────────
async function fetchGenres(type, select) {
    const d = await api(`genre/${type}/list`);
    const map = type === 'movie' ? movieGenreMap : tvGenreMap;
    d.genres.forEach(g => {
        map[g.id] = g.name;
        const o = document.createElement('option');
        o.value = g.id; o.textContent = g.name;
        select.appendChild(o);
    });
}

// ── AGE RATING CERTIFICATION ─────────────────────────
// Resolves a single item's real TMDB certification, mapped to one of the
// 4 supported categories (see CERT_MAP). Results are cached in-memory and
// in localStorage so the same title never triggers a repeat TMDB request.
// Movies use /release_dates; TV uses /content_ratings — never mixed.
async function getCertification(id, type) {
    const key = `${type}_${id}`;
    if (Object.prototype.hasOwnProperty.call(certCache, key)) return certCache[key];
    let category = null;
    try {
        if (type === 'movie') {
            const d = await api(`movie/${id}/release_dates`);
            const us = (d.results || []).find(r => r.iso_3166_1 === CERT_REGION);
            const withCert = (us?.release_dates || []).find(rd => rd.certification);
            category = CERT_MAP[withCert?.certification] || null;
        } else {
            const d = await api(`tv/${id}/content_ratings`);
            const us = (d.results || []).find(r => r.iso_3166_1 === CERT_REGION);
            category = CERT_MAP[us?.rating] || null;
        }
    } catch { category = null; }
    certCache[key] = category;
    try { localStorage.setItem(CERT_CACHE_KEY, JSON.stringify(certCache)); } catch {}
    return category;
}

// Looks up a card's certification (cached) and reveals its badge once
// resolved. No badge is shown if TMDB has no certification for the title.
function attachAgeBadge(card, id, type) {
    getCertification(id, type).then(category => {
        if (!category) return;
        const badge = card.querySelector('[data-age-badge]');
        if (!badge) return;
        badge.textContent = category;
        if (CERT_COLOR_CLASS[category]) badge.classList.add(CERT_COLOR_CLASS[category]);
        badge.style.display = '';
    });
}

function populateYears() {
    const y = new Date().getFullYear();
    [movieYear, tvYear].forEach(sel => {
        for (let yr = y; yr >= 1950; yr--) {
            const o = document.createElement('option');
            o.value = yr; o.textContent = yr;
            sel.appendChild(o);
        }
    });
}

// ── EVENT LISTENERS ───────────────────────────────────
function setupListeners() {

    // Register the menu control first so unrelated page listeners cannot
    // prevent the hamburger from receiving its click handler.
    mobileMenuBtn?.addEventListener('click', () => {
        const opening = !mobileDrawer?.classList.contains('open');
        mobileDrawer?.classList.toggle('open', opening);
        mobileMenuBtn.classList.toggle('open', opening);
        mobileMenuBtn.setAttribute('aria-expanded', String(opening));
        mobileMenuBtn.setAttribute('aria-label', opening ? 'Close menu' : 'Open menu');
        if (opening) {
            navSearchPanel.classList.remove('open');
            navSearchPanel.setAttribute('aria-hidden', 'true');
            mobileSearchBtn?.classList.remove('active');
            mobileSearchBtn?.setAttribute('aria-expanded', 'false');
            navSearchBtn?.classList.remove('active');
            navSearchBtn?.setAttribute('aria-expanded', 'false');
        }
    });

    // Section nav
    $$('.nav-btn[data-section]').forEach(btn => {
        btn.addEventListener('click', () => {
            $$('.nav-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            switchSection(btn.dataset.section);
        });
    });

    $('watchlist-nav-btn').addEventListener('click', openWatchlist);
    $('continue-nav-btn').addEventListener('click', openContinue);
    $('watchlist-nav-btn-m')?.addEventListener('click', openWatchlist);
    $('continue-nav-btn-m')?.addEventListener('click', openContinue);
    $('footer-watchlist')?.addEventListener('click', e => { e.preventDefault(); openWatchlist(); });
    $('footer-continue')?.addEventListener('click', e => { e.preventDefault(); openContinue(); });
    $('stats-nav-btn')?.addEventListener('click', openStats);
    $('stats-nav-btn-m')?.addEventListener('click', openStats);
    $('footer-stats')?.addEventListener('click', e => { e.preventDefault(); openStats(); });

    // Movie sub-nav
    $$('[data-movie-endpoint]').forEach(btn => {
        btn.addEventListener('click', () => {
            $$('[data-movie-endpoint]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentMovieEndpoint = btn.dataset.movieEndpoint;
            if (fsPlusToolbar) fsPlusToolbar.hidden = currentMovieEndpoint !== 'fsplus_catalog';
            moviePage = 1; movieQuery = ''; movieKeywordQuery = ''; movieKeywordQuery = ''; movieFilters = {};
            resetSearchInput(movieSearch, movieSuggEl);
            resetStreamingPlatform(); // curated tabs exit platform/discover mode, same as Reset Filters
            if      (currentMovieEndpoint === 'imdb_top_250')      fetchImdbTop250();
            else if (currentMovieEndpoint === 'superhero_movies')  fetchSuperheroMovies();
            else if (currentMovieEndpoint === 'fsplus_catalog')    loadFsPlusCatalog();
            else fetchMovies(currentMovieEndpoint);
        });
    });

    // TV sub-nav
    $$('[data-tv-endpoint]').forEach(btn => {
        btn.addEventListener('click', () => {
            $$('[data-tv-endpoint]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentTvEndpoint = btn.dataset.tvEndpoint;
            tvPage = 1; tvQuery = ''; tvKeywordQuery = ''; tvKeywordQuery = ''; tvFilters = {};
            resetSearchInput(tvSearch, tvSuggEl);
            resetStreamingPlatform(); // curated tabs exit platform/discover mode, same as Reset Filters
            fetchTVShows(currentTvEndpoint);
        });
    });

    // Search
    setupSearch(movieSearch, movieSearchBtn, movieSuggEl, movieSearchType, 'movie');
    setupSearch(tvSearch, tvSearchBtn, tvSuggEl, tvSearchType, 'tv');
    setupSearch(navSearchInput, null, navSearchSuggEl, movieSearchType, 'nav');
    fsPlusSearchInput?.addEventListener('input', () => {
        fsPlusSearchQuery = fsPlusSearchInput.value.trim();
        fsPlusPage = 1;
        renderFsPlusCatalogPage();
    });
    $('movie-search-clear')?.addEventListener('click', () => resetSearchInput(movieSearch, movieSuggEl));
    $('tv-search-clear')?.addEventListener('click', () => resetSearchInput(tvSearch, tvSuggEl));
    const toggleNavSearch = (focus = true) => {
        const opening = !navSearchPanel.classList.contains('open');
        navSearchPanel.classList.toggle('open', opening);
        navSearchPanel.setAttribute('aria-hidden', String(!opening));
        navSearchBtn?.classList.toggle('active', opening);
        navSearchBtn?.setAttribute('aria-expanded', String(opening));
        mobileSearchBtn?.classList.toggle('active', opening);
        mobileSearchBtn?.setAttribute('aria-expanded', String(opening));
        if (opening && focus) setTimeout(() => navSearchInput.focus(), 0);
        if (!opening) {
            navSearchInput.value = '';
            suggestionRequestId.nav++;
            navSearchSuggEl.style.display = 'none';
            navSearchSuggEl.innerHTML = '';
        }
        mobileDrawer?.classList.remove('open');
        mobileMenuBtn?.classList.remove('open');
        mobileMenuBtn?.setAttribute('aria-expanded', 'false');
        mobileMenuBtn?.setAttribute('aria-label', 'Open menu');
    };
    navSearchBtn?.addEventListener('click', () => toggleNavSearch());
    navSearchBtnM?.addEventListener('click', () => toggleNavSearch());
    mobileSearchBtn?.addEventListener('click', () => toggleNavSearch());

    // Close the drawer after choosing any drawer destination.
    mobileDrawer?.addEventListener('click', event => {
        if (event.target.closest('.nav-btn')) {
            mobileDrawer.classList.remove('open');
            mobileMenuBtn?.classList.remove('open');
            mobileMenuBtn?.setAttribute('aria-expanded', 'false');
            mobileMenuBtn?.setAttribute('aria-label', 'Open menu');
        }
    });
    navSearchClose?.addEventListener('click', () => toggleNavSearch(false));
    navSearchClear?.addEventListener('click', () => {
        navSearchInput.value = '';
        suggestionRequestId.nav++;
        navSearchSuggEl.style.display = 'none';
        navSearchSuggEl.innerHTML = '';
        navSearchInput.focus();
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && navSearchPanel.classList.contains('open')) toggleNavSearch(false);
    });

    // Filters
    $('movie-apply-filters').addEventListener('click', applyMovieFilters);
    $('movie-reset-filters').addEventListener('click', resetMovieFilters);
    $('movie-random').addEventListener('click', getRandom.bind(null, 'movie'));
    $('tv-apply-filters').addEventListener('click', applyTVFilters);
    $('tv-reset-filters').addEventListener('click', resetTVFilters);
    $('tv-random').addEventListener('click', getRandom.bind(null, 'tv'));

    // Load more
    movieLoadMore.addEventListener('click', loadMoreMovies);
    tvLoadMore.addEventListener('click', loadMoreTV);

    // Modal closes
    document.querySelector('.close-episode')?.addEventListener('click', () => closeModal(episodeModal));
    document.querySelector('.close-watchlist')?.addEventListener('click', () => closeModal(watchlistModal));
    document.querySelector('.close-continue')?.addEventListener('click', () => closeModal(continueModal));
    document.querySelector('.close-similar')?.addEventListener('click', () => closeModal(similarModal));
    document.querySelector('.close-stats')?.addEventListener('click', () => closeModal(statsModal));
    document.querySelector('.close-cast')?.addEventListener('click', () => closeModal(castModal));
    document.querySelectorAll('.close-streaming').forEach(button => button.addEventListener('click', closeStreamingModal));

    // Click outside modal — NOT for streaming modal to prevent misclick
    document.addEventListener('click', e => {
        [episodeModal, watchlistModal, continueModal, similarModal, castModal, statsModal].forEach(m => {
            if (e.target === m) closeModal(m);
        });
        // Streaming modal — close on outside click only if no player is active
        if (e.target === streamingModal) {
            const playerActive = playerWrap && playerWrap.style.display !== 'none';
            if (!playerActive) closeStreamingModal();
        }
    });

    // Episode nav
    prevEpBtn?.addEventListener('click', () => navigateEpisode(-1));
    nextEpBtn?.addEventListener('click', () => navigateEpisode(1));

    // Back controls close the expanded movie/streaming window.
    $('back-to-episodes-btn')?.addEventListener('click', closePlaybackLayer);
    $('close-playback-layer')?.addEventListener('click', closePlaybackLayer);
    $('close-playback-layer-x')?.addEventListener('click', closePlaybackLayer);

    // The hero Play action scrolls to the available in-page player/source controls.
    streamingInfo?.addEventListener('click', async event => {
        const play = event.target.closest('[data-movie-detail-play]');
        if (play) {
            if (currentItem?.media_type === 'movie') {
                playDefaultPlayback(currentItem.id, true);
            }
            return;
        }
        const related = event.target.closest('[data-related-movie]');
        if (related) window.openMovieStream(Number(related.dataset.relatedMovie));

        const relatedTV = event.target.closest('[data-related-tv]');
        if (relatedTV) window.openTVEpisodes(Number(relatedTV.dataset.relatedTv));

        const postersToggle = event.target.closest('[data-tv-posters-toggle]');
        if (postersToggle) {
            const seasonList = streamingInfo.querySelector('.tv-season-tabs');
            const posterMode = seasonList?.classList.toggle('tv-season-poster-mode');
            postersToggle.textContent = posterMode ? 'List' : 'Posters';
        }

        const more = event.target.closest('[data-tv-overview-more]');
        if (more) {
            const overview = streamingInfo.querySelector('.tv-detail-overview');
            const expanded = overview?.classList.toggle('expanded');
            more.textContent = expanded ? 'Show Less' : 'Show More';
        }

        const seasonTab = event.target.closest('[data-tv-season]');
        if (seasonTab && currentItem?.media_type === 'tv') {
            const seasonRequestId = ++activeSeasonRequest;
            const showId = currentItem.showId || currentItem.id;
            const seasonNumber = Number(seasonTab.dataset.tvSeason);
            const list = streamingInfo.querySelector('[data-tv-episodes-list]');
            if (list) list.innerHTML = renderEpisodeCardSkeletons(6);
            try {
                const seasonData = await api(`tv/${showId}/season/${seasonNumber}`);
                if (seasonRequestId !== activeSeasonRequest || currentItem?.id != showId) return;
                currentItem.season = seasonNumber;
                currentItem.episode = 1;
                currentItem.totalEpisodes = seasonData.episodes?.length || 0;
                parkTitleStreamingOptions();
                streamingInfo.innerHTML = buildTVDetails(currentItem, seasonData.episodes || [], seasonNumber);
                mountTitleStreamingOptions();
                loadWatchProviders('tv', showId, activeDetailRequest);
                const firstEpisode = seasonData.episodes?.[0];
                if (firstEpisode) {
                    currentItem.episode = firstEpisode.episode_number;
                    currentItem.runtimeMin = firstEpisode.runtime || currentItem.runtimeMin;
                    renderSources(currentItem.imdb_id, 'tv', seasonNumber, firstEpisode.episode_number, currentItem.lastSource);
                } else {
                    sourcesGrid.innerHTML = '<div class="sources-empty-msg">No episodes are available in this season.</div>';
                }
            } catch(err) {
                console.error(err); notify('Could not load this season', 'error');
            }
        }

        const episodeCard = event.target.closest('[data-tv-episode]');
        const playFirst = event.target.closest('[data-tv-play-first]');
        if ((episodeCard || playFirst) && currentItem?.media_type === 'tv') {
            const seasonNumber = Number(episodeCard?.dataset.tvSeasonNumber || currentItem.season || 1);
            const episodeNumber = Number(episodeCard?.dataset.tvEpisode || 1);
            await loadEpisode(currentItem.showId || currentItem.id, currentItem.imdb_id, seasonNumber, episodeNumber, currentItem.lastSource, true);
            streamingInfo.querySelector('.title-streaming-options')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    });

}

function setupSearch(input, btn, suggEl, typeSelect, section) {
    if (!input) return;
    input.addEventListener('input', () => {
        const q = input.value.trim();
        const requestKey = section === 'nav' ? 'nav' : section;
        clearTimeout(input._suggestionTimer);
        suggestionRequestId[requestKey]++;
        if (q.length < 2) { suggEl.style.display = 'none'; input._activeSuggestionIndex = -1; return; }
        input._suggestionTimer = setTimeout(() => fetchSuggestions(q, section), 260);
        if (section !== 'nav') {
            const clear = $(section === 'movie' ? 'movie-search-clear' : 'tv-search-clear');
            if (clear) clear.style.display = q ? 'block' : 'none';
        }
    });
    input.addEventListener('focus', () => {
        if (input.value.trim().length >= 2 && suggEl.children.length) suggEl.style.display = 'block';
    });
    btn?.addEventListener('click', () => runSearch(section === 'tv' ? 'tv' : 'movie'));
    input.addEventListener('keydown', e => {
        const items = [...suggEl.querySelectorAll('.suggestion-item')];
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!items.length) return;
            e.preventDefault();
            const direction = e.key === 'ArrowDown' ? 1 : -1;
            const current = Number.isInteger(input._activeSuggestionIndex) ? input._activeSuggestionIndex : -1;
            input._activeSuggestionIndex = current < 0
                ? (direction > 0 ? 0 : items.length - 1)
                : (current + direction + items.length) % items.length;
            items.forEach((item, index) => item.classList.toggle('active', index === input._activeSuggestionIndex));
            items[input._activeSuggestionIndex].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const active = items[input._activeSuggestionIndex];
            if (active) chooseSuggestion(active, section);
            else if (section === 'nav') {
                movieSearch.value = input.value;
                movieSearchType.value = 'movie';
                navSearchPanel.classList.remove('open');
                navSearchPanel.setAttribute('aria-hidden', 'true');
                navSearchBtn?.classList.remove('active');
                navSearchBtn?.setAttribute('aria-expanded', 'false');
                runSearch('movie');
            } else runSearch(section);
        } else if (e.key === 'Escape') {
            suggEl.style.display = 'none';
        }
    });
    suggEl.addEventListener('click', e => {
        const item = e.target.closest('.suggestion-item');
        if (item) chooseSuggestion(item, section);
    });
}

function chooseSuggestion(el, sourceSection) {
    const name = el.dataset.name;
    const type = el.dataset.type;
    const id = el.dataset.id;
    const targetSection = type === 'tv' ? 'tv' : 'movie';
    const input = targetSection === 'tv' ? tvSearch : movieSearch;
    const suggEl = sourceSection === 'nav' ? navSearchSuggEl : sourceSection === 'tv' ? tvSuggEl : movieSuggEl;
    input.value = name;
    if (type === 'keyword') {
        if (targetSection === 'tv') tvKeywordId = Number(id);
        else movieKeywordId = Number(id);
    }
    suggEl.style.display = 'none';
    if (sourceSection === 'nav') {
        navSearchPanel.classList.remove('open');
        navSearchPanel.setAttribute('aria-hidden', 'true');
        navSearchBtn?.classList.remove('active');
        navSearchBtn?.setAttribute('aria-expanded', 'false');
    }
    if (type === 'tv') switchSection('tvshows');
    else if (type === 'movie' || type === 'actor') switchSection('movies');
    if (type === 'actor') {
        searchByActor(name, targetSection, id).then(() => showBackBtn(targetSection));
    } else {
        const typeSelect = targetSection === 'tv' ? tvSearchType : movieSearchType;
        typeSelect.value = type;
        runSearch(targetSection);
    }
}

// Close suggestions when clicking outside their search areas.
document.addEventListener('click', e => {
    if (!movieSearch.contains(e.target) && !movieSuggEl.contains(e.target)) movieSuggEl.style.display = 'none';
    if (!tvSearch.contains(e.target) && !tvSuggEl.contains(e.target)) tvSuggEl.style.display = 'none';
    if (!navSearchPanel.contains(e.target) && e.target !== navSearchBtn && !navSearchBtn?.contains(e.target)) {
        navSearchSuggEl.style.display = 'none';
    }
});

// ── SEARCH ───────────────────────────────────────────
async function runSearch(section) {
    const isMovie = section === 'movie';
    const input = isMovie ? movieSearch : tvSearch;
    const typeSelect = isMovie ? movieSearchType : tvSearchType;
    const q = input.value.trim();
    if (q.length < 2) { notify('Enter at least 2 characters', 'warning'); return; }

    const type = typeSelect.value;
    if (isMovie) { movieQuery = q; movieFilters = {}; moviePage = 1; }
    else { tvQuery = q; tvFilters = {}; tvPage = 1; }
    updatePlatformButtonsUI('');
    const suggEl = isMovie ? movieSuggEl : tvSuggEl;
    suggEl.style.display = 'none';

    if (type === 'keyword') {
        if (isMovie) { movieKeywordQuery = q; movieQuery = ''; }
        else { tvKeywordQuery = q; tvQuery = ''; }
        showLoading(isMovie ? movieLoading : tvLoading, isMovie ? movieGrid : tvGrid);
        const keywordId = isMovie ? movieKeywordId : tvKeywordId;
        await searchByKeyword(q, section, false, keywordId);
    } else if (type === 'actor') {
        if (isMovie) movieKeywordQuery = '';
        else tvKeywordQuery = '';
        await searchByActor(q, section);
    } else if (type === 'tv') {
        movieKeywordQuery = '';
        switchSection('tvshows');
        showLoading(tvLoading, tvGrid);
        await fetchTVSearch(q);
    } else {
        tvKeywordQuery = '';
        switchSection('movies');
        showLoading(movieLoading, movieGrid);
        await fetchMovieSearch(q);
    }
    showBackBtn(type === 'tv' ? 'tv' : section);
}

function showBackBtn(section) {
    const isMovie = section === 'movie';
    const btnId = isMovie ? 'movie-back-btn' : 'tv-back-btn';
    if ($(btnId)) return;
    const resetBtn = $(isMovie ? 'movie-reset-filters' : 'tv-reset-filters');
    const backBtn = document.createElement('button');
    backBtn.id = btnId;
    backBtn.className = 'pill-btn back-btn';
    backBtn.innerHTML = '<i class="fas fa-arrow-left"></i> Back';
    backBtn.addEventListener('click', () => {
        if (isMovie) resetMovieFilters();
        else resetTVFilters();
    });
    resetBtn.parentNode.insertBefore(backBtn, resetBtn);
}

function hideBackBtn(section) {
    const btn = $(`${section}-back-btn`);
    if (btn) btn.remove();
}

async function fetchSuggestions(q, section) {
    const suggEl = section === 'nav' ? navSearchSuggEl : section === 'tv' ? tvSuggEl : movieSuggEl;
    const requestKey = section === 'nav' ? 'nav' : section;
    const requestId = ++suggestionRequestId[requestKey];
    suggEl.style.display = 'block';
    suggEl.innerHTML = '<div class="suggestion-status"><i class="fas fa-spinner fa-spin"></i> Searching CineHub...</div>';
    try {
        const [data, keywordData] = await Promise.all([
            api('search/multi', { query: q, include_adult: false }),
            api('search/keyword', { query: q, page: 1 })
        ]);
        if (requestId !== suggestionRequestId[requestKey]) return;
        const results = (data.results || []).filter(item =>
            ['movie', 'tv', 'person'].includes(item.media_type)
        );
        const keywords = (keywordData.results || []).slice(0, 4);
        const groups = [
            { type: 'movie', label: 'MOVIES' },
            { type: 'tv', label: 'TV SHOWS' },
            { type: 'actor', label: 'PEOPLE' },
            { type: 'keyword', label: 'KEYWORDS' }
        ];
        const html = groups.map(group => {
            if (group.type === 'keyword') {
                if (!keywords.length) return '';
                return `<div class="suggestion-group"><div class="suggestion-group-title">${group.label}</div>${keywords.map(item => `
                    <button type="button" class="suggestion-item keyword-suggestion" data-name="${escAttr(item.name)}" data-type="keyword" data-id="${item.id}">
                        <span class="suggestion-thumb keyword-thumb"><i class="fas fa-tags" aria-hidden="true"></i></span>
                        <span class="suggestion-copy"><span class="suggestion-name">${escHtml(item.name)}</span><span class="suggestion-sub">Find movies with this keyword</span></span>
                        <span class="suggestion-kind">KEYWORD</span>
                    </button>`).join('')}</div>`;
            }
            const items = results.filter(item => (item.media_type === 'person' ? 'actor' : item.media_type) === group.type).slice(0, 4);
            if (!items.length) return '';
            return `<div class="suggestion-group"><div class="suggestion-group-title">${group.label}</div>${items.map(item => {
                const type = item.media_type === 'person' ? 'actor' : item.media_type;
                const name = item.title || item.name || 'Untitled';
                const date = item.release_date || item.first_air_date || '';
                const imagePath = type === 'actor' ? item.profile_path : item.poster_path;
                const imageUrl = imagePath ? IMG + 'w92' + imagePath : (type === 'actor' ? PLACEHOLDER_AC : PLACEHOLDER);
                const sub = type === 'actor' ? (item.known_for_department || 'Person') : (date.slice(0, 4) || (type === 'tv' ? 'TV show' : 'Movie'));
                return `<button type="button" class="suggestion-item" data-name="${escAttr(name)}" data-type="${type}" data-id="${item.id}">
                    <img class="suggestion-thumb" src="${imageUrl}" alt="" loading="lazy" onerror="this.src='${type === 'actor' ? PLACEHOLDER_AC : PLACEHOLDER}'">
                    <span class="suggestion-copy"><span class="suggestion-name">${escHtml(name)}</span><span class="suggestion-sub">${escHtml(sub)}</span></span>
                    <span class="suggestion-kind">${type === 'actor' ? 'PERSON' : type.toUpperCase()}</span>
                </button>`;
            }).join('')}</div>`;
        }).join('');
        if (!html) {
            suggEl.innerHTML = '<div class="suggestion-status">No matching titles, people, or keywords found</div>';
            return;
        }
        suggEl.innerHTML = html;
        const activeInput = section === 'nav' ? navSearchInput : section === 'tv' ? tvSearch : movieSearch;
        activeInput._activeSuggestionIndex = -1;
        suggEl.style.display = 'block';
    } catch {
        if (requestId === suggestionRequestId[requestKey]) suggEl.innerHTML = '<div class="suggestion-status">Suggestions unavailable. Press Enter to search.</div>';
    }
}

async function searchByActor(name, section, personId = null) {
    const isMovie = section === 'movie';
    if (isMovie) showLoading(movieLoading, movieGrid); else showLoading(tvLoading, tvGrid);
    try {
        let person;
        if (personId) person = { id: personId, name };
        else {
            const pData = await api('search/person', { query: name });
            if (!pData.results.length) { notify('No actor found', 'info'); return; }
            person = pData.results[0];
        }
        const credits = await api(`person/${person.id}/${isMovie ? 'movie' : 'tv'}_credits`);
        const items = (credits.cast || []).sort((a, b) => b.popularity - a.popularity);
        if (isMovie) {
            movieResults = []; movieGrid.innerHTML = '';
            items.forEach(m => movieGrid.appendChild(createCard(m, 'movie')));
            movieLoadMore.style.display = 'none';
        } else {
            tvResults = []; tvGrid.innerHTML = '';
            items.forEach(s => tvGrid.appendChild(createCard(s, 'tv')));
            tvLoadMore.style.display = 'none';
        }
        notify(`${items.length} titles found for ${person.name}`, 'success');
    } catch { notify('Search failed', 'error'); }
    finally {
        if (isMovie) hideLoading(movieLoading, movieGrid);
        else hideLoading(tvLoading, tvGrid);
    }
}

// ── FETCH MOVIES ─────────────────────────────────────
async function fetchMovies(endpoint, more = false) {
    if (!more) { showLoading(movieLoading, movieGrid); movieResults = []; }
    try {
        // For TMDB list endpoints (now_playing, popular) we can't force sort_by
        // But for popular we can use discover with release_date.desc
        let d;
        if (endpoint === 'movie/popular') {
            d = await api('discover/movie', {
                sort_by: 'release_date.desc',
                'vote_count.gte': 50,
                page: moviePage,
            });
        } else {
            d = await api(endpoint, { page: moviePage });
            // Sort results by release date newest first
            if (d.results) {
                d.results.sort((a, b) => {
                    const da = a.release_date || '0000-00-00';
                    const db = b.release_date || '0000-00-00';
                    return db.localeCompare(da);
                });
            }
        }
        movieTotalPages = d.total_pages;
        renderMovies(d.results, !more);
    } catch { notify('Failed to load movies', 'error'); }
    finally { hideLoading(movieLoading, movieGrid); }
}

async function searchByKeyword(query, section, more = false, selectedKeywordId = null) {
    const isMovie = section === 'movie';
    const grid = isMovie ? movieGrid : tvGrid;
    const loading = isMovie ? movieLoading : tvLoading;
    try {
        if (!more) {
            if (isMovie) { moviePage = 1; movieKeywordQuery = query; movieKeywordId = selectedKeywordId || null; }
            else { tvPage = 1; tvKeywordQuery = query; tvKeywordId = selectedKeywordId || null; }
        }
        let keywords;
        if (selectedKeywordId) {
            keywords = [{ id: selectedKeywordId, name: query }];
        } else {
            const keywordData = await api('search/keyword', { query, page: 1 });
            keywords = (keywordData.results || []).slice(0, 5);
        }
        if (!keywords.length) {
            if (isMovie) { movieTotalPages = 1; renderMovies([], !more); }
            else { tvTotalPages = 1; renderTV([], !more); }
            notify('No matching TMDB keywords found', 'info');
            return;
        }
        const page = isMovie ? moviePage : tvPage;
        const endpoint = isMovie ? 'discover/movie' : 'discover/tv';
        const data = await api(endpoint, {
            with_keywords: keywords.map(item => item.id).join('|'),
            sort_by: 'popularity.desc',
            include_adult: false,
            page
        });
        if (isMovie) {
            movieTotalPages = data.total_pages || 1;
            renderMovies(data.results || [], !more);
        } else {
            tvTotalPages = data.total_pages || 1;
            renderTV(data.results || [], !more);
        }
        if (!data.results?.length && !more) notify('No titles found with those keywords', 'info');
    } catch (error) {
        console.error('Keyword search failed:', error);
        notify('Keyword search failed', 'error');
    } finally {
        hideLoading(loading, grid);
    }
}

async function fetchMovieSearch(q, more = false) {
    try {
        const d = await api('search/movie', { query: q, page: moviePage });
        if (!d.results.length) notify('No results found', 'info');
        movieTotalPages = d.total_pages;
        renderMovies(d.results, !more);
    } catch { notify('Search failed', 'error'); }
    finally { hideLoading(movieLoading, movieGrid); }
}

async function fetchMoviesDiscover(more = false) {
    // Sorting by release date needs a minimum vote-count floor, otherwise
    // TMDB surfaces obscure/undated entries ahead of real releases —
    // same guard used elsewhere in the app (fetchMovies' Popular tab, fetchTVSorted).
    let params = { page: moviePage, sort_by: 'primary_release_date.desc', 'vote_count.gte': 20 };
    if (movieFilters.genre)    params.with_genres = movieFilters.genre;
    if (movieFilters.year)     params.primary_release_year = movieFilters.year;
    if (movieFilters.rating)   params['vote_average.gte'] = movieFilters.rating;
    if (movieFilters.language) params.with_original_language = movieFilters.language;
    if (movieFilters.platform) { params.with_watch_providers = movieFilters.platform; params.watch_region = WATCH_REGION; }
    // Age Rating — TMDB discover/movie supports certification filtering natively
    if (movieFilters.ageRating && MOVIE_CERT_DISCOVER_PARAMS[movieFilters.ageRating]) {
        params.certification_country = CERT_REGION;
        Object.assign(params, MOVIE_CERT_DISCOVER_PARAMS[movieFilters.ageRating]);
    }
    try {
        const d = await api('discover/movie', params);
        if (!d.results.length) notify('No movies match filters', 'info');
        movieTotalPages = d.total_pages;
        renderMovies(d.results, !more);
    } catch { notify('Failed to apply filters', 'error'); }
    finally { hideLoading(movieLoading, movieGrid); }
}

// ── FETCH TV ──────────────────────────────────────────
// Popular streaming service network IDs on TMDB:
// Netflix=213, Amazon=1024, Disney+=2739, HBO=49, Apple TV+=2552, Hulu=453, Peacock=3353, Paramount+=4330
const PREMIUM_NETWORKS = '213|1024|2739|49|2552|453|3353|4330';

async function fetchTVShows(endpoint, more = false) {
    if (!more) { showLoading(tvLoading, tvGrid); tvResults = []; }
    try {
        // All default tab loads use the sorted/premium-first logic
        if (!more) {
            await fetchTVSorted(endpoint, false);
            return;
        }
        const d = await api(endpoint, { page: tvPage });
        tvTotalPages = d.total_pages;
        renderTV(d.results, false);
    } catch { notify('Failed to load TV shows', 'error'); }
    finally { hideLoading(tvLoading, tvGrid); }
}

// Fetch TV sorted: newest year first, premium networks prioritised
async function fetchTVSorted(endpoint = 'tv/airing_today', more = false) {
    const currentYear = new Date().getFullYear();
    try {
        // Determine base sort: on_the_air / airing_today → date desc; popular → popularity; top_rated → vote
        let baseSort = 'first_air_date.desc';
        if (endpoint === 'tv/popular')   baseSort = 'popularity.desc';
        if (endpoint === 'tv/top_rated') baseSort = 'vote_average.desc';

        // Fetch 1: premium streaming networks, current + last year, sorted
        const [premiumRes, broadRes] = await Promise.all([
            api('discover/tv', {
                page: tvPage,
                sort_by: baseSort,
                'first_air_date.gte': `${currentYear - 1}-01-01`,
                with_networks: PREMIUM_NETWORKS,
                'vote_count.gte': 10,
            }),
            api('discover/tv', {
                page: tvPage,
                sort_by: baseSort,
                'first_air_date.gte': `${currentYear - 3}-01-01`,
                'vote_count.gte': 20,
            })
        ]);

        // Merge: premium first, then broad, deduplicated
        const seen = new Set();
        const merged = [];
        [...premiumRes.results, ...broadRes.results].forEach(s => {
            if (!seen.has(s.id)) { seen.add(s.id); merged.push(s); }
        });

        // Sort: newest release date first, exact day-level precision
        merged.sort((a, b) => {
            const da = a.first_air_date || '0000-00-00';
            const db = b.first_air_date || '0000-00-00';
            return db.localeCompare(da);
        });

        tvTotalPages = Math.max(premiumRes.total_pages, broadRes.total_pages);
        renderTV(merged, !more);
    } catch { notify('Failed to load TV shows', 'error'); }
    finally { hideLoading(tvLoading, tvGrid); }
}

async function fetchTVSearch(q, more = false) {
    try {
        const d = await api('search/tv', { query: q, page: tvPage });
        if (!d.results.length) notify('No results found', 'info');
        tvTotalPages = d.total_pages;
        renderTV(d.results, !more);
    } catch { notify('Search failed', 'error'); }
    finally { hideLoading(tvLoading, tvGrid); }
}

async function fetchTVDiscover(more = false) {
    // Same vote-count floor as fetchMoviesDiscover — keeps date-sorted
    // results meaningful instead of surfacing obscure/undated entries.
    let params = { page: tvPage, sort_by: 'first_air_date.desc', 'vote_count.gte': 20 };
    if (tvFilters.genre)    params.with_genres = tvFilters.genre;
    if (tvFilters.year)     params.first_air_date_year = tvFilters.year;
    if (tvFilters.rating)   params['vote_average.gte'] = tvFilters.rating;
    if (tvFilters.language) params.with_original_language = tvFilters.language;
    if (tvFilters.platform) { params.with_watch_providers = tvFilters.platform; params.watch_region = WATCH_REGION; }
    try {
        const d = await api('discover/tv', params);
        let results = d.results;
        // Age Rating — TMDB's discover/tv has no certification parameter,
        // so matching shows are resolved (cached) and filtered client-side.
        // Titles with no TMDB content rating are excluded, per spec.
        if (tvFilters.ageRating) {
            const cats = await Promise.all(results.map(s => getCertification(s.id, 'tv')));
            results = results.filter((s, i) => cats[i] === tvFilters.ageRating);
        }
        if (!results.length) notify('No shows match filters', 'info');
        tvTotalPages = d.total_pages;
        renderTV(results, !more);
    } catch { notify('Failed to apply filters', 'error'); }
    finally { hideLoading(tvLoading, tvGrid); }
}

// ── STREAMING PLATFORM FILTER ────────────────────────
// Extends the existing filter system: reuses fetchMoviesDiscover/fetchTVDiscover,
// the filters-bar UI language, and hideBackBtn/resetSearchInput helpers.
function renderPlatformFilters() {
    const containers = [platformMenuFilters, desktopPlatformFilters].filter(Boolean);
    if (!containers.length) return;
    containers.forEach(container => {
        container.innerHTML = '';
        const frag = document.createDocumentFragment();
        STREAMING_PLATFORMS.forEach(p => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'platform-btn';
            btn.dataset.platform = p.id;
            btn.setAttribute('aria-label', p.label);
            btn.title = p.label;
            const logo = document.createElement('span');
            logo.className = 'platform-logo';
            logo.setAttribute('aria-hidden', 'true');
            logo.textContent = p.mark;
            const label = document.createElement('span');
            label.className = 'platform-label';
            label.textContent = p.label;
            btn.append(logo, label);
            btn.addEventListener('click', () => selectStreamingPlatform(p.id));
            frag.appendChild(btn);
        });
        container.appendChild(frag);
    });
}

function updatePlatformButtonsUI(id) {
    [platformMenuFilters, desktopPlatformFilters].forEach(container => {
        container?.querySelectorAll('.platform-btn').forEach(btn => {
            const active = btn.dataset.platform === (id || '');
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
        });
    });
}

// Selecting a platform updates both Movies and TV filters/grids at once, so
// whichever section the user is on (or switches to) already reflects it —
// no manual re-selection needed per section.
function selectStreamingPlatform(id) {
    if (id) {
        movieFilters = { ...movieFilters, platform: id };
        tvFilters    = { ...tvFilters, platform: id };
    } else {
        delete movieFilters.platform;
        delete tvFilters.platform;
    }
    localStorage.setItem(PLATFORM_STORAGE_KEY, id || '');
    updatePlatformButtonsUI(id);

    moviePage = 1; movieQuery = ''; movieKeywordQuery = ''; resetSearchInput(movieSearch, movieSuggEl); hideBackBtn('movie');
    tvPage = 1;    tvQuery = ''; tvKeywordQuery = ''; resetSearchInput(tvSearch, tvSuggEl);       hideBackBtn('tv');

    showLoading(movieLoading, movieGrid);
    showLoading(tvLoading, tvGrid);
    fetchMoviesDiscover();
    fetchTVDiscover();
}

// Clears the platform selection only (used by Reset Filters); does not fetch
// itself since callers already trigger their own fetch right after.
function resetStreamingPlatform() {
    delete movieFilters.platform;
    delete tvFilters.platform;
    localStorage.removeItem(PLATFORM_STORAGE_KEY);
    updatePlatformButtonsUI('');
}

// ── FILTERS ───────────────────────────────────────────
function applyMovieFilters() {
    movieFilters = { genre: movieGenre.value, year: movieYear.value, rating: movieRating.value, language: movieLanguage.value, ageRating: movieAgeRating.value, platform: movieFilters.platform };
    movieQuery = ''; movieKeywordQuery = ''; moviePage = 1;
    resetSearchInput(movieSearch, movieSuggEl);
    showLoading(movieLoading, movieGrid);
    fetchMoviesDiscover();
}

function resetMovieFilters() {
    movieGenre.value = ''; movieYear.value = ''; movieRating.value = '0'; movieLanguage.value = ''; movieAgeRating.value = '';
    movieFilters = {}; movieQuery = ''; movieKeywordQuery = ''; moviePage = 1;
    resetSearchInput(movieSearch, movieSuggEl);
    hideBackBtn('movie');
    resetStreamingPlatform(); // also clear any active platform selection (no extra fetch — reset already fetches below)
    fetchMovies(currentMovieEndpoint);
    notify('Filters reset', 'info');
}

function applyTVFilters() {
    tvFilters = { genre: tvGenre.value, year: tvYear.value, rating: tvRating.value, language: tvLanguage.value, ageRating: tvAgeRating.value, platform: tvFilters.platform };
    tvQuery = ''; tvKeywordQuery = ''; tvPage = 1;
    resetSearchInput(tvSearch, tvSuggEl);
    showLoading(tvLoading, tvGrid);
    fetchTVDiscover();
}

function resetTVFilters() {
    tvGenre.value = ''; tvYear.value = ''; tvRating.value = '0'; tvLanguage.value = ''; tvAgeRating.value = '';
    tvFilters = {}; tvQuery = ''; tvKeywordQuery = ''; tvPage = 1;
    resetSearchInput(tvSearch, tvSuggEl);
    hideBackBtn('tv');
    resetStreamingPlatform(); // also clear any active platform selection (no extra fetch — reset already fetches below)
    fetchTVShows(currentTvEndpoint);
    notify('Filters reset', 'info');
}

async function getRandom(type) {
    const isMovie = type === 'movie';
    if (isMovie) showLoading(movieLoading, movieGrid); else showLoading(tvLoading, tvGrid);
    try {
        const d = await api(`discover/${type}`, { sort_by: 'popularity.desc', page: 1 });
        const maxP = Math.min(d.total_pages, 100);
        const randP = Math.floor(Math.random() * maxP) + 1;
        const d2 = await api(`discover/${type}`, { sort_by: 'popularity.desc', page: randP });
        const item = d2.results[Math.floor(Math.random() * d2.results.length)];
        if (isMovie) renderMovies([item], true);
        else         renderTV([item], true);
    } catch { notify('Failed to get random', 'error'); }
    finally {
        if (isMovie) hideLoading(movieLoading, movieGrid); else hideLoading(tvLoading, tvGrid);
    }
}

// ── LOAD MORE ─────────────────────────────────────────
async function loadMoreMovies() {
    if (currentMovieEndpoint === 'fsplus_catalog') { await loadMoreFsPlusMovies(); return; }
    if (moviePage >= movieTotalPages) return;
    moviePage++;
    movieLoadMore.innerHTML = '<span>Loading…</span>';
    movieLoadMore.disabled = true;
    if      (movieKeywordQuery)                             await searchByKeyword(movieKeywordQuery, 'movie', true, movieKeywordId);
    else if (movieQuery)                                    await fetchMovieSearch(movieQuery, true);
    else if (Object.keys(movieFilters).length)              await fetchMoviesDiscover(true);
    else if (currentMovieEndpoint === 'imdb_top_250')       await fetchImdbTop250(true);
    else if (currentMovieEndpoint === 'superhero_movies')   await fetchSuperheroMovies(true);
    else                                                    await fetchMovies(currentMovieEndpoint, true);
    movieLoadMore.innerHTML = '<span>Load More</span><i class="fas fa-chevron-down"></i>';
    movieLoadMore.disabled = false;
}

async function loadMoreTV() {
    if (tvPage >= tvTotalPages) return;
    tvPage++;
    tvLoadMore.innerHTML = '<span>Loading…</span>';
    tvLoadMore.disabled = true;
    if (tvKeywordQuery)                     await searchByKeyword(tvKeywordQuery, 'tv', true, tvKeywordId);
    else if (tvQuery)                       await fetchTVSearch(tvQuery, true);
    else if (Object.keys(tvFilters).length) await fetchTVDiscover(true);
    else                                    await fetchTVSorted(currentTvEndpoint, true);
    tvLoadMore.innerHTML = '<span>Load More</span><i class="fas fa-chevron-down"></i>';
    tvLoadMore.disabled = false;
}

// ── FS PLUS MOVIE CATALOGUE ──────────────────────────
function getFsPlusCatalogInfo(file) {
    const parts = String(file.path || '').split('/').filter(Boolean);
    const folder = parts.length > 1 ? parts[parts.length - 2] : (file.title || 'Untitled');
    const match = folder.match(/^(.*?)(?:\s*\((18\d{2}|19\d{2}|20\d{2})\))?$/);
    const title = (match?.[1] || folder || file.title || 'Untitled').trim();
    const folderYear = match?.[2] || '';
    const pathYear = parts.slice(1, -1).reverse().find(part => /^(18\\d{2}|19\\d{2}|20\\d{2})$/.test(part)) || '';
    const year = folderYear || pathYear;
    const filename = parts[parts.length - 1] || file.filename || '';
    const qualityMatch = filename.match(/(2160p|4k|1080p|720p|480p|360p)/i);
    const quality = qualityMatch ? qualityMatch[1].toUpperCase() : 'FILE';
    const language = parts[1] || 'Other';
    return { title, year, quality, language };
}
function fsPlusQualityRank(file) {
    const name = String(file.filename || file.path || '');
    const quality = /2160p|4k/i.test(name) ? 5 : /1080p/i.test(name) ? 4 : /720p/i.test(name) ? 3 : /480p/i.test(name) ? 2 : /360p/i.test(name) ? 1 : 0;
    return quality * 10 + (/\\.mp4$/i.test(name) ? 1 : 0);
}
async function loadFsPlusCatalog() {
    if (fsPlusToolbar) fsPlusToolbar.hidden = false;
    if (fsPlusSearchInput) fsPlusSearchInput.value = '';
    fsPlusSearchQuery = '';
    fsPlusPage = 1;
    showLoading(movieLoading, movieGrid);
    if (fsPlusCountLabel) fsPlusCountLabel.textContent = 'Loading FS Plus library…';
    try {
        if (!fsPlusCatalogLoaded) {
            const manifest = await loadFsPlusManifest();
            const grouped = new Map();
            (manifest.movies || []).forEach(file => {
                const info = getFsPlusCatalogInfo(file);
                const key = normalizeFsPlusTitle(info.title) + '|' + info.year;
                if (!grouped.has(key)) grouped.set(key, { key, title: info.title, year: info.year, languages: [], variants: [] });
                const entry = grouped.get(key);
                if (!entry.languages.includes(info.language)) entry.languages.push(info.language);
                entry.variants.push({ ...file, ...info });
            });
            fsPlusCatalog = [...grouped.values()].map(item => {
                item.variants.sort((a, b) => fsPlusQualityRank(b) - fsPlusQualityRank(a));
                item.bestFile = item.variants[0];
                item.qualities = [...new Set(item.variants.map(file => file.quality))];
                return item;
            }).sort((a, b) => a.title.localeCompare(b.title));
            fsPlusCatalogLoaded = true;
        }
        renderFsPlusCatalogPage();
    } catch (error) {
        console.error('FS Plus catalogue failed to load:', error);
        movieGrid.innerHTML = emptyState('FS Plus library could not be loaded.', 'fas fa-exclamation-triangle', 'Please try again in a moment.');
        if (fsPlusCountLabel) fsPlusCountLabel.textContent = 'Library unavailable';
        movieLoadMore.style.display = 'none';
        notify('Could not load the FS Plus movie catalogue', 'error');
    } finally { hideLoading(movieLoading, movieGrid); }
}
function renderFsPlusCatalogPage() {
    if (!fsPlusCatalogLoaded) return;
    const query = normalizeFsPlusTitle(fsPlusSearchQuery);
    fsPlusFiltered = query ? fsPlusCatalog.filter(item =>
        normalizeFsPlusTitle([item.title, item.year, ...item.languages].join(' ')).includes(query)
    ) : fsPlusCatalog;
    const totalPages = Math.max(1, Math.ceil(fsPlusFiltered.length / FSPLUS_PAGE_SIZE));
    fsPlusPage = Math.min(Math.max(1, fsPlusPage), totalPages);
    const visibleCount = Math.min(fsPlusPage * FSPLUS_PAGE_SIZE, fsPlusFiltered.length);
    movieGrid.innerHTML = '';
    const fragment = document.createDocumentFragment();
    fsPlusFiltered.slice(0, visibleCount).forEach(item => fragment.appendChild(createFsPlusCatalogCard(item)));
    movieGrid.appendChild(fragment);
    if (!visibleCount) movieGrid.innerHTML = emptyState('No FS Plus movies found.', 'fas fa-search', 'Try another title or year.');
    moviePage = fsPlusPage;
    movieTotalPages = totalPages;
    movieLoadMore.style.display = visibleCount < fsPlusFiltered.length ? 'block' : 'none';
    if (fsPlusCountLabel) fsPlusCountLabel.textContent = query
        ? `Showing ${visibleCount.toLocaleString()} of ${fsPlusFiltered.length.toLocaleString()} matches · ${fsPlusCatalog.length.toLocaleString()} titles total`
        : `${fsPlusCatalog.length.toLocaleString()} titles · 12,884 scanned video files`;
}
async function loadMoreFsPlusMovies() {
    if (fsPlusPage >= Math.ceil(fsPlusFiltered.length / FSPLUS_PAGE_SIZE)) return;
    fsPlusPage++;
    movieLoadMore.innerHTML = '<span>Loading…</span>';
    movieLoadMore.disabled = true;
    renderFsPlusCatalogPage();
    movieLoadMore.innerHTML = '<span>Load More</span><i class="fas fa-chevron-down"></i>';
    movieLoadMore.disabled = false;
}
function createFsPlusCatalogCard(item) {
    const card = document.createElement('div');
    card.className = 'content-card fsplus-catalog-card';
    const year = item.year || 'Year unknown';
    const languages = item.languages.slice(0, 2).join(' / ');
    const quality = item.bestFile?.quality || 'FILE';
    const versionCount = item.variants.length;
    card.innerHTML = `
        <div class="poster fsplus-catalog-poster">
            <span class="fsplus-poster-mark">FS PLUS</span>
            <strong>${escHtml(item.title)}</strong><small>${escHtml(year)}</small>
        </div>
        <div class="card-info">
            <div class="card-title" title="${escAttr(item.title)}">${escHtml(item.title)}</div>
            <div class="card-meta"><span class="card-year">${escHtml(year)}</span><span class="card-rating"><i class="fas fa-play-circle"></i> Direct</span></div>
            <div class="card-lang"><i class="fas fa-globe"></i> ${escHtml(languages || 'FS Plus')}</div>
            <div class="card-genres"><span class="genre-tag fsplus-quality-tag">${escHtml(quality)}</span>${versionCount > 1 ? `<span class="genre-tag">${versionCount} files</span>` : ''}</div>
        </div>
        <div class="card-actions"><button class="btn-watch fsplus-play-btn" type="button"><i class="fas fa-play"></i> Play</button></div>`;
    const play = () => playFsPlusCatalogItem(item);
    card.addEventListener('click', event => { if (!event.target.closest('button')) play(); });
    card.querySelector('.fsplus-play-btn').addEventListener('click', event => { event.stopPropagation(); play(); });
    return card;
}
function playFsPlusCatalogItem(item) {
    if (!item?.bestFile?.url) { notify('No playable FS Plus file was found for this title.', 'error'); return; }
    resetPlaybackForNewTitle();
    openStreamingModal();
    currentItem = {
        id: 'fsplus-' + item.key, title: item.title, original_title: item.title,
        media_type: 'movie', release_date: item.year ? item.year + '-01-01' : '',
        imdb_id: null, runtimeMin: 100, progress: 0, lastSource: 'FS Plus'
    };
    streamingInfo.innerHTML = `
        <div class="fsplus-detail-panel"><span class="fsplus-poster-mark">FS PLUS LIBRARY</span>
            <h1>${escHtml(item.title)}</h1>
            <p>${escHtml(item.year || 'Release year unavailable')} · ${escHtml(item.languages.join(', '))}</p>
            <p>Playing the best available file: <strong>${escHtml(item.bestFile.quality)}</strong></p>
        </div>`;
    if (playbackTitleLabel) playbackTitleLabel.textContent = item.title;
    playFsPlusFile(item.bestFile, null);
}

// ── RENDER CARDS ─────────────────────────────────────
function renderMovies(items, clear) {
    if (clear) { movieResults = []; movieGrid.innerHTML = ''; }
    const fresh = items.filter(m => !movieResults.some(x => x.id === m.id));
    movieResults = [...movieResults, ...fresh];
    const frag = document.createDocumentFragment();
    fresh.forEach(m => frag.appendChild(createCard(m, 'movie')));
    movieGrid.appendChild(frag);
    // Friendly empty state instead of a blank grid (only on a fresh render)
    if (clear && !movieResults.length) {
        movieGrid.innerHTML = emptyState('Nothing to display yet.', 'fas fa-film', 'Start exploring to discover great movies.');
    }
    movieLoadMore.style.display = moviePage < movieTotalPages ? 'block' : 'none';
    updateWatchlistBtns();
}

function renderTV(items, clear) {
    if (clear) { tvResults = []; tvGrid.innerHTML = ''; }
    const fresh = items.filter(s => !tvResults.some(x => x.id === s.id));
    tvResults = [...tvResults, ...fresh];
    const frag = document.createDocumentFragment();
    fresh.forEach(s => frag.appendChild(createCard(s, 'tv')));
    tvGrid.appendChild(frag);
    // Friendly empty state instead of a blank grid (only on a fresh render)
    if (clear && !tvResults.length) {
        tvGrid.innerHTML = emptyState('Nothing to display yet.', 'fas fa-tv', 'Start exploring to discover great shows.');
    }
    tvLoadMore.style.display = tvPage < tvTotalPages ? 'block' : 'none';
    updateWatchlistBtns();
}

function createCard(item, type) {
    const isMovie = type === 'movie';
    const title   = isMovie ? item.title : item.name;
    const date    = isMovie ? item.release_date : item.first_air_date;
    const year    = date ? date.slice(0, 4) : 'N/A';
    // Format full date e.g. "Mar 15, 2025"
    const fullDate = date ? new Date(date).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' }) : '';
    const rating  = item.vote_average ? item.vote_average.toFixed(1) : 'N/A';
    const poster  = item.poster_path ? `${IMG}w500${item.poster_path}` : PLACEHOLDER;
    // Language display
    const langMap = { en:'English', hi:'Hindi', es:'Spanish', fr:'French', de:'German', ja:'Japanese', ko:'Korean', zh:'Chinese', ar:'Arabic', tr:'Turkish', pt:'Portuguese', ru:'Russian', it:'Italian', th:'Thai' };
    const lang    = item.original_language ? (langMap[item.original_language] || item.original_language.toUpperCase()) : '';

    // Build genre tags — clickable, show up to 2
    const genreMap = isMovie ? movieGenreMap : tvGenreMap;
    const genreIds = (item.genre_ids || []).slice(0, 2);
    const genreTagsHtml = genreIds.length
        ? genreIds.map(id => genreMap[id]
            ? `<span class="genre-tag clickable-genre" data-genre-id="${id}" data-type="${type}" title="Browse ${escHtml(genreMap[id])}">${escHtml(genreMap[id])}</span>`
            : '').join('')
        : '';
    // Row always renders (even with no genres) so the age-rating badge —
    // resolved asynchronously below — has a row to appear in beside the
    // genre tags, per the existing badge layout.
    const genreHtml = `<div class="card-genres">${genreTagsHtml}<span class="age-badge" data-age-badge style="display:none"></span></div>`;

    const card = document.createElement('div');
    card.className = 'content-card';
    card.dataset.id = item.id;
    card.dataset.type = type;

    card.innerHTML = `
        <button class="watchlist-btn ${isInWatchlist(item.id) ? 'added' : ''}" data-id="${item.id}" data-type="${type}" title="Watchlist">
            <i class="fas fa-${isInWatchlist(item.id) ? 'check' : 'bookmark'}"></i>
        </button>
        <img src="${poster}" alt="${escHtml(title)}" class="poster" loading="lazy"
             onerror="this.src='${PLACEHOLDER}'">
        <div class="card-info">
            <div class="card-title" title="${escHtml(title)}">${escHtml(title)}</div>
            <div class="card-meta">
                <span class="card-year">${fullDate || year}</span>
                <span class="card-rating"><i class="fas fa-star"></i> ${rating}</span>
            </div>
            ${lang ? `<div class="card-lang"><i class="fas fa-globe"></i> ${escHtml(lang)}</div>` : ''}
            ${genreHtml}
        </div>
        <div class="card-actions">
            <button class="btn-watch" data-id="${item.id}" data-type="${type}">
                <i class="fas fa-${isMovie ? 'play' : 'list'}"></i> ${isMovie ? 'Watch' : 'Episodes'}
            </button>
            <button class="btn-icon btn-similar" data-id="${item.id}" data-type="${type}" title="Similar">
                <i class="fas fa-film"></i>
            </button>
            <button class="btn-icon btn-cast" data-id="${item.id}" data-type="${type}" title="Cast">
                <i class="fas fa-users"></i>
            </button>
        </div>
    `;

    // Open the title details when any non-action area of the card is clicked.
    // Keep watchlist, similar, cast, and genre controls independent.
    card.addEventListener('click', event => {
        if (event.target.closest('button, .clickable-genre, a')) return;
        if (isMovie) window.openMovieStream(item.id);
        else window.openTVEpisodes(item.id);
    });
    card.querySelector('.watchlist-btn').addEventListener('click', e => {
        e.stopPropagation();
        toggleWatchlist(item.id, type, item);
    });
    card.querySelector('.btn-watch').addEventListener('click', e => {
        e.stopPropagation();
        if (isMovie) window.openMovieStream(item.id);
        else window.openTVEpisodes(item.id);
    });
    card.querySelector('.btn-similar').addEventListener('click', e => {
        e.stopPropagation();
        showSimilar(item.id, type);
    });
    card.querySelector('.btn-cast').addEventListener('click', e => {
        e.stopPropagation();
        showCast(item.id, type);
    });

    // Fix 6 — clickable genre tags filter by genre
    card.querySelectorAll('.clickable-genre').forEach(tag => {
        tag.addEventListener('click', e => {
            e.stopPropagation();
            const genreId = tag.dataset.genreId;
            const tagType = tag.dataset.type;
            if (tagType === 'movie') {
                movieFilters = { genre: genreId };
                moviePage = 1; movieQuery = '';
                resetSearchInput(movieSearch, movieSuggEl);
                switchSection('movies');
                showLoading(movieLoading, movieGrid);
                fetchMoviesDiscover();
                notify(`Browsing genre: ${tag.textContent}`, 'info');
            } else {
                tvFilters = { genre: genreId };
                tvPage = 1; tvQuery = '';
                resetSearchInput(tvSearch, tvSuggEl);
                switchSection('tvshows');
                showLoading(tvLoading, tvGrid);
                fetchTVDiscover();
                notify(`Browsing genre: ${tag.textContent}`, 'info');
            }
        });
    });

    // Age rating badge — resolved asynchronously (cached) so it never
    // blocks the card from rendering; stays hidden if TMDB has no rating.
    // Rendered beside the genre tags (see .card-genres above), not on the poster.
    attachAgeBadge(card, item.id, type);

    return card;
}

// ── STREAMING ─────────────────────────────────────────

function openPlaybackLayer() {
    if (!playbackLayer) return;
    playbackLayer.classList.add('is-open');
    playbackLayer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('cinehub-playing');
}
function closePlaybackLayer() {
    activePlaybackMode = null;
    activeEmbeddedSource = null;
    activeEpisodeRequest++;
    stopStreaming();
    playbackLayer?.classList.remove('is-open');
    playbackLayer?.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('cinehub-playing');
    episodeNavBar.style.display = 'none';
}
function resetPlaybackForNewTitle() {
    activePlaybackMode = null;
    activeEmbeddedSource = null;
    activeEpisodeRequest++;
    activeSeasonRequest++;
    stopStreaming();
    closePlaybackLayerVisualOnly();
    episodeNavBar.style.display = 'none';
    currentItem = null;
    parkTitleStreamingOptions();
    sourcesGrid.innerHTML = '';
    sourceCountBadge.textContent = '';
}
function closePlaybackLayerVisualOnly() {
    playbackLayer?.classList.remove('is-open');
    playbackLayer?.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('cinehub-playing');
}
function parkTitleStreamingOptions() {
    const parking = $('source-options-parking');
    const embedded = $('embedded-sources-section');
    if (parking && embedded) {
        parking.appendChild(embedded);
        embedded.hidden = true;
    }
}
function mountTitleStreamingOptions() {
    const target = streamingInfo.querySelector('[data-title-streaming-options]');
    if (!target) return;
    const embedded = $('embedded-sources-section');
    if (embedded) {
        target.appendChild(embedded);
        embedded.hidden = false;
    }
}

function renderWatchProviderMarkup(regionData, regionCode) {
    if (!regionData) return '<p class="watch-provider-empty">No streaming services are currently listed for this title in your region.</p>';
    const groups = [
        ['Included with subscription', regionData.flatrate || []],
        ['Free / ad-supported', [...(regionData.free || []), ...(regionData.ads || [])]],
        ['Rent', regionData.rent || []],
        ['Buy', regionData.buy || []]
    ].filter(([,items]) => items.length);
    if (!groups.length) return '<p class="watch-provider-empty">No streaming services are currently listed for this title in this region.</p>';
    return groups.map(([label,items]) => {
        const seen = new Set();
        const cards = items.filter(p => !seen.has(p.provider_id) && seen.add(p.provider_id)).map(p => {
            const logo = p.logo_path ? `<img src="${IMG}w92${p.logo_path}" alt="" loading="lazy">` : '';
            const inner = `${logo}<span>${escHtml(p.provider_name)}</span>`;
            return regionData.link
                ? `<a class="watch-provider-card" href="${escAttr(regionData.link)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
                : `<span class="watch-provider-card">${inner}</span>`;
        }).join('');
        return `<div class="watch-provider-group"><h4>${label}</h4><div class="watch-provider-list">${cards}</div></div>`;
    }).join('') + `<p class="watch-provider-region">Availability shown for ${regionCode}. Check the service for current plan and title availability.</p>`;
}
async function loadWatchProviders(type, id, requestId) {
    if (!streamingInfo.querySelector('[data-watch-provider-content]')) return;
    try {
        const data = await api(`${type}/${id}/watch/providers`);
        if (requestId !== activeDetailRequest || !currentItem || currentItem.id != id) return;
        const slot = streamingInfo.querySelector('[data-watch-provider-content]');
        if (!slot) return;
        const region = data.results?.BD ? 'BD' : (data.results?.US ? 'US' : Object.keys(data.results || {})[0]);
        slot.innerHTML = renderWatchProviderMarkup(region ? data.results[region] : null, region || 'your region');
    } catch (err) {
        if (requestId === activeDetailRequest) {
            const slot = streamingInfo.querySelector('[data-watch-provider-content]');
            if (slot) slot.innerHTML = '<p class="watch-provider-empty">Streaming-service availability could not be loaded.</p>';
        }
    }
}

window.openMovieStream = async function(movieId) {
    const requestId = ++activeDetailRequest;
    resetPlaybackForNewTitle();
    streamingInfo.innerHTML = renderStreamingSkeleton();
    openStreamingModal();
    try {
        const movie = await api(`movie/${movieId}`, { append_to_response: 'external_ids,credits,videos,similar,release_dates' });
        if (requestId !== activeDetailRequest) return;
        const imdb = movie.imdb_id || movie.external_ids?.imdb_id || null;
        const saved = continueWatching.find(x => x.id == movieId && x.type === 'movie');
        currentItem = { ...movie, media_type:'movie', imdb_id:imdb, progress:saved?.progress || 0,
            lastSource:saved?.lastSource || null, runtimeMin:movie.runtime || null };
        streamingInfo.innerHTML = buildMovieDetails(movie);
        loadMovieKeywordMatches(movie.id, requestId);
        if (playbackTitleLabel) playbackTitleLabel.textContent = movie.title || 'Movie';
        mountTitleStreamingOptions();
        loadWatchProviders('movie', movieId, requestId);
        if (imdb) {
            renderSources(imdb, 'movie', null, null, saved?.lastSource);
        } else {
            sourcesGrid.innerHTML = '<div class="sources-empty-msg">No embedded sources are available for this title.</div>';
            sourceCountBadge.textContent = '0 players';
        }
        const resumeSeconds = (saved?.progress && movie.runtime) ? (saved.progress / 100) * movie.runtime * 60 : 0;
    } catch(err) {
        if (requestId !== activeDetailRequest) return;
        console.error(err); notify('Failed to load movie details', 'error'); closeStreamingModal();
    }
};

window.openTVEpisodes = async function(showId) {
    const requestId = ++activeDetailRequest;
    resetPlaybackForNewTitle();
    streamingInfo.innerHTML = renderStreamingSkeleton();
    openStreamingModal();
    try {
        const show = await api(`tv/${showId}`, { append_to_response:'external_ids,aggregate_credits,videos,similar,content_ratings' });
        if (requestId !== activeDetailRequest) return;
        const imdb = show.external_ids?.imdb_id || null;
        const seasons = (show.seasons || []).filter(s => s.season_number > 0);
        const saved = continueWatching.find(x => x.id == showId && x.type === 'tv');
        const seasonNumber = seasons.find(s => s.season_number === saved?.season)?.season_number || seasons[0]?.season_number || 1;
        const seasonData = await api(`tv/${showId}/season/${seasonNumber}`);
        if (requestId !== activeDetailRequest) return;
        const initialEpisode = seasonData.episodes?.find(ep => ep.episode_number === (saved?.season === seasonNumber ? saved.episode : 1)) || seasonData.episodes?.[0] || null;
        currentItem = { ...show, media_type:'tv', imdb_id:imdb, showId, season:seasonNumber,
            episode:initialEpisode?.episode_number || 1, totalEpisodes:seasonData.episodes?.length || 0,
            progress:saved?.progress || 0, lastSource:saved?.lastSource || null,
            runtimeMin:initialEpisode?.runtime || show.episode_run_time?.[0] || null };
        streamingInfo.innerHTML = buildTVDetails(show, seasonData.episodes || [], seasonNumber);
        if (playbackTitleLabel) playbackTitleLabel.textContent = show.name || 'Series';
        mountTitleStreamingOptions();
        loadWatchProviders('tv', showId, requestId);
        if (initialEpisode) {
            if (imdb) renderSources(imdb, 'tv', seasonNumber, initialEpisode.episode_number, saved?.lastSource || null);
            else {
                sourcesGrid.innerHTML = '<div class="sources-empty-msg">No embedded sources are available for this series.</div>';
                sourceCountBadge.textContent = '0 players';
            }
            const resumeSeconds = (saved?.progress && currentItem.runtimeMin) ? (saved.progress / 100) * currentItem.runtimeMin * 60 : 0;
        } else {
        }
    } catch(err) {
        if (requestId !== activeDetailRequest) return;
        console.error(err); notify('Failed to load series details', 'error'); closeStreamingModal();
    }
};

// Episode-card skeleton — reused by both the full first-open skeleton
// and the lighter grid-only skeleton shown when switching seasons.
function renderEpisodeCardSkeletons(count = 8) {
    return Array.from({ length: count }).map(() => `
        <div class="episode-card skeleton-episode" aria-hidden="true">
            <div class="skel episode-still"></div>
            <div class="episode-info-text" style="flex:1">
                <div class="skel skel-line" style="width:70%;height:13px;margin-bottom:6px"></div>
                <div class="skel skel-line" style="width:95%;height:10px"></div>
                <div class="skel skel-line" style="width:40%;height:10px"></div>
            </div>
        </div>
    `).join('');
}

// Full episode-selector skeleton — shown the instant a TV show is
// clicked, before its name/poster/overview are even known yet.
function renderEpisodeSelectorSkeleton() {
    return `
        <div class="episode-selector-wrap" aria-busy="true">
            <div class="episode-header">
                <div class="skel episode-show-poster" style="aspect-ratio:2/3"></div>
                <div class="episode-show-info" style="flex:1">
                    <div class="skel skel-line" style="width:50%;height:20px;margin-bottom:10px"></div>
                    <div class="skel skel-line" style="width:100%"></div>
                    <div class="skel skel-line" style="width:85%"></div>
                </div>
            </div>
            <div class="episodes-grid">${renderEpisodeCardSkeletons(6)}</div>
        </div>
    `;
}

async function renderEpisodeSelector(show, imdb, seasonNum, savedSource = null) {
    const saved = continueWatching.find(x => x.id == show.id && x.type === 'tv');
    const poster = show.poster_path ? `${IMG}w200${show.poster_path}` : PLACEHOLDER;

    // Header/season-select are already known at this point — render them
    // for real immediately; only the episode list needs to skeleton-load.
    episodeModalBody.innerHTML = `
        <div class="episode-selector-wrap">
            <div class="episode-header">
                <img src="${poster}" alt="${escHtml(show.name)}" class="episode-show-poster">
                <div class="episode-show-info">
                    <h2>${escHtml(show.name)}</h2>
                    <p>${escHtml((show.overview || '').slice(0, 180))}${show.overview?.length > 180 ? '...' : ''}</p>
                    ${saved ? `<div class="resume-notice"><i class="fas fa-play-circle"></i> Resume from S${saved.season} E${saved.episode} (${Math.round(saved.progress)}%)</div>` : ''}
                </div>
            </div>
            <div class="season-select-wrap">
                <label>Season:</label>
                <select id="season-sel" onchange="changeSeason(${show.id}, '${imdb}', this.value, '${savedSource || ''}')">
                    ${show.seasons.filter(s => s.season_number > 0).map(s => `
                        <option value="${s.season_number}" ${s.season_number == seasonNum ? 'selected' : ''}>
                            ${escHtml(s.name)} (${s.episode_count} eps)
                        </option>
                    `).join('')}
                </select>
            </div>
            <div class="episodes-grid" aria-busy="true">${renderEpisodeCardSkeletons(8)}</div>
        </div>
    `;
    openModal(episodeModal);

    const seasonData = await api(`tv/${show.id}/season/${seasonNum}`);
    const episodesGridEl = episodeModalBody.querySelector('.episodes-grid');
    episodesGridEl.innerHTML = seasonData.episodes.map(ep => {
        const isResume = saved && saved.season == seasonNum && saved.episode == ep.episode_number;
        const still = ep.still_path ? `${IMG}w300${ep.still_path}` : PLACEHOLDER_EP;
        return `
            <div class="episode-card ${isResume ? 'resume-ep' : ''}"
                 onclick="playEpisode(${show.id}, '${imdb}', ${seasonNum}, ${ep.episode_number}, '${savedSource || ''}')">
                <img src="${still}" alt="Ep ${ep.episode_number}" class="episode-still"
                     onerror="this.src='${PLACEHOLDER_EP}'">
                <div class="episode-info-text">
                    <h4>E${ep.episode_number}: ${escHtml(ep.name || '')}</h4>
                    <p>${escHtml((ep.overview || 'No description').slice(0, 80))}...</p>
                    <div class="ep-rating"><i class="fas fa-star"></i> ${ep.vote_average?.toFixed(1) || 'N/A'}</div>
                    ${isResume ? '<span class="resume-badge"><i class="fas fa-play"></i> Resume</span>' : ''}
                </div>
            </div>
        `;
    }).join('');
    episodesGridEl.removeAttribute('aria-busy');
}

window.changeSeason = async function(showId, imdb, seasonNum, savedSource) {
    const show = await api(`tv/${showId}`);
    await renderEpisodeSelector(show, imdb, parseInt(seasonNum), savedSource);
};

window.playEpisode = async function(showId, imdb, season, episode, savedSource = null) {
    closeModal(episodeModal);
    await loadEpisode(showId, imdb, season, episode, savedSource, true);
};

async function loadEpisode(showId, imdb, season, episode, savedSource = null, autoPlayFirstSource = false) {
    const wasPlaybackOpen = !!playbackLayer?.classList.contains('is-open');
    const previousPlaybackMode = activePlaybackMode;
    const previousEmbeddedSource = activeEmbeddedSource;
    const requestId = ++activeEpisodeRequest;
    stopStreaming();
    // Selecting an episode updates its source options under the description.
    // The player layer opens only after the user chooses a source.
    // Keep the season/episode browser visible while a selected episode loads.
    // Movies and legacy TV entry points still use the standard loading skeleton.
    const keepTVDetails = currentItem?.media_type === 'tv' && currentItem?.id == showId &&
        !!streamingInfo.querySelector('.tv-detail-page');
    if (keepTVDetails) {
        const selectedLabel = streamingInfo.querySelector('.tv-selected-episode');
        if (selectedLabel) selectedLabel.textContent = `Loading S${season} E${episode}…`;
    } else {
        streamingInfo.innerHTML = renderStreamingSkeleton();
    }
    sourcesGrid.innerHTML = '';
    if (streamingModal.style.display !== 'flex') openStreamingModal();
    try {
        const show = await api(`tv/${showId}`);
        if (requestId !== activeEpisodeRequest || currentItem?.id != showId) return;
        const seasonData = await api(`tv/${showId}/season/${season}`);
        if (requestId !== activeEpisodeRequest || currentItem?.id != showId) return;
        const totalEps = seasonData.episodes.length;
        const ep = seasonData.episodes.find(e => e.episode_number == episode) || {};
        const saved = continueWatching.find(x => x.id == showId && x.type === 'tv' && x.season == season && x.episode == episode);

        currentItem = {
            ...show,
            ...(currentItem?.media_type === 'tv' && currentItem?.id == showId ? currentItem : {}),
            media_type: 'tv', imdb_id: imdb, showId,
            season, episode, totalEpisodes: totalEps,
            progress: saved?.progress || 0, lastSource: savedSource,
            runtimeMin: ep.runtime || show.episode_run_time?.[0] || null
        };

        currentEpLabel.textContent = `S${season} • E${episode} • ${ep.name || ''}`;
        if (playbackTitleLabel) playbackTitleLabel.textContent = `${show.name || 'Series'} · S${season} E${episode}`;
        const selectedTVLabel = streamingInfo.querySelector('.tv-selected-episode');
        if (selectedTVLabel) selectedTVLabel.textContent = `Selected: S${season} E${episode} • ${ep.name || ''}`;
        prevEpBtn.disabled = episode <= 1;
        nextEpBtn.disabled = episode >= totalEps;
        episodeNavBar.style.display = 'flex';

        if (!streamingInfo.querySelector('.tv-detail-page')) {
            const overview = ep.overview || show.overview || 'No overview.';
            streamingInfo.innerHTML = buildStreamingInfo(show.poster_path, show.name, show.first_air_date?.slice(0,4), show.vote_average, `S${season} E${episode}`, overview, show.backdrop_path);
        }
        if (imdb) renderSources(imdb, 'tv', season, episode, savedSource);
        else sourcesGrid.innerHTML = '<div class="sources-empty-msg">No embedded sources are available for this episode.</div>';

        const epRuntime = ep.runtime || show.episode_run_time?.[0] || null;
        const resumeSeconds = (saved?.progress && epRuntime) ? (saved.progress / 100) * epRuntime * 60 : 0;
        // update-in-place, don't reload the whole website / bounce back to details (rule #16)
        // Keep the player layer open while moving between episodes.
        // Reuse the selected embedded provider when possible.
        if (autoPlayFirstSource) {
            await playDefaultPlayback(showId, true);
            episodeNavBar.style.display = 'flex';
        } else if (wasPlaybackOpen) {
            openPlaybackLayer();
            episodeNavBar.style.display = 'flex';
            if (previousPlaybackMode === 'fsplus') {
                await playDefaultPlayback(showId, true);
            } else if (previousPlaybackMode === 'embedded' && previousEmbeddedSource) {
                playSource(previousEmbeddedSource, showId);
            }
        }
    } catch(err) { if (requestId !== activeEpisodeRequest) return; console.error(err); notify('Failed to load episode', 'error'); closePlaybackLayer(); }
}

function navigateEpisode(dir) {
    if (!currentItem) return;
    const newEp = parseInt(currentItem.episode) + dir;
    if (newEp < 1 || newEp > currentItem.totalEpisodes) return;
    loadEpisode(currentItem.showId, currentItem.imdb_id, currentItem.season, newEp, currentItem.lastSource);
}

function buildMovieDetails(movie) {
    const title = movie.title || 'Untitled';
    const year = movie.release_date?.slice(0, 4) || 'Year unavailable';
    const backdrop = movie.backdrop_path ? `${IMG}original${movie.backdrop_path}` : '';
    const genres = (movie.genres || []).map(g => g.name).filter(Boolean);
    const crew = movie.credits?.crew || [];
    const cast = (movie.credits?.cast || []).slice(0, 14);
    const directors = crew.filter(p => p.job === 'Director').slice(0, 2);
    const writers = crew.filter(p => ['Writer', 'Screenplay', 'Story'].includes(p.job)).slice(0, 4);
    const companies = (movie.production_companies || []).slice(0, 6);
    const trailers = (movie.videos?.results || [])
        .filter(v => v.site === 'YouTube' && ['Trailer', 'Teaser'].includes(v.type))
        .slice(0, 8);
    const recommendations = (movie.similar?.results || []).slice(0, 12);
    const releaseEntries = (movie.release_dates?.results || []);
    const preferredRelease = releaseEntries.find(x => x.iso_3166_1 === 'US') ||
        releaseEntries.find(x => x.iso_3166_1 === 'GB') || releaseEntries[0];
    const certification = preferredRelease?.release_dates?.find(x => x.certification)?.certification || '';
    const runtime = movie.runtime ? `${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m` : 'Not available';
    const releaseDate = movie.release_date || 'Not available';
    const rating = Number(movie.vote_average || 0);
    const voteCount = Number(movie.vote_count || 0);
    const money = value => value ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value) : 'Not available';
    const personImage = path => path ? `${IMG}w185${path}` : PLACEHOLDER;
    const posterImage = path => path ? `${IMG}w342${path}` : PLACEHOLDER;
    const companyMarkup = companies.length ? companies.map(company => `
        <div class="movie-company">
            ${company.logo_path
                ? `<img src="${IMG}w185${company.logo_path}" alt="${escHtml(company.name)}" loading="lazy">`
                : `<span>${escHtml(company.name)}</span>`}
        </div>`).join('') : '<p class="movie-muted">Production information unavailable.</p>';
    const castMarkup = cast.length ? cast.map(person => `
        <article class="movie-cast-card">
            <img src="${personImage(person.profile_path)}" alt="${escHtml(person.name)}" loading="lazy" onerror="this.src='${PLACEHOLDER}'">
            <strong title="${escHtml(person.name)}">${escHtml(person.name)}</strong>
            <span title="${escHtml(person.character || '')}">${escHtml(person.character || 'Cast')}</span>
        </article>`).join('') : '<p class="movie-muted">Cast information unavailable.</p>';
    const trailerMarkup = trailers.length ? trailers.map(video => `
        <a class="movie-trailer-card" href="https://www.youtube.com/watch?v=${encodeURIComponent(video.key)}" target="_blank" rel="noopener noreferrer">
            <div class="movie-trailer-thumb">
                <img src="https://img.youtube.com/vi/${encodeURIComponent(video.key)}/hqdefault.jpg" alt="" loading="lazy">
                <span class="movie-trailer-play"><i class="fas fa-play"></i></span>
            </div>
            <strong>${escHtml(video.name || 'Official Trailer')}</strong>
            <span>${escHtml(video.type || 'Video')}</span>
        </a>`).join('') : '<p class="movie-muted">No trailers are listed for this title.</p>';
    const relatedMarkup = recommendations.length ? recommendations.map(item => `
        <button class="movie-related-card" type="button" data-related-movie="${item.id}" title="Open ${escHtml(item.title || 'movie')}">
            <img src="${posterImage(item.poster_path)}" alt="${escHtml(item.title || 'Movie poster')}" loading="lazy" onerror="this.src='${PLACEHOLDER}'">
            <span>${escHtml(item.title || 'Untitled')}</span>
        </button>`).join('') : '<p class="movie-muted">No similar movies are available yet.</p>';
    const directorText = directors.map(p => p.name).join(', ') || 'Not available';
    const writerText = writers.map(p => p.name).join(', ') || 'Not available';
    const genreText = genres.join(' • ') || 'Genre unavailable';

    return `
        <section class="movie-detail-hero" style="${backdrop ? `background-image:url('${backdrop}')` : ''}">
            <div class="movie-detail-hero-shade"></div>
            <div class="movie-detail-hero-content">
                <div class="movie-detail-kicker">CINEHUB • MOVIE DETAILS</div>
                <h1>${escHtml(title)}</h1>
                <div class="movie-detail-genres">${escHtml(genreText)}</div>
                <div class="movie-detail-meta">
                    <span>${escHtml(year)}</span>
                    <span>${escHtml(runtime)}</span>
                    ${certification ? `<span class="movie-certification">${escHtml(certification)}</span>` : ''}
                    ${rating ? `<span class="movie-rating"><i class="fas fa-star"></i> ${rating.toFixed(1)} <small>/ 10</small></span>` : ''}
                    ${voteCount ? `<span>${voteCount.toLocaleString()} votes</span>` : ''}
                </div>
                <div class="movie-detail-actions">
                    <button class="movie-detail-play" type="button" data-movie-detail-play><i class="fas fa-play"></i> Play</button>
                    <button class="movie-detail-watchlist" type="button" onclick="toggleWatchlist(${Number(movie.id)}, 'movie', currentItem)"><i class="fas fa-bookmark"></i> Watchlist</button>
                </div>
                <p class="movie-detail-overview">${escHtml(movie.overview || 'No overview is available for this movie.')}</p>
                <section class="watch-provider-section"><div class="watch-provider-heading"><h3>Where to Watch</h3><span>Streaming services</span></div><div class="watch-provider-content" data-watch-provider-content><p class="watch-provider-empty">Checking streaming availability…</p></div></section>
          <div class="title-streaming-options" data-title-streaming-options></div>
            </div>
        </section>

        <div class="movie-detail-body">
            <section class="movie-detail-section">
                <div class="movie-detail-section-heading"><h2>Production</h2></div>
                <div class="movie-production-list">${companyMarkup}</div>
            </section>

            <section class="movie-detail-section">
                <div class="movie-detail-section-heading"><h2>Cast</h2></div>
                <div class="movie-cast-list">${castMarkup}</div>
            </section>

            <section class="movie-detail-section">
                <div class="movie-detail-section-heading"><h2>Trailers</h2></div>
                <div class="movie-trailer-list">${trailerMarkup}</div>
            </section>

            <section class="movie-detail-section movie-facts-section">
                <div class="movie-detail-section-heading"><h2>Movie Details</h2></div>
                <dl class="movie-facts">
                    <div><dt>Status</dt><dd>${escHtml(movie.status || 'Not available')}</dd></div>
                    <div><dt>Release Info</dt><dd>${escHtml(releaseDate)}</dd></div>
                    <div><dt>Runtime</dt><dd>${escHtml(runtime)}</dd></div>
                    <div><dt>Director</dt><dd>${escHtml(directorText)}</dd></div>
                    <div><dt>Writer</dt><dd>${escHtml(writerText)}</dd></div>
                    <div><dt>Original Language</dt><dd>${escHtml((movie.original_language || 'N/A').toUpperCase())}</dd></div>
                    <div><dt>Budget</dt><dd>${money(movie.budget)}</dd></div>
                    <div><dt>Revenue</dt><dd>${money(movie.revenue)}</dd></div>
                </dl>
            </section>

            <section class="movie-detail-section">
                <div class="movie-detail-section-heading"><h2>More Like This</h2></div>
                <div class="movie-related-list">${relatedMarkup}</div>
            </section>

            <section class="movie-detail-section" data-keyword-recommendations-section>
                <div class="movie-detail-section-heading"><h2>If you liked ${escHtml(title)}, you might also like...</h2></div>
                <div class="movie-keyword-list" data-keyword-movie-list></div>
            </section>
        </div>
    `;
}


function buildTVDetails(show, episodes = [], activeSeason = 1) {
    const year = show.first_air_date?.slice(0,4) || 'Year unavailable';
    const endYear = show.last_air_date?.slice(0,4);
    const yearLabel = year + (endYear && endYear !== year ? `–${endYear}` : '');
    const genres = (show.genres || []).map(g => g.name).filter(Boolean);
    const cast = (show.aggregate_credits?.cast || []).slice(0,14);
    const creators = (show.created_by || []).map(p => p.name).filter(Boolean);
    const networks = (show.networks || []).slice(0,6);
    const trailers = (show.videos?.results || []).filter(v => v.site === 'YouTube' && ['Trailer','Teaser'].includes(v.type)).slice(0,8);
    const recommendations = (show.similar?.results || []).slice(0,12);
    const ratings = show.content_ratings?.results || [];
    const cert = (ratings.find(x => x.iso_3166_1 === 'US') || ratings.find(x => x.iso_3166_1 === 'GB') || ratings[0])?.rating || '';
    const seasons = (show.seasons || []).filter(s => s.season_number > 0);
    const runtime = show.episode_run_time?.[0];
    const personImg = p => p ? `${IMG}w185${p}` : PLACEHOLDER;
    const posterImg = p => p ? `${IMG}w342${p}` : PLACEHOLDER;
    const networkHtml = networks.length ? networks.map(n => `<div class="movie-company tv-network">${n.logo_path ? `<img src="${IMG}w185${n.logo_path}" alt="${escHtml(n.name)}" loading="lazy">` : `<span>${escHtml(n.name)}</span>`}</div>`).join('') : '<p class="movie-muted">Network information unavailable.</p>';
    const castHtml = cast.length ? cast.map(p => {
        const role = (p.roles || []).map(r => r.character).filter(Boolean).join(', ') || p.character || 'Cast';
        return `<article class="movie-cast-card"><img src="${personImg(p.profile_path)}" alt="${escHtml(p.name)}" loading="lazy" onerror="this.src='${PLACEHOLDER}'"><strong title="${escHtml(p.name)}">${escHtml(p.name)}</strong><span title="${escHtml(role)}">${escHtml(role)}</span></article>`;
    }).join('') : '<p class="movie-muted">Cast information unavailable.</p>';
    const trailerHtml = trailers.length ? trailers.map(v => `<a class="movie-trailer-card" href="https://www.youtube.com/watch?v=${encodeURIComponent(v.key)}" target="_blank" rel="noopener noreferrer"><div class="movie-trailer-thumb"><img src="https://img.youtube.com/vi/${encodeURIComponent(v.key)}/hqdefault.jpg" alt="" loading="lazy"><span class="movie-trailer-play"><i class="fas fa-play"></i></span></div><strong>${escHtml(v.name || 'Official Trailer')}</strong><span>${escHtml(v.type || 'Video')}</span></a>`).join('') : '<p class="movie-muted">No trailers are listed for this series.</p>';
    const relatedHtml = recommendations.length ? recommendations.map(item => `<button class="movie-related-card" type="button" data-related-tv="${item.id}"><img src="${posterImg(item.poster_path)}" alt="${escHtml(item.name || 'Series poster')}" loading="lazy" onerror="this.src='${PLACEHOLDER}'"><span>${escHtml(item.name || 'Untitled')}</span></button>`).join('') : '<p class="movie-muted">No similar series are available yet.</p>';
    const seasonTabs = seasons.map(s => `<button type="button" class="tv-season-poster-card ${s.season_number === activeSeason ? 'active' : ''}" data-tv-season="${s.season_number}" aria-label="Open ${escHtml(s.name || `Season ${s.season_number}`)}">
        <span class="tv-season-poster"><img src="${s.poster_path ? IMG+'w342'+s.poster_path : (show.poster_path ? IMG+'w342'+show.poster_path : PLACEHOLDER)}" alt="" loading="lazy" onerror="this.src='${PLACEHOLDER}'"><span class="tv-season-poster-shade"></span><span class="tv-season-poster-number">SEASON ${s.season_number}</span></span>
        <strong>${escHtml(s.name || `Season ${s.season_number}`)}</strong>
    </button>`).join('');
    const episodeHtml = episodes.length ? episodes.map(ep => `<button type="button" class="tv-episode-card" data-tv-episode="${ep.episode_number}" data-tv-season-number="${activeSeason}">
        <div class="tv-episode-still"><img src="${ep.still_path ? IMG+'w300'+ep.still_path : PLACEHOLDER_EP}" alt="" loading="lazy" onerror="this.src='${PLACEHOLDER_EP}'"><span class="tv-episode-number">S${activeSeason} E${ep.episode_number}</span><span class="tv-episode-play"><i class="fas fa-play"></i></span></div>
        <div class="tv-episode-copy"><strong>${escHtml(ep.name || `Episode ${ep.episode_number}`)}</strong><p>${escHtml(ep.overview || 'Episode description unavailable.')}</p><small>${ep.runtime || runtime ? `${ep.runtime || runtime}m` : ''}${ep.air_date ? ` • ${escHtml(ep.air_date)}` : ''}</small></div>
    </button>`).join('') : '<p class="movie-muted">No episode information is available for this season.</p>';
    const firstSeason = seasons.find(s => s.season_number === activeSeason);
    const firstEpisode = episodes[0];
    const score = Number(show.vote_average || 0);
    const votes = Number(show.vote_count || 0);
    const backdrop = show.backdrop_path ? `${IMG}original${show.backdrop_path}` : '';
    return `<div class="tv-detail-page">
      <section class="movie-detail-hero tv-detail-hero" style="${backdrop ? `background-image:url('${backdrop}')` : ''}">
        <div class="movie-detail-hero-shade"></div><div class="movie-detail-hero-content">
          <div class="movie-detail-kicker">CINEHUB • SERIES DETAILS</div><h1>${escHtml(show.name || 'Untitled Series')}</h1>
          <div class="movie-detail-genres">${escHtml(genres.join(' • ') || 'Genre unavailable')}</div>
          <div class="movie-detail-actions">
            <button class="movie-detail-play" type="button" data-tv-play-first ${firstEpisode ? '' : 'disabled'}><i class="fas fa-play"></i> ${firstEpisode ? `Play S${activeSeason} E${firstEpisode.episode_number}` : 'Choose an episode'}</button>
            <button class="movie-detail-watchlist" type="button" onclick="toggleWatchlist(${Number(show.id)}, 'tv', currentItem)"><i class="fas fa-bookmark"></i> Watchlist</button>
          </div>
          <div class="movie-detail-meta tv-detail-meta"><span>${escHtml(yearLabel)}</span>${cert ? `<span class="movie-certification">${escHtml(cert)}</span>` : ''}${score ? `<span class="movie-rating"><i class="fas fa-star"></i> ${score.toFixed(1)} <small>/ 10</small></span>` : ''}${votes ? `<span>${votes.toLocaleString()} votes</span>` : ''}<span>${escHtml(show.status || 'Status unavailable')}</span></div>
          <p class="movie-detail-overview tv-detail-overview">${escHtml(show.overview || 'No overview is available for this series.')}</p><button class="tv-overview-more" type="button" data-tv-overview-more>Show More</button>
          <section class="watch-provider-section"><div class="watch-provider-heading"><h3>Where to Watch</h3><span>Streaming services</span></div><div class="watch-provider-content" data-watch-provider-content><p class="watch-provider-empty">Checking streaming availability…</p></div></section>
          <div class="title-streaming-options" data-title-streaming-options></div>
        </div>
      </section>
      <div class="movie-detail-body tv-detail-body">
        <div class="tv-series-title-row"><h2>${escHtml(show.name || 'Untitled Series')}</h2><div><span>${escHtml(year)}</span><span>${escHtml(endYear || (show.status === 'Ended' ? year : ''))}</span></div></div>
        <section class="movie-detail-section"><div class="movie-detail-section-heading"><h2>Networks</h2></div><div class="movie-production-list">${networkHtml}</div></section>
        <section class="movie-detail-section"><div class="movie-detail-section-heading"><h2>Cast</h2></div><div class="movie-cast-list">${castHtml}</div></section>
        <section class="movie-detail-section"><div class="movie-detail-section-heading"><h2>Trailers</h2></div><div class="movie-trailer-list">${trailerHtml}</div></section>
        <section class="movie-detail-section tv-seasons-section">
          <div class="tv-series-heading"><div><h2>Seasons</h2><span class="tv-season-count">${seasons.length} ${seasons.length === 1 ? 'season' : 'seasons'}</span></div><button type="button" class="tv-posters-toggle" data-tv-posters-toggle>Posters</button></div>
          <div class="tv-season-tabs tv-season-poster-mode">${seasonTabs}</div>
          <div class="tv-season-heading"><h3>${escHtml(firstSeason?.name || `Season ${activeSeason}`)}</h3><span>${firstSeason?.episode_count || episodes.length} episodes</span></div>
          <div class="tv-episodes-list" data-tv-episodes-list>${episodeHtml}</div>
        </section>
        <section class="movie-detail-section"><div class="movie-detail-section-heading"><h2>Show Details</h2></div><dl class="movie-facts">
          <div><dt>Status</dt><dd>${escHtml(show.status || 'Not available')}</dd></div><div><dt>Release Info</dt><dd>${escHtml(yearLabel)}</dd></div>
          <div><dt>Certification</dt><dd>${escHtml(cert || 'Not available')}</dd></div><div><dt>Origin Country</dt><dd>${escHtml((show.origin_country || []).join(', ') || 'Not available')}</dd></div>
          <div><dt>Original Language</dt><dd>${escHtml((show.original_language || '').toUpperCase() || 'Not available')}</dd></div>
          <div><dt>Creators</dt><dd>${escHtml(creators.join(', ') || 'Not available')}</dd></div><div><dt>Episode Runtime</dt><dd>${runtime ? `${runtime} min` : 'Not available'}</dd></div>
          <div><dt>Seasons</dt><dd>${show.number_of_seasons || seasons.length}</dd></div><div><dt>Total Episodes</dt><dd>${show.number_of_episodes || 'Not available'}</dd></div>
        </dl></section>
        <section class="movie-detail-section"><div class="movie-detail-section-heading"><h2>More Like This</h2></div><div class="movie-related-list">${relatedHtml}</div></section>
      </div></div>`;
}

// Streaming-info skeleton — mirrors buildStreamingInfo()'s exact markup
// (backdrop / poster / title / meta / overview) so nothing shifts when
// the real details replace it.
function renderStreamingSkeleton() {
    return `
        <div class="streaming-hero skeleton-hero">
            <div class="streaming-hero-overlay"></div>
            <div class="streaming-hero-content">
                <div class="skel streaming-poster"></div>
                <div class="streaming-details" aria-hidden="true">
                    <div class="skel skel-line" style="width:55%;height:22px;margin-bottom:12px"></div>
                    <div class="skel skel-line" style="width:35%;height:13px;margin-bottom:12px"></div>
                    <div class="skel skel-line" style="width:100%"></div>
                    <div class="skel skel-line" style="width:96%"></div>
                    <div class="skel skel-line" style="width:70%"></div>
                </div>
            </div>
        </div>
    `;
}


// EMBEDDED providers list. Rendering this NEVER plays anything — unlike
// the old behavior, an embedded provider is only ever loaded when the
// user explicitly clicks its card (rule: embedded sources must always be
// manually selected, never auto-selected/auto-fallback-to).
function renderSources(imdb, type, season, episode, lastSource) {
    sourcesGrid.innerHTML = '';
    sourceCountBadge.textContent = `${SOURCES.length} players`;
    const tmdbId = currentItem?.id;

    SOURCES.forEach((source, index) => {
        const card = document.createElement('div');
        const displayLabel = `Source ${index + 1}`;
        card.className = 'source-card';
        if (lastSource === source.name) card.classList.add('last-used');
        card.innerHTML = `
            ${source.recommended ? '<span class="source-star"><i class="fas fa-star"></i></span>' : ''}
            <div class="source-card-name">${displayLabel}</div>
            <div class="source-card-cta"><i class="fas fa-play-circle"></i> Click to play</div>
        `;
        card.addEventListener('click', () => playSource(source, tmdbId));
        sourcesGrid.appendChild(card);
    });
}

function getEmbeddedSourceLabel(source) {
    const provider = typeof source === 'string'
        ? SOURCES.find(item => item.name === source)
        : source;
    const index = SOURCES.indexOf(provider);
    return index >= 0 ? `Source ${index + 1}` : 'Source';
}

function playSource(source, tmdbId, autoLoad = false) {
    if (!currentItem) return;
    const displayLabel = getEmbeddedSourceLabel(source);
    activePlaybackMode = 'embedded';
    activeEmbeddedSource = source;
    const url = source.getUrl(currentItem.imdb_id, currentItem.media_type, currentItem.season, currentItem.episode, tmdbId || currentItem.id);
    if (!url) { notify(`${getEmbeddedSourceLabel(source)} unavailable for this title`, 'warning'); return; }
    openPlaybackLayer();

    playerWrap.style.display = 'block';
    // Don't set the iframe src yet — show a facade first. This stops
    // third-party ad/popup scripts from firing on load or on incidental
    // hover; the real iframe is only created once the user clicks Play
    // (see loadPendingSource).
    pendingPlayback = { source, url };
    playerIframeWrap.innerHTML = `
        <div class="player-facade" onclick="loadPendingSource()">
            <div class="player-facade-btn"><i class="fas fa-play"></i></div>
            <div class="player-facade-label">Click to play via ${displayLabel}</div>
        </div>
    `;
    nowPlayingLabel.textContent = currentItem.title || currentItem.name || 'Now Playing';
    activeSourceName.textContent = displayLabel;
    if (activeQuality) activeQuality.textContent = '';
    currentItem.lastSource = source.name;
    playerWrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    // Save to continue watching
    saveContinue(currentItem, source.name);

    // Primary Play actions start Source 1 immediately. Manual source-card
    // selections keep the click-to-load facade.
    if (autoLoad) window.loadPendingSource();
}

// Actually loads the iframe for the pending source. Only runs on an
// explicit user click on the facade button.
//
// Two-stage load, deliberately: creating the iframe synchronously inside
// the click handler and pointing it straight at the ad-supported source
// lets that source's on-load popup script inherit the click's "user
// activation" state, so the browser treats its window.open() as
// legitimate and lets it through — even though the user never actually
// clicked inside that page. Loading a blank iframe first, then setting
// the real src from a setTimeout callback (a separate task), breaks that
// inheritance: by the time the source's script runs there's no live user
// gesture for it to ride, so its popup call gets blocked like any other
// unsolicited one.
window.loadPendingSource = function() {
    if (!pendingPlayback) return;
    const { source, url } = pendingPlayback;
    playerIframeWrap.innerHTML = `
        <iframe id="active-player-iframe" src="about:blank" allowfullscreen scrolling="no"
            referrerpolicy="no-referrer"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            frameborder="0"></iframe>
    `;
    const iframe = $('active-player-iframe');
    setTimeout(() => { if (iframe) iframe.src = url; }, 60);
    notify(`Streaming via ${getEmbeddedSourceLabel(source)}`, 'success');
    // Start tracking real elapsed watch time so the progress bar actually
    // advances instead of staying frozen (see startProgressTracking).
    startProgressTracking();
    pendingPlayback = null;
};


// ── FS PLUS DIRECT PLAYBACK ──────────────────────────
// FS Plus is the preferred provider. It is intentionally not shown in
// the source picker; Source 1 is used only when no matching file exists
// or the browser cannot play the discovered file.
function normalizeFsPlusTitle(value) {
    return String(value || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

async function loadFsPlusManifest() {
    const now = Date.now();
    if (fsPlusManifestPromise && now - fsPlusManifestFetchedAt < 30000) {
        return fsPlusManifestPromise;
    }

    fsPlusManifestFetchedAt = now;
    const manifestUrl = `https://raw.githubusercontent.com/sarker908/cinehubott/main/data/fsplus.json?updated=${now}`;
    fsPlusManifestPromise = fetch(manifestUrl, { cache: 'no-store' })
        .then(response => {
            if (!response.ok) throw new Error('FS Plus index is not available');
            return response.json();
        })
        .catch(error => {
            fsPlusManifestPromise = null;
            fsPlusManifestFetchedAt = 0;
            throw error;
        });
    return fsPlusManifestPromise;
}

function scoreFsPlusTitle(candidate, target, targetYear) {
    const a = normalizeFsPlusTitle(candidate.title);
    const b = normalizeFsPlusTitle(target);
    if (!a || !b) return -1;
    let score = 0;
    if (a === b) score = 100;
    else if (a.includes(b) || b.includes(a)) score = Math.min(a.length, b.length) >= 5 ? 84 : 45;
    else {
        const aa = new Set(a.split(' '));
        const bb = new Set(b.split(' '));
        const overlap = [...aa].filter(token => bb.has(token)).length;
        const ratio = overlap / Math.max(aa.size, bb.size);
        if (ratio >= 0.8 && overlap >= 2) score = 75 + ratio * 10;
    }
    if (targetYear && candidate.year) {
        if (Number(candidate.year) === Number(targetYear)) score += 12;
        else score -= 28;
    }
    return score;
}

async function findFsPlusMatch(item) {
    const manifest = await loadFsPlusManifest();
    if (item.media_type === 'movie') {
        const targetYear = Number((item.release_date || '').slice(0, 4)) || null;
        const targets = [item.title, item.original_title].filter(Boolean);
        let best = null, bestScore = -1;
        for (const file of manifest.movies || []) {
            const score = Math.max(...targets.map(title => scoreFsPlusTitle(file, title, targetYear)));
            if (score > bestScore) { best = file; bestScore = score; }
        }
        return bestScore >= 84 ? best : null;
    }

    const targetYear = Number((item.first_air_date || '').slice(0, 4)) || null;
    const targets = [item.name, item.original_name].filter(Boolean);
    let best = null, bestScore = -1;
    for (const file of manifest.episodes || []) {
        if (Number(file.season) !== Number(item.season) ||
            Number(file.episode) !== Number(item.episode)) continue;
        const score = Math.max(...targets.map(title => scoreFsPlusTitle({title:file.show,year:file.year}, title, targetYear)));
        if (score > bestScore) { best = file; bestScore = score; }
    }
    return bestScore >= 84 ? best : null;
}

function formatFsPlusTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
    const total = Math.floor(seconds);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    return hours
        ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
        : `${minutes}:${String(secs).padStart(2, '0')}`;
}

function playFsPlusFileNativeFallback(file, fallbackId, resumeAt = 0) {
    if (!currentItem || !file?.url) return false;
    const itemAtStart = currentItem;
    activePlaybackMode = 'fsplus';
    activeEmbeddedSource = null;
    openPlaybackLayer();
    playerWrap.style.display = 'block';
    playerIframeWrap.innerHTML = `
        <div class="fsplus-player" tabindex="0" aria-label="CineHub media player">
            <video class="fsplus-native-video" playsinline preload="metadata"></video>
            <div class="fsplus-controls" aria-label="Playback controls">
                <div class="fsplus-seek-row">
                    <input class="fsplus-seek" type="range" min="0" max="1000" value="0" step="1" aria-label="Seek">
                </div>
                <div class="fsplus-control-row">
                    <button class="fsplus-control-btn fsplus-play" type="button" aria-label="Play"><i class="fas fa-play"></i></button>
                    <span class="fsplus-time"><span class="fsplus-current-time">0:00</span><span class="fsplus-time-divider"> / </span><span class="fsplus-duration">0:00</span></span>
                    <div class="fsplus-volume-group">
                        <input class="fsplus-volume" type="range" min="0" max="1" value="1" step="0.05" aria-label="Volume">
                        <button class="fsplus-control-btn fsplus-mute" type="button" aria-label="Mute"><i class="fas fa-volume-up"></i></button>
                    </div>
                    <div class="fsplus-subtitle-group">
                        <select class="fsplus-subtitle-select" aria-label="Subtitle track"><option value="">Subtitles off</option></select>
                        <label class="fsplus-control-btn fsplus-subtitle-file" title="Load subtitle file" aria-label="Load subtitle file"><i class="fas fa-file-upload"></i><input class="fsplus-subtitle-input" type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" multiple></label>
                        <label class="fsplus-control-btn fsplus-subtitle-folder" title="Load subtitle folder" aria-label="Load subtitle folder"><i class="fas fa-folder-open"></i><input class="fsplus-subtitle-folder-input" type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" webkitdirectory directory multiple></label>
                    </div>
                    <button class="fsplus-control-btn fsplus-download" type="button" aria-label="Download video" title="Download video"><i class="fas fa-download"></i></button>
                    <select class="fsplus-speed" aria-label="Playback speed">
                        <option value="0.5">0.5×</option><option value="0.75">0.75×</option>
                        <option value="1" selected>1×</option><option value="1.25">1.25×</option>
                        <option value="1.5">1.5×</option><option value="1.75">1.75×</option><option value="2">2×</option>
                    </select>
                    <button class="fsplus-control-btn fsplus-fullscreen" type="button" aria-label="Fullscreen"><i class="fas fa-expand"></i></button>
                </div>
            </div>
        </div>
    `;
    const player = playerIframeWrap.querySelector('.fsplus-player');
    const video = playerIframeWrap.querySelector('.fsplus-native-video');
    const playBtn = playerIframeWrap.querySelector('.fsplus-play');
    const seek = playerIframeWrap.querySelector('.fsplus-seek');
    const currentTime = playerIframeWrap.querySelector('.fsplus-current-time');
    const duration = playerIframeWrap.querySelector('.fsplus-duration');
    const volume = playerIframeWrap.querySelector('.fsplus-volume');
    const muteBtn = playerIframeWrap.querySelector('.fsplus-mute');
    const speed = playerIframeWrap.querySelector('.fsplus-speed');
    const fullscreenBtn = playerIframeWrap.querySelector('.fsplus-fullscreen');
    const downloadBtn = playerIframeWrap.querySelector('.fsplus-download');
    const subtitleSelect = playerIframeWrap.querySelector('.fsplus-subtitle-select');
    const subtitleInput = playerIframeWrap.querySelector('.fsplus-subtitle-input');
    const subtitleFolderInput = playerIframeWrap.querySelector('.fsplus-subtitle-folder-input');
    const subtitleTrackUrls = [];
    const localSubtitleTracks = [];
    let fallbackStarted = false;

    const syncPlayButton = () => {
        const playing = !video.paused;
        playBtn.innerHTML = playing ? '<i class="fas fa-pause"></i>' : '<i class="fas fa-play"></i>';
        playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    };
    const syncVolumeButton = () => {
        const muted = video.muted || video.volume === 0;
        muteBtn.innerHTML = muted
            ? '<i class="fas fa-volume-mute"></i>'
            : video.volume < 0.5 ? '<i class="fas fa-volume-down"></i>' : '<i class="fas fa-volume-up"></i>';
        muteBtn.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
        muteBtn.title = muted ? 'Unmute' : 'Mute';
    };
    playBtn.addEventListener('click', () => video.paused ? video.play().catch(() => {}) : video.pause());
    video.addEventListener('click', () => video.paused ? video.play().catch(() => {}) : video.pause());
    video.addEventListener('play', syncPlayButton);
    video.addEventListener('pause', syncPlayButton);
    const syncSeekSlider = () => {
        const pct = Number.isFinite(video.duration) && video.duration > 0
            ? Math.min(100, Math.max(0, (video.currentTime / video.duration) * 100))
            : 0;
        seek.style.background = `linear-gradient(to right,#e50914 0%,#e50914 ${pct}%,rgba(255,255,255,.24) ${pct}%,rgba(255,255,255,.24) 100%)`;
    };
    video.addEventListener('loadedmetadata', () => {
        duration.textContent = formatFsPlusTime(video.duration);
        seek.max = Math.max(1, Math.floor(video.duration * 10));
        if (Number.isFinite(resumeAt) && resumeAt > 0 && resumeAt < video.duration) {
            video.currentTime = resumeAt;
        }
        syncSeekSlider();
    });
    video.addEventListener('timeupdate', () => {
        currentTime.textContent = formatFsPlusTime(video.currentTime);
        if (!seek.matches(':active') && Number.isFinite(video.duration) && video.duration > 0) {
            seek.value = Math.floor(video.currentTime * 10);
        }
        syncSeekSlider();
    });
    seek.addEventListener('input', () => {
        if (Number.isFinite(video.duration)) video.currentTime = Number(seek.value) / 10;
        syncSeekSlider();
    });
    const syncVolumeSlider = () => {
        const pct = Math.round(video.volume * 100);
        volume.style.background = `linear-gradient(to right,#e50914 0%,#e50914 ${pct}%,rgba(255,255,255,.24) ${pct}%,rgba(255,255,255,.24) 100%)`;
    };
    syncVolumeSlider();
    syncSeekSlider();
    volume.addEventListener('input', () => {
        video.volume = Number(volume.value);
        video.muted = video.volume === 0;
        syncVolumeButton();
        syncVolumeSlider();
    });
    muteBtn.addEventListener('click', () => {
        if (video.muted || video.volume === 0) {
            video.muted = false;
            if (video.volume === 0) video.volume = 0.65;
            volume.value = String(video.volume);
        } else {
            video.muted = true;
        }
        syncVolumeButton();
        syncVolumeSlider();
    });

    const toWebVtt = (raw, isVtt) => {
        let text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
        if (isVtt) return text.startsWith('WEBVTT') ? text : 'WEBVTT\n\n' + text;
        text = text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
        return 'WEBVTT\n\n' + text;
    };
    const addSubtitleFiles = async files => {
        const validFiles = Array.from(files || []).filter(file => /\.(srt|vtt)$/i.test(file.name));
        if (!validFiles.length) {
            notify('Choose an .srt or .vtt subtitle file.', 'warning');
            return;
        }
        const existing = new Set(Array.from(subtitleSelect.options).map(option => option.textContent.toLowerCase()));
        const mediaName = decodeURIComponent((file.url.split('/').pop() || '').split('?')[0]).toLowerCase();
        const titleKey = (itemAtStart.title || itemAtStart.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
        let added = 0;
        for (const subtitleFile of validFiles) {
            if (existing.has(subtitleFile.name.toLowerCase())) continue;
            try {
                const raw = await subtitleFile.text();
                const vtt = toWebVtt(raw, /\.vtt$/i.test(subtitleFile.name));
                const blobUrl = URL.createObjectURL(new Blob([vtt], {type:'text/vtt;charset=utf-8'}));
                subtitleTrackUrls.push(blobUrl);
                const track = document.createElement('track');
                track.kind = 'subtitles';
                track.label = subtitleFile.name;
                track.srclang = 'und';
                track.src = blobUrl;
                video.appendChild(track);
                localSubtitleTracks.push(track.track);
                const option = document.createElement('option');
                option.value = String(localSubtitleTracks.length - 1);
                option.textContent = subtitleFile.name;
                subtitleSelect.appendChild(option);
                const subtitleKey = subtitleFile.name.toLowerCase().replace(/[^a-z0-9]+/g, '');
                if ((subtitleKey.length > 4 && mediaName.includes(subtitleKey)) || (titleKey && subtitleKey.includes(titleKey))) option.dataset.match = '1';
                existing.add(subtitleFile.name.toLowerCase());
                added++;
            } catch (error) {
                console.warn('Could not read subtitle file:', subtitleFile.name, error);
            }
        }
        if (added) {
            const options = Array.from(subtitleSelect.options);
            const best = options.findIndex(option => option.dataset.match === '1');
            const selected = best > 0 ? options[best] : options[options.length - 1];
            subtitleSelect.value = selected.value;
            subtitleSelect.dispatchEvent(new Event('change'));
            notify(added + ' subtitle file(s) loaded.', 'success');
        } else {
            notify('No new subtitle files were loaded.', 'warning');
        }
    };
    subtitleSelect.addEventListener('change', () => {
        Array.from(video.textTracks).forEach(track => { track.mode = 'disabled'; });
        const selectedIndex = Number(subtitleSelect.value);
        if (subtitleSelect.value !== '' && Number.isInteger(selectedIndex) && localSubtitleTracks[selectedIndex]) {
            localSubtitleTracks[selectedIndex].mode = 'showing';
        }
    });
    subtitleInput.addEventListener('change', event => {
        addSubtitleFiles(event.target.files);
        event.target.value = '';
    });
    subtitleFolderInput.addEventListener('change', event => {
        addSubtitleFiles(event.target.files);
        event.target.value = '';
    });
    speed.addEventListener('change', () => { video.playbackRate = Number(speed.value); });
    downloadBtn.addEventListener('click', () => {
        const link = document.createElement('a');
        link.href = file.url;
        link.download = decodeURIComponent((file.url.split('/').pop() || 'cinehub-video').split('?')[0]);
        link.target = '_blank';
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        link.remove();
    });
    fullscreenBtn.addEventListener('click', async () => {
        const target = player;
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else if (target.requestFullscreen) await target.requestFullscreen();
            else if (target.webkitRequestFullscreen) target.webkitRequestFullscreen();
        } catch (error) {
            console.warn('FS Plus fullscreen failed:', error);
            notify('Fullscreen is not available in this browser.', 'warning');
        }
    });
    player.focus({ preventScroll: true });
    player.addEventListener('pointerdown', event => {
        if (!event.target.closest('button,input,select,label')) player.focus({ preventScroll: true });
    });
    player.addEventListener('keydown', event => {
        if (event.target.matches('input,select,button')) return;
        if (event.key === ' ' || event.key.toLowerCase() === 'k') {
            event.preventDefault();
            video.paused ? video.play().catch(() => {}) : video.pause();
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            video.currentTime = Math.max(0, video.currentTime - 10);
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 10);
        } else if (event.key.toLowerCase() === 'm') {
            video.muted = !video.muted;
            syncVolumeButton();
        } else if (event.key.toLowerCase() === 'f') {
            fullscreenBtn.click();
        }
    });

    video.addEventListener('error', () => {
        if (fallbackStarted || currentItem !== itemAtStart) return;
        fallbackStarted = true;
        playerIframeWrap.innerHTML = '';
        notify('This FS Plus file cannot play in your browser. Trying Source 1…', 'warning');
        if (SOURCES[0] && itemAtStart.imdb_id) {
            playSource(SOURCES[0], fallbackId || itemAtStart.id, true);
        } else {
            notify('No compatible FS Plus file or fallback source was found.', 'error');
        }
    }, { once: true });

    video.addEventListener('play', startProgressTracking);
    video.addEventListener('pause', stopProgressTracking);
    video.addEventListener('ended', stopProgressTracking);
    video.src = file.url;
    nowPlayingLabel.textContent = itemAtStart.title || itemAtStart.name || 'Now Playing';
    activeSourceName.textContent = 'FS Plus';
    if (activeQuality) activeQuality.textContent = '';
    itemAtStart.lastSource = 'FS Plus';
    if (!String(itemAtStart.id).startsWith('fsplus-')) saveContinue(itemAtStart, 'FS Plus');
    const nativePlayRequest = video.play();
    if (nativePlayRequest && typeof nativePlayRequest.catch === 'function') {
        nativePlayRequest.catch(error => console.info('Native player requires a manual Play tap:', error));
    }
    return true;
}

async function playDefaultPlayback(tmdbId, autoLoad = true) {
    if (!currentItem) return;
    const itemAtStart = currentItem;
    try {
        const match = await findFsPlusMatch(itemAtStart);
        if (currentItem !== itemAtStart) return;
        if (match && playFsPlusFile(match, tmdbId || itemAtStart.id)) return;
    } catch (error) {
        console.warn('FS Plus lookup failed; using Source 1', error);
    }
    if (currentItem !== itemAtStart) return;
    if (SOURCES[0] && itemAtStart.imdb_id) playSource(SOURCES[0], tmdbId || itemAtStart.id, autoLoad);
    else notify('No matching FS Plus file or IMDb-based fallback source is available.', 'error');
}


// ── WATCH PROGRESS TRACKING ──────────────────────────
// The video itself plays inside a cross-origin third-party iframe, so we
// can't read its actual playhead position. Instead we estimate progress
// from real elapsed wall-clock time against the title's known runtime
// (TMDB movie runtime / episode runtime), continuing on from wherever the
// saved progress left off. This runs on an interval while a source is
// actively playing and persists periodically to Continue Watching.
const PROGRESS_TICK_MS = 15000; // how often we re-estimate + save progress
const DEFAULT_MOVIE_RUNTIME_MIN = 100; // fallback when TMDB has no runtime
const DEFAULT_EPISODE_RUNTIME_MIN = 30;

function startProgressTracking() {
    stopProgressTracking();
    if (!currentItem) return;
    progressRuntimeMin = currentItem.runtimeMin ||
        (currentItem.media_type === 'movie' ? DEFAULT_MOVIE_RUNTIME_MIN : DEFAULT_EPISODE_RUNTIME_MIN);
    progressBaseMin = ((currentItem.progress || 0) / 100) * progressRuntimeMin;
    progressStartedAt = Date.now();
    progressTimer = setInterval(updateWatchProgress, PROGRESS_TICK_MS);
}

function stopProgressTracking() {
    if (progressTimer) clearInterval(progressTimer);
    progressTimer = null;
    progressStartedAt = null;
}

function updateWatchProgress() {
    if (!currentItem || !progressStartedAt) return;
    const elapsedMin = (Date.now() - progressStartedAt) / 60000;
    const pct = Math.min(96, ((progressBaseMin + elapsedMin) / progressRuntimeMin) * 100);
    // Progress only ever moves forward within a session.
    currentItem.progress = Math.max(currentItem.progress || 0, pct);
    saveContinue(currentItem, currentItem.lastSource);
}

function saveContinue(item, sourceName) {
    const isMovie = item.media_type === 'movie';
    const entry = {
        id:          item.id,
        type:        isMovie ? 'movie' : 'tv',
        title:       item.title || item.name || 'Unknown',
        poster_path: item.poster_path || null,
        progress:    item.progress ?? 5,
        lastSource:  sourceName,
        lastWatched: new Date().toISOString(),
        ...(isMovie ? {} : {
            season:  item.season  || 1,
            episode: item.episode || 1,
        }),
    };
    continueWatching = continueWatching.filter(x => !(x.id == entry.id && x.type === entry.type));
    continueWatching.unshift(entry);
    if (continueWatching.length > 20) continueWatching = continueWatching.slice(0, 20);
    localStorage.setItem('ch_continue', JSON.stringify(continueWatching));
}




// ══════════════════════════════════════════
// SUBTITLE SYSTEM — Subdl API
// ══════════════════════════════════════════
const SUBDL_KEY = 'UMHVfbgFcp-WFDQVt3PfmWK4zZrj96Gl';
let subtitleCues    = [];
let subtitleTimer   = null;
let subtitleOffset  = 0;
let subtitleVisible = true;
let subtitleStartMs = 0;
let subtitleRunning = false;

function toggleSubtitlePanel() {
    const panel = $('subtitle-panel');
    const ccBtn = document.querySelector('.cc-btn');
    const isOpen = panel.style.display !== 'none';
    panel.style.display = isOpen ? 'none' : 'block';
    if (ccBtn) ccBtn.classList.toggle('active', !isOpen);
}

function toggleSubtitles() {
    subtitleVisible = !subtitleVisible;
    $('subtitle-overlay').style.display = subtitleVisible ? 'block' : 'none';
    $('subtitle-toggle-label').textContent = subtitleVisible ? 'Hide Subtitles' : 'Show Subtitles';
}

function adjustOffset(val) {
    subtitleOffset += val;
    $('offset-display').textContent = subtitleOffset.toFixed(1) + 's';
}

function applySubtitleTime() {
    const raw = $('subtitle-start-time').value.trim();
    const parts = raw.split(':').map(Number);
    let ms = 0;
    if (parts.length === 2) ms = (parts[0] * 60 + parts[1]) * 1000;
    else if (parts.length === 3) ms = (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
    subtitleStartMs = Date.now() - ms;
    $('subtitle-status').textContent = `▶ Subtitles synced from ${raw}`;
    $('subtitle-status').style.color = '#4cbb5c';
}

// Shared network+parse logic — used by both the embedded-provider subtitle
// panel (wall-clock synced, since that video lives in a cross-origin
// iframe) and the direct player (synced to real video.currentTime).
// Returns a parsed cues array (possibly empty); throws on network failure.
async function fetchSubtitleCuesForCurrentItem(lang) {
    if (!currentItem) return [];
    const isMovie = currentItem.media_type === 'movie';
    const tmdbId  = currentItem.id;
    let url = `https://api.subdl.com/api/v1/subtitles?api_key=${SUBDL_KEY}&languages=${lang}&subs_per_page=10&full_season=false`;
    if (isMovie) {
        url += `&tmdb_id=${tmdbId}&type=movie`;
    } else {
        url += `&tmdb_id=${tmdbId}&type=tv&season_number=${currentItem.season}&episode_number=${currentItem.episode}`;
    }

    const res  = await fetch(url);
    const data = await res.json();
    if (!data.subtitles || !data.subtitles.length) return [];

    for (const sub of data.subtitles) {
        if (!sub.url) continue;
        try {
            const rawUrl = `https://dl.subdl.com${sub.url}`;
            const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(rawUrl)}`;
            const srtRes  = await fetch(proxyUrl);
            const srtText = await srtRes.text();
            const parsed = parseSRT(srtText);
            if (parsed.length > 0) return parsed;
        } catch (e) { continue; }
    }
    return [];
}

async function loadSubtitles() {
    if (!currentItem) return;
    const btn = $('load-subtitle-btn');
    const lang = $('subtitle-lang').value;
    const statusEl = $('subtitle-status');
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading…';
    btn.disabled = true;
    statusEl.textContent = '';

    try {
        const parsed = await fetchSubtitleCuesForCurrentItem(lang);

        if (!parsed.length) {
            statusEl.textContent = '✗ No subtitles found — try another language';
            statusEl.style.color = 'var(--accent)';
        } else {
            subtitleCues    = parsed;
            subtitleOffset  = 0;
            subtitleStartMs = Date.now();
            subtitleVisible = true;
            $('offset-display').textContent = '0s';
            $('subtitle-overlay').style.display = 'block';
            $('subtitle-on-btn').style.display  = 'block';
            $('subtitle-toggle-label').textContent = 'Hide Subtitles';
            statusEl.textContent = `✓ ${parsed.length} cues loaded`;
            statusEl.style.color = '#4cbb5c';
            startSubtitleTimer();
        }
    } catch(e) {
        statusEl.textContent = '✗ Failed — check connection';
        statusEl.style.color = 'var(--accent)';
        console.error('Subtitle error:', e);
    }

    btn.innerHTML = '<i class="fas fa-download"></i> Load Subtitles';
    btn.disabled = false;
}

function parseSRT(raw) {
    const cues = [];
    // Handle both zip-extracted text and raw SRT
    // Normalize all line endings
    const text = raw
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        // Remove BOM
        .replace(/^\uFEFF/, '')
        .trim();

    // Split into blocks by double newline
    const blocks = text.split(/\n{2,}/);

    for (const block of blocks) {
        const lines = block.trim().split('\n');
        if (lines.length < 2) continue;

        // Find the timestamp line (contains -->)
        const tsIdx = lines.findIndex(l => l.includes('-->'));
        if (tsIdx === -1) continue;

        const tsLine = lines[tsIdx];
        const arrow  = tsLine.indexOf('-->');
        const start  = srtTimeToMs(tsLine.slice(0, arrow).trim());
        const end    = srtTimeToMs(tsLine.slice(arrow + 3).trim());

        if (isNaN(start) || isNaN(end)) continue;

        // All lines after timestamp = subtitle text
        const text = lines
            .slice(tsIdx + 1)
            .join('\n')
            .replace(/<[^>]+>/g, '')       // strip HTML tags like <i>
            .replace(/\{[^}]+\}/g, '')      // strip ASS/SSA tags like {\an8}
            .replace(/^- /gm, '')           // strip leading dashes
            .trim();

        if (text) cues.push({ start, end, text });
    }
    return cues;
}

function srtTimeToMs(t) {
    const clean = t.replace(/,/g, '.');
    const parts = clean.split(':');
    if (parts.length !== 3) return 0;
    const [h, m, s] = parts.map(Number);
    return Math.round((h * 3600 + m * 60 + s) * 1000);
}

function startSubtitleTimer() {
    if (subtitleTimer) clearInterval(subtitleTimer);
    subtitleRunning = true;
    subtitleTimer = setInterval(() => {
        if (!subtitleRunning || !subtitleCues.length) return;
        const elapsed = Date.now() - subtitleStartMs + (subtitleOffset * 1000);
        const cue = subtitleCues.find(c => elapsed >= c.start && elapsed <= c.end);
        const el  = $('subtitle-text');
        if (cue) {
            el.innerHTML = cue.text.replace(/\n/g, '<br>');
            el.style.display = 'block';
        } else {
            el.style.display = 'none';
        }
    }, 100);
}

function stopSubtitles() {
    if (subtitleTimer) clearInterval(subtitleTimer);
    subtitleTimer   = null;
    subtitleRunning = false;
    subtitleCues    = [];
    subtitleOffset  = 0;
    subtitleStartMs = 0;
    const overlay = $('subtitle-overlay');
    const panel   = $('subtitle-panel');
    const onBtn   = $('subtitle-on-btn');
    const status  = $('subtitle-status');
    if (overlay) { overlay.style.display = 'none'; }
    if (panel)   { panel.style.display   = 'none'; }
    if (onBtn)   { onBtn.style.display   = 'none'; }
    if (status)  { status.textContent    = '';     }
}

window.toggleSubtitlePanel = toggleSubtitlePanel;
window.toggleSubtitles     = toggleSubtitles;
window.adjustOffset        = adjustOffset;
window.applySubtitleTime   = applySubtitleTime;
window.loadSubtitles       = loadSubtitles;
async function showSimilar(id, type) {
    // Same skeleton-first pattern as showCast — modal responds instantly.
    renderSkeletonCards(similarGrid, 8);
    $('similar-title').innerHTML = `<i class="fas fa-film"></i> Similar ${type === 'movie' ? 'Movies' : 'TV Shows'}`;
    openModal(similarModal);
    try {
        const d = await api(`${type}/${id}/similar`);
        similarGrid.innerHTML = '';
        if (!d.results.length) {
            similarGrid.innerHTML = emptyState('No similar content found');
        } else {
            const frag = document.createDocumentFragment();
            d.results.slice(0, 12).forEach(item => frag.appendChild(createSimilarCard(item, type)));
            similarGrid.appendChild(frag);
        }
    } catch { notify('Failed to load similar', 'error'); closeModal(similarModal); }
}

// Cards inside similar modal close the modal before opening stream
function createSimilarCard(item, type) {
    const card = createCard(item, type);
    // Override watch button to close similar modal first
    const watchBtn = card.querySelector('.btn-watch');
    const poster   = card.querySelector('.poster');
    const isMovie  = type === 'movie';

    const playAction = () => {
        closeModal(similarModal);
        if (isMovie) window.openMovieStream(item.id);
        else window.openTVEpisodes(item.id);
    };

    if (watchBtn) {
        watchBtn.replaceWith(watchBtn.cloneNode(true));
        card.querySelector('.btn-watch').addEventListener('click', e => {
            e.stopPropagation();
            playAction();
        });
    }
    if (poster) {
        poster.replaceWith(poster.cloneNode(true));
        card.querySelector('.poster').addEventListener('click', playAction);
    }
    return card;
}

// Cast modal skeleton — mirrors the real .cast-card layout exactly.
function renderCastSkeleton(count = 12) {
    return `
        <h2 class="modal-title"><i class="fas fa-users"></i> Cast</h2>
        <div class="cast-grid" aria-busy="true">
            ${Array.from({ length: count }).map(() => `
                <div class="cast-card skeleton-cast" aria-hidden="true">
                    <div class="skel cast-img"></div>
                    <div class="cast-card-info">
                        <div class="skel skel-line" style="width:75%"></div>
                        <div class="skel skel-line" style="width:50%;height:10px"></div>
                    </div>
                </div>
            `).join('')}
        </div>
    `;
}

async function showCast(id, type) {
    // Open immediately with a skeleton so the modal responds instantly,
    // then swap in the real cast once the request resolves.
    castDetails.innerHTML = renderCastSkeleton();
    openModal(castModal);
    try {
        const d = await api(`${type}/${id}/credits`);
        castDetails.innerHTML = `
            <h2 class="modal-title"><i class="fas fa-users"></i> Cast (${d.cast.length})</h2>
            <div class="cast-grid">
                ${d.cast.slice(0, 30).map(p => `
                    <div class="cast-card"
                         data-person-id="${p.id}"
                         data-person-name="${escAttr(p.name)}"
                         data-type="${type}">
                        <img src="${p.profile_path ? IMG + 'w185' + p.profile_path : PLACEHOLDER_AC}"
                             alt="${escHtml(p.name)}" class="cast-img"
                             onerror="this.src='${PLACEHOLDER_AC}'">
                        <div class="cast-card-info">
                            <div class="cast-name">${escHtml(p.name)}</div>
                            <div class="cast-character">${escHtml(p.character || '')}</div>
                            <span class="cast-search-hint"><i class="fas fa-search"></i> View filmography</span>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;

        // Attach listeners after rendering — no inline onclick, no apostrophe bug
        castDetails.querySelectorAll('.cast-card').forEach(card => {
            card.addEventListener('click', () => {
                const personId = card.dataset.personId;
                const personName = card.dataset.personName;
                const cardType = card.dataset.type;
                searchPersonFromCast(personId, personName, cardType);
            });
        });

    } catch { notify('Failed to load cast', 'error'); closeModal(castModal); }
}

window.searchPersonFromCast = async function(personId, name, type) {
    closeModal(castModal);
    const section = type === 'movie' ? 'movie' : 'tv';
    const isMovie = section === 'movie';
    if (isMovie) showLoading(movieLoading, movieGrid); else showLoading(tvLoading, tvGrid);
    try {
        const credits = await api(`person/${personId}/${isMovie ? 'movie' : 'tv'}_credits`);
        const items = credits.cast.sort((a, b) => b.popularity - a.popularity);
        if (isMovie) {
            movieResults = []; movieGrid.innerHTML = '';
            items.forEach(m => movieGrid.appendChild(createCard(m, 'movie')));
            movieLoadMore.style.display = 'none';
        } else {
            tvResults = []; tvGrid.innerHTML = '';
            items.forEach(s => tvGrid.appendChild(createCard(s, 'tv')));
            tvLoadMore.style.display = 'none';
        }
        switchSection(isMovie ? 'movies' : 'tvshows');
        notify(`${items.length} titles found for ${name}`, 'success');
    } catch { notify('Failed to load filmography', 'error'); }
    finally {
        // Ensures skeleton cards never get stuck if the request fails
        if (isMovie) hideLoading(movieLoading, movieGrid); else hideLoading(tvLoading, tvGrid);
    }
};

// ── WATCHLIST ─────────────────────────────────────────
function toggleWatchlist(id, type, data) {
    if (isInWatchlist(id)) {
        watchlist = watchlist.filter(x => x.id != id);
        notify('Removed from watchlist', 'info');
    } else {
        watchlist.push({ id, type, ...data });
        notify('Added to watchlist', 'success');
    }
    localStorage.setItem('ch_watchlist', JSON.stringify(watchlist));
    updateWatchlistBtns();
}

function isInWatchlist(id) { return watchlist.some(x => x.id == id); }

function updateWatchlistBtns() {
    $$('.watchlist-btn').forEach(btn => {
        const added = isInWatchlist(btn.dataset.id);
        btn.classList.toggle('added', added);
        btn.innerHTML = `<i class="fas fa-${added ? 'check' : 'bookmark'}"></i>`;
    });
}

function openWatchlist() {
    watchlistGrid.innerHTML = '';
    if (!watchlist.length) {
        watchlistGrid.innerHTML = emptyState('Your watchlist is empty', 'fas fa-bookmark', 'Start adding movies and TV shows');
    } else {
        const frag = document.createDocumentFragment();
        watchlist.forEach(item => frag.appendChild(createCard(item, item.type)));
        watchlistGrid.appendChild(frag);
    }
    openModal(watchlistModal);
}

// ── STATISTICS DASHBOARD ─────────────────────────────
// New feature. Reads only the existing `watchlist` / `continueWatching`
// state (same arrays used everywhere else) — no new data structures,
// and stats are computed synchronously, only when the modal is opened.
function openStats() {
    const stats = calculateStats();
    renderStats(stats);
    openModal(statsModal);
}

function calculateStats() {
    if (!watchlist.length && !continueWatching.length) return null; // triggers empty state

    const movieHistory = continueWatching.filter(c => c.type === 'movie');
    const tvHistory     = continueWatching.filter(c => c.type === 'tv');

    // TV episodes watched — derived from each show's last-viewed episode number
    // (continueWatching stores the furthest episode reached per show)
    const tvEpisodesWatched = tvHistory.length
        ? tvHistory.reduce((sum, c) => sum + (c.episode || 1), 0)
        : null;

    // Recently viewed — continue-watching items touched in the last 7 days
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentlyViewedCount = continueWatching.filter(
        c => c.lastWatched && new Date(c.lastWatched).getTime() >= weekAgo
    ).length;

    // Favorite genre — genre_ids only exist on Watchlist entries locally
    const genreCount = {};
    watchlist.forEach(w => (w.genre_ids || []).forEach(id => { genreCount[id] = (genreCount[id] || 0) + 1; }));
    const topGenreId = Object.keys(genreCount).sort((a, b) => genreCount[b] - genreCount[a])[0];
    const favoriteGenre = topGenreId ? (movieGenreMap[topGenreId] || tvGenreMap[topGenreId] || null) : null;

    // Total unique titles saved across Watchlist + Continue Watching
    const uniqueKeys = new Set([
        ...watchlist.map(w => `${w.type}_${w.id}`),
        ...continueWatching.map(c => `${c.type}_${c.id}`),
    ]);

    return {
        moviesWatched:          movieHistory.length,
        tvEpisodesWatched,                    // null → "No Data Yet"
        watchlistCount:         watchlist.length,
        continueWatchingCount:  continueWatching.length,
        recentlyViewedCount,
        favoriteGenre,                        // null → "No Data Yet"
        totalTitlesSaved:       uniqueKeys.size,
    };
}

function renderStats(stats) {
    statsGrid.innerHTML = '';
    if (!stats) {
        statsGrid.innerHTML = emptyState(
            'No statistics yet',
            'fas fa-chart-bar',
            'Start watching movies and TV shows to see your statistics.'
        );
        return;
    }

    const cards = [
        { icon: 'fas fa-film',          label: 'Movies Watched',        value: stats.moviesWatched },
        { icon: 'fas fa-tv',            label: 'TV Episodes Watched',   value: stats.tvEpisodesWatched },
        { icon: 'fas fa-bookmark',      label: 'Watchlist Count',       value: stats.watchlistCount },
        { icon: 'fas fa-play-circle',   label: 'Continue Watching',     value: stats.continueWatchingCount },
        { icon: 'fas fa-clock',         label: 'Recently Viewed',       value: stats.recentlyViewedCount },
        { icon: 'fas fa-heart',         label: 'Favorite Genre',        value: stats.favoriteGenre },
        { icon: 'fas fa-layer-group',   label: 'Total Titles Saved',    value: stats.totalTitlesSaved },
    ];

    const frag = document.createDocumentFragment();
    cards.forEach((c, i) => {
        const card = document.createElement('div');
        card.className = 'stat-card';
        card.style.animationDelay = `${i * 0.05}s`;
        const isNumber = typeof c.value === 'number';
        const noData = c.value === null || c.value === undefined;
        card.innerHTML = `
            <div class="stat-card-icon"><i class="${c.icon}"></i></div>
            <div class="stat-card-value ${noData ? 'no-data' : ''}">${noData ? 'No Data Yet' : (isNumber ? '0' : escHtml(c.value))}</div>
            <div class="stat-card-label">${escHtml(c.label)}</div>
        `;
        frag.appendChild(card);
        if (isNumber && !noData) animateCounter(card.querySelector('.stat-card-value'), c.value);
    });
    statsGrid.appendChild(frag);
}

// Lightweight count-up animation for numeric stat cards
function animateCounter(el, target, duration = 700) {
    if (!target) { el.textContent = '0'; return; }
    const start = performance.now();
    function tick(now) {
        const progress = Math.min((now - start) / duration, 1);
        el.textContent = Math.round(progress * target);
        if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
}

// ── CONTINUE WATCHING ────────────────────────────────
function openContinue() {
    continueGrid.innerHTML = '';
    const sorted = [...continueWatching].sort((a, b) => new Date(b.lastWatched) - new Date(a.lastWatched));
    if (!sorted.length) {
        continueGrid.innerHTML = emptyState('Nothing in progress', 'fas fa-play-circle', 'Start watching something!');
    } else {
        sorted.forEach(item => continueGrid.appendChild(createContinueCard(item)));
    }
    openModal(continueModal);
}

function createContinueCard(item) {
    const card = document.createElement('div');
    card.className = 'content-card';
    const poster = item.poster_path ? `${IMG}w500${item.poster_path}` : PLACEHOLDER;
    card.innerHTML = `
        <img src="${poster}" alt="${escHtml(item.title)}" class="poster" loading="lazy"
             onerror="this.src='${PLACEHOLDER}'">
        <div class="card-info">
            <div class="card-title">${escHtml(item.title)}</div>
            <div class="card-meta">
                ${item.type === 'tv' ? `<span class="card-year">S${item.season} E${item.episode}</span>` : '<span class="card-year">Movie</span>'}
                ${item.lastSource ? `<span class="card-rating" style="color:var(--text-muted);font-size:10px">${escHtml(item.lastSource === 'direct' ? 'Direct Source' : getEmbeddedSourceLabel(item.lastSource))}</span>` : ''}
            </div>
            <div class="continue-bar">
                <div class="progress-bar-mini"><div class="progress-bar-mini-fill" style="width:${Math.max(item.progress ?? 5, 2)}%"></div></div>
                <span style="font-size:10px;color:#555566;flex-shrink:0">${Math.round(item.progress ?? 5)}%</span>
            </div>
        </div>
        <div class="card-actions">
            <button class="btn-watch" onclick="resumeItem(${item.id}, '${item.type}', '${item.lastSource || ''}')">
                <i class="fas fa-play"></i> Resume
            </button>
            <button class="btn-icon" onclick="removeContinue(${item.id}, '${item.type}')" title="Remove">
                <i class="fas fa-trash"></i>
            </button>
        </div>
    `;
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `Open ${item.title || 'title'} details`);
    card.style.cursor = 'pointer';
    const openItem = () => window.resumeItem(item.id, item.type, item.lastSource || '');
    card.addEventListener('click', event => {
        if (event.target.closest('button')) return;
        openItem();
    });
    card.addEventListener('keydown', event => {
        if ((event.key === 'Enter' || event.key === ' ') && !event.target.closest('button')) {
            event.preventDefault();
            openItem();
        }
    });
    return card;
}

window.resumeItem = function(id, type, lastSource) {
    closeModal(continueModal);
    if (type === 'movie') openMovieStream(id);
    else openTVEpisodes(id);
};

window.removeContinue = function(id, type) {
    continueWatching = continueWatching.filter(x => !(x.id == id && x.type === type));
    localStorage.setItem('ch_continue', JSON.stringify(continueWatching));
    openContinue();
    notify('Removed', 'info');
};

// ── MODAL HELPERS ────────────────────────────────────
function openModal(modal) {
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function closeModal(modal) {
    modal.style.display = 'none';
    document.body.style.overflow = '';
}

let streamingHistoryClosePending = false;

function openStreamingModal() {
    if (!history.state?.cinehubStreamingModal) {
        history.pushState({ ...(history.state || {}), cinehubStreamingModal: true }, '');
    }
    const modalBox = streamingModal.querySelector('.streaming-box');
    if (modalBox) modalBox.scrollTop = 0;
    openModal(streamingModal);
}

function closeStreamingModal(fromHistory = false) {
    const shouldRestoreHistory = !fromHistory && history.state?.cinehubStreamingModal;
    activeDetailRequest++;
    activeEpisodeRequest++;
    activeSeasonRequest++;
    closePlaybackLayerVisualOnly();
    closeModal(streamingModal);
    stopStreaming();
    if (shouldRestoreHistory) {
        streamingHistoryClosePending = true;
        history.back();
    }
}

window.addEventListener('popstate', () => {
    if (streamingHistoryClosePending) {
        streamingHistoryClosePending = false;
        return;
    }
    if (streamingModal.style.display === 'flex') {
        if (playbackLayer?.classList.contains('is-open')) closePlaybackLayer();
        else closeStreamingModal(true);
    }
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && streamingModal.style.display === 'flex') {
        event.preventDefault();
        if (playbackLayer?.classList.contains('is-open')) closePlaybackLayer();
        else closeStreamingModal();
    }
});

window.stopStreaming = function() {
    playerWrap.style.display = 'none';
    playerIframeWrap.innerHTML = '';
    stopSubtitles();
    stopProgressTracking();
    pendingPlayback = null;

};

window.toggleFullscreen = async function() {
    const iframe = playerIframeWrap.querySelector('iframe');
    const target = iframe || playerIframeWrap;
    const request = target.requestFullscreen || target.webkitRequestFullscreen || target.msRequestFullscreen;
    if (!request) {
        notify('Fullscreen is not supported by this browser.', 'error');
        return;
    }
    try {
        await request.call(target);
    } catch (error) {
        console.warn('Iframe fullscreen request failed, trying the player container:', error);
        const fallback = playerWrap.requestFullscreen || playerWrap.webkitRequestFullscreen || playerWrap.msRequestFullscreen;
        if (fallback) {
            try {
                await fallback.call(playerWrap);
            } catch (fallbackError) {
                console.error('Fullscreen failed:', fallbackError);
                notify('Fullscreen was blocked by the browser or streaming provider.', 'error');
            }
        } else {
            notify('Fullscreen was blocked by the browser or streaming provider.', 'error');
        }
    }
};

// ── SECTION SWITCHING ─────────────────────────────────
window.switchSection = function(section) {
    moviesSection.classList.toggle('active', section === 'movies');
    tvSection.classList.toggle('active', section === 'tvshows');
    $$('.nav-btn[data-section]').forEach(btn => btn.classList.toggle('active', btn.dataset.section === section));
};

// ── UTILS ────────────────────────────────────────────
// ── SKELETON LOADING ──────────────────────────────────
// Reusable card skeleton — reuses createCard()'s exact DOM structure
// (.content-card > poster / .card-info / .card-actions) so grid
// columns/gaps never shift when real cards replace it.
function createSkeletonCard() {
    const card = document.createElement('div');
    card.className = 'content-card skeleton-card';
    card.setAttribute('aria-hidden', 'true'); // decorative — screen readers skip it
    card.innerHTML = `
        <div class="skel poster"></div>
        <div class="card-info">
            <div class="skel skel-line skel-title"></div>
            <div class="skel skel-line" style="width:55%"></div>
            <div class="card-meta">
                <div class="skel skel-chip"></div>
                <div class="skel skel-chip"></div>
            </div>
        </div>
        <div class="card-actions">
            <div class="skel skel-btn"></div>
            <div class="skel skel-icon"></div>
        </div>
    `;
    return card;
}

// Fills a grid/row container with skeleton cards. Marks the region
// aria-busy so assistive tech knows content is still loading.
function renderSkeletonCards(container, count = 10) {
    container.setAttribute('aria-busy', 'true');
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) frag.appendChild(createSkeletonCard());
    container.innerHTML = '';
    container.appendChild(frag);
}

function showLoading(loadEl, gridEl) {
    // Skeleton cards (rendered directly in the grid) are now the loading
    // indicator, so sizing/columns exactly match the real content and
    // there's no layout shift. The old spinner element is kept in the
    // DOM (untouched) but no longer shown.
    loadEl.classList.add('hidden');
    gridEl.style.display = 'grid';
    renderSkeletonCards(gridEl);
}

function hideLoading(loadEl, gridEl) {
    loadEl.classList.add('hidden');
    gridEl.style.display = 'grid';
    gridEl.removeAttribute('aria-busy');
    // Safety net: if a fetch failed before a render() call could replace
    // them, leftover skeletons still get cleared here.
    gridEl.querySelectorAll('.skeleton-card').forEach(el => el.remove());
}

function resetSearchInput(input, suggEl) {
    input.value = '';
    suggEl.style.display = 'none';
    suggEl.innerHTML = '';
    const clear = $(input === movieSearch ? 'movie-search-clear' : 'tv-search-clear');
    if (clear) clear.style.display = 'none';
}

function emptyState(msg, icon = 'fas fa-film', sub = '') {
    return `<div class="empty-state" style="grid-column:1/-1">
        <i class="${icon}"></i>
        <h3>${escHtml(msg)}</h3>
        ${sub ? `<p>${escHtml(sub)}</p>` : ''}
    </div>`;
}

let notifTimer;
function notify(msg, type = 'info') {
    notification.textContent = msg;
    notification.className = `notification show ${type}`;
    clearTimeout(notifTimer);
    notifTimer = setTimeout(() => notification.classList.remove('show'), 3000);
}

function escHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// Safe for use inside HTML attribute values (data-* etc.)
function escAttr(str) {
    if (!str) return '';
    return String(str).replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

// ── START ─────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);

// ── CineHub ArtPlayer integration ──────────────────────
// ArtPlayer wraps the same direct FS Plus MP4 URL. No proxy, URL rewrite,
// custom decoder, or format override is used for standard MP4 files.
let fsPlusArtPlayer = null;
let fsPlusArtSubtitleUrls = [];

function disposeFsPlusArtPlayer() {
    if (fsPlusArtPlayer) {
        try { fsPlusArtPlayer.pause(); } catch (_) {}
        try { fsPlusArtPlayer.destroy(); } catch (_) {}
        fsPlusArtPlayer = null;
    }
    fsPlusArtSubtitleUrls.forEach(url => URL.revokeObjectURL(url));
    fsPlusArtSubtitleUrls = [];
}

function playFsPlusFile(file, fallbackId) {
    if (!currentItem || !file?.url) return false;
    if (typeof window.Artplayer !== 'function') {
        console.warn('ArtPlayer CDN unavailable; using native FS Plus player.');
        return playFsPlusFileNativeFallback(file, fallbackId);
    }

    const itemAtStart = currentItem;
    disposeFsPlusArtPlayer();
    activePlaybackMode = 'fsplus';
    activeEmbeddedSource = null;
    openPlaybackLayer();
    playerWrap.style.display = 'block';

    playerIframeWrap.innerHTML = [
        '<div class="fsplus-artplayer-shell">',
        '<div id="fsplus-artplayer" class="artplayer-app" aria-label="CineHub media player"></div>',
        '<div class="fsplus-art-tools" aria-label="Additional playback tools">',
        '<label class="fsplus-art-tool"><i class="fas fa-closed-captioning"></i> Load subtitles',
        '<input class="fsplus-art-subtitle-input" type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" multiple></label>',
        '<label class="fsplus-art-tool"><i class="fas fa-folder-open"></i> Load subtitle folder',
        '<input class="fsplus-art-subtitle-folder-input" type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" webkitdirectory directory multiple></label>',
        '<select class="fsplus-art-subtitle-select" aria-label="Select subtitle"><option value="">Subtitles off</option></select>',
        '<button class="fsplus-art-download" type="button" title="Download video"><i class="fas fa-download"></i> Download</button>',
        '</div></div>'
    ].join('');

    const app = playerIframeWrap.querySelector('#fsplus-artplayer');
    const subtitleInput = playerIframeWrap.querySelector('.fsplus-art-subtitle-input');
    const subtitleFolderInput = playerIframeWrap.querySelector('.fsplus-art-subtitle-folder-input');
    const subtitleSelect = playerIframeWrap.querySelector('.fsplus-art-subtitle-select');
    const downloadButton = playerIframeWrap.querySelector('.fsplus-art-download');
    const localSubtitles = [];
    let fallbackStarted = false;

    // FS Plus catalogue links are direct .mp4 files. Keep file.url byte-for-byte
    // as supplied by the catalogue and let the browser's native MP4 pipeline play it.
    let art;
    try {
        art = new window.Artplayer({
        container: app,
        url: file.url,
        volume: 0.8,
        muted: false,
        autoplay: false,
        autoSize: false,
        autoMini: false,
        screenshot: true,
        setting: true,
        loop: false,
        flip: true,
        playbackRate: true,
        aspectRatio: true,
        hotkey: true,
        pip: true,
        fullscreen: true,
        fullscreenWeb: true,
        subtitleOffset: true,
        miniProgressBar: true,
        mutex: true,
        backdrop: false,
        playsInline: true,
        autoPlayback: true,
        airplay: true,
        lock: true,
        gesture: true,
        fastForward: true,
        theme: '#c8102e',
        lang: 'en',
        moreVideoAttr: {
            preload: 'auto',
            playsinline: true,
            controls: false
        }
    
        autoPlayback: false
        });
    } catch (error) {
        console.error('ArtPlayer initialization failed; using native FS Plus player:', error);
        notify('ArtPlayer could not initialize. Switching to compatibility player…', 'warning');
        return playFsPlusFileNativeFallback(file, fallbackId);
    }
    fsPlusArtPlayer = art;

    const toWebVtt = (raw, isVtt) => {
        let text = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
        if (isVtt) return /^WEBVTT(?:\s|$)/.test(text) ? text : 'WEBVTT\n\n' + text;
        text = text.replace(/(\d{2}:\d{2}:\d{2}),(\d{1,3})/g, (_, time, ms) =>
            time + '.' + String(ms).padStart(3, '0')
        );
        return 'WEBVTT\n\n' + text;
    };

    const addSubtitleFiles = async files => {
        const validFiles = Array.from(files || []).filter(subtitleFile =>
            /\.(srt|vtt)$/i.test(subtitleFile.name)
        );
        if (!validFiles.length) {
            notify('Choose .srt or .vtt subtitle files.', 'warning');
            return;
        }

        const existing = new Set(localSubtitles.map(track => track.name.toLowerCase()));
        let added = 0;
        for (const subtitleFile of validFiles) {
            if (existing.has(subtitleFile.name.toLowerCase())) continue;
            try {
                const raw = await subtitleFile.text();
                const vtt = toWebVtt(raw, /\.vtt$/i.test(subtitleFile.name));
                const objectUrl = URL.createObjectURL(
                    new Blob([vtt], { type: 'text/vtt;charset=utf-8' })
                );
                fsPlusArtSubtitleUrls.push(objectUrl);
                localSubtitles.push({ name: subtitleFile.name, url: objectUrl });

                const option = document.createElement('option');
                option.value = String(localSubtitles.length - 1);
                option.textContent = subtitleFile.name;
                subtitleSelect.appendChild(option);
                existing.add(subtitleFile.name.toLowerCase());
                added++;
            } catch (error) {
                console.warn('Could not load subtitle file:', subtitleFile.name, error);
            }
        }

        if (added) {
            const selectedIndex = localSubtitles.length - 1;
            subtitleSelect.value = String(selectedIndex);
            const selected = localSubtitles[selectedIndex];
            try {
                await art.subtitle.switch(selected.url, { name: selected.name, type: 'vtt' });
                notify(added + ' subtitle file(s) loaded.', 'success');
            } catch (error) {
                console.warn('Could not activate subtitle:', error);
                notify('Subtitle files loaded, but this subtitle could not be activated.', 'warning');
            }
        } else {
            notify('No new subtitle files were loaded.', 'info');
        }
    };

    subtitleSelect.addEventListener('change', async () => {
        const value = subtitleSelect.value;
        if (value === '') {
            art.subtitle.url = '';
            return;
        }
        const selected = localSubtitles[Number(value)];
        if (!selected) return;
        try {
            await art.subtitle.switch(selected.url, { name: selected.name, type: 'vtt' });
        } catch (error) {
            console.warn('Could not switch subtitle:', error);
            notify('Could not switch to that subtitle.', 'warning');
        }
    });

    subtitleInput.addEventListener('change', event => {
        addSubtitleFiles(event.target.files);
        event.target.value = '';
    });
    subtitleFolderInput.addEventListener('change', event => {
        addSubtitleFiles(event.target.files);
        event.target.value = '';
    });

    downloadButton.addEventListener('click', () => {
        const link = document.createElement('a');
        link.href = file.url;
        link.download = decodeURIComponent((file.url.split('/').pop() || 'cinehub-video').split('?')[0]);
        link.target = '_blank';
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        link.remove();
    });

    art.on('video:playing', () => {
        startProgressTracking();
    });

    art.on('video:pause', () => {
        stopProgressTracking();
    });

    art.on('video:ended', () => {
        stopProgressTracking();
    });

    art.on('video:error', error => {
        if (fallbackStarted || currentItem !== itemAtStart) return;
        fallbackStarted = true;
        const resumeAt = Number(art.currentTime) || 0;
        console.warn('FS Plus ArtPlayer media error; retrying with native player:', error);
        disposeFsPlusArtPlayer();
        playerIframeWrap.innerHTML = '';
        notify('ArtPlayer encountered a playback problem. Switching to compatibility player…', 'warning');
        playFsPlusFileNativeFallback(file, fallbackId, resumeAt);
    });

    nowPlayingLabel.textContent = itemAtStart.title || itemAtStart.name || 'Now Playing';
    activeSourceName.textContent = 'FS Plus';
    if (activeQuality) activeQuality.textContent = '';
    itemAtStart.lastSource = 'FS Plus';
    if (!String(itemAtStart.id).startsWith('fsplus-')) saveContinue(itemAtStart, 'FS Plus');
    // This call stays in the user's original click path for mobile autoplay policy.
    const playRequest = art.play();
    if (playRequest && typeof playRequest.catch === 'function') {
        playRequest.catch(error => console.info('Browser requires a manual Play tap:', error));
    }
    return true;
}

const originalStopStreamingForArtPlayer = window.stopStreaming;
window.stopStreaming = function() {
    disposeFsPlusArtPlayer();
    if (typeof originalStopStreamingForArtPlayer === 'function') {
        originalStopStreamingForArtPlayer();
    }
};
