import { clampSleepMinutes, findQueueEnd, formatAbout, formatCountdown, formatSleepLength, songCount } from './sleep-timer';

describe('sleep timer', () => {
    it('labels the lengths like the buttons', () => {
        expect([15, 30, 45, 60, 90, 120].map(formatSleepLength)).toEqual(['15 min', '30 min', '45 min', '1 hour', '1.5 hours', '2 hours']);
        expect(formatSleepLength(75)).toBe('75 min');
        expect(formatSleepLength(240)).toBe('4 hours');
    });

    it('keeps custom lengths between 5 minutes and 4 hours, in steps of 5', () => {
        expect(clampSleepMinutes(0)).toBe(5);
        expect(clampSleepMinutes(23)).toBe(25);
        expect(clampSleepMinutes(500)).toBe(240);
        expect(clampSleepMinutes(NaN)).toBe(30);
    });

    it('counts down in minutes and seconds, with hours from an hour up', () => {
        expect(formatCountdown(23 * 60000 + 41000)).toBe('23:41');
        expect(formatCountdown(65 * 60000 + 9000)).toBe('1:05:09');
        expect(formatCountdown(500)).toBe('0:01'); // rounds up: 0:00 only once it's done
        expect(formatCountdown(0)).toBe('0:00');
        expect(formatCountdown(-3000)).toBe('0:00');
    });

    it('rounds "about" lengths to minutes', () => {
        expect(formatAbout(58 * 60000)).toBe('58 min');
        expect(formatAbout(80 * 60000)).toBe('1 h 20 min');
        expect(formatAbout(120 * 60000)).toBe('2 h');
        expect(formatAbout(10000)).toBe('1 min');
        expect(songCount(1)).toBe('1 song');
        expect(songCount(14)).toBe('14 songs');
    });

    describe('end of the queue', () => {
        const a = { path: '/a.mp3', durationInMilliseconds: 200000 };
        const b = { path: '/b.mp3', durationInMilliseconds: 180000 };
        const c = { path: '/c.mp3', durationInMilliseconds: 240000 };

        it('finds the last song and what is left until then', () => {
            expect(findQueueEnd([a, b, c], a, 50000)).toEqual({ lastPath: '/c.mp3', songsAfter: 2, msLeft: 50000 + 180000 + 240000 });
        });

        it('is the playing song itself when it is the last one', () => {
            expect(findQueueEnd([a, b, c], c, 1000)).toEqual({ lastPath: '/c.mp3', songsAfter: 0, msLeft: 1000 });
        });

        it('finds the playing song by path when it is a copy', () => {
            expect(findQueueEnd([a, b, c], { ...b }, 0)?.songsAfter).toBe(1);
        });

        it('has no end when the playing song is not in the queue', () => {
            expect(findQueueEnd([a, b], c, 0)).toBeUndefined();
            expect(findQueueEnd([], a, 0)).toBeUndefined();
            expect(findQueueEnd([a], undefined, 0)).toBeUndefined();
        });
    });
});
