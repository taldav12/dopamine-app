package io.github.taldav12.dopamine;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** A link shared to Dopamine (Spotify › Share › Dopamine), until the app takes it. */
    private static String sharedText;
    private BlankScreenGuard blankScreenGuard;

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
        EdgeToEdgePage.enable(this, webView);
        webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        blankScreenGuard = new BlankScreenGuard(this, webView);
    }

    @Override
    public void onStart() {
        super.onStart();
        if (blankScreenGuard != null) blankScreenGuard.onStart();
    }

    @Override
    public void onPause() {
        super.onPause();
        if (blankScreenGuard != null) blankScreenGuard.onPause();
    }

    @Override
    public void onStop() {
        super.onStop();
        if (blankScreenGuard != null) blankScreenGuard.onStop();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        WidgetActions.takeFromIntent(intent);
        takeShare(intent);
        super.onNewIntent(intent);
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
