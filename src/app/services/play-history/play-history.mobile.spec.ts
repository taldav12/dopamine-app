// The history service against a real SQLite database (sql.js, as on the phone).

jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));
jest.mock('../../data/database-factory', () => ({ DatabaseFactory: class {} }));
jest.mock('../../../mobile/shims/vfs', () => ({
    norm: (p: string) => p,
    getFileBytes: () => undefined,
    writeFile: () => undefined,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Database = require('../../../mobile/shims/better-sqlite3');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const initSqlJs = require('sql.js');

import { PlayHistoryService } from './play-history.service';

const MIN = 60_000;
const DAY = 86_400_000;

function song(path: string, title: string, artist: string, genres: string, duration: number): any {
    return {
        path,
        fileName: path.split('/').pop(),
        rawTitle: title,
        track: { trackTitle: title, albumTitle: 'Album ' + artist, albumArtists: `;${artist};`, artists: `;${artist};`, genres, duration },
    };
}

describe('PlayHistoryService stats', () => {
    let db: any;
    let service: PlayHistoryService;
    let dbIndex = 0;

    beforeAll(async () => {
        Database.init(await initSqlJs());
    });

    beforeEach(() => {
        db = new Database(`/test-${dbIndex++}.db`);
        db.exec(
            `CREATE TABLE Track (Path TEXT, TrackTitle TEXT, FileName TEXT, AlbumTitle TEXT, AlbumArtists TEXT, Artists TEXT, Genres TEXT, Duration INTEGER);`,
        );
        service = new PlayHistoryService({ create: () => db } as any);
    });

    afterEach(() => clearTimeout(db._timer));

    function addToLibrary(t: any): void {
        db.prepare('INSERT INTO Track VALUES (?, ?, ?, ?, ?, ?, ?, ?);').run(
            t.path,
            t.track.trackTitle,
            t.fileName,
            t.track.albumTitle,
            t.track.albumArtists,
            t.track.artists,
            t.track.genres,
            t.track.duration,
        );
    }

    it('combines estimated old plays with logged listening time and skips', () => {
        const now = Date.now();
        const a = song('/m/a.mp3', 'Alpha', 'Ara', ';Indie;', 4 * MIN);
        const b = song('/m/b.mp3', 'Beta', 'Harbors', ';Rock;', 3 * MIN);
        addToLibrary(a);
        addToLibrary(b);

        // Before the listen log existed: two plays of A, counted as full length each.
        service.recordPlay(a as any, now - 10 * DAY);
        service.recordPlay(a as any, now - 9 * DAY);
        // Since then: one counted play of B, listened to the end, and one skip of B.
        service.recordListen(b as any, {
            startedAt: now - 2 * DAY,
            listenedMs: 3 * MIN,
            durationMs: 3 * MIN,
            endPositionMs: -1,
            completed: true,
        });
        service.recordPlay(b as any, now - 2 * DAY + MIN);
        service.recordListen(b as any, {
            startedAt: now - DAY,
            listenedMs: 40_000,
            durationMs: 3 * MIN,
            endPositionMs: 40_000,
            completed: false,
        });
        // A quick skip of A: listening time, but no effect on the skip ratio.
        service.recordListen(a as any, {
            startedAt: now - DAY,
            listenedMs: 10_000,
            durationMs: 4 * MIN,
            endPositionMs: 10_000,
            completed: false,
        });

        const all = service.getReport('all', now);
        const byTitle = new Map(all.songs.map((s) => [s.song, s]));
        expect(byTitle.get('Alpha')).toMatchObject({ plays: 2, playtimeMs: 8 * MIN + 10_000, skips: 0, rated: 0 });
        expect(byTitle.get('Beta')).toMatchObject({ plays: 1, playtimeMs: 3 * MIN + 40_000, skips: 1, rated: 2 });
        expect(all.genres.map((g) => g.genre)).toEqual(['Indie', 'Rock']);
        expect(all.artists.map((x) => x.artist)).toEqual(['Ara', 'Harbors']);

        // The past week only has the logged listens.
        const week = service.getReport('week', now);
        expect(week.songs.map((s) => [s.song, s.plays, s.playtimeMs])).toEqual([
            ['Beta', 1, 3 * MIN + 40_000],
            ['Alpha', 0, 10_000],
        ]);
        expect(service.getListenLogStart()).toBe(now - 2 * DAY);
    });

    it('keeps songs that left the library, with the tags saved at the time', () => {
        const now = Date.now();
        const gone = song('/m/gone.mp3', 'Gone', 'Nobody', ';Jazz;', 2 * MIN);
        service.recordListen(gone as any, {
            startedAt: now - DAY,
            listenedMs: 2 * MIN,
            durationMs: 2 * MIN,
            endPositionMs: -1,
            completed: true,
        });
        const report = service.getReport('all', now);
        expect(report.songs.map((s) => [s.song, s.artist, s.album])).toEqual([['Gone', 'Nobody', 'Album Nobody']]);
        expect(report.genres.map((g) => g.genre)).toEqual(['Jazz']);
    });
});
