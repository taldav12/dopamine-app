import { Observable } from 'rxjs';
import { TrackModel } from '../../track/track-model';

export type TransitionReason = 'auto' | 'next' | 'previous' | 'error';

export interface IAudioPlayer {
    playbackFinished$: Observable<void>;
    playbackFailed$: Observable<string>;
    playingPreloadedTrack$: Observable<TrackModel>;
    progressSeconds: number;
    totalSeconds: number;
    analyser: AnalyserNode;
    isPaused: boolean;
    playAsync(track: TrackModel): Promise<void>;
    startPausedAsync(track: TrackModel, skipSeconds: number): Promise<void>;
    stop(): void;
    pause(): void;
    resumeAsync(): Promise<void>;
    setVolume(volume: number, replayGainMultiplier?: number): void;
    setPlaybackRate(rate: number): void;
    skipToSecondsAsync(seconds: number): Promise<void>;
    preloadNext(track: TrackModel): void;
    /** Optional: several songs to play after the current one (the phone's native player). */
    preloadUpcoming?(tracks: TrackModel[]): void;
    /** Optional (phone): the songs before the current one, nearest last, for "previous" outside the app. */
    setSongsBefore?(tracks: TrackModel[]): void;
    /** Optional: when the preloaded song really started (ms since epoch), if the player reports it. */
    readonly lastTransitionAt?: number;
    /** Optional: why the player moved to the preloaded song: it ended ("auto"), next/previous, or it can't be played ("error"). */
    readonly lastTransitionReason?: TransitionReason;
    /** Optional (phone): how long the song before the playing one was still heard while it faded out (crossfade), 0 for not. */
    readonly blendMs?: number;
    /** Optional (phone): the player moved to a song the app didn't expect; the app then catches up. */
    unknownTransition$?: Observable<void>;
    /**
     * Optional (phone): the player started or stopped producing sound, whatever caused it.
     * playWhenReady is false when it's paused (rather than waiting, or held up by a call).
     */
    playingChanged$?: Observable<{ isPlaying: boolean; playWhenReady: boolean; at: number }>;
    /**
     * Optional (phone): something other than the app (Android Auto) gave the player a new list of
     * songs; the app then takes that list as its queue.
     */
    queueReplaced$?: Observable<void>;
    /** Optional (phone): the songs the native player holds, and which one is playing. */
    getNativeQueueAsync?(): Promise<{ paths: string[]; index: number } | undefined>;
    /** Optional (phone): what the native player is playing right now. */
    getNativeStateAsync?(): Promise<{ path: string; positionMs: number; isPlaying: boolean } | undefined>;
    /** Optional (phone): follow a song the native player is already playing, without restarting it. */
    adopt?(track: TrackModel, positionMs: number, isPlaying: boolean): void;
    getAudio(): HTMLAudioElement | undefined;
    setAudioOutputDeviceAsync(deviceId: string): Promise<void>;
}
