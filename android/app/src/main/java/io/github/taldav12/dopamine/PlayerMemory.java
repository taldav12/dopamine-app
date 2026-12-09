package io.github.taldav12.dopamine;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

/**
 * What the player remembers between runs: the songs it was playing (so Android and the car can
 * offer to carry on), and hearts tapped in the car while the app wasn't running (the app saves
 * those the next time it starts).
 */
final class PlayerMemory {
    private static final String PREFS = "dopamine_player";

    private PlayerMemory() {
    }

    static final class Saved {
        final List<String> paths;
        final int index;
        final long positionMs;

        Saved(List<String> paths, int index, long positionMs) {
            this.paths = paths;
            this.index = index;
            this.positionMs = positionMs;
        }
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void save(Context c, List<String> paths, int index, long positionMs) {
        prefs(c).edit()
            .putString("queue", new JSONArray(paths).toString())
            .putInt("index", index)
            .putLong("positionMs", Math.max(0, positionMs))
            .apply();
    }

    @Nullable
    static Saved load(Context c) {
        SharedPreferences p = prefs(c);
        try {
            JSONArray a = new JSONArray(p.getString("queue", "[]"));
            List<String> paths = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) paths.add(a.getString(i));
            int index = p.getInt("index", 0);
            if (paths.isEmpty() || index < 0 || index >= paths.size()) return null;
            return new Saved(paths, index, p.getLong("positionMs", 0));
        } catch (Exception e) {
            return null;
        }
    }

    static synchronized void addPendingLove(Context c, String path, boolean loved) {
        try {
            JSONObject o = new JSONObject(prefs(c).getString("pendingLoves", "{}"));
            o.put(path, loved);
            prefs(c).edit().putString("pendingLoves", o.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    /** The hearts waiting for the app, path → loved; taking them clears the list. */
    static synchronized JSONObject takePendingLoves(Context c) {
        JSONObject o;
        try {
            o = new JSONObject(prefs(c).getString("pendingLoves", "{}"));
        } catch (Exception e) {
            o = new JSONObject();
        }
        prefs(c).edit().remove("pendingLoves").apply();
        return o;
    }

    static List<String> keys(JSONObject o) {
        List<String> out = new ArrayList<>();
        for (Iterator<String> it = o.keys(); it.hasNext(); ) out.add(it.next());
        return out;
    }
}
