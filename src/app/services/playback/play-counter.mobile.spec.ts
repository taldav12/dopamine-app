import { PlayCounter } from './play-counter';

describe('PlayCounter', () => {
    let now: number;
    let counter: PlayCounter;

    beforeEach(() => {
        now = 0;
        counter = new PlayCounter(() => now);
    });

    it('counts a long song after 60 seconds of listening', () => {
        counter.start('a', 200_000, 0);
        now = 59_000;
        expect(counter.tick()).toBe(false);
        now = 60_000;
        expect(counter.tick()).toBe(true);
        now = 120_000;
        expect(counter.tick()).toBe(false);
        expect(counter.finish(true)).toBe('counted-before');
    });

    it('does not count paused time', () => {
        counter.start('a', 200_000, 0);
        now = 30_000;
        counter.setPlaying(false);
        now = 500_000;
        expect(counter.tick()).toBe(false);
        counter.setPlaying(true);
        now = 529_000;
        expect(counter.tick()).toBe(false);
        now = 530_000;
        expect(counter.tick()).toBe(true);
    });

    it('treats a long song skipped before 60 seconds as skipped', () => {
        counter.start('a', 200_000, 0);
        now = 20_000;
        expect(counter.finish(false)).toBe('skipped');
    });

    it('counts a short song only when played start to end', () => {
        counter.start('intro', 42_000, 0);
        now = 42_000;
        expect(counter.tick()).toBe(false);
        expect(counter.finish(true)).toBe('played');
    });

    it('does not count a short song that was skipped ahead', () => {
        counter.start('intro', 42_000, 0);
        now = 5_000;
        counter.markSeeked();
        now = 20_000;
        expect(counter.finish(true)).toBe('skipped');
    });

    it('does not count a short song started halfway', () => {
        counter.start('intro', 42_000, 21_000);
        now = 21_000;
        expect(counter.finish(true)).toBe('skipped');
    });

    it('does not count a short song skipped before the end', () => {
        counter.start('intro', 42_000, 0);
        now = 30_000;
        expect(counter.finish(false)).toBe('skipped');
    });

    it('counts a long song when a late tick sees the threshold was passed', () => {
        // The app may be asleep while the screen is off; the next tick still counts it.
        counter.start('a', 200_000, 0);
        now = 190_000;
        expect(counter.finish(true)).toBe('played');
    });

    it('uses the real length when the tagged length is wrong', () => {
        // Tag says 31 s, the file really is 185 s: it must not be treated as a short song.
        counter.start('a', 31_000, 0);
        counter.updateDuration(185_000);
        now = 40_000;
        expect(counter.tick()).toBe(false);
        expect(counter.finish(false)).toBe('skipped');
    });

    it('starts fresh for each song', () => {
        counter.start('a', 200_000, 0);
        now = 61_000;
        expect(counter.tick()).toBe(true);
        counter.finish(false);
        counter.start('b', 200_000, 0);
        now = 100_000;
        expect(counter.tick()).toBe(false);
        expect(counter.currentPath).toBe('b');
    });

    it('counts songs by their real times when the app catches up after sleeping', () => {
        // Song a started at 0 and ended at 200 s, song b then ended at 290 s, but the app only
        // heard about it all at 300 s.
        counter.start('a', 200_000, 0);
        now = 300_000;
        expect(counter.finish(true, 200_000)).toBe('played');
        counter.start('b', 90_000, 0, true, 200_000);
        expect(counter.finish(true, 290_000)).toBe('played');
        // A short song only partly heard is still a skip.
        counter.start('c', 50_000, 0, true, 290_000);
        expect(counter.finish(true, 300_000)).toBe('skipped');
    });

    it('leaves out time paused from outside the app, even when told late', () => {
        counter.start('a', 300_000, 0);
        now = 200_000;
        // Paused on the lock screen at 30 s and resumed at 90 s; the app hears of it at 200 s.
        counter.setPlaying(false, 30_000);
        counter.setPlaying(true, 90_000);
        // Paused again at 110 s: 30 + 20 seconds heard.
        counter.setPlaying(false, 110_000);
        expect(counter.finish(false, 200_000)).toBe('skipped');
        expect(counter.listenedMilliseconds).toBe(50_000);
    });
});
