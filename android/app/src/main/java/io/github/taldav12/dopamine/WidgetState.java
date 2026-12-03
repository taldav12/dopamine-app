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

/** What the home screen widgets show. The app updates it; the playback service keeps play state current. */
final class WidgetState {
    private static final String PREFS = "dopamine_widget";
    private static final String ART_FILE = "widget_art.jpg";

    String title = "";
    String artist = "";
    boolean isPlaying;
    boolean isLoved;
    boolean isShuffle;
    long positionMs;
    long durationMs;
    long positionAt;
    boolean hasArt;

    private WidgetState() {
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static WidgetState load(Context c) {
        SharedPreferences p = prefs(c);
        WidgetState s = new WidgetState();
        s.title = p.getString("title", "");
        s.artist = p.getString("artist", "");
        s.isPlaying = p.getBoolean("isPlaying", false);
        s.isLoved = p.getBoolean("isLoved", false);
        s.isShuffle = p.getBoolean("isShuffle", false);
        s.positionMs = p.getLong("positionMs", 0);
        s.durationMs = p.getLong("durationMs", 0);
        s.positionAt = p.getLong("positionAt", 0);
        s.hasArt = p.getBoolean("hasArt", false);
        return s;
    }

    /** Position now, counting the time played since it was last saved. */
    long currentPositionMs() {
        long pos = positionMs;
        if (isPlaying && positionAt > 0) pos += System.currentTimeMillis() - positionAt;
        if (durationMs > 0) pos = Math.min(pos, durationMs);
        return Math.max(0, pos);
    }

    static void save(Context c, JSObject data) {
        String artBase64 = data.getString("artworkBase64", null);
        boolean hasArt = artBase64 != null && !artBase64.isEmpty();
        if (hasArt) hasArt = writeArt(c, artBase64);
        prefs(c).edit()
            .putString("title", data.getString("title", ""))
            .putString("artist", data.getString("artist", ""))
            .putBoolean("isPlaying", data.optBoolean("isPlaying", false))
            .putBoolean("isLoved", data.optBoolean("isLoved", false))
            .putBoolean("isShuffle", data.optBoolean("isShuffle", false))
            .putLong("positionMs", data.optLong("positionMs", 0))
            .putLong("durationMs", data.optLong("durationMs", 0))
            .putLong("positionAt", System.currentTimeMillis())
            .putBoolean("hasArt", hasArt)
            .apply();
    }

    static void setTrack(Context c, MediaItem item) {
        prefs(c).edit()
            .putString("title", String.valueOf(item.mediaMetadata.title == null ? "" : item.mediaMetadata.title))
            .putString("artist", String.valueOf(item.mediaMetadata.artist == null ? "" : item.mediaMetadata.artist))
            .putLong("positionMs", 0)
            .putLong("positionAt", System.currentTimeMillis())
            .putBoolean("hasArt", false)
            .apply();
    }

    static void setPlaying(Context c, boolean playing, long positionMs, long durationMs) {
        SharedPreferences.Editor e = prefs(c).edit()
            .putBoolean("isPlaying", playing)
            .putLong("positionMs", Math.max(0, positionMs))
            .putLong("positionAt", System.currentTimeMillis());
        if (durationMs > 0) e.putLong("durationMs", durationMs);
        e.apply();
    }

    private static boolean writeArt(Context c, String base64) {
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bmp == null) return false;
            // Widgets have a small memory budget, so keep the image small.
            Bitmap scaled = Bitmap.createScaledBitmap(bmp, 300, 300 * bmp.getHeight() / Math.max(1, bmp.getWidth()), true);
            try (FileOutputStream out = new FileOutputStream(new File(c.getFilesDir(), ART_FILE))) {
                scaled.compress(Bitmap.CompressFormat.JPEG, 85, out);
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    static Bitmap loadArt(Context c) {
        File f = new File(c.getFilesDir(), ART_FILE);
        return f.exists() ? BitmapFactory.decodeFile(f.getAbsolutePath()) : null;
    }
}
