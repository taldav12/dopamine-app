// Decides when a song counts as played:
//  - songs of a minute or longer: after 60 seconds of actual listening (paused time and
//    skipped-over parts don't count), once per playthrough;
//  - shorter songs: only when played from the start to the end without skipping ahead.
export type PlayOutcome = 'counted-before' | 'played' | 'skipped' | 'none';

export const PLAY_THRESHOLD_MS: number = 60_000;

export class PlayCounter {
    private path: string = '';
    private durationMs: number = 0;
    private listenedMs: number = 0;
    private playingSince: number | undefined;
    private fromStart: boolean = false;
    private seeked: boolean = false;
    private counted: boolean = false;
    private active: boolean = false;
    private startedAtMs: number = 0;

    public constructor(private now: () => number = () => Date.now()) {}

    public get currentPath(): string {
        return this.path;
    }

    public get isCounted(): boolean {
        return this.counted;
    }

    /** When the current song started. */
    public get startedAt(): number {
        return this.startedAtMs;
    }

    /** The current song's length, as best known. */
    public get durationMilliseconds(): number {
        return this.durationMs;
    }

    public get listenedMilliseconds(): number {
        return this.listenedMs + (this.playingSince !== undefined ? this.now() - this.playingSince : 0);
    }

    /** `at`: when the song really started, if that was earlier than now (the app was asleep). */
    public start(path: string, durationMs: number, startPositionMs: number, isPlaying: boolean = true, at: number = this.now()): void {
        this.path = path;
        this.durationMs = durationMs;
        this.listenedMs = 0;
        this.fromStart = startPositionMs < 1000;
        this.seeked = false;
        this.counted = false;
        this.active = true;
        this.startedAtMs = at;
        this.playingSince = isPlaying ? at : undefined;
    }

    /** The player knows the real length once the song loads; tags are sometimes wrong. */
    public updateDuration(durationMs: number): void {
        if (this.active && durationMs > 0) this.durationMs = durationMs;
    }

    public setPlaying(isPlaying: boolean, at: number = this.now()): void {
        if (!this.active) return;
        if (isPlaying && this.playingSince === undefined) {
            this.playingSince = at;
        } else if (!isPlaying && this.playingSince !== undefined) {
            this.listenedMs += Math.max(0, at - this.playingSince);
            this.playingSince = undefined;
        }
    }

    public markSeeked(): void {
        this.seeked = true;
    }

    private get isShort(): boolean {
        return this.durationMs > 0 && this.durationMs < PLAY_THRESHOLD_MS;
    }

    /** Call regularly while playing. Returns true once, at the moment the song counts as played. */
    public tick(): boolean {
        if (!this.active || this.counted || this.isShort) return false;
        if (this.listenedMilliseconds >= PLAY_THRESHOLD_MS) {
            this.counted = true;
            return true;
        }
        return false;
    }

    /**
     * Call when the song stops: it finished (completed=true), or the user skipped away.
     * `at`: when it really stopped, if that was earlier than now (the app was asleep).
     */
    public finish(completed: boolean, at: number = this.now()): PlayOutcome {
        if (!this.active) return 'none';
        this.setPlaying(false, at);
        this.active = false;
        if (this.counted) return 'counted-before';
        if (this.isShort) {
            // Allow a little slack for decoder timing at the very end.
            const fullyHeard = this.listenedMs >= this.durationMs * 0.9;
            return completed && this.fromStart && !this.seeked && fullyHeard ? 'played' : 'skipped';
        }
        if (this.listenedMs >= PLAY_THRESHOLD_MS) return 'played';
        return 'skipped';
    }
}
