import { ChangeDetectorRef, Component, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { AlbumModel } from '../../app/services/album/album-model';
import { GenreModel } from '../../app/services/genre/genre-model';
import { PlaybackService } from '../../app/services/playback/playback.service';
import { TrackModel } from '../../app/services/track/track-model';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { PlaylistServiceBase } from '../../app/services/playlist/playlist.service.base';
import { PlaylistFolderModel } from '../../app/services/playlist-folder/playlist-folder-model';
import { App } from '@capacitor/app';
import { DialogServiceBase } from '../../app/services/dialog/dialog.service.base';
import { IndexingService } from '../../app/services/indexing/indexing.service';
import { CollectionServiceBase } from '../../app/services/collection/collection.service.base';
import { PlaybackProgress } from '../../app/services/playback/playback-progress';
import { MobileArtist, MobileFolder, MobileLibraryService } from './mobile-library.service';
import { MobileBridgeService } from './mobile-bridge.service';
import { MobileTrackListComponent, TrackMenuRequest } from './track-list.component';
import { MobileStatsComponent } from './stats.component';
import { MobileSongVolumeComponent } from './song-volume.component';
import { MobileSleepTimerComponent } from './sleep-timer.component';
import { SleepTimerService } from './sleep-timer.service';
import { CarLibraryService } from './car-library.service';
import { SongVolumeService } from './song-volume.service';
import { MobileSettingsComponent } from './settings.component';
import { MobileAddToPlaylistComponent } from './add-to-playlist.component';
import { MobileNowPlayingComponent } from './now-playing.component';
import { MobileAlbumArtComponent } from './album-art.component';
import { MetadataLookupService } from './metadata-lookup.service';
import { MetadataService } from '../../app/services/metadata/metadata.service';
import { MobileErrors } from '../mobile-errors';
import { ScrollingModule } from '@angular/cdk/scrolling';

type Tab = 'library' | 'folders' | 'playlists' | 'stats' | 'settings';
type LibraryTab = 'artists' | 'albums' | 'songs' | 'genres';

type View =
    | { kind: 'root' }
    | { kind: 'album'; album: AlbumModel; tracks: TrackModel[] }
    | { kind: 'artist'; artist: MobileArtist; albums: AlbumModel[] }
    | { kind: 'genre'; genre: GenreModel; tracks: TrackModel[] }
    | { kind: 'folder'; folder: MobileFolder }
    | { kind: 'playlist'; playlist: PlaylistModel; tracks: TrackModel[] }
    | { kind: 'favorites' };

@Component({
    selector: 'app-mobile-shell',
    standalone: true,
    imports: [
        MobileTrackListComponent,
        MobileStatsComponent,
        MobileSongVolumeComponent,
        MobileSleepTimerComponent,
        MobileSettingsComponent,
        MobileAddToPlaylistComponent,
        MobileNowPlayingComponent,
        MobileAlbumArtComponent,
        ScrollingModule,
    ],
    templateUrl: './mobile-shell.component.html',
    styleUrls: ['./mobile-shell.component.scss'],
})
export class MobileShellComponent implements OnInit, OnDestroy {
    public tab: Tab = 'library';
    public libraryTab: LibraryTab = 'albums';
    public visitedTabs: Set<LibraryTab> = new Set(['albums']);
    // Height of one row of album covers: two per row, square covers plus title and artist.
    public albumRowHeight: number = Math.round((Math.min(window.innerWidth, 600) - 44) / 2 + 58);
    public readonly libraryTabs: LibraryTab[] = ['artists', 'albums', 'songs', 'genres'];
    public stacks: Record<Tab, View[]> = {
        library: [{ kind: 'root' }],
        folders: [{ kind: 'root' }],
        playlists: [{ kind: 'root' }],
        stats: [{ kind: 'root' }],
        settings: [{ kind: 'root' }],
    };

    public search: string = '';
    public showSearch: boolean = false;
    public playlists: PlaylistModel[] = [];
    public nowPlayingOpen: boolean = false;
    public addToPlaylistTracks: TrackModel[] | undefined;
    /** The song whose volume sheet is open. */
    public songVolumeTrack: TrackModel | undefined;
    public sleepTimerOpen: boolean = false;
    public menu: { track: TrackModel; list: TrackModel[]; index: number; playlist?: PlaylistModel } | undefined;
    public progress: PlaybackProgress = new PlaybackProgress(0, 0);
    public toast: string = '';
    private toastTimer?: ReturnType<typeof setTimeout>;
    private subscriptions: Subscription = new Subscription();
    private removeBack?: () => void;
    @ViewChild(MobileStatsComponent) private stats?: MobileStatsComponent;
    private lastResumeScan: number = Date.now();
    private scanRefresh?: ReturnType<typeof setInterval>;

    public constructor(
        public library: MobileLibraryService,
        public playback: PlaybackService,
        private playlistService: PlaylistServiceBase,
        private dialogService: DialogServiceBase,
        private indexingService: IndexingService,
        private collectionService: CollectionServiceBase,
        private bridge: MobileBridgeService,
        private lookup: MetadataLookupService,
        private metadata: MetadataService,
        private zone: NgZone,
        private cd: ChangeDetectorRef,
        public songVolumes: SongVolumeService,
        private sleepTimer: SleepTimerService,
        private carLibrary: CarLibraryService,
    ) {}

    public async ngOnInit(): Promise<void> {
        this.library.reload();
        // All playlists live in one folder on the phone; dialogs save new ones there.
        this.playlistService.setActivePlaylistFolder([new PlaylistFolderModel('', this.playlistService.playlistsParentFolderPath, false)]);
        await this.loadPlaylistsAsync();
        try {
            // Pick up music added or removed while the app was in the background.
            await App.addListener('resume', () =>
                this.zone.run(() => {
                    // At most every 10 minutes, and never while a scan is still running.
                    const now = Date.now();
                    if (this.indexingService.isIndexingCollection || now - this.lastResumeScan < 10 * 60 * 1000) return;
                    this.lastResumeScan = now;
                    void this.indexingService.indexCollectionIfOutdatedAsync();
                }),
            );
        } catch {
            // Browser preview
        }

        this.subscriptions.add(
            this.indexingService.indexingFinished$.subscribe(() => {
                this.library.reload();
                this.refreshOpenViews();
                void this.lookup.runIfEnabledAsync();
            }),
        );
        this.subscriptions.add(
            this.collectionService.collectionChanged$.pipe(debounceTime(300)).subscribe(() => {
                this.library.reload();
                this.refreshOpenViews();
            }),
        );
        this.subscriptions.add(this.lookup.applied$.subscribe(() => this.library.reload()));
        this.subscriptions.add(this.playlistService.playlistsChanged$.subscribe(() => void this.loadPlaylistsAsync()));
        this.subscriptions.add(this.playlistService.playlistTracksChanged$.subscribe(() => void this.refreshPlaylistViewAsync()));
        this.subscriptions.add(this.playback.progressChanged$.subscribe((p) => (this.progress = p)));
        this.subscriptions.add(
            MobileErrors.errors$.subscribe((text) => this.showToast(`Something went wrong: ${text.length > 80 ? text.substring(0, 80) + '…' : text}`)),
        );
        this.subscriptions.add(this.metadata.loveSaved$.subscribe((t) => this.library.setLove(t.path, t.love)));

        // While a scan runs (it collects covers album by album), refresh now and then so covers
        // appear as they arrive instead of all at the end.
        this.scanRefresh = setInterval(() => {
            if (this.indexingService.isIndexingCollection) this.zone.run(() => this.library.reload());
        }, 5000);

        // Back online: fetch covers and album info that couldn't be downloaded while offline.
        window.addEventListener('online', this.onOnline);

        this.removeBack = this.bridge.pushBackHandler(() => this.back());
        await this.bridge.startAsync();
        this.subscriptions.add(this.sleepTimer.finished$.subscribe(() => this.showToast('Sleep timer: music paused')));
        void this.sleepTimer.startAsync();
        // Android Auto's copy of the library.
        this.carLibrary.start();
        void this.lookup.runIfEnabledAsync();
    }

    private onOnline = (): void => {
        this.zone.run(() => {
            void this.lookup.runIfEnabledAsync();
            void this.indexingService.indexAlbumArtworkOnlyAsync(true);
        });
    };

    public ngOnDestroy(): void {
        window.removeEventListener('online', this.onOnline);
        clearInterval(this.scanRefresh);
        this.subscriptions.unsubscribe();
        this.removeBack?.();
    }

    // ---- Navigation ----

    public get view(): View {
        const s = this.stacks[this.tab];
        return s[s.length - 1];
    }

    public get canGoBack(): boolean {
        return this.stacks[this.tab].length > 1;
    }

    public selectTab(tab: Tab): void {
        if (this.tab === tab) {
            this.stacks[tab] = [{ kind: 'root' }];
        }
        this.tab = tab;
        this.showSearch = false;
        this.search = '';
    }

    public push(view: View): void {
        this.stacks[this.tab] = [...this.stacks[this.tab], view];
        this.showSearch = false;
    }

    /** Handles the Android back button. Returns false when there's nothing left to close. */
    public back(): boolean {
        if (this.menu) {
            this.menu = undefined;
            return true;
        }
        if (this.songVolumeTrack) {
            this.songVolumeTrack = undefined;
            return true;
        }
        if (this.sleepTimerOpen) {
            this.sleepTimerOpen = false;
            return true;
        }
        if (this.addToPlaylistTracks) {
            this.addToPlaylistTracks = undefined;
            return true;
        }
        if (this.nowPlayingOpen) {
            this.nowPlayingOpen = false;
            return true;
        }
        if (this.showSearch) {
            this.showSearch = false;
            this.search = '';
            return true;
        }
        if (this.canGoBack) {
            this.stacks[this.tab] = this.stacks[this.tab].slice(0, -1);
            return true;
        }
        // The stats screen's own pages: artist or album, then the top lists.
        if (this.tab === 'stats' && this.stats?.back()) {
            return true;
        }
        if (this.tab !== 'library') {
            this.tab = 'library';
            return true;
        }
        return false;
    }

    private refreshOpenViews(): void {
        for (const tab of Object.keys(this.stacks) as Tab[]) {
            this.stacks[tab] = this.stacks[tab].map((v) => {
                if (v.kind === 'album') return { ...v, tracks: this.library.tracksForAlbum(v.album) };
                if (v.kind === 'genre') return { ...v, tracks: this.library.tracksForGenre(v.genre) };
                return v;
            });
        }
    }

    public openAlbum(album: AlbumModel): void {
        this.push({ kind: 'album', album, tracks: this.library.tracksForAlbum(album) });
    }

    public openArtist(artist: MobileArtist): void {
        this.push({ kind: 'artist', artist, albums: this.library.albumsForArtist(artist) });
    }

    public openGenre(genre: GenreModel): void {
        this.push({ kind: 'genre', genre, tracks: this.library.tracksForGenre(genre) });
    }

    public openFolder(folder: MobileFolder): void {
        this.push({ kind: 'folder', folder });
    }

    public async openPlaylistAsync(playlist: PlaylistModel): Promise<void> {
        const tracks = (await this.playlistService.getTracksAsync([playlist])).tracks;
        this.push({ kind: 'playlist', playlist, tracks });
    }

    private async refreshPlaylistViewAsync(): Promise<void> {
        const stack = this.stacks.playlists;
        const top = stack[stack.length - 1];
        if (top.kind === 'playlist') {
            const tracks = (await this.playlistService.getTracksAsync([top.playlist])).tracks;
            this.stacks.playlists = [...stack.slice(0, -1), { ...top, tracks }];
        }
        await this.loadPlaylistsAsync();
    }

    // ---- Lists, filtered by the search box ----

    private matches(...texts: string[]): boolean {
        const q = this.search.trim().toLocaleLowerCase();
        if (!q) return true;
        return texts.some((t) => (t ?? '').toLocaleLowerCase().includes(q));
    }

    // The lists are rebuilt only when the library or the search text changes, not on every
    // screen update (progress updates arrive twice a second).
    private memo = new Map<string, { key: string; value: unknown }>();
    private cached<T>(name: string, build: () => T): T {
        const key = `${this.library.version}|${this.search}`;
        const hit = this.memo.get(name);
        if (hit && hit.key === key) return hit.value as T;
        const value = build();
        this.memo.set(name, { key, value });
        return value;
    }

    public get filteredAlbums(): AlbumModel[] {
        return this.cached('albums', () => this.library.albums.filter((a) => this.matches(a.albumTitle, a.albumArtist)));
    }

    public get filteredArtists(): MobileArtist[] {
        return this.cached('artists', () => this.library.artists.filter((a) => this.matches(a.name)));
    }

    public get filteredTracks(): TrackModel[] {
        return this.cached('tracks', () =>
            !this.search.trim() ? this.library.tracks : this.library.tracks.filter((t) => this.matches(t.title, t.artists, t.albumTitle, t.albumArtists)),
        );
    }

    public get favorites(): TrackModel[] {
        return this.cached('favorites', () => this.library.favorites);
    }

    public openFavorites(): void {
        this.push({ kind: 'favorites' });
    }

    public get filteredGenres(): GenreModel[] {
        return this.cached('genres', () => this.library.genres.filter((g) => this.matches(g.displayName)));
    }

    public trackCover = (t: TrackModel): string => this.library.coverFor(t);
    public trackArtist = (t: TrackModel): string => this.library.performerOf(t);
    public trackArtistAlbum = (t: TrackModel): string => `${this.library.performerOf(t)} · ${t.albumTitle}`;

    public albumYear(album: AlbumModel): string {
        return album.year > 0 ? String(album.year) : '';
    }

    public trackCountLabel(n: number): string {
        return n === 1 ? '1 song' : `${n} songs`;
    }

    // ---- Playback ----

    public async playListAsync(tracks: TrackModel[], index: number): Promise<void> {
        if (tracks.length === 0) return;
        await this.playback.enqueueAndPlayTracksStartingFromGivenTrackAsync(tracks, tracks[index]);
    }

    public async shuffleAsync(tracks: TrackModel[]): Promise<void> {
        if (tracks.length === 0) return;
        if (!this.playback.isShuffled) this.playback.toggleIsShuffled();
        const start = Math.floor(Math.random() * tracks.length);
        await this.playback.enqueueAndPlayTracksStartingFromGivenTrackAsync(tracks, tracks[start]);
    }

    public tracksForArtistAlbum(artist: MobileArtist, album: AlbumModel): TrackModel[] {
        return artist.tracks.filter((t) => t.albumKey === album.albumKey);
    }

    public async togglePlayAsync(): Promise<void> {
        await this.playback.togglePlaybackAsync();
    }

    public get progressPercent(): number {
        return this.progress.totalSeconds > 0 ? (100 * this.progress.progressSeconds) / this.progress.totalSeconds : 0;
    }

    // ---- Song menu ----

    public openMenu(req: TrackMenuRequest, list: TrackModel[], playlist?: PlaylistModel): void {
        this.menu = { track: req.track, list, index: req.index, playlist };
    }

    public async menuActionAsync(action: string): Promise<void> {
        const m = this.menu;
        this.menu = undefined;
        if (!m) return;
        switch (action) {
            case 'play':
                await this.playListAsync(m.list, m.index);
                break;
            case 'queue':
                await this.playback.addTracksToQueueAsync([m.track]);
                this.showToast('Added to queue');
                break;
            case 'playlist':
                this.addToPlaylistTracks = [m.track];
                break;
            case 'album': {
                const album = this.library.albums.find((a) => a.albumKey === m.track.albumKey);
                if (album) {
                    this.tab = 'library';
                    this.openAlbum(album);
                }
                break;
            }
            case 'artist': {
                const name = this.library.artistOf(m.track).toLocaleLowerCase();
                const artist = this.library.artists.find((a) => a.name.toLocaleLowerCase() === name);
                if (artist) {
                    this.tab = 'library';
                    this.openArtist(artist);
                }
                break;
            }
            case 'love':
                this.bridge.toggleLove(m.track);
                break;
            case 'volume':
                this.songVolumeTrack = m.track;
                break;
            case 'remove':
                if (m.playlist) {
                    await this.playlistService.removeTracksFromPlaylistsAsync([m.track]);
                    this.showToast(`Removed from ${m.playlist.name}`);
                }
                break;
        }
    }

    public showToast(text: string): void {
        this.toast = text;
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => this.zone.run(() => (this.toast = '')), 2200);
    }

    // ---- Playlists ----

    public async loadPlaylistsAsync(): Promise<void> {
        try {
            const all = await this.playlistService.getPlaylistsInParentFolder();
            this.playlists = all.filter((p) => !p.isDefault).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        } catch {
            this.playlists = [];
        }
    }

    public async newPlaylistAsync(): Promise<void> {
        await this.dialogService.showCreatePlaylistDialogAsync();
        await this.loadPlaylistsAsync();
    }

    public async newSmartPlaylistAsync(): Promise<void> {
        await this.dialogService.showCreateSmartPlaylistDialogAsync();
        await this.loadPlaylistsAsync();
    }

    public async editPlaylistAsync(playlist: PlaylistModel): Promise<void> {
        await this.dialogService.showEditPlaylistDialogAsync(playlist);
        await this.loadPlaylistsAsync();
        this.back();
    }

    public async deletePlaylistAsync(playlist: PlaylistModel): Promise<void> {
        const ok = await this.dialogService.showConfirmationDialogAsync('Delete playlist', `Delete "${playlist.name}"? Your songs stay on your phone.`);
        if (!ok) return;
        await this.playlistService.deletePlaylistAsync(playlist);
        this.back();
        await this.loadPlaylistsAsync();
    }

    public onAddedToPlaylists(names: string[]): void {
        this.addToPlaylistTracks = undefined;
        if (names.length > 0) this.showToast(names.length === 1 ? `Added to ${names[0]}` : `Added to ${names.length} playlists`);
        void this.loadPlaylistsAsync();
    }

    public trackByKey = (_: number, a: AlbumModel): string => a.albumKey;
    public trackRow = (_: number, row: AlbumModel[]): string => row.map((a) => a.albumKey).join('|');
    public trackArtistName = (_: number, a: MobileArtist): string => a.name;
    public trackGenre = (_: number, g: GenreModel): string => g.name;

    public selectLibraryTab(t: LibraryTab): void {
        this.libraryTab = t;
        this.visitedTabs.add(t);
    }

    public get albumRows(): AlbumModel[][] {
        return this.cached('albumRows', () => {
            const albums = this.filteredAlbums;
            const rows: AlbumModel[][] = [];
            for (let i = 0; i < albums.length; i += 2) rows.push(albums.slice(i, i + 2));
            return rows;
        });
    }
}
