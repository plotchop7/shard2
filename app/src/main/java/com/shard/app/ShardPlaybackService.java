package com.shard.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.MediaStore;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

public class ShardPlaybackService extends Service {
    public static final String CHANNEL_ID = "shard_playback_channel";
    public static final int NOTIF_ID = 701;

    public static final String ACTION_SET_QUEUE = "com.shard.app.SET_QUEUE";
    public static final String ACTION_TOGGLE = "com.shard.app.TOGGLE";
    public static final String ACTION_PLAY = "com.shard.app.PLAY";
    public static final String ACTION_PAUSE = "com.shard.app.PAUSE";
    public static final String ACTION_NEXT = "com.shard.app.NEXT";
    public static final String ACTION_PREV = "com.shard.app.PREV";
    public static final String ACTION_SEEK = "com.shard.app.SEEK";
    public static final String ACTION_SET_SHUFFLE = "com.shard.app.SET_SHUFFLE";
    public static final String ACTION_TOGGLE_SHUFFLE = "com.shard.app.TOGGLE_SHUFFLE";
    public static final String ACTION_STOP = "com.shard.app.STOP";

    public static final class TrackItem {
        public final String id;
        public final long mediaId;
        public final String filePath;
        public final String remoteId;
        public final boolean isRemote;
        public final String title;
        public final String artist;
        public final int duration;

        public TrackItem(
                String id, long mediaId, String filePath, String remoteId,
                boolean isRemote, String title, String artist, int duration
        ) {
            this.id = id != null ? id : "";
            this.mediaId = mediaId;
            this.filePath = filePath != null ? filePath : "";
            this.remoteId = remoteId != null ? remoteId : "";
            this.isRemote = isRemote;
            this.title = (title != null && !title.trim().isEmpty()) ? title.trim() : "Без названия";
            this.artist = artist != null ? artist.trim() : "";
            this.duration = Math.max(0, duration);
        }

        public static TrackItem fromJson(JSONObject o) {
            if (o == null) return null;
            String id = o.optString("id", "");
            long mediaId = o.optLong("mediaId", -1L);
            String filePath = o.optString("filePath", "");
            String remoteId = o.optString("remoteId", "");
            boolean isRemote = o.optBoolean("isRemote", mediaId <= 0 && filePath.isEmpty() && !remoteId.isEmpty());
            String title = o.optString("title", "Без названия");
            String artist = o.optString("artist", "");
            int duration = o.optInt("duration", 0);
            if (id.isEmpty()) {
                id = isRemote ? ("yt_" + remoteId) : ("m_" + mediaId);
            }
            return new TrackItem(id, mediaId, filePath, remoteId, isRemote, title, artist, duration);
        }

        public JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("id", id);
                o.put("mediaId", mediaId);
                o.put("filePath", filePath);
                o.put("remoteId", remoteId);
                o.put("isRemote", isRemote);
                o.put("title", title);
                o.put("artist", artist);
                o.put("duration", duration);
            } catch (Exception ignored) {
            }
            return o;
        }
    }

    private static final class QueuePayload {
        final List<TrackItem> tracks;
        final int startIndex;
        final boolean autoplay;
        final int forceShuffle; // -1 = keep, 0 = false, 1 = true

        QueuePayload(List<TrackItem> tracks, int startIndex, boolean autoplay, int forceShuffle) {
            this.tracks = tracks;
            this.startIndex = startIndex;
            this.autoplay = autoplay;
            this.forceShuffle = forceShuffle;
        }
    }

    public interface Callback {
        void onPositionTick(boolean playing, double posSec, double durSec, boolean loading);
        void onStateSnapshot(String snapshotJson);
        void onError(String message);
    }

    private static volatile Callback callback;
    private static volatile ShardPlaybackService activeInstance;
    private static volatile String lastSnapshotJson =
            "{\"playing\":false,\"loading\":false,\"position\":0,\"duration\":0,\"shuffle\":false,\"currentIndex\":-1,\"queueLength\":0,\"track\":null}";
    private static final AtomicReference<QueuePayload> pendingQueue = new AtomicReference<>(null);

    public static void setCallback(Callback cb) {
        callback = cb;
    }

    public static void setPendingQueue(List<TrackItem> tracks, int startIndex, boolean autoplay, int forceShuffle) {
        pendingQueue.set(new QueuePayload(tracks != null ? tracks : Collections.emptyList(), startIndex, autoplay, forceShuffle));
    }

    public static String getSnapshotJson() {
        return lastSnapshotJson;
    }

    public static void upgradeRemoteToLocal(String remoteId, TrackItem localTrack) {
        if (remoteId == null || remoteId.isEmpty() || localTrack == null) return;
        ShardPlaybackService svc = activeInstance;
        if (svc != null) {
            svc.handler.post(() -> svc.upgradeRemoteTrackInternal(remoteId, localTrack));
        }
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService resolveExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService releaseExecutor = Executors.newSingleThreadExecutor();
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private WifiManager.WifiLock wifiLock;
    private boolean hasAudioFocus = false;
    private boolean pausedByTransientFocus = false;
    private boolean noisyRegistered = false;

    private MediaSession mediaSession;
    private MediaPlayer player;
    private boolean prepared = false;
    private boolean loadingStream = false;
    private boolean pendingPlay = false;
    private int pendingSeekMs = 0;
    private volatile int loadToken = 0;

    private final List<TrackItem> originalQueue = new ArrayList<>();
    private final List<TrackItem> queue = new ArrayList<>();
    private int currentIndex = -1;
    private boolean shuffleOn = false;

    private String currentTitle = "shard";
    private String currentArtist = "";
    private long currentDurationMs = 0;

    private final AudioManager.OnAudioFocusChangeListener focusListener = change -> handler.post(() -> {
        if (change == AudioManager.AUDIOFOCUS_LOSS) {
            hasAudioFocus = false;
            pausedByTransientFocus = false;
            pauseInternal();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            hasAudioFocus = false;
            boolean wasPlaying = (player != null && prepared && player.isPlaying()) || loadingStream;
            pausedByTransientFocus = wasPlaying;
            pauseInternal();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            if (player != null && prepared) {
                try { player.setVolume(0.25f, 0.25f); } catch (Exception ignored) {}
            }
        } else if (change == AudioManager.AUDIOFOCUS_GAIN) {
            hasAudioFocus = true;
            if (player != null && prepared) {
                try { player.setVolume(1.0f, 1.0f); } catch (Exception ignored) {}
            }
            if (pausedByTransientFocus) {
                pausedByTransientFocus = false;
                playInternal();
            }
        }
    });

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                handler.post(() -> {
                    pausedByTransientFocus = false;
                    pauseInternal();
                });
            }
        }
    };

    private final Runnable progressTicker = new Runnable() {
        @Override
        public void run() {
            if (player != null && prepared && player.isPlaying()) {
                publishPositionTick(true);
                handler.postDelayed(this, 300);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        createChannel();

        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                        ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                        : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(mode, "shard:stream_wifi");
                wifiLock.setReferenceCounted(false);
            }
        } catch (Throwable ignored) {
        }

        try {
            IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(noisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(noisyReceiver, filter);
            }
            noisyRegistered = true;
        } catch (Throwable ignored) {
        }

        mediaSession = new MediaSession(this, "ShardMediaSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                playInternal();
            }

            @Override
            public void onPause() {
                pausedByTransientFocus = false;
                pauseInternal();
            }

            @Override
            public void onSkipToNext() {
                playNextInternal();
            }

            @Override
            public void onSkipToPrevious() {
                playPrevInternal();
            }

            @Override
            public void onSeekTo(long pos) {
                seekInternal((int) pos);
            }

            @Override
            public void onCustomAction(String action, Bundle extras) {
                if (ACTION_TOGGLE_SHUFFLE.equals(action)) {
                    setShuffleInternal(!shuffleOn);
                }
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) return START_NOT_STICKY;

        if (intent.getBooleanExtra("asForeground", false)) {
            promoteToForegroundSafe(isCurrentlyPlaying() || loadingStream || ACTION_SET_QUEUE.equals(intent.getAction()));
        }

        String action = intent.getAction();
        switch (action) {
            case ACTION_SET_QUEUE: {
                QueuePayload payload = pendingQueue.getAndSet(null);
                if (payload != null) {
                    applyQueueAndPlay(payload);
                } else {
                    updateSessionAndNotification(isCurrentlyPlaying());
                }
                break;
            }
            case ACTION_TOGGLE:
                if (isCurrentlyPlaying()) {
                    pausedByTransientFocus = false;
                    pauseInternal();
                } else {
                    playInternal();
                }
                break;
            case ACTION_PLAY:
                playInternal();
                break;
            case ACTION_PAUSE:
                pausedByTransientFocus = false;
                pauseInternal();
                break;
            case ACTION_NEXT:
                playNextInternal();
                break;
            case ACTION_PREV:
                playPrevInternal();
                break;
            case ACTION_SEEK:
                seekInternal(intent.getIntExtra("posMs", 0));
                break;
            case ACTION_SET_SHUFFLE:
                setShuffleInternal(intent.getBooleanExtra("shuffle", false));
                break;
            case ACTION_TOGGLE_SHUFFLE:
                setShuffleInternal(!shuffleOn);
                break;
            case ACTION_STOP:
                stopInternal();
                break;
        }
        return START_NOT_STICKY;
    }

    private boolean isCurrentlyPlaying() {
        try {
            return player != null && prepared && player.isPlaying();
        } catch (Exception e) {
            return false;
        }
    }

    private TrackItem getCurrentTrack() {
        if (currentIndex >= 0 && currentIndex < queue.size()) {
            return queue.get(currentIndex);
        }
        return null;
    }

    private void applyQueueAndPlay(QueuePayload payload) {
        if (payload.forceShuffle == 0) shuffleOn = false;
        else if (payload.forceShuffle == 1) shuffleOn = true;

        originalQueue.clear();
        originalQueue.addAll(payload.tracks);
        queue.clear();

        if (originalQueue.isEmpty()) {
            currentIndex = -1;
            releasePlayer();
            currentTitle = "shard";
            currentArtist = "";
            currentDurationMs = 0;
            loadingStream = false;
            updateSessionAndNotification(false);
            publishSnapshot(false);
            return;
        }

        if (shuffleOn) {
            if (payload.startIndex < 0) {
                queue.addAll(originalQueue);
                Collections.shuffle(queue);
                currentIndex = 0;
            } else {
                int safeIdx = Math.max(0, Math.min(payload.startIndex, originalQueue.size() - 1));
                TrackItem chosen = originalQueue.get(safeIdx);
                List<TrackItem> rest = new ArrayList<>(originalQueue.size() - 1);
                for (int i = 0; i < originalQueue.size(); i++) {
                    if (i != safeIdx) rest.add(originalQueue.get(i));
                }
                Collections.shuffle(rest);
                queue.add(chosen);
                queue.addAll(rest);
                currentIndex = 0;
            }
        } else {
            queue.addAll(originalQueue);
            currentIndex = Math.max(0, Math.min(payload.startIndex, queue.size() - 1));
        }

        loadCurrentTrack(0, payload.autoplay);
    }

    private void setShuffleInternal(boolean enabled) {
        if (shuffleOn == enabled) {
            updateSessionAndNotification(isCurrentlyPlaying());
            publishSnapshot(isCurrentlyPlaying());
            return;
        }
        shuffleOn = enabled;
        if (queue.size() > 1) {
            TrackItem cur = getCurrentTrack();
            queue.clear();
            if (shuffleOn) {
                List<TrackItem> rest = new ArrayList<>(originalQueue.size());
                for (TrackItem t : originalQueue) {
                    if (cur == null || !t.id.equals(cur.id)) rest.add(t);
                }
                Collections.shuffle(rest);
                if (cur != null) {
                    queue.add(cur);
                    queue.addAll(rest);
                    currentIndex = 0;
                } else {
                    queue.addAll(rest);
                    currentIndex = queue.isEmpty() ? -1 : 0;
                }
            } else {
                queue.addAll(originalQueue);
                currentIndex = -1;
                if (cur != null) {
                    for (int i = 0; i < queue.size(); i++) {
                        if (queue.get(i).id.equals(cur.id)) {
                            currentIndex = i;
                            break;
                        }
                    }
                }
                if (currentIndex < 0 && !queue.isEmpty()) currentIndex = 0;
            }
        }
        boolean playing = isCurrentlyPlaying();
        updateSessionAndNotification(playing);
        publishSnapshot(playing);
    }

    private void upgradeRemoteTrackInternal(String remoteId, TrackItem localTrack) {
        boolean changed = false;
        for (int i = 0; i < originalQueue.size(); i++) {
            TrackItem t = originalQueue.get(i);
            if (remoteId.equals(t.remoteId) && t.isRemote) {
                originalQueue.set(i, localTrack);
                changed = true;
            }
        }
        for (int i = 0; i < queue.size(); i++) {
            TrackItem t = queue.get(i);
            if (remoteId.equals(t.remoteId) && t.isRemote) {
                queue.set(i, localTrack);
                changed = true;
            }
        }
        if (changed) {
            publishSnapshot(isCurrentlyPlaying());
        }
    }

    private void playNextInternal() {
        if (queue.isEmpty()) {
            updateSessionAndNotification(false);
            return;
        }
        currentIndex = (currentIndex + 1) % queue.size();
        loadCurrentTrack(0, true);
    }

    private void playPrevInternal() {
        if (player != null && prepared) {
            try {
                if (player.getCurrentPosition() > 3000) {
                    seekInternal(0);
                    return;
                }
            } catch (Exception ignored) {
            }
        }
        if (queue.isEmpty()) {
            updateSessionAndNotification(false);
            return;
        }
        currentIndex = currentIndex > 0 ? currentIndex - 1 : queue.size() - 1;
        loadCurrentTrack(0, true);
    }

    private void loadCurrentTrack(int startMs, boolean autoplay) {
        TrackItem track = getCurrentTrack();
        if (track == null) {
            releasePlayer();
            loadingStream = false;
            updateSessionAndNotification(false);
            publishSnapshot(false);
            return;
        }

        releasePlayer();
        currentTitle = track.title;
        currentArtist = track.artist;
        currentDurationMs = track.duration > 0 ? track.duration * 1000L : 0L;
        pendingPlay = autoplay;
        pendingSeekMs = Math.max(0, startMs);
        final int token = ++loadToken;

        // Локальный файл
        if (track.mediaId > 0 || !track.filePath.isEmpty()) {
            loadingStream = false;
            prepareLocal(track.mediaId, track.filePath, token, autoplay);
            publishSnapshot(autoplay);
            return;
        }

        // Поток с YouTube
        if (!track.remoteId.isEmpty()) {
            loadingStream = true;
            acquireWifiLock();
            updateMetadata();
            updateSessionAndNotification(autoplay);
            publishSnapshot(false);

            final String remoteId = track.remoteId;
            resolveExecutor.execute(() -> {
                if (token != loadToken) return;
                try {
                    ShardYtEngine.ResolvedStreamInfo info = ShardYtEngine.getInstance().resolveAudioInfo(remoteId, false);
                    if (token != loadToken) return;
                    handler.post(() -> {
                        if (token != loadToken) return;
                        if (info.durationSec > 0) currentDurationMs = info.durationSec * 1000L;
                        prepareRemoteCandidate(info.candidates, 0, remoteId, token, autoplay);
                    });
                } catch (Exception e) {
                    if (token != loadToken) return;
                    final String msg = ShardYtEngine.safeMsg(e);
                    handler.post(() -> {
                        if (token != loadToken) return;
                        loadingStream = false;
                        releaseWifiLock();
                        updateSessionAndNotification(false);
                        publishSnapshot(false);
                        emitError("Поток: " + msg);
                    });
                }
            });
            return;
        }

        loadingStream = false;
        updateSessionAndNotification(false);
        publishSnapshot(false);
        emitError("Пустой источник трека");
    }

    private void prepareLocal(long mediaId, String filePath, int token, boolean autoplay) {
        MediaPlayer mp = new MediaPlayer();
        player = mp;
        try {
            mp.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            mp.setAudioAttributes(buildAudioAttrs());
            if (mediaId > 0) {
                Uri uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, mediaId);
                mp.setDataSource(getApplicationContext(), uri);
            } else {
                mp.setDataSource(filePath);
            }
            attachPlayerListeners(mp, token, null, 0, null, autoplay);
            mp.prepareAsync();
            updateMetadata();
            updateSessionAndNotification(autoplay);
        } catch (Exception e) {
            releasePlayer();
            updateSessionAndNotification(false);
            publishSnapshot(false);
            emitError("Файл недоступен");
        }
    }

    private void prepareRemoteCandidate(
            List<ShardYtEngine.StreamCandidate> candidates,
            int idx,
            String remoteId,
            int token,
            boolean autoplay
    ) {
        if (token != loadToken) return;
        if (candidates == null || idx >= candidates.size()) {
            loadingStream = false;
            ShardYtEngine.getInstance().evictStreamCache(remoteId);
            releasePlayer();
            updateSessionAndNotification(false);
            publishSnapshot(false);
            emitError("Не удалось запустить поток");
            return;
        }

        releasePlayer();
        acquireWifiLock();
        loadingStream = true;
        MediaPlayer mp = new MediaPlayer();
        player = mp;
        try {
            mp.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            mp.setAudioAttributes(buildAudioAttrs());
            Map<String, String> headers = new HashMap<>();
            headers.put("User-Agent", ShardYtEngine.USER_AGENT);
            mp.setDataSource(getApplicationContext(), Uri.parse(candidates.get(idx).url), headers);
            attachPlayerListeners(mp, token, candidates, idx, remoteId, autoplay);
            mp.prepareAsync();
        } catch (Exception e) {
            releasePlayer();
            prepareRemoteCandidate(candidates, idx + 1, remoteId, token, autoplay);
        }
    }

    private void attachPlayerListeners(
            MediaPlayer mp,
            int token,
            List<ShardYtEngine.StreamCandidate> remoteCandidates,
            int remoteIdx,
            String remoteId,
            boolean autoplay
    ) {
        mp.setOnPreparedListener(p -> {
            if (token != loadToken || p != player) return;
            prepared = true;
            loadingStream = false;
            int dur = p.getDuration();
            if (dur > 0) currentDurationMs = dur;
            if (pendingSeekMs > 0 && currentDurationMs > 500) {
                p.seekTo((int) Math.min(pendingSeekMs, currentDurationMs - 300));
            }
            updateMetadata();
            if (pendingPlay) {
                playInternal();
            } else {
                updateSessionAndNotification(false);
                publishSnapshot(false);
            }
        });

        mp.setOnCompletionListener(p -> {
            if (token != loadToken || p != player) return;
            handler.removeCallbacks(progressTicker);
            playNextInternal();
        });

        mp.setOnErrorListener((p, what, extra) -> {
            if (token != loadToken) return true;
            if (remoteCandidates != null && remoteIdx + 1 < remoteCandidates.size()) {
                prepareRemoteCandidate(remoteCandidates, remoteIdx + 1, remoteId, token, autoplay);
                return true;
            }
            loadingStream = false;
            if (remoteId != null) ShardYtEngine.getInstance().evictStreamCache(remoteId);
            releasePlayer();
            updateSessionAndNotification(false);
            publishSnapshot(false);
            emitError(remoteId != null ? "Ошибка аудиопотока" : "Не удалось воспроизвести файл");
            return true;
        });
    }

    private AudioAttributes buildAudioAttrs() {
        return new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
    }

    private void playInternal() {
        pendingPlay = true;
        if (player == null) {
            if (getCurrentTrack() != null && !loadingStream) {
                loadCurrentTrack(pendingSeekMs, true);
            } else {
                updateSessionAndNotification(loadingStream);
            }
            return;
        }
        if (!prepared) return;
        if (!requestAudioFocus()) {
            updateSessionAndNotification(false);
            return;
        }
        try {
            TrackItem cur = getCurrentTrack();
            if (cur != null && cur.isRemote) acquireWifiLock();
            player.setVolume(1.0f, 1.0f);
            if (!player.isPlaying()) player.start();
            updateSessionAndNotification(true);
            publishSnapshot(true);
            handler.removeCallbacks(progressTicker);
            handler.post(progressTicker);
        } catch (Exception ignored) {
        }
    }

    private void pauseInternal() {
        pendingPlay = false;
        handler.removeCallbacks(progressTicker);
        releaseWifiLock();
        if (player != null && prepared) {
            try {
                if (player.isPlaying()) player.pause();
            } catch (Exception ignored) {
            }
        }
        updateSessionAndNotification(false);
        publishSnapshot(false);
    }

    private void seekInternal(int posMs) {
        pendingSeekMs = Math.max(0, posMs);
        if (player != null && prepared) {
            try {
                int dur = player.getDuration();
                int target = dur > 500 ? Math.min(pendingSeekMs, dur - 200) : pendingSeekMs;
                player.seekTo(Math.max(0, target));
                boolean playing = player.isPlaying();
                updateSessionAndNotification(playing);
                publishPositionTick(playing);
            } catch (Exception ignored) {
            }
        }
    }

    private void stopInternal() {
        loadToken++;
        loadingStream = false;
        pausedByTransientFocus = false;
        handler.removeCallbacks(progressTicker);
        releasePlayer();
        abandonAudioFocus();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Throwable ignored) {
        }
        publishSnapshot(false);
        stopSelf();
    }

    private void releasePlayer() {
        prepared = false;
        releaseWifiLock();
        final MediaPlayer old = player;
        player = null;
        if (old != null) {
            try {
                old.setOnPreparedListener(null);
                old.setOnCompletionListener(null);
                old.setOnErrorListener(null);
            } catch (Throwable ignored) {
            }
            releaseExecutor.execute(() -> {
                try { old.stop(); } catch (Throwable ignored) {}
                try { old.release(); } catch (Throwable ignored) {}
            });
        }
    }

    private void acquireWifiLock() {
        try {
            if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
        } catch (Throwable ignored) {
        }
    }

    private void releaseWifiLock() {
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Throwable ignored) {
        }
    }

    private double getCurrentPosSec() {
        if (player != null && prepared) {
            try {
                return Math.max(0, player.getCurrentPosition()) / 1000.0;
            } catch (Exception ignored) {
            }
        }
        return pendingSeekMs / 1000.0;
    }

    private double getCurrentDurSec() {
        if (player != null && prepared) {
            try {
                int d = player.getDuration();
                if (d > 0) return d / 1000.0;
            } catch (Exception ignored) {
            }
        }
        return currentDurationMs / 1000.0;
    }

    private String buildSnapshotJson(boolean playing) {
        try {
            JSONObject o = new JSONObject();
            o.put("playing", playing);
            o.put("loading", loadingStream);
            o.put("position", getCurrentPosSec());
            o.put("duration", getCurrentDurSec());
            o.put("shuffle", shuffleOn);
            o.put("currentIndex", currentIndex);
            o.put("queueLength", queue.size());
            TrackItem cur = getCurrentTrack();
            o.put("track", cur != null ? cur.toJson() : JSONObject.NULL);
            return o.toString();
        } catch (Exception e) {
            return lastSnapshotJson;
        }
    }

    private void publishSnapshot(boolean playing) {
        String snap = buildSnapshotJson(playing);
        lastSnapshotJson = snap;
        Callback cb = callback;
        if (cb != null) cb.onStateSnapshot(snap);
    }

    private void publishPositionTick(boolean playing) {
        double pos = getCurrentPosSec();
        double dur = getCurrentDurSec();
        lastSnapshotJson = buildSnapshotJson(playing);
        Callback cb = callback;
        if (cb != null) cb.onPositionTick(playing, pos, dur, loadingStream);
    }

    private void emitError(String message) {
        Callback cb = callback;
        if (cb != null) cb.onError(message);
    }

    private void updateMetadata() {
        if (mediaSession == null) return;
        MediaMetadata meta = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, loadingStream ? "Загрузка потока..." : currentArtist)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationMs)
                .build();
        mediaSession.setMetadata(meta);
    }

    private void promoteToForegroundSafe(boolean active) {
        int shuffleIcon = shuffleOn ? R.drawable.ic_notif_shuffle : R.drawable.ic_notif_order;
        String shuffleLabel = shuffleOn ? "Вперемешку" : "По очереди";
        Notification notif = buildNotification(active, shuffleIcon, shuffleLabel);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, notif);
            }
        } catch (Throwable ignored) {
        }
    }

    private void updateSessionAndNotification(boolean playing) {
        if (mediaSession == null) return;
        long pos = (long) (getCurrentPosSec() * 1000.0);
        long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_SEEK_TO;

        int shuffleIcon = shuffleOn ? R.drawable.ic_notif_shuffle : R.drawable.ic_notif_order;
        String shuffleLabel = shuffleOn ? "Вперемешку" : "По очереди";

        int pbState = loadingStream
                ? PlaybackState.STATE_BUFFERING
                : (playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED);

        PlaybackState state = new PlaybackState.Builder()
                .setActions(actions)
                .setState(pbState, pos, playing ? 1.0f : 0.0f)
                .addCustomAction(new PlaybackState.CustomAction.Builder(
                        ACTION_TOGGLE_SHUFFLE, shuffleLabel, shuffleIcon).build())
                .build();
        mediaSession.setPlaybackState(state);

        boolean active = playing || loadingStream;
        Notification notif = buildNotification(active, shuffleIcon, shuffleLabel);
        if (active) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIF_ID, notif);
                }
            } catch (Throwable ignored) {
            }
        } else {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, notif);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_DETACH);
                } else {
                    stopForeground(false);
                }
            } catch (Throwable ignored) {
            }
        }
    }

    private PendingIntent serviceIntent(String action, int reqCode) {
        Intent i = new Intent(this, ShardPlaybackService.class)
                .setAction(action)
                .putExtra("asForeground", true);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(this, reqCode, i, flags);
        }
        return PendingIntent.getService(this, reqCode, i, flags);
    }

    private Notification buildNotification(boolean playing, int shuffleIcon, String shuffleLabel) {
        Intent openApp = new Intent(this, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(this, 0, openApp,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Action prevAct = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_previous),
                "Назад", serviceIntent(ACTION_PREV, 1)).build();
        Notification.Action playAct = new Notification.Action.Builder(
                Icon.createWithResource(this, playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play),
                playing ? "Пауза" : "Играть", serviceIntent(ACTION_TOGGLE, 2)).build();
        Notification.Action nextAct = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_next),
                "Вперёд", serviceIntent(ACTION_NEXT, 3)).build();
        Notification.Action shuffleAct = new Notification.Action.Builder(
                Icon.createWithResource(this, shuffleIcon),
                shuffleLabel, serviceIntent(ACTION_TOGGLE_SHUFFLE, 4)).build();

        Notification.MediaStyle style = new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2);

        return new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notif_shard)
                .setContentTitle(currentTitle)
                .setContentText(loadingStream ? "Загрузка потока..." : currentArtist)
                .setContentIntent(contentPi)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setOngoing(playing)
                .addAction(prevAct)
                .addAction(playAct)
                .addAction(nextAct)
                .addAction(shuffleAct)
                .setStyle(style)
                .build();
    }

    private void createChannel() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID, "Воспроизведение shard", NotificationManager.IMPORTANCE_LOW);
        ch.setShowBadge(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    private boolean requestAudioFocus() {
        if (hasAudioFocus) return true;
        if (audioManager == null) return false;
        focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(buildAudioAttrs())
                .setAcceptsDelayedFocusGain(false)
                .setOnAudioFocusChangeListener(focusListener)
                .build();
        hasAudioFocus = (audioManager.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
        return hasAudioFocus;
    }

    private void abandonAudioFocus() {
        if (!hasAudioFocus || audioManager == null) return;
        if (focusRequest != null) audioManager.abandonAudioFocusRequest(focusRequest);
        hasAudioFocus = false;
    }

    @Override
    public void onDestroy() {
        if (activeInstance == this) activeInstance = null;
        loadToken++;
        handler.removeCallbacks(progressTicker);
        if (noisyRegistered) {
            try {
                unregisterReceiver(noisyReceiver);
            } catch (Exception ignored) {
            }
            noisyRegistered = false;
        }
        releasePlayer();
        abandonAudioFocus();
        resolveExecutor.shutdownNow();
        releaseExecutor.shutdown();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
