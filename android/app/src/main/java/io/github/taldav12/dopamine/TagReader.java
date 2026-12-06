package io.github.taldav12.dopamine;

import java.io.RandomAccessFile;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

/**
 * Reads the year and genre straight from a file's tags, for files where Android's own readers
 * come back empty (seen with ID3v2.4 "TDRC" dates). Handles ID3v2.2-2.4 (MP3 and others with an
 * ID3 header) and FLAC Vorbis comments. Plain Java so it can be tested off-device.
 */
final class TagReader {

    static final class Tags {
        String year = "";
        String genre = "";
    }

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

    private static void readId3(RandomAccessFile f, byte[] head, Tags tags) throws Exception {
        int version = head[3];
        int flags = head[5] & 0xff;
        int size = synchsafe(head, 6);
        if (size <= 0 || size > 16 * 1024 * 1024 || version < 2 || version > 4) return;
        byte[] body = new byte[size];
        f.readFully(body);
        if ((flags & 0x80) != 0 && version < 4) body = removeUnsynchronisation(body);

        int pos = 0;
        if ((flags & 0x40) != 0 && version >= 3) {
            pos = version == 4 ? synchsafe(body, 0) : be32(body, 0) + 4;
        }

        String year = "";
        String date = "";
        String original = "";
        boolean v22 = version == 2;
        int headerLen = v22 ? 6 : 10;
        while (pos + headerLen <= body.length) {
            if (body[pos] == 0) break; // padding
            String id = new String(body, pos, v22 ? 3 : 4, StandardCharsets.ISO_8859_1);
            int frameSize;
            int frameFlags = 0;
            if (v22) {
                frameSize = ((body[pos + 3] & 0xff) << 16) | ((body[pos + 4] & 0xff) << 8) | (body[pos + 5] & 0xff);
            } else {
                frameSize = version == 4 ? synchsafe(body, pos + 4) : be32(body, pos + 4);
                frameFlags = ((body[pos + 8] & 0xff) << 8) | (body[pos + 9] & 0xff);
            }
            int start = pos + headerLen;
            if (frameSize <= 0 || start + frameSize > body.length) break;
            boolean compressedOrEncrypted = version == 4 ? (frameFlags & 0x000c) != 0 : (frameFlags & 0x00c0) != 0;
            if (!compressedOrEncrypted && (id.startsWith("T"))) {
                byte[] data = new byte[frameSize];
                System.arraycopy(body, start, data, 0, frameSize);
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
                        if (tags.genre.isEmpty()) tags.genre = cleanGenre(text(data));
                        break;
                    default:
                        break;
                }
            }
            pos = start + frameSize;
        }
        tags.year = !year.isEmpty() ? year : !original.isEmpty() ? original : date;
    }

    private static String text(byte[] data) {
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
        String s = new String(data, 1, data.length - 1, cs);
        int nul = s.indexOf('\u0000');
        if (nul >= 0) s = s.substring(0, nul); // first value of a multi-value frame
        return s.trim();
    }

    /** ID3v1 genre numbers ("(13)", "13") are not useful as a name; keep only real names. */
    private static String cleanGenre(String g) {
        String s = g.replaceFirst("^\\(\\d+\\)", "").trim();
        if (s.matches("\\d+")) return "";
        return s;
    }

    private static void readFlac(RandomAccessFile f, Tags tags) throws Exception {
        f.seek(4);
        byte[] hdr = new byte[4];
        for (int guard = 0; guard < 64; guard++) {
            f.readFully(hdr);
            boolean last = (hdr[0] & 0x80) != 0;
            int type = hdr[0] & 0x7f;
            int len = ((hdr[1] & 0xff) << 16) | ((hdr[2] & 0xff) << 8) | (hdr[3] & 0xff);
            if (type == 4 && len > 0 && len < 16 * 1024 * 1024) {
                byte[] b = new byte[len];
                f.readFully(b);
                int p = 0;
                int vendor = le32(b, p);
                p += 4 + vendor;
                int count = le32(b, p);
                p += 4;
                String year = "";
                String original = "";
                for (int i = 0; i < count && p + 4 <= len; i++) {
                    int l = le32(b, p);
                    p += 4;
                    if (l < 0 || p + l > len) break;
                    String c = new String(b, p, l, StandardCharsets.UTF_8);
                    p += l;
                    int eq = c.indexOf('=');
                    if (eq <= 0) continue;
                    String key = c.substring(0, eq).toUpperCase();
                    String value = c.substring(eq + 1).trim();
                    if ((key.equals("DATE") || key.equals("YEAR")) && year.isEmpty()) year = value;
                    else if ((key.equals("ORIGINALDATE") || key.equals("ORIGINALYEAR")) && original.isEmpty()) original = value;
                    else if (key.equals("GENRE") && tags.genre.isEmpty()) tags.genre = value;
                }
                tags.year = !year.isEmpty() ? year : original;
                return;
            }
            if (last) return;
            f.seek(f.getFilePointer() + len);
        }
    }
}
