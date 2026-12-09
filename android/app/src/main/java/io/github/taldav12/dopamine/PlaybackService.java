package io.github.taldav12.dopamine;

import android.app.PendingIntent;
import android.content.Intent;
import android.media.audiofx.LoudnessEnhancer;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.mp3.Mp3Extractor;
import androidx.media3.session.CommandButton;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionCommands;
import androidx.media3.session.SessionResult;

import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * Plays music in the background with ExoPlayer. Android shows the media notification and lock
 * screen controls for it. Dopamine's queue logic stays in the app, which hands the player the
 * next songs of the queue (up to a thousand, running on into the next pass through the queue).
 * Like a built-in music player, "next" and "previous" are handled right here, so they keep
 * working however long Android keeps the app asleep.
 */
public class PlaybackService extends MediaSessionService {

    public interface Listener {
        void onEnded(String path);

        /** reason: "auto" (the song ended), "next" or "previous" (a button, handled here). */
        void onTransitioned(String path, String reason);

        void onError(String path, PlaybackException error);

        /** playWhenReady: false when paused (by you or Android), true while playing, buffering or held up by a call. */
        void onStateChanged(boolean isPlaying, boolean playWhenReady, long positionMs);

        void onButton(String button);

        /**
         * The sleep timer changed. mode: "off", "time", "song" or "queue"; remainingMs and totalMs
         * only for "time". finished: the timer ran out and paused the music.
         */
        void onSleepTimer(String mode, long remainingMs, long totalMs, boolean fade, boolean finished);
    }

    @Nullable
    private static Listener listener;
    @Nullable
    private static PlaybackService instance;

    private ExoPlayer player;
    private final Handler ticker = new Handler(Looper.getMainLooper());
    // Moves the widget progress bar along every few seconds while music plays.
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (player == null || !player.isPlaying()) return;
            if (WidgetUpdater.hasPlayerWidgets(PlaybackService.this)) {
                WidgetState.setPlaying(PlaybackService.this, true, player.getCurrentPosition(), getDurationMs());
                WidgetUpdater.updateAll(PlaybackService.this);
            }
            ticker.postDelayed(this, 3000);
        }
    };
    private MediaSession session;

    // Song volume: a level per song (by path), 1 = as recorded, set in the app. Below 1 the
    // player is simply turned down; above 1 Android's loudness enhancer boosts it, compressing
    // peaks instead of letting them distort. Kept here so it applies the moment each song
    // starts, also when the player moves on while the app is asleep.
    private static volatile Map<String, Float> songGains = Collections.emptyMap();
    /** The app's own volume setting, which song volume multiplies. */
    private float appVolume = 1f;
    /** The playing song's own level, up to 1 (above 1 the loudness enhancer takes over). */
    private float songLevel = 1f;
    /** Lowered from 1 to 0 over the sleep timer's last minute when it fades out. */
    private float fadeLevel = 1f;
    @Nullable
    private LoudnessEnhancer enhancer;

    /** Called by the app with every song whose volume isn't 100% (main thread). */
    static void setSongGains(Map<String, Float> gains) {
        songGains = new HashMap<>(gains);
        if (instance != null) instance.applySongGain();
    }

    /** Sets the volume for the song that's playing now. */
    private void applySongGain() {
        if (player == null) return;
        MediaItem item = player.getCurrentMediaItem();
        Float g = item != null ? songGains.get(item.mediaId) : null;
        float gain = g != null && g > 0 ? g : 1f;
        songLevel = Math.min(gain, 1f);
        applyVolume();
        setBoost(gain > 1f ? Math.round(2000f * (float) Math.log10(gain)) : 0);
    }

    /** The player's volume: the app's setting × the song's level × the sleep timer's fade. */
    private void applyVolume() {
        if (player != null) player.setVolume(appVolume * songLevel * fadeLevel);
    }

    /** Boost in millibels (600 ≈ twice as loud), or 0 for none. */
    private void setBoost(int millibels) {
        try {
            if (millibels <= 0) {
                if (enhancer != null) enhancer.setEnabled(false);
                return;
            }
            int sessionId = player.getAudioSessionId();
            if (sessionId == C.AUDIO_SESSION_ID_UNSET) return;
            if (enhancer == null) enhancer = new LoudnessEnhancer(sessionId);
            enhancer.setTargetGain(millibels);
            enhancer.setEnabled(true);
        } catch (RuntimeException e) {
            // Some phones don't offer the effect: the song then plays at 100%.
            Log.w("DopaminePlayer", "Loudness enhancer unavailable", e);
            releaseEnhancer();
        }
    }

    private void releaseEnhancer() {
        if (enhancer == null) return;
        try {
            enhancer.release();
        } catch (RuntimeException ignored) {
        }
        enhancer = null;
    }

    static void setAppListener(@Nullable Listener l) {
        listener = l;
    }

    @Nullable
    static PlaybackService getInstance() {
        return instance;
    }

    /** The player, when the music service is running (main thread only). */
    static Player currentPlayer() {
        return instance != null ? instance.player : null;
    }

    /** Finished songs kept in the player, so "previous" can go back without the app. */
    private static final int HISTORY = 100;
    private String pendingSkipReason = "next";

    static boolean hasAppListener() {
        return listener != null;
    }

    static void sendButton(String button) {
        if (listener != null) listener.onButton(button);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;

        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build();
        // Many MP3s have no seek table. Without these flags ExoPlayer treats them as unseekable
        // and ignores the progress slider, in the app and in the notification. Index seeking
        // reads the file to find the spot, which also gives the true length of the song.
        DefaultExtractorsFactory extractors = new DefaultExtractorsFactory()
            .setConstantBitrateSeekingEnabled(true)
            .setMp3ExtractorFlags(Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING);
        player = new ExoPlayer.Builder(this)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(this, extractors))
            .setAudioAttributes(attrs, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build();

        player.addListener(new Player.Listener() {
            @Override
            public void onMediaItemTransition(@Nullable MediaItem item, int reason) {
                if (item == null) return;
                applySongGain();
                // "End of the queue": stop once the queue's last song has played.
                if (SLEEP_QUEUE.equals(sleepMode)) armSongEnd();
                // Update the widgets straight away, whatever started the song.
                WidgetState.setTrack(PlaybackService.this, item);
                WidgetState.setPlaying(PlaybackService.this, player.getPlayWhenReady(), player.getCurrentPosition(), getDurationMs());
                WidgetUpdater.updateAll(PlaybackService.this);
                if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO || reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK) {
                    // Keep a few finished songs so "previous" works without the app.
                    int index = player.getCurrentMediaItemIndex();
                    if (index > HISTORY) player.removeMediaItems(0, index - HISTORY);
                    String why = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO ? "auto" : pendingSkipReason;
                    pendingSkipReason = "next";
                    if (listener != null) listener.onTransitioned(item.mediaId, why);
                }
            }

            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) {
                    // The song's length is known now.
                    WidgetState.setPlaying(PlaybackService.this, player.isPlaying(), player.getCurrentPosition(), getDurationMs());
                    WidgetUpdater.updateAll(PlaybackService.this);
                }
                if (state == Player.STATE_ENDED) {
                    // Nothing left to play: a timer waiting for a song to end has nothing to stop.
                    if (SLEEP_SONG.equals(sleepMode) || SLEEP_QUEUE.equals(sleepMode)) stopSleepTimer(true);
                    MediaItem item = player.getCurrentMediaItem();
                    if (listener != null) listener.onEnded(item != null ? item.mediaId : "");
                }
            }

            @Override
            public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                // The song the sleep timer was waiting for has ended, and the player paused.
                if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM
                    && (SLEEP_SONG.equals(sleepMode) || SLEEP_QUEUE.equals(sleepMode))) {
                    stopSleepTimer(true);
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (listener != null) listener.onStateChanged(isPlaying, player.getPlayWhenReady(), player.getCurrentPosition());
                WidgetState.setPlaying(PlaybackService.this, isPlaying, player.getCurrentPosition(), getDurationMs());
                WidgetUpdater.updateAll(PlaybackService.this);
                ticker.removeCallbacks(tick);
                if (isPlaying) ticker.postDelayed(tick, 3000);
            }

            @Override
            public void onAudioSessionIdChanged(int audioSessionId) {
                releaseEnhancer();
                applySongGain();
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                MediaItem item = player.getCurrentMediaItem();
                if (listener != null) listener.onError(item != null ? item.mediaId : "", error);
            }
        });

        Player forwarding = new ForwardingPlayer(player) {
            @NonNull
            @Override
            public Player.Commands getAvailableCommands() {
                return super.getAvailableCommands().buildUpon()
                    .add(Player.COMMAND_SEEK_TO_NEXT)
                    .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                    .add(Player.COMMAND_SEEK_TO_PREVIOUS)
                    .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                    .build();
            }

            @Override
            public boolean isCommandAvailable(int command) {
                return getAvailableCommands().contains(command);
            }

            // The app's volume; the song's own volume is applied on top (applySongGain).
            @Override
            public void setVolume(float volume) {
                appVolume = Math.max(0f, Math.min(1f, volume));
                applyVolume();
            }

            @Override
            public float getVolume() {
                return appVolume;
            }

            @Override
            public void seekToNext() {
                next();
            }

            @Override
            public void seekToNextMediaItem() {
                next();
            }

            @Override
            public void seekToPrevious() {
                previous();
            }

            @Override
            public void seekToPreviousMediaItem() {
                previous();
            }

            // Next and previous are handled right here, so the widget, notification and lock screen
            // respond at once even while Android has the app asleep or closed. The app follows
            // along through onTransitioned. Only at the end of the queue does the app decide
            // (it starts over or reshuffles).
            private void next() {
                if (player.hasNextMediaItem()) {
                    pendingSkipReason = "next";
                    player.seekToNextMediaItem();
                } else if (hasAppListener()) {
                    sendButton("next");
                }
            }

            private void previous() {
                // Like the app: past the first 3 seconds, "previous" restarts the song.
                if (player.getCurrentPosition() > 3000 || !player.hasPreviousMediaItem()) {
                    player.seekTo(0);
                } else {
                    pendingSkipReason = "previous";
                    player.seekToPreviousMediaItem();
                }
            }
        };

        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        session = new MediaSession.Builder(this, forwarding)
            .setSessionActivity(contentIntent)
            .setCallback(new MediaSession.Callback() {
                // The notification and lock screen get a "+5 min" button while a sleep timer runs.
                @NonNull
                @Override
                public MediaSession.ConnectionResult onConnect(@NonNull MediaSession s, @NonNull MediaSession.ControllerInfo controller) {
                    SessionCommands commands = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
                        .add(addFiveCommand)
                        .build();
                    return new MediaSession.ConnectionResult.AcceptedResultBuilder(s)
                        .setAvailableSessionCommands(commands)
                        .build();
                }

                @NonNull
                @Override
                public ListenableFuture<SessionResult> onCustomCommand(
                    @NonNull MediaSession s,
                    @NonNull MediaSession.ControllerInfo controller,
                    @NonNull SessionCommand command,
                    @NonNull Bundle args
                ) {
                    if (SLEEP_ADD_FIVE.equals(command.customAction)) {
                        addSleepMinutes(5);
                        return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
                    }
                    return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_ERROR_NOT_SUPPORTED));
                }
            })
            .build();
    }

    // ---- Sleep timer ----
    // It runs here rather than in the app, so it keeps counting with the screen off and the app
    // asleep. "time" stops after a number of minutes (fading out over the last one if asked),
    // "song" when the playing song ends, "queue" when the queue's last song ends.

    static final String SLEEP_OFF = "off";
    static final String SLEEP_TIME = "time";
    static final String SLEEP_SONG = "song";
    static final String SLEEP_QUEUE = "queue";
    private static final long FADE_MS = 60_000;
    private static final String SLEEP_ADD_FIVE = "io.github.taldav12.dopamine.SLEEP_ADD_FIVE";
    private final SessionCommand addFiveCommand = new SessionCommand(SLEEP_ADD_FIVE, Bundle.EMPTY);

    private String sleepMode = SLEEP_OFF;
    /** When a "time" timer runs out (SystemClock.elapsedRealtime, which counts deep sleep too). */
    private long sleepEndsAt;
    private long sleepTotalMs;
    private boolean sleepFade;
    /** "queue": the path of the queue's last song. */
    @Nullable
    private String sleepLastPath;

    private final Runnable sleepTick = new Runnable() {
        @Override
        public void run() {
            if (!SLEEP_TIME.equals(sleepMode) || player == null) return;
            long left = sleepEndsAt - SystemClock.elapsedRealtime();
            if (left <= 0) {
                // Pause first: the player handles commands in order, so the volume only comes
                // back once the music has stopped.
                player.pause();
                stopSleepTimer(true);
                return;
            }
            if (sleepFade && left < FADE_MS) {
                // Squared, so it sounds like an even fade rather than a sudden drop at the end.
                float x = left / (float) FADE_MS;
                setFadeLevel(x * x);
                ticker.postDelayed(this, 250);
            } else {
                setFadeLevel(1f);
                ticker.postDelayed(this, Math.min(1000, left));
            }
        }
    };

    /** Starts (or replaces) the sleep timer. minutes: for "time"; lastPath: for "queue". */
    void startSleepTimer(String mode, long minutes, boolean fade, @Nullable String lastPath) {
        if (!SLEEP_TIME.equals(mode) && !SLEEP_SONG.equals(mode) && !SLEEP_QUEUE.equals(mode)) {
            stopSleepTimer(false);
            return;
        }
        ticker.removeCallbacks(sleepTick);
        sleepMode = mode;
        sleepFade = fade;
        sleepLastPath = SLEEP_QUEUE.equals(mode) ? lastPath : null;
        if (SLEEP_TIME.equals(mode)) {
            sleepTotalMs = Math.max(1, minutes) * 60_000L;
            sleepEndsAt = SystemClock.elapsedRealtime() + sleepTotalMs;
            ticker.post(sleepTick);
        } else {
            sleepTotalMs = 0;
            setFadeLevel(1f);
        }
        armSongEnd();
        updateSleepButton();
        reportSleepTimer(false);
    }

    /** "+5 min": more time on a running timer, or a new 5-minute timer after "end of song". */
    void addSleepMinutes(long minutes) {
        if (!SLEEP_TIME.equals(sleepMode)) {
            startSleepTimer(SLEEP_TIME, minutes, sleepFade, null);
            return;
        }
        sleepEndsAt += minutes * 60_000L;
        sleepTotalMs += minutes * 60_000L;
        ticker.removeCallbacks(sleepTick);
        ticker.post(sleepTick);
        reportSleepTimer(false);
    }

    void cancelSleepTimer() {
        stopSleepTimer(false);
    }

    private void stopSleepTimer(boolean finished) {
        ticker.removeCallbacks(sleepTick);
        boolean wasOn = !SLEEP_OFF.equals(sleepMode);
        sleepMode = SLEEP_OFF;
        sleepLastPath = null;
        sleepTotalMs = 0;
        if (player != null) player.setPauseAtEndOfMediaItems(false);
        setFadeLevel(1f);
        updateSleepButton();
        if (wasOn || !finished) reportSleepTimer(finished);
    }

    /** Pause when the playing song ends: for "song", and for "queue" once its last song plays. */
    private void armSongEnd() {
        if (player == null) return;
        boolean arm = SLEEP_SONG.equals(sleepMode);
        if (SLEEP_QUEUE.equals(sleepMode)) {
            MediaItem item = player.getCurrentMediaItem();
            arm = item != null && item.mediaId.equals(sleepLastPath);
        }
        player.setPauseAtEndOfMediaItems(arm);
    }

    private void setFadeLevel(float level) {
        if (level == fadeLevel) return;
        fadeLevel = level;
        applyVolume();
    }

    /** "+5 min" in the notification and on the lock screen while a timed timer runs. */
    private void updateSleepButton() {
        if (session == null) return;
        if (SLEEP_TIME.equals(sleepMode)) {
            CommandButton addFive = new CommandButton.Builder(CommandButton.ICON_UNDEFINED)
                .setCustomIconResId(R.drawable.ic_sleep_add)
                .setDisplayName("+5 min")
                .setSessionCommand(addFiveCommand)
                .build();
            session.setMediaButtonPreferences(ImmutableList.of(addFive));
        } else {
            session.setMediaButtonPreferences(ImmutableList.of());
        }
    }

    private void reportSleepTimer(boolean finished) {
        if (listener != null) listener.onSleepTimer(sleepMode, getSleepRemainingMs(), sleepTotalMs, sleepFade, finished);
    }

    String getSleepMode() {
        return sleepMode;
    }

    long getSleepRemainingMs() {
        return SLEEP_TIME.equals(sleepMode) ? Math.max(0, sleepEndsAt - SystemClock.elapsedRealtime()) : 0;
    }

    long getSleepTotalMs() {
        return sleepTotalMs;
    }

    boolean getSleepFade() {
        return sleepFade;
    }

    @Nullable
    @Override
    public MediaSession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    /** Called by the home screen widgets. */
    void handleWidgetAction(String action) {
        switch (action) {
            case WidgetActions.PLAY_PAUSE:
                if (player.getMediaItemCount() == 0) {
                    WidgetActions.launchApp(this, action);
                } else if (player.isPlaying()) {
                    player.pause();
                } else {
                    player.play();
                }
                break;
            case WidgetActions.NEXT:
                session.getPlayer().seekToNext();
                break;
            case WidgetActions.PREVIOUS:
                session.getPlayer().seekToPrevious();
                break;
            default:
                if (action.startsWith(WidgetActions.SEEK)) {
                    seekToZone(action);
                    break;
                }
                // Love and shuffle live in the app's data. Show the change on the widget at once;
                // the app applies it (right away, or as soon as Android lets it run again).
                if (WidgetActions.LOVE.equals(action) || WidgetActions.SHUFFLE.equals(action)) {
                    WidgetState.toggle(this, WidgetActions.LOVE.equals(action) ? "isLoved" : "isShuffle");
                    WidgetUpdater.updateAll(this);
                }
                if (hasAppListener()) sendButton(action);
                else WidgetActions.launchApp(this, action);
                break;
        }
    }

    /** Widget progress bar tapped: jump to the middle of the tapped tenth of the song. */
    private void seekToZone(String action) {
        long duration = getDurationMs();
        if (duration <= 0 || player.getMediaItemCount() == 0) return;
        int zone;
        try {
            zone = Integer.parseInt(action.substring(WidgetActions.SEEK.length()));
        } catch (NumberFormatException e) {
            return;
        }
        long target = Math.round(duration * (zone + 0.5) / 10.0);
        player.seekTo(target);
        WidgetState.setPlaying(this, player.isPlaying(), target, duration);
        WidgetUpdater.updateAll(this);
        if (listener != null) listener.onStateChanged(player.isPlaying(), player.getPlayWhenReady(), target);
    }

    long getPositionMs() {
        return player.getCurrentPosition();
    }

    long getDurationMs() {
        long d = player.getDuration();
        return d == C.TIME_UNSET ? 0 : d;
    }

    boolean isPlaying() {
        return player.isPlaying();
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        if (!player.getPlayWhenReady() || player.getMediaItemCount() == 0) {
            stopSelf();
        }
    }

    @Override
    public void onDestroy() {
        instance = null;
        ticker.removeCallbacks(tick);
        ticker.removeCallbacks(sleepTick);
        if (!SLEEP_OFF.equals(sleepMode)) {
            sleepMode = SLEEP_OFF;
            reportSleepTimer(false);
        }
        releaseEnhancer();
        if (session != null) {
            session.release();
            session = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }
        WidgetState.setPlaying(this, false, 0, 0);
        WidgetUpdater.updateAll(this);
        super.onDestroy();
    }
}
