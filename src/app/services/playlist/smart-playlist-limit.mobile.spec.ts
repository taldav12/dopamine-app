import { limitTracks } from './smart-playlist-limit';

describe('smart playlist limit', () => {
    const MB = 1024 * 1024;
    const tracks = [1, 2, 3].map((n) => ({ n, duration: 4 * 60000, fileSize: 400 * MB }));
    const kept = (type: string | undefined, value: number | undefined): number => limitTracks(tracks, type, value).length;

    it('keeps the songs that fit in the minutes', () => {
        expect(kept('minutes', 10)).toBe(2);
        expect(kept('minutes', 12)).toBe(3);
        expect(kept('minutes', 3)).toBe(0);
    });

    it('keeps the songs that fit in the size', () => {
        expect(kept('MB', 800)).toBe(2);
        expect(kept('GB', 1)).toBe(2);
    });

    it('leaves other limits to the database', () => {
        expect(kept('songs', 1)).toBe(3);
        expect(kept(undefined, undefined)).toBe(3);
        expect(kept('minutes', 0)).toBe(3);
    });
});
