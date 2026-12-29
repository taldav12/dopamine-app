import { chooseLyrics, FoundLyrics, isLatin, LrclibSong, lyricsOf } from './lrclib';
import { parseLrc } from './lrc';
import { LyricsSource, LyricsStorage, SavedLyrics } from './lyrics-storage';
import { lyricsRank, LyricMatch, matchIn, plain, MIN_LYRICS_QUERY, searchable, SearchableLyrics } from './lyrics-search';

/** What collecting needs to know about a song. */
export interface LyricsSong {
    path: string;
    title: string;
    artist: string;
    /** 0 when the length isn't known. */
    seconds: number;
    fileDate: number;
}

export interface ReadLyrics {
    text?: string;
    fromTags?: boolean;
}

export interface CollectorTools {
    storage: LyricsStorage;
    /** Reads the lyrics files and tags of some songs, in the same order. */
    readAsync(paths: string[]): Promise<ReadLyrics[]>;
    /** The JSON at an address; undefined when it says "not found". Fails without a connection. */
    getJsonAsync(url: string): Promise<unknown>;
    /** Online lookups are switched on and may run right now (Wi-Fi). */
    mayLookUpAsync(): Promise<boolean>;
    waitAsync(ms: number): Promise<void>;
    now(): number;
    /** Something was found or finished. */
    changed(): void;
}

const DAY = 24 * 60 * 60 * 1000;
/** A lyrics file can appear next to a song at any time, without the song changing. */
const READ_AGAIN_AFTER = 7 * DAY;
const LOOK_UP_AGAIN_AFTER = 30 * DAY;
/** Songs that left the library may come back (an SD card), so their lyrics stay a while. */
const FORGET_AFTER = 60 * DAY;
const READ_AT_ONCE = 20;
/** LRCLIB has no limit, but it's run for free: a few songs a second is plenty. */
const PAUSE_BETWEEN_LOOKUPS = 300;
const LRCLIB = 'https://lrclib.net/api';

/** Gathers the lyrics of the whole library, keeps them on the phone and searches them. */
export class LyricsCollector {
    private saved: Map<string, SavedLyrics> = new Map();
    private ready?: Promise<void>;
    private index: Map<string, SearchableLyrics> = new Map();
    private songs: LyricsSong[] = [];
    private running: boolean = false;
    private again: boolean = false;
    /** Goes up when lyrics were added or changed. */
    public version: number = 0;

    public constructor(private tools: CollectorTools) {}

    public get isRunning(): boolean {
        return this.running;
    }

    /** Reads what was saved before. */
    public loadAsync(): Promise<void> {
        this.ready ??= this.readSavedAsync();
        return this.ready;
    }

    private async readSavedAsync(): Promise<void> {
        let all: SavedLyrics[] = [];
        try {
            all = await this.tools.storage.allAsync();
        } catch {
            // Can't be read: they're collected again.
        }
        for (let i = 0; i < all.length; i++) {
            if (this.saved.has(all[i].path)) continue;
            this.saved.set(all[i].path, all[i]);
            this.putInIndex(all[i]);
            // Making them searchable takes a while for a big library; the screen goes on meanwhile.
            if (i % 100 === 99) await this.tools.waitAsync(0);
        }
        this.version++;
    }

    public get(path: string): SavedLyrics | undefined {
        return this.saved.get(path);
    }

    private putInIndex(s: SavedLyrics): void {
        if (s.text) this.index.set(s.path, searchable(parseLrc(s.text).lines.map((l) => l.text)));
        else this.index.delete(s.path);
    }

    private async saveAsync(songs: SavedLyrics[]): Promise<void> {
        for (const s of songs) {
            const before = this.saved.get(s.path);
            this.saved.set(s.path, s);
            if ((before?.text ?? '') === s.text) continue;
            this.putInIndex(s);
            this.version++;
        }
        try {
            await this.tools.storage.saveAsync(songs);
        } catch {
            // The phone is full, perhaps: they're found until the app closes, and collected again after.
        }
    }

    // ---- Search ----

    /** The songs with these words in their lyrics, best first, and the line they're in. */
    public search<T extends { path: string }>(songs: readonly T[], query: string): Array<{ song: T; match: LyricMatch }> {
        const q = plain(query);
        if (q.length < MIN_LYRICS_QUERY) return [];
        const hits: Array<{ song: T; rank: number }> = [];
        for (const song of songs) {
            const lyrics = this.index.get(song.path);
            const rank = lyrics ? lyricsRank(lyrics, q) : undefined;
            if (rank !== undefined) hits.push({ song, rank });
        }
        hits.sort((a, b) => a.rank - b.rank);
        // The line is worked out when it's shown: a common word is in nearly every song.
        return hits.map(({ song }) => {
            let match: LyricMatch | undefined;
            const lyrics = this.index.get(song.path)!;
            return {
                song,
                get match(): LyricMatch {
                    return (match ??= matchIn(lyrics, q) ?? { before: '', hit: '', after: '' });
                },
            };
        });
    }

    // ---- Progress ----

    /** How far along the library is. */
    public counts(songs: ReadonlyArray<{ path: string }>, online: boolean): { total: number; withLyrics: number; checked: number } {
        let withLyrics = 0;
        let checked = 0;
        for (const { path } of songs) {
            const s = this.saved.get(path);
            if (s?.text) withLyrics++;
            if (s && s.filesCheckedAt > 0 && (s.text || !online || s.onlineCheckedAt > 0)) checked++;
        }
        return { total: songs.length, withLyrics, checked };
    }

    // ---- Collecting ----

    private needsReading(song: LyricsSong): boolean {
        const s = this.saved.get(song.path);
        return !s || s.filesCheckedAt === 0 || s.fileDate !== song.fileDate || this.tools.now() - s.filesCheckedAt > READ_AGAIN_AFTER;
    }

    private needsLookup(song: LyricsSong): boolean {
        if (!song.title || !song.artist) return false;
        const s = this.saved.get(song.path);
        return !s?.text && this.tools.now() - (s?.onlineCheckedAt ?? 0) > LOOK_UP_AGAIN_AFTER;
    }

    /** The app may look in more folders now: every song without a lyrics file is read again. */
    public async readAllAgainAsync(): Promise<void> {
        await this.loadAsync();
        for (const s of this.saved.values()) if (s.source !== 'file') s.filesCheckedAt = 0;
    }

    /** Collects what's missing. Called again while it runs, it goes on with the new list of songs after. */
    public async runAsync(songs: LyricsSong[]): Promise<void> {
        this.songs = songs;
        if (this.running) {
            this.again = true;
            return;
        }
        this.running = true;
        try {
            await this.loadAsync();
            do {
                this.again = false;
                await this.readFilesAsync();
                await this.lookUpMissingAsync();
            } while (this.again);
            await this.forgetGoneAsync();
        } finally {
            this.running = false;
            this.tools.changed();
        }
    }

    private async readFilesAsync(): Promise<void> {
        const todo = this.songs.filter((s) => this.needsReading(s));
        for (let i = 0; i < todo.length; i += READ_AT_ONCE) {
            const part = todo.slice(i, i + READ_AT_ONCE);
            const read = await this.tools.readAsync(part.map((s) => s.path));
            await this.saveAsync(part.map((song, n) => this.afterReading(song, read[n] ?? {})));
            this.tools.changed();
        }
    }

    /** What to keep for a song that was just read. Lyrics found online stay when the song has none of its own. */
    private afterReading(song: LyricsSong, read: ReadLyrics): SavedLyrics {
        const before = this.saved.get(song.path);
        const checked = { path: song.path, filesCheckedAt: this.tools.now(), fileDate: song.fileDate, onlineCheckedAt: before?.onlineCheckedAt ?? 0 };
        const text = read.text?.trim() ?? '';
        if (text) return { ...checked, text, source: read.fromTags ? 'tags' : 'file' };
        const online = before?.source === 'online' ? before.text : '';
        // It had lyrics of its own that are gone now: the internet may have them.
        const lost = before !== undefined && before.text !== '' && online === '';
        return { ...checked, text: online, source: online ? 'online' : 'none', onlineCheckedAt: lost ? 0 : checked.onlineCheckedAt };
    }

    private async lookUpMissingAsync(): Promise<void> {
        for (const song of this.songs.filter((s) => this.needsLookup(s))) {
            // The library changed: start over with the new songs.
            if (this.again) return;
            // Now playing may have found them meanwhile.
            if (!this.needsLookup(song)) continue;
            if (!(await this.tools.mayLookUpAsync())) return;
            try {
                await this.lookUpAsync(song);
            } catch {
                // No connection, or LRCLIB is busy: go on another time.
                return;
            }
            this.tools.changed();
            await this.tools.waitAsync(PAUSE_BETWEEN_LOOKUPS);
        }
    }

    /** Looks one song up online and keeps what was found. Fails without a connection. */
    public async lookUpAsync(song: LyricsSong): Promise<string> {
        if (!song.title || !song.artist) return '';
        const found = await this.askLrclibAsync(song);
        await this.keepAsync(song, found?.text ?? '', 'online');
        return found?.text ?? '';
    }

    /** Keeps lyrics that were found for a song, or that there are none online. */
    public async keepAsync(song: LyricsSong, text: string, source: LyricsSource): Promise<void> {
        await this.loadAsync();
        const before = this.saved.get(song.path);
        if (text === '' && before?.text) return;
        await this.saveAsync([
            {
                path: song.path,
                text,
                source: text ? source : 'none',
                filesCheckedAt: source === 'online' ? (before?.filesCheckedAt ?? 0) : this.tools.now(),
                fileDate: source === 'online' ? (before?.fileDate ?? 0) : song.fileDate,
                onlineCheckedAt: source === 'online' ? this.tools.now() : (before?.onlineCheckedAt ?? 0),
            },
        ]);
    }

    private async askLrclibAsync(song: LyricsSong): Promise<FoundLyrics | undefined> {
        const name = `track_name=${encodeURIComponent(song.title)}&artist_name=${encodeURIComponent(song.artist)}`;
        if (song.seconds > 0) {
            const exact = (await this.tools.getJsonAsync(`${LRCLIB}/get?${name}&duration=${song.seconds}`)) as LrclibSong | undefined;
            const found = exact ? lyricsOf(exact) : undefined;
            if (found) return found;
        }
        const found = await this.searchLrclibAsync(name, song);
        // Hebrew songs are often listed with the artist in English letters: look by title alone.
        if (found || isLatin(song.title) || song.seconds === 0) return found;
        return this.searchLrclibAsync(`track_name=${encodeURIComponent(song.title)}`, song);
    }

    private async searchLrclibAsync(query: string, song: LyricsSong): Promise<FoundLyrics | undefined> {
        const results = (await this.tools.getJsonAsync(`${LRCLIB}/search?${query}`)) as LrclibSong[] | undefined;
        return Array.isArray(results) ? chooseLyrics(results, song.title, song.artist, song.seconds) : undefined;
    }

    private async forgetGoneAsync(): Promise<void> {
        // An empty library is one that couldn't be read.
        if (this.songs.length === 0) return;
        const here = new Set(this.songs.map((s) => s.path));
        const old = this.tools.now() - FORGET_AFTER;
        const gone = [...this.saved.values()].filter((s) => !here.has(s.path) && Math.max(s.filesCheckedAt, s.onlineCheckedAt) < old);
        if (gone.length === 0) return;
        for (const s of gone) {
            this.saved.delete(s.path);
            this.index.delete(s.path);
        }
        try {
            await this.tools.storage.removeAsync(gone.map((s) => s.path));
        } catch {
            // Next time.
        }
    }
}
