// The bars on Now playing: matching what the player sends to the moment it's heard.
import { SoundLevelsBatch } from '../native';
import { BARS, SoundBars } from './sound-bars';

const batch = (o: Partial<SoundLevelsBatch>, ...levels: number[]): SoundLevelsBatch => ({
    now: 1000,
    moving: true,
    run: 1,
    last: levels.length,
    times: levels.map((_, i) => 1000 + i * 100),
    levels: btoa(levels.map((l) => String.fromCharCode(l).repeat(BARS)).join('')),
    ...o,
});
/** Lets the bars run from one moment to another. */
const play = (bars: SoundBars, from: number, to: number, playing: boolean = true): number => {
    for (let at = from; at <= to; at += 10) bars.step(at, playing);
    return bars.heights[0];
};

describe('SoundBars', () => {
    it('shows a sound when it is heard, not when it is sent', () => {
        const bars = new SoundBars();
        bars.add(batch({}, 0, 0, 0, 0, 0, 255, 255, 255), 5000);
        expect(play(bars, 5000, 5390)).toBe(0);
        expect(play(bars, 5400, 5600)).toBeGreaterThan(0.9);
    });

    it('asks for what comes after the last picture it has', () => {
        const bars = new SoundBars();
        bars.add(batch({ run: 7, last: 42 }, 10), 0);
        expect([bars.run, bars.after]).toEqual([7, 42]);
    });

    it('drops what was on its way when the player jumps', () => {
        const bars = new SoundBars();
        bars.add(batch({}, 255, 255, 255, 255, 255, 255), 0);
        play(bars, 0, 100);
        bars.add(batch({ run: 2, now: -1, times: [], levels: '' }), 100);
        expect(play(bars, 110, 2000)).toBe(0);
        expect(bars.isFlat).toBe(true);
    });

    it('sinks to nothing when paused, and when no more pictures come', () => {
        const bars = new SoundBars();
        bars.add(batch({}, 255, 255, 255, 255), 0);
        expect(play(bars, 0, 200)).toBeGreaterThan(0.9);
        expect(play(bars, 210, 1500, false)).toBe(0);
        const late = new SoundBars();
        late.add(batch({}, 255, 255), 0);
        play(late, 0, 100);
        expect(play(late, 110, 2000)).toBe(0);
    });

    it('stretches a quiet song, but leaves near silence low', () => {
        const quiet = new SoundBars();
        quiet.add(batch({}, ...new Array<number>(80).fill(115)), 0);
        expect(play(quiet, 0, 7800)).toBeGreaterThan(0.9);
        const silent = new SoundBars();
        silent.add(batch({}, ...new Array<number>(80).fill(12)), 0);
        expect(play(silent, 0, 7800)).toBeLessThan(0.1);
    });
});
