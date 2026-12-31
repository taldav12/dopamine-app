package io.github.taldav12.dopamine;

import android.Manifest;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.Context;
import android.database.Cursor;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;

import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.MoreExecutors;

import java.io.File;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Bridge between the Dopamine web app and Android: music library scan (MediaStore), embedded
 * artwork, native playback through PlaybackService, home screen widgets and file export.
 */
@CapacitorPlugin(
    name = "DopamineNative",
    permissions = {
        @Permission(alias = "audio33", strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = "audioLegacy", strings = { Manifest.permission.READ_EXTERNAL_STORAGE }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" })
    }
)
public class DopamineNativePlugin extends Plugin implements PlaybackService.Listener {

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    // The music scan takes a while: covers and lyrics don't wait for it.
    private final ExecutorService scans = Executors.newSingleThreadExecutor();
    // Reading every song's lyrics takes a while too.
    private final ExecutorService lyricsReads = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private ListenableFuture<MediaController> controllerFuture;
    private MediaController controller;

    private String audioAlias() {
        return Build.VERSION.SDK_INT >= 33 ? "audio33" : "audioLegacy";
    }

    @Override
    public void load() {
        PlaybackService.setAppListener(this);
        WidgetUpdater.updateAll(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        PlaybackService.removeAppListener(this);
        WidgetUpdater.updateAll(getContext());
        if (controllerFuture != null) MediaController.releaseFuture(controllerFuture);
        controller = null;
        io.shutdown();
        scans.shutdown();
        lyricsReads.shutdown();
    }

    // ---- Network ----

    @PluginMethod
    public void getNetworkType(PluginCall call) {
        String type = "none";
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            Network active = cm != null ? cm.getActiveNetwork() : null;
            NetworkCapabilities caps = active != null ? cm.getNetworkCapabilities(active) : null;
            if (caps != null) {
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
                    type = "wifi";
                } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
                    type = "cellular";
                } else {
                    type = "other";
                }
                // A metered Wi-Fi hotspot (e.g. tethering from another phone) counts as mobile data.
                if (type.equals("wifi") && !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) type = "cellular";
            }
        } catch (Exception ignored) {
            type = "other";
        }
        call.resolve(new JSObject().put("type", type));
    }

    // ---- Permissions ----

    @PluginMethod
    public void checkAudioPermission(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", getPermissionState(audioAlias()) == PermissionState.GRANTED);
        call.resolve(r);
    }

    @PluginMethod
    public void requestAudioPermission(PluginCall call) {
        if (getPermissionState(audioAlias()) == PermissionState.GRANTED) {
            requestNotificationsThenResolve(call);
            return;
        }
        requestPermissionForAlias(audioAlias(), call, "audioPermissionCallback");
    }

    @PermissionCallback
    private void audioPermissionCallback(PluginCall call) {
        requestNotificationsThenResolve(call);
    }

    private void requestNotificationsThenResolve(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationsPermissionCallback");
            return;
        }
        notificationsPermissionCallback(call);
    }

    @PermissionCallback
    private void notificationsPermissionCallback(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", getPermissionState(audioAlias()) == PermissionState.GRANTED);
        call.resolve(r);
    }

    // ---- Library ----

    @PluginMethod
    public void scanAudio(PluginCall call) {
        scans.execute(() -> {
            try {
                call.resolve(new JSObject().put("tracks", MediaScanner.scan(getContext())));
            } catch (Exception e) {
                call.reject("Scan failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void getEmbeddedArtwork(PluginCall call) {
        String path = call.getString("path", "");
        int maxSize = call.getInt("maxSize", 600);
        io.execute(() -> {
            JSObject r = new JSObject();
            byte[] art = ArtworkReader.read(path, maxSize);
            if (art != null) r.put("base64", Base64.encodeToString(art, Base64.NO_WRAP));
            call.resolve(r);
        });
    }

    /** Tags, sound and file information for the Song details sheet. */
    @PluginMethod
    public void getSongDetails(PluginCall call) {
        String path = call.getString("path", "");
        io.execute(() -> {
            try {
                call.resolve(SongDetails.read(path));
            } catch (Exception e) {
                call.reject("Could not read the song: " + e.getMessage(), e);
            }
        });
    }

    // ---- Playback ----

    private interface ControllerAction {
        void run(MediaController c);
    }

    private void withController(PluginCall call, ControllerAction action) {
        main.post(() -> {
            if (controller != null && controller.isConnected()) {
                runAction(call, action);
                return;
            }
            if (controllerFuture == null) {
                SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), PlaybackService.class));
                controllerFuture = new MediaController.Builder(getContext(), token)
                    .setListener(new MediaController.Listener() {
                        @Override
                        public void onDisconnected(@NonNull MediaController c) {
                            // Android stopped the player: the next command connects to a new one.
                            if (c != controller) return;
                            controller = null;
                            controllerFuture = null;
                        }
                    })
                    .buildAsync();
            }
            ListenableFuture<MediaController> connecting = controllerFuture;
            connecting.addListener(() -> {
                try {
                    controller = connecting.get();
                    runAction(call, action);
                } catch (Exception e) {
                    if (controllerFuture == connecting) controllerFuture = null;
                    call.reject("Player unavailable: " + e.getMessage());
                }
            }, MoreExecutors.directExecutor());
        });
    }

    private void runAction(PluginCall call, ControllerAction action) {
        try {
            action.run(controller);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    private MediaItem toMediaItem(JSObject t) {
        String path = t.getString("path", "");
        // Whether the song is a favorite, so the widget heart is right when the player moves on
        // to it by itself.
        Bundle extras = new Bundle();
        extras.putBoolean("loved", t.optBoolean("loved", false));
        MediaMetadata md = new MediaMetadata.Builder()
            .setExtras(extras)
            .setTitle(t.getString("title", ""))
            .setArtist(t.getString("artist", ""))
            .setAlbumTitle(t.getString("album", ""))
            .setArtworkUri(null)
            .build();
        return new MediaItem.Builder()
            .setMediaId(path)
            .setUri(Uri.fromFile(new File(path)))
            .setMediaMetadata(md)
            .build();
    }

    @PluginMethod
    public void playerLoad(PluginCall call) {
        Log.i("DopaminePlayer", "load " + call.getObject("track", new JSObject()).optString("path"));
        JSObject track = call.getObject("track");
        long position = msOf(call, "positionMs");
        boolean paused = Boolean.TRUE.equals(call.getBoolean("paused", false));
        if (track == null) {
            call.reject("No track");
            return;
        }
        MediaItem item = toMediaItem(track);
        withController(call, c -> {
            c.setMediaItem(item, position);
            c.prepare();
            c.setPlayWhenReady(!paused);
        });
    }

    @PluginMethod
    public void playerSetNext(PluginCall call) {
        // The songs Dopamine's queue says come next, in order. The player moves through them by
        // itself, so music keeps going while the app is asleep in the background.
        List<JSObject> tracks = new ArrayList<>();
        JSArray list = call.getArray("tracks");
        if (list != null) {
            for (int i = 0; i < list.length(); i++) {
                JSONObject o = list.optJSONObject(i);
                if (o == null) continue;
                try {
                    tracks.add(JSObject.fromJSONObject(o));
                } catch (Exception ignored) {
                }
            }
        } else {
            JSObject track = call.getObject("track");
            if (track != null && track.has("path")) tracks.add(track);
        }
        String afterPath = call.getString("afterPath");
        boolean append = Boolean.TRUE.equals(call.getBoolean("append", false));
        Log.i("DopaminePlayer", (append ? "addNext " : "setNext ") + tracks.size() + " songs" + (tracks.isEmpty() ? "" : ", first " + tracks.get(0).optString("path")));
        withController(call, c -> {
            if (append) {
                // More songs after the ones the player already has (the queue moved on by one).
                List<MediaItem> more = new ArrayList<>();
                for (JSObject t : tracks) more.add(toMediaItem(t));
                if (!more.isEmpty()) c.addMediaItems(more);
                return;
            }
            int current = c.getCurrentMediaItemIndex();
            MediaItem playing = c.getCurrentMediaItem();
            int start = 0;
            if (afterPath != null && playing != null && !afterPath.equals(playing.mediaId)) {
                // The player already moved on while the app was asleep: keep what follows it.
                start = -1;
                for (int i = 0; i < tracks.size(); i++) {
                    if (playing.mediaId.equals(tracks.get(i).optString("path"))) {
                        start = i + 1;
                        break;
                    }
                }
                if (start < 0) return;
            }
            int count = c.getMediaItemCount();
            if (count > current + 1) c.removeMediaItems(current + 1, count);
            List<MediaItem> items = new ArrayList<>();
            for (int i = start; i < tracks.size(); i++) items.add(toMediaItem(tracks.get(i)));
            if (!items.isEmpty()) c.addMediaItems(items);
        });
    }

    /**
     * The songs before the playing one in Dopamine's queue, nearest last, so "previous" in the
     * notification, on the widget and lock screen goes to the same song as in the app.
     */
    @PluginMethod
    public void playerSetPrevious(PluginCall call) {
        List<MediaItem> items = new ArrayList<>();
        JSArray list = call.getArray("tracks", new JSArray());
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            try {
                items.add(toMediaItem(JSObject.fromJSONObject(o)));
            } catch (Exception ignored) {
            }
        }
        String beforePath = call.getString("beforePath", "");
        withController(call, c -> {
            MediaItem playing = c.getCurrentMediaItem();
            if (playing == null || !playing.mediaId.equals(beforePath)) {
                throw new IllegalStateException("The player is on another song");
            }
            // The playing song stays as it is; only what comes before it changes.
            int current = c.getCurrentMediaItemIndex();
            if (current > 0) c.removeMediaItems(0, current);
            if (!items.isEmpty()) c.addMediaItems(0, items);
        });
    }

    /** Song volume: { volumes: { path: percent } } for every song that isn't at 100%. */
    @PluginMethod
    public void playerSetSongVolumes(PluginCall call) {
        JSObject volumes = call.getObject("volumes", new JSObject());
        Map<String, Float> gains = new HashMap<>();
        Iterator<String> paths = volumes.keys();
        while (paths.hasNext()) {
            String path = paths.next();
            double percent = volumes.optDouble(path, 100);
            if (percent > 0 && Math.abs(percent - 100) > 0.01) gains.put(path, (float) (percent / 100.0));
        }
        main.post(() -> {
            PlaybackService.setSongGains(gains);
            call.resolve();
        });
    }

    /** Mono audio: { enabled }. Both ears get the same mix, for when you wear one earbud. */
    @PluginMethod
    public void playerSetMono(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        MonoAudioProcessor.set(getContext(), enabled);
        call.resolve();
    }

    /**
     * The bars on Now playing: { run, after } as in the last answer. Answers with where the song is
     * and how loud each bar is at a number of moments, some of them still to come (see SoundLevels).
     */
    @PluginMethod
    public void playerSoundLevels(PluginCall call) {
        int run = call.getInt("run", 0);
        long after = (long) call.getData().optDouble("after", 0);
        main.post(() -> {
            SoundLevels.Batch b = PlaybackService.soundLevels(run, after);
            if (b == null) b = new SoundLevels.Batch();
            JSArray times = new JSArray();
            for (double t : b.timesMs) times.put((Object) t);
            JSObject r = new JSObject();
            r.put("now", b.nowMs);
            r.put("moving", b.moving);
            r.put("run", b.run);
            r.put("last", b.last);
            r.put("times", times);
            r.put("levels", Base64.encodeToString(b.levels, Base64.NO_WRAP));
            call.resolve(r);
        });
    }

    /** Crossfade: { seconds, keepAlbums }. seconds 0 turns it off. */
    @PluginMethod
    public void playerSetCrossfade(PluginCall call) {
        int seconds = (int) Math.round(call.getData().optDouble("seconds", 0));
        boolean keepAlbums = !Boolean.FALSE.equals(call.getBoolean("keepAlbums", true));
        main.post(() -> {
            Crossfade.set(getContext(), seconds, keepAlbums);
            PlaybackService.crossfadeChanged();
            call.resolve();
        });
    }

    @PluginMethod
    public void playerPlay(PluginCall call) {
        withController(call, Player::play);
    }

    @PluginMethod
    public void playerPause(PluginCall call) {
        withController(call, Player::pause);
    }

    @PluginMethod
    public void playerStop(PluginCall call) {
        withController(call, c -> {
            c.stop();
            c.clearMediaItems();
        });
    }

    /** Milliseconds sent from the app; they may arrive as a decimal number. */
    private static long msOf(PluginCall call, String key) {
        double v = call.getData().optDouble(key, 0);
        return Double.isNaN(v) ? 0L : Math.max(0L, Math.round(v));
    }

    @PluginMethod
    public void playerSeek(PluginCall call) {
        long position = msOf(call, "positionMs");
        withController(call, c -> c.seekTo(position));
    }

    @PluginMethod
    public void playerSetVolume(PluginCall call) {
        float volume = call.getFloat("volume", 1f);
        withController(call, c -> c.setVolume(volume));
    }

    @PluginMethod
    public void playerSetRate(PluginCall call) {
        float rate = call.getFloat("rate", 1f);
        withController(call, c -> c.setPlaybackParameters(new PlaybackParameters(rate)));
    }

    @PluginMethod
    public void playerGetState(PluginCall call) {
        main.post(() -> {
            JSObject r = new JSObject();
            Player p = controller != null && controller.isConnected() ? controller : PlaybackService.currentPlayer();
            if (p != null) {
                // Read straight from the music service too, so an app that was just reopened
                // learns what is playing before its own connection is ready.
                MediaItem item = p.getCurrentMediaItem();
                r.put("positionMs", p.getCurrentPosition());
                long d = p.getDuration();
                r.put("durationMs", d > 0 ? d : 0);
                r.put("isPlaying", p.isPlaying());
                r.put("path", item != null ? item.mediaId : "");
            } else {
                r.put("positionMs", 0);
                r.put("durationMs", 0);
                r.put("isPlaying", false);
                r.put("path", "");
            }
            call.resolve(r);
        });
    }

    // ---- Sleep timer (runs in PlaybackService) ----

    /** { mode: "time" | "song" | "queue", minutes?, fade?, lastPath? } */
    @PluginMethod
    public void sleepTimerStart(PluginCall call) {
        String mode = call.getString("mode", PlaybackService.SLEEP_TIME);
        double minutes = call.getData().optDouble("minutes", 30);
        boolean fade = Boolean.TRUE.equals(call.getBoolean("fade", true));
        String lastPath = call.getString("lastPath");
        withSleepTimer(call, s -> s.startSleepTimer(mode, Double.isNaN(minutes) ? 30 : Math.round(minutes), fade, lastPath));
    }

    /** { minutes }: more time on the timer. */
    @PluginMethod
    public void sleepTimerAdd(PluginCall call) {
        double minutes = call.getData().optDouble("minutes", 5);
        withSleepTimer(call, s -> s.addSleepMinutes(Double.isNaN(minutes) ? 5 : Math.round(minutes)));
    }

    @PluginMethod
    public void sleepTimerCancel(PluginCall call) {
        withSleepTimer(call, PlaybackService::cancelSleepTimer);
    }

    @PluginMethod
    public void sleepTimerGet(PluginCall call) {
        withSleepTimer(call, s -> {});
    }

    private interface SleepAction {
        void run(PlaybackService service);
    }

    /** Runs on the main thread and answers with the timer as it is afterwards. */
    private void withSleepTimer(PluginCall call, SleepAction action) {
        main.post(() -> {
            PlaybackService s = PlaybackService.getInstance();
            if (s == null) {
                // The music service isn't running, so no timer is either.
                call.resolve(sleepState(PlaybackService.SLEEP_OFF, 0, 0, false, false));
                return;
            }
            action.run(s);
            call.resolve(sleepState(s.getSleepMode(), s.getSleepRemainingMs(), s.getSleepTotalMs(), s.getSleepFade(), false));
        });
    }

    private static JSObject sleepState(String mode, long remainingMs, long totalMs, boolean fade, boolean finished) {
        JSObject r = new JSObject();
        r.put("mode", mode);
        r.put("remainingMs", remainingMs);
        r.put("totalMs", totalMs);
        r.put("fade", fade);
        r.put("finished", finished);
        return r;
    }

    // Events from PlaybackService (always on the main thread).

    @Override
    public void onQueueReplaced(String path) {
        Log.i("DopaminePlayer", "new songs from outside the app, playing " + path);
        notifyListeners("playerQueueReplaced", new JSObject().put("path", path), true);
    }

    @Override
    public void onSleepTimer(String mode, long remainingMs, long totalMs, boolean fade, boolean finished) {
        Log.i("DopaminePlayer", "sleep timer " + mode + (finished ? " (finished)" : ""));
        notifyListeners("sleepTimer", sleepState(mode, remainingMs, totalMs, fade, finished), true);
    }

    @Override
    public void onEnded(String path) {
        Log.i("DopaminePlayer", "ended " + path);
        notifyListeners("playerEnded", new JSObject().put("path", path));
    }

    @Override
    public void onTransitioned(String path, String reason, long blendMs) {
        Log.i("DopaminePlayer", "transitioned (" + reason + ") " + path);
        // "at": when the song changed, so play counts stay right if the app was asleep.
        notifyListeners(
            "playerTransitioned",
            new JSObject().put("path", path).put("at", System.currentTimeMillis()).put("reason", reason).put("blendMs", blendMs),
            true
        );
    }

    @Override
    public void onError(String path, PlaybackException error) {
        JSObject e = new JSObject();
        e.put("path", path);
        e.put("message", error.getMessage());
        notifyListeners("playerError", e);
    }

    @Override
    public void onStateChanged(boolean isPlaying, boolean playWhenReady, long positionMs) {
        JSObject e = new JSObject();
        e.put("isPlaying", isPlaying);
        e.put("playWhenReady", playWhenReady);
        e.put("positionMs", positionMs);
        // "at": when it happened, so listening time stays right if the app was asleep.
        e.put("at", System.currentTimeMillis());
        notifyListeners("playerState", e);
    }

    @Override
    public void onButton(String button) {
        notifyListeners("mediaButton", new JSObject().put("button", button), true);
    }

    // ---- Widgets ----

    @PluginMethod
    public void updateWidgets(PluginCall call) {
        WidgetState.save(getContext(), call.getData());
        WidgetUpdater.updateAll(getContext());
        // The heart in the car and the notification follows the app's.
        main.post(() -> {
            PlaybackService s = PlaybackService.getInstance();
            if (s != null) s.updateButtons();
        });
        call.resolve();
    }

    // ---- Android Auto ----

    /** { json }: the library as the car shows it (see car-library.ts). */
    @PluginMethod
    public void carSetLibrary(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("No library");
            return;
        }
        io.execute(() -> {
            try {
                CarLibrary.save(getContext(), json);
                main.post(() -> {
                    PlaybackService s = PlaybackService.getInstance();
                    if (s != null) s.carLibraryChanged();
                });
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not save the library for the car: " + e.getMessage());
            }
        });
    }

    /** Hearts tapped in the car while the app wasn't running: { loves: [{ path, loved }] }. */
    @PluginMethod
    public void carTakePendingLoves(PluginCall call) {
        JSONObject pending = PlayerMemory.takePendingLoves(getContext());
        JSArray loves = new JSArray();
        for (String path : PlayerMemory.keys(pending)) {
            loves.put(new JSObject().put("path", path).put("loved", pending.optBoolean(path, false)));
        }
        call.resolve(new JSObject().put("loves", loves));
    }

    /** The songs the player holds (played ones too) and the index of the one playing. */
    @PluginMethod
    public void playerGetQueue(PluginCall call) {
        main.post(() -> {
            Player p = controller != null && controller.isConnected() ? controller : PlaybackService.currentPlayer();
            JSArray paths = new JSArray();
            int index = -1;
            if (p != null) {
                for (int i = 0; i < p.getMediaItemCount(); i++) paths.put(p.getMediaItemAt(i).mediaId);
                index = p.getMediaItemCount() > 0 ? p.getCurrentMediaItemIndex() : -1;
            }
            call.resolve(new JSObject().put("paths", paths).put("index", index));
        });
    }

    @PluginMethod
    public void getPendingLaunchAction(PluginCall call) {
        JSObject r = new JSObject();
        String action = WidgetActions.takePendingLaunchAction();
        if (action != null) r.put("action", action);
        call.resolve(r);
    }

    @PluginMethod
    public void getSharedText(PluginCall call) {
        JSObject r = new JSObject();
        String text = MainActivity.takeSharedText();
        if (text != null) r.put("text", text);
        call.resolve(r);
    }

    @PluginMethod
    public void getClipboardText(PluginCall call) {
        JSObject r = new JSObject();
        try {
            ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            ClipData clip = cm != null ? cm.getPrimaryClip() : null;
            if (clip != null && clip.getItemCount() > 0) {
                CharSequence text = clip.getItemAt(0).coerceToText(getContext());
                if (text != null) r.put("text", text.toString());
            }
        } catch (Exception e) {
            Log.w("DopamineNative", "clipboard", e);
        }
        call.resolve(r);
    }

    @PluginMethod
    public void setClipboardText(PluginCall call) {
        try {
            ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            cm.setPrimaryClip(ClipData.newPlainText("Dopamine", call.getString("text", "")));
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not copy: " + e.getMessage(), e);
        }
    }

    // ---- Files and links ----

    /** One song's lyrics: from the file next to it, else from its own tags (fromTags); or needsAccess when the app may not look there. */
    @PluginMethod
    public void readLyricsFile(PluginCall call) {
        String path = call.getString("path", "");
        io.execute(() -> {
            try {
                call.resolve(lyricsOf(path));
            } catch (Exception e) {
                call.reject("Could not read lyrics: " + e.getMessage(), e);
            }
        });
    }

    /** The same for several songs, in the order they were asked for. Doesn't hold up the lyrics on screen. */
    @PluginMethod
    public void readLyricsOfSongs(PluginCall call) {
        JSArray paths = call.getArray("paths", new JSArray());
        lyricsReads.execute(() -> {
            JSArray songs = new JSArray();
            for (int i = 0; i < paths.length(); i++) {
                try {
                    songs.put(lyricsOf(paths.optString(i, "")));
                } catch (Exception e) {
                    songs.put(new JSObject());
                }
            }
            JSObject ret = new JSObject();
            ret.put("songs", songs);
            call.resolve(ret);
        });
    }

    private JSObject lyricsOf(String path) {
        LyricsFiles.Result r = LyricsFiles.read(getContext(), path);
        JSObject ret = new JSObject();
        ret.put("needsAccess", r.needsAccess);
        if (r.text != null && !r.text.trim().isEmpty()) {
            ret.put("text", r.text);
            return ret;
        }
        String words = SongTags.read(path).lyricsText;
        if (!words.isEmpty()) {
            ret.put("text", words);
            ret.put("fromTags", true);
        }
        return ret;
    }

    /** Folders the app may read lyrics files from. */
    @PluginMethod
    public void getLyricsFolders(PluginCall call) {
        JSArray folders = new JSArray();
        for (String f : LyricsFiles.grantedFolders(getContext())) folders.put(f);
        call.resolve(new JSObject().put("folders", folders));
    }

    /** Lets the user pick the music folder (once): Android remembers the choice. */
    @PluginMethod
    public void pickLyricsFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        if (Build.VERSION.SDK_INT >= 26) intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, LyricsFiles.musicFolderUri());
        startActivityForResult(call, intent, "lyricsFolderPicked");
    }

    @ActivityCallback
    private void lyricsFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri tree = data != null ? data.getData() : null;
        if (result.getResultCode() != android.app.Activity.RESULT_OK || tree == null) {
            call.resolve(new JSObject().put("granted", false));
            return;
        }
        try {
            getContext().getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException e) {
            call.resolve(new JSObject().put("granted", false));
            return;
        }
        JSArray folders = new JSArray();
        for (String f : LyricsFiles.grantedFolders(getContext())) folders.put(f);
        call.resolve(new JSObject().put("granted", true).put("folders", folders));
    }

    @PluginMethod
    public void forgetLyricsFolders(PluginCall call) {
        LyricsFiles.forgetFolders(getContext());
        call.resolve();
    }

    /**
     * Saves a file where the person can find it: Downloads/Dopamine, or Pictures/Dopamine for
     * pictures (collection "pictures"), so they show up in the gallery. The content is either
     * text or base64 bytes.
     */
    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String name = call.getString("fileName", "export.txt");
        String mime = call.getString("mimeType", "text/plain");
        String text = call.getString("text", "");
        String base64 = call.getString("base64");
        boolean pictures = "pictures".equals(call.getString("collection", "downloads"));
        io.execute(() -> {
            try {
                byte[] bytes = base64 != null ? Base64.decode(base64, Base64.DEFAULT) : text.getBytes(StandardCharsets.UTF_8);
                Uri uri;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContext().getContentResolver();
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                    v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH, (pictures ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS) + "/Dopamine");
                    Uri collection = pictures ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    uri = cr.insert(collection, v);
                    if (uri == null) throw new IllegalStateException("Could not create file");
                    try (OutputStream os = cr.openOutputStream(uri)) {
                        if (os == null) throw new IllegalStateException("Could not open file");
                        os.write(bytes);
                    }
                } else {
                    File dir = new File(getContext().getExternalFilesDir(null), "exports");
                    //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                    File f = new File(dir, name);
                    java.nio.file.Files.write(f.toPath(), bytes);
                    uri = Uri.fromFile(f);
                }
                call.resolve(new JSObject().put("uri", uri.toString()));
            } catch (Exception e) {
                call.reject("Export failed: " + e.getMessage(), e);
            }
        });
    }

    /** Opens Android's share sheet for a file (base64 bytes), e.g. the stats picture. */
    @PluginMethod
    public void shareFile(PluginCall call) {
        String name = call.getString("fileName", "share.png");
        String mime = call.getString("mimeType", "image/png");
        String base64 = call.getString("base64", "");
        String title = call.getString("title", "Share");
        io.execute(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "shared");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                // Only the latest shared file is kept.
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
                    f.delete();
                File f = new File(dir, name);
                java.nio.file.Files.write(f.toPath(), Base64.decode(base64, Base64.DEFAULT));
                Uri uri = androidx.core.content.FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(android.content.ClipData.newRawUri(name, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, title);
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                main.post(() -> {
                    try {
                        getContext().startActivity(chooser);
                        call.resolve();
                    } catch (Exception e) {
                        call.reject("No app to share with", e);
                    }
                });
            } catch (Exception e) {
                call.reject("Share failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("No app to open link");
        }
    }

    @SuppressWarnings("unused")
    static JSArray emptyArray() {
        return new JSArray();
    }

    @NonNull
    @Override
    public String toString() {
        return "DopamineNativePlugin";
    }
}
