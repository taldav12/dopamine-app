package io.github.taldav12.dopamine;

import android.app.PendingIntent;
import android.content.Intent;
import android.media.audiofx.LoudnessEnhancer;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.Process;
import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.mp3.Mp3Extractor;
import androidx.media3.common.Timeline;
import androidx.media3.session.CommandButton;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaConstants;
import androidx.media3.session.MediaLibraryService;
import androidx.media3.session.MediaSession;
import androidx.media3.session.SessionError;
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionCommands;
import androidx.media3.session.SessionResult;

import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Plays music in the background with ExoPlayer. Android shows the media notification and lock
 * screen controls for it. Dopamine's queue logic stays in the app, which hands the player the
 * next songs of the queue (up to a thousand, running on into the next pass through the queue).
 * Like a built-in music player, "next" and "previous" are handled right here, so they keep
 * working however long Android keeps the app asleep.
 *
 * It's also what Android Auto talks to: the car browses the library (CarLibrary, a copy the app
 * keeps up to date) and plays from it, also while the app isn't running.
 */
public class PlaybackService extends MediaLibraryService {

    public interface Listener {
        void onEnded(String path);

        /**
         * reason: "auto" (the song ended), "next" or "previous" (a button, handled here).
         * blendMs: how long the song before it still sounds while it fades out, 0 for not.
         */
        void onTransitioned(String path, String reason, long blendMs);

        void onError(String path, PlaybackException error);

        /** playWhenReady: false when paused (by you or Android), true while playing, buffering or held up by a call. */
        void onStateChanged(boolean isPlaying, boolean playWhenReady, long positionMs);

        void onButton(String button);

        /**
         * The sleep timer changed. mode: "off", "time", "song" or "queue"; remainingMs and totalMs
         * only for "time". finished: the timer ran out and paused the music.
         */
        void onSleepTimer(String mode, long remainingMs, long totalMs, boolean fade, boolean finished);

        /** Android Auto (or the system, resuming) gave the player a new list of songs; path: the one playing. */
        void onQueueReplaced(String path);
    }

    @Nullable
    private static Listener listener;
    @Nullable
    private static PlaybackService instance;

    /** A player with what belongs to it. There are two, so one song can end while the next begins. */
    private static final class Deck {
        ExoPlayer exo;
        /** What Android, the car and the app control. */
        Player controls;
        @Nullable
        LoudnessEnhancer enhancer;
        /** The song's own level, up to 1 (above 1 the loudness enhancer takes over). */
        float songLevel = 1f;
        /** Its part in a crossfade, 0 to 1. */
        float blendLevel = 1f;
        /** What's heard from it, for the bars on Now playing. */
        final SoundLevels levels = new SoundLevels();
    }

    /** The deck with the playing song, the one everything here is about; `player` is its player. */
    private Deck deck;
    private ExoPlayer player;
    /** The other deck: gets the next song ready, and plays the last one out. Made when first needed. */
    @Nullable
    private Deck spare;
    /** Both players work on one thread, so they hand over the sound focus in order. */
    private HandlerThread playbackThread;
    private final Handler ticker = new Handler(Looper.getMainLooper());
    // Moves the widget progress bar along every few seconds while music plays.
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (player == null || !player.isPlaying()) return;
            updateWidgetProgress();
            ticker.postDelayed(this, 3000);
        }
    };
    private MediaLibrarySession session;

    // Song volume: a level per song (by path), 1 = as recorded, set in the app. Below 1 the
    // player is simply turned down; above 1 Android's loudness enhancer boosts it, compressing
    // peaks instead of letting them distort. Kept here so it applies the moment each song
    // starts, also when the player moves on while the app is asleep.
    private static volatile Map<String, Float> songGains = Collections.emptyMap();
    /** The app's own volume setting, which song volume multiplies. */
    private float appVolume = 1f;
    /** Lowered from 1 to 0 over the sleep timer's last minute when it fades out. */
    private float fadeLevel = 1f;

    /** Called by the app with every song whose volume isn't 100% (main thread). */
    static void setSongGains(Map<String, Float> gains) {
        songGains = new HashMap<>(gains);
        if (instance != null) instance.applySongGain();
    }

    /** Sets the volume for the song that's playing now, and for the one fading in or out. */
    private void applySongGain() {
        if (deck != null) applySongGain(deck);
        if (spare != null) applySongGain(spare);
    }

    private void applySongGain(Deck d) {
        MediaItem item = d.exo.getCurrentMediaItem();
        Float g = item != null ? songGains.get(item.mediaId) : null;
        float gain = g != null && g > 0 ? g : 1f;
        d.songLevel = Math.min(gain, 1f);
        applyVolume();
        setBoost(d, gain > 1f ? Math.round(2000f * (float) Math.log10(gain)) : 0);
    }

    /** Each player's volume: the app's setting × the song's level × the sleep timer's fade × the crossfade. */
    private void applyVolume() {
        applyVolume(deck);
        applyVolume(spare);
    }

    private void applyVolume(@Nullable Deck d) {
        if (d != null) d.exo.setVolume(appVolume * d.songLevel * fadeLevel * d.blendLevel);
    }

    /** Boost in millibels (600 ≈ twice as loud), or 0 for none. */
    private void setBoost(Deck d, int millibels) {
        try {
            if (millibels <= 0) {
                if (d.enhancer != null) d.enhancer.setEnabled(false);
                return;
            }
            int sessionId = d.exo.getAudioSessionId();
            if (sessionId == C.AUDIO_SESSION_ID_UNSET) return;
            if (d.enhancer == null) d.enhancer = new LoudnessEnhancer(sessionId);
            d.enhancer.setTargetGain(millibels);
            d.enhancer.setEnabled(true);
        } catch (RuntimeException e) {
            // Some phones don't offer the effect: the song then plays at 100%.
            Log.w("DopaminePlayer", "Loudness enhancer unavailable", e);
            releaseEnhancer(d);
        }
    }

    private static void releaseEnhancer(Deck d) {
        if (d.enhancer == null) return;
        try {
            d.enhancer.release();
        } catch (RuntimeException ignored) {
        }
        d.enhancer = null;
    }

    static void setAppListener(@NonNull Listener l) {
        listener = l;
    }

    /** The app is closing. A newer copy of it may be listening already: that one stays. */
    static void removeAppListener(@NonNull Listener l) {
        if (listener == l) listener = null;
    }

    /** Only the bar and the times change between songs, and only the large player has them. */
    private void updateWidgetProgress() {
        long duration = getDurationMs();
        if (duration > 0 && duration != WidgetState.load(this).durationMs) {
            // The song's length wasn't known yet when it started.
            WidgetState.setPlaying(this, true, player.getCurrentPosition(), duration);
            WidgetUpdater.updateAll(this);
        } else {
            WidgetUpdater.updateProgress(this, player.getCurrentPosition(), duration);
        }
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
    /** After this many unplayable songs in a row the player stops trying (the memory card is out, say). */
    private static final int MAX_UNPLAYABLE = 10;
    private int unplayableInARow = 0;

    /** For the bars on Now playing: how the playing song sounds from now on (main thread only). */
    @Nullable
    static SoundLevels.Batch soundLevels(int seenRun, long after) {
        if (instance == null || instance.deck == null) return null;
        return instance.deck.levels.read(seenRun, after, SystemClock.elapsedRealtime());
    }

    static boolean hasAppListener() {
        return listener != null;
    }

    static void sendButton(String button) {
        if (listener != null) listener.onButton(button);
    }

    @OptIn(markerClass = UnstableApi.class)
    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        MonoAudioProcessor.load(this);
        Crossfade.load(this);
        playbackThread = new HandlerThread("DopaminePlayback", Process.THREAD_PRIORITY_AUDIO);
        playbackThread.start();
        deck = buildDeck();
        player = deck.exo;

        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        session = new MediaLibrarySession.Builder(this, deck.controls, new LibraryCallback())
            .setSessionActivity(contentIntent)
            .build();
        updateButtons();
    }

    private static final AudioAttributes MUSIC = new AudioAttributes.Builder()
        .setUsage(C.USAGE_MEDIA)
        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
        .build();

    @OptIn(markerClass = UnstableApi.class)
    private Deck buildDeck() {
        Deck d = new Deck();
        // Many MP3s have no seek table. Without these flags ExoPlayer treats them as unseekable
        // and ignores the progress slider, in the app and in the notification. Index seeking
        // reads the file to find the spot, which also gives the true length of the song.
        DefaultExtractorsFactory extractors = new DefaultExtractorsFactory()
            .setConstantBitrateSeekingEnabled(true)
            .setMp3ExtractorFlags(Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING);
        // The audio chain gets the mono mixer (see MonoAudioProcessor), which only mixes while switched on,
        // and SoundTap in front, which watches the sound go by for the bars on Now playing.
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this) {
            @Override
            protected AudioSink buildAudioSink(android.content.Context context, boolean enableFloatOutput, boolean enableAudioTrackPlaybackParams) {
                return new SoundTap(new DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .setAudioProcessors(new AudioProcessor[] {new MonoAudioProcessor()})
                    .build(), d.levels);
            }
        };
        ExoPlayer exo = new ExoPlayer.Builder(this, renderers)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(this, extractors))
            .setPlaybackLooper(playbackThread.getLooper())
            .setAudioAttributes(MUSIC, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build();

        d.exo = exo;
        exo.addListener(new Player.Listener() {
            @Override
            public void onMediaItemTransition(@Nullable MediaItem item, int reason) {
                if (d != deck || item == null) return;
                stopBlend();
                dropPlan();
                boolean moved = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO || reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK;
                String why = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO ? "auto" : pendingSkipReason;
                if (moved) pendingSkipReason = "next";
                songStarted(item, moved ? why : null, 0);
            }

            @Override
            public void onPlaybackStateChanged(int state) {
                if (d != deck) {
                    if (d == fading && state == Player.STATE_ENDED) fadingEnded = true;
                    return;
                }
                if (state == Player.STATE_IDLE || state == Player.STATE_ENDED) {
                    stopBlend();
                    dropPlan();
                }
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
            public void onTimelineChanged(@NonNull Timeline timeline, int reason) {
                // The car's songs are in the player now: tell the app, which takes them as its queue.
                if (d == deck && reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED && externalQueuePending) {
                    externalQueuePending = false;
                    ticker.post(PlaybackService.this::reportQueueReplaced);
                }
            }

            @Override
            public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                if (d != deck) {
                    // Faded out: it stops at its end instead of going on to the next song.
                    if (d == fading && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) fadingEnded = true;
                    return;
                }
                followPause();
                // The song the sleep timer was waiting for has ended, and the player paused.
                if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM
                    && (SLEEP_SONG.equals(sleepMode) || SLEEP_QUEUE.equals(sleepMode))) {
                    stopSleepTimer(true);
                } else if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM && player.hasNextMediaItem()) {
                    // It was going to blend, but the next song wasn't ready in time: go on without.
                    pendingSkipReason = "auto";
                    player.seekToNextMediaItem();
                    player.play();
                }
            }

            @Override
            public void onPlaybackSuppressionReasonChanged(int reason) {
                // A call holds up the music, or has ended.
                if (d == deck) followPause();
            }

            @Override
            public void onPositionDiscontinuity(@NonNull Player.PositionInfo from, @NonNull Player.PositionInfo to, int reason) {
                // Jumped to another spot in the new song: only that song from here on.
                if (d == deck && reason == Player.DISCONTINUITY_REASON_SEEK) stopBlend();
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (d != deck) return;
                if (listener != null) listener.onStateChanged(isPlaying, player.getPlayWhenReady(), player.getCurrentPosition());
                WidgetState.setPlaying(PlaybackService.this, isPlaying, player.getCurrentPosition(), getDurationMs());
                WidgetUpdater.updateAll(PlaybackService.this);
                ticker.removeCallbacks(tick);
                watchForBlend();
                if (isPlaying) ticker.postDelayed(tick, 3000);
                else rememberQueue();
            }

            @Override
            public void onAudioSessionIdChanged(int audioSessionId) {
                releaseEnhancer(d);
                applySongGain(d);
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                if (d != deck) {
                    // The next song can't be played: the usual way on finds out and passes over it.
                    if (d == fading) fadingEnded = true;
                    else if (planned != null) giveUpBlend();
                    return;
                }
                if (skipUnplayable(error)) return;
                MediaItem item = player.getCurrentMediaItem();
                if (listener != null) listener.onError(item != null ? item.mediaId : "", error);
            }
        });

        d.controls = new ForwardingPlayer(exo) {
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
                if (exo.hasNextMediaItem()) {
                    pendingSkipReason = "next";
                    exo.seekToNextMediaItem();
                } else if (hasAppListener()) {
                    sendButton("next");
                }
            }

            private void previous() {
                // Like the app: past the first 3 seconds, "previous" restarts the song.
                if (exo.getCurrentPosition() > 3000 || !exo.hasPreviousMediaItem()) {
                    exo.seekTo(0);
                } else {
                    pendingSkipReason = "previous";
                    exo.seekToPreviousMediaItem();
                }
            }
        };

        return d;
    }

    /** A song started. why: how (see Listener.onTransitioned), or null when the app loaded it itself. */
    private void songStarted(MediaItem item, @Nullable String why, long blendMs) {
        applySongGain();
        // "End of the queue": stop once the queue's last song has played.
        armSongEnd();
        updateButtons();
        rememberQueue();
        // Update the widgets straight away, whatever started the song.
        WidgetState.setTrack(this, item);
        WidgetState.setPlaying(this, player.getPlayWhenReady(), player.getCurrentPosition(), getDurationMs());
        WidgetUpdater.updateAll(this);
        if (why != null) {
            // Keep a few finished songs so "previous" works without the app.
            int index = player.getCurrentMediaItemIndex();
            if (index > HISTORY) player.removeMediaItems(0, index - HISTORY);
            if ("auto".equals(why)) unplayableInARow = 0;
            if (listener != null) listener.onTransitioned(item.mediaId, why, blendMs);
        }
    }

    // ---- Crossfade ----
    // Near the end of a song the spare deck gets the next one ready. When it's time, that deck
    // takes over as the player, with the whole queue, and the old song plays out on the other one.
    // Both sounds stay untouched, so there is no click or gap. If anything isn't ready in time, the
    // songs simply follow each other as they do without crossfade.

    /** The next song is made ready this long before the blend starts. */
    private static final long READY_AHEAD_MS = 8000;
    private static final long BLEND_STEP_MS = 40;

    /** The song the spare deck has ready. */
    @Nullable
    private MediaItem planned;
    /** The two songs last checked for being next to each other on an album, and the answer. */
    private String checkedPair = "";
    @Nullable
    private Boolean pairOnAlbum;
    /** Two songs that turned out not to blend (a broken file, or too short). */
    private String unblendablePair = "";

    /** While blending: the deck with the old song. */
    @Nullable
    private Deck fading;
    private boolean fadingEnded;
    private long blendFromMs;
    private long blendLengthMs;
    private float blendProgress;
    private long blendSteppedAt;

    private final Runnable blendTick = new Runnable() {
        @Override
        public void run() {
            if (player == null || !player.isPlaying()) return;
            long next = fading != null ? stepBlend() : planBlend();
            if (next > 0) ticker.postDelayed(this, next);
        }
    };

    /** The crossfade setting changed (main thread). */
    static void crossfadeChanged() {
        if (instance == null) return;
        if (Crossfade.seconds == 0) instance.dropPlan();
        instance.watchForBlend();
    }

    /** Looks out for the end of the song while music plays, or moves a blend along. */
    private void watchForBlend() {
        ticker.removeCallbacks(blendTick);
        blendSteppedAt = SystemClock.elapsedRealtime();
        if (Crossfade.seconds > 0 || fading != null) ticker.post(blendTick);
    }

    /** Gets the next song ready and starts the blend when it's time. Returns when to look again (ms), 0 for not. */
    private long planBlend() {
        if (Crossfade.seconds == 0) return 0;
        MediaItem item = player.getCurrentMediaItem();
        int nextIndex = player.getNextMediaItemIndex();
        long duration = getDurationMs();
        if (item == null || nextIndex == C.INDEX_UNSET || duration <= 0 || stopsAtSongEnd()) {
            dropPlan();
            return 1000;
        }
        long left = duration - player.getCurrentPosition();
        long readyAt = Crossfade.seconds * 1000L + READY_AHEAD_MS;
        if (left > readyAt) {
            dropPlan();
            return Math.min(1000, left - readyAt + 1);
        }
        MediaItem next = player.getMediaItemAt(nextIndex);
        String pair = item.mediaId + "\n" + next.mediaId;
        if (next.mediaId.equals(item.mediaId) || pair.equals(unblendablePair)) {
            dropPlan();
            return 1000;
        }
        if (Crossfade.keepAlbums) {
            if (!pair.equals(checkedPair)) checkAlbum(pair, item.mediaId, next.mediaId);
            if (pairOnAlbum == null) return 100;
            if (pairOnAlbum) {
                dropPlan();
                return 1000;
            }
        }
        if (planned == null || !planned.mediaId.equals(next.mediaId)) makeReady(next);
        if (spare == null || spare.exo.getPlaybackState() != Player.STATE_READY) return 50;
        long length = Crossfade.lengthMs(Crossfade.seconds, duration, spare.exo.getDuration());
        if (length == 0) {
            giveUpBlend();
            return 1000;
        }
        if (left > length) return Math.max(1, Math.min(1000, left - length));
        // Jumped to the very end, or it took too long: no time left to blend.
        if (left < Crossfade.MIN_MS) return 1000;
        startBlend(nextIndex, left);
        return BLEND_STEP_MS;
    }

    /** Whether the two songs follow each other on an album. Reading the library may take a moment, so not on this thread. */
    private void checkAlbum(String pair, String path, String nextPath) {
        checkedPair = pair;
        pairOnAlbum = null;
        new Thread(() -> {
            boolean follows = false;
            try {
                follows = carLibrary().followsOnAlbum(path, nextPath);
            } catch (RuntimeException e) {
                Log.w("DopaminePlayer", "Could not look up the album", e);
            }
            boolean result = follows;
            ticker.post(() -> {
                if (!pair.equals(checkedPair)) return;
                pairOnAlbum = result;
                if (result) Log.i("DopaminePlayer", "no blend: these songs follow each other on an album");
            });
        }).start();
    }

    private void makeReady(MediaItem next) {
        if (spare == null) spare = buildDeck();
        planned = next;
        spare.blendLevel = 0f;
        spare.exo.setPauseAtEndOfMediaItems(false);
        spare.exo.setPlayWhenReady(false);
        spare.exo.setAudioAttributes(MUSIC, true);
        spare.exo.setPlaybackParameters(player.getPlaybackParameters());
        spare.exo.setMediaItem(next, 0);
        spare.exo.prepare();
        applySongGain(spare);
        // The old song has to stop at its end instead of starting the next one itself.
        armSongEnd();
    }

    /** No blend after all: the player goes on to the next song by itself. */
    private void dropPlan() {
        if (planned == null) return;
        planned = null;
        if (spare != null && spare != fading) {
            spare.exo.stop();
            spare.exo.clearMediaItems();
        }
        armSongEnd();
    }

    private void giveUpBlend() {
        MediaItem item = player.getCurrentMediaItem();
        if (item != null && planned != null) unblendablePair = item.mediaId + "\n" + planned.mediaId;
        dropPlan();
    }

    private void startBlend(int nextIndex, long lengthMs) {
        Deck from = deck;
        Deck to = spare;
        if (to == null) return;
        // The whole queue moves along, as it is now.
        MediaItem item = from.exo.getMediaItemAt(nextIndex);
        List<MediaItem> before = new ArrayList<>();
        for (int i = Math.max(0, nextIndex - HISTORY); i < nextIndex; i++) before.add(from.exo.getMediaItemAt(i));
        List<MediaItem> after = new ArrayList<>();
        for (int i = nextIndex + 1; i < from.exo.getMediaItemCount(); i++) after.add(from.exo.getMediaItemAt(i));
        to.exo.replaceMediaItem(0, item);
        if (!after.isEmpty()) to.exo.addMediaItems(after);
        to.exo.addMediaItems(0, before);
        to.exo.setPlaybackParameters(from.exo.getPlaybackParameters());

        blendFromMs = from.exo.getCurrentPosition();
        blendLengthMs = lengthMs;
        blendProgress = 0f;
        blendSteppedAt = SystemClock.elapsedRealtime();
        fadingEnded = false;
        // The old song lets go of the sound focus first; otherwise the new one would pause it.
        from.exo.setAudioAttributes(MUSIC, false);
        to.exo.play();

        fading = from;
        spare = from;
        deck = to;
        player = to.exo;
        planned = null;
        session.setPlayer(to.controls);
        Log.i("DopaminePlayer", "blending for " + lengthMs + " ms into " + item.mediaId);
        songStarted(item, "auto", lengthMs);
        ticker.removeCallbacks(tick);
        ticker.postDelayed(tick, 3000);
    }

    private long stepBlend() {
        long now = SystemClock.elapsedRealtime();
        float target = 1f;
        if (!fadingEnded) target = (fading.exo.getCurrentPosition() - blendFromMs) / (float) blendLengthMs;
        blendProgress = Crossfade.advance(blendProgress, target, now - blendSteppedAt, blendLengthMs);
        blendSteppedAt = now;
        if (blendProgress >= 1f) {
            Log.i("DopaminePlayer", "blend done");
            stopBlend();
            return 1000;
        }
        fading.blendLevel = Crossfade.endingVolume(blendProgress);
        deck.blendLevel = Crossfade.startingVolume(blendProgress);
        applyVolume();
        return BLEND_STEP_MS;
    }

    /** The old song is gone, whether it had faded out or not; the new one is at full volume. */
    private void stopBlend() {
        if (fading == null) return;
        Deck old = fading;
        fading = null;
        old.blendLevel = 0f;
        deck.blendLevel = 1f;
        applyVolume();
        old.exo.stop();
        old.exo.clearMediaItems();
    }

    /** Pausing during a blend pauses both songs, and playing goes on with both. */
    private void followPause() {
        if (fading == null || fadingEnded) return;
        fading.exo.setPlayWhenReady(
            player.getPlayWhenReady() && player.getPlaybackSuppressionReason() == Player.PLAYBACK_SUPPRESSION_REASON_NONE);
    }


    // ---- Android Auto, the notification and the lock screen ----

    private static final String TOGGLE_LOVE = "io.github.taldav12.dopamine.TOGGLE_LOVE";
    private final SessionCommand loveCommand = new SessionCommand(TOGGLE_LOVE, Bundle.EMPTY);
    /** Songs from the car are on their way into the player; the app hears once they're there. */
    private boolean externalQueuePending;

    private final class LibraryCallback implements MediaLibrarySession.Callback {
        @NonNull
        @Override
        public MediaSession.ConnectionResult onConnect(@NonNull MediaSession s, @NonNull MediaSession.ControllerInfo controller) {
            // The heart, and "+5 min" while a sleep timer runs, next to the usual buttons.
            SessionCommands commands = MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon()
                .add(addFiveCommand)
                .add(loveCommand)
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
            if (TOGGLE_LOVE.equals(command.customAction)) {
                toggleLove();
                return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
            }
            return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_ERROR_NOT_SUPPORTED));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetLibraryRoot(
            @NonNull MediaLibrarySession s,
            @NonNull MediaSession.ControllerInfo browser,
            @Nullable LibraryParams params
        ) {
            // Covers in a grid for albums and artists, songs as a list.
            Bundle extras = new Bundle();
            extras.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM);
            extras.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM);
            LibraryParams rootParams = new LibraryParams.Builder().setExtras(extras).build();
            return Futures.immediateFuture(LibraryResult.ofItem(carLibrary().root(), rootParams));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetItem(
            @NonNull MediaLibrarySession s,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String mediaId
        ) {
            MediaItem item = carLibrary().itemFor(mediaId);
            if (item == null) return Futures.immediateFuture(LibraryResult.<MediaItem>ofError(SessionError.ERROR_BAD_VALUE));
            return Futures.immediateFuture(LibraryResult.ofItem(item, null));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetChildren(
            @NonNull MediaLibrarySession s,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String parentId,
            int page,
            int pageSize,
            @Nullable LibraryParams params
        ) {
            List<MediaItem> children = carLibrary().children(parentId);
            if (children == null) return Futures.immediateFuture(LibraryResult.<ImmutableList<MediaItem>>ofError(SessionError.ERROR_BAD_VALUE));
            return Futures.immediateFuture(LibraryResult.ofItemList(page(children, page, pageSize), params));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<Void>> onSearch(
            @NonNull MediaLibrarySession s,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String query,
            @Nullable LibraryParams params
        ) {
            s.notifySearchResultChanged(browser, query, carLibrary().search(query).size(), params);
            return Futures.immediateFuture(LibraryResult.ofVoid());
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetSearchResult(
            @NonNull MediaLibrarySession s,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String query,
            int page,
            int pageSize,
            @Nullable LibraryParams params
        ) {
            return Futures.immediateFuture(LibraryResult.ofItemList(page(carLibrary().search(query), page, pageSize), params));
        }

        /**
         * Something to play. The app sends songs ready to play (with their file); the car sends
         * the id of what you tapped (or what you asked for by voice), which becomes a whole list:
         * tapping a song plays its album or playlist from that song.
         */
        @NonNull
        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onSetMediaItems(
            @NonNull MediaSession s,
            @NonNull MediaSession.ControllerInfo controller,
            @NonNull List<MediaItem> mediaItems,
            int startIndex,
            long startPositionMs
        ) {
            if (isOwnApp(controller) || allReadyToPlay(mediaItems)) {
                return MediaLibrarySession.Callback.super.onSetMediaItems(s, controller, mediaItems, startIndex, startPositionMs);
            }
            int at = startIndex == C.INDEX_UNSET ? 0 : Math.max(0, Math.min(startIndex, mediaItems.size() - 1));
            CarLibrary.Playable playable = mediaItems.isEmpty() ? null : resolveRequest(mediaItems.get(at));
            if (playable == null) return Futures.immediateFailedFuture(new UnsupportedOperationException("Nothing to play"));
            externalQueuePending = true;
            return Futures.immediateFuture(new MediaSession.MediaItemsWithStartPosition(playable.items, playable.startIndex, C.TIME_UNSET));
        }

        @NonNull
        @Override
        public ListenableFuture<List<MediaItem>> onAddMediaItems(
            @NonNull MediaSession s,
            @NonNull MediaSession.ControllerInfo controller,
            @NonNull List<MediaItem> mediaItems
        ) {
            if (allReadyToPlay(mediaItems)) return MediaLibrarySession.Callback.super.onAddMediaItems(s, controller, mediaItems);
            // Added from the car: each tapped song (or the songs of a tapped list).
            List<MediaItem> out = new ArrayList<>();
            for (MediaItem item : mediaItems) {
                if (item.localConfiguration != null) {
                    out.add(item);
                    continue;
                }
                CarLibrary.Playable playable = resolveRequest(item);
                if (playable == null) continue;
                if (item.mediaId.startsWith("song:")) out.add(playable.items.get(playable.startIndex));
                else out.addAll(playable.items);
            }
            if (!isOwnApp(controller) && !out.isEmpty()) externalQueuePending = true;
            return Futures.immediateFuture(out);
        }

        /** Android (or the car) asks to carry on where you left off, maybe after a restart. */
        @NonNull
        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onPlaybackResumption(
            @NonNull MediaSession s,
            @NonNull MediaSession.ControllerInfo controller
        ) {
            PlayerMemory.Saved saved = PlayerMemory.load(PlaybackService.this);
            if (saved == null) return Futures.immediateFailedFuture(new UnsupportedOperationException("Nothing played yet"));
            CarLibrary lib = carLibrary();
            List<MediaItem> items = new ArrayList<>();
            int start = 0;
            for (int i = 0; i < saved.paths.size(); i++) {
                String path = saved.paths.get(i);
                if (!new File(path).exists()) continue;
                if (i == saved.index) start = items.size();
                items.add(lib.playerItem(path));
            }
            if (items.isEmpty()) return Futures.immediateFailedFuture(new UnsupportedOperationException("Nothing to resume"));
            externalQueuePending = true;
            return Futures.immediateFuture(new MediaSession.MediaItemsWithStartPosition(items, start, saved.positionMs));
        }
    }

    private CarLibrary carLibrary() {
        return CarLibrary.get(this);
    }

    @Nullable
    private CarLibrary.Playable resolveRequest(MediaItem item) {
        String query = item.requestMetadata.searchQuery;
        if (query != null) return carLibrary().resolveSearch(query);
        if (item.mediaId.isEmpty()) return null;
        return carLibrary().resolve(item.mediaId);
    }

    private boolean isOwnApp(MediaSession.ControllerInfo controller) {
        return getPackageName().equals(controller.getPackageName());
    }

    private static boolean allReadyToPlay(List<MediaItem> items) {
        if (items.isEmpty()) return false;
        for (MediaItem item : items) if (item.localConfiguration == null) return false;
        return true;
    }

    private static List<MediaItem> page(List<MediaItem> all, int page, int pageSize) {
        int size = Math.max(1, pageSize);
        long from = (long) Math.max(0, page) * size;
        if (from >= all.size()) return new ArrayList<>();
        return new ArrayList<>(all.subList((int) from, (int) Math.min(all.size(), from + size)));
    }

    private void reportQueueReplaced() {
        MediaItem item = player == null ? null : player.getCurrentMediaItem();
        if (item != null && listener != null) listener.onQueueReplaced(item.mediaId);
    }

    /** The app sent a new library: the car reloads what it shows. */
    void carLibraryChanged() {
        if (session == null) return;
        session.notifyChildrenChanged(CarLibrary.ROOT, 0, null);
        for (String tab : new String[] { "recent", "playlists", "albums", "artists", "genres" }) {
            session.notifyChildrenChanged("tab:" + tab, 0, null);
        }
    }

    /** The heart from the car, notification or lock screen. */
    private void toggleLove() {
        MediaItem item = player == null ? null : player.getCurrentMediaItem();
        if (item == null) return;
        boolean loved = !isLovedNow();
        WidgetState.setLoved(this, item.mediaId, loved);
        WidgetUpdater.updateAll(this);
        updateButtons();
        // Hearts live in the app's data: it saves the change now, or when it next starts.
        if (hasAppListener()) sendButton("toggleLove");
        else PlayerMemory.addPendingLove(this, item.mediaId, loved);
    }

    /** Whether the playing song is a favorite, as far as the player knows. */
    private boolean isLovedNow() {
        MediaItem item = player == null ? null : player.getCurrentMediaItem();
        if (item == null) return false;
        WidgetState w = WidgetState.load(this);
        if (item.mediaId.equals(w.path)) return w.isLoved;
        return item.mediaMetadata.extras != null && item.mediaMetadata.extras.getBoolean("loved", false);
    }

    /** Extra buttons: the heart, and "+5 min" while a timed sleep timer runs. */
    void updateButtons() {
        if (session == null || player == null) return;
        List<CommandButton> buttons = new ArrayList<>();
        if (player.getCurrentMediaItem() != null) {
            boolean loved = isLovedNow();
            buttons.add(new CommandButton.Builder(loved ? CommandButton.ICON_HEART_FILLED : CommandButton.ICON_HEART_UNFILLED)
                .setDisplayName(loved ? "Remove from favorites" : "Add to favorites")
                .setSessionCommand(loveCommand)
                .build());
        }
        if (SLEEP_TIME.equals(sleepMode)) {
            buttons.add(new CommandButton.Builder(CommandButton.ICON_UNDEFINED)
                .setCustomIconResId(R.drawable.ic_sleep_add)
                .setDisplayName("+5 min")
                .setSessionCommand(addFiveCommand)
                .build());
        }
        session.setMediaButtonPreferences(ImmutableList.copyOf(buttons));
    }

    /**
     * A song whose file is broken or gone is passed over, also while the app is asleep. Returns
     * false when the player can't go on by itself; the app decides then.
     */
    private boolean skipUnplayable(PlaybackException error) {
        // Only when the song is to blame: its file can't be read, understood or decoded.
        boolean songAtFault = error.errorCode >= PlaybackException.ERROR_CODE_IO_UNSPECIFIED
            && error.errorCode < PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED;
        // Played for a while before it broke off: not one of a row of missing songs.
        if (player.getCurrentPosition() > 5000) unplayableInARow = 0;
        if (!songAtFault || !player.getPlayWhenReady() || !player.hasNextMediaItem() || ++unplayableInARow > MAX_UNPLAYABLE) {
            unplayableInARow = 0;
            return false;
        }
        pendingSkipReason = "error";
        player.seekToNextMediaItem();
        player.prepare();
        return true;
    }

    /** Remembers what's playing, so Android can offer to carry on later (also after a restart). */
    private void rememberQueue() {
        if (player == null || player.getMediaItemCount() == 0) return;
        int index = player.getCurrentMediaItemIndex();
        int from = Math.max(0, index - 20);
        int to = Math.min(player.getMediaItemCount(), index + 300);
        List<String> paths = new ArrayList<>();
        for (int i = from; i < to; i++) paths.add(player.getMediaItemAt(i).mediaId);
        PlayerMemory.save(this, paths, index - from, player.getCurrentPosition());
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
        updateButtons();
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
        armSongEnd();
        setFadeLevel(1f);
        updateButtons();
        if (wasOn || !finished) reportSleepTimer(finished);
    }

    /** The sleep timer pauses when the playing song ends: for "song", and for "queue" once its last song plays. */
    private boolean stopsAtSongEnd() {
        if (SLEEP_SONG.equals(sleepMode)) return true;
        if (!SLEEP_QUEUE.equals(sleepMode)) return false;
        MediaItem item = player.getCurrentMediaItem();
        return item != null && item.mediaId.equals(sleepLastPath);
    }

    /** Pause when the playing song ends: for the sleep timer, or because the other deck plays the next one. */
    private void armSongEnd() {
        if (player != null) player.setPauseAtEndOfMediaItems(planned != null || stopsAtSongEnd());
    }

    private void setFadeLevel(float level) {
        if (level == fadeLevel) return;
        fadeLevel = level;
        applyVolume();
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
    public MediaLibrarySession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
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
        ticker.removeCallbacks(blendTick);
        if (!SLEEP_OFF.equals(sleepMode)) {
            sleepMode = SLEEP_OFF;
            reportSleepTimer(false);
        }
        if (session != null) {
            session.release();
            session = null;
        }
        planned = null;
        fading = null;
        for (Deck d : new Deck[] {deck, spare}) {
            if (d == null) continue;
            releaseEnhancer(d);
            d.exo.release();
        }
        deck = null;
        spare = null;
        player = null;
        playbackThread.quitSafely();
        WidgetState.setPlaying(this, false, 0, 0);
        WidgetUpdater.updateAll(this);
        super.onDestroy();
    }
}
