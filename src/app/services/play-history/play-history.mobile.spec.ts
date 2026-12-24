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

import { ListenInfo, PlayHistoryService } from './play-history.service';

const MIN = 60_000;
const DAY = 86_400_000;
const at = (y: number, m: number, d: number): number => new Date(y, m - 1, d, 12).getTime();

function song(path: string, title: string, artist: string, genres: string, duration: number): any {
    return {
        path,
        fileName: path.split('/').pop(),
        rawTitle: title,
        track: { trackTitle: title, albumTitle: 'Album ' + artist, albumArtists: `;${artist};`, artists: `;${artist};`, genres, duration },
    };
}

function heard(startedAt: number, listenedMs: number, more: Partial<ListenInfo> = {}): ListenInfo {
    return { startedAt, listenedMs, durationMs: 4 * MIN, endPositionMs: -1, completed: false, counted: false, ...more };
}

describe('PlayHistoryService', () => {
    let db: any;
    let dbIndex = 0;

    beforeAll(async () => {
        Database.init(await initSqlJs());
    });

    beforeEach(() => {
        db = new Database(`/test-${dbIndex++}.db`);
        db.exec(
            `CREATE TABLE Track (Path TEXT, TrackTitle TEXT, FileName TEXT, AlbumTitle TEXT, AlbumArtists TEXT, Artists TEXT, Genres TEXT, Duration INTEGER);`,
        );
    });

    afterEach(() => clearTimeout(db._timer));

    const service = (): PlayHistoryService => new PlayHistoryService({ create: () => db } as any);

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

    function tableExists(name: string): boolean {
        return !!db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?;").get(name);
    }

    it('counts a skip only after 30 seconds, before 70% of the song and before its last 20 seconds', () => {
        const s = service();
        const now = at(2026, 7, 1);
        const cases: Array<[string, ListenInfo, 'ignored' | 'full' | 'skipped']> = [
            ['under 30 seconds', heard(now - DAY, 29_000), 'ignored'],
            ['short but ended', heard(now - DAY, 10_000, { completed: true }), 'ignored'],
            ['ended', heard(now - DAY, 40_000, { completed: true }), 'full'],
            // 70% of a 4 minute song is 168 seconds.
            ['70% heard', heard(now - DAY, 168_000), 'full'],
            ['under 70%', heard(now - DAY, 150_000), 'skipped'],
            ['moved on in the last 20 seconds', heard(now - DAY, 60_000, { endPositionMs: 225_000 }), 'full'],
            ['moved on before the last 20 seconds', heard(now - DAY, 60_000, { endPositionMs: 200_000 }), 'skipped'],
            ['unknown length', heard(now - DAY, 60_000, { durationMs: 0 }), 'ignored'],
        ];
        cases.forEach(([name, listen], i) => s.recordListen(song(`/m/${i}.mp3`, name, 'A', '', 4 * MIN), listen));
        const bySong = new Map(s.getReport('all', now).songs.map((x) => [x.song, x]));
        for (const [name, , expected] of cases) {
            const x = bySong.get(name)!;
            const outcome = x.rated === 0 ? 'ignored' : x.skips === 1 ? 'skipped' : 'full';
            expect([name, outcome]).toEqual([name, expected]);
        }
    });

    it('moves the old play history into the new tables once, counting each play as a full song', () => {
        const now = Date.now();
        const a = song('/m/a.mp3', 'Alpha', 'Ara', ';Indie;', 4 * MIN);
        addToLibrary(a);
        db.exec(`CREATE TABLE PlayHistory (PlayHistoryID INTEGER PRIMARY KEY AUTOINCREMENT, TrackPath TEXT, TrackTitle TEXT, FileName TEXT,
                 AlbumTitle TEXT, AlbumArtists TEXT, TrackArtists TEXT, DatePlayed INTEGER);`);
        const old = db.prepare(
            'INSERT INTO PlayHistory (TrackPath, TrackTitle, FileName, AlbumTitle, AlbumArtists, TrackArtists, DatePlayed) VALUES (?, ?, ?, ?, ?, ?, ?);',
        );
        old.run(a.path, 'Alpha', 'a.mp3', 'Album Ara', ';Ara;', ';Ara;', now - 10 * DAY);
        old.run(a.path, 'Alpha', 'a.mp3', 'Album Ara', ';Ara;', ';Ara;', now - 9 * DAY);
        old.run('/m/gone.mp3', 'Gone', 'gone.mp3', 'Lost', ';Nobody;', ';Nobody;', now - 8 * DAY);

        const s = service();
        const report = s.getReport('all', now);
        expect(tableExists('PlayHistory')).toBe(false);
        const bySong = new Map(report.songs.map((x) => [x.song, x]));
        expect(bySong.get('Alpha')).toMatchObject({ plays: 2, playtimeMs: 8 * MIN, artist: 'Ara' });
        // No longer in the library: tags from the old history, no known length.
        expect(bySong.get('Gone')).toMatchObject({ plays: 1, playtimeMs: 0, artist: 'Nobody', album: 'Lost' });
        expect(s.getListenLogStart()).toBeGreaterThanOrEqual(now);

        // A fresh start (the app restarting) doesn't convert anything again.
        expect(service().getReport('all', now).plays).toBe(3);
    });

    it('adds plays and listens up per song, with the library tags', () => {
        const s = service();
        const now = Date.now();
        const b = song('/m/b.mp3', 'Beta', 'Harbors', ';Rock;', 3 * MIN);
        addToLibrary(b);
        s.recordListen(b, heard(now - 2 * DAY, 3 * MIN, { durationMs: 3 * MIN, completed: true, counted: true }));
        s.recordListen(b, heard(now - DAY, 40_000, { durationMs: 3 * MIN, endPositionMs: 40_000 }));
        // Tags changed in the library since: the stats follow the library.
        db.prepare("UPDATE Track SET TrackTitle = 'Beta (new)' WHERE Path = ?;").run(b.path);
        const [x] = s.getReport('week', now).songs;
        expect(x).toMatchObject({ song: 'Beta (new)', plays: 1, playtimeMs: 3 * MIN + 40_000, skips: 1, rated: 2 });
        expect(s.getListenLogStart()).toBeUndefined();
    });

    it('keeps the last 12 months in detail and adds up older years per song', () => {
        const s = service();
        const now = at(2026, 7, 1);
        const a = song('/m/a.mp3', 'Alpha', 'Ara', ';Indie;', 4 * MIN);
        addToLibrary(a);
        // 2024 (rolled up), early 2025 (rolled up), late 2025 and 2026 (kept in detail).
        for (const when of [at(2024, 3, 10), at(2025, 2, 1), at(2025, 10, 1), at(2026, 5, 1)]) {
            s.recordListen(a, heard(when, 4 * MIN, { completed: true, counted: true }));
        }
        s.recordListen(a, heard(at(2025, 3, 1), 50_000)); // an old skip

        const all = s.getReport('all', now);
        expect(all.songs[0]).toMatchObject({ plays: 4, playtimeMs: 16 * MIN + 50_000, skips: 1, rated: 5 });
        // Only what's newer than 12 months is left in detail.
        expect(db.prepare('SELECT COUNT(*) AS n FROM Listen;').get().n).toBe(2);
        expect(db.prepare('SELECT Year AS year, Plays AS plays, Skips AS skips FROM YearTotal ORDER BY Year;').all()).toEqual([
            { year: 2024, plays: 1, skips: 0 },
            { year: 2025, plays: 1, skips: 1 },
        ]);

        // 2025: its yearly total plus the part of 2025 still kept in detail.
        expect(s.getReport(2025, now).songs[0]).toMatchObject({ plays: 2, playtimeMs: 8 * MIN + 50_000, skips: 1, rated: 3 });
        expect(s.getReport(2024, now).songs[0]).toMatchObject({ plays: 1, playtimeMs: 4 * MIN });
        // The past 12 months never include the yearly totals.
        expect(s.getReport('year', now).songs[0]).toMatchObject({ plays: 2, playtimeMs: 8 * MIN, skips: 0, rated: 2 });
        expect(s.getYearsWithPlays(now)).toEqual([2026, 2025, 2024]);

        // A later roll-up adds to the year's total instead of replacing it.
        const later = at(2026, 11, 1);
        const after = service().getReport('all', later);
        expect(after.songs[0]).toMatchObject({ plays: 4, playtimeMs: 16 * MIN + 50_000, skips: 1, rated: 5 });
        expect(db.prepare('SELECT Plays AS plays FROM YearTotal WHERE Year = 2025;').get().plays).toBe(2);
    });

    it('adds up listening per weekday, compares with the stretch before, and counts what is new', () => {
        const s = service();
        const now = at(2026, 12, 15); // a Tuesday
        const a = song('/m/a.mp3', 'Alpha', 'Ara', ';Indie;', 4 * MIN);
        const b = song('/m/b.mp3', 'Beta', 'Bo', ';Rock;', 4 * MIN);
        const c = song('/m/c.mp3', 'Gamma', 'Ara', ';Indie;', 4 * MIN);
        [a, b, c].forEach(addToLibrary);
        s.recordListen(a, heard(at(2026, 12, 5), 4 * MIN)); // before the week, a Saturday
        s.recordListen(a, heard(at(2026, 12, 12), 3 * MIN)); // Saturday
        s.recordListen(b, heard(at(2026, 12, 14), 2 * MIN)); // Monday
        s.recordListen(c, heard(at(2026, 12, 14), 1 * MIN)); // Monday

        const report = s.getReport('week', now);
        const extras = s.getExtras('week', report, now);
        expect(extras.weekdayMs).toEqual([3 * MIN, 0, 0, 0, 0, 3 * MIN, 0]);
        expect(extras.previousMs).toBe(4 * MIN);
        expect(extras.hourMs).toHaveLength(24);
        expect(extras.hourMs.reduce((a, b) => a + b, 0)).toBe(6 * MIN);
        expect(extras.hourMs[new Date(at(2026, 12, 14)).getHours()]).toBeGreaterThan(0);
        // Beta and Gamma are new songs; Bo is a new artist, Ara isn't.
        expect(extras.newSongs).toBe(2);
        expect(extras.newArtists).toBe(1);

        // All time has nothing before it, and no comparison.
        const all = s.getExtras('all', s.getReport('all', now), now);
        expect(all.newSongs).toBeUndefined();
        expect(all.previousMs).toBeUndefined();
        expect(all.weekdayMs[5]).toBe(7 * MIN);
        // From the first listen (Sat 5 Dec) to today (Tue 15 Dec): two of each weekend day, Monday and Tuesday.
        expect(all.weekdayCount).toEqual([2, 2, 1, 1, 1, 2, 2]);
    });
});
