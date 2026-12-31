import { SoundLevelsBatch } from '../native';

export const BARS = 32;
/** A picture this much older than the song's spot isn't shown any more. */
const STALE_MS = 150;

interface Picture {
    time: number;
    levels: Uint8Array;
}

/**
 * The bars on Now playing. The player sends how the song sounds a little ahead of time; this works
 * out how tall each bar is at any moment in between, rising quickly and sinking softly.
 */
export class SoundBars {
    /** What to ask the player for next. */
    public run: number = 0;
    public after: number = 0;
    /** Each bar's height now, 0 to 1. */
    public readonly heights: number[] = new Array<number>(BARS).fill(0);

    private pictures: Picture[] = [];
    // The song was at `spot` at the moment `spotAt` (performance.now()).
    private spot: number = -1;
    private spotAt: number = 0;
    private moving: boolean = false;
    /** The loudest lately: quiet songs are stretched to use the whole height too. */
    private loudest: number = 0.6;
    private drawnAt?: number;

    /** An answer from the player, which described the moment `at`. */
    public add(batch: SoundLevelsBatch, at: number): void {
        if (batch.run !== this.run) this.pictures = [];
        this.run = batch.run;
        this.after = batch.last;
        this.moving = batch.moving;
        this.spot = batch.now;
        this.spotAt = at;
        const bytes = atob(batch.levels);
        batch.times.forEach((time, i) => {
            this.pictures.push({ time, levels: Uint8Array.from({ length: BARS }, (_, b) => bytes.charCodeAt(i * BARS + b)) });
        });
    }

    /** Moves the bars on to the moment `at`. */
    public step(at: number, playing: boolean): void {
        const passed = Math.min(100, at - (this.drawnAt ?? at));
        this.drawnAt = at;
        const target = playing && this.moving && this.spot >= 0 ? this.soundAt(this.spot + at - this.spotAt) : undefined;
        if (target) {
            const top = Math.max(...target);
            // Up at once, down over some ten seconds, and silence isn't blown up into bars.
            this.loudest = Math.max(0.35, top, this.loudest - (passed / 1000) * 0.04);
        }
        for (let b = 0; b < BARS; b++) {
            const to = target ? Math.pow(target[b] / this.loudest, 1.5) : 0;
            const from = this.heights[b];
            const next = from + (to - from) * (1 - Math.exp(-passed / (to > from ? 25 : 110)));
            this.heights[b] = next < 0.002 ? 0 : next;
        }
    }

    /** All the way down. */
    public get isFlat(): boolean {
        return this.heights.every((h) => h === 0);
    }

    /** The sound at a spot in the song (0 to 1 a bar), between the pictures on either side of it. */
    private soundAt(spot: number): number[] | undefined {
        while (this.pictures.length > 1 && this.pictures[1].time <= spot) this.pictures.shift();
        const before: Picture | undefined = this.pictures[0];
        const next: Picture | undefined = this.pictures[1];
        if (before === undefined || before.time > spot + STALE_MS || spot - before.time > STALE_MS) return undefined;
        const part = next !== undefined && spot > before.time ? (spot - before.time) / (next.time - before.time) : 0;
        return Array.from(before.levels, (v, b) => (part > 0 ? v + (next.levels[b] - v) * part : v) / 255);
    }
}
