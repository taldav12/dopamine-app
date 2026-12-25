// Backup and restore against an in-memory file store and a real SQLite database (sql.js).

// eslint-disable-next-line @typescript-eslint/no-require-imports
const initSqlJs = require('sql.js');

import {
    applyBackup,
    BACKUP_KIND,
    createBackup,
    DATABASE_FILE,
    dropMissingArtwork,
    FileStore,
    formatBytes,
    isBackedUpPath,
    listBackupPaths,
    parseBackup,
    summarizeBackup,
} from './backup';
import { base64ToBytes, bytesToBase64 } from './base64';

const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const str = (b: Uint8Array | undefined): string => new TextDecoder().decode(b);

/** A tiny file store with the same shape as shims/vfs. */
class MemoryStore implements FileStore {
    public files: Map<string, Uint8Array> = new Map();

    public constructor(files: Record<string, Uint8Array> = {}) {
        for (const [p, b] of Object.entries(files)) this.files.set(p, b);
    }

    public readdir(path: string): Array<{ name: string; isDirectory(): boolean }> {
        const prefix = path + '/';
        const names = new Map<string, boolean>();
        for (const p of this.files.keys()) {
            if (!p.startsWith(prefix)) continue;
            const rest = p.substring(prefix.length);
            const slash = rest.indexOf('/');
            names.set(slash < 0 ? rest : rest.substring(0, slash), slash >= 0);
        }
        if (names.size === 0) throw new Error('ENOENT');
        return [...names].map(([name, dir]) => ({ name, isDirectory: () => dir }));
    }

    public getFileBytes(path: string): Uint8Array | undefined {
        return this.files.get(path);
    }

    public writeFile(path: string, data: Uint8Array): void {
        this.files.set(path, data);
    }

    public unlink(path: string): void {
        this.files.delete(path);
    }

    public exists(path: string): boolean {
        return this.files.has(path);
    }
}

let SQL: any;
let sqliteBytes: Uint8Array;

beforeAll(async () => {
    SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(
        'CREATE TABLE Track (TrackID INTEGER PRIMARY KEY, Path TEXT, AlbumKey TEXT, Rating INTEGER, NeedsAlbumArtworkIndexing INTEGER);',
    );
    db.run('CREATE TABLE AlbumArtwork (AlbumArtworkID INTEGER PRIMARY KEY, AlbumKey TEXT, ArtworkID TEXT);');
    db.run(
        "INSERT INTO Track VALUES (1, '/m/a.mp3', 'album-a', 5, 0), (2, '/m/b.mp3', 'album-b', 3, 0), (3, '/m/c.mp3', 'album-b', 0, 0);",
    );
    db.run("INSERT INTO AlbumArtwork VALUES (1, 'album-a', 'album-111'), (2, 'album-b', 'album-222');");
    sqliteBytes = db.export();
    db.close();
});

const phone = (): MemoryStore =>
    new MemoryStore({
        [DATABASE_FILE]: sqliteBytes,
        '/dopamine/config.json': text('{"theme":"dark"}'),
        '/dopamine/mobile-settings.json': text('{"onlineWifiOnly":true}'),
        '/dopamine/Playlists/Road trip.m3u': text('/m/a.mp3\n'),
        '/dopamine/Playlists/Road trip.png': text('png'),
        '/dopamine/Cache/CoverArt/album-111.jpg': text('jpg'),
        '/dopamine/logs/Dopamine.log': text('log'),
    });

describe('backup', () => {
    it('takes the database, settings and playlists, but not caches or logs', () => {
        expect(listBackupPaths(phone())).toEqual([
            '/dopamine/Dopamine.db',
            '/dopamine/Playlists/Road trip.m3u',
            '/dopamine/Playlists/Road trip.png',
            '/dopamine/config.json',
            '/dopamine/mobile-settings.json',
        ]);
    });

    it('only accepts paths inside the app folder, outside caches', () => {
        expect(isBackedUpPath('/dopamine/Dopamine.db')).toBe(true);
        expect(isBackedUpPath('/dopamine/Playlists/x.m3u')).toBe(true);
        expect(isBackedUpPath('/dopamine/Cache/CoverArt/a.jpg')).toBe(false);
        expect(isBackedUpPath('/dopamine/logs/Dopamine.log')).toBe(false);
        expect(isBackedUpPath('/dopamine/../etc/passwd')).toBe(false);
        expect(isBackedUpPath('/storage/emulated/0/Music/a.mp3')).toBe(false);
        expect(isBackedUpPath('/dopamine')).toBe(false);
    });

    it('survives a round trip through JSON', () => {
        const backup = createBackup(phone(), new Date('2026-12-08T14:00:00Z'));
        const back = parseBackup(JSON.stringify(backup));
        expect(back.kind).toBe(BACKUP_KIND);
        expect(back.createdAt).toBe('2026-12-08T14:00:00.000Z');
        expect(Object.keys(back.files)).toHaveLength(5);
        expect(base64ToBytes(back.files[DATABASE_FILE])).toEqual(sqliteBytes);
    });

    it('turns away files that are not backups, with a message for the person', () => {
        expect(() => parseBackup('not json')).toThrow("isn't a Dopamine backup");
        expect(() => parseBackup('{"kind":"something else","files":{}}')).toThrow("isn't a Dopamine backup");
        const newer = { ...createBackup(phone()), version: 99 };
        expect(() => parseBackup(JSON.stringify(newer))).toThrow('newer version');
        const noDb = createBackup(phone());
        delete noDb.files[DATABASE_FILE];
        expect(() => parseBackup(JSON.stringify(noDb))).toThrow('no library database');
        const notSqlite = createBackup(phone());
        notSqlite.files[DATABASE_FILE] = bytesToBase64(text('hello'));
        expect(() => parseBackup(JSON.stringify(notSqlite))).toThrow('no library database');
        const outside = createBackup(phone());
        outside.files['/system/evil'] = bytesToBase64(text('x'));
        expect(() => parseBackup(JSON.stringify(outside))).toThrow('damaged');
    });

    it('summarizes what a backup holds', () => {
        const s = summarizeBackup(createBackup(phone(), new Date('2026-12-08T14:00:00Z')));
        expect(s.files).toBe(5);
        expect(s.playlists).toBe(1); // the playlist's picture doesn't count
        expect(s.bytes).toBeGreaterThan(sqliteBytes.length);
        expect(s.createdAt.toISOString()).toBe('2026-12-08T14:00:00.000Z');
    });

    it("replaces the phone's data and keeps its caches", () => {
        const backup = parseBackup(JSON.stringify(createBackup(phone())));
        const target = new MemoryStore({
            [DATABASE_FILE]: text('another database'),
            '/dopamine/config.json': text('{"theme":"light"}'),
            '/dopamine/Playlists/Made later.m3u': text('/m/z.mp3\n'),
            '/dopamine/Cache/CoverArt/album-999.jpg': text('jpg'),
        });
        applyBackup(target, backup);
        expect(target.files.get(DATABASE_FILE)).toEqual(sqliteBytes);
        expect(str(target.files.get('/dopamine/config.json'))).toBe('{"theme":"dark"}');
        expect(target.exists('/dopamine/Playlists/Road trip.m3u')).toBe(true);
        expect(target.exists('/dopamine/Playlists/Made later.m3u')).toBe(false);
        expect(target.exists('/dopamine/Cache/CoverArt/album-999.jpg')).toBe(true);
    });

    it('forgets covers that are not on this phone, so the next scan finds them again', () => {
        const db = new SQL.Database(sqliteBytes);
        const wrapped = {
            prepare: (sql: string) => ({
                all: (...args: unknown[]) => {
                    const stmt = db.prepare(sql);
                    stmt.bind(args);
                    const rows: unknown[] = [];
                    while (stmt.step()) rows.push(stmt.getAsObject());
                    stmt.free();
                    return rows;
                },
                run: (...args: unknown[]) => db.run(sql, args),
            }),
        };
        // album-111 is in the cache, album-222 isn't.
        const dropped = dropMissingArtwork(wrapped, (p) => p === '/dopamine/Cache/CoverArt/album-111.jpg');
        expect(dropped).toBe(1);
        expect(db.exec('SELECT AlbumKey FROM AlbumArtwork')[0].values).toEqual([['album-a']]);
        expect(db.exec('SELECT TrackID, NeedsAlbumArtworkIndexing, Rating FROM Track ORDER BY TrackID')[0].values).toEqual([
            [1, 0, 5],
            [2, 1, 3],
            [3, 1, 0],
        ]);
        db.close();
    });

    it('encodes large files', () => {
        const big = new Uint8Array(200_000).map((_, i) => i % 256);
        expect(base64ToBytes(bytesToBase64(big))).toEqual(big);
    });

    it('formats sizes', () => {
        expect(formatBytes(500)).toBe('500 B');
        expect(formatBytes(2048)).toBe('2 KB');
        expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.5 MB');
    });
});
