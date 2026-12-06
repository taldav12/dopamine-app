package io.github.taldav12.dopamine;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.provider.MediaStore;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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

    private static final Pattern YEAR = Pattern.compile("(?<!\\d)(1[89]\\d\\d|20\\d\\d)(?!\\d)");

    /** First plausible 4-digit year in a tag value such as "2024", "2024-12-06" or "20241206T000000". */
    static long parseYear(String value) {
        if (value == null) return 0;
        String v = value.trim();
        if (v.length() >= 8 && v.substring(0, 8).matches("\\d{8}")) v = v.substring(0, 4);
        Matcher m = YEAR.matcher(v);
        return m.find() ? Long.parseLong(m.group(1)) : 0;
    }

    /**
     * MediaStore leaves the year at 0 for some tag layouts (e.g. ID3v2.4 TDRC dates, some FLAC/M4A
     * date fields). Read those files directly. Results are cached per path + modified date so a
     * file is only opened again after it changes.
     */
    private static String[] readFromFile(SharedPreferences cache, String path, long modified) {
        String key = path + "|" + modified;
        String cached = cache.getString(key, null);
        if (cached != null) return cached.split("\\|", -1);
        TagReader.Tags tags = TagReader.read(path);
        long year = parseYear(tags.year);
        String genre = tags.genre.replace("|", "/");
        if (year == 0 || genre.isEmpty()) {
            MediaMetadataRetriever r = new MediaMetadataRetriever();
            try {
                r.setDataSource(path);
                if (year == 0) year = parseYear(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR));
                if (year == 0) year = parseYear(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE));
                String g = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE);
                if (genre.isEmpty() && g != null && !g.trim().matches("\\(?\\d+\\)?")) genre = g.trim().replace("|", "/");
            } catch (Exception ignored) {
                // unreadable file: remember that it has nothing
            } finally {
                try {
                    r.release();
                } catch (Exception ignored) {
                }
            }
        }
        Log.i("DopamineScan", "Read tags from file: " + path + " year=" + year + " genre=" + genre);
        String[] out = new String[] { String.valueOf(year), genre };
        cache.edit().putString(key, out[0] + "|" + out[1]).apply();
        return out;
    }

    static JSArray scan(Context context) {
        SharedPreferences cache = context.getSharedPreferences("tag_fallback_v2", Context.MODE_PRIVATE);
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
                String genre = str(c, "genre");
                long year = num(c, MediaStore.Audio.Media.YEAR);
                if (year < 1000) year = 0;
                if (year == 0 || genre.isEmpty()) {
                    String[] fromFile = readFromFile(cache, path, num(c, MediaStore.Audio.Media.DATE_MODIFIED));
                    if (year == 0) year = Long.parseLong(fromFile[0]);
                    if (genre.isEmpty()) genre = fromFile[1];
                }
                t.put("genre", genre);
                t.put("year", year);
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
