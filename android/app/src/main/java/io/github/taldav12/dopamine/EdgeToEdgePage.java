package io.github.taldav12.dopamine;

import android.app.Activity;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.view.View;
import android.webkit.WebView;

import androidx.activity.ComponentActivity;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import java.util.Locale;

/**
 * Lets the page fill the whole screen, so its colors run on behind the clock and the
 * navigation buttons. Android 15 always does this; older versions have to be asked.
 *
 * The page keeps its buttons clear of the system bars with env(safe-area-inset-*). Capacitor
 * only passes those on from WebView 140; before that it shrinks the page instead, which leaves
 * a gray strip. For those WebViews the sizes are handed to the page as --safe-area-inset-*.
 */
final class EdgeToEdgePage {
    /** Same limit as in Capacitor's SystemBars plugin. */
    private static final int WEBVIEW_WITH_SAFE_AREAS = 140;
    private static final int BARS = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();

    private EdgeToEdgePage() {}

    /** Call after Capacitor has started: this replaces its listener on an older WebView. */
    static void enable(ComponentActivity activity, WebView webView) {
        SystemBarStyle seeThrough = SystemBarStyle.dark(Color.TRANSPARENT);
        EdgeToEdge.enable(activity, seeThrough, seeThrough);
        if (webViewVersion() >= WEBVIEW_WITH_SAFE_AREAS) return;

        View window = activity.getWindow().getDecorView();
        // Runs again each time a page has loaded, because Capacitor asks for the insets then.
        ViewCompat.setOnApplyWindowInsetsListener(window, (view, insets) -> {
            Insets bars = insets.getInsets(BARS);
            int keyboard = insets.isVisible(WindowInsetsCompat.Type.ime()) ? insets.getInsets(WindowInsetsCompat.Type.ime()).bottom : 0;
            view.setPadding(0, 0, 0, keyboard);
            tellPage(activity, webView, Insets.of(bars.left, bars.top, bars.right, Math.max(0, bars.bottom - keyboard)));
            // Zero, not consumed: see https://issues.chromium.org/issues/461332423
            return new WindowInsetsCompat.Builder(insets).setInsets(BARS, Insets.NONE).build();
        });
        ViewCompat.requestApplyInsets(window);
    }

    private static void tellPage(Activity activity, WebView webView, Insets bars) {
        float density = activity.getResources().getDisplayMetrics().density;
        String script = String.format(
            Locale.US,
            "(s => { s.setProperty('--safe-area-inset-top', '%.2fpx'); s.setProperty('--safe-area-inset-right', '%.2fpx');"
                + " s.setProperty('--safe-area-inset-bottom', '%.2fpx'); s.setProperty('--safe-area-inset-left', '%.2fpx'); })"
                + "(document.documentElement.style)",
            bars.top / density,
            bars.right / density,
            bars.bottom / density,
            bars.left / density
        );
        webView.post(() -> webView.evaluateJavascript(script, null));
    }

    private static int webViewVersion() {
        PackageInfo info = WebView.getCurrentWebViewPackage();
        if (info == null || info.versionName == null) return 0;
        try {
            return Integer.parseInt(info.versionName.split("\\.")[0]);
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
