import { Injectable } from '@angular/core';
import { CapacitorHttp } from '@capacitor/core';
import { Observable, Subject } from 'rxjs';
import { OnlinePolicy } from '../../app/common/io/online-policy';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileLibraryService } from './mobile-library.service';
import { sortSongs } from './song-sort';
import {
    cleanHandPicks,
    FilledVibe,
    fillVibes,
    followMoved,
    FreshList,
    HandPicks,
    HandSong,
    LibrarySongOf,
    ListIndex,
    listIndex,
    listsOf,
    newestLists,
    parseDeezerList,
    pick,
    songKeys,
    updateLists,
    Vibe,
    VibeId,
    VibeLists,
    VIBES,
} from './vibes';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');

/** The lists as they came with the app (made on the day the app was built). */
const BUNDLED = 'assets/vibes/lists.json';
/** The lists as last read from Deezer. In the cache: they can be read again, so backups leave them out. */
const LISTS_FILE = '/dopamine/Cache/vibe-lists.json';
/** What you added and took out by hand. This one is in backups. */
const PICKS_FILE = '/dopamine/vibes.json';

const CHECK_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
/** After a failed try, wait this long before the next one. */
const RETRY_AFTER_MS = 60 * 60 * 1000;
/** Out of the way of the app's start. */
const START_AFTER_MS = 15_000;
/** Between two lists: Deezer allows 50 questions in 5 seconds. */
const PAUSE_MS = 200;
const EMPTY: HandPicks = { added: {}, removed: {} };

interface Filled {
    key: string;
    library: Array<LibrarySongOf<TrackModel>>;
    byPath: Map<string, LibrarySongOf<TrackModel>>;
    vibes: Record<VibeId, FilledVibe<TrackModel>>;
}

/** One vibe for one song, as the "Vibes for this song" sheet shows it. */
export interface SongVibe {
    vibe: Vibe;
    on: boolean;
    why: string;
}

/**
 * The vibes on Home. All of Deezer's lists are kept on the phone, also the songs that aren't in the
 * library, so songs added later fall into their vibes by themselves, without going online.
 */
@Injectable({ providedIn: 'root' })
export class VibesService {
    private lists?: VibeLists;
    private index: ListIndex = new Map();
    private picks: HandPicks = EMPTY;
    /** Goes up when the lists or your own picks change. */
    private changes: number = 0;
    private matched?: { key: string; library: Array<LibrarySongOf<TrackModel>> };
    private filled?: Filled;
    /** Songs keep their keys from one library scan to the next. */
    private keys: Map<string, string[]> = new Map();
    private listChanges: number = 0;
    private loading?: Promise<void>;
    private refreshing: boolean = false;
    private lastTry: number = 0;
    private timer?: ReturnType<typeof setTimeout>;
    private changedSubject: Subject<void> = new Subject();
    public changed$: Observable<void> = this.changedSubject.asObservable();

    public constructor(private library: MobileLibraryService) {
        try {
            if (vfs.exists(PICKS_FILE)) this.picks = cleanHandPicks(JSON.parse(vfs.readFile(PICKS_FILE, 'utf-8')));
        } catch {
            this.picks = EMPTY;
        }
    }

    /** The lists have been read, so the counts are right. */
    public get isReady(): boolean {
        return this.lists !== undefined;
    }

    /** Changes whenever a vibe's songs may have. */
    public get version(): string {
        return `${this.library.version}|${this.changes}`;
    }

    public songsOf(id: VibeId): TrackModel[] {
        return this.fill().vibes[id].songs;
    }

    public addedCount(id: VibeId): number {
        return this.fill().vibes[id].added.size;
    }

    public isAdded(id: VibeId, track: TrackModel): boolean {
        return this.fill().vibes[id].added.has(track.path);
    }

    /** The names of the vibes a song is in, or "None". */
    public namesFor(track: TrackModel): string {
        return (
            this.vibesFor(track)
                .filter((v) => v.on)
                .map((v) => v.vibe.name)
                .join(', ') || 'None'
        );
    }

    public vibesFor(track: TrackModel): SongVibe[] {
        const { byPath, vibes } = this.fill();
        const lists = byPath.get(track.path)?.lists;
        return VIBES.map((vibe) => {
            const { added, removed } = vibes[vibe.id];
            const names = lists?.[vibe.id];
            if (added.has(track.path)) return { vibe, on: true, why: 'Added by you' };
            if (removed.has(track.path)) return { vibe, on: false, why: 'Removed by you' };
            if (!names) return { vibe, on: false, why: "Not in Deezer's lists" };
            const more = names.length > 1 ? ` and ${names.length - 1} more` : '';
            return { vibe, on: true, why: `In Deezer's “${names[0]}”${more}` };
        });
    }

    /** The names of Deezer's lists behind a vibe. */
    public listNames(id: VibeId): string[] {
        return (this.lists?.lists ?? []).filter((l) => l.vibe === id).map((l) => l.name);
    }

    /** Songs that aren't in any vibe, the newest in the library first. */
    public songsWithoutVibe(): TrackModel[] {
        const { vibes } = this.fill();
        const taken = new Set(VIBES.flatMap((v) => vibes[v.id].songs.map((t) => t.path)));
        return sortSongs(
            this.library.tracks.filter((t) => !taken.has(t.path)),
            'added',
            () => '',
        ) as TrackModel[];
    }

    /** Puts songs in a vibe or takes them out. */
    public set(tracks: readonly TrackModel[], id: VibeId, on: boolean): void {
        const { library, byPath } = this.fill();
        const songs = tracks.map((t): HandSong => ({ path: t.path, title: t.rawTitle || t.title, artists: [...t.rawArtists] }));
        this.picks = pick(followMoved(this.picks, library), id, songs, on, (s) => byPath.get(s.path)?.lists?.[id] !== undefined);
        try {
            vfs.writeFile(PICKS_FILE, JSON.stringify(this.picks));
        } catch (e) {
            console.warn('Saving the vibes failed', e);
        }
        this.changed();
    }

    private changed(): void {
        this.changes++;
        this.changedSubject.next();
    }

    private fill(): Filled {
        const key = this.version;
        if (this.filled?.key === key) return this.filled;
        const library = this.match();
        this.filled = {
            key,
            library,
            byPath: new Map(library.map((s) => [s.path, s])),
            vibes: fillVibes(library, followMoved(this.picks, library)),
        };
        return this.filled;
    }

    /** The library's songs with the lists each one is in. */
    private match(): Array<LibrarySongOf<TrackModel>> {
        const key = `${this.library.version}|${this.listChanges}`;
        if (this.matched?.key === key) return this.matched.library;
        const lists = this.lists?.lists ?? [];
        const keys = new Map<string, string[]>();
        const library = this.library.tracks.map((track): LibrarySongOf<TrackModel> => {
            const title = track.rawTitle || track.title;
            const artists = track.rawArtists;
            const name = `${title}\n${artists.join('\n')}`;
            const own = this.keys.get(name) ?? songKeys(title, artists);
            keys.set(name, own);
            return { track, path: track.path, title, artists, keys: own, lists: listsOf(own, this.index, lists) };
        });
        this.keys = keys;
        this.matched = { key, library };
        return library;
    }

    // ---- Deezer's lists ----

    /** Reads the lists kept on the phone, once. */
    public loadAsync(): Promise<void> {
        this.loading ??= this.readListsAsync().catch((e) => {
            console.warn('Reading the vibe lists failed', e);
            this.loading = undefined;
        });
        return this.loading;
    }

    private async readListsAsync(): Promise<void> {
        const answer = await fetch(BUNDLED);
        if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
        const bundled = (await answer.json()) as VibeLists;
        let saved: VibeLists | undefined;
        try {
            if (vfs.exists(LISTS_FILE)) saved = JSON.parse(vfs.readFile(LISTS_FILE, 'utf-8'));
        } catch {
            saved = undefined;
        }
        this.use(newestLists(bundled, saved));
    }

    private use(lists: VibeLists): void {
        this.lists = lists;
        this.index = listIndex(lists);
        this.listChanges++;
        this.changed();
    }

    /** Checks Deezer for changes in the background, when the last check was a week ago. */
    public refreshSoon(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.refreshIfStaleAsync(), START_AFTER_MS);
    }

    public async refreshIfStaleAsync(): Promise<void> {
        await this.loadAsync();
        const before = this.lists;
        const now = Date.now();
        if (!before || this.refreshing || now - before.fetchedAt < CHECK_EVERY_MS || now - this.lastTry < RETRY_AFTER_MS) return;
        this.refreshing = true;
        try {
            // Not allowed now (mobile data): ask again next time, without waiting.
            if (!(await OnlinePolicy.isAllowedAsync())) return;
            this.lastTry = now;
            const fresh = new Map<number, FreshList>();
            let failed = 0;
            for (const { id } of before.lists) {
                const list = await this.readListAsync(id);
                if (list) fresh.set(id, list);
                // Offline, or Deezer doesn't answer: no use asking for the rest.
                else if (++failed >= 5 && failed > fresh.size) return;
                await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
            }
            const lists = updateLists(before, fresh, Date.now());
            this.use(lists);
            vfs.writeFile(LISTS_FILE, JSON.stringify(lists));
        } catch (e) {
            console.warn('Checking the vibe lists failed', e);
        } finally {
            this.refreshing = false;
        }
    }

    private async readListAsync(id: number): Promise<FreshList | undefined> {
        try {
            const r = await CapacitorHttp.get({
                url: `https://api.deezer.com/playlist/${id}`,
                responseType: 'json',
                connectTimeout: 10000,
                readTimeout: 15000,
            });
            if (r.status < 200 || r.status >= 300) return undefined;
            return parseDeezerList(typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
        } catch {
            return undefined;
        }
    }
}
