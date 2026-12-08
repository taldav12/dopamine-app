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
    genre: string;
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

export interface DopamineNativePlugin {
    checkAudioPermission(): Promise<{ granted: boolean }>;
    requestAudioPermission(): Promise<{ granted: boolean }>;
    scanAudio(): Promise<{ tracks: MediaTrack[] }>;
    getEmbeddedArtwork(options: { path: string; maxSize?: number }): Promise<{ base64?: string }>;
    /** How the phone is connected right now. */
    getNetworkType(): Promise<{ type: 'wifi' | 'cellular' | 'other' | 'none' }>;

    playerLoad(options: { track: NowPlayingInfo; positionMs: number; paused: boolean }): Promise<void>;
    /**
     * Songs to play after the current one, in order. The native player moves through them on its
     * own, so music keeps going while the app is asleep in the background. `afterPath` is the song
     * the app thinks is playing; if the player has already moved on, it keeps only what follows.
     * With `append`, the songs are added after the ones the player already has.
     */
    playerSetNext(options: { track?: NowPlayingInfo; tracks?: NowPlayingInfo[]; afterPath?: string; append?: boolean }): Promise<void>;
    /** Song volume: the level of every song that isn't at 100% (path → percent, 50 to 200). */
    playerSetSongVolumes(options: { volumes: Record<string, number> }): Promise<void>;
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
    openUrl(options: { url: string }): Promise<void>;
    getPendingLaunchAction(): Promise<{ action?: string }>;

    addListener(event: 'playerEnded', fn: (e: { path: string }) => void): Promise<PluginListenerHandle>;
    addListener(event: 'playerTransitioned', fn: (e: { path: string; at?: number; reason?: 'auto' | 'next' | 'previous' }) => void): Promise<PluginListenerHandle>;
    addListener(event: 'playerError', fn: (e: { path: string; message: string }) => void): Promise<PluginListenerHandle>;
    addListener(
        event: 'playerState',
        fn: (e: { isPlaying: boolean; playWhenReady?: boolean; positionMs: number; at?: number }) => void,
    ): Promise<PluginListenerHandle>;
    addListener(event: 'mediaButton', fn: (e: { button: MediaButton }) => void): Promise<PluginListenerHandle>;
}

// One shared browser stand-in (Capacitor may ask for it several times while it loads).
let webInstance: Promise<unknown> | undefined;

export const DopamineNative = registerPlugin<DopamineNativePlugin>('DopamineNative', {
    web: () => (webInstance ??= import('./native-web').then((m) => new m.DopamineNativeWeb())),
});
