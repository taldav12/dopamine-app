package io.github.taldav12.dopamine;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DopamineNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
