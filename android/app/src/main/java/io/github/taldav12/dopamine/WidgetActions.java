package io.github.taldav12.dopamine;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Handles taps on widget buttons. */
public class WidgetActions extends BroadcastReceiver {
    static final String PLAY_PAUSE = "playPause";
    static final String NEXT = "next";
    static final String PREVIOUS = "previous";
    static final String LOVE = "toggleLove";
    static final String SHUFFLE = "toggleShuffle";
    static final String OPEN = "open";

    private static final String EXTRA_ACTION = "dopamine_action";
    private static String pendingLaunchAction;

    static PendingIntent pending(Context c, String action) {
        Intent i = new Intent(c, WidgetActions.class);
        i.setAction("io.github.taldav12.dopamine.WIDGET_" + action);
        i.putExtra(EXTRA_ACTION, action);
        return PendingIntent.getBroadcast(c, action.hashCode(), i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static PendingIntent openApp(Context c) {
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Opens the app and remembers what the user tapped, so the app can carry it out once loaded. */
    static void launchApp(Context c, String action) {
        pendingLaunchAction = action;
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        c.startActivity(i);
    }

    static String takePendingLaunchAction() {
        String a = pendingLaunchAction;
        pendingLaunchAction = null;
        return a;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getStringExtra(EXTRA_ACTION);
        if (action == null) return;
        PlaybackService service = PlaybackService.getInstance();
        if (service != null) {
            service.handleWidgetAction(action);
        } else if (PlaybackService.hasAppListener() && !PLAY_PAUSE.equals(action)) {
            PlaybackService.sendButton(action);
        } else if (PlaybackService.hasAppListener()) {
            PlaybackService.sendButton(PLAY_PAUSE);
        } else {
            // Nothing is running: open the app and continue the last song from there.
            launchApp(context, action);
        }
    }
}
