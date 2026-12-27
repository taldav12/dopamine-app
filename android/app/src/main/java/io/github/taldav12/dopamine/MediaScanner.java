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
import java.util.HashMap;
import java.util.Map;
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
     * The year and genres from the file itself. MediaStore reports only one genre of a song that has
     * several, and leaves the year at 0 for some tag layouts (e.g. ID3v2.4 TDRC dates, some FLAC/M4A
     * date fields). Android's slower reader is only asked for what neither of them found (`android`).
     * Results are kept per path + modified date, so a file is only opened again after it changes.
     */
    private static String[] readFromFile(Map<String, ?> before, Map<String, String> now, String path, long modified,
                                         boolean needsYear, boolean needsGenre) {
        String key = path + "|" + modified;
        Object cached = before.get(key);
        String[] out = cached instanceof String ? ((String) cached).split("\\|", -1) : null;
        if (out == null || out.length != 3) {
            TagReader.Tags tags = TagReader.read(path);
            out = new String[] { String.valueOf(parseYear(tags.year)), tags.genre.replace("|", "/"), "" };
        }
        boolean noYear = needsYear && out[0].equals("0");
        boolean noGenre = needsGenre && out[1].isEmpty();
        if ((noYear || noGenre) && out[2].isEmpty()) {
            long year = Long.parseLong(out[0]);
            MediaMetadataRetriever r = new MediaMetadataRetriever();
            try {
                r.setDataSource(path);
                if (year == 0) year = parseYear(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR));
                if (year == 0) year = parseYear(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE));
                String g = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE);
                if (out[1].isEmpty() && g != null && !g.trim().matches("\\(?\\d+\\)?")) out[1] = g.trim().replace("|", "/");
            } catch (Exception ignored) {
                // unreadable file: remember that it has nothing
            } finally {
                try {
                    r.release();
                } catch (Exception ignored) {
                }
            }
            out[0] = String.valueOf(year);
            out[2] = "android";
            Log.i("DopamineScan", "Read tags from file: " + path + " year=" + out[0] + " genre=" + out[1]);
        }
        now.put(key, out[0] + "|" + out[1] + "|" + out[2]);
        return out;
    }

    /** Keeps what was read from the files, without the songs that changed or are gone. */
    private static void save(SharedPreferences cache, Map<String, ?> before, Map<String, String> now) {
        if (now.equals(before)) return;
        SharedPreferences.Editor editor = cache.edit().clear();
        for (Map.Entry<String, String> e : now.entrySet()) editor.putString(e.getKey(), e.getValue());
        editor.apply();
    }

    static JSArray scan(Context context) {
        context.deleteSharedPreferences("tag_fallback_v2"); // from before all genres were read
        SharedPreferences cache = context.getSharedPreferences("file_tags_v3", Context.MODE_PRIVATE);
        Map<String, ?> before = cache.getAll();
        Map<String, String> now = new HashMap<>();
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
                String[] fromFile = readFromFile(before, now, path, num(c, MediaStore.Audio.Media.DATE_MODIFIED), year == 0, genre.isEmpty());
                if (year == 0) year = Long.parseLong(fromFile[0]);
                t.put("androidGenre", genre);
                // Android's value stays for songs with one genre.
                if (genre.isEmpty() || fromFile[1].contains(";")) genre = fromFile[1];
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
            save(cache, before, now);
        }
        return result;
    }
}
