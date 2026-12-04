import { registerPlugin, PluginListenerHandle } from '@capacitor/core';

export interface MediaTrack {
    id: number;
    path: string;
    title: string;
    album: string;
    artist: string;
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

    playerLoad(options: { track: NowPlayingInfo; positionMs: number; paused: boolean }): Promise<void>;
    playerSetNext(options: { track?: NowPlayingInfo }): Promise<void>;
    playerPlay(): Promise<void>;
    playerPause(): Promise<void>;
    playerStop(): Promise<void>;
    playerSeek(options: { positionMs: number }): Promise<void>;
    playerSetVolume(options: { volume: number }): Promise<void>;
    playerSetRate(options: { rate: number }): Promise<void>;
    playerGetState(): Promise<{ positionMs: number; durationMs: number; isPlaying: boolean; path: string }>;

    updateWidgets(options: WidgetState): Promise<void>;
    saveToDownloads(options: { fileName: string; mimeType: string; text: string }): Promise<{ uri: string }>;
    openUrl(options: { url: string }): Promise<void>;
    getPendingLaunchAction(): Promise<{ action?: string }>;

    addListener(event: 'playerEnded', fn: (e: { path: string }) => void): Promise<PluginListenerHandle>;
    addListener(event: 'playerTransitioned', fn: (e: { path: string }) => void): Promise<PluginListenerHandle>;
    addListener(event: 'playerError', fn: (e: { path: string; message: string }) => void): Promise<PluginListenerHandle>;
    addListener(event: 'playerState', fn: (e: { isPlaying: boolean; positionMs: number }) => void): Promise<PluginListenerHandle>;
    addListener(event: 'mediaButton', fn: (e: { button: MediaButton }) => void): Promise<PluginListenerHandle>;
}

// One shared browser stand-in (Capacitor may ask for it several times while it loads).
let webInstance: Promise<unknown> | undefined;

export const DopamineNative = registerPlugin<DopamineNativePlugin>('DopamineNative', {
    web: () => (webInstance ??= import('./native-web').then((m) => new m.DopamineNativeWeb())),
});
