package io.github.taldav12.dopamine;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;

import androidx.media3.common.MediaItem;

import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * What the home screen widgets show. The playback service fills in the song and its embedded
 * cover the moment a song changes, so widgets update even while the app is in the background.
 * The app adds favorite and shuffle state, and a downloaded cover when the file has none.
 */
final class WidgetState {
    private static final String PREFS = "dopamine_widget";
    private static final String ART_FILE = "widget_art.jpg";
    private static final ExecutorService artThread = Executors.newSingleThreadExecutor();

    String path = "";
    String title = "";
    String artist = "";
    String album = "";
    boolean isPlaying;
    boolean isLoved;
    boolean isShuffle;
    long positionMs;
    long durationMs;
    long positionAt;
    boolean hasArt;
    int backgroundOpacity = 95;

    private WidgetState() {
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static WidgetState load(Context c) {
        SharedPreferences p = prefs(c);
        WidgetState s = new WidgetState();
        s.path = p.getString("path", "");
        s.title = p.getString("title", "");
        s.artist = p.getString("artist", "");
        s.album = p.getString("album", "");
        s.isPlaying = p.getBoolean("isPlaying", false);
        s.isLoved = p.getBoolean("isLoved", false);
        s.isShuffle = p.getBoolean("isShuffle", false);
        s.positionMs = p.getLong("positionMs", 0);
        s.durationMs = p.getLong("durationMs", 0);
        s.positionAt = p.getLong("positionAt", 0);
        s.hasArt = p.getBoolean("hasArt", false);
        s.backgroundOpacity = p.getInt("backgroundOpacity", 95);
        return s;
    }

    /** Position now, counting the time played since it was last saved. */
    long currentPositionMs() {
        long pos = positionMs;
        if (isPlaying && positionAt > 0) pos += System.currentTimeMillis() - positionAt;
        if (durationMs > 0) pos = Math.min(pos, durationMs);
        return Math.max(0, pos);
    }

    /** From the app. */
    static synchronized void save(Context c, JSObject data) {
        SharedPreferences p = prefs(c);
        String path = data.getString("path", "");
        SharedPreferences.Editor e = p.edit()
            .putInt("backgroundOpacity", data.optInt("backgroundOpacity", p.getInt("backgroundOpacity", 95)))
            .putBoolean("isLoved", data.optBoolean("isLoved", false))
            .putBoolean("isShuffle", data.optBoolean("isShuffle", false));
        if (path == null || path.isEmpty()) {
            // Nothing loaded in the app
            e.putString("path", "").putString("title", "").putString("artist", "").putString("album", "").putBoolean("hasArt", false)
                .putBoolean("isPlaying", false);
        } else if (!path.equals(p.getString("path", ""))) {
            e.putString("path", path)
                .putString("title", data.getString("title", ""))
                .putString("artist", data.getString("artist", ""))
                .putString("album", data.getString("album", ""))
                .putBoolean("hasArt", false)
                .putBoolean("nativeArt", false)
                .putLong("positionMs", data.optLong("positionMs", 0))
                .putLong("durationMs", data.optLong("durationMs", 0))
                .putLong("positionAt", System.currentTimeMillis());
            loadArtAsync(c, path);
        } else {
            String album = data.getString("album", "");
            if (album != null && !album.isEmpty()) e.putString("album", album);
        }
        e.apply();

        // A downloaded cover from the app, used only when the file itself has none.
        String artBase64 = data.getString("artworkBase64", null);
        if (path != null && !path.isEmpty() && artBase64 != null && !artBase64.isEmpty() && !p.getBoolean("nativeArt", false)) {
            artThread.execute(() -> {
                try {
                    byte[] bytes = Base64.decode(artBase64, Base64.DEFAULT);
                    if (path.equals(prefs(c).getString("path", "")) && writeArt(c, bytes)) {
                        prefs(c).edit().putBoolean("hasArt", true).apply();
                        WidgetUpdater.updateAll(c);
                    }
                } catch (Exception ignored) {
                }
            });
        }
    }

    /** From the playback service, the moment a new song starts. */
    static synchronized void setTrack(Context c, MediaItem item) {
        if (item == null || item.mediaId.equals(prefs(c).getString("path", ""))) return;
        prefs(c).edit()
            .putString("path", item.mediaId)
            .putString("title", String.valueOf(item.mediaMetadata.title == null ? "" : item.mediaMetadata.title))
            .putString("artist", String.valueOf(item.mediaMetadata.artist == null ? "" : item.mediaMetadata.artist))
            .putString("album", String.valueOf(item.mediaMetadata.albumTitle == null ? "" : item.mediaMetadata.albumTitle))
            .putLong("positionMs", 0)
            .putLong("durationMs", 0)
            .putLong("positionAt", System.currentTimeMillis())
            .putBoolean("hasArt", false)
            .putBoolean("nativeArt", false)
            .putBoolean("isLoved", item.mediaMetadata.extras != null && item.mediaMetadata.extras.getBoolean("loved", false))
            .apply();
        loadArtAsync(c, item.mediaId);
    }

    /** The heart for the playing song, set from the car, notification or lock screen. */
    static synchronized void setLoved(Context c, String path, boolean loved) {
        SharedPreferences p = prefs(c);
        if (path.equals(p.getString("path", ""))) p.edit().putBoolean("isLoved", loved).apply();
    }

    /** Flips the heart or shuffle icon straight away when tapped on the widget. */
    static synchronized void toggle(Context c, String key) {
        SharedPreferences p = prefs(c);
        p.edit().putBoolean(key, !p.getBoolean(key, false)).apply();
    }

    private static void loadArtAsync(Context c, String path) {
        artThread.execute(() -> {
            byte[] art = ArtworkReader.read(path, 300);
            if (art == null || !path.equals(prefs(c).getString("path", ""))) return;
            if (writeArt(c, art)) {
                prefs(c).edit().putBoolean("hasArt", true).putBoolean("nativeArt", true).apply();
                WidgetUpdater.updateAll(c);
            }
        });
    }

    static void setPlaying(Context c, boolean playing, long positionMs, long durationMs) {
        SharedPreferences.Editor e = prefs(c).edit()
            .putBoolean("isPlaying", playing)
            .putLong("positionMs", Math.max(0, positionMs))
            .putLong("positionAt", System.currentTimeMillis());
        if (durationMs > 0) e.putLong("durationMs", durationMs);
        e.apply();
    }

    private static synchronized boolean writeArt(Context c, byte[] bytes) {
        try {
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bmp == null) return false;
            // Widgets have a small memory budget, so keep the image small.
            int w = 300;
            int h = Math.max(1, 300 * bmp.getHeight() / Math.max(1, bmp.getWidth()));
            Bitmap scaled = (bmp.getWidth() > w) ? Bitmap.createScaledBitmap(bmp, w, h, true) : bmp;
            File tmp = new File(c.getFilesDir(), ART_FILE + ".tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                scaled.compress(Bitmap.CompressFormat.JPEG, 85, out);
            }
            return tmp.renameTo(new File(c.getFilesDir(), ART_FILE));
        } catch (Exception e) {
            return false;
        }
    }

    static Bitmap loadArt(Context c) {
        File f = new File(c.getFilesDir(), ART_FILE);
        return f.exists() ? BitmapFactory.decodeFile(f.getAbsolutePath()) : null;
    }
}
