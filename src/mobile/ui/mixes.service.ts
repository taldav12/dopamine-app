import { Injectable, NgZone } from '@angular/core';
import { FileAccessBase } from '../../app/common/io/file-access.base';
import { PlayHistoryService } from '../../app/services/play-history/play-history.service';
import { SongStat } from '../../app/services/play-history/play-stats';
import { PlaylistServiceBase } from '../../app/services/playlist/playlist.service.base';
import { TrackModel } from '../../app/services/track/track-model';
import { agoLabel, buildMixes, dayKey, Mix, mixesToSave, MixPlays, MixSet, MixSong, parseSavedMixes } from './mixes';
import { MobileLibraryService } from './mobile-library.service';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');

/** In the cache folder: they're remade from the play history, so backups leave them out. */
const SAVED_FILE = '/dopamine/Cache/mixes.json';
/** How long the first screen gets to settle before the mixes are remade, at most. */
const REMAKE_WITHIN_MS = 2000;

/** .NET ticks (how the library stores "date added") at the Unix epoch, and per millisecond. */
const EPOCH_TICKS = 621355968000000000;
const TICKS_PER_MS = 10000;

/**
 * The mixes on the Playlists tab. They're worked out when the tab opens and kept until the
 * day or the library changes, or until Home is opened again after songs were played.
 * Songs played while Home is on screen don't remake them: that took about 400 ms on every
 * song change, before the next song could start.
 * When the app starts, the mixes from last time are shown right away and remade once the first
 * screen is up, because making them held up that screen.
 */
@Injectable({ providedIn: 'root' })
export class MixesService {
    private cache?: { key: string; mixes: MixSet; lastPlayed: Map<string, number> };
    /** Daily mixes stay the same all day (unless songs are added or removed). */
    private daily?: { key: string; mixes: Mix[] };
    private historyVersion: number = 0;
    /** The play history the mixes on screen were made from. */
    private shownHistoryVersion: number = 0;
    /** The hearts the mixes on screen know about. Remaking them for each new heart would hold up the tap. */
    private shownLoveVersion: number = 0;
    /** The mixes from last time are on screen, and new ones are about to be made. */
    private showsSaved: boolean = false;
    private savedText: string = '';

    public constructor(
        private library: MobileLibraryService,
        private playHistory: PlayHistoryService,
        private playlistService: PlaylistServiceBase,
        private fileAccess: FileAccessBase,
        private zone: NgZone,
    ) {
        this.playHistory.changed$.subscribe(() => this.historyVersion++);
    }

    /** Home was opened: the next look at the mixes takes in the songs played and hearted since. */
    public refresh(): void {
        this.shownHistoryVersion = this.historyVersion;
        this.shownLoveVersion = this.library.loveVersion;
    }

    public get mixes(): MixSet {
        const now = Date.now();
        const dailyKey = `${dayKey(now)}|${this.library.tracks.length}`;
        const key = `${dailyKey}|${this.library.version}|${this.shownHistoryVersion}|${this.shownLoveVersion}`;
        if (this.cache && (this.cache.key === key || this.showsSaved)) return this.cache.mixes;
        if (!this.cache && this.showSaved()) return this.cache!.mixes;
        try {
            const built = this.build(now);
            // No daily mixes yet: look again next time, there may be enough listening by then.
            if (this.daily?.key !== dailyKey || this.daily.mixes.length === 0) this.daily = { key: dailyKey, mixes: built.mixes.daily };
            this.cache = { key, mixes: { ...built.mixes, daily: this.daily.mixes }, lastPlayed: built.lastPlayed };
            this.save(dailyKey);
        } catch (e) {
            console.warn('Could not make the mixes', e);
            this.cache = { key, mixes: { daily: [] }, lastPlayed: new Map() };
        }
        return this.cache.mixes;
    }

    /** Shows the mixes from last time, if there are any, and has them remade when the phone has a moment. */
    private showSaved(): boolean {
        if (!vfs.exists(SAVED_FILE)) return false;
        this.savedText = vfs.readFile(SAVED_FILE, 'utf-8') as string;
        const saved = parseSavedMixes(this.savedText);
        if (!saved) return false;
        this.cache = { key: '', mixes: saved.mixes, lastPlayed: new Map(saved.lastPlayed) };
        // Still the same day and library: today's daily mixes stay as they are.
        this.daily = { key: saved.dailyKey, mixes: saved.mixes.daily };
        this.showsSaved = true;
        const remake = (): void =>
            // Back in Angular's zone, so the screen picks up the new mixes.
            this.zone.run(() => {
                this.showsSaved = false;
                void this.mixes;
            });
        if (typeof requestIdleCallback === 'function') requestIdleCallback(remake, { timeout: REMAKE_WITHIN_MS });
        else setTimeout(remake, REMAKE_WITHIN_MS);
        return true;
    }

    private save(dailyKey: string): void {
        const text = JSON.stringify(mixesToSave(dailyKey, this.cache!.mixes, this.cache!.lastPlayed));
        if (text === this.savedText) return;
        this.savedText = text;
        vfs.writeFile(SAVED_FILE, text);
    }

    /** The mix's songs as library tracks, in the mix's order. */
    public tracksOf(mix: Mix): TrackModel[] {
        const byPath = new Map(this.library.tracks.map((t) => [t.path, t]));
        return mix.paths.map((p) => byPath.get(p)).filter((t): t is TrackModel => t !== undefined);
    }

    /** "4 months ago" for Forgotten favorites. */
    public lastPlayedLabel(track: TrackModel): string {
        const last = this.cache?.lastPlayed.get(track.path) ?? 0;
        return last > 0 ? agoLabel(last, Date.now()) : 'not played yet';
    }

    /** Saves a copy of the mix as an ordinary playlist (it stops changing). Returns its name. */
    public async saveAsPlaylistAsync(mix: Mix): Promise<string> {
        const folder = this.playlistService.playlistsParentFolderPath;
        const when = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
        const base = `${mix.kind === 'daily' ? `Daily Mix ${mix.number} (${mix.title})` : mix.title} ${when}`.replace(/[\\/:*?"<>|]/g, '');
        let name = base;
        let path = this.fileAccess.combinePath([folder, `${name}.m3u`]);
        for (let n = 2; this.fileAccess.pathExists(path); n++) {
            name = `${base} (${n})`;
            path = this.fileAccess.combinePath([folder, `${name}.m3u`]);
        }
        this.fileAccess.createFullDirectoryPathIfDoesNotExist(folder);
        this.fileAccess.createFile(path);
        await this.playlistService.addTracksToPlaylistAsync(path, name, this.tracksOf(mix));
        this.playlistService.notifyPlaylistsChanged();
        return name;
    }

    private build(now: number): { mixes: MixSet; lastPlayed: Map<string, number> } {
        const genreOf = new Map<string, string>();
        // Bigger genres first, so a song with several genres joins its main one.
        const genres = this.library.genres.map((g) => ({ name: g.displayName, tracks: this.library.tracksForGenre(g) }));
        genres.sort((a, b) => b.tracks.length - a.tracks.length);
        for (const g of genres) {
            for (const t of g.tracks) if (!genreOf.has(t.path)) genreOf.set(t.path, g.name);
        }
        const songs: MixSong[] = this.library.tracks.map((t) => ({
            path: t.path,
            artist: this.library.performerOf(t),
            genre: genreOf.get(t.path) ?? '',
            love: t.love,
            addedMs: t.dateAdded > 0 ? Math.round((t.dateAdded - EPOCH_TICKS) / TICKS_PER_MS) : 0,
        }));
        const toMap = (stats: SongStat[]): Map<string, MixPlays> =>
            new Map(
                stats.map((s) => [
                    s.path,
                    { plays: s.plays, playtimeMs: s.playtimeMs, skips: s.skips, rated: s.rated, lastPlayed: s.lastPlayed },
                ]),
            );
        let allTime = new Map<string, MixPlays>();
        let month = new Map<string, MixPlays>();
        try {
            allTime = toMap(this.playHistory.getReport('all', now).songs);
            month = toMap(this.playHistory.getReport('month', now).songs);
        } catch {
            // No play history yet.
        }
        const lastPlayed = new Map([...allTime.entries()].map(([p, s]) => [p, s.lastPlayed]));
        return { mixes: buildMixes({ songs, allTime, month, now }), lastPlayed };
    }
}
