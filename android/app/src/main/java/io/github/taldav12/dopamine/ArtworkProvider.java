package io.github.taldav12.dopamine;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;

/**
 * Covers for Android Auto's lists: the picture embedded in a song's file, as a small JPEG.
 * Android Auto runs apart from the app and loads pictures by address, so it gets them from
 * here. Only songs in the library are served, read-only.
 */
public class ArtworkProvider extends ContentProvider {
    static final String AUTHORITY = "io.github.taldav12.dopamine.artwork";
    private static final int SIZE = 320;

    /** The address of a song's cover. */
    static Uri uriFor(String path) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath("song").appendQueryParameter("p", path).build();
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Nullable
    @Override
    public ParcelFileDescriptor openFile(@NonNull Uri uri, @NonNull String mode) throws FileNotFoundException {
        String path = uri.getQueryParameter("p");
        if (getContext() == null || path == null || !mode.startsWith("r") || !CarLibrary.get(getContext()).hasPath(path)) {
            throw new FileNotFoundException("No cover");
        }
        File dir = new File(getContext().getCacheDir(), "car-art");
        File file = new File(dir, Integer.toHexString(path.hashCode()) + "-" + Long.toHexString(new File(path).lastModified()) + ".jpg");
        if (!file.exists()) {
            byte[] jpeg = ArtworkReader.read(path, SIZE);
            if (jpeg == null) throw new FileNotFoundException("No cover");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            File tmp = new File(dir, file.getName() + ".tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(jpeg);
            } catch (Exception e) {
                throw new FileNotFoundException("Could not save the cover");
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.renameTo(file);
        }
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Nullable
    @Override
    public String getType(@NonNull Uri uri) {
        return "image/jpeg";
    }

    @Nullable
    @Override
    public Cursor query(@NonNull Uri uri, @Nullable String[] projection, @Nullable String selection, @Nullable String[] selectionArgs, @Nullable String sortOrder) {
        return null;
    }

    @Nullable
    @Override
    public Uri insert(@NonNull Uri uri, @Nullable ContentValues values) {
        return null;
    }

    @Override
    public int delete(@NonNull Uri uri, @Nullable String selection, @Nullable String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(@NonNull Uri uri, @Nullable ContentValues values, @Nullable String selection, @Nullable String[] selectionArgs) {
        return 0;
    }
}
