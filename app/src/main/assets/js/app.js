(function (global) {
  'use strict';
  const Shard = (global.Shard = global.Shard || {});

  const SORT_OPTIONS = [
    ['added_desc', 'Новые сверху'],
    ['added_asc', 'Старые сверху'],
    ['title_asc', 'Название (А → Я)'],
    ['title_desc', 'Название (Я → А)'],
    ['artist_asc', 'Исполнитель (А → Я)'],
    ['artist_desc', 'Исполнитель (Я → А)'],
    ['dur_asc', 'Короткие → Длинные'],
    ['dur_desc', 'Длинные → Короткие'],
    ['size_desc', 'Размер (больше → меньше)'],
    ['random', 'Вперемешку']
  ];

  const SOURCE_ORDER = ['ytm', 'yt', 'local'];
  const SOURCE_LABEL = { ytm: 'ytm', yt: 'yt', local: 'loc' };
  const SOURCE_PLACEHOLDER = {
    ytm: 'Поиск в YouTube Music...',
    yt: 'Поиск в YouTube...',
    local: 'Поиск в Music/shard...'
  };

  const WAVE_COUNT = 44;

  const ui = {
    openPlaylist: null,
    plQuery: '',
    plSearchMode: false,
    plRandomSeed: 1,
    isSeeking: false,
    seekRatioPreview: 0,
    loadingLibrary: false,
    libraryError: '',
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
    sheetOpen: false,
    queueOpen: false,
    waveTrackId: null,
    lastCoverUrl: ''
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
    return '<path d="M8 5.4a1 1 0 0 1 1.52-.85l10.2 6.6a1 1 0 0 1 0 1.7l-10.2 6.6A1 1 0 0 1 8 18.6V5.4z"></path>';
  }

  function repeatIconPaths(mode) {
    const base = '<polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path>';
    if (mode === 1) {
      return base + '<path d="M12 9.5v5"></path><path d="M10.7 10.6 12 9.5"></path>';
    }
    return base;
  }

  function isEditingInput() {
    const el = document.activeElement;
    if (!el || !dom.view || !dom.view.contains(el)) return false;
    return el.tagName === 'INPUT' || el.tagName === 'SELECT';
  }

  function triggerViewTransition(dir) {
    if (!dom.view || !dir) return;
    dom.view.classList.remove('anim-fwd', 'anim-back');
    void dom.view.offsetWidth;
    dom.view.classList.add(dir === 'back' ? 'anim-back' : 'anim-fwd');
  }

  function cacheDom() {
    dom.btnRefresh = $('btn-refresh');
    dom.btnSearch = $('btn-search');
    dom.view = $('view-container');
    dom.dlBar = $('dl-bar');
    dom.dlStatus = $('dl-status');
    dom.dlFill = $('dl-progress-fill');
    dom.btnDlToggle = $('btn-dl-toggle');
    dom.btnDlCancel = $('btn-dl-cancel');

    dom.miniPlayer = $('mini-player');
    dom.miniInner = $('mini-inner');
    dom.miniProgressFill = $('mini-progress-fill');
    dom.miniCover = $('mini-cover');
    dom.miniTitle = $('mini-title');
    dom.miniSub = $('mini-sub');
    dom.btnMiniDl = $('btn-mini-dl');
    dom.btnMiniPlay = $('btn-mini-play');
    dom.iconMiniPlay = $('icon-mini-play');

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
    dom.waveBars = $('wave-bars');
    dom.waveCursor = $('wave-cursor');
    dom.timeCur = $('time-cur');
    dom.timeDur = $('time-dur');

    dom.btnShuffle = $('btn-shuffle');
    dom.btnSheetDl = $('btn-sheet-dl');
    dom.btnRepeat = $('btn-repeat');
    dom.iconRepeat = $('icon-repeat');
    dom.btnQueue = $('btn-queue');

    dom.queueSheet = $('queue-sheet');
    dom.queueHead = $('queue-head');
    dom.queueCount = $('queue-count');
    dom.queueList = $('queue-list');
  }

  // --- ВОЛНОВАЯ ПОЛОСА ПРОКРУТКИ (СТАТИЧНАЯ, БЕЗ АНИМАЛОК ПРОИГРЫВАНИЯ) ---
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || 'shard');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 1;
  }

  function buildWaveformBars(trackId) {
    const key = String(trackId || '__empty');
    if (ui.waveTrackId === key && dom.waveBars.children.length === WAVE_COUNT) return;
    ui.waveTrackId = key;
    let seed = hashSeed(key);
    const html = [];
    for (let i = 0; i < WAVE_COUNT; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const r1 = (seed & 0xFFFF) / 0xFFFF;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const r2 = (seed & 0xFFFF) / 0xFFFF;
      // Естественная огибающая волны: чуть ниже по краям, динамичная в центре
      const env = 0.45 + 0.55 * Math.sin((i / (WAVE_COUNT - 1)) * Math.PI);
      const raw = (0.18 + ((r1 + r2) * 0.5) * 0.82) * (0.55 + 0.45 * env);
      const pct = Math.max(16, Math.min(100, Math.round(raw * 100)));
      html.push(`<span class="wave-bar" style="height:${pct}%"></span>`);
    }
    dom.waveBars.innerHTML = html.join('');
  }

  function renderWaveformProgress(ratio) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
    const pct = clamped * 100;
    dom.miniProgressFill.style.width = `${pct}%`;
    dom.waveCursor.style.left = `${pct}%`;

    const bars = dom.waveBars.children;
    const activeCount = Math.floor(clamped * bars.length);
    for (let i = 0; i < bars.length; i++) {
      bars[i].classList.toggle('is-played', i < activeCount);
    }
  }

  // --- ШТОРКИ: 30% ПАНЕЛЬ ПЛЕЕРА И ОЧЕРЕДЬ ---
  function syncBackdrop() {
    const anyOpen = ui.sheetOpen || ui.queueOpen;
    if (anyOpen) {
      dom.backdrop.hidden = false;
      requestAnimationFrame(() => dom.backdrop.classList.add('is-open'));
    } else {
      dom.backdrop.classList.remove('is-open');
      setTimeout(() => {
        if (!ui.sheetOpen && !ui.queueOpen) dom.backdrop.hidden = true;
      }, 240);
    }
  }

  function openPlayerSheet() {
    if (ui.sheetOpen) return;
    ui.sheetOpen = true;
    dom.playerSheet.style.transform = '';
    dom.playerSheet.classList.remove('is-dragging');
    dom.playerSheet.classList.add('is-open');
    dom.playerSheet.setAttribute('aria-hidden', 'false');
    syncBackdrop();
    renderDockMeta();
    renderDockTime(Shard.Audio.getSnapshot());
  }

  function closePlayerSheet() {
    if (!ui.sheetOpen) return;
    ui.sheetOpen = false;
    dom.playerSheet.style.transform = '';
    dom.playerSheet.classList.remove('is-dragging', 'is-open');
    dom.playerSheet.setAttribute('aria-hidden', 'true');
    syncBackdrop();
  }

  function openQueueSheet() {
    ui.queueOpen = true;
    renderQueueList();
    dom.queueSheet.style.transform = '';
    dom.queueSheet.classList.remove('is-dragging');
    dom.queueSheet.classList.add('is-open');
    dom.queueSheet.setAttribute('aria-hidden', 'false');
    syncBackdrop();
    // Прокручиваем так, чтобы текущий трек был сразу в поле зрения (с видимыми треками ДО и ПОСЛЕ)
    requestAnimationFrame(() => {
      const active = dom.queueList.querySelector('.track-row.is-playing');
      if (active) active.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }

  function closeQueueSheet() {
    if (!ui.queueOpen) return;
    ui.queueOpen = false;
    dom.queueSheet.style.transform = '';
    dom.queueSheet.classList.remove('is-dragging', 'is-open');
    dom.queueSheet.setAttribute('aria-hidden', 'true');
    syncBackdrop();
  }

  function renderQueueList() {
    const q = Shard.Bridge.getNativeQueueState();
    const tracks = Array.isArray(q.tracks) ? q.tracks : [];
    const curIdx = Number.isFinite(q.currentIndex) ? q.currentIndex : -1;
    dom.queueCount.textContent = tracks.length ? `${curIdx >= 0 ? curIdx + 1 : 0} / ${tracks.length}` : '0';

    if (!tracks.length) {
      dom.queueList.innerHTML = `<div class="empty-note">Очередь пуста</div>`;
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
        <img class="row-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async">
        <div class="row-main">
          <div class="row-title">${escapeHtml(t.title)}</div>
          <div class="row-sub">${escapeHtml(sub)}</div>
        </div>
      </div>
    `;
  }

  // --- РЕНДЕР ЗАГРУЗОК И ДОКА ---
  function renderDownloadBar() {
    const snap = Shard.Net.getDownloadSnapshot();
    if (!snap.isVisible) {
      dom.dlBar.hidden = true;
      return;
    }
    dom.dlBar.hidden = false;
    if (!snap.running && snap.pending === 0 && snap.note) {
      dom.dlStatus.textContent = snap.note;
      dom.dlFill.style.width = '100%';
      dom.btnDlToggle.hidden = true;
      return;
    }
    dom.btnDlToggle.hidden = false;
    const step = Math.min(snap.done + (snap.activeTitle ? 1 : 0), Math.max(snap.total, 1));
    dom.dlStatus.textContent = snap.paused
      ? `Пауза · ${snap.done}/${snap.total}`
      : `Загрузка ${step}/${snap.total}${snap.activeTitle ? ' · ' + snap.activeTitle : ''}`;
    const pct = snap.total > 0 ? Math.round((snap.done / snap.total) * 100) : 0;
    dom.dlFill.style.width = `${pct}%`;
    dom.btnDlToggle.textContent = snap.paused ? '▶' : 'II';
  }

  function renderDockMeta() {
    const st = Shard.Store.getState();
    const track = Shard.Store.getCurrentTrack();
    const snap = Shard.Audio.getSnapshot();
    const isErr = Boolean(snap.error);

    dom.miniSub.classList.toggle('is-error', isErr);
    dom.sheetSub.classList.toggle('is-error', isErr);

    const coverUrl = Shard.Bridge.coverUrlForTrack(track);
    if (ui.lastCoverUrl !== coverUrl) {
      ui.lastCoverUrl = coverUrl;
      dom.miniCover.src = coverUrl;
      dom.sheetCover.src = coverUrl;
    }

    if (track) {
      dom.miniTitle.textContent = track.title;
      dom.sheetTitle.textContent = track.title;

      const metaSub = formatTrackSub(track, false) || track.artist || '';
      const subText = isErr
        ? snap.error
        : (snap.isLoading ? `Загрузка потока · ${metaSub}` : (track.isRemote ? `Поток · ${metaSub}` : metaSub));
      dom.miniSub.textContent = subText;
      dom.sheetSub.textContent = subText;

      const canDl = Boolean(track.isRemote && track.remoteId);
      if (canDl) {
        const dlStatus = Shard.Net.isQueuedOrSaved(track.remoteId);
        const disabled = Boolean(dlStatus);
        dom.btnMiniDl.hidden = false;
        dom.btnMiniDl.disabled = disabled;
        dom.btnMiniDl.style.opacity = disabled ? '0.35' : '1';
        dom.btnSheetDl.hidden = false;
        dom.btnSheetDl.disabled = disabled;
        dom.btnSheetDl.style.opacity = disabled ? '0.35' : '1';
      } else {
        dom.btnMiniDl.hidden = true;
        dom.btnSheetDl.hidden = true;
      }
      buildWaveformBars(track.id);
    } else {
      dom.miniTitle.textContent = 'Ничего не играет';
      dom.sheetTitle.textContent = 'Ничего не играет';
      const emptySub = isErr ? snap.error : (st.trackOrder.length ? `Треков: ${st.trackOrder.length}` : 'Music/shard');
      dom.miniSub.textContent = emptySub;
      dom.sheetSub.textContent = emptySub;
      dom.btnMiniDl.hidden = true;
      dom.btnSheetDl.hidden = true;
      buildWaveformBars('__empty');
    }

    const playSvg = playIconPaths(snap.isPlaying, snap.isLoading);
    dom.iconMiniPlay.innerHTML = playSvg;
    dom.iconSheetPlay.innerHTML = playSvg;

    dom.btnShuffle.classList.toggle('is-on', Boolean(st.playback.shuffle));
    dom.btnRepeat.classList.toggle('is-on', st.playback.repeatMode === 1);
    dom.iconRepeat.innerHTML = repeatIconPaths(st.playback.repeatMode);

    if (ui.queueOpen) renderQueueList();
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
    }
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
  function getSortedPlaylistIds(pl, st) {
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
    const mode = st.settings.playlistSort || 'added_desc';
    if (mode === 'random') {
      const copy = ids.slice();
      let seed = ui.plRandomSeed;
      for (let i = copy.length - 1; i > 0; i--) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const j = seed % (i + 1);
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      return copy;
    }
    return ids.slice().sort((aId, bId) => {
      const a = st.tracks[aId];
      const b = st.tracks[bId];
      switch (mode) {
        case 'added_asc': return (a.addedAt || 0) - (b.addedAt || 0);
        case 'title_asc': return a.title.localeCompare(b.title, 'ru');
        case 'title_desc': return b.title.localeCompare(a.title, 'ru');
        case 'artist_asc': return a.artist.localeCompare(b.artist, 'ru') || a.title.localeCompare(b.title, 'ru');
        case 'artist_desc': return b.artist.localeCompare(a.artist, 'ru') || a.title.localeCompare(b.title, 'ru');
        case 'dur_asc': return (a.duration || 0) - (b.duration || 0);
        case 'dur_desc': return (b.duration || 0) - (a.duration || 0);
        case 'size_desc': return (b.size || 0) - (a.size || 0);
        case 'added_desc':
        default: return (b.addedAt || 0) - (a.addedAt || 0);
      }
    });
  }

  function buildTrackRow(t, idx, curId, action) {
    const cover = Shard.Bridge.coverUrlForTrack(t);
    const sub = formatTrackSub(t, true);
    return `
      <div class="track-row ${t.id === curId ? 'is-playing' : ''}" data-action="${action}" data-index="${idx}" data-track-id="${escapeHtml(t.id)}">
        <img class="row-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async">
        <div class="row-main">
          <div class="row-title">${escapeHtml(t.title)}</div>
          <div class="row-sub">${escapeHtml(sub)}</div>
        </div>
      </div>
    `;
  }

  // --- ГЛАВНЫЙ ЭКРАН ---
  function renderHomeView(st) {
    if (ui.loadingLibrary) {
      dom.view.innerHTML = `<div class="empty-note">Сканирую Music/shard...</div>`;
      return;
    }
    if (ui.libraryError) {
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
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="16 3 21 3 21 8"></polyline>
                      <line x1="4" y1="20" x2="21" y2="3"></line>
                      <polyline points="21 16 21 21 16 21"></polyline>
                      <line x1="15" y1="15" x2="21" y2="21"></line>
                      <line x1="4" y1="4" x2="9" y2="9"></line>
                    </svg>
                  </button>
                  <button class="pl-mini-btn pl-mini-btn--play" data-action="play-pl-order" data-pl="${encodeURIComponent(pl.name)}" aria-label="Играть">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                      <polygon points="6 4 20 12 6 20 6 4"></polygon>
                    </svg>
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
      : `<div class="empty-note">В папке <b>Music/shard</b> пока пусто.<br>Открой поиск сверху или закинь музыку через проводник.</div>`;

    dom.view.innerHTML = `${stripHtml}${listHtml}`;
  }

  // --- ЭКРАН ПЛЕЙЛИСТА ---
  function renderPlaylistView(st) {
    const pl = Shard.Store.getPlaylist(ui.openPlaylist);
    if (!pl) {
      ui.openPlaylist = null;
      renderHomeView(st);
      return;
    }
    const ids = getSortedPlaylistIds(pl, st);
    const curId = st.playback.currentTrackId;
    const sortVal = st.settings.playlistSort || 'added_desc';
    const hasQuery = Boolean(ui.plQuery.trim());
    const asCross = ui.plSearchMode && hasQuery;

    const optionsHtml = SORT_OPTIONS.map(([val, label]) =>
      `<option value="${val}" ${val === sortVal ? 'selected' : ''}>${label}</option>`
    ).join('');

    const listHtml = ids.length
      ? `<div class="list" id="pl-track-list">${ids.map((id, idx) => buildTrackRow(st.tracks[id], idx, curId, 'play-pl-track')).join('')}</div>`
      : `<div class="empty-note" id="pl-track-list">${hasQuery ? 'Ничего не найдено' : 'В этой папке пока нет треков'}</div>`;

    dom.view.innerHTML = `
      <div class="section-bar">
        <button class="btn btn--sm" data-action="close-pl">←</button>
        <span class="section-title">${escapeHtml(pl.name)}</span>
        <button class="btn btn--sm btn--primary" data-action="play-pl-current">Играть</button>
      </div>
      <form class="search-row" id="form-pl-search">
        <div class="searchbox">
          <input id="input-pl-search" type="search" placeholder="Поиск в плейлисте..." value="${escapeHtml(ui.plQuery)}" autocomplete="off">
          <button class="search-action ${hasQuery ? 'visible' : ''}" id="btn-pl-search-act" type="button" aria-label="${asCross ? 'Очистить' : 'Найти'}">
            <svg id="icon-pl-search" viewBox="0 0 24 24">${searchIconSvg(asCross)}</svg>
          </button>
        </div>
      </form>
      <div class="sort-row">
        <select class="sort-select" id="select-pl-sort">${optionsHtml}</select>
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
    const ids = getSortedPlaylistIds(pl, st);
    const curId = st.playback.currentTrackId;
    if (ids.length) {
      container.className = 'list';
      container.innerHTML = ids.map((id, idx) => buildTrackRow(st.tracks[id], idx, curId, 'play-pl-track')).join('');
    } else {
      container.className = 'empty-note';
      container.textContent = ui.plQuery.trim() ? 'Ничего не найдено' : 'В этой папке пока нет треков';
    }
  }

  function updatePlSearchBtn() {
    const btn = $('btn-pl-search-act');
    const icon = $('icon-pl-search');
    if (!btn || !icon) return;
    const has = Boolean(ui.plQuery.trim());
    btn.classList.toggle('visible', has);
    icon.innerHTML = searchIconSvg(ui.plSearchMode && has);
  }

  // --- ЭКРАН ПОИСКА (YTM / YT / ЛОК) ---
  function dlButtonHtml(remoteId, actionAttr) {
    const status = Shard.Net.isQueuedOrSaved(remoteId);
    if (status === 'saved') return `<button class="btn btn--sm btn--muted" disabled>✓</button>`;
    if (status === 'queued') return `<button class="btn btn--sm btn--muted" disabled>...</button>`;
    return `<button class="btn btn--sm" ${actionAttr}>↓</button>`;
  }

  function getLocalSearchMatches(st) {
    const q = ui.searchQuery.trim().toLowerCase();
    if (!q) return { playlists: [], trackIds: [] };
    const playlists = st.playlists.filter((p) => p.name.toLowerCase().includes(q));
    const trackIds = st.trackOrder.filter((id) => {
      const t = st.tracks[id];
      return t && (
        t.title.toLowerCase().includes(q)
        || t.artist.toLowerCase().includes(q)
        || (t.album && t.album.toLowerCase().includes(q))
        || (t.playlist && t.playlist.toLowerCase().includes(q))
      );
    });
    return { playlists, trackIds };
  }

  function buildLocalSearchBodyHtml(st) {
    const q = ui.searchQuery.trim();
    if (!q) {
      return `<div class="empty-note">Поиск по <b>Music/shard</b></div>`;
    }
    const { playlists, trackIds } = getLocalSearchMatches(st);
    if (!playlists.length && !trackIds.length) {
      return `<div class="empty-note">Ничего не найдено.</div>`;
    }
    const curId = st.playback.currentTrackId;
    const plHtml = playlists.length
      ? `
        <div class="sub-heading">Плейлисты (${playlists.length})</div>
        <div class="list">
          ${playlists.map((pl) => `
            <div class="track-row" data-action="open-pl-from-search" data-pl="${encodeURIComponent(pl.name)}">
              <div class="row-main">
                <div class="row-title">${escapeHtml(pl.name)}</div>
                <div class="row-sub">Плейлист · ${pl.trackIds.length} тр.</div>
              </div>
              <div class="row-tools"><span class="btn btn--sm">→</span></div>
            </div>
          `).join('')}
        </div>
      `
      : '';
    const trHtml = trackIds.length
      ? `
        ${playlists.length ? `<div class="sub-heading">Треки (${trackIds.length})</div>` : ''}
        <div class="list">
          ${trackIds.map((id, idx) => buildTrackRow(st.tracks[id], idx, curId, 'play-local-search')).join('')}
        </div>
      `
      : '';
    return `${plHtml}${trHtml}`;
  }

  function buildSearchSubtabsHtml(source) {
    if (source === 'local') return '';
    return `
      <div class="subtabs">
        <button type="button" class="subtab ${ui.searchTab === 'tracks' ? 'is-active' : ''}" data-action="search-tab" data-kind="tracks">Треки</button>
        <button type="button" class="subtab ${ui.searchTab === 'albums' ? 'is-active' : ''}" data-action="search-tab" data-kind="albums">Альбомы</button>
        <button type="button" class="subtab ${ui.searchTab === 'artists' ? 'is-active' : ''}" data-action="search-tab" data-kind="artists">Авторы</button>
      </div>
    `;
  }

  function buildSearchBodyHtml(st, source) {
    if (source === 'local') {
      return `<div id="local-search-body">${buildLocalSearchBodyHtml(st)}</div>`;
    }
    if (ui.searchLoading) {
      return `<div class="empty-note">Ищу...</div>`;
    }
    if (ui.searchError && ui.searchResults.length === 0) {
      return `<div class="empty-note">${escapeHtml(ui.searchError)}</div>`;
    }
    if (ui.searchResults.length > 0) {
      const inlineErr = ui.searchError ? `<div class="inline-err">${escapeHtml(ui.searchError)}</div>` : '';
      const moreBtn = ui.searchNextPage
        ? `<button class="btn" data-action="search-more" ${ui.searchLoadingMore ? 'disabled' : ''}>${ui.searchLoadingMore ? 'Подгружаю...' : `Загрузить ещё (${ui.searchResults.length})`}</button>`
        : '';
      return `<div class="list">` + ui.searchResults.map((item, idx) => {
        const cover = Shard.Bridge.coverUrlForThumb(item.thumb);
        if (item.kind === 'track') {
          const sub = formatTrackSub(item, true);
          return `
            <div class="track-row ${isRemotePlaying(item.remoteId, st) ? 'is-playing' : ''}" data-remote-id="${escapeHtml(item.remoteId)}">
              <img class="row-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="play-remote-search" data-idx="${idx}">
              <div class="row-main" data-action="play-remote-search" data-idx="${idx}">
                <div class="row-title">${escapeHtml(item.title)}</div>
                <div class="row-sub">${escapeHtml(sub)}</div>
              </div>
              <div class="row-tools">${dlButtonHtml(item.remoteId, `data-action="dl-search-track" data-idx="${idx}"`)}</div>
            </div>
          `;
        }
        if (item.kind === 'album') {
          return `
            <div class="track-row">
              <img class="row-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="open-remote-album" data-source="search" data-idx="${idx}">
              <div class="row-main" data-action="open-remote-album" data-source="search" data-idx="${idx}">
                <div class="row-title">${escapeHtml(item.title)}</div>
                <div class="row-sub">${escapeHtml(item.artist)}${item.count ? ' · ' + item.count + ' тр.' : ''}</div>
              </div>
              <div class="row-tools"><button class="btn btn--sm" data-action="dl-remote-album-quick" data-source="search" data-idx="${idx}">↓</button></div>
            </div>
          `;
        }
        return `
          <div class="track-row" data-action="open-remote-artist" data-idx="${idx}">
            <img class="row-cover row-cover--round" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async">
            <div class="row-main">
              <div class="row-title">${escapeHtml(item.name)}</div>
              <div class="row-sub">Исполнитель</div>
            </div>
            <div class="row-tools"><span class="btn btn--sm">→</span></div>
          </div>
        `;
      }).join('') + `</div>${inlineErr}${moreBtn}`;
    }
    if (ui.searchQuery && ui.searchMode) {
      return `<div class="empty-note">Ничего не найдено.</div>`;
    }
    return `<div class="empty-note">Введи запрос для поиска</div>`;
  }

  function renderRemoteAlbumView(st) {
    const alb = ui.remoteView.data;
    const notSavedCount = alb.tracks.filter((t) => !Shard.Net.isQueuedOrSaved(t.remoteId)).length;
    const dlAllBtn = notSavedCount > 0
      ? `<button class="btn btn--sm btn--primary" data-action="dl-current-album">Скачать (${notSavedCount})</button>`
      : `<button class="btn btn--sm btn--muted" disabled>В базе</button>`;
    const listHtml = alb.tracks.length
      ? alb.tracks.map((t, idx) => {
          const cover = Shard.Bridge.coverUrlForThumb(t.thumb || alb.thumb);
          const sub = formatTrackSub(t, true);
          return `
            <div class="track-row ${isRemotePlaying(t.remoteId, st) ? 'is-playing' : ''}" data-remote-id="${escapeHtml(t.remoteId)}">
              <img class="row-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="play-remote-album" data-idx="${idx}">
              <div class="row-main" data-action="play-remote-album" data-idx="${idx}">
                <div class="row-title"><span class="row-num">${String(t.trackNumber || idx + 1).padStart(2, '0')}</span>${escapeHtml(t.title)}</div>
                <div class="row-sub">${escapeHtml(sub)}</div>
              </div>
              <div class="row-tools">
                ${dlButtonHtml(t.remoteId, `data-action="dl-album-track" data-idx="${idx}"`)}
              </div>
            </div>
          `;
        }).join('')
      : `<div class="empty-note">В этом релизе нет треков.</div>`;
    dom.view.innerHTML = `
      <div class="section-bar">
        <button class="btn btn--sm" data-action="remote-back">←</button>
        <span class="section-title">${escapeHtml(alb.title)}</span>
        ${dlAllBtn}
      </div>
      <div class="list">${listHtml}</div>
    `;
  }

  function renderRemoteArtistView(st) {
    const view = ui.remoteView;
    const art = view.data;
    const sel = view.selectedIds;
    const batchControls = view.selectMode
      ? `
        <div class="batch-bar">
          <button class="btn btn--sm" data-action="artist-select-all">Все</button>
          <button id="btn-artist-dl-selected" class="btn btn--sm btn--primary" data-action="artist-dl-selected" ${sel.size === 0 ? 'disabled' : ''}>Скачать (${sel.size})</button>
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
              <img class="row-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="open-remote-album" data-source="artist" data-idx="${idx}">
              <div class="row-main" data-action="open-remote-album" data-source="artist" data-idx="${idx}">
                <div class="row-title">${escapeHtml(alb.title)}</div>
                <div class="row-sub">${alb.count ? `${alb.count} тр.` : 'Релиз'}</div>
              </div>
              ${view.selectMode ? '' : `<div class="row-tools"><button class="btn btn--sm" data-action="dl-remote-album-quick" data-source="artist" data-idx="${idx}">↓</button></div>`}
            </div>
          `;
        }).join('')
      : `<div class="row-sub">Альбомы не найдены.</div>`;
    const tracksHtml = art.tracks.length
      ? art.tracks.map((t, idx) => {
          const cover = Shard.Bridge.coverUrlForThumb(t.thumb);
          const sub = formatTrackSub(t, true);
          return `
            <div class="track-row ${isRemotePlaying(t.remoteId, st) ? 'is-playing' : ''}" data-remote-id="${escapeHtml(t.remoteId)}">
              <img class="row-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" data-action="play-remote-artist" data-idx="${idx}">
              <div class="row-main" data-action="play-remote-artist" data-idx="${idx}">
                <div class="row-title">${escapeHtml(t.title)}</div>
                <div class="row-sub">${escapeHtml(sub)}</div>
              </div>
              <div class="row-tools">${dlButtonHtml(t.remoteId, `data-action="dl-artist-track" data-idx="${idx}"`)}</div>
            </div>
          `;
        }).join('')
      : '';

    dom.view.innerHTML = `
      <div class="section-bar">
        <button class="btn btn--sm" data-action="remote-back">←</button>
        <span class="section-title">${escapeHtml(art.name)}</span>
        ${art.albums.length && !view.selectMode ? `<button class="btn btn--sm" data-action="artist-toggle-select">Выбрать</button>` : ''}
      </div>
      ${batchControls}
      <div class="sub-heading">Релизы и альбомы (${art.albums.length})</div>
      <div class="list">${albumsHtml}</div>
      ${tracksHtml ? `<div class="sub-heading">Треки (${art.tracks.length})</div><div class="list">${tracksHtml}</div>` : ''}
    `;
  }

  function renderSearchView(st) {
    const source = st.settings.searchSource || 'ytm';
    if (source !== 'local' && ui.remoteView) {
      if (ui.remoteView.type === 'album') { renderRemoteAlbumView(st); return; }
      if (ui.remoteView.type === 'artist') { renderRemoteArtistView(st); return; }
    }

    const existingForm = $('form-search');
    const subWrap = $('search-subtabs-wrap');
    const bodyWrap = $('search-body');
    if (existingForm && subWrap && bodyWrap) {
      const inp = $('input-search');
      const toggleBtn = $('btn-source-toggle');
      if (inp) {
        inp.placeholder = SOURCE_PLACEHOLDER[source] || 'Поиск...';
        if (inp.value !== ui.searchQuery && document.activeElement !== inp) {
          inp.value = ui.searchQuery;
        }
      }
      if (toggleBtn) toggleBtn.textContent = SOURCE_LABEL[source] || 'ytm';
      updateMainSearchBtn();
      subWrap.innerHTML = buildSearchSubtabsHtml(source);
      bodyWrap.innerHTML = buildSearchBodyHtml(st, source);
      return;
    }

    const hasQuery = Boolean(ui.searchQuery.trim());
    const asCross = (source === 'local' || ui.searchMode) && hasQuery;

    dom.view.innerHTML = `
      <form class="search-row" id="form-search">
        <div class="searchbox">
          <input id="input-search" type="search" placeholder="${SOURCE_PLACEHOLDER[source] || 'Поиск...'}" value="${escapeHtml(ui.searchQuery)}" autocomplete="off">
          <button class="search-action ${hasQuery ? 'visible' : ''}" id="btn-search-act" type="button" aria-label="${asCross ? 'Очистить' : 'Найти'}">
            <svg id="icon-search-act" viewBox="0 0 24 24">${searchIconSvg(asCross)}</svg>
          </button>
        </div>
        <button type="button" id="btn-source-toggle" class="source-toggle" data-action="toggle-source">
          ${SOURCE_LABEL[source] || 'ytm'}
        </button>
      </form>
      <div id="search-subtabs-wrap">${buildSearchSubtabsHtml(source)}</div>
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
    dom.btnSearch.classList.toggle('is-active', ui.searchOpen);
    if (ui.searchOpen) renderSearchView(st);
    else if (ui.openPlaylist) renderPlaylistView(st);
    else renderHomeView(st);
    if (transitionDir) triggerViewTransition(transitionDir);
  }

  // --- СЕТЕВЫЕ ЗАПРОСЫ И СКАН ---
  async function refreshLibrary(silent = false) {
    if (!silent) {
      ui.loadingLibrary = true;
      ui.libraryError = '';
      if (!ui.searchOpen) renderView();
    }
    try {
      const data = await Shard.Bridge.scanShardFolder();
      Shard.Store.setLibrary(data.playlists, data.tracks);
    } catch (err) {
      if (!silent) ui.libraryError = err && err.message ? err.message : 'Ошибка чтения папки Music/shard';
    } finally {
      ui.loadingLibrary = false;
      if (!isEditingInput()) renderView();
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

    const btn = $('btn-search-act');
    if (btn) {
      btn.classList.remove('instant');
      btn.classList.add('spinning');
      setTimeout(() => btn.classList.remove('spinning'), 460);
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
      if (reqId === ui.searchReqId) ui.searchError = err.message || 'Не удалось подгрузить ещё';
    } finally {
      if (reqId === ui.searchReqId) {
        ui.searchLoadingMore = false;
        renderView();
      }
    }
  }

  async function openRemoteAlbum(albMeta, fromArtist = null) {
    const reqId = ++ui.searchReqId;
    ui.searchLoading = true;
    ui.searchError = '';
    ui.remoteView = null;
    renderView();
    try {
      const data = await Shard.Net.fetchAlbum(albMeta.id, albMeta.title, albMeta.artist);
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
    ui.searchLoading = true;
    ui.searchError = '';
    ui.remoteView = null;
    renderView();
    try {
      const data = await Shard.Net.fetchArtist(artMeta.id, artMeta.name);
      if (reqId !== ui.searchReqId) return;
      ui.remoteView = { type: 'artist', data, selectMode: false, selectedIds: new Set() };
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

  // --- СВАЙП-ЖЕСТЫ (МИНИ-БАР, 30% ПАНЕЛЬ, ВОЛНА, ОЧЕРЕДЬ) ---
  function bindGestures() {
    // 1. Мини-плеер: свайп влево/вправо -> трек, свайп вверх / тап -> 30% панель
    let mStartX = 0, mStartY = 0, mAxis = null, mTracking = false, mMoved = false;
    dom.miniPlayer.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      mTracking = true;
      mMoved = false;
      mAxis = null;
      mStartX = e.clientX;
      mStartY = e.clientY;
      dom.miniInner.classList.add('is-dragging');
      try { dom.miniPlayer.setPointerCapture(e.pointerId); } catch (_) {}
    });

    dom.miniPlayer.addEventListener('pointermove', (e) => {
      if (!mTracking) return;
      const dx = e.clientX - mStartX;
      const dy = e.clientY - mStartY;
      if (!mAxis && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        mAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
        mMoved = true;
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
      if (mAxis === 'x') {
        if (dx < -40) Shard.Audio.next();
        else if (dx > 40) Shard.Audio.prev();
      } else if (mAxis === 'y') {
        if (dy < -22) {
          Shard.Bridge.haptic(1);
          openPlayerSheet();
        }
      } else if (!mMoved) {
        Shard.Bridge.haptic(1);
        openPlayerSheet();
      }
    };
    dom.miniPlayer.addEventListener('pointerup', (e) => endMiniDrag(e, false));
    dom.miniPlayer.addEventListener('pointercancel', (e) => endMiniDrag(e, true));

    // 2. Волновая полоса прокрутки (прямой тап и перетаскивание)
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

    // 3. 30%-панель плеера: свайп вниз -> закрыть, вверх -> очередь, влево/вправо по шапке -> трек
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
      if (!sAxis && (Math.abs(dx) > 9 || Math.abs(dy) > 9)) {
        sAxis = (sOnTop && Math.abs(dx) > Math.abs(dy)) ? 'x' : 'y';
      }
      if (sAxis === 'y') {
        if (dy > 0) {
          dom.playerSheet.style.transform = `translate3d(0, ${dy}px, 0)`;
        } else {
          dom.playerSheet.style.transform = `translate3d(0, ${Math.max(-24, dy * 0.28)}px, 0)`;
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
        if (dy > 44) closePlayerSheet();
        else if (dy < -42) {
          Shard.Bridge.haptic(1);
          openQueueSheet();
        }
      } else if (sAxis === 'x' && sOnTop) {
        if (dx < -44) Shard.Audio.next();
        else if (dx > 44) Shard.Audio.prev();
      }
    };
    dom.playerSheet.addEventListener('pointerup', (e) => endSheetDrag(e, false));
    dom.playerSheet.addEventListener('pointercancel', (e) => endSheetDrag(e, true));

    // 4. Шторка очереди: свайп вниз по шапке -> закрыть
    let qStartY = 0, qTracking = false;
    dom.queueHead.addEventListener('pointerdown', (e) => {
      qTracking = true;
      qStartY = e.clientY;
      dom.queueSheet.classList.add('is-dragging');
      try { dom.queueHead.setPointerCapture(e.pointerId); } catch (_) {}
    });
    dom.queueHead.addEventListener('pointermove', (e) => {
      if (!qTracking) return;
      const dy = Math.max(0, e.clientY - qStartY);
      dom.queueSheet.style.transform = `translate3d(0, ${dy}px, 0)`;
    });
    const endQueueDrag = (e, cancelled) => {
      if (!qTracking) return;
      qTracking = false;
      dom.queueSheet.classList.remove('is-dragging');
      dom.queueSheet.style.transform = '';
      if (!cancelled && (e.clientY - qStartY) > 54) {
        closeQueueSheet();
      }
    };
    dom.queueHead.addEventListener('pointerup', (e) => endQueueDrag(e, false));
    dom.queueHead.addEventListener('pointercancel', (e) => endQueueDrag(e, true));
  }

  global.handleAndroidBack = () => {
    if (ui.queueOpen) {
      closeQueueSheet();
      return true;
    }
    if (ui.sheetOpen) {
      closePlayerSheet();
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
      ui.searchOpen = false;
      renderView('back');
      return true;
    }
    if (ui.openPlaylist) {
      ui.openPlaylist = null;
      ui.plQuery = '';
      ui.plSearchMode = false;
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
    dom.btnRefresh.addEventListener('click', () => {
      Shard.Bridge.haptic(1);
      refreshLibrary(false);
    });
    dom.btnSearch.addEventListener('click', () => {
      const opening = !ui.searchOpen;
      ui.searchOpen = opening;
      renderView(opening ? 'fwd' : 'back');
      if (ui.searchOpen && !ui.remoteView) {
        const inp = $('input-search');
        if (inp) inp.focus();
      }
    });
    dom.btnDlToggle.addEventListener('click', () => Shard.Net.togglePause());
    dom.btnDlCancel.addEventListener('click', () => Shard.Net.cancelDownloads());

    const downloadCurrent = () => {
      const track = Shard.Store.getCurrentTrack();
      if (track && track.isRemote && track.remoteId) {
        Shard.Net.enqueueTracks([track]);
        renderDockMeta();
      }
    };
    dom.btnMiniDl.addEventListener('click', (e) => { e.stopPropagation(); downloadCurrent(); });
    dom.btnSheetDl.addEventListener('click', (e) => { e.stopPropagation(); downloadCurrent(); });

    dom.btnMiniPlay.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.togglePlay(); });
    dom.btnSheetPlay.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.togglePlay(); });
    dom.btnSheetPrev.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.prev(); });
    dom.btnSheetNext.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.next(); });
    dom.btnShuffle.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.toggleShuffle(); });
    dom.btnRepeat.addEventListener('click', (e) => { e.stopPropagation(); Shard.Audio.cycleRepeat(); });
    dom.btnQueue.addEventListener('click', (e) => {
      e.stopPropagation();
      Shard.Bridge.haptic(1);
      openQueueSheet();
    });

    dom.backdrop.addEventListener('click', () => {
      if (ui.queueOpen) closeQueueSheet();
      else if (ui.sheetOpen) closePlayerSheet();
    });

    dom.queueList.addEventListener('click', (e) => {
      const row = e.target.closest('[data-q-index]');
      if (!row) return;
      const idx = Number(row.dataset.qIndex);
      if (Number.isFinite(idx) && idx >= 0) {
        Shard.Audio.jumpToQueue(idx);
      }
    });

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
      if (e.target.id === 'select-pl-sort') {
        if (e.target.value === 'random') ui.plRandomSeed = Date.now() >>> 0;
        Shard.Store.setSetting('playlistSort', e.target.value);
        updatePlaylistListOnly();
        return;
      }
      if (e.target.dataset.action === 'artist-check-alb' && ui.remoteView?.type === 'artist') {
        const id = e.target.dataset.id;
        if (e.target.checked) ui.remoteView.selectedIds.add(id);
        else ui.remoteView.selectedIds.delete(id);
        const dlBtn = $('btn-artist-dl-selected');
        if (dlBtn) {
          const count = ui.remoteView.selectedIds.size;
          dlBtn.textContent = `Скачать (${count})`;
          dlBtn.disabled = count === 0;
        }
      }
    });

    dom.view.addEventListener('submit', (e) => {
      e.preventDefault();
      if (e.target.id === 'form-search') {
        const inp = $('input-search');
        if (inp) {
          ui.searchQuery = inp.value;
          inp.blur();
        }
        runSearch(false);
      } else if (e.target.id === 'form-pl-search') {
        const inp = $('input-pl-search');
        if (inp) inp.blur();
      }
    });

    dom.view.addEventListener('click', async (e) => {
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
          if (inp) inp.focus();
        } else {
          if (inp) { ui.searchQuery = inp.value; inp.blur(); }
          runSearch(false);
        }
        return;
      }

      if (e.target.closest('#btn-pl-search-act')) {
        const inp = $('input-pl-search');
        if (ui.plSearchMode) {
          ui.plSearchMode = false;
          ui.plQuery = '';
          if (inp) { inp.value = ''; inp.focus(); }
          updatePlSearchBtn();
          updatePlaylistListOnly();
        } else if (inp && inp.value.trim()) {
          ui.plSearchMode = true;
          updatePlSearchBtn();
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
      } else if (action === 'play-all') {
        const tracks = st.trackOrder.map((id) => st.tracks[id]).filter(Boolean);
        Shard.Audio.setQueueAndPlay(tracks, Number(el.dataset.index) || 0, { autoplay: true });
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
        ui.searchOpen = false;
        ui.openPlaylist = decodeURIComponent(el.dataset.pl);
        ui.plQuery = '';
        ui.plSearchMode = false;
        renderView('fwd');
      } else if (action === 'close-pl') {
        ui.openPlaylist = null;
        ui.plQuery = '';
        ui.plSearchMode = false;
        renderView('back');
      } else if (action === 'play-pl-current') {
        const pl = Shard.Store.getPlaylist(ui.openPlaylist);
        if (!pl) return;
        Shard.Bridge.haptic(1);
        const tracks = getSortedPlaylistIds(pl, st).map((id) => st.tracks[id]).filter(Boolean);
        Shard.Audio.setQueueAndPlay(tracks, 0, { autoplay: true });
      } else if (action === 'play-pl-track') {
        const pl = Shard.Store.getPlaylist(ui.openPlaylist);
        if (!pl) return;
        const tracks = getSortedPlaylistIds(pl, st).map((id) => st.tracks[id]).filter(Boolean);
        Shard.Audio.setQueueAndPlay(tracks, Number(el.dataset.index) || 0, { autoplay: true });
      } else if (action === 'play-local-search') {
        const { trackIds } = getLocalSearchMatches(st);
        const tracks = trackIds.map((id) => st.tracks[id]).filter(Boolean);
        Shard.Audio.setQueueAndPlay(tracks, Number(el.dataset.index) || 0, { autoplay: true });
      } else if (action === 'play-remote-search') {
        const tracksOnly = ui.searchResults.filter((x) => x.kind === 'track');
        const target = ui.searchResults[Number(el.dataset.idx)];
        const startIdx = Math.max(0, tracksOnly.indexOf(target));
        Shard.Audio.setQueueAndPlay(tracksOnly, startIdx, { autoplay: true });
      } else if (action === 'play-remote-album') {
        const tracks = ui.remoteView?.data?.tracks || [];
        Shard.Audio.setQueueAndPlay(tracks, Number(el.dataset.idx) || 0, { autoplay: true });
      } else if (action === 'play-remote-artist') {
        const tracks = ui.remoteView?.data?.tracks || [];
        Shard.Audio.setQueueAndPlay(tracks, Number(el.dataset.idx) || 0, { autoplay: true });
      } else if (action === 'toggle-source') {
        const cur = st.settings.searchSource || 'ytm';
        const next = SOURCE_ORDER[(SOURCE_ORDER.indexOf(cur) + 1) % SOURCE_ORDER.length];
        ui.searchReqId++;
        ui.searchLoading = false;
        ui.searchError = '';
        Shard.Store.setSetting('searchSource', next);
        if (ui.searchQuery.trim()) {
          runSearch(false);
        } else {
          ui.searchResults = [];
          ui.searchNextPage = null;
          renderView();
        }
      } else if (action === 'search-tab') {
        const nextTab = el.dataset.kind;
        if (nextTab === ui.searchTab) return;
        ui.searchTab = nextTab;
        ui.searchReqId++;
        ui.searchLoading = false;
        ui.searchError = '';
        if (ui.searchQuery.trim()) runSearch(false);
        else {
          ui.searchResults = [];
          ui.searchNextPage = null;
          renderView();
        }
      } else if (action === 'search-more') {
        loadMoreSearch();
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
          el.textContent = '...';
          el.disabled = true;
          try { await Shard.Net.enqueueAlbumById(alb.id, alb.title, alb.artist); } catch (err) { ui.searchError = err.message; }
          renderView();
        }
      } else if (action === 'open-remote-artist') {
        const item = ui.searchResults[Number(el.dataset.idx)];
        if (item) openRemoteArtist(item);
      } else if (action === 'remote-back') {
        ui.searchReqId++;
        ui.searchLoading = false;
        ui.remoteView = (ui.remoteView?.type === 'album' && ui.remoteView.fromArtist) ? ui.remoteView.fromArtist : null;
        renderView('back');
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
    buildWaveformBars('__empty');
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
