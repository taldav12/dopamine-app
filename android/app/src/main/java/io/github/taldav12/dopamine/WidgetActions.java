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
    /** Followed by 0-9: jump to that tenth of the song. */
    static final String SEEK = "seek";

    private static final String EXTRA_ACTION = "dopamine_action";
    private static String pendingLaunchAction;

    static PendingIntent pending(Context c, String action) {
        Intent i = new Intent(c, WidgetActions.class);
        i.setAction("io.github.taldav12.dopamine.WIDGET_" + action);
        i.putExtra(EXTRA_ACTION, action);
        return PendingIntent.getBroadcast(c, action.hashCode(), i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /**
     * Button that opens the app and then carries out the action. Used when nothing is playing,
     * because Android doesn't let a background receiver open the app by itself.
     */
    static PendingIntent openAppWith(Context c, String action) {
        Intent i = new Intent(c, MainActivity.class);
        i.setAction("io.github.taldav12.dopamine.OPEN_" + action);
        i.putExtra(EXTRA_ACTION, action);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 100 + action.hashCode(), i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Called by MainActivity for intents created by openAppWith(). */
    static void takeFromIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra(EXTRA_ACTION);
        if (action != null) {
            pendingLaunchAction = action;
            intent.removeExtra(EXTRA_ACTION);
        }
    }

    /** Widget button: handled in the background while music is loaded, otherwise opens the app. */
    static PendingIntent button(Context c, String action) {
        // Heart and shuffle need the app; if it isn't running, the tap opens it (Android lets a
        // widget tap open the app, but not a background receiver).
        if ((LOVE.equals(action) || SHUFFLE.equals(action)) && !PlaybackService.hasAppListener()) return openAppWith(c, action);
        return PlaybackService.getInstance() != null || PlaybackService.hasAppListener() ? pending(c, action) : openAppWith(c, action);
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
        SkipTiming.log("widget tap " + action);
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
