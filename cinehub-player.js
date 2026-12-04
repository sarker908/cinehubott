/* ═══════════════════════════════════════════════════════
   CINEHUB — cinehub-player.js
   Custom player for DIRECT sources only (HLS.js / HTML5 <video>).
   Embedded providers never touch this file — they stay on the existing
   iframe flow in script.js.
═══════════════════════════════════════════════════════ */

(function (global) {
    'use strict';

    class CineHubPlayer {
        constructor(containerEl, opts = {}) {
            this.container = containerEl;
            this.opts = opts; // { onAllFailed, onEnded, onProgress, onNextEpisode }
            this.hls = null;
            this.streams = [];
            this.currentIndex = -1;
            this.video = null;
            this.controlsHideTimer = null;
            this._buildDom();
        }

        _buildDom() {
            this.container.innerHTML = `
                <div class="chp-root" tabindex="-1">
                    <video class="video-js vjs-big-play-centered chp-video" controls playsinline webkit-playsinline preload="metadata"><p class="vjs-no-js">Please enable JavaScript to play this video.</p></video>
                    <div class="chp-state chp-loading" style="display:none"><div class="chp-spinner"></div><div class="chp-state-label">Finding best source…</div></div>
                    <div class="chp-state chp-error" style="display:none"><i class="fas fa-triangle-exclamation"></i><div class="chp-state-label">Playback failed</div></div>
                    <div class="chp-extra-controls" aria-label="Additional playback options">
                        <div class="chp-menu-wrap"><button class="chp-btn chp-quality-btn" title="Quality"><i class="fas fa-gear"></i></button><div class="chp-menu chp-quality-menu"></div></div>
                        <div class="chp-menu-wrap"><button class="chp-btn chp-cc-btn" title="Subtitles"><i class="fas fa-closed-captioning"></i></button><div class="chp-menu chp-cc-menu"></div></div>
                        <div class="chp-menu-wrap"><button class="chp-btn chp-audio-btn" title="Audio track" style="display:none"><i class="fas fa-headphones"></i></button><div class="chp-menu chp-audio-menu"></div></div>
                        <button class="chp-btn chp-fullscreen" title="Fullscreen"><i class="fas fa-expand"></i></button>
                    </div>
                </div>`;
            this.root=this.container.querySelector('.chp-root');this.video=this.container.querySelector('.chp-video');
            this.loadingEl=this.container.querySelector('.chp-loading');this.errorEl=this.container.querySelector('.chp-error');
            this.qualityBtn=this.container.querySelector('.chp-quality-btn');this.qualityMenu=this.container.querySelector('.chp-quality-menu');
            this.ccBtn=this.container.querySelector('.chp-cc-btn');this.ccMenu=this.container.querySelector('.chp-cc-menu');
            this.audioBtn=this.container.querySelector('.chp-audio-btn');this.audioMenu=this.container.querySelector('.chp-audio-menu');
            this.fsBtn=this.container.querySelector('.chp-fullscreen');
            this.player=typeof global.videojs==='function'?global.videojs(this.video,{
                controls:true,fluid:false,responsive:true,playbackRates:[0.5,0.75,1,1.25,1.5,2],
                controlBar:{pictureInPictureToggle:true,playbackRateMenuButton:true,fullscreenToggle:false,volumePanel:{inline:false}},
                userActions:{hotkeys:true},html5:{vhs:{overrideNative:false}}
            }):null;
            if(!this.player)this.video.controls=true;
            this._wireEvents();
        }

        _wireEvents() {
            const v=this.video;const on=(name,fn)=>this.player?this.player.on(name,fn):v.addEventListener(name,fn);
            on('loadstart',()=>this._setLoading(true));on('waiting',()=>this._setLoading(true));
            on('playing',()=>this._setLoading(false));on('canplay',()=>this._setLoading(false));
            on('timeupdate',()=>this._onTimeUpdate());on('durationchange',()=>this._onTimeUpdate());
            on('ended',()=>{if(this.opts.onEnded)this.opts.onEnded();});on('error',()=>this._handlePlaybackError());
            this.fsBtn.addEventListener('click',()=>this.toggleFullscreen());
            [this.qualityBtn,this.ccBtn,this.audioBtn].forEach(btn=>btn.addEventListener('click',e=>{
                e.stopPropagation();const menu=btn.nextElementSibling;if(!menu)return;
                const opened=menu.classList.contains('open');this.container.querySelectorAll('.chp-menu.open').forEach(m=>m.classList.remove('open'));
                if(!opened)menu.classList.add('open');
            }));
            document.addEventListener('click',e=>{if(this.container.contains(e.target)&&!e.target.closest('.chp-menu-wrap'))this.container.querySelectorAll('.chp-menu.open').forEach(m=>m.classList.remove('open'));});
        }

        toggleFullscreen() {
            const isFs = document.fullscreenElement || document.webkitFullscreenElement;
            if (isFs) {
                (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
                return;
            }
            const el = this.root;
            const request = el.requestFullscreen || el.webkitRequestFullscreen;
            if (request) {
                const result=request.call(el); result?.catch?.(()=>{});
            } else if (this.video.webkitEnterFullscreen) {
                // iOS Safari doesn't support Fullscreen API on arbitrary elements —
                // only the <video> element itself supports native fullscreen there.
                // Controls become the OS-native ones in that case, which is the
                // platform's own limitation, not something CineHub can override.
                this.video.webkitEnterFullscreen();
            }
        }

        _onFullscreenChange() {
            const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
            this.root.classList.toggle('chp-fullscreen-active', isFs);
            this.fsBtn.innerHTML = `<i class="fas fa-${isFs ? 'compress' : 'expand'}"></i>`;
        }

        _setPlayIcon(isPlaying) {
            this.playBtn.innerHTML = `<i class="fas fa-${isPlaying ? 'pause' : 'play'}"></i>`;
        }

        _setLoading(on) {
            this.loadingEl.style.display = on ? 'flex' : 'none';
        }

        _showError(msg) {
            this.errorEl.querySelector('.chp-state-label').textContent = msg || 'Playback failed';
            this.errorEl.style.display = 'flex';
        }
        _hideError() { this.errorEl.style.display = 'none'; }

        _showControls(persistent) {
            this.root.classList.add('chp-controls-visible');
            clearTimeout(this.controlsHideTimer);
            if (!persistent) {
                this.controlsHideTimer = setTimeout(() => this._maybeHideControls(), 2800);
            }
        }
        _maybeHideControls() {
            if (this.video && !this.video.paused) this.root.classList.remove('chp-controls-visible');
        }

        _onTimeUpdate() {
            const v=this.video;if(!isFinite(v.duration)||v.duration<=0)return;
            if(this.opts.onProgress)this.opts.onProgress(v.currentTime,v.duration);
        }

        togglePlay() {
            const paused=this.player?this.player.paused():this.video.paused;
            if(paused){const result=this.player?this.player.play():this.video.play();result?.catch?.(()=>{});}
            else if(this.player)this.player.pause();else this.video.pause();
        }

        // ── loading a ranked list of direct streams ──
        // Tries streams[0]; on playback error, automatically advances to
        // the next DIRECT stream only (rule #9). Once the list is
        // exhausted, calls onAllFailed() and does nothing further — it
        // never reaches for an embedded provider itself.
        load(streams, { resumeSeconds = 0 } = {}) {
            this.streams = streams || [];
            this.currentIndex = -1;
            this._hideError();
            this._resumeSeconds = resumeSeconds;
            this._tryNext();
        }

        _tryNext() {
            this._stopSilentAudioWatch();
            this.currentIndex++;
            if (this.currentIndex >= this.streams.length) {
                this._setLoading(false);
                this._showError('All direct sources failed');
                if (this.opts.onAllFailed) this.opts.onAllFailed();
                return;
            }
            const stream = this.streams[this.currentIndex];
            this._setLoading(true);
            this._hideError();
            this._loadStream(stream);
        }

        async _loadStream(stream) {
            this._destroyHls();
            await this._destroyShaka();
            const v=this.video;
            if(this.player)this.player.reset();else{v.pause();v.removeAttribute('src');v.load();}
            v.muted=false; // never force-mute a new stream — this was silently starving audio on some sources
            this._clearSubtitleTracks();
            this._populateSubtitleMenu(stream.subtitles);
            this._resetAudioMenu();

            const isDash = stream.streamType === 'dash' || /\.mpd(?:$|[?#])/i.test(stream.url || '') || /dash/i.test(stream.mimeType || '');
            const isAdaptive = stream.streamType === 'hls' || isDash || /mpegurl/i.test(stream.mimeType || '');
            if (isAdaptive && global.shaka && global.shaka.Player && global.shaka.Player.isBrowserSupported()) {
                const loaded = await this._loadWithShaka(stream, isDash);
                if (loaded) {
                    this.activeSourceLabel = `${stream.provider}${stream.quality ? ' • ' + stream.quality + 'p' : ''}${stream.language ? ' • ' + stream.language : ''}`;
                    this._showControls();
                    this._startSilentAudioWatch();
                    return;
                }
                // Shaka couldn't load this URL; continue with the existing
                // HLS.js/native fallback rather than abandoning the source.
            }

            if (stream.streamType === 'dash') {
                // DASH requires Shaka (native HTML5 video does not play .mpd).
                // If Shaka is unavailable or rejects the manifest, move to the
                // next returned direct source instead of treating the manifest as a video file.
                this._handlePlaybackError();
                return;
            }

            if (stream.streamType === 'hls') {
                if (v.canPlayType('application/vnd.apple.mpegurl')) {
                    // native HLS (Safari/iOS) — audio track switching there goes
                    // through the standard AudioTrackList API, not hls.js.
                    if(this.player)this.player.src({src:stream.url,type:'application/x-mpegURL'});else v.src=stream.url;
                    v.addEventListener('loadedmetadata',()=>this._populateNativeAudioMenu(),{once:true});
                } else if (global.Hls && global.Hls.isSupported()) {
                    const hls = new global.Hls({ maxBufferLength: 30 });
                    this.hls = hls;
                    hls.on(global.Hls.Events.ERROR, (evt, data) => {
                        // Chrome-specific real-world cause of "video plays, no
                        // sound": the alternate-audio rendition's playlist/segments
                        // 404 or fail CORS while the video rendition loads fine.
                        // hls.js reports this as audioTrackLoadError, usually
                        // non-fatal, so it was previously falling through the
                        // `!data.fatal` early-return below and just staying silent
                        // forever. Handle it explicitly: try another audio track
                        // if one exists, otherwise treat this source as broken.
                        if (data.details === global.Hls.ErrorDetails?.AUDIO_TRACK_LOAD_ERROR) {
                            const tracks = hls.audioTracks || [];
                            const next = tracks.findIndex((t, i) => i !== hls.audioTrack);
                            if (next !== -1) {
                                hls.audioTrack = next;
                            } else {
                                this._handlePlaybackError();
                            }
                            return;
                        }

                        // Only bail out to the next direct source on genuinely
                        // fatal errors — a lot of "glitchy" playback was actually
                        // hls.js recovering from non-fatal buffer stalls that we
                        // were treating as failures.
                        if (!data.fatal) return;
                        if (data.type === global.Hls.ErrorTypes.NETWORK_ERROR) {
                            try { hls.startLoad(); return; } catch (e) {}
                        } else if (data.type === global.Hls.ErrorTypes.MEDIA_ERROR) {
                            try { hls.recoverMediaError(); return; } catch (e) {}
                        }
                        this._handlePlaybackError();
                    });
                    hls.on(global.Hls.Events.MANIFEST_PARSED, () => this._populateQualityMenu());
                    hls.on(global.Hls.Events.AUDIO_TRACKS_UPDATED, () => this._populateAudioMenu());
                    hls.on(global.Hls.Events.AUDIO_TRACK_SWITCHED, () => {
                        this._highlightActiveAudioTrack();
                        this._startSilentAudioWatch(); // give the newly-selected track a fresh window to prove it has sound
                    });
                    hls.loadSource(stream.url);
                    hls.attachMedia(v);
                } else {
                    this._handlePlaybackError();
                    return;
                }
            } else {
                // Use a MIME type only when the add-on declared one we
                // recognize or the URL has a known extension. Guessing MP4
                // breaks MKV/extensionless signed URLs and can trigger the
                // browser's generic "media could not be loaded" error.
                if (this.player) {
                    const source = { src: stream.url };
                    if (stream.mimeType) source.type = stream.mimeType;
                    this.player.src(source);
                } else {
                    v.src = stream.url;
                }
                this.qualityMenu.innerHTML = '<div class="chp-menu-item chp-menu-disabled">Auto</div>';
                v.addEventListener('loadedmetadata', () => this._populateNativeAudioMenu(), { once: true });
            }

            const onReady = () => {
                if (this._resumeSeconds) { v.currentTime = this._resumeSeconds; this._resumeSeconds = 0; }
                const playResult=this.player?this.player.play():v.play();playResult?.catch?.(()=>{}); // autoplay may be blocked — user can hit play
                v.removeEventListener('loadedmetadata', onReady);
            };
            v.addEventListener('loadedmetadata', onReady);

            this.activeSourceLabel = `${stream.provider}${stream.quality ? ' • ' + stream.quality + 'p' : ''}${stream.language ? ' • ' + stream.language : ''}`;
            this._showControls(); // always start with controls visible on a fresh load
            this._startSilentAudioWatch();
        }

        async _loadWithShaka(stream, isDash) {
            const v = this.video;
            let player = null;
            try {
                player = new global.shaka.Player();
                this.shakaPlayer = player;
                await player.attach(v);
                player.addEventListener('error', event => {
                    const error = event.detail || event;
                    if (error && error.severity === global.shaka.util.Error.Severity.CRITICAL) {
                        this._handlePlaybackError();
                    }
                });
                player.configure({
                    streaming: { bufferingGoal: 30, rebufferingGoal: 2 },
                    abr: { enabled: true }
                });
                await player.load(stream.url);
                if (this.shakaPlayer !== player) return true;

                const tracks = player.getVariantTracks().filter(t => t.height);
                if (tracks.length) {
                    const unique = [...new Map(tracks.map(t => [t.height, t])).values()].sort((a,b) => b.height-a.height);
                    this.qualityMenu.innerHTML = '<button class="chp-menu-item chp-active" data-shaka-auto="1">Auto</button>' +
                        unique.map(t => `<button class="chp-menu-item" data-shaka-track="${t.id}">${t.height}p</button>`).join('');
                    this.qualityMenu.querySelector('[data-shaka-auto]').addEventListener('click', () => {
                        player.configure({ abr: { enabled: true } });
                        this.qualityMenu.querySelectorAll('.chp-menu-item').forEach(b => b.classList.remove('chp-active'));
                        this.qualityMenu.querySelector('[data-shaka-auto]').classList.add('chp-active');
                        this.qualityMenu.classList.remove('open');
                    });
                    this.qualityMenu.querySelectorAll('[data-shaka-track]').forEach(btn => btn.addEventListener('click', () => {
                        player.configure({ abr: { enabled: false } });
                        player.selectVariantTrack(tracks.find(t => String(t.id) === btn.dataset.shakaTrack), true);
                        this.qualityMenu.querySelectorAll('.chp-menu-item').forEach(b => b.classList.remove('chp-active'));
                        btn.classList.add('chp-active');
                        this.qualityMenu.classList.remove('open');
                    }));
                }
                if (this._resumeSeconds) {
                    try { v.currentTime = this._resumeSeconds; } catch (e) {}
                    this._resumeSeconds = 0;
                }
                const playResult = v.play();
                playResult?.catch?.(() => {});
                return true;
            } catch (error) {
                if (this.shakaPlayer === player) this.shakaPlayer = null;
                if (player) { try { await player.destroy(); } catch (e) {} }
                return false;
            }
        }

        async _destroyShaka() {
            if (this.shakaPlayer) {
                const player = this.shakaPlayer;
                this.shakaPlayer = null;
                try { await player.destroy(); } catch (e) {}
            }
        }

        // ── silent-video detection (section 17) ──
        // Chrome exposes video.webkitAudioDecodedByteCount, which counts bytes
        // of audio actually decoded — independent of the mute button/volume,
        // since decoding still happens even when muted. If the video is
        // genuinely advancing (currentTime moving) but this stays at 0 across
        // two checks, the picture is playing with no real audio behind it —
        // exactly the "video: supported, audio: unsupported" case this spec
        // calls out. That's treated as a real fatal failure for THIS direct
        // source and falls through to the next one in the ranked list — never
        // to an embedded provider.
        _startSilentAudioWatch() {
            this._stopSilentAudioWatch();
            const v = this.video;
            if (typeof v.webkitAudioDecodedByteCount !== 'number') return; // not supported on this browser — skip, don't guess

            let lastBytes = -1;
            let lastTime = -1;
            let strikes = 0;
            const streamAtStart = this.currentIndex;

            this._silentWatchTimer = setInterval(() => {
                if (v.paused || v.ended) return;
                if (this.currentIndex !== streamAtStart) { this._stopSilentAudioWatch(); return; }

                const bytes = v.webkitAudioDecodedByteCount;
                const advancing = lastTime >= 0 && (v.currentTime - lastTime) > 1;
                const audioStalled = lastBytes >= 0 && bytes === lastBytes;

                if (advancing && audioStalled && bytes === 0) {
                    strikes++;
                    if (strikes >= 2) {
                        this._stopSilentAudioWatch();
                        this._handlePlaybackError(); // move to next direct source — this one has no audio
                        return;
                    }
                } else {
                    strikes = 0;
                }
                lastBytes = bytes;
                lastTime = v.currentTime;
            }, 4000);
        }

        _stopSilentAudioWatch() {
            if (this._silentWatchTimer) { clearInterval(this._silentWatchTimer); this._silentWatchTimer = null; }
        }

        _handlePlaybackError() {
            // Advance to the next direct source only — never an embedded one.
            this._tryNext();
        }

        _populateQualityMenu() {
            if (!this.hls) return;
            const levels = this.hls.levels || [];
            const items = ['<button class="chp-menu-item chp-active" data-level="-1">Auto</button>']
                .concat(levels.map((l, i) => `<button class="chp-menu-item" data-level="${i}">${l.height}p</button>`));
            this.qualityMenu.innerHTML = items.join('');
            this.qualityMenu.querySelectorAll('.chp-menu-item').forEach(btn => {
                btn.addEventListener('click', () => {
                    const level = parseInt(btn.dataset.level, 10);
                    this.hls.currentLevel = level;
                    this.qualityMenu.querySelectorAll('.chp-menu-item').forEach(b => b.classList.remove('chp-active'));
                    btn.classList.add('chp-active');
                    this.qualityMenu.classList.remove('open');
                });
            });
        }

        _clearSubtitleTracks() {
            this.video.querySelectorAll('track').forEach(t => t.remove());
            if (this._extSubtitleUrl) { URL.revokeObjectURL(this._extSubtitleUrl); this._extSubtitleUrl = null; }
        }

        // subtitles: addon-supplied ones (if any) PLUS an on-demand "search"
        // list — CineHub's Subdl-backed lookup (wired in via opts.onSearchSubtitles
        // from script.js), since most direct addons don't return subtitle URLs.
        _populateSubtitleMenu(subtitles) {
            const searchLangs = ['English', 'Hindi', 'Spanish', 'French', 'Arabic', 'German'];
            const items = ['<button class="chp-menu-item chp-active" data-lang="off">Off</button>'];

            (subtitles || []).forEach((s, i) => {
                items.push(`<button class="chp-menu-item" data-idx="${i}">${escapeHtml(s.lang)}</button>`);
                const track = document.createElement('track');
                track.kind = 'subtitles';
                track.label = s.lang;
                track.srclang = (s.lang || 'und').slice(0, 2);
                track.src = s.url;
                this.video.appendChild(track);
            });

            if (this.opts.onSearchSubtitles) {
                items.push('<div class="chp-menu-sep"></div>');
                searchLangs.forEach(lang => items.push(`<button class="chp-menu-item" data-search="${escapeHtml(lang)}">${escapeHtml(lang)} <i class="fas fa-magnifying-glass"></i></button>`));
            }

            this.ccMenu.innerHTML = items.join('');
            this._wireSubtitleMenuItems();
        }

        _wireSubtitleMenuItems() {
            this.ccMenu.querySelectorAll('.chp-menu-item[data-idx], .chp-menu-item[data-lang="off"]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const tracks = this.video.textTracks;
                    for (let i = 0; i < tracks.length; i++) tracks[i].mode = 'disabled';
                    if (btn.dataset.idx !== undefined) {
                        const idx = parseInt(btn.dataset.idx, 10);
                        if (tracks[idx]) tracks[idx].mode = 'showing';
                    }
                    this._setActiveSubtitleButton(btn);
                    this.ccMenu.classList.remove('open');
                });
            });

            this.ccMenu.querySelectorAll('.chp-menu-item[data-search]').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const lang = btn.dataset.search;
                    const original = btn.innerHTML;
                    btn.innerHTML = `${escapeHtml(lang)} <i class="fas fa-spinner fa-spin"></i>`;
                    try {
                        const vttUrl = await this.opts.onSearchSubtitles(lang);
                        if (!vttUrl) { btn.innerHTML = `${escapeHtml(lang)} <i class="fas fa-xmark"></i> not found`; return; }

                        if (this._extSubtitleUrl) URL.revokeObjectURL(this._extSubtitleUrl);
                        this._extSubtitleUrl = vttUrl;

                        const tracks = this.video.textTracks;
                        for (let i = 0; i < tracks.length; i++) tracks[i].mode = 'disabled';
                        const track = document.createElement('track');
                        track.kind = 'subtitles';
                        track.label = lang;
                        track.default = true;
                        track.src = vttUrl;
                        track.addEventListener('load', () => { track.track.mode = 'showing'; });
                        this.video.appendChild(track);
                        // Some browsers apply `default` immediately without firing 'load'
                        setTimeout(() => { if (track.track) track.track.mode = 'showing'; }, 150);

                        btn.innerHTML = `${escapeHtml(lang)} <i class="fas fa-check"></i>`;
                        this._setActiveSubtitleButton(btn);
                        this.ccMenu.classList.remove('open');
                    } catch (err) {
                        btn.innerHTML = `${escapeHtml(lang)} <i class="fas fa-xmark"></i> failed`;
                    } finally {
                        setTimeout(() => { if (btn.isConnected) btn.innerHTML = original; }, 2500);
                    }
                });
            });
        }

        _setActiveSubtitleButton(activeBtn) {
            this.ccMenu.querySelectorAll('.chp-menu-item').forEach(b => b.classList.remove('chp-active'));
            activeBtn.classList.add('chp-active');
        }

        // ── dual-audio / multi-audio-track support ──
        _resetAudioMenu() {
            this.audioBtn.style.display = 'none';
            this.audioMenu.innerHTML = '';
        }

        _populateAudioMenu() {
            if (!this.hls) return;
            const tracks = this.hls.audioTracks || [];

            // Fix: if hls.js parsed the manifest but never actually settled on
            // an audio track (audioTrack === -1), the video plays with no sound
            // until one is explicitly selected. Force the first one so audio
            // isn't silently missing by default.
            if (tracks.length && this.hls.audioTrack === -1) {
                this.hls.audioTrack = 0;
            }

            if (tracks.length <= 1) { this._resetAudioMenu(); return; }

            this.audioBtn.style.display = 'inline-flex';
            this.audioMenu.innerHTML = tracks.map((t, i) => {
                const label = t.name || t.lang || `Track ${i + 1}`;
                return `<button class="chp-menu-item${i === this.hls.audioTrack ? ' chp-active' : ''}" data-audio="${i}">${escapeHtml(label)}</button>`;
            }).join('');

            this.audioMenu.querySelectorAll('.chp-menu-item').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = parseInt(btn.dataset.audio, 10);
                    this.hls.audioTrack = idx;
                    this._highlightActiveAudioTrack();
                    this.audioMenu.classList.remove('open');
                });
            });
        }

        _highlightActiveAudioTrack() {
            if (!this.hls) return;
            this.audioMenu.querySelectorAll('.chp-menu-item').forEach(b => {
                b.classList.toggle('chp-active', parseInt(b.dataset.audio, 10) === this.hls.audioTrack);
            });
        }

        // Native <video>.audioTracks (Safari/WebKit) — used when playing native
        // HLS or a file with embedded alternate audio tracks without hls.js.
        _populateNativeAudioMenu() {
            const list = this.video.audioTracks;
            if (!list || list.length <= 1) { this._resetAudioMenu(); return; }

            this.audioBtn.style.display = 'inline-flex';
            const items = [];
            for (let i = 0; i < list.length; i++) {
                const t = list[i];
                items.push(`<button class="chp-menu-item${t.enabled ? ' chp-active' : ''}" data-native-audio="${i}">${escapeHtml(t.label || t.language || 'Track ' + (i + 1))}</button>`);
            }
            this.audioMenu.innerHTML = items.join('');
            this.audioMenu.querySelectorAll('.chp-menu-item').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = parseInt(btn.dataset.nativeAudio, 10);
                    for (let i = 0; i < list.length; i++) list[i].enabled = (i === idx);
                    this.audioMenu.querySelectorAll('.chp-menu-item').forEach(b => b.classList.remove('chp-active'));
                    btn.classList.add('chp-active');
                    this.audioMenu.classList.remove('open');
                });
            });
        }

        currentTime() { return this.player?(this.player.currentTime()||0):(this.video?.currentTime||0); }
        duration() { return this.player?(this.player.duration()||0):(this.video?.duration||0); }

        _destroyHls() {
            if (this.hls) { try { this.hls.destroy(); } catch (e) {} this.hls = null; }
        }

        destroy() {
            this._destroyHls();
            this._destroyShaka();
            this._stopSilentAudioWatch();
            clearTimeout(this.controlsHideTimer);
            if (this._extSubtitleUrl) { URL.revokeObjectURL(this._extSubtitleUrl); this._extSubtitleUrl = null; }
            if(this.player&&!this.player.isDisposed()){this.player.dispose();this.player=null;}
            else if(this.video){this.video.pause();this.video.removeAttribute('src');this.video.load();}
            this.container.innerHTML = '';
        }
    }

    function fmtTime(sec) {
        if (!isFinite(sec) || sec < 0) return '0:00';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${s.toString().padStart(2, '0')}`;
    }

    function escapeHtml(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    global.CineHubPlayer = CineHubPlayer;

})(window);