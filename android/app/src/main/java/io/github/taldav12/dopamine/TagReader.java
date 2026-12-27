package io.github.taldav12.dopamine;

import java.io.ByteArrayOutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Reads the year and genres straight from a file's tags. Android's own readers miss some years
 * (seen with ID3v2.4 "TDRC" dates) and report only one genre of a song that has several. Handles
 * ID3v2.2-2.4 (MP3 and others with an ID3 header), FLAC, Ogg Vorbis/Opus and M4A. Plain Java so it
 * can be tested off-device.
 */
final class TagReader {

    static final class Tags {
        String year = "";
        /** All genres of the song, joined with ";". */
        String genre = "";

        /** Adds the genres of one tag value, which can itself hold several (NUL or ";" between them). */
        void addGenres(String value) {
            for (String part : value.split("[\\u0000;]")) {
                String name = genreName(part.replace("\uFEFF", "").trim());
                if (!name.isEmpty() && !(";" + genre + ";").toLowerCase(Locale.ROOT).contains(";" + name.toLowerCase(Locale.ROOT) + ";")) {
                    genre = genre.isEmpty() ? name : genre + ";" + name;
                }
            }
        }
    }

    private static final int MAX_TAG_SIZE = 16 * 1024 * 1024;

    /** The ID3v1 genres, which some tags name by number. */
    private static final String[] ID3_GENRES = (
        "Blues;Classic Rock;Country;Dance;Disco;Funk;Grunge;Hip-Hop;Jazz;Metal;New Age;Oldies;Other;Pop;R&B;Rap;" +
        "Reggae;Rock;Techno;Industrial;Alternative;Ska;Death Metal;Pranks;Soundtrack;Euro-Techno;Ambient;Trip-Hop;" +
        "Vocal;Jazz+Funk;Fusion;Trance;Classical;Instrumental;Acid;House;Game;Sound Clip;Gospel;Noise;AlternRock;" +
        "Bass;Soul;Punk;Space;Meditative;Instrumental Pop;Instrumental Rock;Ethnic;Gothic;Darkwave;" +
        "Techno-Industrial;Electronic;Pop-Folk;Eurodance;Dream;Southern Rock;Comedy;Cult;Gangsta;Top 40;" +
        "Christian Rap;Pop/Funk;Jungle;Native American;Cabaret;New Wave;Psychadelic;Rave;Showtunes;Trailer;Lo-Fi;" +
        "Tribal;Acid Punk;Acid Jazz;Polka;Retro;Musical;Rock & Roll;Hard Rock").split(";");

    private TagReader() {
    }

    static Tags read(String path) {
        Tags tags = new Tags();
        try (RandomAccessFile f = new RandomAccessFile(path, "r")) {
            byte[] head = new byte[10];
            if (f.read(head) < 10) return tags;
            if (head[0] == 'I' && head[1] == 'D' && head[2] == '3') {
                readId3(f, head, tags);
            } else if (head[0] == 'f' && head[1] == 'L' && head[2] == 'a' && head[3] == 'C') {
                readFlac(f, tags);
            } else if (head[0] == 'O' && head[1] == 'g' && head[2] == 'g' && head[3] == 'S') {
                readOgg(f, tags);
            } else if (head[4] == 'f' && head[5] == 't' && head[6] == 'y' && head[7] == 'p') {
                readMp4(f, 0, f.length(), tags);
            }
        } catch (Exception ignored) {
            // unreadable or unexpected layout: nothing found
        }
        return tags;
    }

    private static int synchsafe(byte[] b, int o) {
        return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
    }

    private static int be32(byte[] b, int o) {
        return ((b[o] & 0xff) << 24) | ((b[o + 1] & 0xff) << 16) | ((b[o + 2] & 0xff) << 8) | (b[o + 3] & 0xff);
    }

    private static int le32(byte[] b, int o) {
        return (b[o] & 0xff) | ((b[o + 1] & 0xff) << 8) | ((b[o + 2] & 0xff) << 16) | ((b[o + 3] & 0xff) << 24);
    }

    private static byte[] removeUnsynchronisation(byte[] in) {
        byte[] out = new byte[in.length];
        int n = 0;
        for (int i = 0; i < in.length; i++) {
            out[n++] = in[i];
            if ((in[i] & 0xff) == 0xff && i + 1 < in.length && in[i + 1] == 0) i++;
        }
        byte[] r = new byte[n];
        System.arraycopy(out, 0, r, 0, n);
        return r;
    }

    /** The ID3 frames: read from the file as needed, so a cover picture in between is skipped. */
    private static byte[] part(RandomAccessFile f, byte[] body, int pos, int length) throws Exception {
        byte[] out = new byte[length];
        if (body != null) {
            System.arraycopy(body, pos, out, 0, length);
        } else {
            f.seek(10L + pos);
            f.readFully(out);
        }
        return out;
    }

    private static void readId3(RandomAccessFile f, byte[] head, Tags tags) throws Exception {
        int version = head[3];
        int flags = head[5] & 0xff;
        int size = synchsafe(head, 6);
        if (size <= 0 || version < 2 || version > 4) return;
        byte[] body = null;
        if ((flags & 0x80) != 0 && version < 4) {
            if (size > MAX_TAG_SIZE) return;
            body = removeUnsynchronisation(part(f, null, 0, size));
            size = body.length;
        }

        int pos = 0;
        if ((flags & 0x40) != 0 && version >= 3) {
            pos = version == 4 ? synchsafe(part(f, body, 0, 4), 0) : be32(part(f, body, 0, 4), 0) + 4;
        }

        String year = "";
        String date = "";
        String original = "";
        boolean v22 = version == 2;
        int headerLen = v22 ? 6 : 10;
        while (pos + headerLen <= size) {
            byte[] h = part(f, body, pos, headerLen);
            if (h[0] == 0) break; // padding
            String id = new String(h, 0, v22 ? 3 : 4, StandardCharsets.ISO_8859_1);
            int frameSize;
            int frameFlags = 0;
            if (v22) {
                frameSize = ((h[3] & 0xff) << 16) | ((h[4] & 0xff) << 8) | (h[5] & 0xff);
            } else {
                frameSize = version == 4 ? synchsafe(h, 4) : be32(h, 4);
                frameFlags = ((h[8] & 0xff) << 8) | (h[9] & 0xff);
            }
            int start = pos + headerLen;
            if (frameSize <= 0 || frameSize > size - start) break;
            boolean compressedOrEncrypted = version == 4 ? (frameFlags & 0x000c) != 0 : (frameFlags & 0x00c0) != 0;
            if (!compressedOrEncrypted && (id.startsWith("T"))) {
                if (frameSize > MAX_TAG_SIZE) break;
                byte[] data = part(f, body, start, frameSize);
                if (version == 4 && (frameFlags & 0x0002) != 0) data = removeUnsynchronisation(data);
                if (version == 4 && (frameFlags & 0x0001) != 0 && data.length > 4) {
                    byte[] d = new byte[data.length - 4];
                    System.arraycopy(data, 4, d, 0, d.length);
                    data = d;
                }
                switch (id) {
                    case "TDRC":
                    case "TYER":
                    case "TYE":
                        if (year.isEmpty()) year = text(data);
                        break;
                    case "TDAT":
                    case "TDA":
                        if (date.isEmpty()) date = text(data);
                        break;
                    case "TDOR":
                    case "TORY":
                    case "TOR":
                        if (original.isEmpty()) original = text(data);
                        break;
                    case "TCON":
                    case "TCO":
                        tags.addGenres(allText(data));
                        break;
                    default:
                        break;
                }
            }
            pos = start + frameSize;
        }
        tags.year = !year.isEmpty() ? year : !original.isEmpty() ? original : date;
    }

    /** The first value of a text frame. */
    private static String text(byte[] data) {
        String s = allText(data);
        int nul = s.indexOf('\u0000');
        return (nul >= 0 ? s.substring(0, nul) : s).trim();
    }

    /** A text frame with all its values, NUL between them. */
    private static String allText(byte[] data) {
        if (data.length < 2) return "";
        Charset cs;
        switch (data[0]) {
            case 1:
                cs = StandardCharsets.UTF_16;
                break;
            case 2:
                cs = StandardCharsets.UTF_16BE;
                break;
            case 3:
                cs = StandardCharsets.UTF_8;
                break;
            default:
                cs = StandardCharsets.ISO_8859_1;
                break;
        }
        return new String(data, 1, data.length - 1, cs);
    }

    /** A genre as a name: "(17)Rock" and "Rock" stay "Rock", and a bare number ("(17)", "17") is looked up. */
    private static String genreName(String value) {
        String s = value.replaceFirst("^(\\(\\d+\\))+", "").trim();
        if (s.isEmpty() && !value.isEmpty()) s = value.substring(1, value.indexOf(')'));
        if (!s.matches("\\d+")) return s;
        return s.length() < 4 && Integer.parseInt(s) < ID3_GENRES.length ? ID3_GENRES[Integer.parseInt(s)] : "";
    }

    private static void readFlac(RandomAccessFile f, Tags tags) throws Exception {
        f.seek(4);
        byte[] hdr = new byte[4];
        for (int guard = 0; guard < 64; guard++) {
            f.readFully(hdr);
            boolean last = (hdr[0] & 0x80) != 0;
            int type = hdr[0] & 0x7f;
            int len = ((hdr[1] & 0xff) << 16) | ((hdr[2] & 0xff) << 8) | (hdr[3] & 0xff);
            if (type == 4 && len > 0 && len < MAX_TAG_SIZE) {
                byte[] b = new byte[len];
                f.readFully(b);
                readComments(b, 0, tags);
                return;
            }
            if (last) return;
            f.seek(f.getFilePointer() + len);
        }
    }

    /** Vorbis comments, as FLAC and Ogg files hold them. A song with several genres has a GENRE line for each. */
    private static void readComments(byte[] b, int start, Tags tags) {
        int p = start;
        int vendor = le32(b, p);
        p += 4 + vendor;
        int count = le32(b, p);
        p += 4;
        String year = "";
        String original = "";
        for (int i = 0; i < count && p + 4 <= b.length; i++) {
            int l = le32(b, p);
            p += 4;
            if (l < 0 || l > b.length - p) break;
            String c = new String(b, p, l, StandardCharsets.UTF_8);
            p += l;
            int eq = c.indexOf('=');
            if (eq <= 0) continue;
            String key = c.substring(0, eq).toUpperCase();
            String value = c.substring(eq + 1).trim();
            if ((key.equals("DATE") || key.equals("YEAR")) && year.isEmpty()) year = value;
            else if ((key.equals("ORIGINALDATE") || key.equals("ORIGINALYEAR")) && original.isEmpty()) original = value;
            else if (key.equals("GENRE")) tags.addGenres(value);
        }
        tags.year = !year.isEmpty() ? year : original;
    }

    /** Ogg Vorbis and Opus: the comments are the second packet, which can run over several pages. */
    private static void readOgg(RandomAccessFile f, Tags tags) throws Exception {
        f.seek(0);
        ByteArrayOutputStream packet = new ByteArrayOutputStream();
        int packetIndex = 0;
        byte[] head = new byte[27];
        while (packet.size() < MAX_TAG_SIZE) {
            f.readFully(head);
            if (head[0] != 'O' || head[1] != 'g' || head[2] != 'g' || head[3] != 'S') return;
            byte[] lengths = new byte[head[26] & 0xff];
            f.readFully(lengths);
            for (byte l : lengths) {
                byte[] segment = new byte[l & 0xff];
                f.readFully(segment);
                if (packetIndex == 1) packet.write(segment, 0, segment.length);
                if (segment.length == 255) continue; // the packet goes on
                if (packetIndex == 1) {
                    byte[] b = packet.toByteArray();
                    String start = new String(b, 0, Math.min(8, b.length), StandardCharsets.ISO_8859_1);
                    if (start.equals("OpusTags")) readComments(b, 8, tags);
                    else if (start.startsWith("\u0003vorbis")) readComments(b, 7, tags);
                    return;
                }
                packetIndex++;
            }
        }
    }

    /** M4A: moov > udta > meta > ilst > (c)gen, with one "data" box for each genre. */
    private static void readMp4(RandomAccessFile f, long from, long to, Tags tags) throws Exception {
        byte[] head = new byte[8];
        long pos = from;
        while (pos + 8 <= to) {
            f.seek(pos);
            f.readFully(head);
            long size = be32(head, 0) & 0xffffffffL;
            String type = new String(head, 4, 4, StandardCharsets.ISO_8859_1);
            long start = pos + 8;
            if (size == 1) {
                size = f.readLong();
                start += 8;
            } else if (size == 0) {
                size = to - pos;
            }
            long end = pos + size;
            if (end < start || end > to) return;
            switch (type) {
                case "moov":
                case "udta":
                case "ilst":
                    readMp4(f, start, end, tags);
                    break;
                case "meta":
                    readMp4(f, start + 4, end, tags);
                    break;
                case "\u00a9gen":
                case "\u00a9day":
                    readMp4Values(f, start, end, type.endsWith("day"), tags);
                    break;
                default:
                    break;
            }
            pos = end;
        }
    }

    private static void readMp4Values(RandomAccessFile f, long from, long to, boolean year, Tags tags) throws Exception {
        long pos = from;
        while (pos + 16 <= to) {
            f.seek(pos);
            int size = f.readInt();
            if (size < 16 || size > MAX_TAG_SIZE || pos + size > to) return;
            byte[] data = new byte[size - 16];
            f.seek(pos + 16);
            f.readFully(data);
            String value = new String(data, StandardCharsets.UTF_8);
            if (!year) tags.addGenres(value);
            else if (tags.year.isEmpty()) tags.year = value.trim();
            pos += size;
        }
    }
}
