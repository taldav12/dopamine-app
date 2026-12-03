package io.github.taldav12.dopamine;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DopamineNativePlugin.class);
        WidgetActions.takeFromIntent(getIntent());
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        WidgetActions.takeFromIntent(intent);
        super.onNewIntent(intent);
    }
}
