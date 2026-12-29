import { CollectorTools, LyricsCollector, LyricsSong, ReadLyrics } from './lyrics-collector';
import { SavedLyrics } from './lyrics-storage';

const DAY = 24 * 60 * 60 * 1000;
const song = (name: string, more: Partial<LyricsSong> = {}): LyricsSong => ({
    path: `/m/${name}.mp3`,
    title: name,
    artist: 'North Pier',
    seconds: 200,
    fileDate: 1,
    ...more,
});

function setUp(): {
    stored: Map<string, SavedLyrics>;
    files: Record<string, ReadLyrics>;
    online: Record<string, unknown>;
    urls: string[];
    read: string[];
    state: { now: number; allowed: boolean; offline: boolean };
    make: () => LyricsCollector;
} {
    const stored = new Map<string, SavedLyrics>();
    const files: Record<string, ReadLyrics> = {};
    const online: Record<string, unknown> = {};
    const urls: string[] = [];
    const read: string[] = [];
    const state = { now: 100 * DAY, allowed: true, offline: false };
    const tools: CollectorTools = {
        storage: {
            allAsync: () => Promise.resolve([...stored.values()].map((s) => ({ ...s }))),
            saveAsync: (songs) => Promise.resolve(songs.forEach((s) => stored.set(s.path, { ...s }))),
            removeAsync: (paths) => Promise.resolve(paths.forEach((p) => stored.delete(p))),
        },
        readAsync: (paths) => {
            read.push(...paths);
            return Promise.resolve(paths.map((p) => files[p] ?? {}));
        },
        getJsonAsync: (url) => {
            urls.push(url);
            if (state.offline) return Promise.reject(new Error('offline'));
            const u = new URL(url);
            return Promise.resolve(online[`${u.pathname.split('/').pop()}:${u.searchParams.get('track_name')}`]);
        },
        mayLookUpAsync: () => Promise.resolve(state.allowed),
        waitAsync: () => Promise.resolve(),
        now: () => state.now,
        changed: () => undefined,
    };
    return { stored, files, online, urls, read, state, make: () => new LyricsCollector(tools) };
}

const found = (c: LyricsCollector, songs: LyricsSong[], q: string): string[] => c.search(songs, q).map((h) => `${h.song.title}: ${h.match.hit}`);

describe('LyricsCollector', () => {
    it('takes lyrics from files first and looks up only the rest', async () => {
        const t = setUp();
        const songs = [song('A'), song('B'), song('C')];
        t.files['/m/A.mp3'] = { text: '[00:01.00]Paper lanterns' };
        t.files['/m/B.mp3'] = { text: 'Paper boats', fromTags: true };
        t.online['get:C'] = { plainLyrics: 'x', syncedLyrics: '[00:02.00]Paper planes' };
        const c = t.make();
        await c.runAsync(songs);
        expect(songs.map((s) => t.stored.get(s.path)?.source)).toEqual(['file', 'tags', 'online']);
        expect(t.urls).toHaveLength(1);
        expect(found(c, songs, 'paper')).toEqual(['A: Paper', 'B: Paper', 'C: Paper']);
        expect(c.counts(songs, true)).toEqual({ total: 3, withLyrics: 3, checked: 3 });
    });

    it('remembers after a restart, without reading or looking up again', async () => {
        const t = setUp();
        const songs = [song('A'), song('B')];
        t.files['/m/A.mp3'] = { text: 'Paper lanterns' };
        await t.make().runAsync(songs);
        const before = [t.read.length, t.urls.length];
        const c = t.make();
        await c.runAsync(songs);
        expect([t.read.length, t.urls.length]).toEqual(before);
        expect(found(c, songs, 'lanterns')).toEqual(['A: lanterns']);
    });

    it('looks for a song that was not found again after a month', async () => {
        const t = setUp();
        await t.make().runAsync([song('A')]);
        const asked = t.urls.length;
        t.state.now += 29 * DAY;
        await t.make().runAsync([song('A')]);
        expect(t.urls).toHaveLength(asked);
        t.state.now += 2 * DAY;
        await t.make().runAsync([song('A')]);
        expect(t.urls.length).toBeGreaterThan(asked);
    });

    it('waits for Wi-Fi, and stops without a connection without giving up on songs', async () => {
        const t = setUp();
        const songs = [song('A'), song('B')];
        t.state.allowed = false;
        const c = t.make();
        await c.runAsync(songs);
        expect(t.urls).toHaveLength(0);
        expect(c.counts(songs, true).checked).toBe(0);
        expect(c.counts(songs, false).checked).toBe(2);
        t.state.allowed = true;
        t.state.offline = true;
        await c.runAsync(songs);
        expect(t.urls).toHaveLength(1);
        t.state.offline = false;
        t.online['get:A'] = { plainLyrics: 'Paper lanterns' };
        await c.runAsync(songs);
        expect(found(c, songs, 'paper')).toEqual(['A: Paper']);
    });

    it('reads a changed file again, and a new lyrics file wins over lyrics found online', async () => {
        const t = setUp();
        t.online['get:A'] = { plainLyrics: 'Paper lanterns' };
        const c = t.make();
        await c.runAsync([song('A')]);
        t.files['/m/A.mp3'] = { text: 'Slow tide' };
        await c.runAsync([song('A', { fileDate: 2 })]);
        expect(found(c, [song('A')], 'paper')).toEqual([]);
        expect(found(c, [song('A')], 'tide')).toEqual(['A: tide']);
        delete t.files['/m/A.mp3'];
        await c.runAsync([song('A', { fileDate: 3 })]);
        expect(t.stored.get('/m/A.mp3')?.source).toBe('online');
    });

    it('keeps lyrics found online when the song is read again and has none', async () => {
        const t = setUp();
        t.online['get:A'] = { plainLyrics: 'Paper lanterns' };
        const c = t.make();
        await c.runAsync([song('A')]);
        await c.readAllAgainAsync();
        await c.runAsync([song('A')]);
        expect(t.read).toHaveLength(2);
        expect(t.urls).toHaveLength(1);
        expect(found(c, [song('A')], 'paper')).toEqual(['A: Paper']);
    });

    it('searches for the closest recording when the exact one is not there', async () => {
        const t = setUp();
        t.online['search:A'] = [
            { trackName: 'A', artistName: 'Someone Else', duration: 200, plainLyrics: 'wrong artist' },
            { trackName: 'A', artistName: 'North Pier', duration: 260, plainLyrics: 'too long' },
            { trackName: 'A', artistName: 'North Pier', duration: 209, plainLyrics: 'further' },
            { trackName: 'A', artistName: 'North Pier & Mira', duration: 203, plainLyrics: 'closest' },
        ];
        await t.make().runAsync([song('A')]);
        expect(t.stored.get('/m/A.mp3')?.text).toBe('closest');
    });

    it('finds a Hebrew song listed with the artist in English letters, if it is as long', async () => {
        const t = setUp();
        const hebrew = (seconds: number): LyricsSong => song('חלון', { title: 'חלון', artist: 'נועם ים', seconds });
        t.online['search:חלון'] = [
            { trackName: 'חלון', artistName: 'מישהו אחר', duration: 201, plainLyrics: 'other artist' },
            { trackName: 'חלון', artistName: 'Noam Yam', duration: 202, plainLyrics: 'right' },
        ];
        await t.make().runAsync([hebrew(200)]);
        expect(t.stored.get('/m/חלון.mp3')?.text).toBe('right');
        t.stored.clear();
        await t.make().runAsync([hebrew(210)]);
        expect(t.stored.get('/m/חלון.mp3')?.text).toBe('');
    });

    it('goes on with the new songs when the library changes while it runs', async () => {
        const t = setUp();
        const c = t.make();
        const first = c.runAsync([song('A')]);
        await c.runAsync([song('A'), song('B')]);
        await first;
        expect(t.stored.has('/m/B.mp3')).toBe(true);
        expect(c.isRunning).toBe(false);
    });

    it('forgets songs that have been gone for two months, but not when the library is empty', async () => {
        const t = setUp();
        t.state.allowed = false;
        await t.make().runAsync([song('A'), song('B')]);
        t.state.now += 61 * DAY;
        await t.make().runAsync([]);
        expect(t.stored.size).toBe(2);
        await t.make().runAsync([song('B')]);
        expect([...t.stored.keys()]).toEqual(['/m/B.mp3']);
    });
});
