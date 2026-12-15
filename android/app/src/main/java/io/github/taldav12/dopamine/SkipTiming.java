package io.github.taldav12.dopamine;

import android.util.Log;

/**
 * Timing lines for finding where a song change spends its time. Read them with
 * `adb logcat -s DopamineSkip` (the app's side shows as "[skip]" lines under Capacitor/Console).
 */
final class SkipTiming {
    static final String TAG = "DopamineSkip";

    private SkipTiming() {
    }

    static void log(String what) {
        Log.i(TAG, what + " t=" + System.currentTimeMillis());
    }
}
