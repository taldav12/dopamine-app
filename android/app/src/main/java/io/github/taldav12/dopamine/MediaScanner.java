package io.github.taldav12.dopamine;

import android.content.Context;
import android.database.Cursor;
import android.provider.MediaStore;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;

/** Lists every music file Android knows about, with the tags MediaStore read from it. */
final class MediaScanner {

    private MediaScanner() {
    }

    private static String str(Cursor c, String column) {
        int i = c.getColumnIndex(column);
        if (i < 0 || c.isNull(i)) return "";
        String s = c.getString(i);
        if (s == null || "<unknown>".equals(s)) return "";
        return s.trim();
    }

    private static long num(Cursor c, String column) {
        int i = c.getColumnIndex(column);
        if (i < 0 || c.isNull(i)) return 0;
        try {
            return c.getLong(i);
        } catch (Exception e) {
            return 0;
        }
    }

    static JSArray scan(Context context) {
        JSArray result = new JSArray();
        String[] projection = null; // all columns; some (album_artist, genre, bitrate) vary by Android version
        String selection = MediaStore.Audio.Media.IS_MUSIC + " != 0";
        try (Cursor c = context.getContentResolver().query(
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, projection, selection, null, null)) {
            if (c == null) return result;
            while (c.moveToNext()) {
                String path = str(c, MediaStore.Audio.Media.DATA);
                if (path.isEmpty() || !new File(path).exists()) continue;

                long track = num(c, MediaStore.Audio.Media.TRACK);
                long disc = num(c, "disc_number");
                if (disc == 0 && track >= 1000) disc = track / 1000;

                JSObject t = new JSObject();
                t.put("id", num(c, MediaStore.Audio.Media._ID));
                t.put("path", path);
                t.put("title", str(c, MediaStore.Audio.Media.TITLE));
                t.put("album", str(c, MediaStore.Audio.Media.ALBUM));
                t.put("artist", str(c, MediaStore.Audio.Media.ARTIST));
                t.put("albumArtist", str(c, "album_artist"));
                t.put("composer", str(c, MediaStore.Audio.Media.COMPOSER));
                t.put("genre", str(c, "genre"));
                t.put("year", num(c, MediaStore.Audio.Media.YEAR));
                t.put("trackNumber", track % 1000);
                t.put("discNumber", disc);
                t.put("duration", num(c, MediaStore.Audio.Media.DURATION));
                t.put("size", num(c, MediaStore.Audio.Media.SIZE));
                t.put("dateAdded", num(c, MediaStore.Audio.Media.DATE_ADDED) * 1000);
                t.put("dateModified", num(c, MediaStore.Audio.Media.DATE_MODIFIED) * 1000);
                t.put("bitrate", num(c, "bitrate"));
                t.put("sampleRate", 0);
                t.put("mimeType", str(c, MediaStore.Audio.Media.MIME_TYPE));
                result.put(t);
            }
        }
        return result;
    }
}
