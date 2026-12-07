import { Observable } from 'rxjs';
import { TrackModel } from '../../track/track-model';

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
    /** Optional: when the preloaded song really started (ms since epoch), if the player reports it. */
    readonly lastTransitionAt?: number;
    getAudio(): HTMLAudioElement | undefined;
    setAudioOutputDeviceAsync(deviceId: string): Promise<void>;
}
