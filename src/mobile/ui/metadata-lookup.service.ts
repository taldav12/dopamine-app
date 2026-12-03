import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { DatabaseFactory } from '../../app/data/database-factory';
import { MobileSettingsStore } from './mobile-settings.store';
import { chooseRelease, MbRecording, normalizeTitle } from './musicbrainz';

interface Missing {
    album: string;
    artist: string;
    title: string;
}

const USER_AGENT = 'DopamineAndroid/1.0 ( https://github.com/taldav12/dopamine-app )';
const RETRY_NOT_FOUND_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Fills in missing album artists (and optionally year and genre) from MusicBrainz. Results are
 * kept in the app's own database and applied to the library; music files are never changed.
 */
@Injectable({ providedIn: 'root' })
export class MetadataLookupService {
    private running: boolean = false;
    private applied: Subject<void> = new Subject();
    private progressSubject: Subject<string> = new Subject();
    public applied$: Observable<void> = this.applied.asObservable();
    public progress$: Observable<string> = this.progressSubject.asObservable();

    public constructor(
        private databaseFactory: DatabaseFactory,
        private settings: MobileSettingsStore,
    ) {}

    public get isRunning(): boolean {
        return this.running;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private db(): any {
        const db = this.databaseFactory.create();
        db.exec(`CREATE TABLE IF NOT EXISTS MetadataLookup (
                     AlbumTitle   TEXT,
                     TrackArtist  TEXT,
                     AlbumArtist  TEXT,
                     Year         INTEGER,
                     Genre        TEXT,
                     Status       TEXT,
                     CheckedAt    INTEGER,
                     PRIMARY KEY (AlbumTitle, TrackArtist));`);
        return db;
    }

    private firstArtist(delimited: string): string {
        return (delimited ?? '').split(';').find((s) => s.trim().length > 0)?.trim() ?? '';
    }

    /** Albums whose songs have no album artist tag (or year/genre, if that's switched on). */
    public findMissing(): Missing[] {
        const includeYearGenre = this.settings.fillMissingYearAndGenre;
        const rows = this.db()
            .prepare(
                `SELECT AlbumTitle AS album, Artists AS artists, TrackTitle AS title FROM Track
                 WHERE AlbumTitle IS NOT NULL AND AlbumTitle <> ''
                   AND ((AlbumArtists IS NULL OR AlbumArtists = '')
                        ${includeYearGenre ? "OR Year IS NULL OR Year = 0 OR Genres IS NULL OR Genres = ''" : ''});`,
            )
            .all() as Array<{ album: string; artists: string; title: string }>;
        const seen = new Map<string, Missing>();
        for (const r of rows) {
            const artist = this.firstArtist(r.artists);
            if (!artist) continue;
            const key = `${r.album.toLowerCase()}\u0000${artist.toLowerCase()}`;
            if (!seen.has(key)) seen.set(key, { album: r.album, artist, title: r.title ?? '' });
        }
        return [...seen.values()];
    }

    public pendingCount(): number {
        const now = Date.now();
        const checked = this.checkedMap();
        return this.findMissing().filter((m) => !this.isFresh(checked.get(this.key(m)), now)).length;
    }

    private key(m: { album: string; artist: string }): string {
        return `${m.album.toLowerCase()}\u0000${m.artist.toLowerCase()}`;
    }

    private checkedMap(): Map<string, { status: string; checkedAt: number }> {
        const rows = this.db().prepare('SELECT AlbumTitle, TrackArtist, Status, CheckedAt FROM MetadataLookup;').all() as Array<{
            AlbumTitle: string;
            TrackArtist: string;
            Status: string;
            CheckedAt: number;
        }>;
        return new Map(rows.map((r) => [this.key({ album: r.AlbumTitle, artist: r.TrackArtist }), { status: r.Status, checkedAt: r.CheckedAt }]));
    }

    private isFresh(entry: { status: string; checkedAt: number } | undefined, now: number): boolean {
        if (!entry) return false;
        if (entry.status === 'found') return true;
        return now - entry.checkedAt < RETRY_NOT_FOUND_AFTER_MS;
    }

    private onWifiOrUnknown(): boolean {
        const c = (navigator as unknown as { connection?: { type?: string } }).connection;
        return !c?.type || c.type !== 'cellular';
    }

    public async runIfEnabledAsync(force: boolean = false): Promise<void> {
        this.applyStoredResults();
        if (!this.settings.fillMissingAlbumArtists && !this.settings.fillMissingYearAndGenre) return;
        if (this.running) return;
        if (this.settings.onlineWifiOnly && !this.onWifiOrUnknown() && !force) return;
        this.running = true;
        try {
            const now = Date.now();
            const checked = this.checkedMap();
            const todo = this.findMissing().filter((m) => force || !this.isFresh(checked.get(this.key(m)), now));
            let done = 0;
            for (const m of todo) {
                this.progressSubject.next(`Looking up ${++done} of ${todo.length}…`);
                let result: { albumArtist: string; year: number; genre: string } | undefined;
                try {
                    result = await this.lookupAsync(m);
                } catch {
                    // No connection or MusicBrainz unavailable: stop, and try these albums again later
                    // instead of marking them as not found.
                    break;
                }
                this.db()
                    .prepare(
                        `INSERT OR REPLACE INTO MetadataLookup (AlbumTitle, TrackArtist, AlbumArtist, Year, Genre, Status, CheckedAt)
                         VALUES (@album, @artist, @albumArtist, @year, @genre, @status, @now);`,
                    )
                    .run({
                        album: m.album,
                        artist: m.artist,
                        albumArtist: result?.albumArtist ?? '',
                        year: result?.year ?? 0,
                        genre: result?.genre ?? '',
                        status: result ? 'found' : 'notfound',
                        now: Date.now(),
                    });
                if (result) this.applyStoredResults();
                // MusicBrainz asks for at most one request per second.
                await new Promise((r) => setTimeout(r, 1100));
            }
        } finally {
            this.running = false;
            this.progressSubject.next('');
        }
    }

    /** Puts what was found into the library, only where a song's own tag is empty. */
    public applyStoredResults(): void {
        const db = this.db();
        const found = db.prepare("SELECT * FROM MetadataLookup WHERE Status = 'found';").all() as Array<{
            AlbumTitle: string;
            TrackArtist: string;
            AlbumArtist: string;
            Year: number;
            Genre: string;
        }>;
        let changes = 0;
        for (const f of found) {
            const where = `AlbumTitle = @album AND instr(lower(Artists), lower(@needle)) > 0`;
            const params = { album: f.AlbumTitle, needle: `;${f.TrackArtist};` };
            if (this.settings.fillMissingAlbumArtists && f.AlbumArtist) {
                changes += db
                    .prepare(`UPDATE Track SET AlbumArtists = @value WHERE (AlbumArtists IS NULL OR AlbumArtists = '') AND ${where};`)
                    .run({ ...params, value: `;${f.AlbumArtist};` }).changes;
            }
            if (this.settings.fillMissingYearAndGenre) {
                if (f.Year > 0) {
                    changes += db.prepare(`UPDATE Track SET Year = @value WHERE (Year IS NULL OR Year = 0) AND ${where};`).run({ ...params, value: f.Year }).changes;
                }
                if (f.Genre) {
                    changes += db
                        .prepare(`UPDATE Track SET Genres = @value WHERE (Genres IS NULL OR Genres = '') AND ${where};`)
                        .run({ ...params, value: `;${f.Genre};` }).changes;
                }
            }
        }
        if (changes > 0) this.applied.next();
    }

    private async getJsonAsync(url: string): Promise<unknown> {
        const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT } });
        if (!response.ok) throw new Error(`MusicBrainz ${response.status}`);
        return response.json();
    }

    private async lookupAsync(m: Missing): Promise<{ albumArtist: string; year: number; genre: string } | undefined> {
        const q = (s: string): string => `"${s.replace(/["\\]/g, ' ')}"`;
        const parts = [`release:${q(m.album)}`, `artist:${q(m.artist)}`];
        if (m.title) parts.push(`recording:${q(m.title)}`);
        // Network errors are thrown on to the caller; "not found" returns undefined.
        const url = `https://musicbrainz.org/ws/2/recording/?fmt=json&limit=10&query=${encodeURIComponent(parts.join(' AND '))}`;
        const data = (await this.getJsonAsync(url)) as { recordings?: MbRecording[] };
        return chooseRelease(data.recordings ?? [], m.album);
    }

    public normalize(s: string): string {
        return normalizeTitle(s);
    }
}
