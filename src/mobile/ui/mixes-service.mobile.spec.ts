// Showing last time's mixes at the start, and remaking them after.

jest.mock('@angular/core', () => ({ Injectable: () => () => undefined, NgZone: class {} }));
jest.mock('../../app/common/io/file-access.base', () => ({ FileAccessBase: class {} }));
jest.mock('../../app/services/play-history/play-history.service', () => ({ PlayHistoryService: class {} }));
jest.mock('../../app/services/playlist/playlist.service.base', () => ({ PlaylistServiceBase: class {} }));
jest.mock('../../app/services/track/track-model', () => ({ TrackModel: class {} }));
jest.mock('./mobile-library.service', () => ({ MobileLibraryService: class {} }));
const mockFiles = new Map<string, string>();
jest.mock('../shims/vfs', () => ({
    exists: (p: string) => mockFiles.has(p),
    readFile: (p: string) => mockFiles.get(p),
    writeFile: (p: string, text: string) => mockFiles.set(p, text),
}));

import { Subject } from 'rxjs';
import { MixesService } from './mixes.service';

const FILE = '/dopamine/Cache/mixes.json';
const DAY = 86_400_000;

describe('MixesService at the start', () => {
    let songs: string[];
    let monthPlays: number;
    let getReport: jest.Mock;

    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(new Date(2026, 11, 9, 12));
        mockFiles.clear();
        songs = Array.from({ length: 40 }, (_, i) => `/m/${i}.mp3`);
        monthPlays = 6;
        getReport = jest.fn((period: string) => ({
            songs: songs
                .slice(0, period === 'month' ? monthPlays : 20)
                .map((path, i) => ({ path, plays: 30 - i, playtimeMs: 200_000, skips: 0, rated: 5, lastPlayed: Date.now() - 2 * DAY })),
        }));
    });

    afterEach(() => jest.useRealTimers());

    /** The app starting. */
    function start(): MixesService {
        const tracks = songs.map((path, i) => ({ path, love: i === 39 ? 1 : 0, dateAdded: 0 }));
        const library = { tracks, version: 1, genres: [{ displayName: 'Rock' }], tracksForGenre: () => tracks, performerOf: () => 'Ara' };
        const zone = { run: (f: () => void) => f() };
        return new MixesService(library as any, { changed$: new Subject(), getReport } as any, {} as any, {} as any, zone as any);
    }

    it('makes the mixes right away the first time, and stores them', () => {
        const mixes = start().mixes;
        expect(mixes.daily).toHaveLength(1);
        expect(mixes.onRepeat?.paths).toHaveLength(6);
        expect(JSON.parse(mockFiles.get(FILE)!).mixes.onRepeat.paths).toHaveLength(6);
    });

    it("shows last time's mixes without reading the play history, then remakes them", () => {
        const before = start().mixes;
        getReport.mockClear();
        monthPlays = 9;

        const s = start();
        expect(s.mixes).toEqual(before);
        expect(s.mixes).toEqual(before);
        expect(getReport).not.toHaveBeenCalled();

        jest.advanceTimersByTime(5000);
        expect(getReport).toHaveBeenCalled();
        expect(s.mixes.onRepeat?.paths).toHaveLength(9);
        // Same day: the daily mixes stay the same.
        expect(s.mixes.daily).toEqual(before.daily);
        expect(JSON.parse(mockFiles.get(FILE)!).mixes.onRepeat.paths).toHaveLength(9);
    });

    it('changes the daily mixes on a new day', () => {
        const before = start().mixes;
        jest.setSystemTime(Date.now() + DAY);
        const s = start();
        expect(s.mixes.daily).toEqual(before.daily);
        jest.advanceTimersByTime(5000);
        expect(s.mixes.daily).toHaveLength(1);
        expect(s.mixes.daily[0].paths).not.toEqual(before.daily[0].paths);
    });

    it('makes them right away when the stored ones are unreadable', () => {
        for (const text of ['', '{', '{"mixes":{}}', '{"dailyKey":"x","mixes":{"daily":[{"id":1}]},"lastPlayed":[]}']) {
            mockFiles.set(FILE, text);
            expect(start().mixes.daily).toHaveLength(1);
        }
    });
});
