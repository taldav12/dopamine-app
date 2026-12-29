import type { NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { PluginListenerHandle } from '@capacitor/core';
import { IAudioPlayer, TransitionReason } from '../app/services/playback/audio-player/i-audio-player';
import { TrackModel } from '../app/services/track/track-model';
import { DopamineNative, NowPlayingInfo } from './native';
import { songMainArtist } from '../app/common/utils/artist-names';

// Plays audio through Android's own media player (ExoPlayer, in a foreground service) instead
// of the WebView. That gives screen-off playback, lock screen and notification controls, and
// gapless transitions to the preloaded next track even when the app is in the background.
/** Songs the native player keeps before the current one (HISTORY in PlaybackService.java). */
const HISTORY = 100;

export class NativeAudioPlayer implements IAudioPlayer {
    private playbackFinished: Subject<void> = new Subject();
    private playbackFailed: Subject<string> = new Subject();
    private playingPreloadedTrack: Subject<TrackModel> = new Subject();
    private unknownTransition: Subject<void> = new Subject();
    /** The player moved to a song this player object doesn't know (e.g. after a restart). */
    public unknownTransition$: Observable<void> = this.unknownTransition.asObservable();
    private queueReplaced: Subject<void> = new Subject();
    /** Android Auto gave the player a new list of songs. */
    public queueReplaced$: Observable<void> = this.queueReplaced.asObservable();
    private playingChanged: Subject<{ isPlaying: boolean; playWhenReady: boolean; at: number }> = new Subject();
    /**
     * The player started or stopped producing sound, whatever caused it: the app, the notification,
     * lock screen or widget, headphones, a call. `at`: when, as the player saw it.
     */
    public playingChanged$: Observable<{ isPlaying: boolean; playWhenReady: boolean; at: number }> = this.playingChanged.asObservable();

    private current?: TrackModel;
    // Songs handed to the native player to play after the current one (see preloadUpcoming).
    private upcoming: TrackModel[] = [];
    // Whether `upcoming` is exactly what the native player has after the current song. When it
    // is, new songs are simply added at the end instead of sending the whole list again.
    private upcomingKnown: boolean = true;
    public lastTransitionAt?: number;
    public lastTransitionReason?: TransitionReason;
    public blendMs: number = 0;
    // Songs the native player has before the current one, nearest last: it goes back to them on
    // its own ("previous" in the notification, on the widget or lock screen).
    private history: TrackModel[] = [];
    // Whether `history` is exactly what the native player has before the current song.
    private historyKnown: boolean = true;
    // The songs the app's queue has before the current one (see setSongsBefore).
    private wantedBefore: TrackModel[] = [];
    private _isPaused: boolean = false;
    private _isPlaying: boolean = false;
    private positionMs: number = 0;
    private positionAt: number = 0;
    private durationMs: number = 0;
    private rate: number = 1;
    private pollTimer?: ReturnType<typeof setInterval>;
    private handles: PluginListenerHandle[] = [];
    private readonly _analyser: AnalyserNode;

    public constructor(private zone: NgZone) {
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

    /** Android's events arrive outside Angular's zone; the screen has to follow them right away. */
    private inZone<T>(handle: (event: T) => void): (event: T) => void {
        return (event: T) => this.zone.run(() => handle(event));
    }

    private async listen(): Promise<void> {
        this.handles.push(
            await DopamineNative.addListener('playerEnded', this.inZone(() => {
                this.setPosition(0, false);
                this._isPaused = false;
                this.playbackFinished.next();
            })),
        );
        this.handles.push(
            await DopamineNative.addListener('playerTransitioned', this.inZone((e) => {
                // While the app was asleep the player may have moved through several songs; these
                // events then arrive late but in order, and each one finds its song here.
                // "previous" on the widget or lock screen goes back through the songs played before.
                let started: TrackModel | undefined;
                const index = e.reason === 'previous' ? -1 : this.upcoming.findIndex((t) => t.path === e.path);
                if (index >= 0) {
                    started = this.upcoming[index];
                    this.upcoming = this.upcoming.slice(index + 1);
                } else {
                    const back = this.history.map((t) => t.path).lastIndexOf(e.path);
                    if (back < 0) {
                        this.unknownTransition.next();
                        return;
                    }
                    started = this.history[back];
                    // Going back: forget it and anything after it; the current song is added again.
                    // The player still holds the songs after it; the app sends a fresh list.
                    this.history = this.history.slice(0, back);
                    this.upcoming = [];
                    this.upcomingKnown = false;
                }
                this.lastTransitionAt = typeof e.at === 'number' ? e.at : Date.now();
                this.lastTransitionReason = e.reason ?? 'auto';
                // What's left of the blend, when the event comes late.
                this.blendMs = Math.max(0, (e.blendMs ?? 0) - Math.max(0, Date.now() - this.lastTransitionAt));
                if (index >= 0) this.setCurrent(started);
                else this.current = started;
                this.durationMs = started.durationInMilliseconds;
                this.setPosition(0, true);
                this.playingPreloadedTrack.next(started);
            })),
        );
        this.handles.push(
            await DopamineNative.addListener('playerQueueReplaced', this.inZone(() => {
                this.upcoming = [];
                this.upcomingKnown = false;
                this.historyKnown = false;
                this.queueReplaced.next();
            })),
        );
        this.handles.push(
            await DopamineNative.addListener('playerError', this.inZone((e) => {
                this.setPosition(0, false);
                this.playbackFailed.next(e.path);
            })),
        );
        this.handles.push(
            await DopamineNative.addListener('playerState', this.inZone((e) => {
                if (this.acceptReported(e.positionMs)) this.setPosition(e.positionMs, e.isPlaying);
                const playWhenReady = e.playWhenReady ?? e.isPlaying;
                this._isPaused = !playWhenReady;
                this.playingChanged.next({ isPlaying: e.isPlaying, playWhenReady, at: typeof e.at === 'number' ? e.at : Date.now() });
            })),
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
            artist: songMainArtist(track),
            album: track.albumTitle,
            durationMs: track.durationInMilliseconds,
            loved: track.love === 1,
        };
    }

    private setCurrent(track: TrackModel): void {
        if (this.current && this.current !== track) {
            this.history = [...this.history, this.current].slice(-HISTORY);
        }
        this.current = track;
    }

    /** A freshly loaded song: the native player has nothing before or after it yet. */
    private setLoaded(track: TrackModel): void {
        this.current = track;
        this.blendMs = 0;
        this.history = [];
        this.historyKnown = true;
        this.wantedBefore = [];
        this.upcoming = [];
        this.upcomingKnown = true;
    }

    public async getNativeQueueAsync(): Promise<{ paths: string[]; index: number } | undefined> {
        try {
            return await DopamineNative.playerGetQueue();
        } catch {
            return undefined;
        }
    }

    /** What the native player is doing right now (it keeps playing while the app sleeps). */
    public async getNativeStateAsync(): Promise<{ path: string; positionMs: number; durationMs: number; isPlaying: boolean } | undefined> {
        try {
            return await DopamineNative.playerGetState();
        } catch {
            return undefined;
        }
    }

    /**
     * Follows a song the native player is already playing, without restarting it: used when
     * the app wakes up or is reopened and finds the music moved on without it.
     */
    public adopt(track: TrackModel, positionMs: number, isPlaying: boolean): void {
        this.setCurrent(track);
        this.blendMs = 0;
        this.historyKnown = false;
        this.upcoming = [];
        this.upcomingKnown = false;
        this.durationMs = track.durationInMilliseconds;
        this._isPaused = !isPlaying;
        this.setPosition(positionMs, isPlaying);
        this.startPolling();
    }

    // Re-sync with the native clock now and then, so the progress bar never drifts. Outside
    // Angular's zone: the screen shows it with the next progress report.
    private startPolling(): void {
        this.stopPolling();
        this.zone.runOutsideAngular(() => {
            this.pollTimer = setInterval(() => {
                // A paused song stands still, and nobody sees the bar in the background.
                if (this._isPaused || document.hidden) return;
                void this.resyncAsync();
            }, 1000);
        });
    }

    private async resyncAsync(): Promise<void> {
        const s = await this.getNativeStateAsync();
        if (!s || s.path !== this.current?.path) return;
        if (s.durationMs > 0) this.durationMs = s.durationMs;
        if (this.acceptReported(s.positionMs)) this.setPosition(s.positionMs, s.isPlaying);
    }

    private stopPolling(): void {
        if (this.pollTimer) clearInterval(this.pollTimer);
        this.pollTimer = undefined;
    }

    public async playAsync(track: TrackModel): Promise<void> {
        this.setLoaded(track);
        this.durationMs = track.durationInMilliseconds;
        this._isPaused = false;
        // The song before it may still report where it stopped. Taken for this song's position,
        // "previous" pressed twice in a row would restart the song twice instead of going back.
        this.seekTargetMs = 0;
        this.seekGuardUntil = performance.now() + 2500;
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
        this.setLoaded(track);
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
        this.upcoming = [];
        this.upcomingKnown = true;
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
     * Hands the native player the next songs in the queue, so it can keep playing (and skipping)
     * through them by itself when Android puts the app to sleep in the background.
     * Usually the player already has most of them from earlier: then only the new ones at the
     * end are sent, so a long list costs nothing on each song change.
     */
    public preloadUpcoming(tracks: TrackModel[]): void {
        const same = (a: TrackModel, b: TrackModel): boolean => a.path === b.path && a.love === b.love;
        const sent: TrackModel[] = this.upcoming;
        const extendsSent: boolean =
            this.upcomingKnown && sent.length <= tracks.length && sent.every((t: TrackModel, i: number) => same(t, tracks[i]));
        this.upcoming = [...tracks];
        this.upcomingKnown = true;
        const added: TrackModel[] | undefined = extendsSent ? tracks.slice(sent.length) : undefined;
        if (added != undefined && added.length === 0) return;

        const afterPath = this.current?.path;
        const load = this.loadCounter;
        void this.run('setNext', async () => {
            // A newer song was started meanwhile; Dopamine will queue its own next songs.
            if (load !== this.loadCounter) return;
            try {
                if (added != undefined) {
                    await DopamineNative.playerSetNext({ tracks: added.map((t) => this.info(t)), append: true });
                } else {
                    await DopamineNative.playerSetNext({ tracks: tracks.map((t) => this.info(t)), afterPath });
                }
            } catch (e) {
                this.upcomingKnown = false;
                throw e;
            }
        });
    }

    /**
     * Hands the native player the songs before the current one in the queue, nearest last, so
     * "previous" in the notification, on the widget and lock screen goes to the same song as in
     * the app. Without them a song the app just loaded would have nothing before it.
     * Usually the player has them already, from playing through the queue.
     */
    public setSongsBefore(tracks: TrackModel[]): void {
        this.wantedBefore = tracks;
        const has: TrackModel[] = tracks.length > 0 ? this.history.slice(-tracks.length) : this.history;
        if (this.historyKnown && has.length === tracks.length && has.every((t: TrackModel, i: number) => t.path === tracks[i].path)) {
            return;
        }

        this.history = [...tracks];
        this.historyKnown = true;
        const current: TrackModel | undefined = this.current;
        const load = this.loadCounter;
        void this.run('setPrevious', async () => {
            if (load !== this.loadCounter) return;
            try {
                await DopamineNative.playerSetPrevious({ tracks: tracks.map((t) => this.info(t)), beforePath: current?.path ?? '' });
            } catch (e) {
                this.historyKnown = false;
                // The player had just moved on to another song: give it the songs before that one.
                if (this.current !== current) this.setSongsBefore(this.wantedBefore);
                throw e;
            }
        });
    }

    public getAudio(): HTMLAudioElement | undefined {
        return undefined;
    }

    public async setAudioOutputDeviceAsync(): Promise<void> {}
}
