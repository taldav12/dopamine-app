package io.github.taldav12.dopamine;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.graphics.Bitmap;
import android.widget.RemoteViews;

import java.util.Locale;

/** Draws the home screen widgets from WidgetState. */
final class WidgetUpdater {
    private static final int ACCENT = 0xFF3B9BEA;
    private static final int ICON = 0xFFFFFFFF;
    private static final int ICON_DIM = 0xB8FFFFFF;
    /** Player background when there's no cover, or the cover has no color to take. */
    private static final int PLAIN = 0xFF2A2A2A;
    private static final int ON_WHITE = 0xFF121212;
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

    /** Moves the progress bar of the large players along, without drawing the rest again. */
    static void updateProgress(Context c, long positionMs, long durationMs) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, PlayerWidgetProvider.class))) {
            if (!isLarge(m, id)) continue;
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_player_large);
            progress(v, positionMs, durationMs);
            m.partiallyUpdateAppWidget(id, v);
        }
    }

    /** Dragged taller than one row: the large layout. */
    private static boolean isLarge(AppWidgetManager m, int id) {
        return m.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0) >= 110;
    }

    private static void progress(RemoteViews v, long positionMs, long durationMs) {
        v.setProgressBar(R.id.w_progress, 1000, durationMs > 0 ? (int) (1000 * positionMs / durationMs) : 0, false);
        v.setTextViewText(R.id.w_elapsed, time(positionMs));
        v.setTextViewText(R.id.w_total, durationMs > 0 ? time(durationMs) : "");
    }

    private static boolean isEmpty(WidgetState s) {
        return s.title == null || s.title.isEmpty();
    }

    private static void art(RemoteViews v, Bitmap art) {
        if (art != null) v.setImageViewBitmap(R.id.w_art, art);
        else v.setImageViewResource(R.id.w_art, R.drawable.ic_w_music);
    }

    private static void playButton(Context c, RemoteViews v, WidgetState s) {
        v.setImageViewResource(R.id.w_play, s.isPlaying ? R.drawable.ic_w_pause : R.drawable.ic_w_play);
        v.setOnClickPendingIntent(R.id.w_play, WidgetActions.button(c, WidgetActions.PLAY_PAUSE));
        v.setOnClickPendingIntent(R.id.w_art, WidgetActions.openApp(c));
        v.setOnClickPendingIntent(R.id.w_title, WidgetActions.openApp(c));
    }

    /** Previous and next: on both player sizes. */
    private static void skipButtons(Context c, RemoteViews v) {
        v.setInt(R.id.w_previous, "setColorFilter", ICON);
        v.setInt(R.id.w_next, "setColorFilter", ICON);
        v.setOnClickPendingIntent(R.id.w_previous, WidgetActions.button(c, WidgetActions.PREVIOUS));
        v.setOnClickPendingIntent(R.id.w_next, WidgetActions.button(c, WidgetActions.NEXT));
    }

    /** Shuffle and the heart: on the large player only. */
    private static void extraButtons(Context c, RemoteViews v, WidgetState s) {
        v.setImageViewResource(R.id.w_love, s.isLoved ? R.drawable.ic_w_heart : R.drawable.ic_w_heart_outline);
        v.setInt(R.id.w_love, "setColorFilter", s.isLoved ? ACCENT : ICON_DIM);
        v.setInt(R.id.w_shuffle, "setColorFilter", s.isShuffle ? ACCENT : ICON_DIM);
        v.setOnClickPendingIntent(R.id.w_love, WidgetActions.button(c, WidgetActions.LOVE));
        v.setOnClickPendingIntent(R.id.w_shuffle, WidgetActions.button(c, WidgetActions.SHUFFLE));
    }

    static void updateSmall(Context c, AppWidgetManager m, int id) {
        WidgetState s = WidgetState.load(c);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_small);
        boolean empty = isEmpty(s);
        v.setTextViewText(R.id.w_title, empty ? c.getString(R.string.widget_nothing_playing) : s.title);
        v.setTextViewText(R.id.w_artist, empty ? "" : s.artist);
        art(v, s.hasArt ? WidgetState.loadArt(c) : null);
        playButton(c, v, s);
        v.setInt(R.id.w_bar, "setBackgroundColor", (alpha(s) << 24) | 0x161616);
        v.setOnClickPendingIntent(R.id.w_root, WidgetActions.openApp(c));
        m.updateAppWidget(id, v);
    }

    static void updatePlayer(Context c, AppWidgetManager m, int id) {
        boolean large = isLarge(m, id);

        WidgetState s = WidgetState.load(c);
        RemoteViews v = new RemoteViews(c.getPackageName(), large ? R.layout.widget_player_large : R.layout.widget_player);
        boolean empty = isEmpty(s);
        Bitmap cover = s.hasArt ? WidgetState.loadArt(c) : null;
        art(v, cover);
        playButton(c, v, s);
        v.setInt(R.id.w_play, "setColorFilter", ON_WHITE);
        skipButtons(c, v);
        v.setOnClickPendingIntent(R.id.w_text, WidgetActions.openApp(c));

        // The background takes the cover's color, like the mini player in the app.
        v.setInt(R.id.w_bg, "setColorFilter", cover != null ? CoverColor.background(cover, PLAIN) : PLAIN);
        v.setInt(R.id.w_bg, "setImageAlpha", alpha(s));

        v.setTextViewText(R.id.w_title, empty ? c.getString(R.string.widget_nothing_playing) : s.title);
        v.setTextViewText(R.id.w_artist, empty ? "" : s.artist);

        if (large) {
            extraButtons(c, v, s);
            v.setInt(R.id.w_shade, "setImageAlpha", alpha(s));
            v.setTextViewText(R.id.w_album, empty || s.album == null || s.album.isEmpty() ? "" : "From " + s.album);
            progress(v, s.currentPositionMs(), s.durationMs);
            for (int i = 0; i < SEEK_ZONES.length; i++) {
                v.setOnClickPendingIntent(SEEK_ZONES[i], WidgetActions.button(c, WidgetActions.SEEK + i));
            }
        }
        m.updateAppWidget(id, v);
    }

    /** Background opacity, 0–255, from the setting in the app. */
    private static int alpha(WidgetState s) {
        return Math.round(Math.max(0, Math.min(100, s.backgroundOpacity)) * 2.55f);
    }

    private static String time(long ms) {
        long sec = ms / 1000;
        return String.format(Locale.ROOT, "%d:%02d", sec / 60, sec % 60);
    }
}
