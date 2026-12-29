package io.github.taldav12.dopamine;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Crossfade: when a song ends by itself, its end blends into the start of the next one. This holds
 * the setting (kept here too, for when the player starts without the app) and the sums; the
 * blending itself is in PlaybackService.
 */
final class Crossfade {
    private static final String PREFS = "dopamine_audio";
    private static final String SECONDS = "crossfadeSeconds";
    private static final String KEEP_ALBUMS = "crossfadeKeepAlbums";
    private static final int MAX_SECONDS = 12;
    /** Shorter than this isn't worth it: the songs simply follow each other. */
    static final long MIN_MS = 500;

    /** How long songs blend, 0 for off. */
    static volatile int seconds;
    /** Songs that follow each other on an album aren't blended. */
    static volatile boolean keepAlbums = true;

    private Crossfade() {}

    static void set(Context context, int newSeconds, boolean newKeepAlbums) {
        seconds = Math.max(0, Math.min(MAX_SECONDS, newSeconds));
        keepAlbums = newKeepAlbums;
        prefs(context).edit().putInt(SECONDS, seconds).putBoolean(KEEP_ALBUMS, keepAlbums).apply();
    }

    /** Reads the saved choice (when the music service starts). */
    static void load(Context context) {
        SharedPreferences p = prefs(context);
        seconds = p.getInt(SECONDS, 0);
        keepAlbums = p.getBoolean(KEEP_ALBUMS, true);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** How long two songs blend: the setting, but at most a quarter of either song. 0: not at all. */
    static long lengthMs(int seconds, long endingMs, long startingMs) {
        if (seconds <= 0 || endingMs <= 0 || startingMs <= 0) return 0;
        long length = Math.min(seconds * 1000L, Math.min(endingMs, startingMs) / 4);
        return length < MIN_MS ? 0 : length;
    }

    /**
     * How far the blend is, 0 to 1. It follows the ending song's position (`target`), but never
     * jumps: when that song stops early, the new one still comes up smoothly, just faster.
     */
    static float advance(float now, float target, long elapsedMs, long lengthMs) {
        float most = now + 3f * elapsedMs / Math.max(1, lengthMs);
        return Math.max(now, Math.min(1f, Math.min(target, most)));
    }

    /** Volumes that together stay equally loud: halfway, both songs are at 71%. */
    static float endingVolume(float progress) {
        return progress >= 1f ? 0f : (float) Math.cos(progress * Math.PI / 2);
    }

    static float startingVolume(float progress) {
        return progress >= 1f ? 1f : (float) Math.sin(progress * Math.PI / 2);
    }
}
