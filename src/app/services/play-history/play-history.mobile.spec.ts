// The history service against a real SQLite database (sql.js, as on the phone).

jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));
jest.mock('../../data/database-factory', () => ({ DatabaseFactory: class {} }));
// The stored files. A null: storing files fails.
let mockFiles: Map<string, Uint8Array> | null = new Map();
jest.mock('../../../mobile/shims/vfs', () => ({
    norm: (p: string) => p,
    getFileBytes: (p: string) => mockFiles?.get(p),
    writeFile: (p: string, data: Uint8Array) => {
        if (!mockFiles) throw new Error('No room');
        mockFiles.set(p, data);
    },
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
        mockFiles = new Map();
        db = new Database(`/test-${dbIndex++}.db`);
        db.exec(
            `CREATE TABLE Track (Path TEXT, TrackTitle TEXT, FileName TEXT, AlbumTitle TEXT, AlbumArtists TEXT, Artists TEXT, Genres TEXT, Duration INTEGER);`,
        );
    });

    afterEach(() => clearTimeout(db._timer));

    const createListenArchive = (year: number): any => new Database(`/archive-${year}.db`);
    const service = (): PlayHistoryService => new PlayHistoryService({ create: () => db, createListenArchive } as any);

    function archived(year: number): any[] {
        if (!mockFiles?.has(`/archive-${year}.db`)) return [];
        const archive = createListenArchive(year);
        const rows = archive.prepare('SELECT * FROM Listen ORDER BY StartedAt;').all();
        archive.close();
        return rows;
    }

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

    describe('the archive of listens older than 12 months', () => {
        const a = song('/m/a.mp3', 'Alpha', 'Ara', ';Indie;', 4 * MIN);
        const b = song('/m/b.mp3', 'Beta', 'Bo', ';Rock;', 4 * MIN);
        const now = at(2026, 7, 1);

        beforeEach(() => [a, b].forEach(addToLibrary));

        it('keeps every listen, in a file per year', () => {
            const s = service();
            s.recordListen(a, heard(at(2024, 3, 10), 50_000, { endPositionMs: 70_000 }));
            s.recordListen(b, heard(at(2024, 12, 31), 4 * MIN, { completed: true, counted: true }));
            s.recordListen(a, heard(at(2025, 2, 1), 3 * MIN));
            s.recordListen(a, heard(at(2026, 5, 1), 2 * MIN));
            s.rollUp(now);
            expect(archived(2024)).toMatchObject([
                {
                    SongID: 1,
                    StartedAt: at(2024, 3, 10),
                    ListenedMs: 50_000,
                    DurationMs: 4 * MIN,
                    EndPositionMs: 70_000,
                    Completed: 0,
                    Counted: 0,
                    Estimated: 0,
                },
                { SongID: 2, StartedAt: at(2024, 12, 31), ListenedMs: 4 * MIN, Completed: 1, Counted: 1 },
            ]);
            expect(archived(2024)[0].OffsetMin).toBe(-new Date(at(2024, 3, 10)).getTimezoneOffset() + 0);
            expect(archived(2025)).toHaveLength(1);
            expect(archived(2026)).toHaveLength(0);
            // The main database was stored along with it, already without them.
            const stored = new (Object.getPrototypeOf(db._db).constructor)(mockFiles!.get(db._path));
            expect(stored.exec('SELECT COUNT(*) FROM Listen;')[0].values[0][0]).toBe(1);

            // The next move adds to the same year's file.
            const later = at(2026, 9, 1);
            s.recordListen(b, heard(at(2025, 7, 20), 1 * MIN));
            s.rollUp(later);
            expect(archived(2025).map((r) => r.ListenedMs)).toEqual([3 * MIN, 1 * MIN]);
        });

        it('waits until there is about a month to move', () => {
            const s = service();
            s.recordListen(a, heard(now - 380 * DAY, 2 * MIN));
            expect(s.getReport('all', now).playtimeMs).toBe(2 * MIN);
            expect(archived(2025)).toHaveLength(0);
            expect(service().getReport('all', now + 20 * DAY).playtimeMs).toBe(2 * MIN);
            expect(archived(2025)).toHaveLength(1);
            expect(db.prepare('SELECT COUNT(*) AS n FROM Listen;').get().n).toBe(0);
        });

        it('leaves the listens where they are when the archive fails', () => {
            const s = new PlayHistoryService({
                create: () => db,
                createListenArchive: () => {
                    throw new Error('No room');
                },
            } as any);
            s.recordListen(a, heard(at(2024, 3, 10), 2 * MIN));
            expect(() => s.rollUp(now)).toThrow('No room');
            expect(db.prepare('SELECT COUNT(*) AS n FROM Listen;').get().n).toBe(1);
            expect(db.prepare('SELECT COUNT(*) AS n FROM YearTotal;').get().n).toBe(0);
        });

        it('has no doubles when the app closed after storing only the archive', () => {
            const s = service();
            s.recordListen(a, heard(at(2024, 3, 10), 2 * MIN));
            s.recordListen(b, heard(at(2024, 3, 11), 3 * MIN));
            // As stored before the move.
            const before = db._db.export();
            s.rollUp(now);
            clearTimeout(db._timer);
            mockFiles!.set('/before.db', before);
            db = new Database('/before.db');
            const again = service();
            expect(again.getReport('all', now).playtimeMs).toBe(5 * MIN);
            expect(archived(2024)).toHaveLength(2);
            expect(db.prepare('SELECT COUNT(*) AS n FROM Listen;').get().n).toBe(0);
        });

        it('keeps the weekday and hour of older years', () => {
            const s = service();
            const local = (y: number, m: number, d: number, h: number): number => new Date(y, m - 1, d, h, 10).getTime();
            s.recordListen(a, heard(local(2024, 3, 11, 8), 2 * MIN)); // a Monday
            s.recordListen(b, heard(local(2024, 3, 12, 21), 3 * MIN)); // a Tuesday
            s.recordListen(b, heard(local(2025, 3, 10, 21), 4 * MIN)); // a Monday
            s.recordListen(a, heard(local(2026, 6, 30, 8), 5 * MIN)); // a Tuesday
            const extras = (p: any): any => s.getExtras(p, s.getReport(p, now), now);
            expect(extras('all').weekdayMs).toEqual([6 * MIN, 8 * MIN, 0, 0, 0, 0, 0]);
            expect(extras('all').hourMs[8]).toBe(7 * MIN);
            expect(extras('all').hourMs[21]).toBe(7 * MIN);
            expect(extras(2024).weekdayMs).toEqual([2 * MIN, 3 * MIN, 0, 0, 0, 0, 0]);
            // From the first listen (Mon 11 Mar 2024) to the end of the year: 296 days.
            expect(extras(2024).weekdayCount.reduce((x: number, y: number) => x + y, 0)).toBe(296);
            expect(extras('year').weekdayMs).toEqual([0, 5 * MIN, 0, 0, 0, 0, 0]);
        });

        it('puts a listen at the hour it was where you were', () => {
            const s = service();
            // 23:30 UTC on a Sunday: Monday 08:30 in Tokyo.
            s.recordListen(a, heard(Date.UTC(2026, 5, 28, 23, 30), 2 * MIN));
            db.exec('UPDATE Listen SET OffsetMin = 540;');
            const extras = s.getExtras('week', s.getReport('week', now), now);
            expect(extras.weekdayMs[0]).toBe(2 * MIN);
            expect(extras.hourMs[8]).toBe(2 * MIN);
        });

        it('knows what was new in a period from when each song was first played', () => {
            const s = service();
            s.recordListen(a, heard(at(2024, 3, 10), 2 * MIN));
            s.recordListen(a, heard(at(2026, 6, 28), 2 * MIN));
            s.recordListen(b, heard(at(2026, 6, 29), 2 * MIN));
            const news = (p: any): any => {
                const { newSongs, newArtists } = s.getExtras(p, s.getReport(p, now), now);
                return [newSongs, newArtists];
            };
            expect(news('week')).toEqual([1, 1]);
            expect(news('year')).toEqual([1, 1]);
            expect(news(2026)).toEqual([1, 1]);
            // Nothing was played before 2024, so "new" says nothing there.
            expect(news(2024)).toEqual([undefined, undefined]);
        });
    });

    it('updates a history from before the time zone and first plays were kept', () => {
        db.exec(`CREATE TABLE StatSong (SongID INTEGER PRIMARY KEY AUTOINCREMENT, Path TEXT UNIQUE, Title TEXT, FileName TEXT, Album TEXT,
                     AlbumArtists TEXT, Artists TEXT, Genres TEXT);
                 CREATE TABLE Listen (SongID INTEGER, StartedAt INTEGER, ListenedMs INTEGER, DurationMs INTEGER, EndPositionMs INTEGER,
                     Completed INTEGER, Counted INTEGER);
                 CREATE TABLE YearTotal (SongID INTEGER, Year INTEGER, PlaytimeMs INTEGER, Plays INTEGER, Skips INTEGER, Rated INTEGER,
                     LastPlayed INTEGER, PRIMARY KEY (SongID, Year));
                 INSERT INTO StatSong (Path, Title, Artists) VALUES ('/m/a.mp3', 'Alpha', ';Ara;'), ('/m/b.mp3', 'Beta', ';Bo;'), ('/m/c.mp3', 'Gamma', ';Cy;');`);
        const now = at(2026, 12, 15);
        const listen = db.prepare('INSERT INTO Listen VALUES (?, ?, ?, 240000, -1, 1, 1);');
        listen.run(1, now - DAY, 4 * MIN);
        listen.run(2, now - 2 * DAY, 4 * MIN);
        listen.run(2, now - 40 * DAY, 4 * MIN);
        db.prepare('INSERT INTO YearTotal VALUES (1, 2024, 60000, 1, 0, 1, ?);').run(at(2024, 5, 1));

        const s = service();
        const report = s.getReport('month', now);
        expect(report.playtimeMs).toBe(8 * MIN);
        expect(s.getExtras('month', report, now)).toMatchObject({ newSongs: 0, newArtists: 0 });
        expect(db.prepare('SELECT FirstPlayed AS t FROM StatSong ORDER BY SongID;').all()).toEqual([
            { t: at(2024, 5, 1) },
            { t: now - 40 * DAY },
            { t: null },
        ]);
        expect(s.getExtras('all', s.getReport('all', now), now).hourMs.reduce((x, y) => x + y, 0)).toBe(12 * MIN);
        // A second start changes nothing.
        expect(service().getReport('all', now).playtimeMs).toBe(13 * MIN);
    });

    it('gives a year per song and day, with the listens that moved to the archive', () => {
        const s = service();
        const a = song('/m/a.mp3', 'A', 'A', '', 4 * MIN);
        const b = song('/m/b.mp3', 'B', 'B', '', 4 * MIN);
        s.recordListen(a, heard(at(2025, 12, 31), MIN));
        s.recordListen(a, heard(at(2026, 1, 2), 2 * MIN));
        s.recordListen(a, heard(at(2026, 1, 2) + MIN, 3 * MIN));
        s.recordListen(b, heard(at(2026, 12, 9), 4 * MIN));
        const expected = [
            { path: '/m/a.mp3', day: 1, ms: 5 * MIN },
            { path: '/m/b.mp3', day: 342, ms: 4 * MIN },
        ];
        const days = (): unknown[] => s.getYearDays(2026).sort((x, y) => x.day - y.day);
        expect(days()).toEqual(expected);
        expect(mockFiles?.has('/archive-2026.db')).toBe(false);
        const size = { playtimeMs: 9 * MIN, songs: 2, first: at(2025, 12, 31) };
        expect(s.getYearSize(2026)).toEqual(size);

        // More than a year later January's listens are in the archive, December's aren't.
        s.rollUp(at(2027, 10, 1));
        expect(archived(2026).length).toBe(2);
        expect(days()).toEqual(expected);
        expect(s.getYearSize(2026)).toEqual(size);
        expect(s.getYearSize(2024)).toEqual({ ...size, playtimeMs: 0, songs: 0 });
    });
});
