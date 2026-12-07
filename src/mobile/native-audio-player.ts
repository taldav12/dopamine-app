import { Observable, Subject } from 'rxjs';
import { PluginListenerHandle } from '@capacitor/core';
import { IAudioPlayer } from '../app/services/playback/audio-player/i-audio-player';
import { TrackModel } from '../app/services/track/track-model';
import { DopamineNative, NowPlayingInfo } from './native';

// Plays audio through Android's own media player (ExoPlayer, in a foreground service) instead
// of the WebView. That gives screen-off playback, lock screen and notification controls, and
// gapless transitions to the preloaded next track even when the app is in the background.
export class NativeAudioPlayer implements IAudioPlayer {
    private playbackFinished: Subject<void> = new Subject();
    private playbackFailed: Subject<string> = new Subject();
    private playingPreloadedTrack: Subject<TrackModel> = new Subject();

    private current?: TrackModel;
    // Songs handed to the native player to play after the current one (see preloadUpcoming).
    private upcoming: TrackModel[] = [];
    public lastTransitionAt?: number;
    private _isPaused: boolean = false;
    private _isPlaying: boolean = false;
    private positionMs: number = 0;
    private positionAt: number = 0;
    private durationMs: number = 0;
    private rate: number = 1;
    private pollTimer?: ReturnType<typeof setInterval>;
    private handles: PluginListenerHandle[] = [];
    private readonly _analyser: AnalyserNode;

    public constructor() {
        // The spectrum visualizer expects an analyser. Native playback doesn't feed one, so this
        // stays silent and the visualizer simply shows nothing.
        const context = new AudioContext();
        this._analyser = context.createAnalyser();
        void context.suspend();

        void this.listen();
    }

    public playbackFinished$: Observable<void> = this.playbackFinished.asObservable();
    public playbackFailed$: Observable<string> = this.playbackFailed.asObservable();
    public playingPreloadedTrack$: Observable<TrackModel> = this.playingPreloadedTrack.asObservable();

    public get analyser(): AnalyserNode {
        return this._analyser;
    }

    public get isPaused(): boolean {
        return this._isPaused;
    }

    public get progressSeconds(): number {
        let ms = this.positionMs;
        if (this._isPlaying) {
            ms += (performance.now() - this.positionAt) * this.rate;
        }
        const total = this.durationMs > 0 ? this.durationMs : ms;
        return Math.max(0, Math.min(ms, total)) / 1000;
    }

    public get totalSeconds(): number {
        return this.durationMs / 1000;
    }

    private async listen(): Promise<void> {
        this.handles.push(
            await DopamineNative.addListener('playerEnded', () => {
                this.setPosition(0, false);
                this._isPaused = false;
                this.playbackFinished.next();
            }),
        );
        this.handles.push(
            await DopamineNative.addListener('playerTransitioned', (e) => {
                // While the app was asleep the player may have moved through several songs; these
                // events then arrive late but in order, and each one finds its song here.
                const index = this.upcoming.findIndex((t) => t.path === e.path);
                if (index >= 0) {
                    const started = this.upcoming[index];
                    this.lastTransitionAt = typeof e.at === 'number' ? e.at : Date.now();
                    this.current = started;
                    this.upcoming = this.upcoming.slice(index + 1);
                    this.durationMs = started.durationInMilliseconds;
                    this.setPosition(0, true);
                    this.playingPreloadedTrack.next(started);
                }
            }),
        );
        this.handles.push(
            await DopamineNative.addListener('playerError', (e) => {
                this.setPosition(0, false);
                this.playbackFailed.next(e.path);
            }),
        );
        this.handles.push(
            await DopamineNative.addListener('playerState', (e) => {
                if (this.acceptReported(e.positionMs)) this.setPosition(e.positionMs, e.isPlaying);
            }),
        );
    }

    // Right after a seek the native player can still report the old position for a moment.
    // Those stale reports are ignored so the slider doesn't jump back.
    private seekTargetMs: number = -1;
    private seekGuardUntil: number = 0;

    private acceptReported(ms: number): boolean {
        if (performance.now() > this.seekGuardUntil) return true;
        if (Math.abs(ms - this.seekTargetMs) < 2000) {
            this.seekGuardUntil = 0;
            return true;
        }
        return false;
    }

    // Player commands run one after another, so a quick series of skips can't reach the
    // native player out of order. A failed command is logged; it doesn't stop the next one.
    private queue: Promise<unknown> = Promise.resolve();
    private loadCounter: number = 0;

    private run<T>(name: string, command: () => Promise<T>): Promise<T | undefined> {
        const next = this.queue.then(command).catch((e: unknown) => {
            console.warn(`Player command ${name} failed`, e);
            return undefined;
        });
        this.queue = next;
        return next;
    }

    private setPosition(ms: number, playing: boolean): void {
        this.positionMs = ms;
        this.positionAt = performance.now();
        this._isPlaying = playing;
    }

    private info(track: TrackModel): NowPlayingInfo {
        return {
            path: track.path,
            title: track.title,
            artist: track.artists,
            album: track.albumTitle,
            durationMs: track.durationInMilliseconds,
        };
    }

    // Re-sync with the native clock now and then, so the progress bar never drifts.
    private startPolling(): void {
        this.stopPolling();
        this.pollTimer = setInterval(() => {
            void DopamineNative.playerGetState().catch(() => undefined).then((s) => {
                if (!s) return;
                if (s.path === this.current?.path) {
                    if (s.durationMs > 0) this.durationMs = s.durationMs;
                    if (this.acceptReported(s.positionMs)) this.setPosition(s.positionMs, s.isPlaying);
                }
            });
        }, 1000);
    }

    private stopPolling(): void {
        if (this.pollTimer) clearInterval(this.pollTimer);
        this.pollTimer = undefined;
    }

    public async playAsync(track: TrackModel): Promise<void> {
        this.current = track;
        this.upcoming = [];
        this.durationMs = track.durationInMilliseconds;
        this._isPaused = false;
        this.setPosition(0, true);
        const load = ++this.loadCounter;
        let failed = false;
        await this.run('load', async () => {
            // Skipped quickly past this song: only the newest one gets loaded.
            if (load !== this.loadCounter) return;
            try {
                await DopamineNative.playerLoad({ track: this.info(track), positionMs: 0, paused: false });
            } catch (e) {
                failed = true;
                throw e;
            }
        });
        if (failed && load === this.loadCounter) {
            this.setPosition(0, false);
            this.playbackFailed.next(track.path);
            return;
        }
        this.startPolling();
    }

    public async startPausedAsync(track: TrackModel, skipSeconds: number): Promise<void> {
        this.current = track;
        this.upcoming = [];
        this.durationMs = track.durationInMilliseconds;
        this._isPaused = true;
        this.setPosition(skipSeconds * 1000, false);
        const load = ++this.loadCounter;
        await this.run('loadPaused', async () => {
            if (load !== this.loadCounter) return;
            await DopamineNative.playerLoad({ track: this.info(track), positionMs: Math.round(skipSeconds * 1000), paused: true });
        });
        this.startPolling();
    }

    public stop(): void {
        this._isPaused = false;
        this.setPosition(0, false);
        this.stopPolling();
        void this.run('stop', () => DopamineNative.playerStop());
    }

    public pause(): void {
        this._isPaused = true;
        this.setPosition(this.progressSeconds * 1000, false);
        void this.run('pause', () => DopamineNative.playerPause());
    }

    public async resumeAsync(): Promise<void> {
        this._isPaused = false;
        this.setPosition(this.positionMs, true);
        await this.run('play', () => DopamineNative.playerPlay());
        this.startPolling();
    }

    public setVolume(volume: number, replayGainMultiplier?: number): void {
        const v = Math.max(0, Math.min(1, volume * (replayGainMultiplier ?? 1)));
        void this.run('volume', () => DopamineNative.playerSetVolume({ volume: v }));
    }

    public setPlaybackRate(rate: number): void {
        this.setPosition(this.progressSeconds * 1000, this._isPlaying);
        this.rate = rate;
        void this.run('rate', () => DopamineNative.playerSetRate({ rate }));
    }

    public async skipToSecondsAsync(seconds: number): Promise<void> {
        this.seekTargetMs = seconds * 1000;
        this.seekGuardUntil = performance.now() + 2500;
        this.setPosition(seconds * 1000, this._isPlaying);
        await this.run('seek', () => DopamineNative.playerSeek({ positionMs: Math.round(seconds * 1000) }));
    }

    public preloadNext(track: TrackModel): void {
        this.preloadUpcoming(track ? [track] : []);
    }

    /**
     * Hands the native player the next songs in the queue, so it can keep playing through them
     * by itself when Android puts the app to sleep in the background.
     */
    public preloadUpcoming(tracks: TrackModel[]): void {
        this.upcoming = [...tracks];
        const afterPath = this.current?.path;
        const load = this.loadCounter;
        void this.run('setNext', async () => {
            // A newer song was started meanwhile; Dopamine will queue its own next songs.
            if (load !== this.loadCounter) return;
            await DopamineNative.playerSetNext({ tracks: tracks.map((t) => this.info(t)), afterPath });
        });
    }

    public getAudio(): HTMLAudioElement | undefined {
        return undefined;
    }

    public async setAudioOutputDeviceAsync(): Promise<void> {}
}
