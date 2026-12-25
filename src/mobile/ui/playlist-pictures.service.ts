import { Injectable, NgZone } from '@angular/core';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { PlaylistServiceBase } from '../../app/services/playlist/playlist.service.base';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileLibraryService } from './mobile-library.service';
import { mosaicTracks } from './playlist-mosaic';
import { freshSummary, parsePlaylistSummaries, PlaylistSummaries, prunePlaylistSummaries } from './playlist-summaries';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const mediaIndex = require('../shims/media-index');

/** Each playlist's song count and picture, saved so the Playlists list shows them at once on start-up. */
const PLAYLIST_SUMMARIES_FILE = '/dopamine/playlist-summaries.json';

/** The picture and song count each playlist shows in the library. */
@Injectable({ providedIn: 'root' })
export class PlaylistPicturesService {
    /** Songs whose covers make up each playlist's picture, by playlist path. */
    public covers = new Map<string, TrackModel[]>();
    /** How many songs each playlist has, by playlist path. */
    public counts = new Map<string, number>();

    public constructor(
        private library: MobileLibraryService,
        private playlistService: PlaylistServiceBase,
        private zone: NgZone,
    ) {}

    /** Bumped by each covers load, so only the newest one writes to the list. */
    private run: number = 0;
    private saved?: PlaylistSummaries;

    private loadSaved(): PlaylistSummaries {
        if (this.saved == undefined) {
            try {
                this.saved = parsePlaylistSummaries(
                    vfs.exists(PLAYLIST_SUMMARIES_FILE) ? vfs.readFile(PLAYLIST_SUMMARIES_FILE, 'utf-8') : undefined,
                );
            } catch {
                this.saved = {};
            }
        }
        return this.saved!;
    }

    private fileTime(path: string): number {
        try {
            return vfs.stat(path).mtimeMs;
        } catch {
            return -1;
        }
    }

    /**
     * Each playlist's picture and song count. They're saved, so they show at once; a playlist is
     * only read again when its file has changed (songs added, removed or moved) or one of its
     * cover songs left the library. Smart playlists fill themselves from the library, so they're
     * also read again after a library scan (refreshSmart). Read playlists show one by one.
     */
    public async loadAsync(playlists: PlaylistModel[], refreshSmart: boolean = false): Promise<void> {
        const run = ++this.run;
        const saved = this.loadSaved();
        const trackByPath = new Map(this.library.tracks.map((t) => [t.path, t] as [string, TrackModel]));
        const counts = new Map(this.counts);
        const covers = new Map(this.covers);
        const stale: { p: PlaylistModel; mtime: number }[] = [];
        // Until Android's music scan is in, no song "exists" yet and every playlist reads as empty.
        // So before it, saved pictures and counts show but nothing is read or saved; the scan's
        // end (indexing finished) runs this again.
        const musicScanned: boolean = mediaIndex.size() > 0;
        for (const p of playlists) {
            const mtime = this.fileTime(p.path);
            let fresh = refreshSmart && p.isSmartPlaylist ? undefined : freshSummary(saved, p.path, mtime, trackByPath);
            // An empty result may have been saved from a read made before the scan: check it again.
            if (fresh?.count === 0 && !p.isSmartPlaylist) fresh = undefined;
            if (fresh == undefined) {
                stale.push({ p, mtime });
                continue;
            }
            counts.set(p.path, fresh.count);
            if (!p.isSmartPlaylist) covers.set(p.path, fresh.covers);
        }
        this.zone.run(() => {
            this.counts = counts;
            this.covers = covers;
        });

        let changed =
            Object.keys(saved).length !==
            Object.keys(
                prunePlaylistSummaries(
                    saved,
                    playlists.map((p) => p.path),
                ),
            ).length;
        for (const { p, mtime } of stale) {
            if (!musicScanned && !p.isSmartPlaylist) continue;
            let tracks: TrackModel[];
            try {
                tracks = (await this.playlistService.getTracksAsync([p])).tracks;
            } catch {
                // Unreadable playlist: it keeps the plain picture.
                continue;
            }
            if (run !== this.run) return;
            const picture = p.isSmartPlaylist ? [] : mosaicTracks(tracks);
            saved[p.path] = { mtime, count: tracks.length, covers: picture.map((t) => t.path) };
            changed = true;
            // The playlist files are read through the native bridge, outside Angular's zone.
            this.zone.run(() => {
                this.counts = new Map(this.counts).set(p.path, tracks.length);
                if (!p.isSmartPlaylist) this.covers = new Map(this.covers).set(p.path, picture);
            });
        }
        if (!changed) return;
        this.saved = prunePlaylistSummaries(
            saved,
            playlists.map((p) => p.path),
        );
        try {
            vfs.writeFile(PLAYLIST_SUMMARIES_FILE, JSON.stringify(this.saved));
        } catch {
            // Not saved: they're worked out again next time.
        }
    }
}
