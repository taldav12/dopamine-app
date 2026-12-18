package io.github.taldav12.dopamine;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.PixelCopy;
import android.view.View;
import android.webkit.WebView;

/**
 * Keeps the screen from being blank when coming back to the app.
 *
 * When the window returns, Android may draw the WebView before it has a picture of the page.
 * That shows the empty window for a moment, and sometimes (about 1 in 5 returns from recent
 * apps, after some 10 seconds away) the WebView was never drawn again until a tap. So:
 * - The WebView is hidden while the app is away and shown again just after the window is back,
 *   which makes it start drawing afresh. With that, it no longer gets stuck.
 * - Until the page is there, the last screen is shown behind it.
 * - If the page still isn't there after a while, the WebView is started again.
 */
final class BlankScreenGuard {
    /** Two frames, so the window has drawn once before the WebView is shown in it. */
    private static final long SHOW_AFTER_MS = 32;
    private static final long LOOK_EVERY_MS = 32;
    private static final long REPAIR_AFTER_MS = 800;
    private static final long REPAIR_EVERY_MS = 400;
    private static final long GIVE_UP_MS = 10000;

    private final Activity activity;
    private final WebView webView;
    /**
     * One shade off the page's own background, and left uncovered by the last screen in the
     * leftmost column of pixels: that column tells whether the page is on screen.
     */
    private final int windowColor;
    private final Handler main = new Handler(Looper.getMainLooper());
    /** Goes up each time the app leaves or returns, so work for an earlier return stops. */
    private int visit = 0;
    private boolean away = false;
    private boolean hadFocus = false;

    BlankScreenGuard(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        this.windowColor = activity.getColor(R.color.dopamine_window_background);
    }

    /** The app is about to leave, with the page still on screen: keep a picture of it. */
    void onPause() {
        Rect page = pageInWindow();
        if (page.isEmpty()) return;
        Bitmap picture = Bitmap.createBitmap(page.width(), page.height(), Bitmap.Config.ARGB_8888);
        copy(page, picture, copied -> {
            if (copied && !isOnlyWindow(picture)) setLastScreen(new LastScreen(picture));
        });
    }

    void onStop() {
        visit++;
        away = true;
        hadFocus = webView.hasFocus();
        webView.setVisibility(View.INVISIBLE);
    }

    void onStart() {
        if (!away) return;
        away = false;
        int current = ++visit;
        long returnedAt = SystemClock.elapsedRealtime();
        main.postDelayed(() -> {
            if (current != visit) return;
            showWebView();
            main.postDelayed(() -> look(current, returnedAt, returnedAt + REPAIR_AFTER_MS, 0), LOOK_EVERY_MS);
        }, SHOW_AFTER_MS);
    }

    private void showWebView() {
        webView.setVisibility(View.VISIBLE);
        if (hadFocus) webView.requestFocus();
    }

    private void look(int current, long returnedAt, long repairAt, int repairs) {
        if (current != visit) return;
        Rect edge = pageInWindow();
        edge.right = edge.left + 1;
        Bitmap strip = Bitmap.createBitmap(1, 64, Bitmap.Config.ARGB_8888);
        copy(edge, strip, copied -> {
            if (current != visit) return;
            long now = SystemClock.elapsedRealtime();
            if (copied && !isOnlyWindow(strip)) {
                // The page covers the last screen now, so it can go.
                setLastScreen(null);
                return;
            }
            if (now - returnedAt > GIVE_UP_MS) {
                // Never leave an old picture that looks like a working page.
                setLastScreen(null);
                return;
            }
            boolean repair = now >= repairAt;
            if (repair) {
                Log.w("Dopamine", "Page not on screen " + (now - returnedAt) + " ms after returning, starting the WebView again");
                restartWebView(current, repairs);
            }
            main.postDelayed(
                () -> look(current, returnedAt, repair ? now + REPAIR_EVERY_MS : repairAt, repair ? repairs + 1 : repairs),
                LOOK_EVERY_MS
            );
        });
    }

    private void restartWebView(int current, int repairs) {
        if (repairs % 2 == 0) {
            webView.setVisibility(View.INVISIBLE);
            main.postDelayed(() -> {
                if (current == visit) showWebView();
            }, 16);
        } else {
            webView.onPause();
            webView.onResume();
            webView.invalidate();
        }
    }

    private Rect pageInWindow() {
        int[] at = new int[2];
        webView.getLocationInWindow(at);
        return new Rect(at[0], at[1], at[0] + webView.getWidth(), at[1] + webView.getHeight());
    }

    private interface Copied {
        void done(boolean copied);
    }

    private void copy(Rect from, Bitmap to, Copied then) {
        try {
            PixelCopy.request(activity.getWindow(), from, to, result -> then.done(result == PixelCopy.SUCCESS), main);
        } catch (IllegalArgumentException e) {
            // The window has nothing to copy (yet).
            main.post(() -> then.done(false));
        }
    }

    private boolean isOnlyWindow(Bitmap picture) {
        int stepX = Math.max(1, picture.getWidth() / 24);
        int stepY = Math.max(1, picture.getHeight() / 64);
        for (int y = 0; y < picture.getHeight(); y += stepY) {
            for (int x = 0; x < picture.getWidth(); x += stepX) {
                if (picture.getPixel(x, y) != windowColor) return false;
            }
        }
        return true;
    }

    private void setLastScreen(Drawable lastScreen) {
        if (webView.getParent() instanceof View) ((View) webView.getParent()).setBackground(lastScreen);
    }

    /** The last screen, right where the page was, except for the leftmost column of pixels. */
    private final class LastScreen extends Drawable {
        private final Bitmap picture;

        LastScreen(Bitmap picture) {
            this.picture = picture;
        }

        @Override
        public void draw(Canvas canvas) {
            // Not after the phone was turned or the window resized.
            if (picture.getWidth() != webView.getWidth() || picture.getHeight() != webView.getHeight()) return;
            canvas.save();
            canvas.clipRect(webView.getLeft() + 1, webView.getTop(), webView.getRight(), webView.getBottom());
            canvas.drawBitmap(picture, webView.getLeft(), webView.getTop(), null);
            canvas.restore();
        }

        @Override
        public void setAlpha(int alpha) {}

        @Override
        public void setColorFilter(ColorFilter colorFilter) {}

        @Override
        public int getOpacity() {
            return PixelFormat.TRANSLUCENT;
        }
    }
}
