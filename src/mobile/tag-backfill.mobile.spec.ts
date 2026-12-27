// eslint-disable-next-line @typescript-eslint/no-require-imports
const initSqlJs = require('sql.js');
import { addMissingGenres, backfillMissingTags, BackfillDb, splitJoinedArtists } from './tag-backfill';

// Minimal better-sqlite3 style wrapper over sql.js, like the app's shim.
function wrap(db: any): BackfillDb {
    return {
        prepare(sql: string) {
            return {
                all: (...params: unknown[]) => {
                    const st = db.prepare(sql);
                    st.bind(params);
                    const rows: unknown[] = [];
                    while (st.step()) rows.push(st.getAsObject());
                    st.free();
                    return rows;
                },
                run: (...params: unknown[]) => db.run(sql, params),
            };
        },
    };
}

describe('backfillMissingTags', () => {
    it('fills only empty years and genres and leaves everything else alone', async () => {
        const SQL = await initSqlJs();
        const raw = new SQL.Database();
        raw.run('CREATE TABLE Track (Path TEXT, Year INTEGER, Genres TEXT, DateAdded INTEGER, PlayCount INTEGER)');
        raw.run("INSERT INTO Track VALUES ('/m/risk.mp3', 0, '', 111, 7)");
        raw.run("INSERT INTO Track VALUES ('/m/old.mp3', 1999, ';Rock;', 222, 3)");
        raw.run("INSERT INTO Track VALUES ('/m/gone.mp3', NULL, NULL, 333, 0)");

        const changed = backfillMissingTags(wrap(raw), [
            { path: '/m/risk.mp3', year: 2024, genre: 'Pop' },
            { path: '/m/old.mp3', year: 2005, genre: 'Jazz' },
        ]);

        const rows = raw.exec('SELECT Path, Year, Genres, DateAdded, PlayCount FROM Track ORDER BY Path')[0].values;
        expect(changed).toBe(2);
        expect(rows).toEqual([
            ['/m/gone.mp3', null, null, 333, 0],
            ['/m/old.mp3', 1999, ';Rock;', 222, 3],
            ['/m/risk.mp3', 2024, ';Pop;', 111, 7],
        ]);
    });
});

describe('splitJoinedArtists', () => {
    it('splits artists that were kept as one name, and nothing else', async () => {
        const SQL = await initSqlJs();
        const raw = new SQL.Database();
        raw.run('CREATE TABLE Track (Path TEXT, Artists TEXT, PlayCount INTEGER)');
        raw.run("INSERT INTO Track VALUES ('/m/remember.mp3', ';Fort Minor/Styles of Beyond;', 5)");
        raw.run("INSERT INTO Track VALUES ('/m/acdc.mp3', ';AC/DC;', 2)");
        raw.run("INSERT INTO Track VALUES ('/m/edited.mp3', ';Someone Else;', 1)");

        splitJoinedArtists(wrap(raw), [
            {
                path: '/m/remember.mp3',
                year: 0,
                genre: '',
                artist: 'Fort Minor/Styles of Beyond',
                artists: ['Fort Minor', 'Styles of Beyond'],
            },
            { path: '/m/acdc.mp3', year: 0, genre: '', artist: 'AC/DC', artists: ['AC/DC'] },
            // Changed in the library since (e.g. filled in from MusicBrainz): left alone.
            { path: '/m/edited.mp3', year: 0, genre: '', artist: 'A/B', artists: ['A', 'B'] },
        ]);

        const rows = raw.exec('SELECT Path, Artists, PlayCount FROM Track ORDER BY Path')[0].values;
        expect(rows).toEqual([
            ['/m/acdc.mp3', ';AC/DC;', 2],
            ['/m/edited.mp3', ';Someone Else;', 1],
            ['/m/remember.mp3', ';Fort Minor;;Styles of Beyond;', 5],
        ]);
    });
});

describe('addMissingGenres', () => {
    it('gives songs indexed with one genre all of them, and leaves other genres alone', async () => {
        const SQL = await initSqlJs();
        const raw = new SQL.Database();
        raw.run('CREATE TABLE Track (Path TEXT, Genres TEXT, PlayCount INTEGER)');
        raw.run("INSERT INTO Track VALUES ('/m/first.mp3', ';Dance;', 5)");
        raw.run("INSERT INTO Track VALUES ('/m/joined.mp3', ';Dance/Pop;', 4)");
        raw.run("INSERT INTO Track VALUES ('/m/looked-up.mp3', ';Techno;', 3)");
        raw.run("INSERT INTO Track VALUES ('/m/single.mp3', ';Rock;', 2)");
        raw.run("INSERT INTO Track VALUES ('/m/done.mp3', ';Dance;;Pop;', 1)");

        const tracks = [
            { path: '/m/first.mp3', year: 0, genre: 'Dance;Pop; House', androidGenre: 'Dance' },
            { path: '/m/joined.mp3', year: 0, genre: 'Dance;Pop', androidGenre: 'Dance/Pop' },
            { path: '/m/looked-up.mp3', year: 0, genre: 'Dance;Pop', androidGenre: 'Dance' },
            { path: '/m/single.mp3', year: 0, genre: 'Jazz', androidGenre: 'Jazz' },
            { path: '/m/done.mp3', year: 0, genre: 'Dance;Pop', androidGenre: 'Dance' },
            { path: '/m/not-in-library.mp3', year: 0, genre: 'Dance;Pop', androidGenre: 'Dance' },
        ];
        expect(addMissingGenres(wrap(raw), tracks)).toBe(2);
        expect(addMissingGenres(wrap(raw), tracks)).toBe(0);

        const rows = raw.exec('SELECT Path, Genres, PlayCount FROM Track ORDER BY PlayCount DESC')[0].values;
        expect(rows).toEqual([
            ['/m/first.mp3', ';Dance;;Pop;;House;', 5],
            ['/m/joined.mp3', ';Dance;;Pop;', 4],
            ['/m/looked-up.mp3', ';Techno;', 3],
            ['/m/single.mp3', ';Rock;', 2],
            ['/m/done.mp3', ';Dance;;Pop;', 1],
        ]);
    });
});
