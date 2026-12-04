package io.github.taldav12.dopamine;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.widget.RemoteViews;

import java.util.Locale;

/** Draws the home screen widgets from WidgetState. */
final class WidgetUpdater {
    private static final int ACCENT = 0xFF3B9BEA;
    private static final int ICON = 0xFFBBBBBB;
    private static final int[] SEEK_ZONES = {
        R.id.w_seek0, R.id.w_seek1, R.id.w_seek2, R.id.w_seek3, R.id.w_seek4,
        R.id.w_seek5, R.id.w_seek6, R.id.w_seek7, R.id.w_seek8, R.id.w_seek9,
    };

    private WidgetUpdater() {
    }

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, SmallWidgetProvider.class))) updateSmall(c, m, id);
        for (int id : m.getAppWidgetIds(new ComponentName(c, PlayerWidgetProvider.class))) updatePlayer(c, m, id);
    }

    static boolean hasPlayerWidgets(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        return m.getAppWidgetIds(new ComponentName(c, PlayerWidgetProvider.class)).length > 0;
    }

    private static void common(Context c, RemoteViews v, WidgetState s, Bitmap art) {
        boolean empty = s.title == null || s.title.isEmpty();
        v.setTextViewText(R.id.w_title, empty ? c.getString(R.string.widget_nothing_playing) : s.title);
        v.setTextViewText(R.id.w_artist, empty ? "" : s.artist);
        if (art != null) v.setImageViewBitmap(R.id.w_art, art);
        else v.setImageViewResource(R.id.w_art, R.drawable.ic_w_music);
        v.setImageViewResource(R.id.w_play, s.isPlaying ? R.drawable.ic_w_pause : R.drawable.ic_w_play);
        v.setOnClickPendingIntent(R.id.w_play, WidgetActions.button(c, WidgetActions.PLAY_PAUSE));
        v.setOnClickPendingIntent(R.id.w_art, WidgetActions.openApp(c));
        v.setOnClickPendingIntent(R.id.w_title, WidgetActions.openApp(c));
    }

    static void updateSmall(Context c, AppWidgetManager m, int id) {
        WidgetState s = WidgetState.load(c);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_small);
        common(c, v, s, s.hasArt ? WidgetState.loadArt(c) : null);
        v.setOnClickPendingIntent(R.id.w_root, WidgetActions.openApp(c));
        m.updateAppWidget(id, v);
    }

    static void updatePlayer(Context c, AppWidgetManager m, int id) {
        Bundle options = m.getAppWidgetOptions(id);
        int minHeight = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0);
        // Dragged taller than one row: switch to the large layout.
        boolean large = minHeight >= 110;

        WidgetState s = WidgetState.load(c);
        RemoteViews v = new RemoteViews(c.getPackageName(), large ? R.layout.widget_player_large : R.layout.widget_player);
        common(c, v, s, s.hasArt ? WidgetState.loadArt(c) : null);

        long pos = s.currentPositionMs();
        int progress = s.durationMs > 0 ? (int) (1000 * pos / s.durationMs) : 0;
        v.setProgressBar(R.id.w_progress, 1000, progress, false);
        if (large) {
            v.setTextViewText(R.id.w_elapsed, time(pos));
            v.setTextViewText(R.id.w_total, s.durationMs > 0 ? time(s.durationMs) : "");
        }

        v.setImageViewResource(R.id.w_love, s.isLoved ? R.drawable.ic_w_heart : R.drawable.ic_w_heart_outline);
        v.setInt(R.id.w_love, "setColorFilter", s.isLoved ? ACCENT : ICON);
        v.setInt(R.id.w_shuffle, "setColorFilter", s.isShuffle ? ACCENT : ICON);
        v.setInt(R.id.w_previous, "setColorFilter", ICON);
        v.setInt(R.id.w_next, "setColorFilter", ICON);

        v.setOnClickPendingIntent(R.id.w_love, WidgetActions.button(c, WidgetActions.LOVE));
        v.setOnClickPendingIntent(R.id.w_shuffle, WidgetActions.button(c, WidgetActions.SHUFFLE));
        v.setOnClickPendingIntent(R.id.w_previous, WidgetActions.button(c, WidgetActions.PREVIOUS));
        v.setOnClickPendingIntent(R.id.w_next, WidgetActions.button(c, WidgetActions.NEXT));
        for (int i = 0; i < SEEK_ZONES.length; i++) {
            v.setOnClickPendingIntent(SEEK_ZONES[i], WidgetActions.button(c, WidgetActions.SEEK + i));
        }
        m.updateAppWidget(id, v);
    }

    private static String time(long ms) {
        long sec = ms / 1000;
        return String.format(Locale.ROOT, "%d:%02d", sec / 60, sec % 60);
    }
}
