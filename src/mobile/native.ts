import { registerPlugin, PluginListenerHandle } from '@capacitor/core';

export interface MediaTrack {
    id: number;
    path: string;
    title: string;
    album: string;
    artist: string;
    /** The artist tag split into names (filled in by the app after the scan, see splitArtistTag). */
    artists?: string[];
    albumArtist: string;
    composer: string;
    /** All the song's genres, with ";" between them. */
    genre: string;
    /** The genre as Android reports it: only one, also for songs with several. */
    androidGenre?: string;
    year: number;
    trackNumber: number;
    discNumber: number;
    duration: number; // ms
    size: number; // bytes
    dateAdded: number; // ms since epoch
    dateModified: number; // ms since epoch
    bitrate: number; // bits per second
    sampleRate: number;
    mimeType: string;
}

/** What a music file says about itself (SongDetails.java). Text is empty and numbers 0 or missing when unknown. */
export interface SongFileDetails {
    title: string;
    artist: string;
    album: string;
    albumArtist: string;
    /** As written in the file, so several can be in one: "Hip House; Dance". */
    genre: string;
    year: string;
    /** "1" or "1/10" */
    track: string;
    disc: string;
    composer: string;
    bpm: string;
    /** The file holds lyrics. */
    lyrics: boolean;
    /** "ID3v2.3", "Vorbis comments", "MP4", "ID3v1" */
    tagType: string;
    coverWidth?: number;
    coverHeight?: number;
    coverType?: string;
    mimeType: string;
    codec?: string;
    bitrate: number; // bits per second
    sampleRate?: number;
    bitDepth: number;
    channels?: number;
    durationMs: number;
    size: number; // bytes
    modified: number; // ms since epoch
}

export interface NowPlayingInfo {
    path: string;
    title: string;
    artist: string;
    album: string;
    durationMs: number;
    /** A favorite: lets the widget show the right heart when the player moves on by itself. */
    loved?: boolean;
}

export interface WidgetState {
    path: string;
    title: string;
    artist: string;
    album: string;
    artworkBase64?: string;
    isPlaying: boolean;
    isLoved: boolean;
    isShuffle: boolean;
    positionMs: number;
    durationMs: number;
    backgroundOpacity: number;
}

export type MediaButton = 'next' | 'previous' | 'toggleLove' | 'toggleShuffle' | 'playPause';

/**
 * The sleep timer, which runs in the phone's player so it keeps counting with the screen off.
 * "time" stops after a number of minutes, "song" when the playing song ends, "queue" when the
 * queue's last song ends. remainingMs and totalMs are for "time" only.
 */
export type SleepTimerMode = 'off' | 'time' | 'song' | 'queue';

export interface SleepTimerState {
    mode: SleepTimerMode;
    remainingMs: number;
    totalMs: number;
    /** Fades out over the last minute ("time" only). */
    fade: boolean;
    /** Sent once when the timer ran out and paused the music. */
    finished?: boolean;
}

/** How the playing song sounds, for the bars on Now playing. All times are on one clock, in ms. */
export interface SoundLevelsBatch {
    /** Where the song is now, negative when that isn't known. */
    now: number;
    /** Whether the song is moving on (not paused). */
    moving: boolean;
    /** Another number after a jump: pictures from before it are never heard. */
    run: number;
    /** The number of the newest picture. */
    last: number;
    /** When each picture is heard; most are still to come. */
    times: number[];
    /** Base64: 32 bytes for each time, low notes first, 0 (silent) to 255. */
    levels: string;
}

export interface DopamineNativePlugin {
    checkAudioPermission(): Promise<{ granted: boolean }>;
    requestAudioPermission(): Promise<{ granted: boolean }>;
    scanAudio(): Promise<{ tracks: MediaTrack[] }>;
    getEmbeddedArtwork(options: { path: string; maxSize?: number }): Promise<{ base64?: string }>;
    /** Reads one file's tags, sound and file information. Rejects when the file isn't there. */
    getSongDetails(options: { path: string }): Promise<SongFileDetails>;
    /** How the phone is connected right now. */
    getNetworkType(): Promise<{ type: 'wifi' | 'cellular' | 'other' | 'none' }>;

    playerLoad(options: { track: NowPlayingInfo; positionMs: number; paused: boolean }): Promise<void>;
    /**
     * Songs to play after the current one, in order. The native player moves through them on its
     * own, so music keeps going while the app is asleep in the background. `afterPath` is the song
     * the app thinks is playing; if the player has already moved on, it keeps only what follows.
     * With `append`, the songs are added after the ones the player already has.
     */
    /** The songs before the playing one, nearest last. Fails when the player is no longer on `beforePath`. */
    playerSetPrevious(options: { tracks: NowPlayingInfo[]; beforePath: string }): Promise<void>;
    playerSetNext(options: { track?: NowPlayingInfo; tracks?: NowPlayingInfo[]; afterPath?: string; append?: boolean }): Promise<void>;
    /** Song volume: the level of every song that isn't at 100% (path → percent, 50 to 200). */
    playerSetSongVolumes(options: { volumes: Record<string, number> }): Promise<void>;
    /** Mono audio: both ears get the same mix (for one earbud). Remembered by the player. */
    playerSetMono(options: { enabled: boolean }): Promise<void>;
    /** The bars on Now playing: the pictures after `after` (`last` of the answer before), and `run` as it was then. */
    playerSoundLevels(options: { run: number; after: number }): Promise<SoundLevelsBatch>;
    /** Crossfade: how long songs blend into each other (0: off), and whether albums are left alone. Remembered by the player. */
    playerSetCrossfade(options: { seconds: number; keepAlbums: boolean }): Promise<void>;
    playerPlay(): Promise<void>;
    playerPause(): Promise<void>;
    playerStop(): Promise<void>;
    playerSeek(options: { positionMs: number }): Promise<void>;
    playerSetVolume(options: { volume: number }): Promise<void>;
    playerSetRate(options: { rate: number }): Promise<void>;
    playerGetState(): Promise<{ positionMs: number; durationMs: number; isPlaying: boolean; path: string }>;

    updateWidgets(options: WidgetState): Promise<void>;
    /**
     * Saves a file to Downloads/Dopamine, or Pictures/Dopamine with collection "pictures".
     * The content is `text`, or `base64` for bytes such as a picture.
     */
    saveToDownloads(options: {
        fileName: string;
        mimeType: string;
        text?: string;
        base64?: string;
        collection?: 'downloads' | 'pictures';
    }): Promise<{ uri: string }>;
    /** Opens the phone's share sheet for a file (bytes as base64). */
    shareFile(options: { fileName: string; mimeType: string; base64: string; title?: string }): Promise<void>;
    /** Starts the sleep timer, or replaces the one running. lastPath: the queue's last song, for "queue". */
    sleepTimerStart(options: { mode: Exclude<SleepTimerMode, 'off'>; minutes?: number; fade?: boolean; lastPath?: string }): Promise<SleepTimerState>;
    /** More time on the timer (a new timed timer after "end of song" or "end of queue"). */
    sleepTimerAdd(options: { minutes: number }): Promise<SleepTimerState>;
    sleepTimerCancel(): Promise<SleepTimerState>;
    sleepTimerGet(): Promise<SleepTimerState>;
    /**
     * Android Auto: the library as the car shows it (see car-library.ts), as JSON. The player
     * service keeps a copy, so the car can browse even while the app isn't running.
     */
    carSetLibrary(options: { json: string }): Promise<void>;
    /** Hearts changed from the car while the app wasn't running; taking them clears the list. */
    carTakePendingLoves(): Promise<{ loves: Array<{ path: string; loved: boolean }> }>;
    /** The songs the player holds (played ones included) and which one is playing. */
    playerGetQueue(): Promise<{ paths: string[]; index: number }>;
    /**
     * The lyrics file (.lrc) next to a song. needsAccess: Android doesn't let the app look in the
     * song's folder until the user picks it once (pickLyricsFolder). Without a file, the lyrics in
     * the song's own tags (fromTags).
     */
    readLyricsFile(options: { path: string }): Promise<{ text?: string; fromTags?: boolean; needsAccess?: boolean }>;
    /** The same for several songs, in the order they were asked for. */
    readLyricsOfSongs(options: { paths: string[] }): Promise<{ songs: Array<{ text?: string; fromTags?: boolean }> }>;
    /** Folders the app may read lyrics files from, as paths. */
    getLyricsFolders(): Promise<{ folders: string[] }>;
    /** Asks the user to pick their music folder, which Android then lets the app read. */
    pickLyricsFolder(): Promise<{ granted: boolean; folders?: string[] }>;
    forgetLyricsFolders(): Promise<void>;
    openUrl(options: { url: string }): Promise<void>;
    getPendingLaunchAction(): Promise<{ action?: string }>;
    /** Text shared to Dopamine from another app (a Spotify playlist link); taking it clears it. */
    getSharedText(): Promise<{ text?: string }>;
    /** What's on the clipboard, if it's text. */
    getClipboardText(): Promise<{ text?: string }>;
    setClipboardText(options: { text: string }): Promise<void>;

    addListener(event: 'playerEnded', fn: (e: { path: string }) => void): Promise<PluginListenerHandle>;
    /** `blendMs`: how long the song before it is still heard while it fades out (crossfade), 0 for not. */
    addListener(
        event: 'playerTransitioned',
        fn: (e: { path: string; at?: number; reason?: 'auto' | 'next' | 'previous' | 'error'; blendMs?: number }) => void,
    ): Promise<PluginListenerHandle>;
    addListener(event: 'playerError', fn: (e: { path: string; message: string }) => void): Promise<PluginListenerHandle>;
    addListener(
        event: 'playerState',
        fn: (e: { isPlaying: boolean; playWhenReady?: boolean; positionMs: number; at?: number }) => void,
    ): Promise<PluginListenerHandle>;
    addListener(event: 'mediaButton', fn: (e: { button: MediaButton }) => void): Promise<PluginListenerHandle>;
    addListener(event: 'sleepTimer', fn: (e: SleepTimerState) => void): Promise<PluginListenerHandle>;
    /** Something other than the app (Android Auto) gave the player a new list of songs. */
    addListener(event: 'playerQueueReplaced', fn: (e: { path: string }) => void): Promise<PluginListenerHandle>;
}

// One shared browser stand-in (Capacitor may ask for it several times while it loads).
let webInstance: Promise<unknown> | undefined;

export const DopamineNative = registerPlugin<DopamineNativePlugin>('DopamineNative', {
    web: () => (webInstance ??= import('./native-web').then((m) => new m.DopamineNativeWeb())),
});
