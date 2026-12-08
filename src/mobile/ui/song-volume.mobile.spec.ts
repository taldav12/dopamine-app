// Song volume against a real SQLite database (sql.js, as on the phone).

const sent: Array<Record<string, number>> = [];

jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));
jest.mock('../../app/data/database-factory', () => ({ DatabaseFactory: class {} }));
jest.mock('../shims/vfs', () => ({ norm: (p: string) => p, getFileBytes: () => undefined, writeFile: () => undefined }));
jest.mock('../native', () => ({
    DopamineNative: {
        playerSetSongVolumes: async (o: { volumes: Record<string, number> }) => {
            sent.push(o.volumes);
        },
    },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Database = require('../shims/better-sqlite3');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const initSqlJs = require('sql.js');

import { clampSongVolume, SongVolumeService } from './song-volume.service';

describe('song volume', () => {
    let db: any;
    let n = 0;

    beforeAll(async () => {
        Database.init(await initSqlJs());
    });

    beforeEach(() => {
        db = new Database(`/song-volume-${n++}.db`);
        sent.length = 0;
    });

    afterEach(() => clearTimeout(db._timer));

    const service = (): SongVolumeService => new SongVolumeService({ create: () => db } as any);

    it('keeps levels between 50% and 200%, in steps of 5', () => {
        expect(clampSongVolume(140)).toBe(140);
        expect(clampSongVolume(143)).toBe(145);
        expect(clampSongVolume(20)).toBe(50);
        expect(clampSongVolume(500)).toBe(200);
        expect(clampSongVolume(NaN)).toBe(100);
    });

    it('remembers each song’s level and tells the player', async () => {
        const s = service();
        expect(s.get('/m/a.mp3')).toBe(100);
        s.set('/m/a.mp3', 140);
        s.set('/m/b.mp3', 80);
        await new Promise((r) => setTimeout(r, 0));
        expect(sent[sent.length - 1]).toEqual({ '/m/a.mp3': 140, '/m/b.mp3': 80 });

        // After a restart the levels are still there.
        const again = service();
        expect(again.get('/m/a.mp3')).toBe(140);
        expect(again.isAdjusted('/m/b.mp3')).toBe(true);
        expect(again.isAdjusted('/m/c.mp3')).toBe(false);
    });

    it('forgets a song set back to 100%', async () => {
        const s = service();
        s.set('/m/a.mp3', 150);
        const version = s.version;
        s.set('/m/a.mp3', 100);
        await new Promise((r) => setTimeout(r, 0));
        expect(s.version).toBe(version + 1);
        expect(sent[sent.length - 1]).toEqual({});
        expect(db.prepare('SELECT COUNT(*) AS n FROM SongVolume;').get().n).toBe(0);
        // Setting the same level again changes nothing.
        s.set('/m/a.mp3', 100);
        expect(s.version).toBe(version + 1);
    });
});
