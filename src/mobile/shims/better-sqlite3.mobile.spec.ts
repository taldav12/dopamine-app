// The phone's stand-in for better-sqlite3, on a real SQLite database (sql.js).

const mockFiles = new Map<string, Uint8Array>();
const mockWrites: string[] = [];

jest.mock('./vfs', () => ({
    norm: (p: string) => p,
    getFileBytes: (p: string) => mockFiles.get(p),
    writeFile: (p: string, data: Uint8Array) => {
        mockWrites.push(p);
        mockFiles.set(p, data);
    },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Database = require('./better-sqlite3');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const initSqlJs = require('sql.js');

describe('better-sqlite3 on the phone', () => {
    let db: any;
    let n = 0;

    /** Whether something since the last call has to be written to storage. */
    const saves = (): boolean => {
        mockWrites.length = 0;
        db.save();
        return mockWrites.length > 0;
    };

    beforeAll(async () => {
        Database.init(await initSqlJs());
    });

    beforeEach(() => {
        db = new Database(`/test-${n++}.db`);
        db.exec('CREATE TABLE Song (ID INTEGER PRIMARY KEY AUTOINCREMENT, Path TEXT UNIQUE, Love INTEGER);');
        db.prepare('INSERT INTO Song (Path, Love) VALUES (?, ?);').run('/a', 0);
        saves();
    });

    afterEach(() => db.close());

    it('saves after a change, and only then', () => {
        expect(saves()).toBe(false);
        db.prepare('UPDATE Song SET Love = 1 WHERE Path = ?;').run('/a');
        expect(saves()).toBe(true);
        expect(saves()).toBe(false);
    });

    it('does not save after reading or when nothing changed', () => {
        db.exec('CREATE TABLE IF NOT EXISTS Song (ID INTEGER);');
        db.exec('CREATE INDEX IF NOT EXISTS NoIndex ON Song(Love);');
        saves();
        db.exec('CREATE TABLE IF NOT EXISTS Song (ID INTEGER);');
        db.exec('CREATE INDEX IF NOT EXISTS NoIndex ON Song(Love);');
        db.prepare('SELECT * FROM Song;').all();
        db.prepare('WITH s AS (SELECT * FROM Song) SELECT * FROM s;').all();
        db.prepare('PRAGMA table_info(Song);').all();
        db.prepare('PRAGMA user_version').get();
        db.prepare('UPDATE Song SET Love = 1 WHERE Path = ?;').run('/nope');
        db.prepare('INSERT OR IGNORE INTO Song (Path) VALUES (?);').run('/a');
        expect(saves()).toBe(false);
    });

    it.each([
        ['a new table', 'CREATE TABLE Other (ID INTEGER);'],
        ['a new column', 'ALTER TABLE Song ADD COLUMN Year INTEGER;'],
        ['a new index', 'CREATE INDEX LoveIndex ON Song(Love);'],
        ['the version of the database', 'PRAGMA user_version = 7;'],
        ['deleting every row', 'DELETE FROM Song;'],
        ['a row written after WITH', "WITH x(p) AS (SELECT '/w') INSERT INTO Song (Path) SELECT p FROM x;"],
    ])('saves %s, run either way', (_, sql) => {
        db.exec('BEGIN;');
        db.prepare(sql).run();
        db.exec('ROLLBACK;');
        expect(saves()).toBe(true);
        db.exec(sql);
        expect(saves()).toBe(true);
    });

    it('saves changes made in a transaction', () => {
        db.transaction(() => db.prepare('INSERT INTO Song (Path) VALUES (?);').run('/b'))();
        expect(saves()).toBe(true);
        db.exec('BEGIN TRANSACTION;');
        db.exec('DELETE FROM Song;');
        db.exec('COMMIT;');
        expect(saves()).toBe(true);
    });

    it('keeps what was changed when it is opened again', () => {
        const path = db._path;
        db.prepare('INSERT INTO Song (Path, Love) VALUES (@path, @love);').run({ path: '/b', love: 1 });
        db.close();
        db = new Database(path);
        expect(db.prepare('SELECT Path FROM Song ORDER BY ID;').all()).toEqual([{ Path: '/a' }, { Path: '/b' }]);
    });

    it('runs the same statement again with other values, also after a save', () => {
        const insert = db.prepare('INSERT INTO Song (Path, Love) VALUES (?, ?);');
        expect(insert.run('/b', 1)).toEqual({ changes: 1, lastInsertRowid: 2 });
        db.save();
        expect(insert.run('/c', undefined).changes).toBe(1);
        const find = db.prepare('SELECT Path, Love FROM Song WHERE Path = ?;');
        expect(find.get('/b')).toEqual({ Path: '/b', Love: 1 });
        expect(find.get('/c')).toEqual({ Path: '/c', Love: null });
        expect(find.get('/nope')).toBeUndefined();
        // Values from the last time don't stay behind.
        expect(find.get()).toBeUndefined();
    });

    it('goes on after a statement fails', () => {
        const insert = db.prepare('INSERT INTO Song (Path) VALUES (?);');
        expect(() => insert.run('/a')).toThrow(/UNIQUE/);
        expect(insert.run('/b').changes).toBe(1);
        // A half-read statement would keep the table locked.
        db.prepare('SELECT * FROM Song;').get();
        db.exec('DROP TABLE Song;');
        expect(saves()).toBe(true);
    });

    it('sees columns added after a statement was first used', () => {
        const all = db.prepare('SELECT * FROM Song;');
        all.all();
        db.exec('ALTER TABLE Song ADD COLUMN Year INTEGER;');
        expect(all.all()[0]).toHaveProperty('Year', null);
    });

    it('keeps working after many different statements', () => {
        for (let i = 0; i < 200; i++) expect(db.prepare(`SELECT ${i} AS n;`).get()).toEqual({ n: i });
        expect(db.prepare('SELECT 0 AS n;').get()).toEqual({ n: 0 });
    });
});
