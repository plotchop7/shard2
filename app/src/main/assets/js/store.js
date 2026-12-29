(function (global) {
  'use strict';
  const Shard = (global.Shard = global.Shard || {});
  const PREFS_KEY = 'shard_prefs_v4';
  const DL_MAP_KEY = 'shard_dl_map_v1';

  function loadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || '') || fallback; } catch (_) { return fallback; }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        shuffle: state.playback.shuffle,
        searchSource: state.settings.searchSource,
        playlistSort: state.settings.playlistSort
      }));
    } catch (_) {}
  }

  function saveDlMap() {
    try {
      localStorage.setItem(DL_MAP_KEY, JSON.stringify(dlMap));
    } catch (_) {}
  }

  const saved = loadJson(PREFS_KEY, {});
  const dlMap = loadJson(DL_MAP_KEY, {});
  const validSources = ['ytm', 'yt', 'local'];

  const state = {
    settings: {
      searchSource: validSources.includes(saved.searchSource) ? saved.searchSource : 'ytm',
      playlistSort: saved.playlistSort || 'added_desc'
    },
    tracks: {},
    remoteTracks: {},
    remoteToLocal: {},
    trackOrder: [],
    playlists: [],
    savedRemoteIds: new Set(Object.keys(dlMap)),
    playback: {
      currentTrackId: null,
      currentTrack: null,
      currentIndex: -1,
      queueLength: 0,
      shuffle: Boolean(saved.shuffle),
      repeatMode: 0,
      position: 0
    }
  };

  const listeners = new Set();

  function emit(reason) {
    listeners.forEach((fn) => {
      try { fn(state, reason); } catch (err) { console.error('[Shard.Store]', err); }
    });
  }

  function reconcileDlMap(tracksMap) {
    const byMediaId = new Map();
    const byFileName = new Map();
    Object.values(tracksMap).forEach((t) => {
      if (t.mediaId > 0) byMediaId.set(t.mediaId, t);
      if (t.fileName) byFileName.set(String(t.fileName).toLowerCase(), t);
    });

    const nextSaved = new Set();
    const nextRemoteToLocal = {};
    let dirty = false;

    Object.keys(dlMap).forEach((rid) => {
      const rec = dlMap[rid];
      if (!rec) { delete dlMap[rid]; dirty = true; return; }
      const match = (rec.mediaId > 0 && byMediaId.get(rec.mediaId))
        || (rec.fileName && byFileName.get(String(rec.fileName).toLowerCase()))
        || null;
      if (match) {
        match.remoteId = rid;
        nextSaved.add(rid);
        nextRemoteToLocal[rid] = match.id;
        if (rec.id !== match.id || rec.mediaId !== match.mediaId) {
          dlMap[rid] = { mediaId: match.mediaId, fileName: match.fileName, id: match.id };
          dirty = true;
        }
      } else {
        delete dlMap[rid];
        dirty = true;
      }
    });

    state.savedRemoteIds = nextSaved;
    state.remoteToLocal = nextRemoteToLocal;
    if (dirty) saveDlMap();
  }

  const Store = {
    getState() {
      return state;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setSetting(key, value) {
      state.settings[key] = value;
      savePrefs();
      emit('settings');
    },
    getTrack(id) {
      if (!id) return null;
      return state.tracks[id] || state.remoteTracks[id] || null;
    },
    hasRemoteTrack(remoteId) {
      return Boolean(remoteId && state.savedRemoteIds.has(remoteId));
    },
    resolvePlayableTrack(raw) {
      if (!raw) return null;
      if (!raw.isRemote && raw.id && state.tracks[raw.id]) return state.tracks[raw.id];
      if (raw.remoteId) {
        const localId = state.remoteToLocal[raw.remoteId];
        if (localId && state.tracks[localId]) return state.tracks[localId];
        const rid = `yt_${raw.remoteId}`;
        const remoteObj = {
          id: rid,
          remoteId: raw.remoteId,
          mediaId: -1,
          albumId: -1,
          filePath: '',
          isRemote: true,
          title: raw.title || 'Без названия',
          artist: raw.artist || 'Неизвестный исполнитель',
          album: raw.album || '',
          thumb: raw.thumb || '',
          duration: Number(raw.duration) || 0
        };
        state.remoteTracks[rid] = remoteObj;
        return remoteObj;
      }
      return raw;
    },
    setLibrary(playlistsNames, tracksList) {
      const nextTracks = {};
      const nextOrder = [];
      const plMap = new Map();

      (playlistsNames || []).forEach((name) => {
        if (name) plMap.set(name, []);
      });

      (tracksList || []).forEach((t) => {
        if (!t || !t.id) return;
        nextTracks[t.id] = t;
        nextOrder.push(t.id);
        if (t.playlist) {
          if (!plMap.has(t.playlist)) plMap.set(t.playlist, []);
          plMap.get(t.playlist).push(t.id);
        }
      });

      reconcileDlMap(nextTracks);

      state.tracks = nextTracks;
      state.trackOrder = nextOrder;
      state.playlists = Array.from(plMap.entries())
        .map(([name, trackIds]) => ({ name, trackIds }))
        .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

      emit('library');
    },
    addDownloadedTrack(t) {
      if (!t || !t.id) return;
      const clean = { ...t, isRemote: false };
      state.tracks[clean.id] = clean;
      if (!state.trackOrder.includes(clean.id)) {
        state.trackOrder.unshift(clean.id);
      }
      if (clean.remoteId) {
        state.savedRemoteIds.add(clean.remoteId);
        state.remoteToLocal[clean.remoteId] = clean.id;
        dlMap[clean.remoteId] = {
          mediaId: Number(clean.mediaId) || -1,
          fileName: String(clean.fileName || ''),
          id: clean.id
        };
        saveDlMap();
      }
      emit('library');
    },
    getPlaylist(name) {
      return state.playlists.find((p) => p.name === name) || null;
    },
    setPosition(sec) {
      if (Number.isFinite(sec) && sec >= 0) state.playback.position = sec;
    },
    syncFromNativePlayback(raw) {
      if (!raw || typeof raw !== 'object') return;
      const pb = state.playback;
      const prevTrackId = pb.currentTrackId;
      const prevShuffle = pb.shuffle;
      const prevRepeat = pb.repeatMode;

      if (typeof raw.shuffle === 'boolean') {
        pb.shuffle = raw.shuffle;
        if (pb.shuffle !== prevShuffle) savePrefs();
      }
      if (Number.isFinite(raw.repeatMode)) {
        pb.repeatMode = Number(raw.repeatMode);
      }
      if (Number.isFinite(raw.position) && raw.position >= 0) pb.position = raw.position;
      if (Number.isFinite(raw.currentIndex)) pb.currentIndex = raw.currentIndex;
      if (Number.isFinite(raw.queueLength)) pb.queueLength = raw.queueLength;

      if (raw.track && typeof raw.track === 'object' && raw.track.id) {
        const t = raw.track;
        pb.currentTrackId = t.id;
        if (t.isRemote) {
          state.remoteTracks[t.id] = {
            id: t.id,
            remoteId: t.remoteId || '',
            mediaId: -1,
            albumId: -1,
            filePath: '',
            isRemote: true,
            title: t.title || 'Без названия',
            artist: t.artist || '',
            album: t.album || '',
            thumb: t.thumb || '',
            duration: Number(t.duration) || 0
          };
        }
        pb.currentTrack = state.tracks[t.id] || state.remoteTracks[t.id] || t;
      } else {
        pb.currentTrackId = null;
        pb.currentTrack = null;
      }

      if (pb.currentTrackId !== prevTrackId) {
        emit('playback:track');
      } else if (pb.shuffle !== prevShuffle || pb.repeatMode !== prevRepeat) {
        emit('playback:mode');
      }
    },
    getCurrentTrack() {
      const pb = state.playback;
      if (pb.currentTrackId) {
        return state.tracks[pb.currentTrackId] || state.remoteTracks[pb.currentTrackId] || pb.currentTrack || null;
      }
      return pb.currentTrack || null;
    }
  };

  Shard.Store = Store;
})(window);
