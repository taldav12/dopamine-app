package io.github.taldav12.dopamine;

import java.io.ByteArrayOutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Every tag the Song details sheet shows, as written in the file. TagReader stays separate: it
 * only fills gaps in the library scan. Handles ID3v2 (MP3), FLAC, Ogg Vorbis, Opus and MP4 (M4A).
 * Plain Java so it can be tested off-device.
 */
final class SongTags {
    private static final int MAX_BLOCK = 32 * 1024 * 1024;

    /** "ID3v2.3", "Vorbis comments", "MP4", "ID3v1", or empty when there are none. */
    String type = "";
    /** Bits per sample (FLAC), or 0. */
    int bitDepth = 0;
    boolean lyrics = false;
    /** The lyrics themselves (with times in them when the file has those), or empty. */
    String lyricsText = "";
    /** title, artist, album, albumArtist, genre, year, track, trackTotal, disc, discTotal, composer, bpm */
    final Map<String, String> values = new HashMap<>();

    private SongTags() {
    }

    static SongTags read(String path) {
        SongTags t = new SongTags();
        try (RandomAccessFile f = new RandomAccessFile(path, "r")) {
            byte[] head = new byte[12];
            f.readFully(head);
            long start = 0;
            if (ascii(head, 0, 3).equals("ID3")) {
                t.readId3(f, head);
                start = 10L + synchsafe(head, 6);
                // A FLAC file can have an ID3 header in front of its own tags.
                if (start + 4 <= f.length()) {
                    f.seek(start);
                    f.readFully(head, 0, 4);
                }
            }
            if (ascii(head, 0, 4).equals("fLaC")) t.readFlac(f, start + 4);
            else if (ascii(head, 0, 4).equals("OggS")) t.readOgg(f);
            else if (ascii(head, 4, 4).equals("ftyp")) t.readMp4(f, 0, f.length(), 0);
            if (t.type.isEmpty() && f.length() > 128) {
                byte[] end = new byte[3];
                f.seek(f.length() - 128);
                f.readFully(end);
                if (ascii(end, 0, 3).equals("TAG")) t.type = "ID3v1";
            }
        } catch (Exception ignored) {
            // Unreadable or unexpected layout: what was found so far stays
        }
        return t;
    }

    String get(String key) {
        String v = values.get(key);
        return v == null ? "" : v;
    }

    /** Several values of one tag are shown together, the way they'd be written in one: "Rock; Pop". */
    private void add(String key, String value) {
        String v = value.trim();
        if (v.isEmpty()) return;
        String had = values.get(key);
        // Some programs write the same thing under two names (DATE and YEAR).
        if (had != null && ("; " + had + "; ").contains("; " + v + "; ")) return;
        values.put(key, had == null ? v : had + "; " + v);
    }

    // ---- ID3v2 ----

    private void readId3(RandomAccessFile f, byte[] head) throws Exception {
        int version = head[3];
        int flags = head[5] & 0xff;
        int size = synchsafe(head, 6);
        if (size <= 0 || size > MAX_BLOCK || version < 2 || version > 4) return;
        type = "ID3v2." + version;
        byte[] body = new byte[size];
        f.seek(10);
        f.readFully(body);
        if ((flags & 0x80) != 0 && version < 4) body = removeUnsynchronisation(body);
        int pos = 0;
        if ((flags & 0x40) != 0 && version >= 3) pos = version == 4 ? synchsafe(body, 0) : be32(body, 0) + 4;
        int idLength = version == 2 ? 3 : 4;
        int headerLength = version == 2 ? 6 : 10;
        while (pos >= 0 && pos + headerLength <= body.length && body[pos] != 0) {
            String id = ascii(body, pos, idLength);
            int length = version == 2 ? be32(body, pos + 2) & 0xffffff : version == 4 ? synchsafe(body, pos + 4) : be32(body, pos + 4);
            int frameFlags = version == 2 ? 0 : body[pos + 9] & 0xff;
            int start = pos + headerLength;
            if (length <= 0 || length > body.length - start) return;
            pos = start + length;
            boolean packed = (frameFlags & (version == 4 ? 0x0c : 0xc0)) != 0; // compressed or encrypted
            if (isLyrics(id)) lyrics = true;
            String key = id3Key(id);
            boolean words = id.equals("USLT") || id.equals("ULT");
            if ((key == null && !words) || packed) continue;
            byte[] data = new byte[length];
            System.arraycopy(body, start, data, 0, length);
            if (version == 4 && (frameFlags & 0x02) != 0) data = removeUnsynchronisation(data);
            int skip = version == 4 && (frameFlags & 0x01) != 0 ? 4 : 0;
            if (data.length < skip + 2) continue;
            if (words) {
                if (lyricsText.isEmpty()) lyricsText = id3Words(data, skip);
                continue;
            }
            String text = new String(data, skip + 1, data.length - skip - 1, id3Charset(data[skip]));
            if (!get(key).isEmpty()) continue;
            for (String part : text.split("\u0000")) add(key, part.replace("\uFEFF", ""));
        }
    }

    /** Lyrics frame: encoding, language (3 letters), a description that ends in a zero, then the words. */
    private static String id3Words(byte[] data, int skip) {
        int start = skip + 4;
        if (start >= data.length) return "";
        Charset charset = id3Charset(data[skip]);
        boolean wide = data[skip] == 1 || data[skip] == 2;
        int pos = start;
        while (pos < data.length && (data[pos] != 0 || (wide && (pos + 1 >= data.length || data[pos + 1] != 0)))) pos += wide ? 2 : 1;
        pos += wide ? 2 : 1;
        // No description at all, not even its zero: the words start right away.
        if (pos > data.length) pos = start;
        // The description and the words each have their own byte order mark; some programs leave out the second.
        if (data[skip] == 1 && pos + 1 < data.length && !isByteOrderMark(data, pos) && isByteOrderMark(data, start)) {
            charset = (data[start] & 0xff) == 0xff ? StandardCharsets.UTF_16LE : StandardCharsets.UTF_16BE;
        }
        return clean(new String(data, pos, data.length - pos, charset));
    }

    private static boolean isByteOrderMark(byte[] b, int o) {
        int mark = be16(b, o);
        return mark == 0xfffe || mark == 0xfeff;
    }

    private static String clean(String words) {
        return words.replace("\uFEFF", "").replace("\u0000", "").trim();
    }

    private static boolean isLyrics(String id) {
        return id.equals("USLT") || id.equals("SYLT") || id.equals("ULT") || id.equals("SLT");
    }

    private static String id3Key(String id) {
        switch (id) {
            case "TIT2": case "TT2": return "title";
            case "TPE1": case "TP1": return "artist";
            case "TALB": case "TAL": return "album";
            case "TPE2": case "TP2": return "albumArtist";
            case "TCON": case "TCO": return "genre";
            case "TDRC": case "TYER": case "TYE": return "year";
            case "TRCK": case "TRK": return "track";
            case "TPOS": case "TPA": return "disc";
            case "TCOM": case "TCM": return "composer";
            case "TBPM": case "TBP": return "bpm";
            default: return null;
        }
    }

    private static Charset id3Charset(byte encoding) {
        switch (encoding) {
            case 1: return StandardCharsets.UTF_16;
            case 2: return StandardCharsets.UTF_16BE;
            case 3: return StandardCharsets.UTF_8;
            default: return StandardCharsets.ISO_8859_1;
        }
    }

    // ---- FLAC, Ogg Vorbis and Opus ----

    private void readFlac(RandomAccessFile f, long pos) throws Exception {
        byte[] header = new byte[4];
        for (int guard = 0; guard < 128; guard++) {
            f.seek(pos);
            f.readFully(header);
            int block = header[0] & 0x7f;
            int length = be32(header, 0) & 0xffffff;
            if (block == 0 && length >= 14) {
                byte[] info = new byte[14];
                f.readFully(info);
                bitDepth = (((info[12] & 1) << 4) | ((info[13] & 0xf0) >> 4)) + 1;
            } else if (block == 4 && length <= MAX_BLOCK) {
                byte[] data = new byte[length];
                f.readFully(data);
                readComments(data, 0);
            }
            if ((header[0] & 0x80) != 0) return;
            pos += 4 + length;
        }
    }

    /** The comments are the stream's second packet, which can run over many pages. */
    private void readOgg(RandomAccessFile f) throws Exception {
        ByteArrayOutputStream packet = new ByteArrayOutputStream();
        int packets = 0;
        long pos = 0;
        byte[] header = new byte[27];
        while (packet.size() < MAX_BLOCK) {
            f.seek(pos);
            f.readFully(header);
            if (!ascii(header, 0, 4).equals("OggS")) return;
            byte[] lengths = new byte[header[26] & 0xff];
            f.readFully(lengths);
            pos += 27 + lengths.length;
            for (byte l : lengths) {
                int length = l & 0xff;
                if (packets == 1) {
                    byte[] part = new byte[length];
                    f.seek(pos);
                    f.readFully(part);
                    packet.write(part, 0, length);
                }
                pos += length;
                if (length == 255) continue;
                if (packets == 1) {
                    byte[] data = packet.toByteArray();
                    if (ascii(data, 0, 8).equals("OpusTags")) readComments(data, 8);
                    else if (ascii(data, 1, 6).equals("vorbis")) readComments(data, 7);
                    return;
                }
                packets++;
            }
        }
    }

    private void readComments(byte[] b, int pos) {
        // These win over an ID3 header in front of the same file.
        values.clear();
        type = "Vorbis comments";
        pos += 4 + le32(b, pos);
        int count = le32(b, pos);
        pos += 4;
        for (int i = 0; i < count && pos + 4 <= b.length; i++) {
            int length = le32(b, pos);
            pos += 4;
            if (length < 0 || length > b.length - pos) return;
            int equals = -1;
            for (int p = pos; p < pos + length && equals < 0; p++) if (b[p] == '=') equals = p;
            if (equals > 0) {
                String name = ascii(b, pos, equals - pos).toUpperCase(Locale.ROOT);
                String key = commentKey(name);
                if (key != null) add(key, new String(b, equals + 1, pos + length - equals - 1, StandardCharsets.UTF_8));
                else if (name.endsWith("LYRICS") && pos + length > equals + 1) {
                    lyrics = true;
                    // Lyrics with times win over the plain ones.
                    if (lyricsText.isEmpty() || name.equals("SYNCEDLYRICS")) {
                        lyricsText = clean(new String(b, equals + 1, pos + length - equals - 1, StandardCharsets.UTF_8));
                    }
                }
            }
            pos += length;
        }
    }

    private static String commentKey(String name) {
        switch (name) {
            case "TITLE": return "title";
            case "ARTIST": return "artist";
            case "ALBUM": return "album";
            case "ALBUMARTIST": case "ALBUM ARTIST": return "albumArtist";
            case "GENRE": return "genre";
            case "DATE": case "YEAR": return "year";
            case "TRACKNUMBER": return "track";
            case "TRACKTOTAL": case "TOTALTRACKS": return "trackTotal";
            case "DISCNUMBER": return "disc";
            case "DISCTOTAL": case "TOTALDISCS": return "discTotal";
            case "COMPOSER": return "composer";
            case "BPM": case "TEMPO": return "bpm";
            default: return null;
        }
    }

    // ---- MP4 ----

    private void readMp4(RandomAccessFile f, long pos, long end, int depth) throws Exception {
        byte[] header = new byte[8];
        while (pos + 8 <= end) {
            f.seek(pos);
            f.readFully(header);
            long size = be32(header, 0) & 0xffffffffL;
            String name = ascii(header, 4, 4);
            long content = pos + 8;
            if (size == 1) {
                size = f.readLong();
                content += 8;
            } else if (size == 0) {
                size = end - pos;
            }
            if (size < content - pos || size > end - pos) return;
            String wanted = depth == 0 ? "moov" : depth == 1 ? "udta" : depth == 2 ? "meta" : "ilst";
            if (depth == 4) readMp4Tag(f, name, content, pos + size);
            else if (name.equals(wanted)) {
                if (depth == 3) type = "MP4";
                readMp4(f, depth == 2 ? content + 4 : content, pos + size, depth + 1);
            }
            pos += size;
        }
    }

    private void readMp4Tag(RandomAccessFile f, String name, long pos, long end) throws Exception {
        String key = mp4Key(name);
        boolean words = name.equals("\u00a9lyr");
        if (key == null && !words) return;
        // One "data" box for each value: size, "data", type, locale, then the value.
        while (pos + 16 <= end) {
            f.seek(pos);
            int size = f.readInt();
            if (size < 16 || size > end - pos || size > MAX_BLOCK) return;
            byte[] data = new byte[size - 16];
            f.seek(pos + 16);
            f.readFully(data);
            pos += size;
            if (data.length == 0) continue;
            if (words) {
                lyrics = true;
                if (lyricsText.isEmpty()) lyricsText = clean(new String(data, StandardCharsets.UTF_8));
            } else if (name.equals("trkn") || name.equals("disk")) {
                if (data.length < 6) continue;
                add(key, positive(be16(data, 2)));
                add(key + "Total", positive(be16(data, 4)));
            } else if (name.equals("tmpo")) {
                add(key, positive(data.length >= 2 ? be16(data, data.length - 2) : data[0]));
            } else {
                add(key, new String(data, StandardCharsets.UTF_8));
            }
        }
    }

    private static String mp4Key(String name) {
        switch (name) {
            case "\u00a9nam": return "title";
            case "\u00a9ART": return "artist";
            case "\u00a9alb": return "album";
            case "aART": return "albumArtist";
            case "\u00a9gen": return "genre";
            case "\u00a9day": return "year";
            case "trkn": return "track";
            case "disk": return "disc";
            case "\u00a9wrt": return "composer";
            case "tmpo": return "bpm";
            default: return null;
        }
    }

    // ---- Bytes ----

    private static String positive(int n) {
        return n > 0 ? String.valueOf(n) : "";
    }

    private static String ascii(byte[] b, int o, int length) {
        return o + length > b.length ? "" : new String(b, o, length, StandardCharsets.ISO_8859_1);
    }

    private static int synchsafe(byte[] b, int o) {
        return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
    }

    private static int be16(byte[] b, int o) {
        return ((b[o] & 0xff) << 8) | (b[o + 1] & 0xff);
    }

    private static int be32(byte[] b, int o) {
        return (be16(b, o) << 16) | be16(b, o + 2);
    }

    private static int le32(byte[] b, int o) {
        return (b[o] & 0xff) | ((b[o + 1] & 0xff) << 8) | ((b[o + 2] & 0xff) << 16) | ((b[o + 3] & 0xff) << 24);
    }

    private static byte[] removeUnsynchronisation(byte[] in) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(in.length);
        for (int i = 0; i < in.length; i++) {
            out.write(in[i]);
            if ((in[i] & 0xff) == 0xff && i + 1 < in.length && in[i + 1] == 0) i++;
        }
        return out.toByteArray();
    }
}
