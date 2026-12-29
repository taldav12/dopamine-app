package io.github.taldav12.dopamine;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.session.MediaConstants;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The library as Android Auto shows it: tabs, lists (albums, artists, playlists, genres) and
 * songs. The app sends it (see car-library.ts) and it's kept in a file, so the car can browse
 * and play even when the app isn't running.
 *
 * Ids the car sees:
 *   root                  the tabs
 *   tab:recent            a tab
 *   list:a12              an album, artist, playlist or genre
 *   shuffle:a12           "Shuffle" at the top of a list (shuffle:all plays everything)
 *   song:a12:3            the 4th song of a list: plays the list from there
 * The player itself gets the songs with their file path as the id, like everywhere else.
 */
final class CarLibrary {
    static final String ROOT = "root";
    private static final String FILE = "car-library.json";
    private static final int MAX_SHUFFLE = 2000;

    private static CarLibrary cached;
    private static long cachedStamp = -1;

    static final class CarList {
        String id;
        String title;
        String subtitle;
        String kind;
        int[] tracks;
        String[] albums;
    }

    static final class Tab {
        String id;
        String title;
        String[] items;
    }

    private String[] paths = new String[0];
    private String[] titles = new String[0];
    private String[] artists = new String[0];
    private String[] albums = new String[0];
    private long[] durations = new long[0];
    private String[] albumIds = new String[0];
    private final Map<String, CarList> lists = new HashMap<>();
    private final List<Tab> tabs = new ArrayList<>();
    private final Map<String, Integer> indexByPath = new HashMap<>();
    private final Set<Integer> loved = new HashSet<>();

    // ---- Loading and saving ----

    /** The library the app sent last (empty before the first time). Cheap to call: it's cached. */
    static synchronized CarLibrary get(Context c) {
        File f = new File(c.getFilesDir(), FILE);
        long stamp = f.exists() ? f.lastModified() ^ f.length() : 0;
        if (cached == null || stamp != cachedStamp) {
            cached = load(f);
            cachedStamp = stamp;
        }
        return cached;
    }

    /** From the app (on a background thread). */
    static void save(Context c, String json) throws Exception {
        File dir = c.getFilesDir();
        File tmp = new File(dir, FILE + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
        }
        File f = new File(dir, FILE);
        if (!tmp.renameTo(f)) throw new IllegalStateException("Could not save the car library");
        synchronized (CarLibrary.class) {
            cached = null;
        }
    }

    private static CarLibrary load(File f) {
        CarLibrary lib = new CarLibrary();
        if (!f.exists()) return lib;
        try {
            JSONObject o = new JSONObject(readText(f));
            JSONArray t = o.getJSONArray("tracks");
            int n = t.length();
            lib.paths = new String[n];
            lib.titles = new String[n];
            lib.artists = new String[n];
            lib.albums = new String[n];
            lib.durations = new long[n];
            lib.albumIds = new String[n];
            for (int i = 0; i < n; i++) {
                JSONArray s = t.getJSONArray(i);
                lib.paths[i] = s.optString(0, "");
                lib.titles[i] = s.optString(1, "");
                lib.artists[i] = s.optString(2, "");
                lib.albums[i] = s.optString(3, "");
                lib.durations[i] = s.optLong(4, 0);
                lib.albumIds[i] = s.optString(5, "");
                lib.indexByPath.put(lib.paths[i], i);
            }
            JSONArray ls = o.getJSONArray("lists");
            for (int i = 0; i < ls.length(); i++) {
                JSONObject l = ls.getJSONObject(i);
                CarList list = new CarList();
                list.id = l.getString("id");
                list.title = l.optString("title", "");
                list.subtitle = l.optString("subtitle", "");
                list.kind = l.optString("kind", "playlist");
                list.tracks = ints(l.optJSONArray("tracks"), n);
                list.albums = strings(l.optJSONArray("albums"));
                lib.lists.put(list.id, list);
            }
            JSONArray ts = o.getJSONArray("tabs");
            for (int i = 0; i < ts.length(); i++) {
                JSONObject tab = ts.getJSONObject(i);
                Tab x = new Tab();
                x.id = tab.getString("id");
                x.title = tab.optString("title", x.id);
                x.items = strings(tab.optJSONArray("items"));
                lib.tabs.add(x);
            }
            CarList fav = lib.lists.get("fav");
            if (fav != null) for (int i : fav.tracks) lib.loved.add(i);
        } catch (Exception e) {
            Log.w("DopamineCar", "Could not read the car library", e);
            return new CarLibrary();
        }
        return lib;
    }

    private static String readText(File f) throws java.io.IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream((int) Math.min(f.length(), Integer.MAX_VALUE));
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) bytes.write(buf, 0, n);
        }
        return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
    }

    private static int[] ints(@Nullable JSONArray a, int max) {
        if (a == null) return new int[0];
        int[] out = new int[a.length()];
        int k = 0;
        for (int i = 0; i < a.length(); i++) {
            int v = a.optInt(i, -1);
            if (v >= 0 && v < max) out[k++] = v;
        }
        return k == out.length ? out : java.util.Arrays.copyOf(out, k);
    }

    private static String[] strings(@Nullable JSONArray a) {
        if (a == null) return new String[0];
        String[] out = new String[a.length()];
        for (int i = 0; i < a.length(); i++) out[i] = a.optString(i, "");
        return out;
    }

    boolean isEmpty() {
        return paths.length == 0;
    }

    boolean hasPath(String path) {
        return indexByPath.containsKey(path);
    }

    // ---- Browsing ----

    MediaItem root() {
        return browsable(ROOT, "Dopamine", null, null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED, null);
    }

    /** The children of a browsable item, or null when there's no such item. */
    @Nullable
    List<MediaItem> children(String parentId) {
        List<MediaItem> out = new ArrayList<>();
        if (ROOT.equals(parentId)) {
            for (Tab t : tabs) out.add(tabItem(t));
            return out;
        }
        if (parentId.startsWith("tab:")) {
            Tab tab = tab(parentId.substring(4));
            if (tab == null) return null;
            for (String id : tab.items) {
                MediaItem item = itemFor(id);
                if (item != null) out.add(item);
            }
            return out;
        }
        if (parentId.startsWith("list:")) {
            CarList list = lists.get(parentId.substring(5));
            if (list == null) return null;
            if (list.tracks.length > 1) out.add(shuffleItem(list, "Shuffle"));
            if ("artist".equals(list.kind) && list.albums.length > 0) {
                // An artist: their albums.
                for (String albumId : list.albums) {
                    CarList album = lists.get(albumId);
                    if (album != null) out.add(listItem(album));
                }
                return out;
            }
            for (int pos = 0; pos < list.tracks.length; pos++) out.add(songItem(list, pos));
            return out;
        }
        return null;
    }

    /** Any item by its id (the car asks for single items now and then). */
    @Nullable
    MediaItem itemFor(String id) {
        if (ROOT.equals(id)) return root();
        if (id.startsWith("tab:")) {
            Tab tab = tab(id.substring(4));
            return tab == null ? null : tabItem(tab);
        }
        if (id.startsWith("list:")) {
            CarList list = lists.get(id.substring(5));
            return list == null ? null : listItem(list);
        }
        if (id.startsWith("shuffle:")) {
            CarList list = lists.get(id.substring(8));
            return list == null ? null : shuffleItem(list, "all".equals(list.id) ? "Shuffle all" : "Shuffle");
        }
        if (id.startsWith("song:")) {
            int colon = id.lastIndexOf(':');
            CarList list = lists.get(id.substring(5, colon));
            int pos = parseInt(id.substring(colon + 1));
            return list == null || pos < 0 || pos >= list.tracks.length ? null : songItem(list, pos);
        }
        // Tab entries name lists by their id alone.
        CarList list = lists.get(id);
        return list == null ? null : listItem(list);
    }

    @Nullable
    private Tab tab(String id) {
        for (Tab t : tabs) if (t.id.equals(id)) return t;
        return null;
    }

    private MediaItem tabItem(Tab t) {
        boolean grid = "albums".equals(t.id) || "artists".equals(t.id) || "recent".equals(t.id);
        Bundle style = new Bundle();
        style.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE,
            grid ? MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM : MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM);
        style.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM);
        int type;
        switch (t.id) {
            case "albums":
                type = MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS;
                break;
            case "artists":
                type = MediaMetadata.MEDIA_TYPE_FOLDER_ARTISTS;
                break;
            case "genres":
                type = MediaMetadata.MEDIA_TYPE_FOLDER_GENRES;
                break;
            case "playlists":
                type = MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS;
                break;
            default:
                type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED;
        }
        return browsable("tab:" + t.id, t.title, null, null, type, style);
    }

    private MediaItem listItem(CarList list) {
        int type;
        switch (list.kind) {
            case "album":
                type = MediaMetadata.MEDIA_TYPE_ALBUM;
                break;
            case "artist":
                type = MediaMetadata.MEDIA_TYPE_ARTIST;
                break;
            case "genre":
                type = MediaMetadata.MEDIA_TYPE_GENRE;
                break;
            default:
                type = MediaMetadata.MEDIA_TYPE_PLAYLIST;
        }
        Bundle style = null;
        if ("artist".equals(list.kind)) {
            // An artist's albums show as covers.
            style = new Bundle();
            style.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM);
        }
        Uri art = list.tracks.length > 0 ? ArtworkProvider.uriFor(paths[list.tracks[0]]) : null;
        return browsable("list:" + list.id, list.title, list.subtitle, art, type, style);
    }

    private MediaItem shuffleItem(CarList list, String title) {
        MediaMetadata md = new MediaMetadata.Builder()
            .setTitle(title)
            .setSubtitle(list.tracks.length == 1 ? "1 song" : list.tracks.length + " songs")
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_PLAYLIST)
            .build();
        return new MediaItem.Builder().setMediaId("shuffle:" + list.id).setMediaMetadata(md).build();
    }

    private MediaItem songItem(CarList list, int pos) {
        int i = list.tracks[pos];
        MediaMetadata md = new MediaMetadata.Builder()
            .setTitle(titles[i])
            .setArtist(artists[i])
            .setAlbumTitle(albums[i])
            .setSubtitle(artists[i])
            .setDurationMs(durations[i] > 0 ? durations[i] : null)
            .setArtworkUri(ArtworkProvider.uriFor(paths[i]))
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .build();
        return new MediaItem.Builder().setMediaId("song:" + list.id + ":" + pos).setMediaMetadata(md).build();
    }

    private static MediaItem browsable(String id, String title, @Nullable String subtitle, @Nullable Uri art, int type, @Nullable Bundle extras) {
        MediaMetadata.Builder md = new MediaMetadata.Builder()
            .setTitle(title)
            .setSubtitle(subtitle)
            .setArtworkUri(art)
            .setIsBrowsable(true)
            .setIsPlayable(false)
            .setMediaType(type);
        if (extras != null) md.setExtras(extras);
        return new MediaItem.Builder().setMediaId(id).setMediaMetadata(md.build()).build();
    }

    private static int parseInt(String s) {
        try {
            return Integer.parseInt(s);
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    // ---- Playing ----

    /** Songs to play and where to start. */
    static final class Playable {
        final List<MediaItem> items;
        final int startIndex;

        Playable(List<MediaItem> items, int startIndex) {
            this.items = items;
            this.startIndex = startIndex;
        }
    }

    /** What playing the item with this id means: a whole list, from one of its songs. */
    @Nullable
    Playable resolve(String id) {
        if (id.startsWith("shuffle:")) {
            CarList list = lists.get(id.substring(8));
            if (list == null || list.tracks.length == 0) return null;
            List<Integer> order = new ArrayList<>();
            for (int i : list.tracks) order.add(i);
            Collections.shuffle(order);
            if (order.size() > MAX_SHUFFLE) order = order.subList(0, MAX_SHUFFLE);
            List<MediaItem> items = new ArrayList<>();
            for (int i : order) items.add(playerItem(i));
            return new Playable(items, 0);
        }
        if (id.startsWith("song:")) {
            int colon = id.lastIndexOf(':');
            CarList list = lists.get(id.substring(5, colon));
            int pos = parseInt(id.substring(colon + 1));
            if (list == null || pos < 0 || pos >= list.tracks.length) return null;
            return playList(list, pos);
        }
        if (id.startsWith("list:")) {
            CarList list = lists.get(id.substring(5));
            return list == null || list.tracks.length == 0 ? null : playList(list, 0);
        }
        // A song by its path: play it within its album.
        Integer i = indexByPath.get(id);
        return i == null ? null : playSong(i);
    }

    private Playable playList(CarList list, int start) {
        List<MediaItem> items = new ArrayList<>();
        for (int i : list.tracks) items.add(playerItem(i));
        return new Playable(items, start);
    }

    private Playable playSong(int i) {
        CarList album = lists.get(albumIds[i]);
        if (album != null) {
            for (int pos = 0; pos < album.tracks.length; pos++) {
                if (album.tracks[pos] == i) return playList(album, pos);
            }
        }
        List<MediaItem> one = new ArrayList<>();
        one.add(playerItem(i));
        return new Playable(one, 0);
    }

    /** A song for the player: its file path as the id, like the songs the app hands over. */
    MediaItem playerItem(int i) {
        Bundle extras = new Bundle();
        extras.putBoolean("loved", loved.contains(i));
        MediaMetadata md = new MediaMetadata.Builder()
            .setTitle(titles[i])
            .setArtist(artists[i])
            .setAlbumTitle(albums[i])
            .setArtworkUri(ArtworkProvider.uriFor(paths[i]))
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .setExtras(extras)
            .build();
        return new MediaItem.Builder()
            .setMediaId(paths[i])
            .setUri(Uri.fromFile(new File(paths[i])))
            .setMediaMetadata(md)
            .build();
    }

    /** Whether the second song comes right after the first on their album. */
    boolean followsOnAlbum(String path, String nextPath) {
        Integer a = indexByPath.get(path);
        Integer b = indexByPath.get(nextPath);
        if (a == null || b == null || albums[a].isEmpty() || !albumIds[a].equals(albumIds[b])) return false;
        CarList album = lists.get(albumIds[a]);
        if (album == null) return false;
        for (int pos = 0; pos + 1 < album.tracks.length; pos++) {
            if (album.tracks[pos] == a) return album.tracks[pos + 1] == b;
        }
        return false;
    }

    /** A song for the player by path; songs the library doesn't know get their file name as the title. */
    MediaItem playerItem(String path) {
        Integer i = indexByPath.get(path);
        if (i != null) return playerItem(i);
        String name = new File(path).getName();
        int dot = name.lastIndexOf('.');
        MediaMetadata md = new MediaMetadata.Builder().setTitle(dot > 0 ? name.substring(0, dot) : name).build();
        return new MediaItem.Builder().setMediaId(path).setUri(Uri.fromFile(new File(path))).setMediaMetadata(md).build();
    }

    // ---- Searching ----

    /** "Play …" by voice: the best match, or everything shuffled when nothing was named. */
    @Nullable
    Playable resolveSearch(String query) {
        String q = normalize(query);
        if (q.isEmpty()) return resolve("shuffle:all");
        String[] words = q.split(" ");
        // A list named exactly that first (albums before artists, playlists and genres)...
        for (String kind : new String[] { "album", "artist", "playlist", "genre" }) {
            for (CarList list : lists.values()) {
                if (kind.equals(list.kind) && normalize(list.title).equals(q) && list.tracks.length > 0) return playList(list, 0);
            }
        }
        // ...then a song with that title, then anything containing all the words.
        for (int i = 0; i < paths.length; i++) if (normalize(titles[i]).equals(q)) return playSong(i);
        for (String kind : new String[] { "album", "artist", "playlist", "genre" }) {
            for (CarList list : lists.values()) {
                if (kind.equals(list.kind) && containsAll(normalize(list.title + " " + list.subtitle), words) && list.tracks.length > 0) {
                    return playList(list, 0);
                }
            }
        }
        for (int i = 0; i < paths.length; i++) {
            if (containsAll(normalize(titles[i] + " " + artists[i] + " " + albums[i]), words)) return playSong(i);
        }
        return null;
    }

    /** Search from the car screen: matching albums, artists and playlists, then songs. */
    List<MediaItem> search(String query) {
        List<MediaItem> out = new ArrayList<>();
        String q = normalize(query);
        if (q.isEmpty()) return out;
        String[] words = q.split(" ");
        int found = 0;
        for (String kind : new String[] { "artist", "album", "playlist", "genre" }) {
            for (CarList list : lists.values()) {
                if (found >= 20) break;
                if (kind.equals(list.kind) && containsAll(normalize(list.title), words)) {
                    out.add(listItem(list));
                    found++;
                }
            }
        }
        int songs = 0;
        for (int i = 0; i < paths.length && songs < 50; i++) {
            if (!containsAll(normalize(titles[i] + " " + artists[i] + " " + albums[i]), words)) continue;
            CarList album = lists.get(albumIds[i]);
            int pos = -1;
            if (album != null) {
                for (int k = 0; k < album.tracks.length; k++) if (album.tracks[k] == i) pos = k;
            }
            CarList all = lists.get("all");
            if (pos >= 0) out.add(songItem(album, pos));
            else if (all != null && i < all.tracks.length) out.add(songItem(all, i));
            else continue;
            songs++;
        }
        return out;
    }

    private static boolean containsAll(String text, String[] words) {
        for (String w : words) if (!text.contains(w)) return false;
        return true;
    }

    /** Lower case, no accents or punctuation, single spaces: "Beyoncé!" and "beyonce" match. */
    static String normalize(String s) {
        String n = Normalizer.normalize(s == null ? "" : s, Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
        return n.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }
}
