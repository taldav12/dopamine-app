package io.github.taldav12.dopamine;

import android.graphics.BitmapFactory;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;

import com.getcapacitor.JSObject;

import java.io.File;

/** What the Song details sheet shows about one music file, read from the file itself. Never writes. */
final class SongDetails {

    private SongDetails() {
    }

    static JSObject read(String path) throws Exception {
        File file = new File(path);
        if (!file.canRead()) throw new Exception("File not found");
        SongTags tags = SongTags.read(path);
        JSObject r = new JSObject();
        r.put("size", file.length());
        r.put("modified", file.lastModified());
        r.put("tagType", tags.type);
        r.put("lyrics", tags.lyrics);
        r.put("bitDepth", tags.bitDepth);

        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(path);
        } catch (Exception ignored) {
            // Android can't read this file: the values below stay empty
        }
        try {
            // The file's own words first; Android's reader for the kinds of file SongTags doesn't know.
            put(r, "title", tags.get("title"), mmr, MediaMetadataRetriever.METADATA_KEY_TITLE);
            put(r, "artist", tags.get("artist"), mmr, MediaMetadataRetriever.METADATA_KEY_ARTIST);
            put(r, "album", tags.get("album"), mmr, MediaMetadataRetriever.METADATA_KEY_ALBUM);
            put(r, "albumArtist", tags.get("albumArtist"), mmr, MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
            // A bare ID3v1 number such as "(13)" says nothing; Android turns it into a name.
            String genre = tags.get("genre");
            put(r, "genre", genre.matches("\\(?\\d+\\)?") ? "" : genre, mmr, MediaMetadataRetriever.METADATA_KEY_GENRE);
            put(r, "year", tags.get("year"), mmr, MediaMetadataRetriever.METADATA_KEY_YEAR);
            put(r, "track", withTotal(tags, "track"), mmr, MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER);
            put(r, "disc", withTotal(tags, "disc"), mmr, MediaMetadataRetriever.METADATA_KEY_DISC_NUMBER);
            put(r, "composer", tags.get("composer"), mmr, MediaMetadataRetriever.METADATA_KEY_COMPOSER);
            r.put("bpm", tags.get("bpm"));
            r.put("durationMs", number(text(mmr, MediaMetadataRetriever.METADATA_KEY_DURATION)));
            r.put("bitrate", number(text(mmr, MediaMetadataRetriever.METADATA_KEY_BITRATE)));
            r.put("mimeType", text(mmr, MediaMetadataRetriever.METADATA_KEY_MIMETYPE));
            putCover(r, mmr);
        } finally {
            try {
                mmr.release();
            } catch (Exception ignored) {
            }
        }
        putSound(r, path);
        return r;
    }

    private static String withTotal(SongTags tags, String key) {
        String n = tags.get(key);
        String total = tags.get(key + "Total");
        return n.isEmpty() || total.isEmpty() || n.contains("/") ? n : n + "/" + total;
    }

    private static void put(JSObject r, String name, String value, MediaMetadataRetriever mmr, int fallback) {
        r.put(name, value.isEmpty() ? text(mmr, fallback) : value);
    }

    private static String text(MediaMetadataRetriever mmr, int key) {
        try {
            String v = mmr.extractMetadata(key);
            return v == null ? "" : v.trim();
        } catch (Exception e) {
            return "";
        }
    }

    private static long number(String v) {
        try {
            return Long.parseLong(v);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static void putCover(JSObject r, MediaMetadataRetriever mmr) {
        try {
            byte[] picture = mmr.getEmbeddedPicture();
            if (picture == null) return;
            BitmapFactory.Options size = new BitmapFactory.Options();
            size.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(picture, 0, picture.length, size);
            if (size.outWidth <= 0) return;
            r.put("coverWidth", size.outWidth);
            r.put("coverHeight", size.outHeight);
            r.put("coverType", size.outMimeType == null ? "" : size.outMimeType);
        } catch (Exception ignored) {
            // No cover
        }
    }

    private static void putSound(JSObject r, String path) {
        MediaExtractor extractor = new MediaExtractor();
        try {
            extractor.setDataSource(path);
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime == null || !mime.startsWith("audio/")) continue;
                r.put("codec", mime);
                if (f.containsKey(MediaFormat.KEY_SAMPLE_RATE)) r.put("sampleRate", f.getInteger(MediaFormat.KEY_SAMPLE_RATE));
                if (f.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) r.put("channels", f.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
                return;
            }
        } catch (Exception ignored) {
            // A kind of file Android can't open
        } finally {
            extractor.release();
        }
    }
}
