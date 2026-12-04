package io.github.taldav12.dopamine;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.util.LruCache;

import java.io.ByteArrayOutputStream;

/** Reads the cover embedded in a music file and shrinks it to a small JPEG. */
final class ArtworkReader {
    private static final LruCache<String, byte[]> cache = new LruCache<String, byte[]>(8 * 1024 * 1024) {
        @Override
        protected int sizeOf(String key, byte[] value) {
            return value.length;
        }
    };

    private ArtworkReader() {
    }

    /** JPEG bytes no larger than maxSize pixels on the long side, or null if the file has no cover. */
    static byte[] read(String path, int maxSize) {
        String key = path + "@" + maxSize;
        byte[] hit = cache.get(key);
        if (hit != null) return hit.length == 0 ? null : hit;
        byte[] result = null;
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(path);
            byte[] pic = mmr.getEmbeddedPicture();
            if (pic != null) result = shrink(pic, maxSize);
        } catch (Exception ignored) {
            // Unreadable file or no cover
        } finally {
            try {
                mmr.release();
            } catch (Exception ignored) {
            }
        }
        cache.put(key, result == null ? new byte[0] : result);
        return result;
    }

    private static byte[] shrink(byte[] data, int maxSize) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSize) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap bmp = BitmapFactory.decodeByteArray(data, 0, data.length, opts);
        if (bmp == null) return null;
        int w = bmp.getWidth(), h = bmp.getHeight();
        float scale = Math.min(1f, (float) maxSize / Math.max(w, h));
        if (scale < 1f) {
            Bitmap scaled = Bitmap.createScaledBitmap(bmp, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true);
            if (scaled != bmp) bmp.recycle();
            bmp = scaled;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 85, out);
        bmp.recycle();
        return out.toByteArray();
    }
}
