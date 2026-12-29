package com.shard.app;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.LruCache;
import android.util.Size;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

public final class CoverArtManager {
    private static final CoverArtManager INSTANCE = new CoverArtManager();

    public static CoverArtManager getInstance() {
        return INSTANCE;
    }

    // 8 MB in-memory cache of ready square JPEG/PNG bytes
    private final LruCache<String, byte[]> memCache = new LruCache<String, byte[]>(8 * 1024 * 1024) {
        @Override
        protected int sizeOf(String key, byte[] value) {
            return value != null ? value.length : 0;
        }
    };

    private volatile byte[] placeholderSmallBytes;
    private volatile Bitmap placeholderNotifBitmap;

    private CoverArtManager() {
    }

    public File getCoversDir(Context ctx) {
        File dir = new File(ctx.getApplicationContext().getFilesDir(), "covers");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    public byte[] getPlaceholderBytes() {
        byte[] cached = placeholderSmallBytes;
        if (cached != null) return cached;
        synchronized (this) {
            if (placeholderSmallBytes == null) {
                Bitmap bmp = createPlaceholderBitmap(256);
                placeholderSmallBytes = compressPng(bmp);
                bmp.recycle();
            }
            return placeholderSmallBytes;
        }
    }

    public Bitmap getPlaceholderNotificationBitmap() {
        Bitmap cached = placeholderNotifBitmap;
        if (cached != null && !cached.isRecycled()) return cached;
        synchronized (this) {
            if (placeholderNotifBitmap == null || placeholderNotifBitmap.isRecycled()) {
                placeholderNotifBitmap = createPlaceholderBitmap(384);
            }
            return placeholderNotifBitmap;
        }
    }

    /**
     * Стильная монохромная заглушка для треков без обложки или с заблокированной спам-обложкой.
     */
    public Bitmap createPlaceholderBitmap(int size) {
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        canvas.drawColor(Color.rgb(18, 18, 18));

        float cx = size * 0.5f;
        float cy = size * 0.5f;

        Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        ringPaint.setStyle(Paint.Style.STROKE);
        ringPaint.setColor(Color.rgb(36, 36, 36));
        ringPaint.setStrokeWidth(Math.max(1.5f, size * 0.012f));
        canvas.drawCircle(cx, cy, size * 0.36f, ringPaint);

        ringPaint.setColor(Color.rgb(28, 28, 28));
        canvas.drawCircle(cx, cy, size * 0.24f, ringPaint);

        // Лаконичный ромб-осколок (shard) в центре
        Paint shardPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        shardPaint.setStyle(Paint.Style.FILL);
        shardPaint.setColor(Color.rgb(120, 120, 120));

        float rOuter = size * 0.145f;
        float rInner = size * 0.095f;
        Path p = new Path();
        p.moveTo(cx, cy - rOuter);
        p.lineTo(cx + rInner, cy);
        p.lineTo(cx, cy + rOuter);
        p.lineTo(cx - rInner, cy);
        p.close();
        canvas.drawPath(p, shardPaint);

        // Тонкий внутренний вырез для чистоты силуэта
        Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        dotPaint.setStyle(Paint.Style.FILL);
        dotPaint.setColor(Color.rgb(18, 18, 18));
        canvas.drawCircle(cx, cy, size * 0.028f, dotPaint);

        return bmp;
    }

    /**
     * Детектит рекламную спам-обложку muzmo.ru ("БЕСПЛАТНАЯ МУЗЫКА" с белым фоном,
     * сине-голубыми наушниками сверху справа и красным динамиком справа от центра).
     */
    public static boolean isBannedCover(Bitmap bmp) {
        if (bmp == null || bmp.getWidth() < 16 || bmp.getHeight() < 16) return false;
        Bitmap small = null;
        try {
            small = Bitmap.createScaledBitmap(bmp, 48, 48, true);
            int w = 48;
            int h = 48;
            int[] px = new int[w * h];
            small.getPixels(px, 0, w, 0, 0, w, h);

            int whiteTotal = 0;
            int cornerWhite = 0;
            int cornerTotal = 0;
            int cyanTopRight = 0;
            int redMidRight = 0;
            int darkBlueBottom = 0;
            int redTextMid = 0;

            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    int c = px[y * w + x];
                    int r = (c >> 16) & 0xFF;
                    int g = (c >> 8) & 0xFF;
                    int b = c & 0xFF;
                    int max = Math.max(r, Math.max(g, b));
                    int min = Math.min(r, Math.min(g, b));
                    int sat = max - min;

                    boolean isWhite = (r > 215 && g > 215 && b > 215 && sat < 26);
                    if (isWhite) whiteTotal++;

                    boolean inCorner = (x < 7 || x >= w - 7) && (y < 7 || y >= h - 7);
                    if (inCorner) {
                        cornerTotal++;
                        if (isWhite) cornerWhite++;
                    }

                    // Голубая дуга наушников (справа вверху)
                    if (x >= 25 && x <= 40 && y >= 6 && y <= 21) {
                        if (b > 165 && g > 115 && r < 110 && (b - r) > 65) {
                            cyanTopRight++;
                        }
                    }

                    // Красный круглый динамик наушников (справа по центру)
                    if (x >= 26 && x <= 38 && y >= 17 && y <= 28) {
                        if (r > 155 && g < 95 && b < 95 && (r - g) > 65) {
                            redMidRight++;
                        }
                    }

                    // Красная буква "o" в muzmo в середине
                    if (x >= 18 && x <= 30 && y >= 14 && y <= 24) {
                        if (r > 150 && g < 90 && b < 90) {
                            redTextMid++;
                        }
                    }

                    // Тёмно-синяя надпись "БЕСПЛАТНАЯ МУЗЫКА" в нижней трети
                    if (x >= 4 && x <= 44 && y >= 31 && y <= 45) {
                        if (b > 55 && r < 65 && g < 85 && (b - r) >= 15) {
                            darkBlueBottom++;
                        }
                    }
                }
            }

            float whiteRatio = whiteTotal / (float) (w * h);
            float cornerRatio = cornerTotal > 0 ? (cornerWhite / (float) cornerTotal) : 0f;

            // Точное попадание по характерной цветовой геометрии muzmo.ru
            if (whiteRatio >= 0.45f && cornerRatio >= 0.65f
                    && cyanTopRight >= 5 && redMidRight >= 4 && darkBlueBottom >= 10) {
                return true;
            }
            // Вариант с обрезкой/масштабом той же картинки
            if (whiteRatio >= 0.50f && cornerRatio >= 0.75f
                    && cyanTopRight >= 4 && (redMidRight + redTextMid) >= 7 && darkBlueBottom >= 6) {
                return true;
            }
            return false;
        } catch (Throwable ignored) {
            return false;
        } finally {
            if (small != null && small != bmp) {
                small.recycle();
            }
        }
    }

    public static Bitmap cropSquareAndScale(Bitmap src, int targetSize) {
        if (src == null) return null;
        int w = src.getWidth();
        int h = src.getHeight();
        if (w <= 0 || h <= 0) return null;

        int side = Math.min(w, h);
        // Для 16:9 превью YouTube немного аккуратнее режем центр (квадрат по высоте)
        int x = (w - side) / 2;
        int y = (h - side) / 2;
        Bitmap cropped = Bitmap.createBitmap(src, x, y, side, side);
        if (side <= targetSize) {
            return cropped;
        }
        Bitmap scaled = Bitmap.createScaledBitmap(cropped, targetSize, targetSize, true);
        if (scaled != cropped) cropped.recycle();
        return scaled;
    }

    private static byte[] compressJpeg(Bitmap bmp, int quality) {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, baos);
        return baos.toByteArray();
    }

    private static byte[] compressPng(Bitmap bmp) {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.PNG, 95, baos);
        return baos.toByteArray();
    }

    public void saveDownloadedCover(Context ctx, long mediaId, String remoteId, String thumbUrl, OkHttpClient client) {
        if (thumbUrl == null || thumbUrl.isEmpty()) return;
        byte[] raw = fetchRemoteBytes(thumbUrl, client);
        if (raw == null || raw.length < 100) return;

        Bitmap decoded = BitmapFactory.decodeByteArray(raw, 0, raw.length);
        if (decoded == null) return;
        try {
            if (isBannedCover(decoded)) return;
            Bitmap sq = cropSquareAndScale(decoded, 400);
            if (sq == null) return;
            try {
                byte[] jpg = compressJpeg(sq, 86);
                File dir = getCoversDir(ctx);
                if (mediaId > 0) {
                    writeBytesAtomic(new File(dir, "m_" + mediaId + ".jpg"), jpg);
                    memCache.put("m_" + mediaId, jpg);
                }
                if (remoteId != null && !remoteId.isEmpty()) {
                    writeBytesAtomic(new File(dir, "yt_" + remoteId + ".jpg"), jpg);
                    memCache.put("yt_" + remoteId, jpg);
                }
            } finally {
                sq.recycle();
            }
        } finally {
            decoded.recycle();
        }
    }

    private void writeBytesAtomic(File dest, byte[] data) {
        File tmp = new File(dest.getParentFile(), dest.getName() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(data);
            fos.flush();
            if (!tmp.renameTo(dest)) {
                try (FileOutputStream fos2 = new FileOutputStream(dest)) {
                    fos2.write(data);
                }
                tmp.delete();
            }
        } catch (Throwable ignored) {
            tmp.delete();
        }
    }

    private byte[] readFileBytes(File f) {
        if (f == null || !f.exists() || f.length() <= 0 || f.length() > 4 * 1024 * 1024) return null;
        try (FileInputStream fis = new FileInputStream(f);
             ByteArrayOutputStream baos = new ByteArrayOutputStream((int) f.length())) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) != -1) baos.write(buf, 0, n);
            return baos.toByteArray();
        } catch (Throwable ignored) {
            return null;
        }
    }

    private byte[] fetchRemoteBytes(String url, OkHttpClient client) {
        if (url == null || url.isEmpty()) return null;
        Request req = new Request.Builder()
                .url(url)
                .header("User-Agent", ShardYtEngine.USER_AGENT)
                .build();
        try (Response resp = client.newCall(req).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) return null;
            byte[] bytes = resp.body().bytes();
            return bytes.length > 100 ? bytes : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    /**
     * Возвращает готовые байты обложки для WebView (локальный трек). Если нет или забанена — возвращает монохромную заглушку.
     */
    public byte[] getLocalCoverBytes(Context ctx, long mediaId, long albumId, String remoteId, int size) {
        String key = "m_" + mediaId;
        byte[] cached = memCache.get(key);
        if (cached != null) return cached;

        Bitmap bmp = loadLocalCoverBitmap(ctx, mediaId, albumId, remoteId, size);
        if (bmp == null) {
            return getPlaceholderBytes();
        }
        try {
            byte[] jpg = compressJpeg(bmp, 84);
            memCache.put(key, jpg);
            return jpg;
        } finally {
            bmp.recycle();
        }
    }

    /**
     * Загружает Bitmap обложки локального трека (с фильтрацией muzmo.ru). Возвращает null, если обложки нет или она забанена.
     */
    public Bitmap loadLocalCoverBitmap(Context ctx, long mediaId, long albumId, String remoteId, int targetSize) {
        File dir = getCoversDir(ctx);

        // 1. Сохранённая обложка (например, от YouTube загрузки)
        if (mediaId > 0) {
            byte[] saved = readFileBytes(new File(dir, "m_" + mediaId + ".jpg"));
            Bitmap b = decodeAndFilter(saved, targetSize);
            if (b != null) return b;
        }
        if (remoteId != null && !remoteId.isEmpty()) {
            byte[] saved = readFileBytes(new File(dir, "yt_" + remoteId + ".jpg"));
            Bitmap b = decodeAndFilter(saved, targetSize);
            if (b != null) return b;
        }

        // 2. Встроенная обложка конкретного аудиофайла (отдельная обложка на каждый трек)
        if (mediaId > 0) {
            Uri audioUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, mediaId);
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(ctx.getApplicationContext(), audioUri);
                byte[] art = mmr.getEmbeddedPicture();
                if (art != null && art.length > 100) {
                    Bitmap b = decodeAndFilter(art, targetSize);
                    if (b != null) return b;
                    // Если встроенная картинка была, но она ЗАБАНЕНА (muzmo.ru) — не падаем на albumArt, сразу возвращаем null!
                    return null;
                }
            } catch (Throwable ignored) {
            } finally {
                try { mmr.release(); } catch (Throwable ignored) {}
            }

            // 3. Системный thumbnail из MediaStore (Android 10+)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    Bitmap thumb = ctx.getContentResolver().loadThumbnail(
                            audioUri, new Size(targetSize, targetSize), null);
                    if (thumb != null) {
                        if (isBannedCover(thumb)) {
                            thumb.recycle();
                            return null;
                        }
                        Bitmap sq = cropSquareAndScale(thumb, targetSize);
                        if (sq != thumb) thumb.recycle();
                        return sq;
                    }
                } catch (Throwable ignored) {
                }
            }
        }

        // 4. Fallback на albumart по albumId
        if (albumId > 0) {
            Uri artUri = ContentUris.withAppendedId(Uri.parse("content://media/external/audio/albumart"), albumId);
            ContentResolver cr = ctx.getContentResolver();
            try (InputStream is = cr.openInputStream(artUri)) {
                if (is != null) {
                    Bitmap raw = BitmapFactory.decodeStream(is);
                    if (raw != null) {
                        if (isBannedCover(raw)) {
                            raw.recycle();
                            return null;
                        }
                        Bitmap sq = cropSquareAndScale(raw, targetSize);
                        if (sq != raw) raw.recycle();
                        return sq;
                    }
                }
            } catch (Throwable ignored) {
            }
        }

        return null;
    }

    public byte[] getRemoteCoverBytes(String url, OkHttpClient client) {
        if (url == null || url.isEmpty()) return getPlaceholderBytes();
        String key = "u_" + url.hashCode();
        byte[] cached = memCache.get(key);
        if (cached != null) return cached;

        Bitmap bmp = loadRemoteCoverBitmap(url, client, 256);
        if (bmp == null) return getPlaceholderBytes();
        try {
            byte[] jpg = compressJpeg(bmp, 84);
            memCache.put(key, jpg);
            return jpg;
        } finally {
            bmp.recycle();
        }
    }

    public Bitmap loadRemoteCoverBitmap(String url, OkHttpClient client, int targetSize) {
        if (url == null || url.isEmpty()) return null;
        byte[] raw = fetchRemoteBytes(url, client);
        return decodeAndFilter(raw, targetSize);
    }

    private Bitmap decodeAndFilter(byte[] raw, int targetSize) {
        if (raw == null || raw.length < 100) return null;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(raw, 0, raw.length, opts);
        if (opts.outWidth <= 0 || opts.outHeight <= 0) return null;

        int sample = 1;
        int minDim = Math.min(opts.outWidth, opts.outHeight);
        while (minDim / (sample * 2) >= targetSize) {
            sample *= 2;
        }
        opts.inJustDecodeBounds = false;
        opts.inSampleSize = sample;
        Bitmap decoded = BitmapFactory.decodeByteArray(raw, 0, raw.length, opts);
        if (decoded == null) return null;
        if (isBannedCover(decoded)) {
            decoded.recycle();
            return null;
        }
        Bitmap sq = cropSquareAndScale(decoded, targetSize);
        if (sq != decoded) decoded.recycle();
        return sq;
    }
}
