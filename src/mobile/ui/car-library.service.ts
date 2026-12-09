import { Injectable } from '@angular/core';
import { PlaylistServiceBase } from '../../app/services/playlist/playlist.service.base';
import { PlayHistoryService } from '../../app/services/play-history/play-history.service';
import { MetadataService } from '../../app/services/metadata/metadata.service';
import { DopamineNative } from '../native';
import { buildCarLibrary, CarInput, CarSong } from './car-library';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';

/**
 * Keeps Android Auto's copy of the library up to date: after a scan, when playlists or hearts
 * change, and as you listen (for the Recent tab). Changes are gathered for a few seconds and
 * sent in one go, and only when something actually changed.
 */
@Injectable({ providedIn: 'root' })
export class CarLibraryService {
    private started: boolean = false;
    private dirty: boolean = true;
    private timer?: ReturnType<typeof setTimeout>;
    private watcher?: ReturnType<typeof setInterval>;
    private libraryVersion: number = -1;
    private lastSent: string = '';
    private dueAt: number = 0;

    public constructor(
        private library: MobileLibraryService,
        private playlists: PlaylistServiceBase,
        private playHistory: PlayHistoryService,
        private metadata: MetadataService,
        private settings: MobileSettingsStore,
    ) {}

    public start(): void {
        if (this.started) return;
        this.started = true;
        this.playlists.playlistsChanged$.subscribe(() => this.markDirty());
        this.playlists.playlistTracksChanged$.subscribe(() => this.markDirty());
        this.metadata.loveSaved$.subscribe(() => this.markDirty());
        // Recent and Most played move as you listen; no need to hurry for those.
        this.playHistory.changed$.subscribe(() => this.markDirty(60000));
        // The library has no event of its own: notice when it was reloaded (after a scan).
        this.watcher = setInterval(() => {
            if (this.library.version !== this.libraryVersion) this.markDirty(1000);
        }, 5000);
        this.markDirty(3000);
    }

    /** Sends the library again soon (the car tabs changed, for example). */
    public markDirty(delayMs: number = 4000): void {
        this.dirty = true;
        // A sooner send wins over one already waiting.
        const due = Date.now() + delayMs;
        if (this.timer && this.dueAt <= due) return;
        if (this.timer) clearTimeout(this.timer);
        this.dueAt = due;
        this.timer = setTimeout(() => {
            this.timer = undefined;
            void this.sendAsync();
        }, delayMs);
    }

    private async sendAsync(): Promise<void> {
        if (!this.dirty) return;
        // Not loaded yet: wait, rather than show the car an empty library. The watcher sends it
        // once the library is in.
        if (this.library.version === 0) return;
        this.dirty = false;
        try {
            this.libraryVersion = this.library.version;
            const json = JSON.stringify(buildCarLibrary(await this.gatherAsync()));
            if (json === this.lastSent) return;
            await DopamineNative.carSetLibrary({ json });
            this.lastSent = json;
        } catch (e) {
            console.warn('Could not update the library for Android Auto', e);
        }
    }

    private async gatherAsync(): Promise<CarInput> {
        const songs: CarSong[] = this.library.tracks.map((t) => ({
            path: t.path,
            title: t.title,
            artist: this.library.performerOf(t),
            album: t.albumTitle,
            albumKey: t.albumKey,
            durationMs: t.durationInMilliseconds,
            discNumber: t.discNumber,
            number: t.number,
            dateAdded: t.dateAdded,
            love: t.love,
        }));
        const playlists: CarInput['playlists'] = [];
        try {
            for (const p of await this.playlists.getPlaylistsInParentFolder()) {
                const tracks = (await this.playlists.getTracksAsync([p])).tracks;
                playlists.push({ name: p.name, paths: tracks.map((t) => t.path) });
            }
        } catch {
            // Playlists unavailable for now: the car shows the rest.
        }
        let mostPlayedPaths: string[] = [];
        try {
            mostPlayedPaths = [...this.playHistory.getReport('all').songs]
                .sort((a, b) => b.plays - a.plays || b.playtimeMs - a.playtimeMs)
                .map((s) => s.path);
        } catch {
            // No play history yet.
        }
        return {
            songs,
            albums: this.library.albums.map((a) => ({ key: a.albumKey, title: a.albumTitle, artist: a.albumArtist })),
            artists: this.library.artists.map((a) => ({
                name: a.name,
                albumKeys: this.library.albumsForArtist(a).map((al) => al.albumKey),
                paths: a.tracks.map((t) => t.path),
            })),
            genres: this.library.genres.map((g) => ({ name: g.displayName, paths: this.library.tracksForGenre(g).map((t) => t.path) })),
            playlists,
            recentPaths: this.playHistory.getRecentPaths(),
            mostPlayedPaths,
            tabs: this.settings.carTabs,
        };
    }
}
