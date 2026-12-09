import { Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { PlaybackService } from '../../app/services/playback/playback.service';
import { DopamineNative, SleepTimerMode, SleepTimerState } from '../native';
import { findQueueEnd, formatCountdown, QueueEnd } from './sleep-timer';

/**
 * The sleep timer as the app sees it. The timer itself runs in the phone's player, so it keeps
 * counting with the screen off; this follows it to show the countdown, and keeps "end of the
 * queue" pointed at the queue's last song.
 */
@Injectable({ providedIn: 'root' })
export class SleepTimerService {
    public mode: SleepTimerMode = 'off';
    public fade: boolean = true;
    public totalMs: number = 0;
    /** Moves on every second while a timed timer runs, so countdowns on screen keep up. */
    public now: number = Date.now();
    private endsAt: number = 0;
    private lastPathSent?: string;
    private ticker?: ReturnType<typeof setInterval>;
    private started: boolean = false;
    private queueCheckedAt: number = 0;
    private finished: Subject<void> = new Subject();
    /** The timer ran out and paused the music. */
    public finished$: Observable<void> = this.finished.asObservable();

    public constructor(
        private zone: NgZone,
        private playback: PlaybackService,
    ) {}

    public get isOn(): boolean {
        return this.mode !== 'off';
    }

    public get remainingMs(): number {
        return this.mode === 'time' ? Math.max(0, this.endsAt - this.now) : 0;
    }

    /** When a timed timer stops the music (ms since epoch). */
    public get stopsAt(): number {
        return this.endsAt;
    }

    /** For the button under the player: the countdown, or just "sleep". */
    public get buttonLabel(): string {
        return this.mode === 'time' ? formatCountdown(this.remainingMs) : 'sleep';
    }

    /** The small line under "now playing". */
    public get statusText(): string {
        switch (this.mode) {
            case 'time':
                return `stops in ${formatCountdown(this.remainingMs)}`;
            case 'song':
                return 'stops after this song';
            case 'queue':
                return 'stops at the end of the queue';
            default:
                return '';
        }
    }

    /** What's left of the playing song, in ms. */
    public get songMsLeft(): number {
        const p = this.playback.progress;
        return p ? Math.max(0, (p.totalSeconds - p.progressSeconds) * 1000) : 0;
    }

    public get queueEnd(): QueueEnd | undefined {
        return findQueueEnd(this.playback.playbackQueue.tracks, this.playback.currentTrack, this.songMsLeft);
    }

    /** Follows the player's timer from now on (once, when the app starts). */
    public async startAsync(): Promise<void> {
        if (this.started) return;
        this.started = true;
        try {
            await DopamineNative.addListener('sleepTimer', (e) => this.zone.run(() => this.apply(e)));
        } catch {
            // No player (browser preview without the stand-in): no timer.
        }
        // Back from the background: the countdown may have moved on (or run out) meanwhile.
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') this.zone.run(() => void this.refreshAsync());
        });
        this.playback.playbackStarted$.subscribe(() => this.followQueue());
        // Songs added to or removed from the queue can change its last song; there's no event
        // for that, so look again every few seconds while "end of the queue" is on.
        this.playback.progressChanged$.subscribe(() => {
            if (this.mode === 'queue' && Date.now() - this.queueCheckedAt > 5000) this.followQueue();
        });
        await this.refreshAsync();
    }

    public async refreshAsync(): Promise<void> {
        await this.callAsync(() => DopamineNative.sleepTimerGet());
    }

    public async startTimeAsync(minutes: number, fade: boolean): Promise<void> {
        await this.callAsync(() => DopamineNative.sleepTimerStart({ mode: 'time', minutes, fade }));
    }

    public async startSongEndAsync(): Promise<void> {
        await this.callAsync(() => DopamineNative.sleepTimerStart({ mode: 'song', fade: this.fade }));
    }

    public async startQueueEndAsync(): Promise<void> {
        const end = this.queueEnd;
        // The playing song isn't in the queue: stopping after it is the closest thing.
        if (!end) return this.startSongEndAsync();
        this.lastPathSent = end.lastPath;
        await this.callAsync(() => DopamineNative.sleepTimerStart({ mode: 'queue', fade: this.fade, lastPath: end.lastPath }));
    }

    public async addMinutesAsync(minutes: number): Promise<void> {
        await this.callAsync(() => DopamineNative.sleepTimerAdd({ minutes }));
    }

    public async cancelAsync(): Promise<void> {
        await this.callAsync(() => DopamineNative.sleepTimerCancel());
    }

    private async callAsync(command: () => Promise<SleepTimerState>): Promise<void> {
        try {
            const state = await command();
            this.zone.run(() => this.apply(state));
        } catch (e) {
            console.warn('Sleep timer command failed', e);
        }
    }

    private apply(state: SleepTimerState): void {
        this.mode = state.mode;
        this.fade = state.fade;
        this.totalMs = state.totalMs;
        this.now = Date.now();
        this.endsAt = this.now + state.remainingMs;
        if (state.mode !== 'queue') this.lastPathSent = undefined;
        this.updateTicker();
        if (state.finished) this.finished.next();
    }

    private updateTicker(): void {
        if (this.mode === 'time' && !this.ticker) {
            this.ticker = setInterval(() => this.zone.run(() => (this.now = Date.now())), 1000);
        } else if (this.mode !== 'time' && this.ticker) {
            clearInterval(this.ticker);
            this.ticker = undefined;
        }
    }

    /** The queue changed or moved on: tell the player if its last song is now a different one. */
    private followQueue(): void {
        if (this.mode !== 'queue') return;
        this.queueCheckedAt = Date.now();
        const end = this.queueEnd;
        if (!end || end.lastPath === this.lastPathSent) return;
        this.lastPathSent = end.lastPath;
        void this.callAsync(() => DopamineNative.sleepTimerStart({ mode: 'queue', fade: this.fade, lastPath: end.lastPath }));
    }
}
