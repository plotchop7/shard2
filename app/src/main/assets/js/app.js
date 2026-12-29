(function (global) {
  'use strict';
  const Shard = (global.Shard = global.Shard || {});

  const SORT_OPTIONS = [
    ['added', 'По дате'],
    ['title', 'Название'],
    ['artist', 'Исполнитель'],
    ['albums', 'Альбомы'],
    ['dur', 'Длительность'],
    ['size', 'Размер'],
    ['random', 'Вперемешку']
  ];

  const SOURCE_ORDER = ['ytm', 'yt', 'local'];
  const SOURCE_LABEL = { ytm: 'ytm', yt: 'yt', local: 'loc' };
  const SEARCH_TABS = ['tracks', 'albums', 'artists'];
  const SEARCH_TAB_LABELS = { tracks: 'Треки', albums: 'Альбомы', artists: 'Авторы' };
  const WAVE_COUNT = 50;

  const SVG_PLAY_PATH = '<path d="M8 5.4a1 1 0 0 1 1.52-.85l10.2 6.6a1 1 0 0 1 0 1.7l-10.2 6.6A1 1 0 0 1 8 18.6V5.4z"></path>';
  const SVG_DL_BOLD = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v12.5"></path><polyline points="6.5 10.8 12 16.3 17.5 10.8"></polyline><line x1="4.5" y1="20.5" x2="19.5" y2="20.5"></line></svg>';
  const SVG_PLAY_SM = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">${SVG_PLAY_PATH}</svg>`;
  const SVG_PLAY_UNI = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">${SVG_PLAY_PATH}</svg>`;
  const SVG_DOTS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="12" r="2"></circle><circle cx="12" cy="12" r="2"></circle><circle cx="18" cy="12" r="2"></circle></svg>';
  const SVG_CHEVRON = '<svg class="sort-dropdown-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';
  const SVG_SORT_REV = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14"></path><polyline points="4.5 8.5 8 5 11.5 8.5"></polyline><path d="M16 19V5"></path><polyline points="12.5 15.5 16 19 19.5 15.5"></polyline></svg>';

  const peaksCache = new Map();
  const lyricsCache = new Map();

  const ui = {
    openPlaylist: null,
    openLocalAlbum: null,
    plQuery: '',
    plSearchMode: false,
    plRandomSeed: 1,
    sortMenuOpen: false,
    isSeeking: false,
    seekRatioPreview: 0,
    libraryError: '',
    inlineSearchOpen: false,
    searchOpen: false,
    searchTab: 'tracks',
    searchQuery: '',
    searchMode: false,
    searchLoading: false,
    searchLoadingMore: false,
    searchError: '',
    searchResults: [],
    searchNextPage: null,
    searchReqId: 0,
    remoteView: null,
    lastDlRenderSig: '',
    lastDlSheetSig: '',
    preSearchScroll: 0,
    blockViewClickUntil: 0,
    sheetOpen: false,
    queueOpen: false,
    lyricsOpen: false,
    dlSheetOpen: false,
    inverted: false,
    waveTrackId: null,
    lastCoverUrl: '',
    backdropTimer: null,
    lyricsTrackId: null,
    lyricsData: null,
    lyricsLoading: false,
    lyricsActiveIdx: -1,
    lyricsBrowsingUntil: 0
  };

  const dom = {};
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatTrackSub(t, includeDuration = true) {
    const parts = [];
    if (t && t.artist) parts.push(t.artist);
    if (t && t.album) parts.push(t.album);
    if (includeDuration && t && t.duration > 0) parts.push(formatTime(t.duration));
    return parts.join(' · ');
  }

  function focusInputAtEnd(inp) {
    if (!inp) return;
    inp.focus();
    const moveEnd = () => {
      try {
        const len = inp.value.length;
        inp.setSelectionRange(len, len);
        inp.scrollLeft = inp.scrollWidth;
      } catch (_) {}
    };
    moveEnd();
    requestAnimationFrame(moveEnd);
  }

  function parkCursorAtEnd(inp) {
    if (!inp) return;
    try {
      const len = inp.value.length;
      inp.setSelectionRange(len, len);
      inp.scrollLeft = inp.scrollWidth;
    } catch (_) {}
  }

  function searchIconSvg(asCross) {
    return asCross
      ? '<path d="m6 6 12 12M18 6 6 18"></path>'
      : '<circle cx="10.8" cy="10.8" r="6.3"></circle><path d="m16 16 4.2 4.2"></path>';
  }

  function playIconPaths(isPlaying, isLoading) {
    if (isLoading) {
      return '<circle cx="6.5" cy="12" r="2"></circle><circle cx="12" cy="12" r="2"></circle><circle cx="17.5" cy="12" r="2"></circle>';
    }
    if (isPlaying) {
      return '<rect x="6" y="5" width="4" height="14" rx="1.2"></rect><rect x="14" y="5" width="4" height="14" rx="1.2"></rect>';
    }
    return SVG_PLAY_PATH;
  }

  function repeatIconPaths(mode) {
    const base = '<polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path>';
    if (mode === 1) {
      return base + '<path d="M12 9.5v5"></path><path d="M10.7 10.6 12 9.5"></path>';
    }
    return base;
  }

  function searchPlaceholderFor(source) {
    if (source === 'local' || ui.searchTab === 'tracks') return 'Поиск...';
    return `${SEARCH_TAB_LABELS[ui.searchTab] || 'Поиск'}...`;
  }

  function isEditingInput() {
    const el = document.activeElement;
    if (!el) return false;
    if (el === dom.inputTopbarSearch) return true;
    if (!dom.view || !dom.view.contains(el)) return false;
    return el.tagName === 'INPUT' || el.tagName === 'SELECT';
  }

  function triggerViewTransition(dir) {
    if (!dom.view || !dir) return;
    dom.view.classList.remove('anim-fwd', 'anim-back');
    void dom.view.offsetWidth;
    dom.view.classList.add(dir === 'back' ? 'anim-back' : 'anim-fwd');
  }

  function triggerSearchSlide(dir) {
    const body = $('search-body');
    if (!body || !dir) return;
    body.classList.remove('anim-slide-left', 'anim-slide-right');
    void body.offsetWidth;
    body.classList.add(dir === 'left' ? 'anim-slide-left' : 'anim-slide-right');
  }

  function spinMainSearchIcon() {
    const btn = $('btn-search-act');
    if (!btn || !btn.classList.contains('visible')) return;
    btn.classList.remove('instant', 'spinning');
    void btn.offsetWidth;
    btn.classList.add('spinning');
    setTimeout(() => {
      const b = $('btn-search-act');
      if (b) b.classList.remove('spinning');
    }, 460);
  }

  function playAllStartIndex(st) {
    return (st && st.playback && st.playback.shuffle) ? -1 : 0;
  }

  function cacheDom() {
    dom.brandRefresh = $('brand-refresh');
    dom.topbarSearchForm = $('topbar-search-form');
    dom.inputTopbarSearch = $('input-topbar-search');
    dom.btnTopbarSource = $('btn-topbar-source');
    dom.btnSearch = $('btn-search');
    dom.view = $('view-container');

    dom.dlBar = $('dl-bar');
    dom.dlStatus = $('dl-status');
    dom.dlPct = $('dl-pct');
    dom.dlFill = $('dl-progress-fill');

    dom.dlSheet = $('dl-sheet');
    dom.dlSheetHead = $('dl-sheet-head');
    dom.dlSheetTitle = $('dl-sheet-title');
    dom.dlSheetList = $('dl-sheet-list');
    dom.btnDlToggle = $('btn-dl-toggle');
    dom.iconDlToggle = $('icon-dl-toggle');
    dom.btnDlCancel = $('btn-dl-cancel');

    dom.miniPlayer = $('mini-player');
    dom.miniInner = $('mini-inner');
    dom.miniProgressFill = $('mini-progress-fill');
    dom.miniCover = $('mini-cover');
    dom.miniTitle = $('mini-title');
    dom.miniSub = $('mini-sub');

    dom.backdrop = $('sheet-backdrop');
    dom.playerSheet = $('player-sheet');
    dom.sheetTop = $('sheet-top');
    dom.sheetCover = $('sheet-cover');
    dom.sheetTitle = $('sheet-title');
    dom.sheetSub = $('sheet-sub');
    dom.btnSheetPrev = $('btn-sheet-prev');
    dom.btnSheetPlay = $('btn-sheet-play');
    dom.iconSheetPlay = $('icon-sheet-play');
    dom.btnSheetNext = $('btn-sheet-next');

    dom.waveCapsule = $('wave-capsule');
    dom.waveTrack = $('wave-track');
    dom.waveBarsBg = $('wave-bars-bg');
    dom.waveBarsFg = $('wave-bars-fg');
    dom.waveCursor = $('wave-cursor');
    dom.timeCur = $('time-cur');
    dom.timeDur = $('time-dur');

    dom.btnShuffle = $('btn-shuffle');
    dom.btnRepeat = $('btn-repeat');
    dom.iconRepeat = $('icon-repeat');
    dom.btnLyrics = $('btn-lyrics');

    dom.queueSheet = $('queue-sheet');
    dom.queueHead = $('queue-head');
    dom.queueCount = $('queue-count');
    dom.queueList = $('queue-list');

    dom.lyricsSheet = $('lyrics-sheet');
    dom.lyricsHead = $('lyrics-head');
    dom.lyricsTitle = $('lyrics-title');
    dom.lyricsBody = $('lyrics-body');
  }

  // --- РЕАЛЬНАЯ ВОЛНОВАЯ ПОЛОСА ПРОКРУТКИ (50 ПОЛОСОК, ДРОБНОЕ ЗАПОЛНЕНИЕ) ---
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || 'shard');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 1;
  }

  function makeFallbackPeaks(key) {
    let seed = hashSeed(key);
    const rawArr = [];
    let maxVal = 0.001;
    for (let i = 0; i < WAVE_COUNT; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const r1 = (seed & 0xFFFF) / 0xFFFF;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const r2 = (seed & 0xFFFF) / 0xFFFF;
      const env = 0.45 + 0.55 * Math.sin((i / (WAVE_COUNT - 1)) * Math.PI);
      const raw = (0.18 + ((r1 + r2) * 0.5) * 0.82) * (0.55 + 0.45 * env);
      rawArr.push(raw);
      if (raw > maxVal) maxVal = raw;
    }
    return rawArr.map((v) => Math.max(16, Math.min(100, Math.round((v / maxVal) * 100))));
  }

  function applyWaveformHeights(heights) {
    if (!dom.waveBarsBg || !dom.waveBarsFg) return;
    const layers = [dom.waveBarsBg, dom.waveBarsFg];
    layers.forEach((layer) => {
      if (layer.children.length !== WAVE_COUNT) {
        layer.innerHTML = heights.map((h) => `<span class="wave-bar" style="height:${h}%"></span>`).join('');
      } else {
        const bars = layer.children;
        for (let i = 0; i < WAVE_COUNT; i++) {
          bars[i].style.height = `${heights[i] || 20}%`;
        }
      }
    });
  }

  function loadWaveformForTrack(track) {
    const key = track ? String(track.id) : '__empty';
    if (ui.waveTrackId === key && dom.waveBarsBg.children.length === WAVE_COUNT) return;
    ui.waveTrackId = key;

    if (!track) {
      applyWaveformHeights(Array(WAVE_COUNT).fill(18));
      return;
    }

    const cached = peaksCache.get(key);
    if (cached) {
      applyWaveformHeights(cached);
      return;
    }

    applyWaveformHeights(makeFallbackPeaks(key));

    if (!track.isRemote && Number(track.mediaId) > 0) {
      Shard.Bridge.fetchTrackPeaks(track.mediaId).then((peaks) => {
        if (peaks && peaks.length === WAVE_COUNT) {
          peaksCache.set(key, peaks);
          if (ui.waveTrackId === key) {
            applyWaveformHeights(peaks);
          }
        }
      });
    }
  }

  function renderWaveformProgress(ratio) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
    const pct = clamped * 100;
    dom.miniProgressFill.style.width = `${pct}%`;
    dom.waveCursor.style.left = `${pct}%`;
    dom.waveBarsFg.style.clipPath = `inset(0 ${Math.max(0, 100 - pct)}% 0 0)`;
  }

  // --- СЛОИ ШТОРОК, BACKDROP И ПОЗИЦИЯ ПЛАШКИ ЗАГРУЗКИ ---
  function syncSheetLayers() {
    const anyOpen = ui.sheetOpen || ui.queueOpen || ui.lyricsOpen || ui.dlSheetOpen;
    if (ui.backdropTimer) {
      clearTimeout(ui.backdropTimer);
      ui.backdropTimer = null;
    }
    if (anyOpen) {
      dom.backdrop.hidden = false;
      requestAnimationFrame(() => dom.backdrop.classList.add('is-open'));
    } else {
      dom.backdrop.classList.remove('is-open');
      ui.backdropTimer = setTimeout(() => {
        ui.backdropTimer = null;
        if (!ui.sheetOpen && !ui.queueOpen && !ui.lyricsOpen && !ui.dlSheetOpen) {
          dom.backdrop.hidden = true;
        }
      }, 240);
    }

    dom.dlBar.classList.remove('is-elevated-player', 'is-elevated-tall', 'is-covered');
    if (ui.queueOpen || ui.lyricsOpen) {
      dom.dlBar.classList.add('is-elevated-tall');
    } else if (ui.sheetOpen) {
      dom.dlBar.classList.add('is-elevated-player');
    }
    if (ui.dlSheetOpen) {
      dom.dlBar.classList.add('is-covered');
    }
  }

  function openPlayerSheet() {
    if (ui.sheetOpen) return;
    ui.sheetOpen = true;
    Shard.Bridge.haptic(1);
    dom.playerSheet.style.transform = '';
    dom.playerSheet.classList.remove('is-dragging');
    dom.playerSheet.classList.add('is-open');
    dom.playerSheet.setAttribute('aria-hidden', 'false');
    syncSheetLayers();
    renderDockMeta();
    renderDockTime(Shard.Audio.getSnapshot());
  }

  function closePlayerSheet(withHaptic = true) {
    if (!ui.sheetOpen) return;
    ui.sheetOpen = false;
    if (withHaptic) Shard.Bridge.haptic(1);
    dom.playerSheet.style.transform = '';
    dom.playerSheet.classList.remove('is-dragging', 'is-open');
    dom.playerSheet.setAttribute('aria-hidden', 'true');
    syncSheetLayers();
  }

  function openQueueSheet() {
    if (ui.lyricsOpen) closeLyricsSheet(false);
    ui.queueOpen = true;
    Shard.Bridge.haptic(1);
    renderQueueList();
    dom.queueSheet.style.transform = '';
    dom.queueSheet.classList.remove('is-dragging');
    dom.queueSheet.classList.add('is-open');
    dom.queueSheet.setAttribute('aria-hidden', 'false');
    syncSheetLayers();
    requestAnimationFrame(() => {
      const active = dom.queueList.querySelector('.track-row.is-playing');
      if (active) active.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }

  function closeQueueSheet(withHaptic = true) {
    if (!ui.queueOpen) return;
    ui.queueOpen = false;
    if (withHaptic) Shard.Bridge.haptic(1);
    dom.queueSheet.style.transform = '';
    dom.queueSheet.classList.remove('is-dragging', 'is-open');
    dom.queueSheet.setAttribute('aria-hidden', 'true');
    syncSheetLayers();
  }

  function openLyricsSheet() {
    if (ui.queueOpen) closeQueueSheet(false);
    ui.lyricsOpen = true;
    Shard.Bridge.haptic(1);
    dom.lyricsSheet.style.transform = '';
    dom.lyricsSheet.classList.remove('is-dragging');
    dom.lyricsSheet.classList.add('is-open');
    dom.lyricsSheet.setAttribute('aria-hidden', 'false');
    syncSheetLayers();
    ensureLyricsLoaded();
  }

  function closeLyricsSheet(withHaptic = true) {
    if (!ui.lyricsOpen) return;
    ui.lyricsOpen = false;
    if (withHaptic) Shard.Bridge.haptic(1);
    dom.lyricsSheet.style.transform = '';
    dom.lyricsSheet.classList.remove('is-dragging', 'is-open');
    dom.lyricsSheet.setAttribute('aria-hidden', 'true');
    syncSheetLayers();
  }

  function openDlSheet() {
    if (ui.dlSheetOpen) return;
    ui.dlSheetOpen = true;
    ui.lastDlSheetSig = '';
    Shard.Bridge.haptic(1);
    renderDlSheet();
    dom.dlSheet.style.transform = '';
    dom.dlSheet.classList.remove('is-dragging');
    void dom.dlSheet.offsetHeight;
    dom.dlSheet.classList.add('is-open');
    dom.dlSheet.setAttribute('aria-hidden', 'false');
    syncSheetLayers();
  }

  function closeDlSheet(withHaptic = true) {
    if (!ui.dlSheetOpen) return;
    ui.dlSheetOpen = false;
    ui.lastDlSheetSig = '';
    if (withHaptic) Shard.Bridge.haptic(1);
    dom.dlSheet.style.transform = '';
    dom.dlSheet.classList.remove('is-dragging', 'is-open');
    dom.dlSheet.setAttribute('aria-hidden', 'true');
    syncSheetLayers();
  }

  // --- ВСТРОЕННЫЙ ПОИСК В ШАПКЕ ---
  function hasExistingSearch() {
    return Boolean(ui.searchResults.length > 0 || ui.remoteView || ui.searchMode);
  }

  function syncTopbarSearchUi() {
    const source = Shard.Store.getState().settings.searchSource || 'ytm';
    dom.topbarSearchForm.hidden = !ui.inlineSearchOpen;
    dom.btnSearch.classList.toggle('is-active', ui.searchOpen || ui.inlineSearchOpen);
    if (ui.inlineSearchOpen) {
      dom.btnTopbarSource.textContent = SOURCE_LABEL[source] || 'ytm';
      dom.inputTopbarSearch.placeholder = searchPlaceholderFor(source);
      if (dom.inputTopbarSearch.value !== ui.searchQuery && document.activeElement !== dom.inputTopbarSearch) {
        dom.inputTopbarSearch.value = ui.searchQuery;
      }
    }
  }

  function openInlineSearch() {
    ui.inlineSearchOpen = true;
    ui.sortMenuOpen = false;
    syncTopbarSearchUi();
    focusInputAtEnd(dom.inputTopbarSearch);
  }

  function closeInlineSearch(blurInput = true) {
    if (!ui.inlineSearchOpen) return;
    ui.inlineSearchOpen = false;
    parkCursorAtEnd(dom.inputTopbarSearch);
    if (blurInput) dom.inputTopbarSearch.blur();
    syncTopbarSearchUi();
  }

  // --- ТЕКСТ ПЕСНИ (LYRICS) ---
  async function ensureLyricsLoaded() {
    const track = Shard.Store.getCurrentTrack();
    dom.lyricsTitle.textContent = track ? track.title : 'Текст';
    if (!track) {
      ui.lyricsTrackId = null;
      ui.lyricsData = null;
      dom.lyricsBody.innerHTML = `<div class="empty-note">Текст не найден</div>`;
      return;
    }

    if (ui.lyricsTrackId === track.id && (ui.lyricsData || ui.lyricsLoading)) {
      if (ui.lyricsData) renderLyricsContent();
      return;
    }

    ui.lyricsTrackId = track.id;
    ui.lyricsActiveIdx = -1;

    const cached = lyricsCache.get(track.id);
    if (cached) {
      ui.lyricsData = cached;
      ui.lyricsLoading = false;
      renderLyricsContent();
      return;
    }

    ui.lyricsData = null;
    ui.lyricsLoading = true;
    dom.lyricsBody.innerHTML = `<div class="empty-note">...</div>`;

    try {
      const data = await Shard.Bridge.fetchLyrics(track);
      lyricsCache.set(track.id, data);
      if (ui.lyricsTrackId === track.id) {
        ui.lyricsData = data;
        ui.lyricsLoading = false;
        renderLyricsContent();
      }
    } catch (_) {
      if (ui.lyricsTrackId === track.id) {
        ui.lyricsData = { found: false, synced: false, lines: [] };
        ui.lyricsLoading = false;
        renderLyricsContent();
      }
    }
  }

  function renderLyricsContent() {
    const data = ui.lyricsData;
    if (!data || !data.found || !Array.isArray(data.lines) || !data.lines.length) {
      dom.lyricsBody.innerHTML = `<div class="empty-note">Текст не найден</div>`;
      return;
    }
    if (data.synced) {
      dom.lyricsBody.innerHTML = data.lines.map((ln, idx) =>
        `<div class="lyric-line" data-lyric-time="${ln.time}" data-lyric-idx="${idx}">${escapeHtml(ln.text)}</div>`
      ).join('');
      syncLyricsPosition(Shard.Audio.getSnapshot().currentTime, true);
    } else {
      dom.lyricsBody.innerHTML = data.lines.map((ln) =>
        ln.text
          ? `<div class="lyric-line is-plain">${escapeHtml(ln.text)}</div>`
          : `<div style="height:10px;"></div>`
      ).join('');
    }
  }

  function syncLyricsPosition(posSec, forceScroll = false) {
    if (!ui.lyricsOpen || !ui.lyricsData || !ui.lyricsData.synced) return;
    const lines = ui.lyricsData.lines;
    if (!lines || !lines.length) return;

    let activeIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].time >= 0 && lines[i].time <= posSec + 0.25) activeIdx = i;
      else break;
    }

    if (activeIdx === ui.lyricsActiveIdx && !forceScroll) return;
    ui.lyricsActiveIdx = activeIdx;

    const nodes = dom.lyricsBody.children;
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].classList.toggle('is-active', i === activeIdx);
      nodes[i].classList.toggle('is-past', activeIdx >= 0 && i < activeIdx);
    }

    if (activeIdx >= 0 && nodes[activeIdx] && (forceScroll || Date.now() > ui.lyricsBrowsingUntil)) {
      nodes[activeIdx].scrollIntoView({ block: 'center', behavior: forceScroll ? 'instant' : 'smooth' });
    }
  }

  // --- ОЧЕРЕДЬ ---
  function renderQueueList() {
    const q = Shard.Bridge.getNativeQueueState();
    const tracks = Array.isArray(q.tracks) ? q.tracks : [];
    const curIdx = Number.isFinite(q.currentIndex) ? q.currentIndex : -1;
    dom.queueCount.textContent = tracks.length ? `${curIdx >= 0 ? curIdx + 1 : 0} / ${tracks.length}` : '0';

    if (!tracks.length) {
      dom.queueList.innerHTML = '';
      return;
    }

    const parts = [];
    if (curIdx > 0) {
      parts.push(`<div class="sub-heading">Ранее (${curIdx})</div>`);
      for (let i = 0; i < curIdx; i++) {
        parts.push(buildQueueRow(tracks[i], i, false, true));
      }
    }
    if (curIdx >= 0 && curIdx < tracks.length) {
      parts.push(`<div class="sub-heading">Сейчас</div>`);
      parts.push(buildQueueRow(tracks[curIdx], curIdx, true, false));
    }
    const afterStart = curIdx >= 0 ? curIdx + 1 : 0;
    if (afterStart < tracks.length) {
      parts.push(`<div class="sub-heading">Далее (${tracks.length - afterStart})</div>`);
      for (let i = afterStart; i < tracks.length; i++) {
        parts.push(buildQueueRow(tracks[i], i, false, false));
      }
    }
    dom.queueList.innerHTML = parts.join('');
  }

  function buildQueueRow(t, idx, isPlaying, isPast) {
    const cover = Shard.Bridge.coverUrlForTrack(t);
    const sub = formatTrackSub(t, true);
    return `
      <div class="track-row ${isPlaying ? 'is-playing' : ''} ${isPast ? 'is-past' : ''}" data-q-index="${idx}">
        <img class="row-cover art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async">
        <div class="row-main">
          <div class="row-title">${escapeHtml(t.title)}</div>
          <div class="row-sub">${escapeHtml(sub)}</div>
        </div>
      </div>
    `;
  }

  // --- ПЛАШКА И 30%-ШТОРКА ЗАГРУЗОК ---
  function renderDownloadBar() {
    const snap = Shard.Net.getDownloadSnapshot();
    if (!snap.isVisible) {
      dom.dlBar.hidden = true;
      if (ui.dlSheetOpen) closeDlSheet(false);
      return;
    }
    dom.dlBar.hidden = false;

    if (!snap.running && snap.pending === 0 && snap.note) {
      dom.dlStatus.textContent = snap.note;
      dom.dlPct.textContent = '';
      dom.dlFill.style.width = '100%';
    } else {
      const total = Math.max(snap.total, 1);
      dom.dlStatus.textContent = snap.paused
        ? `Пауза · ${snap.done}/${total}`
        : `${snap.done}/${total}${snap.activeTitle ? ' · ' + snap.activeTitle : ''}`;
      dom.dlPct.textContent = snap.paused ? '' : `${snap.activeProgress || 0}%`;
      const overallPct = snap.total > 0
        ? Math.round(((snap.done + (snap.activeProgress || 0) / 100) / snap.total) * 100)
        : (snap.activeProgress || 0);
      dom.dlFill.style.width = `${Math.min(100, overallPct)}%`;
    }

    syncSheetLayers();
    if (ui.dlSheetOpen) renderDlSheet();
  }

  function renderDlSheet() {
    const snap = Shard.Net.getDownloadSnapshot();
    dom.dlSheetTitle.textContent = snap.total > 0
      ? `Загрузки · ${snap.done}/${snap.total}`
      : 'Загрузки';

    dom.btnDlToggle.hidden = (!snap.running && snap.pending === 0);
    dom.iconDlToggle.innerHTML = snap.paused
      ? SVG_PLAY_PATH
      : '<rect x="6" y="5" width="4" height="14" rx="1.2"></rect><rect x="14" y="5" width="4" height="14" rx="1.2"></rect>';

    if (!snap.items || !snap.items.length) {
      const emptySig = `empty:${snap.note || ''}`;
      if (ui.lastDlSheetSig !== emptySig) {
        ui.lastDlSheetSig = emptySig;
        dom.dlSheetList.innerHTML = snap.note
          ? `<div class="empty-note">${escapeHtml(snap.note)}</div>`
          : '';
      }
      return;
    }

    const listSig = snap.items.map((it) => `${it.remoteId}:${it.state}`).join('|');
    if (listSig === ui.lastDlSheetSig && dom.dlSheetList.children.length === snap.items.length) {
      snap.items.forEach((it, i) => {
        if (it.state !== 'active') return;
        const row = dom.dlSheetList.children[i];
        if (!row) return;
        const pct = Math.max(0, Math.min(100, Number(it.progress) || 0));
        const fill = row.querySelector('.dl-item-bar-fill');
        const pctEl = row.querySelector('.dl-item-pct');
        if (fill) fill.style.width = `${pct}%`;
        if (pctEl) pctEl.textContent = `${pct}%`;
      });
      return;
    }
    ui.lastDlSheetSig = listSig;

    dom.dlSheetList.innerHTML = snap.items.map((it) => {
      const cover = Shard.Bridge.coverUrlForThumb(it.thumb);
      const isActive = it.state === 'active';
      const pct = isActive ? Math.max(0, Math.min(100, Number(it.progress) || 0)) : 0;
      const pctLabel = isActive ? `${pct}%` : (it.state === 'paused' ? '' : '···');
      return `
        <div class="dl-item">
          <img class="row-cover art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async">
          <div class="dl-item-main">
            <div class="row-title">${escapeHtml(it.title)}</div>
            <div class="row-sub">${escapeHtml(it.artist || '')}</div>
            ${isActive ? `<div class="dl-item-bar"><div class="dl-item-bar-fill" style="width:${pct}%"></div></div>` : ''}
          </div>
          ${pctLabel ? `<div class="dl-item-pct">${pctLabel}</div>` : ''}
        </div>
      `;
    }).join('');
  }

  // --- ДОК И 30%-ПАНЕЛЬ ПЛЕЕРА ---
  function renderDockMeta() {
    const st = Shard.Store.getState();
    const track = Shard.Store.getCurrentTrack();
    const snap = Shard.Audio.getSnapshot();
    const isErr = Boolean(snap.error);

    dom.miniPlayer.classList.toggle('has-track', Boolean(track));
    dom.miniSub.classList.toggle('is-error', isErr);
    dom.sheetSub.classList.toggle('is-error', isErr);

    const coverUrl = Shard.Bridge.coverUrlForTrack(track, 220);
    if (ui.lastCoverUrl !== coverUrl) {
      ui.lastCoverUrl = coverUrl;
      dom.miniCover.src = coverUrl;
      dom.sheetCover.src = coverUrl;
    }

    if (track) {
      dom.miniTitle.textContent = track.title;
      dom.sheetTitle.textContent = track.title;

      const metaSub = formatTrackSub(track, false) || track.artist || '';
      const srcTag = track.source || 'ytm';
      let subText = metaSub;
      if (isErr) {
        subText = snap.error;
      } else if (track.isRemote) {
        subText = metaSub ? `${srcTag} · ${metaSub}` : srcTag;
      }
      dom.miniSub.textContent = subText;
      dom.sheetSub.textContent = subText;
      loadWaveformForTrack(track);
    } else {
      dom.miniTitle.textContent = 'Ничего не играет';
      dom.sheetTitle.textContent = 'Ничего не играет';
      const emptySub = isErr ? snap.error : '';
      dom.miniSub.textContent = emptySub;
      dom.sheetSub.textContent = emptySub;
      loadWaveformForTrack(null);
    }

    const playSvg = playIconPaths(snap.isPlaying, snap.isLoading);
    dom.iconSheetPlay.innerHTML = playSvg;

    dom.btnShuffle.classList.toggle('is-on', Boolean(st.playback.shuffle));
    dom.btnRepeat.classList.toggle('is-on', st.playback.repeatMode === 1);
    dom.iconRepeat.innerHTML = repeatIconPaths(st.playback.repeatMode);

    if (ui.queueOpen) renderQueueList();
    if (ui.lyricsOpen && track && ui.lyricsTrackId !== track.id) ensureLyricsLoaded();
  }

  function renderDockTime(snap) {
    const stTrack = Shard.Store.getCurrentTrack();
    const cur = snap ? snap.currentTime : (Shard.Store.getState().playback.position || 0);
    const dur = (snap && snap.duration > 0) ? snap.duration : (stTrack ? stTrack.duration : 0);
    dom.timeDur.textContent = formatTime(dur);
    if (ui.isSeeking) {
      dom.timeCur.textContent = formatTime(ui.seekRatioPreview * dur);
      renderWaveformProgress(ui.seekRatioPreview);
    } else {
      dom.timeCur.textContent = formatTime(cur);
      const ratio = dur > 0 ? Math.min(1, cur / dur) : 0;
      renderWaveformProgress(ratio);
      syncLyricsPosition(cur, false);
    }
  }

  function isTrackCurrentlyPlaying(track, st) {
    const cur = Shard.Store.getCurrentTrack();
    if (!cur || !track) return false;
    if (cur.id === track.id) return true;
    if (track.remoteId && isRemotePlaying(track.remoteId, st)) return true;
    return false;
  }

  function isRemotePlaying(remoteId, st) {
    const cur = Shard.Store.getCurrentTrack();
    if (!cur || !remoteId) return false;
    return cur.remoteId === remoteId || cur.id === `yt_${remoteId}` || cur.id === st.remoteToLocal[remoteId];
  }

  function updatePlayingHighlight() {
    if (!dom.view) return;
    const st = Shard.Store.getState();
    const cur = Shard.Store.getCurrentTrack();
    const curId = cur ? cur.id : null;
    const curRemoteId = cur ? (cur.remoteId || null) : null;

    dom.view.querySelectorAll('.track-row.is-playing').forEach((el) => {
      el.classList.remove('is-playing');
    });

    if (!curId && !curRemoteId) return;

    dom.view.querySelectorAll('.track-row[data-track-id], .track-row[data-remote-id]').forEach((el) => {
      const tid = el.dataset.trackId;
      const rid = el.dataset.remoteId;
      if ((tid && tid === curId) || (rid && isRemotePlaying(rid, st))) {
        el.classList.add('is-playing');
      }
    });
  }

  // --- СОРТИРОВКА И ФИЛЬТРАЦИЯ ПЛЕЙЛИСТА ---
  function getFilteredPlaylistIds(pl, st) {
    let ids = pl.trackIds.filter((id) => Boolean(st.tracks[id]));
    const q = ui.plQuery.trim().toLowerCase();
    if (q) {
      ids = ids.filter((id) => {
        const t = st.tracks[id];
        return t.title.toLowerCase().includes(q)
          || t.artist.toLowerCase().includes(q)
          || (t.album && t.album.toLowerCase().includes(q));
      });
    }
    return ids;
  }

  function getPlaylistAlbumsLayout(pl, st) {
    const ids = getFilteredPlaylistIds(pl, st);
    const rev = Boolean(st.settings.playlistSortRev);
    const map = new Map();
    const looseIds = [];

    ids.forEach((id) => {
      const t = st.tracks[id];
      const albName = t && t.album ? t.album.trim() : '';
      if (!albName) {
        looseIds.push(id);
        return;
      }
      const key = albName.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          name: albName,
          artist: t.artist || '',
          sampleTrack: t,
          trackIds: []
        });
      }
      map.get(key).trackIds.push(id);
    });

    const dir = rev ? -1 : 1;
    const albums = Array.from(map.values()).sort((a, b) => dir * a.name.localeCompare(b.name, 'ru'));
    looseIds.sort((aId, bId) => dir * st.tracks[aId].title.localeCompare(st.tracks[bId].title, 'ru'));

    const allOrderedIds = [];
    albums.forEach((a) => {
      a.trackIds.forEach((id) => allOrderedIds.push(id));
    });
    looseIds.forEach((id) => allOrderedIds.push(id));

    return { albums, looseIds, allOrderedIds };
  }

  function getSortedPlaylistIds(pl, st) {
    const mode = st.settings.playlistSort || 'added';
    const rev = Boolean(st.settings.playlistSortRev);
    if (mode === 'albums') {
      return getPlaylistAlbumsLayout(pl, st).allOrderedIds;
    }

    const ids = getFilteredPlaylistIds(pl, st);
    if (mode === 'random') {
      const copy = ids.slice();
      let seed = ui.plRandomSeed ^ (rev ? 0x9e3779b9 : 0);
      for (let i = copy.length - 1; i > 0; i--) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const j = seed % (i + 1);
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      return copy;
    }

    const dir = rev ? -1 : 1;
    return ids.slice().sort((aId, bId) => {
      const a = st.tracks[aId];
      const b = st.tracks[bId];
      let cmp = 0;
      switch (mode) {
        case 'title':
          cmp = a.title.localeCompare(b.title, 'ru');
          break;
        case 'artist':
          cmp = a.artist.localeCompare(b.artist, 'ru') || a.title.localeCompare(b.title, 'ru');
          break;
        case 'dur':
          cmp = (a.duration || 0) - (b.duration || 0);
          break;
        case 'size':
          cmp = (b.size || 0) - (a.size || 0);
          break;
        case 'added':
        default:
          cmp = (b.addedAt || 0) - (a.addedAt || 0);
          break;
      }
      return cmp * dir;
    });
  }

  function getSortLabel(mode) {
    const found = SORT_OPTIONS.find(([val]) => val === mode);
    return found ? found[1] : 'По дате';
  }

  function buildTrackRow(t, idx, curId, action) {
    const cover = Shard.Bridge.coverUrlForTrack(t);
    const sub = formatTrackSub(t, true);
    return `
      <div class="track-row ${t.id === curId ? 'is-playing' : ''}" data-action="${action}" data-index="${idx}" data-track-id="${escapeHtml(t.id)}">
        <img class="row-cover art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async">
        <div class="row-main">
          <div class="row-title">${escapeHtml(t.title)}</div>
          <div class="row-sub">${escapeHtml(sub)}</div>
        </div>
      </div>
    `;
  }

  // --- ГЛАВНЫЙ ЭКРАН ---
  function renderHomeView(st) {
    if (ui.libraryError && !st.trackOrder.length) {
      dom.view.innerHTML = `
        <div class="empty-note">
          ${escapeHtml(ui.libraryError)}
          <div style="margin-top:14px;">
            <button class="btn btn--primary" data-action="retry-scan">Повторить</button>
          </div>
        </div>
      `;
      return;
    }

    const curId = st.playback.currentTrackId;
    const stripHtml = st.playlists.length
      ? `
        <div class="pl-strip">
          ${st.playlists.map((pl) => `
            <div class="pl-card" data-action="open-pl" data-pl="${encodeURIComponent(pl.name)}">
              <div class="pl-card-title">${escapeHtml(pl.name)}</div>
              <div class="pl-card-foot">
                <span class="pl-card-count">${pl.trackIds.length} тр.</span>
                <div class="pl-card-btns">
                  <button class="pl-mini-btn" data-action="play-pl-shuffle" data-pl="${encodeURIComponent(pl.name)}" aria-label="Вперемешку">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="16 3 21 3 21 8"></polyline>
                      <line x1="4" y1="20" x2="21" y2="3"></line>
                      <polyline points="21 16 21 21 16 21"></polyline>
                      <line x1="15" y1="15" x2="21" y2="21"></line>
                      <line x1="4" y1="4" x2="9" y2="9"></line>
                    </svg>
                  </button>
                  <button class="pl-mini-btn pl-mini-btn--play" data-action="play-pl-order" data-pl="${encodeURIComponent(pl.name)}" aria-label="Играть">
                    ${SVG_PLAY_SM}
                  </button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      `
      : '';

    const listHtml = st.trackOrder.length
      ? `<div class="list">${st.trackOrder.map((id, idx) => buildTrackRow(st.tracks[id], idx, curId, 'play-all')).join('')}</div>`
      : '';

    dom.view.innerHTML = `${stripHtml}${listHtml}`;
  }

  // --- ЭКРАН ПЛЕЙЛИСТА (КАСТОМНЫЙ ВЫПАДАЮЩИЙ СПИСОК + РЕВЕРС + АЛЬБОМЫ А-Я) ---
  function buildPlaylistContentHtml(pl, st) {
    const mode = st.settings.playlistSort || 'added';
    const curId = st.playback.currentTrackId;
    const hasQuery = Boolean(ui.plQuery.trim());

    if (mode === 'albums') {
      const { albums, looseIds } = getPlaylistAlbumsLayout(pl, st);
      if (!albums.length && !looseIds.length) {
        return `<div class="empty-note">${hasQuery ? 'Ничего не найдено' : ''}</div>`;
      }
      const albHtml = albums.length
        ? `<div class="list">${albums.map((alb, aIdx) => {
            const cover = Shard.Bridge.coverUrlForTrack(alb.sampleTrack);
            return `
              <div class="track-row track-row--featured">
                <img class="row-cover row-cover--lg art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="open-pl-album" data-idx="${aIdx}">
                <div class="row-main" data-action="open-pl-album" data-idx="${aIdx}">
                  <div class="row-title">${escapeHtml(alb.name)}</div>
                  <div class="row-sub">${escapeHtml(alb.artist ? `${alb.artist} · ${alb.trackIds.length} тр.` : `${alb.trackIds.length} тр.`)}</div>
                </div>
                <div class="row-tools">
                  <button class="play-uni-btn" data-action="play-pl-album-quick" data-idx="${aIdx}" aria-label="Играть">${SVG_PLAY_UNI}</button>
                </div>
              </div>
            `;
          }).join('')}</div>`
        : '';

      const offset = albums.reduce((sum, a) => sum + a.trackIds.length, 0);
      const looseHtml = looseIds.length
        ? `${albums.length ? `<div class="sub-heading">Треки (${looseIds.length})</div>` : ''}<div class="list">${looseIds.map((id, i) => buildTrackRow(st.tracks[id], offset + i, curId, 'play-pl-track')).join('')}</div>`
        : '';

      return `${albHtml}${looseHtml}`;
    }

    const ids = getSortedPlaylistIds(pl, st);
    if (!ids.length) {
      return `<div class="empty-note">${hasQuery ? 'Ничего не найдено' : ''}</div>`;
    }
    return `<div class="list">${ids.map((id, idx) => buildTrackRow(st.tracks[id], idx, curId, 'play-pl-track')).join('')}</div>`;
  }

  function renderPlaylistView(st) {
    const pl = Shard.Store.getPlaylist(ui.openPlaylist);
    if (!pl) {
      ui.openPlaylist = null;
      renderHomeView(st);
      return;
    }
    const sortVal = st.settings.playlistSort || 'added';
    const sortRev = Boolean(st.settings.playlistSortRev);
    const hasQuery = Boolean(ui.plQuery.trim());
    const asCross = ui.plSearchMode && hasQuery;

    const menuItemsHtml = SORT_OPTIONS.map(([val, label]) =>
      `<button type="button" class="sort-dropdown-item ${val === sortVal ? 'is-selected' : ''}" data-action="pick-pl-sort" data-val="${val}"><span>${label}</span></button>`
    ).join('');

    dom.view.innerHTML = `
      <div class="section-bar">
        <span class="section-title">${escapeHtml(pl.name)}</span>
        <button class="play-uni-btn" data-action="play-pl-current" aria-label="Играть">${SVG_PLAY_UNI}</button>
      </div>
      <form class="search-row" id="form-pl-search">
        <div class="searchbox">
          <input id="input-pl-search" type="search" placeholder="Поиск..." value="${escapeHtml(ui.plQuery)}" autocomplete="off">
          <button class="search-action ${hasQuery ? 'visible' : ''}" id="btn-pl-search-act" type="button" aria-label="${asCross ? 'Очистить' : 'Найти'}">
            <svg id="icon-pl-search" viewBox="0 0 24 24">${searchIconSvg(asCross)}</svg>
          </button>
        </div>
      </form>
      <div class="sort-row">
        <div class="sort-dropdown ${ui.sortMenuOpen ? 'is-open' : ''}" id="pl-sort-dropdown">
          <button type="button" class="sort-dropdown-btn" id="btn-sort-dropdown" data-action="toggle-sort-menu">
            <span class="sort-dropdown-label" id="sort-dropdown-label">${escapeHtml(getSortLabel(sortVal))}</span>
            ${SVG_CHEVRON}
          </button>
          <div class="sort-dropdown-menu" id="sort-dropdown-menu" ${ui.sortMenuOpen ? '' : 'hidden'}>
            ${menuItemsHtml}
          </div>
        </div>
        <button type="button" id="btn-sort-rev" class="sort-rev-btn ${sortRev ? 'is-active' : ''}" data-action="toggle-sort-rev" aria-label="Обратная сортировка">
          ${SVG_SORT_REV}
        </button>
      </div>
      <div id="pl-track-list" class="search-body">${buildPlaylistContentHtml(pl, st)}</div>
    `;
  }

  function updateSortControlsUi(st) {
    const sortVal = st.settings.playlistSort || 'added';
    const sortRev = Boolean(st.settings.playlistSortRev);
    const dd = $('pl-sort-dropdown');
    const menu = $('sort-dropdown-menu');
    const lbl = $('sort-dropdown-label');
    const revBtn = $('btn-sort-rev');
    if (dd) dd.classList.toggle('is-open', ui.sortMenuOpen);
    if (menu) {
      menu.hidden = !ui.sortMenuOpen;
      menu.querySelectorAll('.sort-dropdown-item').forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.val === sortVal);
      });
    }
    if (lbl) lbl.textContent = getSortLabel(sortVal);
    if (revBtn) revBtn.classList.toggle('is-active', sortRev);
  }

  // --- ЭКРАН ЛОКАЛЬНОГО АЛЬБОМА ---
  function resolveOpenLocalAlbum(st) {
    if (!ui.openLocalAlbum) return null;
    if (typeof ui.openLocalAlbum === 'object' && Array.isArray(ui.openLocalAlbum.trackIds)) {
      const validIds = ui.openLocalAlbum.trackIds.filter((id) => Boolean(st.tracks[id]));
      if (!validIds.length) return null;
      return { name: ui.openLocalAlbum.name, trackIds: validIds };
    }
    return Shard.Store.getLocalAlbum(String(ui.openLocalAlbum));
  }

  function renderLocalAlbumView(st) {
    const alb = resolveOpenLocalAlbum(st);
    if (!alb) {
      ui.openLocalAlbum = null;
      if (ui.openPlaylist) renderPlaylistView(st);
      else renderHomeView(st);
      return;
    }
    const curId = st.playback.currentTrackId;
    const listHtml = `<div class="list">${alb.trackIds.map((id, idx) => buildTrackRow(st.tracks[id], idx, curId, 'play-local-alb-track')).join('')}</div>`;
    dom.view.innerHTML = `
      <div class="section-bar">
        <span class="section-title">${escapeHtml(alb.name)}</span>
        <button class="play-uni-btn" data-action="play-local-alb-all" aria-label="Играть">${SVG_PLAY_UNI}</button>
      </div>
      ${listHtml}
    `;
  }

  function updatePlaylistListOnly() {
    const st = Shard.Store.getState();
    const pl = Shard.Store.getPlaylist(ui.openPlaylist);
    if (!pl) return;
    const container = $('pl-track-list');
    if (!container) return;
    container.innerHTML = buildPlaylistContentHtml(pl, st);
  }

  function updatePlSearchBtn() {
    const btn = $('btn-pl-search-act');
    const icon = $('icon-pl-search');
    if (!btn || !icon) return;
    const has = Boolean(ui.plQuery.trim());
    btn.classList.toggle('visible', has);
    icon.innerHTML = searchIconSvg(ui.plSearchMode && has);
  }

  // --- ЭКРАН ПОИСКА (YTM / YT / ЛОК, СВАЙПЫ МЕЖДУ ТРЕКИ/АЛЬБОМЫ/АВТОРЫ) ---
  function dlButtonHtml(remoteId, actionAttr) {
    const status = Shard.Net.isQueuedOrSaved(remoteId);
    if (status === 'saved') return '';
    if (status === 'queued') return `<button class="dl-icon-btn" disabled>${SVG_DOTS}</button>`;
    return `<button class="dl-icon-btn" ${actionAttr} aria-label="Скачать">${SVG_DL_BOLD}</button>`;
  }

  function getLocalSearchMatches(st) {
    const q = ui.searchQuery.trim().toLowerCase();
    if (!q) return { albums: [], playlists: [], trackIds: [] };

    const scoreText = (txt) => {
      if (!txt) return 999999;
      const idx = txt.toLowerCase().indexOf(q);
      return idx < 0 ? 999999 : idx;
    };

    const albums = (st.localAlbums || [])
      .map((a) => ({ alb: a, pos: scoreText(a.name) }))
      .filter((x) => x.pos < 999999)
      .sort((a, b) => a.pos - b.pos || a.alb.name.localeCompare(b.alb.name, 'ru'))
      .map((x) => x.alb);

    const playlists = (st.playlists || [])
      .map((p) => ({ pl: p, pos: scoreText(p.name) }))
      .filter((x) => x.pos < 999999)
      .sort((a, b) => a.pos - b.pos || a.pl.name.localeCompare(b.pl.name, 'ru'))
      .map((x) => x.pl);

    const scoredTracks = [];
    for (const id of st.trackOrder) {
      const t = st.tracks[id];
      if (!t) continue;
      const pTitle = scoreText(t.title);
      const pArtist = scoreText(t.artist);
      const pAlbum = scoreText(t.album);
      const pPl = scoreText(t.playlist);
      const bestPos = Math.min(pTitle, pArtist, pAlbum, pPl);
      if (bestPos < 999999) {
        const fieldRank = bestPos === pTitle ? 0 : (bestPos === pArtist ? 1 : (bestPos === pAlbum ? 2 : 3));
        scoredTracks.push({ id, bestPos, fieldRank, title: t.title });
      }
    }
    scoredTracks.sort((a, b) =>
      a.bestPos - b.bestPos
      || a.fieldRank - b.fieldRank
      || a.title.localeCompare(b.title, 'ru')
    );

    return { albums, playlists, trackIds: scoredTracks.map((x) => x.id) };
  }

  function buildLocalSearchBodyHtml(st) {
    const q = ui.searchQuery.trim();
    if (!q) return '';

    const { albums, playlists, trackIds } = getLocalSearchMatches(st);
    if (!albums.length && !playlists.length && !trackIds.length) {
      return `<div class="empty-note">Ничего не найдено</div>`;
    }
    const curId = st.playback.currentTrackId;

    const albHtml = albums.length
      ? `
        <div class="list">
          ${albums.map((alb) => {
            const cover = Shard.Bridge.coverUrlForTrack(alb.sampleTrack);
            return `
              <div class="track-row track-row--featured">
                <img class="row-cover row-cover--lg art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="open-local-album" data-alb="${encodeURIComponent(alb.name)}">
                <div class="row-main" data-action="open-local-album" data-alb="${encodeURIComponent(alb.name)}">
                  <div class="row-title">${escapeHtml(alb.name)}</div>
                  <div class="row-sub">${escapeHtml(alb.artist ? `${alb.artist} · ${alb.trackIds.length} тр.` : `${alb.trackIds.length} тр.`)}</div>
                </div>
                <div class="row-tools">
                  <button class="play-uni-btn" data-action="play-local-alb-quick" data-alb="${encodeURIComponent(alb.name)}" aria-label="Играть">${SVG_PLAY_UNI}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `
      : '';

    const plHtml = playlists.length
      ? `
        <div class="list">
          ${playlists.map((pl) => `
            <div class="track-row track-row--featured">
              <div class="row-main" data-action="open-pl-from-search" data-pl="${encodeURIComponent(pl.name)}">
                <div class="row-title">${escapeHtml(pl.name)}</div>
                <div class="row-sub">Плейлист · ${pl.trackIds.length} тр.</div>
              </div>
              <div class="row-tools">
                <button class="play-uni-btn" data-action="play-pl-order" data-pl="${encodeURIComponent(pl.name)}" aria-label="Играть">${SVG_PLAY_UNI}</button>
              </div>
            </div>
          `).join('')}
        </div>
      `
      : '';

    const trHtml = trackIds.length
      ? `<div class="list">${trackIds.map((id, idx) => buildTrackRow(st.tracks[id], idx, curId, 'play-local-search')).join('')}</div>`
      : '';

    return `${albHtml}${plHtml}${trHtml}`;
  }

  function buildSearchBodyHtml(st, source) {
    if (source === 'local') {
      return `<div id="local-search-body">${buildLocalSearchBodyHtml(st)}</div>`;
    }
    if (ui.searchLoading) {
      return `<div class="empty-note">...</div>`;
    }
    if (ui.searchError && ui.searchResults.length === 0) {
      return `<div class="empty-note">${escapeHtml(ui.searchError)}</div>`;
    }
    if (ui.searchResults.length > 0) {
      const inlineErr = ui.searchError ? `<div class="inline-err">${escapeHtml(ui.searchError)}</div>` : '';
      const moreBtn = ui.searchNextPage
        ? `<button class="btn" data-action="search-more" ${ui.searchLoadingMore ? 'disabled' : ''}>${ui.searchLoadingMore ? '...' : 'Загрузить ещё'}</button>`
        : '';

      const itemsHtml = `<div class="list">` + ui.searchResults.map((item, idx) => {
        const cover = Shard.Bridge.coverUrlForThumb(item.thumb);
        if (item.kind === 'track') {
          const sub = formatTrackSub(item, true);
          const dlBtn = dlButtonHtml(item.remoteId, `data-action="dl-search-track" data-idx="${idx}"`);
          return `
            <div class="track-row ${isRemotePlaying(item.remoteId, st) ? 'is-playing' : ''}" data-remote-id="${escapeHtml(item.remoteId)}">
              <img class="row-cover art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="play-remote-search" data-idx="${idx}">
              <div class="row-main" data-action="play-remote-search" data-idx="${idx}">
                <div class="row-title">${escapeHtml(item.title)}</div>
                <div class="row-sub">${escapeHtml(sub)}</div>
              </div>
              ${dlBtn ? `<div class="row-tools">${dlBtn}</div>` : ''}
            </div>
          `;
        }
        if (item.kind === 'album') {
          return `
            <div class="track-row">
              <img class="row-cover art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="open-remote-album" data-source="search" data-idx="${idx}">
              <div class="row-main" data-action="open-remote-album" data-source="search" data-idx="${idx}">
                <div class="row-title">${escapeHtml(item.title)}</div>
                <div class="row-sub">${escapeHtml(item.artist)}${item.count ? ' · ' + item.count + ' тр.' : ''}</div>
              </div>
              <div class="row-tools"><button class="dl-icon-btn" data-action="dl-remote-album-quick" data-source="search" data-idx="${idx}" aria-label="Скачать">${SVG_DL_BOLD}</button></div>
            </div>
          `;
        }
        return `
          <div class="track-row" data-action="open-remote-artist" data-idx="${idx}">
            <img class="row-cover row-cover--round art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async">
            <div class="row-main">
              <div class="row-title">${escapeHtml(item.name)}</div>
              <div class="row-sub">Исполнитель</div>
            </div>
          </div>
        `;
      }).join('') + `</div>`;

      return `${itemsHtml}${inlineErr}${moreBtn}`;
    }
    if (ui.searchQuery && ui.searchMode) {
      return `<div class="empty-note">Ничего не найдено</div>`;
    }
    return '';
  }

  // --- ЭКРАН УДАЛЁННОГО АЛЬБОМА ---
  function renderRemoteAlbumView(st) {
    const alb = ui.remoteView.data;
    const notSavedCount = alb.tracks.filter((t) => !Shard.Net.isQueuedOrSaved(t.remoteId)).length;
    const dlAllBtn = notSavedCount > 0
      ? `<button class="dl-icon-btn" data-action="dl-current-album" aria-label="Скачать">${SVG_DL_BOLD}</button>`
      : '';
    const listHtml = alb.tracks.length
      ? alb.tracks.map((t, idx) => {
          const cover = Shard.Bridge.coverUrlForThumb(t.thumb || alb.thumb);
          const sub = formatTrackSub(t, true);
          const dlBtn = dlButtonHtml(t.remoteId, `data-action="dl-album-track" data-idx="${idx}"`);
          return `
            <div class="track-row ${isRemotePlaying(t.remoteId, st) ? 'is-playing' : ''}" data-remote-id="${escapeHtml(t.remoteId)}">
              <img class="row-cover art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="play-remote-album" data-idx="${idx}">
              <div class="row-main" data-action="play-remote-album" data-idx="${idx}">
                <div class="row-title"><span class="row-num">${String(t.trackNumber || idx + 1).padStart(2, '0')}</span>${escapeHtml(t.title)}</div>
                <div class="row-sub">${escapeHtml(sub)}</div>
              </div>
              ${dlBtn ? `<div class="row-tools">${dlBtn}</div>` : ''}
            </div>
          `;
        }).join('')
      : `<div class="empty-note">Пусто</div>`;
    dom.view.innerHTML = `
      <div class="section-bar">
        <span class="section-title">${escapeHtml(alb.title)}</span>
        <div class="row-tools">
          <button class="play-uni-btn" data-action="play-remote-album-all" aria-label="Играть">${SVG_PLAY_UNI}</button>
          ${dlAllBtn}
        </div>
      </div>
      <div class="list">${listHtml}</div>
    `;
  }

  // --- ЭКРАН УДАЛЁННОГО АРТИСТА (С КНОПКОЙ "ЗАГРУЗИТЬ ЕЩЁ" ДЛЯ АЛЬБОМОВ) ---
  function renderRemoteArtistView(st) {
    const view = ui.remoteView;
    const art = view.data;
    const sel = view.selectedIds;
    const batchControls = view.selectMode
      ? `
        <div class="batch-bar">
          <button class="btn btn--sm" data-action="artist-select-all">Все</button>
          <button id="btn-artist-dl-selected" class="dl-icon-btn" data-action="artist-dl-selected" ${sel.size === 0 ? 'disabled' : ''} aria-label="Скачать">${SVG_DL_BOLD}</button>
          <button class="btn btn--sm" data-action="artist-toggle-select">Отмена</button>
        </div>
      `
      : '';
    const albumsHtml = art.albums.length
      ? art.albums.map((alb, idx) => {
          const cover = Shard.Bridge.coverUrlForThumb(alb.thumb);
          return `
            <div class="track-row">
              ${view.selectMode ? `<input class="row-check" type="checkbox" data-action="artist-check-alb" data-id="${escapeHtml(alb.id)}" ${sel.has(alb.id) ? 'checked' : ''}>` : ''}
              <img class="row-cover art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="open-remote-album" data-source="artist" data-idx="${idx}">
              <div class="row-main" data-action="open-remote-album" data-source="artist" data-idx="${idx}">
                <div class="row-title">${escapeHtml(alb.title)}</div>
                <div class="row-sub">${alb.count ? `${alb.count} тр.` : 'Релиз'}</div>
              </div>
              ${view.selectMode ? '' : `<div class="row-tools"><button class="dl-icon-btn" data-action="dl-remote-album-quick" data-source="artist" data-idx="${idx}" aria-label="Скачать">${SVG_DL_BOLD}</button></div>`}
            </div>
          `;
        }).join('')
      : '';
    const moreAlbBtn = art.albumsNextToken
      ? `<button class="btn" data-action="artist-more-albums" ${view.loadingMoreAlbums ? 'disabled' : ''}>${view.loadingMoreAlbums ? '...' : 'Загрузить ещё'}</button>`
      : '';
    const tracksHtml = art.tracks.length
      ? art.tracks.map((t, idx) => {
          const cover = Shard.Bridge.coverUrlForThumb(t.thumb);
          const sub = formatTrackSub(t, true);
          const dlBtn = dlButtonHtml(t.remoteId, `data-action="dl-artist-track" data-idx="${idx}"`);
          return `
            <div class="track-row ${isRemotePlaying(t.remoteId, st) ? 'is-playing' : ''}" data-remote-id="${escapeHtml(t.remoteId)}">
              <img class="row-cover art-bw" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="play-remote-artist" data-idx="${idx}">
              <div class="row-main" data-action="play-remote-artist" data-idx="${idx}">
                <div class="row-title">${escapeHtml(t.title)}</div>
                <div class="row-sub">${escapeHtml(sub)}</div>
              </div>
              ${dlBtn ? `<div class="row-tools">${dlBtn}</div>` : ''}
            </div>
          `;
        }).join('')
      : '';

    const inlineErr = ui.searchError ? `<div class="inline-err">${escapeHtml(ui.searchError)}</div>` : '';

    dom.view.innerHTML = `
      <div class="section-bar">
        <span class="section-title">${escapeHtml(art.name)}</span>
        ${art.albums.length && !view.selectMode ? `<button class="btn btn--sm" data-action="artist-toggle-select">Выбрать</button>` : ''}
      </div>
      ${batchControls}
      ${albumsHtml ? `<div class="sub-heading">Альбомы (${art.albums.length})</div><div class="list">${albumsHtml}</div>${moreAlbBtn}` : ''}
      ${tracksHtml ? `<div class="sub-heading">Треки (${art.tracks.length})</div><div class="list">${tracksHtml}</div>` : ''}
      ${inlineErr}
    `;
  }

  function renderSearchView(st) {
    const source = st.settings.searchSource || 'ytm';
    if (source !== 'local' && ui.remoteView) {
      if (ui.remoteView.type === 'album') { renderRemoteAlbumView(st); return; }
      if (ui.remoteView.type === 'artist') { renderRemoteArtistView(st); return; }
    }

    const existingForm = $('form-search');
    const bodyWrap = $('search-body');
    if (existingForm && bodyWrap) {
      const inp = $('input-search');
      const toggleBtn = $('btn-source-toggle');
      if (inp) {
        inp.placeholder = searchPlaceholderFor(source);
        if (inp.value !== ui.searchQuery && document.activeElement !== inp) {
          inp.value = ui.searchQuery;
        }
      }
      if (toggleBtn) toggleBtn.textContent = SOURCE_LABEL[source] || 'ytm';
      updateMainSearchBtn();
      bodyWrap.innerHTML = buildSearchBodyHtml(st, source);
      return;
    }

    const hasQuery = Boolean(ui.searchQuery.trim());
    const asCross = (source === 'local' || ui.searchMode) && hasQuery;

    dom.view.innerHTML = `
      <form class="search-row" id="form-search">
        <div class="searchbox">
          <input id="input-search" type="search" placeholder="${escapeHtml(searchPlaceholderFor(source))}" value="${escapeHtml(ui.searchQuery)}" autocomplete="off">
          <button class="search-action ${hasQuery ? 'visible' : ''}" id="btn-search-act" type="button" aria-label="${asCross ? 'Очистить' : 'Найти'}">
            <svg id="icon-search-act" viewBox="0 0 24 24">${searchIconSvg(asCross)}</svg>
          </button>
        </div>
        <button type="button" id="btn-source-toggle" class="source-toggle" data-action="toggle-source">
          ${SOURCE_LABEL[source] || 'ytm'}
        </button>
      </form>
      <div id="search-body" class="search-body">${buildSearchBodyHtml(st, source)}</div>
    `;
  }

  function updateMainSearchBtn() {
    const btn = $('btn-search-act');
    const icon = $('icon-search-act');
    if (!btn || !icon) return;
    const source = Shard.Store.getState().settings.searchSource || 'ytm';
    const has = Boolean(ui.searchQuery.trim());
    btn.classList.toggle('visible', has);
    icon.innerHTML = searchIconSvg((source === 'local' || ui.searchMode) && has);
  }

  function renderView(transitionDir = null) {
    const st = Shard.Store.getState();
    syncTopbarSearchUi();
    if (ui.searchOpen) renderSearchView(st);
    else if (ui.openLocalAlbum) renderLocalAlbumView(st);
    else if (ui.openPlaylist) renderPlaylistView(st);
    else renderHomeView(st);
    if (transitionDir) triggerViewTransition(transitionDir);
  }

  // --- СЕТЕВЫЕ ЗАПРОСЫ И СКАН ---
  async function refreshLibrary(silent = false) {
    const hadTracks = Shard.Store.getState().trackOrder.length > 0;
    if (!silent && !hadTracks) {
      ui.libraryError = '';
    }
    try {
      const data = await Shard.Bridge.scanShardFolder();
      ui.libraryError = '';
      Shard.Store.setLibrary(data.playlists, data.tracks);
    } catch (err) {
      if (!silent && !hadTracks) {
        ui.libraryError = err && err.message ? err.message : 'Ошибка чтения папки Music/shard';
        renderView();
      }
    } finally {
      renderDockMeta();
    }
  }

  async function runSearch(force = false) {
    const st = Shard.Store.getState();
    const source = st.settings.searchSource || 'ytm';
    const q = ui.searchQuery.trim();
    if (!q) {
      ui.searchResults = [];
      ui.searchNextPage = null;
      ui.searchError = '';
      ui.searchLoading = false;
      renderView();
      return;
    }

    spinMainSearchIcon();

    if (source === 'local') {
      ui.searchMode = true;
      ui.searchLoading = false;
      renderView();
      return;
    }

    const reqId = ++ui.searchReqId;
    ui.searchMode = true;
    ui.remoteView = null;
    ui.searchError = '';

    if (!force) {
      const cached = Shard.Net.getCachedSearch(q, ui.searchTab, source);
      if (cached) {
        ui.searchResults = cached.items;
        ui.searchNextPage = cached.nextpage;
        ui.searchLoading = false;
        ui.searchLoadingMore = false;
        renderView();
        return;
      }
    }

    ui.searchLoading = true;
    ui.searchLoadingMore = false;
    ui.searchNextPage = null;
    renderView();

    try {
      const res = await Shard.Net.search(q, ui.searchTab, source, force);
      if (reqId !== ui.searchReqId) return;
      ui.searchResults = res.items || [];
      ui.searchNextPage = res.nextpage || null;
    } catch (err) {
      if (reqId !== ui.searchReqId) return;
      ui.searchResults = [];
      ui.searchError = err.message || 'Ошибка сети';
    } finally {
      if (reqId === ui.searchReqId) {
        ui.searchLoading = false;
        renderView();
      }
    }
  }

  async function loadMoreSearch() {
    if (!ui.searchNextPage || ui.searchLoadingMore) return;
    const reqId = ui.searchReqId;
    const source = Shard.Store.getState().settings.searchSource || 'ytm';
    ui.searchLoadingMore = true;
    ui.searchError = '';
    renderView();
    try {
      const res = await Shard.Net.searchNextPage(ui.searchQuery.trim(), ui.searchTab, source, ui.searchNextPage);
      if (reqId !== ui.searchReqId) return;
      const seen = new Set(ui.searchResults.map((x) => x.remoteId || x.id));
      (res.items || []).forEach((it) => {
        const key = it.remoteId || it.id;
        if (!seen.has(key)) { seen.add(key); ui.searchResults.push(it); }
      });
      ui.searchNextPage = res.nextpage || null;
    } catch (err) {
      if (reqId === ui.searchReqId) ui.searchError = err.message || 'Ошибка подгрузки';
    } finally {
      if (reqId === ui.searchReqId) {
        ui.searchLoadingMore = false;
        renderView();
      }
    }
  }

  async function loadMoreArtistAlbums() {
    if (!ui.remoteView || ui.remoteView.type !== 'artist') return;
    const view = ui.remoteView;
    const art = view.data;
    if (!art || !art.albumsNextToken || view.loadingMoreAlbums) return;
    const reqId = ui.searchReqId;
    const prevScroll = dom.view.scrollTop;
    view.loadingMoreAlbums = true;
    ui.searchError = '';
    renderView();
    dom.view.scrollTop = prevScroll;
    try {
      const res = await Shard.Net.fetchArtistMoreAlbums(art.id, art.albumsNextToken);
      if (reqId !== ui.searchReqId || ui.remoteView !== view) return;
      const seen = new Set(art.albums.map((a) => a.id));
      (res.albums || []).forEach((a) => {
        if (a && a.id && !seen.has(a.id)) {
          seen.add(a.id);
          art.albums.push(a);
        }
      });
      art.albumsNextToken = res.nextToken || null;
    } catch (err) {
      if (reqId === ui.searchReqId) ui.searchError = err.message || 'Ошибка подгрузки';
    } finally {
      if (reqId === ui.searchReqId && ui.remoteView === view) {
        view.loadingMoreAlbums = false;
        const keepScroll = dom.view.scrollTop;
        renderView();
        dom.view.scrollTop = keepScroll;
      }
    }
  }

  async function openRemoteAlbum(albMeta, fromArtist = null) {
    const reqId = ++ui.searchReqId;
    const source = Shard.Store.getState().settings.searchSource || 'ytm';
    ui.searchLoading = true;
    ui.searchError = '';
    ui.remoteView = null;
    renderView();
    try {
      const data = await Shard.Net.fetchAlbum(albMeta.id, albMeta.title, albMeta.artist, albMeta.source || source);
      if (reqId !== ui.searchReqId) return;
      ui.remoteView = { type: 'album', data, fromArtist };
    } catch (err) {
      if (reqId !== ui.searchReqId) return;
      ui.remoteView = fromArtist;
      ui.searchError = err.message || 'Не удалось открыть альбом';
    } finally {
      if (reqId === ui.searchReqId) {
        ui.searchLoading = false;
        renderView('fwd');
      }
    }
  }

  async function openRemoteArtist(artMeta) {
    const reqId = ++ui.searchReqId;
    const source = Shard.Store.getState().settings.searchSource || 'ytm';
    ui.searchLoading = true;
    ui.searchError = '';
    ui.remoteView = null;
    renderView();
    try {
      const data = await Shard.Net.fetchArtist(artMeta.id, artMeta.name, artMeta.source || source);
      if (reqId !== ui.searchReqId) return;
      ui.remoteView = { type: 'artist', data, selectMode: false, selectedIds: new Set(), loadingMoreAlbums: false };
    } catch (err) {
      if (reqId !== ui.searchReqId) return;
      ui.searchError = err.message || 'Не удалось открыть автора';
    } finally {
      if (reqId === ui.searchReqId) {
        ui.searchLoading = false;
        renderView('fwd');
      }
    }
  }

  function switchSearchTabByDelta(delta) {
    const idx = SEARCH_TABS.indexOf(ui.searchTab);
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= SEARCH_TABS.length) return false;
    ui.searchTab = SEARCH_TABS[nextIdx];
    ui.searchReqId++;
    ui.searchLoading = false;
    ui.searchError = '';
    Shard.Bridge.haptic(1);
    const slideDir = delta > 0 ? 'left' : 'right';
    if (ui.searchQuery.trim()) {
      runSearch(false);
    } else {
      ui.searchResults = [];
      ui.searchNextPage = null;
      renderView();
    }
    triggerSearchSlide(slideDir);
    return true;
  }

  // --- СВАЙП-ЖЕСТЫ ---
  function bindGestures() {
    // 1. Свёрнутый мини-проигрыватель: одиночный тап -> пауза/плей (+1 вибрация), свайп вверх -> 30%-панель, влево/вправо -> трек
    let mStartX = 0, mStartY = 0, mStartTime = 0, mAxis = null, mTracking = false;
    dom.miniPlayer.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      mTracking = true;
      mAxis = null;
      mStartX = e.clientX;
      mStartY = e.clientY;
      mStartTime = Date.now();
      dom.miniInner.classList.add('is-dragging');
      try { dom.miniPlayer.setPointerCapture(e.pointerId); } catch (_) {}
    });

    dom.miniPlayer.addEventListener('pointermove', (e) => {
      if (!mTracking) return;
      const dx = e.clientX - mStartX;
      const dy = e.clientY - mStartY;
      if (!mAxis && (Math.abs(dx) > 18 || Math.abs(dy) > 18)) {
        mAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      }
      if (mAxis === 'x') {
        const damped = Math.max(-72, Math.min(72, dx * 0.72));
        dom.miniInner.style.transform = `translate3d(${damped}px, 0, 0)`;
      }
    });

    const endMiniDrag = (e, cancelled) => {
      if (!mTracking) return;
      mTracking = false;
      dom.miniInner.classList.remove('is-dragging');
      dom.miniInner.style.transform = '';
      if (cancelled) return;
      const dx = e.clientX - mStartX;
      const dy = e.clientY - mStartY;
      const dt = Math.max(1, Date.now() - mStartTime);
      if (mAxis === 'x' && Math.abs(dx) > 38) {
        if (dx < 0) Shard.Audio.next();
        else Shard.Audio.prev();
      } else if (mAxis === 'y' && dy < -24) {
        openPlayerSheet();
      } else if (Math.hypot(dx, dy) < 34 || (!mAxis && dt < 400)) {
        // Одиночный тап по свёрнутой плашке -> пауза / воспроизведение / остановка загрузки
        Shard.Audio.togglePlay();
      }
    };
    dom.miniPlayer.addEventListener('pointerup', (e) => endMiniDrag(e, false));
    dom.miniPlayer.addEventListener('pointercancel', (e) => endMiniDrag(e, true));

    // 2. Волновая полоса прокрутки
    const calcWaveRatio = (clientX) => {
      const rect = dom.waveTrack.getBoundingClientRect();
      if (!rect || rect.width <= 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    dom.waveCapsule.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      ui.isSeeking = true;
      ui.seekRatioPreview = calcWaveRatio(e.clientX);
      renderDockTime(Shard.Audio.getSnapshot());
      try { dom.waveCapsule.setPointerCapture(e.pointerId); } catch (_) {}
    });

    dom.waveCapsule.addEventListener('pointermove', (e) => {
      if (!ui.isSeeking) return;
      e.stopPropagation();
      ui.seekRatioPreview = calcWaveRatio(e.clientX);
      renderDockTime(Shard.Audio.getSnapshot());
    });

    const endWaveSeek = (commit) => {
      if (!ui.isSeeking) return;
      ui.isSeeking = false;
      if (commit) {
        Shard.Bridge.haptic(1);
        Shard.Audio.seekRatio(ui.seekRatioPreview);
      } else {
        renderDockTime(Shard.Audio.getSnapshot());
      }
    };
    dom.waveCapsule.addEventListener('pointerup', (e) => { e.stopPropagation(); endWaveSeek(true); });
    dom.waveCapsule.addEventListener('pointercancel', (e) => { e.stopPropagation(); endWaveSeek(false); });

    // 3. 30%-панель плеера: вниз -> закрыть, вверх -> очередь, влево/вправо по шапке -> трек
    let sStartX = 0, sStartY = 0, sAxis = null, sTracking = false, sOnTop = false;
    dom.playerSheet.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || e.target.closest('#wave-capsule')) return;
      sTracking = true;
      sAxis = null;
      sStartX = e.clientX;
      sStartY = e.clientY;
      sOnTop = Boolean(e.target.closest('#sheet-top'));
      dom.playerSheet.classList.add('is-dragging');
      if (sOnTop) dom.sheetTop.classList.add('is-dragging');
      try { dom.playerSheet.setPointerCapture(e.pointerId); } catch (_) {}
    });

    dom.playerSheet.addEventListener('pointermove', (e) => {
      if (!sTracking) return;
      const dx = e.clientX - sStartX;
      const dy = e.clientY - sStartY;
      if (!sAxis && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
        sAxis = (sOnTop && Math.abs(dx) > Math.abs(dy)) ? 'x' : 'y';
      }
      if (sAxis === 'y') {
        if (dy > 0) {
          dom.playerSheet.style.transform = `translate3d(0, ${dy}px, 0)`;
        } else {
          dom.playerSheet.style.transform = `translate3d(0, ${Math.max(-46, dy * 0.42)}px, 0)`;
        }
      } else if (sAxis === 'x' && sOnTop) {
        const damped = Math.max(-72, Math.min(72, dx * 0.72));
        dom.sheetTop.style.transform = `translate3d(${damped}px, 0, 0)`;
      }
    });

    const endSheetDrag = (e, cancelled) => {
      if (!sTracking) return;
      sTracking = false;
      dom.playerSheet.classList.remove('is-dragging');
      dom.sheetTop.classList.remove('is-dragging');
      dom.playerSheet.style.transform = '';
      dom.sheetTop.style.transform = '';
      if (cancelled) return;
      const dx = e.clientX - sStartX;
      const dy = e.clientY - sStartY;
      if (sAxis === 'y') {
        if (dy > 44) closePlayerSheet(true);
        else if (dy < -40) openQueueSheet();
      } else if (sAxis === 'x' && sOnTop) {
        if (dx < -44) Shard.Audio.next();
        else if (dx > 44) Shard.Audio.prev();
      }
    };
    dom.playerSheet.addEventListener('pointerup', (e) => endSheetDrag(e, false));
    dom.playerSheet.addEventListener('pointercancel', (e) => endSheetDrag(e, true));

    // 4. Универсальный свайп вниз для закрытия шторок (шапка И список, если он в самом верху)
    const bindSheetDismiss = (headEl, bodyEl, sheetEl, onClose) => {
      let hStartY = 0, hTracking = false;
      headEl.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        hTracking = true;
        hStartY = e.clientY;
        sheetEl.classList.add('is-dragging');
        try { headEl.setPointerCapture(e.pointerId); } catch (_) {}
      });
      headEl.addEventListener('pointermove', (e) => {
        if (!hTracking) return;
        const dy = Math.max(-24, e.clientY - hStartY);
        sheetEl.style.transform = `translate3d(0, ${dy > 0 ? dy : dy * 0.35}px, 0)`;
      });
      const finishHead = (e, cancelled) => {
        if (!hTracking) return;
        hTracking = false;
        sheetEl.classList.remove('is-dragging');
        sheetEl.style.transform = '';
        if (!cancelled && (e.clientY - hStartY) > 48) onClose();
      };
      headEl.addEventListener('pointerup', (e) => finishHead(e, false));
      headEl.addEventListener('pointercancel', (e) => finishHead(e, true));

      if (!bodyEl) return;
      let bStartX = 0, bStartY = 0, bStartTime = 0, bCanPull = false, bPulling = false, bLastDy = 0;
      bodyEl.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) {
          bCanPull = false;
          return;
        }
        const t = e.touches[0];
        bStartX = t.clientX;
        bStartY = t.clientY;
        bStartTime = Date.now();
        bCanPull = (bodyEl.scrollTop <= 1);
        bPulling = false;
        bLastDy = 0;
      }, { passive: true });

      bodyEl.addEventListener('touchmove', (e) => {
        if (!bCanPull || e.touches.length !== 1) return;
        const t = e.touches[0];
        const dx = t.clientX - bStartX;
        const dy = t.clientY - bStartY;
        if (!bPulling) {
          if (bodyEl.scrollTop > 1 || dy < -6 || (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy))) {
            bCanPull = false;
            return;
          }
          if (dy > 10 && Math.abs(dy) > Math.abs(dx) * 1.2) {
            bPulling = true;
            sheetEl.classList.add('is-dragging');
          } else {
            return;
          }
        }
        e.preventDefault();
        bLastDy = Math.max(0, dy);
        sheetEl.style.transform = `translate3d(0, ${bLastDy}px, 0)`;
      }, { passive: false });

      const finishBody = (cancelled) => {
        if (!bPulling) {
          bCanPull = false;
          return;
        }
        const dy = bLastDy;
        const dt = Math.max(1, Date.now() - bStartTime);
        bPulling = false;
        bCanPull = false;
        bLastDy = 0;
        sheetEl.classList.remove('is-dragging');
        sheetEl.style.transform = '';
        if (!cancelled && (dy > 54 || (dy > 26 && (dy / dt) > 0.45))) {
          onClose();
        }
      };
      bodyEl.addEventListener('touchend', () => finishBody(false), { passive: true });
      bodyEl.addEventListener('touchcancel', () => finishBody(true), { passive: true });
    };

    bindSheetDismiss(dom.queueHead, dom.queueList, dom.queueSheet, () => closeQueueSheet(true));
    bindSheetDismiss(dom.lyricsHead, dom.lyricsBody, dom.lyricsSheet, () => closeLyricsSheet(true));
    bindSheetDismiss(dom.dlSheetHead, dom.dlSheetList, dom.dlSheet, () => closeDlSheet(true));

    // 5. Плашка загрузки: тап или свайп вверх -> раскрыть 30%-шторку загрузок
    let dlStartX = 0, dlStartY = 0, dlTracking = false;
    dom.dlBar.addEventListener('pointerdown', (e) => {
      dlTracking = true;
      dlStartX = e.clientX;
      dlStartY = e.clientY;
      try { dom.dlBar.setPointerCapture(e.pointerId); } catch (_) {}
    });
    const endDlBar = (e, cancelled) => {
      if (!dlTracking) return;
      dlTracking = false;
      if (cancelled) return;
      const dx = e.clientX - dlStartX;
      const dy = e.clientY - dlStartY;
      if (dy <= 28 && Math.abs(dx) < 40) openDlSheet();
    };
    dom.dlBar.addEventListener('pointerup', (e) => endDlBar(e, false));
    dom.dlBar.addEventListener('pointercancel', (e) => endDlBar(e, true));

    // 6. Горизонтальный свайп в онлайн-поиске: Треки <-> Альбомы <-> Авторы
    let swStartX = 0, swStartY = 0, swStartTime = 0, swActive = false, swLocked = false, swLastDx = 0;
    dom.view.addEventListener('touchstart', (e) => {
      swActive = false;
      swLocked = false;
      swLastDx = 0;
      if (!ui.searchOpen || ui.remoteView) return;
      const source = Shard.Store.getState().settings.searchSource || 'ytm';
      if (source === 'local') return;
      if (e.touches.length !== 1) return;
      if (e.target.closest('input') || e.target.closest('.search-row')) return;
      swStartX = e.touches[0].clientX;
      swStartY = e.touches[0].clientY;
      swStartTime = Date.now();
      swActive = true;
    }, { passive: true });

    dom.view.addEventListener('touchmove', (e) => {
      if (!swActive || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - swStartX;
      const dy = e.touches[0].clientY - swStartY;
      const idx = SEARCH_TABS.indexOf(ui.searchTab);
      const canGoPrev = idx > 0;
      const canGoNext = idx < SEARCH_TABS.length - 1;

      if (!swLocked) {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
          swActive = false;
          return;
        }
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          if ((dx > 0 && !canGoPrev) || (dx < 0 && !canGoNext)) {
            swActive = false;
            return;
          }
          swLocked = true;
          const body = $('search-body');
          if (body) body.classList.add('is-swiping');
        } else {
          return;
        }
      }

      e.preventDefault();
      let clampedDx = dx;
      if (!canGoPrev && clampedDx > 0) clampedDx = 0;
      if (!canGoNext && clampedDx < 0) clampedDx = 0;
      swLastDx = clampedDx;

      const body = $('search-body');
      if (body) {
        const offset = Math.max(-88, Math.min(88, clampedDx * 0.55));
        body.style.transform = `translate3d(${offset}px, 0, 0)`;
      }
    }, { passive: false });

    const endSearchSwipe = (cancelled) => {
      if (!swActive) return;
      const wasLocked = swLocked;
      const dx = swLastDx;
      const dt = Math.max(1, Date.now() - swStartTime);
      swActive = false;
      swLocked = false;
      swLastDx = 0;
      const body = $('search-body');
      if (body) {
        body.classList.remove('is-swiping');
        body.style.transform = '';
      }
      if (wasLocked) {
        ui.blockViewClickUntil = Date.now() + 260;
      }
      if (cancelled || !wasLocked) return;
      const fastSwipe = Math.abs(dx) > 22 && (Math.abs(dx) / dt) > 0.35;
      if (dx < -42 || (fastSwipe && dx < 0)) switchSearchTabByDelta(1);
      else if (dx > 42 || (fastSwipe && dx > 0)) switchSearchTabByDelta(-1);
    };
    dom.view.addEventListener('touchend', () => endSearchSwipe(false), { passive: true });
    dom.view.addEventListener('touchcancel', () => endSearchSwipe(true), { passive: true });
  }

  global.handleAndroidBack = () => {
    if (ui.dlSheetOpen) {
      closeDlSheet(true);
      return true;
    }
    if (ui.lyricsOpen) {
      closeLyricsSheet(true);
      return true;
    }
    if (ui.queueOpen) {
      closeQueueSheet(true);
      return true;
    }
    if (ui.sheetOpen) {
      closePlayerSheet(true);
      return true;
    }
    if (ui.sortMenuOpen) {
      ui.sortMenuOpen = false;
      updateSortControlsUi(Shard.Store.getState());
      return true;
    }
    if (ui.inlineSearchOpen) {
      closeInlineSearch(true);
      return true;
    }
    if (ui.searchOpen) {
      if (ui.remoteView) {
        ui.searchReqId++;
        ui.searchLoading = false;
        ui.remoteView = (ui.remoteView.type === 'album' && ui.remoteView.fromArtist)
          ? ui.remoteView.fromArtist : null;
        renderView('back');
        return true;
      }
      const inp = $('input-search');
      if (inp) {
        parkCursorAtEnd(inp);
        inp.blur();
      }
      ui.searchOpen = false;
      renderView('back');
      dom.view.scrollTop = ui.preSearchScroll || 0;
      return true;
    }
    if (ui.openLocalAlbum) {
      ui.openLocalAlbum = null;
      renderView('back');
      return true;
    }
    if (ui.openPlaylist) {
      ui.openPlaylist = null;
      ui.plQuery = '';
      ui.plSearchMode = false;
      ui.sortMenuOpen = false;
      renderView('back');
      return true;
    }
    return false;
  };

  global.onShardAppResume = (hadBgDownloads) => {
    Shard.Audio.syncFromNative(false);
    Shard.Net.syncFromNative();
    renderDownloadBar();
    renderDockMeta();
    renderDockTime(Shard.Audio.getSnapshot());
    updatePlayingHighlight();
    if (hadBgDownloads) refreshLibrary(true);
  };

  // --- СОБЫТИЯ ---
  function bindEvents() {
    // Надпись shard: тап -> тихое обновление базы; короткое удержание -> полная инверсия всего кроме обложек
    let brandHoldTimer = null;
    let brandHoldFired = false;
    let brandSx = 0, brandSy = 0;

    const clearBrandHold = () => {
      if (brandHoldTimer) {
        clearTimeout(brandHoldTimer);
        brandHoldTimer = null;
      }
    };

    dom.brandRefresh.addEventListener('pointerdown', (e) => {
      clearBrandHold();
      brandHoldFired = false;
      brandSx = e.clientX;
      brandSy = e.clientY;
      try { dom.brandRefresh.setPointerCapture(e.pointerId); } catch (_) {}
      brandHoldTimer = setTimeout(() => {
        brandHoldTimer = null;
        brandHoldFired = true;
        ui.inverted = !ui.inverted;
        document.documentElement.classList.toggle('is-inverted', ui.inverted);
        Shard.Bridge.setSystemBarsInverted(ui.inverted);
        Shard.Bridge.haptic(2);
      }, 900);
    });
    dom.brandRefresh.addEventListener('pointermove', (e) => {
      if (!brandHoldTimer) return;
      if (Math.hypot(e.clientX - brandSx, e.clientY - brandSy) > 36) clearBrandHold();
    });
    dom.brandRefresh.addEventListener('pointerup', clearBrandHold);
    dom.brandRefresh.addEventListener('pointercancel', clearBrandHold);

    dom.brandRefresh.addEventListener('click', () => {
      if (brandHoldFired) {
        brandHoldFired = false;
        return;
      }
      refreshLibrary(true);
    });

    // Кнопка лупы в шапке: если запросов ещё не было -> встроенная строка между shard и лупой; повторно -> возврат туда, где был
    dom.btnSearch.addEventListener('click', () => {
      if (ui.inlineSearchOpen) {
        closeInlineSearch(true);
        return;
      }
      if (ui.searchOpen) {
        const inp = $('input-search');
        if (inp) {
          parkCursorAtEnd(inp);
          inp.blur();
        }
        ui.searchOpen = false;
        renderView('back');
        dom.view.scrollTop = ui.preSearchScroll || 0;
        return;
      }
      if (!hasExistingSearch()) {
        openInlineSearch();
        return;
      }
      ui.preSearchScroll = dom.view ? dom.view.scrollTop : 0;
      ui.searchOpen = true;
      ui.sortMenuOpen = false;
      renderView('fwd');
      if (!ui.remoteView) {
        focusInputAtEnd($('input-search'));
      }
    });

    dom.inputTopbarSearch.addEventListener('input', () => {
      ui.searchQuery = dom.inputTopbarSearch.value;
    });

    dom.topbarSearchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = dom.inputTopbarSearch.value.trim();
      if (!q) return;
      ui.searchQuery = q;
      parkCursorAtEnd(dom.inputTopbarSearch);
      dom.inputTopbarSearch.blur();
      ui.preSearchScroll = dom.view ? dom.view.scrollTop : 0;
      ui.inlineSearchOpen = false;
      ui.searchOpen = true;
      ui.sortMenuOpen = false;
      renderView('fwd');
      runSearch(false);
    });

    dom.btnTopbarSource.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const cur = Shard.Store.getState().settings.searchSource || 'ytm';
      const next = SOURCE_ORDER[(SOURCE_ORDER.indexOf(cur) + 1) % SOURCE_ORDER.length];
      Shard.Store.setSetting('searchSource', next);
      syncTopbarSearchUi();
      focusInputAtEnd(dom.inputTopbarSearch);
    });

    dom.btnDlToggle.addEventListener('click', () => {
      Shard.Bridge.haptic(1);
      Shard.Net.togglePause();
    });
    dom.btnDlCancel.addEventListener('click', () => {
      Shard.Bridge.haptic(1);
      Shard.Net.cancelDownloads();
      closeDlSheet(false);
    });

    dom.btnSheetPlay.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.togglePlay(); });
    dom.btnSheetPrev.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.prev(); });
    dom.btnSheetNext.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.next(); });
    dom.btnShuffle.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.toggleShuffle(); });
    dom.btnRepeat.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.cycleRepeat(); });
    dom.btnLyrics.addEventListener('click', (e) => { e.stopPropagation(); openLyricsSheet(); });

    dom.backdrop.addEventListener('click', () => {
      if (ui.dlSheetOpen) closeDlSheet(true);
      else if (ui.lyricsOpen) closeLyricsSheet(true);
      else if (ui.queueOpen) closeQueueSheet(true);
      else if (ui.sheetOpen) closePlayerSheet(true);
    });

    document.addEventListener('click', (e) => {
      if (ui.sortMenuOpen && !e.target.closest('#pl-sort-dropdown')) {
        ui.sortMenuOpen = false;
        updateSortControlsUi(Shard.Store.getState());
      }
    });

    dom.queueList.addEventListener('click', (e) => {
      const row = e.target.closest('[data-q-index]');
      if (!row) return;
      const idx = Number(row.dataset.qIndex);
      if (Number.isFinite(idx) && idx >= 0) {
        Shard.Audio.jumpToQueue(idx);
      }
    });

    dom.lyricsBody.addEventListener('click', (e) => {
      const lineEl = e.target.closest('[data-lyric-time]');
      if (!lineEl) return;
      const tSec = Number(lineEl.dataset.lyricTime);
      if (Number.isFinite(tSec) && tSec >= 0) {
        ui.lyricsBrowsingUntil = 0;
        Shard.Bridge.haptic(1);
        Shard.Audio.seek(tSec);
      }
    });
    dom.lyricsBody.addEventListener('touchstart', () => {
      ui.lyricsBrowsingUntil = Date.now() + 4500;
    }, { passive: true });

    dom.view.addEventListener('input', (e) => {
      if (e.target.id === 'input-search') {
        ui.searchQuery = e.target.value;
        const source = Shard.Store.getState().settings.searchSource || 'ytm';
        if (source === 'local') {
          ui.searchMode = Boolean(ui.searchQuery.trim());
          updateMainSearchBtn();
          const body = $('local-search-body');
          if (body) body.innerHTML = buildLocalSearchBodyHtml(Shard.Store.getState());
        } else {
          if (ui.searchMode) ui.searchMode = false;
          updateMainSearchBtn();
        }
      } else if (e.target.id === 'input-pl-search') {
        ui.plQuery = e.target.value;
        ui.plSearchMode = Boolean(ui.plQuery.trim());
        updatePlSearchBtn();
        updatePlaylistListOnly();
      }
    });

    dom.view.addEventListener('change', (e) => {
      if (e.target.dataset.action === 'artist-check-alb' && ui.remoteView?.type === 'artist') {
        const id = e.target.dataset.id;
        if (e.target.checked) ui.remoteView.selectedIds.add(id);
        else ui.remoteView.selectedIds.delete(id);
        const dlBtn = $('btn-artist-dl-selected');
        if (dlBtn) {
          dlBtn.disabled = ui.remoteView.selectedIds.size === 0;
        }
      }
    });

    dom.view.addEventListener('submit', (e) => {
      e.preventDefault();
      if (e.target.id === 'form-search') {
        const inp = $('input-search');
        if (inp) {
          ui.searchQuery = inp.value;
          parkCursorAtEnd(inp);
          inp.blur();
        }
        runSearch(false);
      } else if (e.target.id === 'form-pl-search') {
        const inp = $('input-pl-search');
        if (inp) {
          parkCursorAtEnd(inp);
          inp.blur();
        }
      }
    });

    const playOrOpenSheet = (tracks, idx, st, opts = {}) => {
      const target = tracks[idx];
      if (target && isTrackCurrentlyPlaying(target, st)) {
        openPlayerSheet();
        return;
      }
      Shard.Audio.setQueueAndPlay(tracks, idx, { autoplay: true, ...opts });
    };

    dom.view.addEventListener('click', async (e) => {
      if (Date.now() < ui.blockViewClickUntil) return;
      if (e.target.closest('#btn-search-act')) {
        const btn = $('btn-search-act');
        const inp = $('input-search');
        const source = Shard.Store.getState().settings.searchSource || 'ytm';
        if (source === 'local' || ui.searchMode) {
          ui.searchReqId++;
          ui.searchMode = false;
          ui.searchQuery = '';
          ui.searchResults = [];
          ui.searchNextPage = null;
          ui.searchError = '';
          ui.searchLoading = false;
          if (btn) btn.classList.add('instant');
          if (inp) inp.value = '';
          renderView();
          if (btn) setTimeout(() => btn.classList.remove('instant'), 30);
          focusInputAtEnd($('input-search'));
        } else {
          if (inp) {
            ui.searchQuery = inp.value;
            parkCursorAtEnd(inp);
            inp.blur();
          }
          runSearch(false);
        }
        return;
      }

      if (e.target.closest('#btn-pl-search-act')) {
        const inp = $('input-pl-search');
        if (ui.plSearchMode) {
          ui.plSearchMode = false;
          ui.plQuery = '';
          if (inp) { inp.value = ''; focusInputAtEnd(inp); }
          updatePlSearchBtn();
          updatePlaylistListOnly();
        } else if (inp && inp.value.trim()) {
          ui.plSearchMode = true;
          updatePlSearchBtn();
          parkCursorAtEnd(inp);
          inp.blur();
        }
        return;
      }

      const el = e.target.closest('[data-action]');
      if (!el) return;
      const action = el.dataset.action;
      const st = Shard.Store.getState();

      if (action === 'retry-scan') {
        refreshLibrary(false);
      } else if (action === 'toggle-sort-menu') {
        e.stopPropagation();
        ui.sortMenuOpen = !ui.sortMenuOpen;
        updateSortControlsUi(st);
      } else if (action === 'pick-pl-sort') {
        e.stopPropagation();
        const val = el.dataset.val;
        ui.sortMenuOpen = false;
        if (val === 'random') ui.plRandomSeed = Date.now() >>> 0;
        Shard.Store.setSetting('playlistSort', val);
        Shard.Bridge.haptic(1);
        updateSortControlsUi(Shard.Store.getState());
        updatePlaylistListOnly();
      } else if (action === 'toggle-sort-rev') {
        e.stopPropagation();
        const nextRev = !Boolean(st.settings.playlistSortRev);
        if (st.settings.playlistSort === 'random') ui.plRandomSeed = Date.now() >>> 0;
        Shard.Store.setSetting('playlistSortRev', nextRev);
        Shard.Bridge.haptic(1);
        updateSortControlsUi(Shard.Store.getState());
        updatePlaylistListOnly();
      } else if (action === 'play-all') {
        const tracks = st.trackOrder.map((id) => st.tracks[id]).filter(Boolean);
        playOrOpenSheet(tracks, Number(el.dataset.index) || 0, st);
      } else if (action === 'play-pl-order' || action === 'play-pl-shuffle') {
        e.stopPropagation();
        const name = decodeURIComponent(el.dataset.pl);
        const pl = Shard.Store.getPlaylist(name);
        if (!pl || !pl.trackIds.length) return;
        Shard.Bridge.haptic(1);
        const tracks = pl.trackIds.map((id) => st.tracks[id]).filter(Boolean);
        const shuffle = action === 'play-pl-shuffle';
        Shard.Audio.setQueueAndPlay(tracks, shuffle ? -1 : 0, { autoplay: true, forceShuffle: shuffle });
      } else if (action === 'open-pl' || action === 'open-pl-from-search') {
        closeInlineSearch(true);
        ui.searchOpen = false;
        ui.openLocalAlbum = null;
        ui.openPlaylist = decodeURIComponent(el.dataset.pl);
        ui.plQuery = '';
        ui.plSearchMode = false;
        ui.sortMenuOpen = false;
        renderView('fwd');
      } else if (action === 'open-pl-album') {
        const pl = Shard.Store.getPlaylist(ui.openPlaylist);
        if (!pl) return;
        const { albums } = getPlaylistAlbumsLayout(pl, st);
        const alb = albums[Number(el.dataset.idx)];
        if (!alb) return;
        ui.sortMenuOpen = false;
        ui.openLocalAlbum = { name: alb.name, playlistName: pl.name, trackIds: alb.trackIds.slice() };
        renderView('fwd');
      } else if (action === 'play-pl-album-quick') {
        e.stopPropagation();
        const pl = Shard.Store.getPlaylist(ui.openPlaylist);
        if (!pl) return;
        const { albums } = getPlaylistAlbumsLayout(pl, st);
        const alb = albums[Number(el.dataset.idx)];
        if (!alb || !alb.trackIds.length) return;
        Shard.Bridge.haptic(1);
        const tracks = alb.trackIds.map((id) => st.tracks[id]).filter(Boolean);
        Shard.Audio.setQueueAndPlay(tracks, playAllStartIndex(st), { autoplay: true });
      } else if (action === 'open-local-album') {
        closeInlineSearch(true);
        ui.searchOpen = false;
        ui.openPlaylist = null;
        ui.openLocalAlbum = decodeURIComponent(el.dataset.alb);
        renderView('fwd');
      } else if (action === 'play-local-alb-quick') {
        e.stopPropagation();
        const alb = Shard.Store.getLocalAlbum(decodeURIComponent(el.dataset.alb));
        if (!alb || !alb.trackIds.length) return;
        Shard.Bridge.haptic(1);
        const tracks = alb.trackIds.map((id) => st.tracks[id]).filter(Boolean);
        Shard.Audio.setQueueAndPlay(tracks, playAllStartIndex(st), { autoplay: true });
      } else if (action === 'play-local-alb-all') {
        const alb = resolveOpenLocalAlbum(st);
        if (!alb || !alb.trackIds.length) return;
        Shard.Bridge.haptic(1);
        const tracks = alb.trackIds.map((id) => st.tracks[id]).filter(Boolean);
        Shard.Audio.setQueueAndPlay(tracks, playAllStartIndex(st), { autoplay: true });
      } else if (action === 'play-local-alb-track') {
        const alb = resolveOpenLocalAlbum(st);
        if (!alb) return;
        const tracks = alb.trackIds.map((id) => st.tracks[id]).filter(Boolean);
        playOrOpenSheet(tracks, Number(el.dataset.index) || 0, st);
      } else if (action === 'play-pl-current') {
        const pl = Shard.Store.getPlaylist(ui.openPlaylist);
        if (!pl) return;
        Shard.Bridge.haptic(1);
        const tracks = getSortedPlaylistIds(pl, st).map((id) => st.tracks[id]).filter(Boolean);
        Shard.Audio.setQueueAndPlay(tracks, playAllStartIndex(st), { autoplay: true });
      } else if (action === 'play-pl-track') {
        const pl = Shard.Store.getPlaylist(ui.openPlaylist);
        if (!pl) return;
        const tracks = getSortedPlaylistIds(pl, st).map((id) => st.tracks[id]).filter(Boolean);
        playOrOpenSheet(tracks, Number(el.dataset.index) || 0, st);
      } else if (action === 'play-local-search') {
        const { trackIds } = getLocalSearchMatches(st);
        const tracks = trackIds.map((id) => st.tracks[id]).filter(Boolean);
        playOrOpenSheet(tracks, Number(el.dataset.index) || 0, st);
      } else if (action === 'play-remote-search') {
        const tracksOnly = ui.searchResults.filter((x) => x.kind === 'track');
        const target = ui.searchResults[Number(el.dataset.idx)];
        const startIdx = Math.max(0, tracksOnly.indexOf(target));
        playOrOpenSheet(tracksOnly, startIdx, st);
      } else if (action === 'play-remote-album') {
        const tracks = ui.remoteView?.data?.tracks || [];
        playOrOpenSheet(tracks, Number(el.dataset.idx) || 0, st, { forceShuffle: false });
      } else if (action === 'play-remote-album-all') {
        const tracks = ui.remoteView?.data?.tracks || [];
        if (tracks.length) {
          Shard.Bridge.haptic(1);
          Shard.Audio.setQueueAndPlay(tracks, 0, { autoplay: true, forceShuffle: false });
        }
      } else if (action === 'play-remote-artist') {
        const tracks = ui.remoteView?.data?.tracks || [];
        playOrOpenSheet(tracks, Number(el.dataset.idx) || 0, st);
      } else if (action === 'toggle-source') {
        const cur = st.settings.searchSource || 'ytm';
        const next = SOURCE_ORDER[(SOURCE_ORDER.indexOf(cur) + 1) % SOURCE_ORDER.length];
        ui.searchReqId++;
        ui.searchLoading = false;
        ui.searchError = '';
        Shard.Store.setSetting('searchSource', next);
        spinMainSearchIcon();
        if (ui.searchQuery.trim()) {
          runSearch(false);
        } else {
          ui.searchResults = [];
          ui.searchNextPage = null;
          renderView();
        }
      } else if (action === 'search-more') {
        loadMoreSearch();
      } else if (action === 'artist-more-albums') {
        loadMoreArtistAlbums();
      } else if (action === 'dl-search-track') {
        e.stopPropagation();
        const item = ui.searchResults[Number(el.dataset.idx)];
        if (item) { Shard.Net.enqueueTracks([item]); renderView(); }
      } else if (action === 'open-remote-album') {
        const idx = Number(el.dataset.idx);
        const fromArtist = el.dataset.source === 'artist' ? ui.remoteView : null;
        const list = fromArtist ? fromArtist.data.albums : ui.searchResults;
        if (list[idx]) openRemoteAlbum(list[idx], fromArtist);
      } else if (action === 'dl-remote-album-quick') {
        e.stopPropagation();
        const idx = Number(el.dataset.idx);
        const list = el.dataset.source === 'artist' ? ui.remoteView.data.albums : ui.searchResults;
        const alb = list[idx];
        if (alb) {
          el.innerHTML = SVG_DOTS;
          el.disabled = true;
          try {
            const source = st.settings.searchSource || 'ytm';
            await Shard.Net.enqueueAlbumById(alb.id, alb.title, alb.artist, alb.source || source);
          } catch (err) {
            ui.searchError = err.message;
          }
          renderView();
        }
      } else if (action === 'open-remote-artist') {
        const item = ui.searchResults[Number(el.dataset.idx)];
        if (item) openRemoteArtist(item);
      } else if (action === 'dl-current-album') {
        if (ui.remoteView?.type === 'album') { Shard.Net.enqueueTracks(ui.remoteView.data.tracks); renderView(); }
      } else if (action === 'dl-album-track') {
        e.stopPropagation();
        const t = ui.remoteView?.data?.tracks?.[Number(el.dataset.idx)];
        if (t) { Shard.Net.enqueueTracks([t]); renderView(); }
      } else if (action === 'dl-artist-track') {
        e.stopPropagation();
        const t = ui.remoteView?.data?.tracks?.[Number(el.dataset.idx)];
        if (t) { Shard.Net.enqueueTracks([t]); renderView(); }
      } else if (action === 'artist-toggle-select') {
        if (ui.remoteView?.type === 'artist') {
          ui.remoteView.selectMode = !ui.remoteView.selectMode;
          ui.remoteView.selectedIds.clear();
          renderView();
        }
      } else if (action === 'artist-select-all') {
        if (ui.remoteView?.type === 'artist') {
          ui.remoteView.data.albums.forEach((a) => ui.remoteView.selectedIds.add(a.id));
          renderView();
        }
      } else if (action === 'artist-dl-selected') {
        if (ui.remoteView?.type === 'artist') {
          const chosen = ui.remoteView.data.albums.filter((a) => ui.remoteView.selectedIds.has(a.id));
          ui.remoteView.selectMode = false;
          ui.remoteView.selectedIds.clear();
          renderView();
          Shard.Net.enqueueAlbumsBatch(chosen);
        }
      }
    });

    Shard.Store.subscribe((_, reason) => {
      if (reason === 'playback:mode') {
        renderDockMeta();
        return;
      }
      if (reason === 'playback:track') {
        renderDockMeta();
        updatePlayingHighlight();
        return;
      }
      if (reason === 'settings') return;
      renderDockMeta();
      if (!isEditingInput()) {
        const prevScroll = dom.view.scrollTop;
        renderView();
        dom.view.scrollTop = prevScroll;
      }
    });

    Shard.Net.subscribe((snap) => {
      renderDownloadBar();
      renderDockMeta();
      const sig = `${snap.done}:${snap.failed}:${snap.pending}`;
      if (sig !== ui.lastDlRenderSig) {
        ui.lastDlRenderSig = sig;
        if (ui.searchOpen && !isEditingInput()) {
          const prevScroll = dom.view.scrollTop;
          renderView();
          dom.view.scrollTop = prevScroll;
        }
      }
    });

    Shard.Audio.subscribe((type, payload) => {
      if (type === 'time') renderDockTime(payload);
      else if (type === 'state' || type === 'error') {
        renderDockMeta();
        renderDockTime(payload);
      }
    });
  }

  function boot() {
    cacheDom();
    applyWaveformHeights(Array(WAVE_COUNT).fill(18));
    bindEvents();
    bindGestures();
    Shard.Audio.init();
    Shard.Net.init();
    renderDockMeta();
    renderDownloadBar();
    renderDockTime(Shard.Audio.getSnapshot());
    refreshLibrary(false);
  }

  document.addEventListener('DOMContentLoaded', boot);
})(window);
