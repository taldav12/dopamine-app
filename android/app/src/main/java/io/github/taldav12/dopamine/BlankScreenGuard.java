package io.github.taldav12.dopamine;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Handler;
import android.os.Looper;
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
    /** When to look, after coming back. The screen can also go blank a moment after returning. */
    private static final long[] LOOK_AT_MS = {300, 1000, 3000};
    private static final long LOOK_AGAIN_MS = 250;
    private static final int MAX_TRIES = 9;

    private final Activity activity;
    private final WebView webView;
    private final int windowColor;
    private final Consumer<String> log;
    private final Handler main = new Handler(Looper.getMainLooper());
    /** Goes up each time the app leaves or returns, so checks from an earlier return stop. */
    private int visit = 0;
    private boolean fixing = false;

    BlankScreenGuard(Activity activity, WebView webView, Consumer<String> log) {
        this.activity = activity;
        this.webView = webView;
        this.windowColor = activity.getColor(R.color.dopamine_window_background);
        this.log = log;
    }

    void onReturn() {
        int current = ++visit;
        fixing = false;
        webView.invalidate();
        for (long delay : LOOK_AT_MS) {
            main.postDelayed(() -> {
                if (current == visit && !fixing) look(current, 0);
            }, delay);
        }
    }

    void onLeave() {
        visit++;
        main.removeCallbacksAndMessages(null);
        // Never leave the page hidden, whatever was going on.
        webView.setVisibility(View.VISIBLE);
    }

    private void look(int current, int tries) {
        int[] at = new int[2];
        webView.getLocationInWindow(at);
        int w = webView.getWidth();
        int h = webView.getHeight();
        if (w <= 0 || h <= 0) return;
        Bitmap shot = Bitmap.createBitmap(24, 48, Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(activity.getWindow(), new Rect(at[0], at[1], at[0] + w, at[1] + h), shot, result -> {
                if (current != visit || result != PixelCopy.SUCCESS) return;
                boolean blank = isOnlyWindow(shot);
                if (!blank) {
                    if (tries > 0) log.accept("blank screen fixed by: " + kickName(tries - 1) + " (try " + tries + ")");
                    fixing = false;
                    return;
                }
                if (tries == 0) log.accept("blank screen found");
                if (tries >= MAX_TRIES) {
                    log.accept("blank screen still there after " + tries + " tries");
                    fixing = false;
                    return;
                }
                fixing = true;
                kick(current, tries);
                main.postDelayed(() -> {
                    if (current == visit) look(current, tries + 1);
                }, LOOK_AGAIN_MS);
            }, main);
        } catch (IllegalArgumentException e) {
            // The window has nothing to copy yet; the next look will tell.
            fixing = false;
        }
    }

    private boolean isOnlyWindow(Bitmap shot) {
        for (int y = 0; y < shot.getHeight(); y++) {
            for (int x = 0; x < shot.getWidth(); x++) {
                if (shot.getPixel(x, y) != windowColor) return false;
            }
        }
        return true;
    }

    private static String kickName(int tries) {
        return tries % 3 == 0 ? "redraw" : tries % 3 == 1 ? "hide and show" : "pause and resume";
    }

    /** From the gentlest way to make the WebView draw to the strongest. */
    private void kick(int current, int tries) {
        switch (tries % 3) {
            case 0:
                webView.requestLayout();
                webView.invalidate();
                break;
            case 1:
                webView.setVisibility(View.INVISIBLE);
                main.postDelayed(() -> {
                    if (current == visit) webView.setVisibility(View.VISIBLE);
                }, 32);
                break;
            default:
                webView.onPause();
                webView.onResume();
                webView.invalidate();
        }
    }
}
