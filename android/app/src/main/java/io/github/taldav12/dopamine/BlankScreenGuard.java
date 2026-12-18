package io.github.taldav12.dopamine;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.PixelCopy;
import android.view.View;
import android.webkit.WebView;

import java.util.function.Consumer;

/**
 * Coming back to the app sometimes showed only the empty window, until the screen was tapped:
 * the page was ready, but the WebView hadn't been drawn into the window. This looks at what is
 * really on screen after a return, and makes the WebView draw again when it is missing.
 *
 * The window's color (dopamine_window_background) is one shade off the page's own background,
 * which is how an empty window is told apart from a dark page.
 */
final class BlankScreenGuard {
    /**
     * When to look, after coming back, besides right after the page says it has drawn. The
     * screen can also go blank a moment after returning.
     */
    private static final long[] LOOK_AT_MS = {150, 400, 1000, 3000};
    /** Two or three frames: long enough for a redraw to reach the screen. */
    private static final long PAGE_DRAWN_MS = 32;
    private static final long LOOK_AGAIN_MS = 50;
    private static final int MAX_TRIES = 20;

    private final Activity activity;
    private final WebView webView;
    private final int windowColor;
    private final Consumer<String> log;
    private final Handler main = new Handler(Looper.getMainLooper());
    /** Goes up each time the app leaves or returns, so checks from an earlier return stop. */
    private int visit = 0;
    private boolean fixing = false;
    private boolean pageDrawn = false;
    private long returnedAt = 0;

    BlankScreenGuard(Activity activity, WebView webView, Consumer<String> log) {
        this.activity = activity;
        this.webView = webView;
        this.windowColor = activity.getColor(R.color.dopamine_window_background);
        this.log = log;
    }

    void onReturn() {
        int current = ++visit;
        fixing = false;
        pageDrawn = false;
        returnedAt = SystemClock.elapsedRealtime();
        webView.invalidate();
        for (long delay : LOOK_AT_MS) lookIn(delay, current);
    }

    /** The page has drawn since the return: from here on, an empty window is the bug. */
    void onPageDrawn() {
        pageDrawn = true;
        lookIn(PAGE_DRAWN_MS, visit);
    }

    private void lookIn(long delay, int current) {
        main.postDelayed(() -> {
            if (current != visit || fixing) return;
            fixing = true;
            look(current, 0, "");
        }, delay);
    }

    void onLeave() {
        visit++;
        main.removeCallbacksAndMessages(null);
        // Never leave the page hidden, whatever was going on.
        webView.setVisibility(View.VISIBLE);
    }

    private void look(int current, int tries, String lastKick) {
        int[] at = new int[2];
        webView.getLocationInWindow(at);
        int w = webView.getWidth();
        int h = webView.getHeight();
        if (w <= 0 || h <= 0) {
            fixing = false;
            return;
        }
        Bitmap shot = Bitmap.createBitmap(24, 48, Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(activity.getWindow(), new Rect(at[0], at[1], at[0] + w, at[1] + h), shot, result -> {
                if (current != visit) return;
                if (result != PixelCopy.SUCCESS || !isOnlyWindow(shot)) {
                    if (tries > 0 && result == PixelCopy.SUCCESS) {
                        log.accept("blank screen gone " + sinceReturn() + " after: " + lastKick + " (try " + tries + ")");
                    }
                    fixing = false;
                    return;
                }
                if (tries == 0) log.accept("blank screen found " + sinceReturn() + (pageDrawn ? "" : ", page not drawn yet"));
                if (tries >= MAX_TRIES) {
                    log.accept("blank screen still there " + sinceReturn() + " after " + tries + " tries");
                    fixing = false;
                    return;
                }
                String kick = kick(current, tries);
                main.postDelayed(() -> {
                    if (current == visit) look(current, tries + 1, kick);
                }, LOOK_AGAIN_MS);
            }, main);
        } catch (IllegalArgumentException e) {
            // The window has nothing to copy yet; the next look will tell.
            fixing = false;
        }
    }

    private String sinceReturn() {
        return "at " + (SystemClock.elapsedRealtime() - returnedAt) + " ms";
    }

    private boolean isOnlyWindow(Bitmap shot) {
        for (int y = 0; y < shot.getHeight(); y++) {
            for (int x = 0; x < shot.getWidth(); x++) {
                if (shot.getPixel(x, y) != windowColor) return false;
            }
        }
        return true;
    }

    /** Makes the WebView draw, harder when a plain redraw didn't help. Returns what it did. */
    private String kick(int current, int tries) {
        // A page that is still drawing only needs time, so it just gets the plain redraw.
        if (!pageDrawn || tries % 2 == 0) {
            webView.requestLayout();
            webView.invalidate();
            return "redraw";
        }
        if (tries % 6 == 5) {
            webView.onPause();
            webView.onResume();
            webView.invalidate();
            return "pause and resume";
        }
        webView.setVisibility(View.INVISIBLE);
        main.postDelayed(() -> {
            if (current == visit) webView.setVisibility(View.VISIBLE);
        }, 16);
        return "hide and show";
    }
}
