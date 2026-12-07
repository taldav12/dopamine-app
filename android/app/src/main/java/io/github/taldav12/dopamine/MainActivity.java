package io.github.taldav12.dopamine;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DopamineNativePlugin.class);
        WidgetActions.takeFromIntent(getIntent());
        super.onCreate(savedInstanceState);
        // Keep the app's web part (queue, play counts) running at the same priority as the music
        // service when the app is not on screen, instead of letting Android freeze it.
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        WidgetActions.takeFromIntent(intent);
        super.onNewIntent(intent);
    }
}
