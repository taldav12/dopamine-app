package io.github.taldav12.dopamine;

import android.content.ContentResolver;
import android.content.Context;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Finds and reads the lyrics file (.lrc) next to a song: "Song.mp3" → "Song.lrc".
 *
 * Since Android 10 an app that may read music can't simply open other files in the Music
 * folder, so this tries, in turn: the file itself (older phones), the phone's file index, and
 * folders the user let the app read (see {@link #EXTERNAL_STORAGE}, granted once in the app).
 */
final class LyricsFiles {
    static final String EXTERNAL_STORAGE = "com.android.externalstorage.documents";
    private static final int MAX_BYTES = 1024 * 1024;

    static final class Result {
        String text;
        /** No folder the app may read holds this song: there may be a lyrics file it can't see. */
        boolean needsAccess;
    }

    private LyricsFiles() {}

    static Result read(Context context, String songPath) {
        Result result = new Result();
        if (songPath == null || songPath.isEmpty()) return result;
        List<String> candidates = candidates(songPath);

        for (String c : candidates) {
            byte[] bytes = readFile(new File(c));
            if (bytes != null) {
                result.text = decode(bytes);
                return result;
            }
        }

        ContentResolver resolver = context.getContentResolver();
        for (String c : candidates) {
            byte[] bytes = readFromMediaStore(resolver, c);
            if (bytes != null) {
                result.text = decode(bytes);
                return result;
            }
        }

        boolean covered = false;
        for (UriPermission permission : resolver.getPersistedUriPermissions()) {
            if (!permission.isReadPermission()) continue;
            Uri tree = permission.getUri();
            for (String c : candidates) {
                String documentId = documentIdIn(tree, c);
                if (documentId == null) continue;
                covered = true;
                byte[] bytes = readUri(resolver, DocumentsContract.buildDocumentUriUsingTree(tree, documentId));
                if (bytes != null) {
                    result.text = decode(bytes);
                    return result;
                }
            }
        }

        // Before Android 10 the file itself was tried above, so a missing file really is missing.
        result.needsAccess = !covered && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
        return result;
    }

    /** "Music" or "SD card › Music": the folders the app may read, for Settings. */
    static List<String> grantedFolders(Context context) {
        List<String> folders = new ArrayList<>();
        for (UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) {
            String root = rootPath(permission.getUri());
            if (permission.isReadPermission() && root != null) folders.add(root);
        }
        return folders;
    }

    static void forgetFolders(Context context) {
        ContentResolver resolver = context.getContentResolver();
        for (UriPermission permission : resolver.getPersistedUriPermissions()) {
            if (rootPath(permission.getUri()) == null) continue;
            try {
                resolver.releasePersistableUriPermission(permission.getUri(), android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException ignored) {
                // Already gone.
            }
        }
    }

    /** Where the folder picker opens: the phone's Music folder. */
    static Uri musicFolderUri() {
        return DocumentsContract.buildDocumentUri(EXTERNAL_STORAGE, "primary:" + Environment.DIRECTORY_MUSIC);
    }

    private static List<String> candidates(String songPath) {
        int slash = songPath.lastIndexOf('/');
        int dot = songPath.lastIndexOf('.');
        String base = dot > slash ? songPath.substring(0, dot) : songPath;
        List<String> list = new ArrayList<>();
        list.add(base + ".lrc");
        list.add(base + ".LRC");
        list.add(base + ".Lrc");
        return list;
    }

    private static byte[] readFile(File file) {
        try {
            if (!file.isFile() || !file.canRead() || file.length() > MAX_BYTES) return null;
            try (InputStream in = new FileInputStream(file)) {
                return readAll(in);
            }
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] readFromMediaStore(ContentResolver resolver, String path) {
        Uri files = MediaStore.Files.getContentUri("external");
        try (Cursor c = resolver.query(files, new String[] { MediaStore.Files.FileColumns._ID }, MediaStore.Files.FileColumns.DATA + " = ?", new String[] { path }, null)) {
            if (c == null || !c.moveToFirst()) return null;
            return readUri(resolver, Uri.withAppendedPath(files, String.valueOf(c.getLong(0))));
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] readUri(ContentResolver resolver, Uri uri) {
        try (InputStream in = resolver.openInputStream(uri)) {
            return in == null ? null : readAll(in);
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] readAll(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16 * 1024];
        int n;
        while ((n = in.read(buffer)) > 0) {
            out.write(buffer, 0, n);
            if (out.size() > MAX_BYTES) return null;
        }
        return out.toByteArray();
    }

    /** The folder a granted tree stands for, as a path: "/storage/emulated/0/Music". */
    private static String rootPath(Uri tree) {
        if (!EXTERNAL_STORAGE.equals(tree.getAuthority())) return null;
        String treeId;
        try {
            treeId = DocumentsContract.getTreeDocumentId(tree);
        } catch (IllegalArgumentException e) {
            return null;
        }
        int colon = treeId.indexOf(':');
        if (colon < 0) return null;
        String volume = treeId.substring(0, colon);
        String relative = treeId.substring(colon + 1);
        String volumePath = "primary".equalsIgnoreCase(volume) ? Environment.getExternalStorageDirectory().getAbsolutePath() : "/storage/" + volume;
        return relative.isEmpty() ? volumePath : volumePath + "/" + relative;
    }

    /** The document id of `path` inside a granted tree, or null when the tree doesn't hold it. */
    private static String documentIdIn(Uri tree, String path) {
        String root = rootPath(tree);
        if (root == null || !path.startsWith(root + "/")) return null;
        String treeId = DocumentsContract.getTreeDocumentId(tree);
        String volume = treeId.substring(0, treeId.indexOf(':'));
        String volumePath = "primary".equalsIgnoreCase(volume) ? Environment.getExternalStorageDirectory().getAbsolutePath() : "/storage/" + volume;
        return volume + ":" + path.substring(volumePath.length() + 1);
    }

    /**
     * Lyrics files are mostly UTF-8, but older ones use the phone language's own code page
     * (Hebrew, Russian, Chinese and so on), so that's what is tried when the bytes aren't UTF-8.
     */
    static String decode(byte[] bytes) {
        if (bytes.length >= 3 && (bytes[0] & 0xff) == 0xef && (bytes[1] & 0xff) == 0xbb && (bytes[2] & 0xff) == 0xbf) {
            return new String(bytes, 3, bytes.length - 3, StandardCharsets.UTF_8);
        }
        if (bytes.length >= 2 && (bytes[0] & 0xff) == 0xff && (bytes[1] & 0xff) == 0xfe) {
            return new String(bytes, 2, bytes.length - 2, StandardCharsets.UTF_16LE);
        }
        if (bytes.length >= 2 && (bytes[0] & 0xff) == 0xfe && (bytes[1] & 0xff) == 0xff) {
            return new String(bytes, 2, bytes.length - 2, StandardCharsets.UTF_16BE);
        }
        try {
            return StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes))
                .toString();
        } catch (CharacterCodingException e) {
            return new String(bytes, localCodePage());
        }
    }

    private static Charset localCodePage() {
        String name;
        switch (Locale.getDefault().getLanguage()) {
            case "iw":
            case "he":
                name = "windows-1255";
                break;
            case "ru":
            case "uk":
            case "bg":
            case "be":
            case "sr":
                name = "windows-1251";
                break;
            case "el":
                name = "windows-1253";
                break;
            case "tr":
                name = "windows-1254";
                break;
            case "ar":
            case "fa":
                name = "windows-1256";
                break;
            case "pl":
            case "cs":
            case "sk":
            case "hu":
            case "ro":
            case "hr":
                name = "windows-1250";
                break;
            case "zh":
                name = "GBK";
                break;
            case "ja":
                name = "Shift_JIS";
                break;
            case "ko":
                name = "EUC-KR";
                break;
            default:
                name = "windows-1252";
        }
        try {
            return Charset.forName(name);
        } catch (Exception e) {
            return StandardCharsets.ISO_8859_1;
        }
    }
}
