package io.github.taldav12.dopamine;

import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.WebView;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** A link shared to Dopamine (Spotify › Share › Dopamine), until the app takes it. */
    private static String sharedText;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DopamineNativePlugin.class);
        WidgetActions.takeFromIntent(getIntent());
        takeShare(getIntent());
        super.onCreate(savedInstanceState);
        // Keep the app's web part (queue, play counts) running at the same priority as the music
        // service when the app is not on screen, instead of letting Android freeze it.
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        blankScreenGuard = new BlankScreenGuard(this, webView, this::logResume);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        WidgetActions.takeFromIntent(intent);
        takeShare(intent);
        super.onNewIntent(intent);
    }

    private BlankScreenGuard blankScreenGuard;

    /** When the app left the screen, to log how long it was away. */
    private long pausedAt = 0;

    @Override
    public void onPause() {
        super.onPause();
        pausedAt = SystemClock.elapsedRealtime();
        if (blankScreenGuard != null) blankScreenGuard.onLeave();
    }

    /**
     * For finding the black screens on return: logs how long after coming back the page had
     * drawn again, in logcat (DopamineResume) and in a file that survives:
     * adb pull /sdcard/Android/data/io.github.taldav12.dopamine/files/resume-log.txt
     */
    @Override
    public void onResume() {
        super.onResume();
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        long start = SystemClock.elapsedRealtime();
        long awaySeconds = pausedAt > 0 ? (start - pausedAt) / 1000 : -1;
        // Not on a fresh start: the page is still loading then, and the window is meant to show.
        if (pausedAt > 0 && blankScreenGuard != null) blankScreenGuard.onReturn();
        webView.postVisualStateCallback(start, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long requestId) {
                if (blankScreenGuard != null) blankScreenGuard.onPageDrawn();
                long ms = SystemClock.elapsedRealtime() - start;
                logResume("away " + awaySeconds + "s  drawn after " + ms + " ms");
            }
        });
    }

    private void logResume(String text) {
        String line = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date()) + "  " + text;
        Log.i("DopamineResume", line);
        new Thread(() -> appendResumeLog(line)).start();
    }

    private synchronized void appendResumeLog(String line) {
        try {
            File dir = getExternalFilesDir(null);
            if (dir == null) return;
            File file = new File(dir, "resume-log.txt");
            List<String> lines = file.exists() ? new ArrayList<>(Files.readAllLines(file.toPath(), StandardCharsets.UTF_8)) : new ArrayList<>();
            lines.add(line);
            // The last 500 returns are plenty.
            if (lines.size() > 500) lines = new ArrayList<>(lines.subList(lines.size() - 500, lines.size()));
            Files.write(file.toPath(), lines, StandardCharsets.UTF_8);
        } catch (Exception e) {
            Log.w("DopamineResume", "Could not save: " + e.getMessage());
        }
    }

    private static void takeShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text != null && !text.trim().isEmpty()) sharedText = text;
        intent.setAction(Intent.ACTION_MAIN);
        intent.removeExtra(Intent.EXTRA_TEXT);
    }

    static synchronized String takeSharedText() {
        String t = sharedText;
        sharedText = null;
        return t;
    }
}
