import { ChangeDetectorRef, Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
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
import { FavoritesKeeperService } from './favorites-keeper.service';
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
import { MobileSearchComponent, SearchHit, SearchScope } from './search.component';
import { SheetDirective } from './sheet.directive';
import { SONG_SORTS, SongSort, sortSongs } from './song-sort';
import { ROWS, textScaleStyles } from './text-scale';
import { IconComponent } from './icon.component';
import { slidePages } from './page-slide';
import { MobileAlbumArtComponent } from './album-art.component';
import { MetadataLookupService } from './metadata-lookup.service';
import { MetadataService } from '../../app/services/metadata/metadata.service';
import { MobileErrors } from '../mobile-errors';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { NgTemplateOutlet } from '@angular/common';
import { Mix, MixSet } from './mixes';
import { MixesService } from './mixes.service';
import { MobilePlaylistExportComponent, MobilePlaylistImportComponent } from './playlist-transfer.component';
import { CoverTints } from './cover-tint';
import { genreIcon, genreIconStyle } from './genre-icons';
import { MobilePlaylistArtComponent } from './playlist-art.component';
import { mosaicTracks } from './playlist-mosaic';
import { freshSummary, parsePlaylistSummaries, PlaylistSummaries, prunePlaylistSummaries } from './playlist-summaries';
import { ArtPalette, isLightColor } from './art-colors';
import { toFileUrl } from '../../app/common/utils/file-url';
import { Constants } from '../../app/common/application/constants';
import { PlaylistImportPreview, PlaylistTransferService } from '../../app/services/playlist/playlist-transfer.service';
import { PLAYLIST_FILE_ACCEPT } from '../../app/services/playlist/playlist-transfer';
import { TrendingService, TrendingView } from './trending.service';
import { TrendingPreviewService } from './trending-preview.service';
import { MobileSpotifyImportComponent, MobileSpotifySyncComponent, SpotifyIconComponent } from './spotify-import.component';
import { isCsvFile, parseSpotifyCsv, SpotifyPlaylist, spotifyPlaylistId, spotifyShortLink } from './spotify-playlist';
import { SpotifyPlaylistsService, SpotifySyncOutcome } from './spotify-playlists.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { DopamineNative } from '../native';
import { ChartSong, previewKey, TRENDING_COUNT, TrendingPeriod, TrendingRegion, billboardYears, tileGradient, trendingYears } from './trending';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const mediaIndex = require('../shims/media-index');

/** Each playlist's song count and picture, saved so the Playlists list shows them at once on start-up. */
const PLAYLIST_SUMMARIES_FILE = '/dopamine/playlist-summaries.json';

type Tab = 'home' | 'library' | 'stats' | 'settings';
/** The bottom bar's tabs, left to right as in the template. */
const NAV_ORDER: Tab[] = ['home', 'library', 'stats', 'settings'];
type LibraryTab = 'playlists' | 'albums' | 'artists' | 'songs' | 'genres' | 'folders';

/** A tile in the grid at the top of Home. */
interface Shortcut {
    key: string;
    title: string;
    kind: 'favorites' | 'mix';
    mix?: Mix;
    count: number;
    /** Songs whose covers show on the tile, front one first. */
    covers: TrackModel[];
}

/** The message at the bottom of the screen, with a way back when there is one. */
interface Toast {
    text: string;
    undo?: () => void;
    /** Px from the bottom, when it has to clear the player's title and controls. */
    bottom?: number;
}

type View =
    | { kind: 'root' }
    | { kind: 'search' }
    | { kind: 'album'; album: AlbumModel; tracks: TrackModel[] }
    | { kind: 'artist'; artist: MobileArtist; albums: AlbumModel[] }
    | { kind: 'genre'; genre: GenreModel; tracks: TrackModel[] }
    | { kind: 'folder'; folder: MobileFolder }
    | { kind: 'playlist'; playlist: PlaylistModel; tracks: TrackModel[] }
    | { kind: 'favorites' }
    | { kind: 'mix'; mix: Mix; tracks: TrackModel[] };

@Component({
    selector: 'app-mobile-shell',
    standalone: true,
    imports: [
        IconComponent,
        SheetDirective,
        MobileSearchComponent,
        MobilePlaylistArtComponent,
        MobileTrackListComponent,
        MobileStatsComponent,
        MobileSongVolumeComponent,
        MobileSleepTimerComponent,
        MobileSettingsComponent,
        MobileAddToPlaylistComponent,
        MobileNowPlayingComponent,
        MobileAlbumArtComponent,
        MobilePlaylistExportComponent,
        MobilePlaylistImportComponent,
        MobileSpotifyImportComponent,
        MobileSpotifySyncComponent,
        SpotifyIconComponent,
        ScrollingModule,
        NgTemplateOutlet,
    ],
    templateUrl: './mobile-shell.component.html',
    styleUrls: ['./mobile-shell.component.scss'],
})
export class MobileShellComponent implements OnInit, OnDestroy {
    private openTab: Tab = 'home';
    public libraryTab: LibraryTab = 'playlists';
    public visitedTabs: Set<LibraryTab> = new Set(['playlists']);
    /** Album covers per row, and the height of a row: square covers plus title and artist. */
    public albumColumns: number = 2;
    public albumRowHeight: number = 250;
    public readonly rowHeight: number = ROWS.row;
    /** How big the phone draws text, for the styles. */
    public readonly textScale: Record<string, string> = textScaleStyles();
    public readonly libraryTabs: LibraryTab[] = ['playlists', 'albums', 'artists', 'songs', 'genres', 'folders'];
    public stacks: Record<Tab, View[]> = {
        home: [{ kind: 'root' }],
        library: [{ kind: 'root' }],
        stats: [{ kind: 'root' }],
        settings: [{ kind: 'root' }],
    };
    /** Colors read from covers, for the colored page tops and the mini player. */
    private tints = new CoverTints(
        () => this.zone.run(() => this.cd.markForCheck()),
        async (t) => {
            // Same order as the covers on screen: the stored cover, else the one inside the file.
            const cached = this.metadata.getAlbumArtworkPath(t.albumKey);
            const url = cached ? toFileUrl(cached) : await this.metadata.createAlbumImageUrlAsync(t, 64);
            return url === Constants.emptyImage ? '' : url;
        },
    );
    private lightTheme?: boolean;

    public search: string = '';
    /** What the search page shows: a bit of everything, or one kind. */
    public searchScope: SearchScope = 'all';
    @ViewChild('searchInput') private searchInput?: ElementRef<HTMLInputElement>;
    @ViewChild('mainArea', { static: true }) private mainArea!: ElementRef<HTMLElement>;
    /** The page's big title has scrolled out of view, so the bar at the top shows it. */
    public pageScrolled: boolean = false;
    public playlists: PlaylistModel[] = [];
    /** Songs whose covers make up each playlist's picture, by playlist path. */
    public playlistCovers = new Map<string, TrackModel[]>();
    /** How many songs each playlist has, by playlist path. */
    public playlistCounts = new Map<string, number>();
    public nowPlayingOpen: boolean = false;
    public addToPlaylistTracks: TrackModel[] | undefined;
    /** The song whose volume sheet is open. */
    public songVolumeTrack: TrackModel | undefined;
    public sleepTimerOpen: boolean = false;
    /** The playlist whose export sheet is open, with its song count. */
    public exporting: { playlist: PlaylistModel; trackCount: number } | undefined;
    /** A picked playlist file, waiting for the person to confirm the import. */
    public importing: PlaylistImportPreview<TrackModel> | undefined;
    /** The playlist imported last, marked in the list until the tab is left. */
    public justImported: string = '';
    public readonly playlistFileAccept: string = `${PLAYLIST_FILE_ACCEPT},.csv,text/csv,text/comma-separated-values`;
    /** The "From a Spotify link" sheet: a shared link, or a .csv export. */
    public spotifyImport: { link?: string; csv?: SpotifyPlaylist } | undefined;
    /** What the last Sync changed, for the playlist whose sheet is open. */
    public spotifySync: { path: string; result: SpotifySyncOutcome } | undefined;
    /** The "songs you don't have yet" list on a Spotify playlist's page is open. */
    public spotifyMissingOpen: boolean = true;
    /** Show every missing song, not only the first 5. */
    public spotifyMissingAll: boolean = false;
    private spotifyMissingMemo?: { key: string; tracks: ChartSong[] };
    /** The "Add a playlist" sheet: new, smart or import. */
    public addPlaylistOpen: boolean = false;
    @ViewChild('playlistFileInput') public playlistFileInput?: ElementRef<HTMLInputElement>;
    public menu: { track: TrackModel; list: TrackModel[]; index: number; playlist?: PlaylistModel; inQueue?: boolean } | undefined;
    public progress: PlaybackProgress = new PlaybackProgress(0, 0);
    public toast: Toast | undefined;
    private toastTimer?: ReturnType<typeof setTimeout>;
    private subscriptions: Subscription = new Subscription();
    private removeBack?: () => void;
    @ViewChild(MobileStatsComponent) private stats?: MobileStatsComponent;
    @ViewChild(MobileNowPlayingComponent) private nowPlaying?: MobileNowPlayingComponent;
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
        private mixesService: MixesService,
        private playlistTransfer: PlaylistTransferService,
        private trendingService: TrendingService,
        private trendingPreviews: TrendingPreviewService,
        private favoritesKeeper: FavoritesKeeperService,
        public spotify: SpotifyPlaylistsService,
        private settingsStore: MobileSettingsStore,
    ) {}

    public async ngOnInit(): Promise<void> {
        this.library.reload();
        this.layoutAlbums();
        this.zone.runOutsideAngular(() => {
            // Scroll events don't travel up, but they can be caught on the way down.
            this.mainArea.nativeElement.addEventListener('scroll', this.onMainScroll, { capture: true, passive: true });
            window.addEventListener('resize', this.onResize);
        });
        // All playlists live in one folder on the phone; dialogs save new ones there.
        this.playlistService.setActivePlaylistFolder([new PlaylistFolderModel('', this.playlistService.playlistsParentFolderPath, false)]);
        await this.loadPlaylistsAsync();
        try {
            // Pick up music added or removed while the app was in the background.
            await App.addListener('resume', () =>
                this.zone.run(() => {
                    // A new day's chart, if the app was left open overnight.
                    void this.trendingService.refreshIfStaleAsync();
                    // A playlist link shared from Spotify while the app was open in the background.
                    void this.takeSharedLinkAsync();
                    // At most every 10 minutes, and never while a scan is still running.
                    const now = Date.now();
                    if (this.indexingService.isIndexingCollection || now - this.lastResumeScan < 10 * 60 * 1000) return;
                    this.lastResumeScan = now;
                    void this.indexingService.indexCollectionIfOutdatedAsync();
                }),
            );
            // A trending preview doesn't keep playing once the app is in the background.
            await App.addListener('pause', () => this.zone.run(() => this.trendingPreviews.stop()));
        } catch {
            // Browser preview
        }

        this.subscriptions.add(
            this.indexingService.indexingFinished$.subscribe(() => {
                // Songs that dropped out of the library and came back get their hearts again.
                this.favoritesKeeper.refillSamePath();
                this.library.reload();
                this.refreshOpenViews();
                // The music scan is in: read playlists not read yet. Smart playlists fill themselves
                // from the library, so they're read again too.
                void this.loadPlaylistCoversAsync(this.playlists, true);
                void this.autoSyncSpotifyAsync();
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
        this.subscriptions.add(this.playback.trackSkipped$.subscribe((t) => this.showToast(`Skipped “${t.title}”: it can't be played`)));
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
        this.subscriptions.add(this.trendingService.changed$.subscribe(() => this.zone.run(() => this.cd.markForCheck())));
        this.subscriptions.add(this.trendingPreviews.changed$.subscribe(() => this.zone.run(() => this.cd.markForCheck())));
        void this.trendingService.refreshIfStaleAsync();
        this.subscriptions.add(this.spotify.changed$.subscribe(() => this.zone.run(() => this.cd.markForCheck())));
        void this.takeSharedLinkAsync();
        void this.autoSyncSpotifyAsync();
    }

    private onOnline = (): void => {
        this.zone.run(() => {
            void this.lookup.runIfEnabledAsync();
            void this.indexingService.indexAlbumArtworkOnlyAsync(true);
            void this.trendingService.refreshIfStaleAsync();
        });
    };

    public ngOnDestroy(): void {
        window.removeEventListener('online', this.onOnline);
        window.removeEventListener('resize', this.onResize);
        this.mainArea.nativeElement.removeEventListener('scroll', this.onMainScroll, { capture: true });
        clearInterval(this.scanRefresh);
        this.subscriptions.unsubscribe();
        this.removeBack?.();
        this.trendingPreviews.stop();
    }

    // ---- Navigation ----

    public get view(): View {
        const s = this.stacks[this.tab];
        return s[s.length - 1];
    }

    public get canGoBack(): boolean {
        return this.stacks[this.tab].length > 1;
    }

    public get tab(): Tab {
        return this.openTab;
    }

    public set tab(tab: Tab) {
        if (tab === this.openTab) return;
        const forward = NAV_ORDER.indexOf(tab) > NAV_ORDER.indexOf(this.openTab);
        this.openTab = tab;
        this.pageScrolled = false;
        this.slidePageIn(forward);
    }

    /** The new tab's page glides in from the side its button is on, the same way the pill moves. */
    private slidePageIn(forward: boolean): void {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const from = { opacity: 0, transform: `translateX(${forward ? 36 : -36}px)` };
        for (const el of document.querySelectorAll('.m-main, .m-header .m-title')) {
            el.getAnimations().forEach((a) => a.cancel());
            el.animate([from, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
        }
    }

    /** Where the open tab sits in the bottom bar, for the pill behind it. */
    public get tabIndex(): number {
        return NAV_ORDER.indexOf(this.tab);
    }

    public selectTab(tab: Tab): void {
        if (this.tab === tab) {
            this.stacks[tab] = [{ kind: 'root' }];
            this.pageScrolled = false;
        }
        if (tab !== 'library') this.justImported = '';
        // A preview stops when you leave the screen it was started on.
        if (tab !== this.tab || tab !== 'home') this.trendingPreviews.stop();
        // Opening the library on Playlists: pick up any playlist that changed since (it's quick
        // when nothing did), as switching to the Playlists tab inside the library does.
        if (tab === 'library' && this.tab !== 'library' && this.libraryTab === 'playlists')
            void this.loadPlaylistCoversAsync(this.playlists);
        if (tab === 'home') {
            void this.trendingService.refreshIfStaleAsync();
            this.mixesService.refresh();
        }
        this.tab = tab;
    }

    /** The library's search button: a page that looks through everything at once. */
    public openSearch(): void {
        this.search = '';
        this.searchScope = 'all';
        this.push({ kind: 'search' });
        // Once the box is on the page, so the keyboard comes up with it.
        setTimeout(() => this.searchInput?.nativeElement.focus(), 60);
    }

    /** Opens something the search found; Back returns to the results. */
    public openHit(hit: SearchHit): void {
        this.searchInput?.nativeElement.blur();
        switch (hit.kind) {
            case 'artist':
                this.openArtist(hit.artist);
                break;
            case 'album':
                this.openAlbum(hit.album);
                break;
            case 'genre':
                this.openGenre(hit.genre);
                break;
            case 'favorites':
                this.openFavorites();
                break;
            case 'playlist':
                void this.openPlaylistAsync(hit.playlist);
                break;
        }
    }

    public push(view: View): void {
        slidePages(this.zone, 'open');
        this.stacks[this.tab] = [...this.stacks[this.tab], view];
        this.pageScrolled = false;
    }

    private onMainScroll = (): void => {
        const main = this.mainArea.nativeElement;
        const title = main.querySelector('.m-hero__title');
        // Beside the songs (phone on its side) the title doesn't scroll away.
        const scrolled = title != undefined && title.getBoundingClientRect().bottom < main.getBoundingClientRect().top;
        if (scrolled !== this.pageScrolled) this.zone.run(() => (this.pageScrolled = scrolled));
    };

    private onResize = (): void => {
        const before = `${this.albumColumns}|${this.albumRowHeight}`;
        this.layoutAlbums();
        if (`${this.albumColumns}|${this.albumRowHeight}` !== before) this.zone.run(() => this.cd.markForCheck());
        this.onMainScroll();
    };

    /** Two covers across on a phone held upright, more when there's room. */
    private layoutAlbums(): void {
        const width = (this.mainArea.nativeElement.clientWidth || window.innerWidth) - 32;
        const gap = 12;
        this.albumColumns = Math.max(2, Math.floor((width + gap) / (170 + gap)));
        this.albumRowHeight = Math.round((width - gap * (this.albumColumns - 1)) / this.albumColumns + ROWS.card);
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
        if (this.addPlaylistOpen) {
            this.addPlaylistOpen = false;
            return true;
        }
        if (this.exporting) {
            this.exporting = undefined;
            return true;
        }
        if (this.importing) {
            this.importing = undefined;
            return true;
        }
        if (this.nowPlayingOpen) {
            if (this.nowPlaying) this.nowPlaying.slideClosed();
            else this.nowPlayingOpen = false;
            return true;
        }
        if (this.canGoBack) {
            slidePages(this.zone, 'back');
            this.stacks[this.tab] = this.stacks[this.tab].slice(0, -1);
            this.pageScrolled = false;
            this.trendingPreviews.stop();
            return true;
        }
        // The stats screen's own pages: artist or album, then the top lists.
        if (this.tab === 'stats' && this.stats?.back()) {
            return true;
        }
        if (this.tab !== 'home') {
            this.mixesService.refresh();
            this.tab = 'home';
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

    public genreStyle(name: string): Record<string, string> {
        return genreIconStyle(name);
    }

    public openGenre(genre: GenreModel): void {
        this.push({ kind: 'genre', genre, tracks: this.library.tracksForGenre(genre) });
    }

    public openFolder(folder: MobileFolder): void {
        this.push({ kind: 'folder', folder });
    }

    public async openPlaylistAsync(playlist: PlaylistModel): Promise<void> {
        const from = this.view;
        const tracks = (await this.playlistService.getTracksAsync([playlist])).tracks;
        // Tapped twice, or already gone somewhere else while the songs were read.
        if (this.view !== from) return;
        this.spotifyMissingAll = false;
        this.push({ kind: 'playlist', playlist, tracks });
    }

    private async refreshPlaylistViewAsync(): Promise<void> {
        for (const tab of Object.keys(this.stacks) as Tab[]) {
            const top = this.stacks[tab][this.stacks[tab].length - 1];
            if (top.kind === 'playlist') {
                const tracks = (await this.playlistService.getTracksAsync([top.playlist])).tracks;
                // Where the page is by now, if it wasn't closed while the songs were read.
                this.stacks[tab] = this.stacks[tab].map((v) => (v === top ? { ...top, tracks } : v));
            }
        }
        await this.loadPlaylistsAsync();
    }

    // ---- Lists ----

    // The lists are rebuilt only when the library changes, not on every
    // screen update (progress updates arrive twice a second).
    private memo = new Map<string, { key: string; value: unknown }>();
    private cached<T>(name: string, build: () => T, key: string = String(this.library.version)): T {
        const hit = this.memo.get(name);
        if (hit && hit.key === key) return hit.value as T;
        const value = build();
        this.memo.set(name, { key, value });
        return value;
    }

    /** Every song, in the order picked above the list. */
    public get songs(): TrackModel[] {
        const sort = this.songSort;
        return this.cached(`songs ${sort}`, () => sortSongs(this.library.tracks, sort, (t) => this.library.performerOf(t)) as TrackModel[]);
    }

    public readonly songSorts = SONG_SORTS;
    public sortMenuOpen: boolean = false;

    public get songSort(): SongSort {
        return this.settingsStore.songSort;
    }

    public get songSortLabel(): string {
        return SONG_SORTS.find((s) => s.id === this.songSort)?.label ?? '';
    }

    public setSongSort(sort: SongSort): void {
        this.sortMenuOpen = false;
        if (sort === this.songSort) return;
        this.settingsStore.songSort = sort;
        // A new order starts at its top.
        this.mainArea.nativeElement.querySelector('.m-layer.is-on .m-tracklist-scroll')?.scrollTo({ top: 0 });
    }

    private get favoritesKey(): string {
        return `${this.library.version}|${this.library.loveVersion}`;
    }

    public get favorites(): TrackModel[] {
        return this.cached('favorites', () => this.library.favorites, this.favoritesKey);
    }

    /** Mixes for Home (worked out only while it's showing). */
    public get mixes(): MixSet | undefined {
        return this.tab === 'home' ? this.mixesService.mixes : undefined;
    }

    // ---- Home ----

    public get greeting(): string {
        const h = new Date().getHours();
        return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    }

    /** "Top charts": the day's chart without the songs you have. */
    public get trending(): TrendingView {
        return this.trendingService.view;
    }

    /** Which ten of the shelf's songs are on screen: 0 is 1–10, 9 is 91–100. */
    private trendingPage = 0;
    private trendingShownMemo?: { view: TrendingView; page: number; songs: ChartSong[] };

    private get trendingPages(): number {
        return Math.max(1, Math.ceil(this.trendingService.view.songs.length / TRENDING_COUNT));
    }

    /** The ten songs on the shelf right now. */
    public get trendingShown(): ChartSong[] {
        const view = this.trendingService.view;
        const page = Math.min(this.trendingPage, this.trendingPages - 1);
        const m = this.trendingShownMemo;
        if (m?.view === view && m.page === page) return m.songs;
        const songs = view.songs.slice(page * TRENDING_COUNT, (page + 1) * TRENDING_COUNT);
        this.trendingShownMemo = { view, page, songs };
        if (songs.length > 0) {
            // Covers and previews for the songs on screen (saved, so only new songs are looked up).
            void this.trendingPreviews.lookupAsync(songs, this.trendingService.region);
        }
        return songs;
    }

    /** The place of the first song on screen, minus one (0, 10, 20…). */
    public get trendingOffset(): number {
        return Math.min(this.trendingPage, this.trendingPages - 1) * TRENDING_COUNT;
    }

    /** "11–20 of 100" between the arrows. */
    public get trendingRangeLabel(): string {
        const total = this.trendingService.view.songs.length;
        const from = this.trendingOffset + 1;
        return `${from}–${Math.min(from + TRENDING_COUNT - 1, total)} of ${total}`;
    }

    public get trendingHasPages(): boolean {
        return this.trendingPages > 1;
    }

    public get trendingCanPrev(): boolean {
        return this.trendingOffset > 0;
    }

    public get trendingCanNext(): boolean {
        return Math.min(this.trendingPage, this.trendingPages - 1) < this.trendingPages - 1;
    }

    public trendingStep(by: number): void {
        const page = Math.max(0, Math.min(this.trendingPages - 1, Math.min(this.trendingPage, this.trendingPages - 1) + by));
        if (page === this.trendingPage) return;
        this.trendingPage = page;
        this.trendingPreviews.stop();
    }

    public trendingArt(s: ChartSong): string | undefined {
        return this.trendingPreviews.artOf(s);
    }

    public trendingHasPreview(s: ChartSong): boolean {
        return this.trendingPreviews.hasPreview(s);
    }

    public trendingIsPlaying(s: ChartSong): boolean {
        return this.trendingPreviews.playingKey === previewKey(s);
    }

    public get trendingPreviewProgress(): number {
        return this.trendingPreviews.progress;
    }

    public get trendingPreviewStarting(): boolean {
        return this.trendingPreviews.isStarting;
    }

    public toggleTrendingPreview(s: ChartSong): void {
        void this.trendingPreviews.toggleAsync(s);
    }

    /** A song you have plays your own copy; the others play their 30-second preview. */
    public trendingCanPlay(s: ChartSong): boolean {
        return !!s.owned || this.trendingHasPreview(s);
    }

    public tapTrending(s: ChartSong): void {
        const track = this.trendingService.ownedTrack(s);
        if (track) {
            this.trendingPreviews.stop();
            void this.playListAsync([track], 0);
            return;
        }
        if (this.trendingHasPreview(s)) this.toggleTrendingPreview(s);
    }

    public get trendingRegion(): TrendingRegion {
        return this.trendingService.region;
    }

    public get trendingLoading(): boolean {
        return this.trendingService.isLoading;
    }

    public readonly trendingPeriods: { id: TrendingPeriod; label: string }[] = [
        { id: 'day', label: 'Today' },
        { id: 'week', label: 'Week' },
        { id: 'year', label: 'Year' },
    ];

    public readonly trendingRegions: { id: TrendingRegion; label: string }[] = [
        { id: 'global', label: 'Global' },
        { id: 'us', label: 'US' },
        { id: 'il', label: 'Israel' },
    ];

    public get trendingRegionName(): string {
        return this.trendingRegions.find((r) => r.id === this.trendingRegion)?.label ?? '';
    }

    public get trendingPeriodIndex(): number {
        return this.trendingPeriods.findIndex((p) => p.id === this.trendingPeriod);
    }

    public get trendingPeriod(): TrendingPeriod {
        return this.trendingService.period;
    }

    public setTrendingPeriod(p: TrendingPeriod): void {
        if (p === this.trendingService.period) return;
        this.trendingService.period = p;
        this.trendingPage = 0;
        this.trendingPreviews.stop();
    }

    private readonly worldYears = trendingYears();
    private readonly usYears = billboardYears();

    /** Worldwide: kworb's lists back to 2005–09. US: Billboard's Year-End Hot 100 back to 1960. */
    public get trendingYears(): { year: number; label: string }[] {
        return this.trendingService.region === 'us' ? this.usYears : this.worldYears;
    }

    /** Which of the shelf's two lists is open. */
    public trendingMenu?: 'region' | 'year';

    /** On Global and US, the Year tab opens a year list (like the stats tab); Israel only has all-time. */
    public get trendingYearMenu(): boolean {
        return this.trendingService.region !== 'il';
    }

    /** The Year tab's label once Year is on: the picked year. */
    public get trendingYearChip(): string {
        const y = this.trendingYear;
        return this.trendingYears.find((o) => o.year === y)?.label ?? String(y);
    }

    public toggleTrendingMenu(menu: 'region' | 'year'): void {
        this.trendingMenu = this.trendingMenu === menu ? undefined : menu;
        // Low on the screen, the list would open behind the player and the bottom bar.
        if (this.trendingMenu) setTimeout(() => document.querySelector('.m-trend__menu')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    }

    /**
     * A tap anywhere outside an open list closes it, and still does what it was for
     * (no cover over the screen that swallows the tap).
     */
    @HostListener('document:pointerdown', ['$event'])
    public onDocumentPointerDownForMenus(e: Event): void {
        const t = e.target as Element | null;
        if (this.sortMenuOpen && !t?.closest?.('.m-sort')) this.sortMenuOpen = false;
        if (this.trendingMenu && !t?.closest?.('.m-trend__menu, .m-trend__opener')) this.trendingMenu = undefined;
    }

    /** The year that's picked; this year when none was. */
    public get trendingYear(): number {
        return this.trendingService.year || new Date().getFullYear();
    }

    public setTrendingYear(y: number): void {
        this.trendingMenu = undefined;
        if (y === this.trendingYear && this.trendingService.period === 'year') return;
        this.trendingService.year = y;
        this.setTrendingPeriod('year');
        this.trendingPage = 0;
        this.trendingPreviews.stop();
    }

    public setTrendingRegion(r: TrendingRegion): void {
        this.trendingMenu = undefined;
        this.trendingService.region = r;
        this.trendingPage = 0;
    }

    public trendingTile(s: ChartSong): string {
        return tileGradient(s);
    }

    /** Albums added to the library most recently. */
    public get newAlbums(): AlbumModel[] {
        return this.cached('newAlbums', () =>
            this.library.albums
                .filter((a) => a.dateAddedInTicks > 0)
                .sort((a, b) => b.dateAddedInTicks - a.dateAddedInTicks)
                .slice(0, 12),
        );
    }

    /** The two tiles at the top of Home: Favorites and On Repeat. */
    public get shortcuts(): Shortcut[] {
        const out: Shortcut[] = [
            {
                key: 'favorites',
                title: 'Favorites',
                kind: 'favorites',
                count: this.favorites.length,
                covers: this.cached('favoriteCovers', () => mosaicTracks(this.favorites), this.favoritesKey),
            },
        ];
        const onRepeat = this.mixes?.onRepeat;
        if (onRepeat)
            out.push({
                key: onRepeat.id,
                title: 'On Repeat',
                kind: 'mix',
                mix: onRepeat,
                count: onRepeat.paths.length,
                covers: this.mixCoverTracks(onRepeat),
            });
        return out;
    }

    public openShortcut(s: Shortcut): void {
        if (s.kind === 'favorites') this.openFavorites();
        else if (s.mix) this.openMix(s.mix);
    }

    public trackShortcut = (_: number, s: Shortcut): string => s.key;

    // ---- Colors from covers ----

    private get isLight(): boolean {
        if (this.lightTheme === undefined) {
            const el = document.querySelector('.m-app');
            if (!el) return false;
            this.lightTheme = isLightColor(getComputedStyle(el).backgroundColor);
        }
        return this.lightTheme;
    }

    private paletteFor(track: TrackModel | undefined): ArtPalette | undefined {
        return this.tints.forTrack(track, this.isLight);
    }

    /** Album, artist, genre, playlist, mix and favorites pages: a cover at the top, songs below on the page itself. */
    public get isCoverPage(): boolean {
        const kind = this.view.kind;
        return kind === 'album' || kind === 'artist' || kind === 'genre' || kind === 'playlist' || kind === 'mix' || kind === 'favorites';
    }

    /** The colors of an album, artist, genre, playlist or mix page: its top, and its play button. */
    public get pagePalette(): ArtPalette | undefined {
        const v = this.view;
        switch (v.kind) {
            case 'album':
            case 'playlist':
                return this.paletteFor(v.tracks[0]);
            case 'artist':
                return this.paletteFor(v.artist.tracks[0]);
            case 'genre':
                // The genre's icon color, as on its tile.
                return this.tints.forColor(genreIcon(v.genre.displayName).color, this.isLight);
            case 'mix':
                return this.tints.forColor(v.mix.colors[0], this.isLight);
            case 'favorites':
                return this.tints.forColor('#2f5bff', this.isLight);
            default:
                return undefined;
        }
    }

    /** The open page's name, for the bar at the top once its big title has scrolled away. */
    public get pageName(): string {
        const v = this.view;
        switch (v.kind) {
            case 'album':
                return v.album.albumTitle;
            case 'artist':
                return v.artist.name;
            case 'genre':
                return v.genre.displayName;
            case 'playlist':
                return v.playlist.name;
            case 'mix':
                return v.mix.title;
            case 'favorites':
                return 'Favorites';
            default:
                return '';
        }
    }

    /** The open page's songs, in the order its play button plays them. */
    public get pageTracks(): TrackModel[] {
        const v = this.view;
        switch (v.kind) {
            case 'album':
            case 'genre':
            case 'playlist':
            case 'mix':
                return v.tracks;
            case 'artist':
                return v.artist.tracks;
            case 'favorites':
                return this.favorites;
            default:
                return [];
        }
    }

    public async playPageAsync(): Promise<void> {
        await this.playListAsync(this.pageTracks, 0);
    }

    /** The mini player takes the color of the playing song's cover. */
    public get miniTint(): string {
        const t = this.playback.currentTrack;
        return this.paletteFor(t ?? undefined)?.background ?? '';
    }

    public mixTitle(mix: Mix): string {
        return mix.kind === 'daily' ? `Daily Mix ${mix.number}` : mix.title;
    }

    private mixCovers = new WeakMap<Mix, TrackModel[]>();

    /** Up to four songs with different covers from a daily mix, for a playlist-style cover. */
    public mixCoverTracks(mix: Mix): TrackModel[] {
        let picked = this.mixCovers.get(mix);
        if (!picked) {
            const byPath = new Map(this.library.tracks.map((t) => [t.path, t]));
            const tracks: TrackModel[] = [];
            for (const p of mix.paths) {
                const t = byPath.get(p);
                if (t) tracks.push(t);
            }
            picked = mosaicTracks(tracks);
            this.mixCovers.set(mix, picked);
        }
        return picked;
    }

    public mixBackground(mix: Mix): string {
        return `linear-gradient(160deg, ${mix.colors[0]}, ${mix.colors[1]})`;
    }

    public openMix(mix: Mix): void {
        this.push({ kind: 'mix', mix, tracks: this.mixesService.tracksOf(mix) });
    }

    public async saveMixAsync(mix: Mix): Promise<void> {
        try {
            const name = await this.mixesService.saveAsPlaylistAsync(mix);
            this.showToast(`Saved as ${name}`);
        } catch (e) {
            this.showToast('Could not save the playlist');
            console.warn(e);
        }
    }

    public trackArtistLastPlayed = (t: TrackModel): string => `${this.library.performerOf(t)} · ${this.mixesService.lastPlayedLabel(t)}`;

    public openFavorites(): void {
        this.push({ kind: 'favorites' });
    }

    public trackCover = (t: TrackModel): string => this.library.coverFor(t);
    public trackArtist = (t: TrackModel): string => this.library.performerOf(t);
    /** On an album's page the artist is above the songs already: only a different one is worth a line. */
    public guestArtist = (t: TrackModel): string => {
        const artist = this.library.performerOf(t);
        const v = this.view;
        return v.kind === 'album' && artist.toLocaleLowerCase() === v.album.albumArtist.toLocaleLowerCase() ? '' : artist;
    };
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

    // ---- Mini player swipe: drag the song left for the next one, right for the previous one ----

    public miniSwipe: { dx: number; settling: boolean; previous?: TrackModel; next?: TrackModel } = { dx: 0, settling: false };
    private miniPointer?: { id: number; x0: number; y0: number; t0: number; width: number; dragging: boolean };
    private miniDragged: boolean = false;
    private static readonly miniGap: number = 16;

    public miniClick(): void {
        if (this.miniDragged) {
            this.miniDragged = false;

            return;
        }
        this.nowPlayingOpen = true;
    }

    public miniDown(e: PointerEvent): void {
        this.miniDragged = false;
        const target = e.target as HTMLElement;
        if (this.miniSwipe.settling || target.closest('button') != undefined || (e.pointerType === 'mouse' && e.button !== 0)) {
            return;
        }
        const swipeArea = (e.currentTarget as HTMLElement).querySelector('.m-mini__swipe');
        const width: number = swipeArea?.clientWidth ?? 0;
        if (width <= 0) {
            return;
        }
        this.miniPointer = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, width, dragging: false };
    }

    public miniMove(e: PointerEvent): void {
        const p = this.miniPointer;
        if (p == undefined || p.id !== e.pointerId) {
            return;
        }
        let dx: number = e.clientX - p.x0;
        const dy: number = e.clientY - p.y0;
        if (!p.dragging) {
            if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
                this.miniPointer = undefined;

                return;
            }
            if (Math.abs(dx) < 8) {
                return;
            }
            p.dragging = true;
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            this.miniSwipe = { dx: 0, settling: false, previous: this.playback.trackBeforeCurrent, next: this.playback.trackAfterCurrent };
        }
        // Nothing on that side: the song only gives a little, like a rubber band.
        if ((dx > 0 && this.miniSwipe.previous == undefined) || (dx < 0 && this.miniSwipe.next == undefined)) {
            dx = dx * 0.25;
        }
        this.miniSwipe.dx = Math.max(-p.width, Math.min(p.width, dx));
    }

    public miniUp(e: PointerEvent): void {
        const p = this.miniPointer;
        this.miniPointer = undefined;
        if (p == undefined || p.id !== e.pointerId || !p.dragging) {
            return;
        }
        this.miniDragged = true;
        const dx: number = this.miniSwipe.dx;
        // Past a third of the way, or a quick flick, skips.
        const flick: boolean = e.timeStamp - p.t0 < 250 && Math.abs(dx) > 40;
        const far: boolean = Math.abs(dx) > p.width / 3 || flick;
        if (far && dx < 0 && this.miniSwipe.next != undefined) {
            this.finishMiniSwipe(-(p.width + MobileShellComponent.miniGap), () => this.playback.playNextAsync());
        } else if (far && dx > 0 && this.miniSwipe.previous != undefined) {
            this.finishMiniSwipe(p.width + MobileShellComponent.miniGap, () => this.playback.playTrackBeforeCurrentAsync());
        } else {
            this.finishMiniSwipe(0);
        }
    }

    public miniCancel(): void {
        const p = this.miniPointer;
        this.miniPointer = undefined;
        if (p?.dragging) {
            this.finishMiniSwipe(0);
        }
    }

    /** Slides the song to `dx` (off to one side, or back to the middle), then skips if asked. */
    private finishMiniSwipe(dx: number, skip?: () => Promise<void>): void {
        this.miniSwipe.settling = true;
        this.miniSwipe.dx = dx;
        setTimeout(
            () =>
                this.zone.run(async () => {
                    try {
                        if (skip != undefined) {
                            await skip();
                        }
                    } finally {
                        this.miniSwipe = { dx: 0, settling: false };
                    }
                }),
            220,
        );
    }

    // ---- Song menu ----

    public openMenu(req: TrackMenuRequest, list: TrackModel[], playlist?: PlaylistModel): void {
        this.menu = { track: req.track, list, index: req.index, playlist };
    }

    /** The same menu for a song held down in the queue. */
    public openQueueMenu(req: TrackMenuRequest): void {
        this.menu = { track: req.track, list: [req.track], index: 0, inQueue: true };
    }

    public async menuActionAsync(action: string): Promise<void> {
        const m = this.menu;
        this.menu = undefined;
        if (!m) return;
        switch (action) {
            case 'play':
                if (m.inQueue) await this.playback.playQueuedTrackAsync(m.track);
                else await this.playListAsync(m.list, m.index);
                break;
            case 'unqueue':
                this.showToast(`Removed “${m.track.title}”`, this.playback.removeFromQueueWithUndo(m.track));
                break;
            case 'next':
                await this.playback.playTracksNextAsync([m.track]);
                this.showToast(`${m.track.title} plays next`);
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
                    this.nowPlayingOpen = false;
                    this.tab = 'library';
                    this.openAlbum(album);
                }
                break;
            }
            case 'artist': {
                const name = this.library.artistOf(m.track).toLocaleLowerCase();
                const artist = this.library.artists.find((a) => a.name.toLocaleLowerCase() === name);
                if (artist) {
                    this.nowPlayingOpen = false;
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
                    const { path, name } = m.playlist;
                    const before = [...m.list];
                    await this.playlistService.removeTracksFromPlaylistsAsync([m.track]);
                    this.showToast(`Removed from ${name}`, () => void this.playlistService.replacePlaylistTracksAsync(path, before));
                }
                break;
        }
    }

    /** A message at the bottom for a moment; longer when it offers a way back. */
    public showToast(text: string, undo?: () => void): void {
        // Over the player, it sits between the queue and the song's title.
        const app = document.querySelector('.m-app')?.getBoundingClientRect();
        const title = this.nowPlayingOpen ? document.querySelector('.m-np__info')?.getBoundingClientRect() : undefined;
        this.toast = { text, undo, bottom: app && title ? Math.round(app.bottom - title.top + 4) : undefined };
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => this.zone.run(() => (this.toast = undefined)), undo ? 6000 : 2200);
    }

    // ---- Playlists ----

    public async loadPlaylistsAsync(): Promise<void> {
        try {
            const all = await this.playlistService.getPlaylistsInParentFolder();
            this.playlists = all.filter((p) => !p.isDefault).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
            // Renamed or deleted playlists keep or lose their Spotify link.
            this.spotify.tidy(this.playlists.map((p) => p.path));
        } catch {
            this.playlists = [];
        }
        void this.loadPlaylistCoversAsync(this.playlists);
    }

    /** Bumped by each covers load, so only the newest one writes to the list. */
    private playlistCoversRun: number = 0;
    private savedSummaries?: PlaylistSummaries;

    private loadSavedSummaries(): PlaylistSummaries {
        if (this.savedSummaries == undefined) {
            try {
                this.savedSummaries = parsePlaylistSummaries(
                    vfs.exists(PLAYLIST_SUMMARIES_FILE) ? vfs.readFile(PLAYLIST_SUMMARIES_FILE, 'utf-8') : undefined,
                );
            } catch {
                this.savedSummaries = {};
            }
        }
        return this.savedSummaries!;
    }

    private playlistFileTime(path: string): number {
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
    private async loadPlaylistCoversAsync(playlists: PlaylistModel[], refreshSmart: boolean = false): Promise<void> {
        const run = ++this.playlistCoversRun;
        const saved = this.loadSavedSummaries();
        const trackByPath = new Map(this.library.tracks.map((t) => [t.path, t] as [string, TrackModel]));
        const counts = new Map(this.playlistCounts);
        const covers = new Map(this.playlistCovers);
        const stale: { p: PlaylistModel; mtime: number }[] = [];
        // Until Android's music scan is in, no song "exists" yet and every playlist reads as empty.
        // So before it, saved pictures and counts show but nothing is read or saved; the scan's
        // end (indexing finished) runs this again.
        const musicScanned: boolean = mediaIndex.size() > 0;
        for (const p of playlists) {
            const mtime = this.playlistFileTime(p.path);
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
            this.playlistCounts = counts;
            this.playlistCovers = covers;
            this.cd.markForCheck();
        });

        let changed = Object.keys(saved).length !== Object.keys(prunePlaylistSummaries(saved, playlists.map((p) => p.path))).length;
        for (const { p, mtime } of stale) {
            if (!musicScanned && !p.isSmartPlaylist) continue;
            let tracks: TrackModel[];
            try {
                tracks = (await this.playlistService.getTracksAsync([p])).tracks;
            } catch {
                // Unreadable playlist: it keeps the plain picture.
                continue;
            }
            if (run !== this.playlistCoversRun || playlists !== this.playlists) return;
            const picture = p.isSmartPlaylist ? [] : mosaicTracks(tracks);
            saved[p.path] = { mtime, count: tracks.length, covers: picture.map((t) => t.path) };
            changed = true;
            // The playlist files are read through the native bridge, outside Angular's zone.
            this.zone.run(() => {
                this.playlistCounts = new Map(this.playlistCounts).set(p.path, tracks.length);
                if (!p.isSmartPlaylist) this.playlistCovers = new Map(this.playlistCovers).set(p.path, picture);
                this.cd.markForCheck();
            });
        }
        if (!changed) return;
        this.savedSummaries = prunePlaylistSummaries(saved, playlists.map((p) => p.path));
        try {
            vfs.writeFile(PLAYLIST_SUMMARIES_FILE, JSON.stringify(this.savedSummaries));
        } catch {
            // Not saved: they're worked out again next time.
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

    public openExport(playlist: PlaylistModel, tracks: TrackModel[]): void {
        this.exporting = { playlist, trackCount: tracks.length };
    }

    public async pickedPlaylistFileAsync(input: HTMLInputElement): Promise<void> {
        const file = input.files?.[0];
        // Lets the same file be picked again later.
        input.value = '';
        if (!file) return;
        try {
            const text = await file.text();
            // A .csv is a Spotify (or other streaming app) export: matched like a Spotify link.
            if (isCsvFile(file.name)) {
                this.spotifyImport = { csv: parseSpotifyCsv(text, file.name) };
                return;
            }
            this.importing = this.playlistTransfer.preview(text, file.name, this.library.tracks, this.playlistService.playlistsParentFolderPath);
        } catch (e) {
            this.showToast(e instanceof Error ? e.message : "Couldn't read that file");
        }
    }

    public async onPlaylistImportedAsync(name: string): Promise<void> {
        const preview = this.importing;
        this.importing = undefined;
        this.justImported = name;
        await this.loadPlaylistsAsync();
        if (preview == undefined || preview.smartPlaylistXml != undefined) {
            this.showToast(`Imported "${name}"`);
        } else {
            this.showToast(`Imported "${name}" · ${preview.found.length} of ${preview.total} songs`);
        }
    }

    // ---- Spotify playlists ----

    public openSpotifyImport(link: string = ''): void {
        this.addPlaylistOpen = false;
        this.spotifyImport = { link };
    }

    /** A link shared to Dopamine from Spotify opens the Spotify import on Library. */
    private async takeSharedLinkAsync(): Promise<void> {
        let text = '';
        try {
            text = (await DopamineNative.getSharedText()).text ?? '';
        } catch {
            return;
        }
        if (!text) return;
        this.zone.run(() => {
            const link = spotifyPlaylistId(text) ? text : spotifyShortLink(text);
            if (!link) {
                this.showToast('Dopamine can open Spotify playlist links');
                return;
            }
            this.selectTab('library');
            this.selectLibraryTab('playlists');
            this.spotifyImport = { link };
            this.cd.markForCheck();
        });
    }

    public async onSpotifyImportedAsync(e: { name: string; found: number; total: number }): Promise<void> {
        this.spotifyImport = undefined;
        this.justImported = e.name;
        await this.loadPlaylistsAsync();
        this.showToast(`Imported "${e.name}" · ${e.found} of ${e.total} songs`);
    }

    public async syncSpotifyAsync(playlist: PlaylistModel): Promise<void> {
        if (this.spotify.isSyncing(playlist.path)) return;
        try {
            const result = await this.spotify.syncAsync(playlist.path, this.library.tracks);
            this.zone.run(() => {
                this.spotifySync = { path: playlist.path, result };
                this.spotifyMissingMemo = undefined;
            });
            if (result.changed) await this.refreshPlaylistViewAsync();
        } catch (e) {
            this.zone.run(() => this.showToast(e instanceof Error ? e.message : "Couldn't sync with Spotify"));
        }
    }

    public setSpotifyAutoSync(on: boolean): void {
        if (this.spotifySync) this.spotify.setAutoSync(this.spotifySync.path, on);
    }

    public get onlineWifiOnly(): boolean {
        return this.settingsStore.onlineWifiOnly;
    }

    /** Spotify playlists set to sync by themselves, once a day. */
    private async autoSyncSpotifyAsync(): Promise<void> {
        if (this.indexingService.isIndexingCollection) return;
        const changed = await this.spotify.autoSyncDueAsync(this.library.tracks);
        if (changed > 0) await this.zone.run(() => this.refreshPlaylistViewAsync());
    }

    /** "Checked today, 09:41" for a linked playlist. */
    public spotifyCheckedLabel(path: string): string {
        const link = this.spotify.linkFor(path);
        if (!link) return '';
        const d = new Date(link.syncedAt);
        const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
        const today = new Date();
        const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
        const day =
            d.toDateString() === today.toDateString()
                ? 'today'
                : d.toDateString() === yesterday.toDateString()
                  ? 'yesterday'
                  : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
        return `Checked ${day}, ${time}${link.autoSync ? ' · syncs daily' : ''}`;
    }

    /**
     * Spotify songs of a linked playlist that aren't on the phone, shaped like trending songs so
     * they get covers and 30-second previews the same way.
     */
    public spotifyMissing(path: string): ChartSong[] {
        const link = this.spotify.linkFor(path);
        if (!link) return [];
        const key = `${path}|${link.syncedAt}|${this.library.version}`;
        if (this.spotifyMissingMemo?.key !== key) {
            const matches = this.spotify.match({ id: link.id, name: link.name, owner: link.owner, tracks: link.tracks }, this.library.tracks);
            const tracks: ChartSong[] = matches
                .filter((m) => m.status === 'missing')
                .map((m, i) => ({ rank: i + 1, title: m.track.title, artist: m.track.artist, move: 'none' }));
            this.spotifyMissingMemo = { key, tracks };
            // Covers and previews, looked up once and saved on the phone.
            if (tracks.length > 0) void this.trendingPreviews.lookupAsync(tracks, this.trendingService.region);
        }
        return this.spotifyMissingMemo.tracks;
    }

    public playlistSubOf = (p: PlaylistModel): string => this.playlistSub(p);

    /** "Playlist · 12 songs" under each playlist in Library. */
    public playlistSub(p: PlaylistModel): string {
        if (p.name === this.justImported) return 'Just imported';
        const kind = p.isSmartPlaylist ? 'Smart playlist' : 'Playlist';
        const count = this.playlistCounts.get(p.path);
        return count == undefined ? (p.isSmartPlaylist ? 'Smart playlist, fills itself' : 'Playlist') : `${kind} · ${this.trackCountLabel(count)}`;
    }

    public missingSummary(missing: ChartSong[]): string {
        if (missing.length === 1) return missing[0].title;
        if (missing.length === 2) return `${missing[0].title} and ${missing[1].title}`;
        return `${missing[0].title}, ${missing[1].title} and ${missing.length - 2} more`;
    }

    public onAddedToPlaylists(result: { added: string[]; removed: string[] }): void {
        this.addToPlaylistTracks = undefined;
        const { added, removed } = result;
        const list = (verb: string, names: string[]): string => (names.length === 1 ? `${verb} ${names[0]}` : `${verb} ${names.length} playlists`);
        const parts = [added.length > 0 ? list('Added to', added) : '', removed.length > 0 ? list('Removed from', removed) : ''].filter((x) => x);
        if (parts.length > 0) this.showToast(parts.join(', '));
        void this.loadPlaylistsAsync();
    }

    public trackByKey = (_: number, a: AlbumModel): string => a.albumKey;
    public trackRow = (_: number, row: AlbumModel[]): string => row.map((a) => a.albumKey).join('|');
    public trackArtistName = (_: number, a: MobileArtist): string => a.name;
    public trackGenre = (_: number, g: GenreModel): string => g.name;

    /** The library's tab row scrolls; keeps the open tab in the middle of it. */
    @ViewChild('libraryTabBar') private set libraryTabBar(bar: ElementRef<HTMLElement> | undefined) {
        // Set each time the library is drawn again, which starts with the row scrolled to the left.
        if (bar && bar !== this.tabBar) this.centerLibraryTab(bar.nativeElement, 'instant');
        this.tabBar = bar;
    }
    private tabBar?: ElementRef<HTMLElement>;

    private centerLibraryTab(bar: HTMLElement, behavior: ScrollBehavior): void {
        const tab = bar.querySelectorAll<HTMLElement>('.m-tabs__tab')[this.libraryTabs.indexOf(this.libraryTab)];
        if (tab) bar.scrollTo({ left: tab.offsetLeft + tab.offsetWidth / 2 - bar.clientWidth / 2 + 16, behavior });
    }

    public selectLibraryTab(t: LibraryTab): void {
        this.libraryTab = t;
        if (this.tabBar) this.centerLibraryTab(this.tabBar.nativeElement, 'smooth');
        // Covers may have been missing on start-up (library still loading); pick them up now.
        if (t === 'playlists') void this.loadPlaylistCoversAsync(this.playlists);
        if (t === 'albums') this.layoutAlbums();
        this.sortMenuOpen = false;
        this.visitedTabs.add(t);
    }

    public get albumRows(): AlbumModel[][] {
        const across = this.albumColumns;
        return this.cached(`albumRows ${across}`, () => {
            const albums = this.library.albums;
            const rows: AlbumModel[][] = [];
            for (let i = 0; i < albums.length; i += across) rows.push(albums.slice(i, i + across));
            return rows;
        });
    }
}
