package io.github.taldav12.dopamine;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;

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
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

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
                    MediaItem item = player.getCurrentMediaItem();
                    if (listener != null) listener.onEnded(item != null ? item.mediaId : "");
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
            .build();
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
