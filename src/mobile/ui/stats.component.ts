import { Component, EventEmitter, Input, NgZone, OnDestroy, OnInit, Output } from '@angular/core';
import { Subscription } from 'rxjs';
import { PlayHistoryService } from '../../app/services/play-history/play-history.service';
import {
    AlbumStat,
    albumsCsv,
    ArtistStat,
    artistsCsv,
    formatPlaytime,
    GenreStat,
    NO_EXTRAS,
    genresCsv,
    SongStat,
    songsCsv,
    sortStats,
    StatsExtras,
    StatsPeriod,
    StatsReport,
    StatsSort,
} from '../../app/services/play-history/play-stats';
import { TrackModel } from '../../app/services/track/track-model';
import { DopamineNative } from '../native';
import { slidePages } from './page-slide';
import { MobileAlbumArtComponent } from './album-art.component';
import { MobileLibraryService } from './mobile-library.service';
import { genreIconStyle } from './genre-icons';
import { topOf } from './genre-tree';
import { GenreTreeService } from './genre-tree.service';
import { EqualizerComponent } from './equalizer.component';
import { IconComponent } from './icon.component';
import { EMPTY_REPORT, periodFileLabel, periodName, playsText, TOP, withGenreTree } from './stats-figures';
import { MobileStatsListComponent, StatsRow } from './stats-list.component';
import { StatsMediaService } from './stats-media.service';
import { StatsPictureService } from './stats-picture.service';
import { MobileStatsSummaryComponent, StatsPicks } from './stats-summary.component';

type Screen = 'summary' | 'details';
type ListTab = 'artists' | 'albums' | 'songs' | 'genres';
type Drill = { kind: 'artist'; artist: ArtistStat } | { kind: 'album'; album: AlbumStat };

/**
 * Listening stats: a summary card in the style of a year-in-review (top artist photo, top 5
 * artists and songs, minutes listened, top genre), and ranked lists of artists, albums, songs
 * and genres by listening time and plays, which open into each artist or album. The skip ratio is
 * shown only as one overall figure for the period.
 */
@Component({
    selector: 'app-mobile-stats',
    standalone: true,
    imports: [EqualizerComponent, IconComponent, MobileAlbumArtComponent, MobileStatsListComponent, MobileStatsSummaryComponent],
    providers: [StatsMediaService, StatsPictureService],
    template: `
        <div class="m-stats">
            <div class="m-seg s-views" role="group" aria-label="View">
                <span class="m-seg__pill" [style.transform]="screen === 'summary' ? 'none' : 'translateX(100%)'"></span>
                <button [class.is-on]="screen === 'summary'" [attr.aria-pressed]="screen === 'summary'" (click)="setScreen('summary')">
                    Summary
                </button>
                <button [class.is-on]="screen === 'details'" [attr.aria-pressed]="screen === 'details'" (click)="setScreen('details')">
                    Top lists
                </button>
            </div>
            <!-- Sits in the title row, to the right of "Your stats": the period and share/export. -->
            <div class="s-top">
                <button class="s-period" aria-haspopup="menu" [attr.aria-expanded]="periodMenuOpen" (click)="togglePeriodMenu()">
                    {{ periodName(period) }} <i icon="down"></i>
                </button>
                @if (screen === 'summary') {
                    <button
                        class="m-iconbtn"
                        aria-label="Share or save"
                        [disabled]="makingImage"
                        (click)="exportMenuOpen = !exportMenuOpen"
                    >
                        @if (makingImage) {
                            <i icon="spinner" class="m-spin"></i>
                        } @else {
                            <svg class="s-share-icon" viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M12 15V4M8 8l4-4 4 4" />
                                <path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" />
                            </svg>
                        }
                    </button>
                } @else {
                    <button class="m-iconbtn" aria-label="Export to CSV" (click)="exportAsync()"><i icon="file-export"></i></button>
                }
            </div>
            @if (exportMenuOpen) {
                <div class="m-menu-backdrop s-backdrop" (click)="exportMenuOpen = false"></div>
                <div class="m-menu s-export-menu">
                    <button class="m-menu__item" [disabled]="!hasSummary" (click)="shareImageAsync()">
                        Share image
                        <svg class="s-share-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 15V4M8 8l4-4 4 4" />
                            <path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" />
                        </svg>
                    </button>
                    <button class="m-menu__item" [disabled]="!hasSummary" (click)="saveImageAsync()">
                        Save image to Pictures <i icon="image"></i>
                    </button>
                    <button class="m-menu__item" (click)="exportMenuOpen = false; exportAsync()">
                        Export songs as CSV <i icon="file-export"></i>
                    </button>
                </div>
            }
            @if (periodMenuOpen) {
                <div class="m-menu-backdrop s-backdrop" (click)="periodMenuOpen = false"></div>
                <div class="m-menu s-period-menu">
                    @for (p of periods; track p) {
                        <button class="m-menu__item" [class.is-on]="period === p" (click)="setPeriod(p)">
                            {{ periodName(p) }}
                            @if (period === p) {
                                <i icon="check"></i>
                            }
                        </button>
                    }
                </div>
            }

            <div class="m-scroll">
                @if (screen === 'summary') {
                    @if (recapYear; as year) {
                        <button class="s-recap" (click)="openRecap.emit(year)">
                            <span class="s-recap__pic"><app-mobile-equalizer [rows]="6" [columns]="4"></app-mobile-equalizer></span>
                            <span class="s-recap__text">
                                <b>Your {{ year }} recap</b>
                                <span>Watch the story of your year</span>
                            </span>
                            <i icon="right" aria-hidden="true"></i>
                        </button>
                    }
                    @if (report.plays === 0 && report.playtimeMs === 0) {
                        <div class="m-empty">{{ emptyText }}</div>
                    } @else {
                        <app-mobile-stats-summary
                            [report]="report"
                            [extras]="extras"
                            [period]="period"
                            [picked]="picked"
                            [libraryVersion]="library.version"
                            (openList)="openList($event)"
                            (openArtist)="openArtist($event)"
                            (play)="playSongs($event.songs, $event.index)"
                        ></app-mobile-stats-summary>
                    }
                } @else if (drill) {
                    <button class="s-back" (click)="closeDrill()"><i icon="back"></i> {{ tab }}</button>
                    <div class="s-hero">
                        <div class="s-hero__art" [class.is-round]="drill.kind === 'artist'">
                            @if (drill.kind === 'artist' && media.photos.get(drill.artist.key)) {
                                <img [src]="media.photos.get(drill.artist.key)" alt="" />
                            } @else {
                                <app-mobile-album-art
                                    [track]="media.trackFor(drillTotals.path)"
                                    [label]="drillTitle"
                                    [size]="400"
                                ></app-mobile-album-art>
                            }
                        </div>
                        <div class="s-hero__text">
                            <div class="s-hero__title">{{ drillTitle }}</div>
                            @if (drill.kind === 'album') {
                                <div class="s-hero__sub">{{ drill.album.artist }}</div>
                            }
                        </div>
                    </div>
                    <div class="s-tiles s-tiles--3">
                        <div>
                            <b>{{ fmtTime(drillTotals.playtimeMs) }}</b><span>listened</span>
                        </div>
                        <div>
                            <b>{{ drillTotals.plays }}</b><span>plays</span>
                        </div>
                        <div>
                            <b>{{ drillTotals.songs }}</b><span>songs</span>
                        </div>
                    </div>
                    @if (drillAlbumRows.length > 0) {
                        <h3 class="s-h">Albums</h3>
                        <app-mobile-stats-list [rows]="drillAlbumRows"></app-mobile-stats-list>
                    }
                    <h3 class="s-h">Songs</h3>
                    <app-mobile-stats-list [rows]="drillSongRows"></app-mobile-stats-list>
                } @else {
                    <div class="m-tabs m-tabs--fit" role="group" aria-label="List">
                        <div class="m-tabs__row">
                            @for (k of kinds; track k) {
                                <button class="m-tabs__tab" [class.is-on]="tab === k" [attr.aria-pressed]="tab === k" (click)="setTab(k)">
                                    {{ k }}
                                </button>
                            }
                            <span
                                class="m-tabs__line"
                                [style.width.%]="25"
                                [style.transform]="'translateX(' + kinds.indexOf(tab) * 100 + '%)'"
                            ></span>
                        </div>
                    </div>
                    @if (rows.length === 0) {
                        <div class="m-empty">{{ emptyText }}</div>
                    } @else {
                        <app-mobile-stats-list
                            [rows]="shownRows"
                            [ranked]="tab !== 'genres'"
                            [sort]="sort"
                            (sortChange)="setSort($event)"
                        ></app-mobile-stats-list>
                        @if (rows.length > top) {
                            <button class="s-more" (click)="toggleShowAll()">
                                {{ showAll ? 'Show top ' + top : 'Show all ' + rows.length }}
                                <i [icon]="showAll ? 'up' : 'down'"></i>
                            </button>
                        }
                    }
                }
                <button class="s-how" (click)="showHow = !showHow">
                    How listening is counted <i [icon]="showHow ? 'up' : 'down'"></i>
                </button>
                <div class="m-footnote" [hidden]="!showHow">
                    Listening time counts the time a song actually played.
                    @if (logStartText) {
                        Plays before {{ logStartText }} count as one full song length each.
                    }
                    Skip ratio (overall, for the period): listens under 30 seconds don't count. A listen counts as heard when the song ends,
                    when you've heard 70% of it, or when you move on in its last 20 seconds; anything else is a skip.
                    @if (logStartText) {
                        Skip ratios start from {{ logStartText }}.
                    }
                    A song counts as played after a minute of listening; songs shorter than a minute count when played start to end.
                    Compilation songs count toward the song's own artist. In the Genres list a song counts in each of its
                    genres and in the ones they are part of, so Metal includes Nu Metal. In the Summary it counts only in its first genre, so the percentages add up. Listens older than about 12 months are shown as totals per calendar year. Every single listen is still kept, and is part of your
                    backups.
                </div>
                <div class="m-list-spacer"></div>
            </div>
        </div>
    `,
    styles: [
        `
            .s-recap {
                display: flex;
                align-items: center;
                gap: 14px;
                width: calc(100% - 32px);
                min-height: 76px;
                margin: 4px 16px 8px;
                padding: 12px 14px 12px 12px;
                border-radius: 20px;
                background: var(--m-card);
                text-align: left;
            }
            .s-recap:active {
                background: var(--m-card-hi);
            }
            .s-recap__pic {
                flex: none;
                width: 52px;
                height: 52px;
                padding: 9px 5px;
                border-radius: 12px;
                background: var(--m-bg);
            }
            .s-recap__pic app-mobile-equalizer {
                height: 100%;
                --eq-col-gap: 3px;
                --eq-gap: 2px;
                --eq-round: 1px;
                --eq-off: var(--m-card);
            }
            .s-recap__text {
                flex: 1;
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
                font-size: 14px;
                color: var(--m-text2);
            }
            .s-recap__text b {
                font-size: 17px;
                font-weight: 600;
                color: var(--m-text);
            }
            .s-recap i {
                font-size: 22px;
                color: var(--m-text2);
            }
            .s-top {
                position: absolute;
                top: -48px;
                right: 8px;
                display: flex;
                align-items: center;
            }
            .s-period {
                display: flex;
                align-items: center;
                gap: 4px;
                min-height: 48px;
                padding: 0 8px;
                font-size: 14px;
                font-weight: 500;
                white-space: nowrap;
                color: var(--m-accent-text);
            }
            /* Also covers the title row above, so a tap there closes the menu. */
            .s-backdrop {
                top: -56px;
            }
            .m-menu.s-period-menu {
                top: -4px;
                left: auto;
                right: 16px;
                min-width: 200px;
                max-height: 340px;
                overflow-y: auto;
            }
            .m-menu.s-export-menu {
                top: -4px;
                left: auto;
                right: 12px;
                min-width: 230px;
            }
            .s-share-icon {
                width: 22px;
                height: 22px;
                fill: none;
                stroke: currentColor;
                stroke-width: 2;
                stroke-linecap: round;
                stroke-linejoin: round;
            }
            .m-menu__item .s-share-icon {
                width: 17px;
                height: 17px;
            }
            .m-menu__item:disabled {
                opacity: 0.45;
            }

            .s-tiles {
                display: grid;
                grid-template-columns: repeat(4, 1fr);
                gap: 8px;
                margin: 14px 16px 0;
            }
            .s-tiles--3 {
                grid-template-columns: repeat(3, 1fr);
            }
            .s-tiles div {
                display: flex;
                flex-direction: column;
                align-items: center;
                padding: 12px 4px;
                border-radius: 20px;
                background: var(--m-card);
                min-width: 0;
            }
            .s-tiles b {
                font-size: 16px;
                font-weight: 600;
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }
            .s-tiles span {
                font-size: 12px;
                color: var(--m-text2);
            }

            /* Summary / Top lists, and the kind of list: pills like the library's */
            .s-how {
                display: flex;
                align-items: center;
                gap: 6px;
                margin: 18px 16px 0;
                font-size: 14px;
                color: var(--m-text2);
            }

            .s-more {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 4px;
                width: calc(100% - 32px);
                margin: 6px 16px 0;
                min-height: 48px;
                border-radius: 999px;
                background: var(--m-card);
                color: var(--m-text2);
                font-size: 14px;
            }

            /* Artist / album page */
            .s-back {
                display: flex;
                align-items: center;
                gap: 6px;
                min-height: 48px;
                padding: 0 16px;
                text-transform: capitalize;
                color: var(--m-accent-text);
            }
            .s-hero {
                display: flex;
                align-items: center;
                gap: 16px;
                padding: 4px 16px 0;
            }
            .s-hero__art {
                flex: none;
                width: 112px;
                height: 112px;
                border-radius: 12px;
                overflow: hidden;
                background: var(--m-card);
                box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3);
            }
            .s-hero__art.is-round {
                border-radius: 50%;
            }
            .s-hero__art img,
            .s-hero__art app-mobile-album-art {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: cover;
            }
            .s-hero__text {
                min-width: 0;
            }
            .s-hero__title {
                font-size: var(--m-fs-24);
                font-weight: 600;
                line-height: 1.15;
                overflow-wrap: anywhere;
            }
            .s-hero__sub {
                margin-top: 4px;
                color: var(--m-text2);
            }
            .s-h {
                margin: 20px 16px 4px;
                font-size: var(--m-fs-20);
                font-weight: 600;
            }
        `,
    ],
})
export class MobileStatsComponent implements OnInit, OnDestroy {
    /** The year whose recap can be opened, if there is one. */
    @Input() public recapYear?: number;
    @Output() public openRecap: EventEmitter<number> = new EventEmitter();
    @Output() public toast: EventEmitter<string> = new EventEmitter();
    /** Play these songs, starting at `index`. */
    @Output() public play: EventEmitter<{ tracks: TrackModel[]; index: number }> = new EventEmitter();

    public readonly top: number = TOP;
    public screen: Screen = 'summary';
    public tab: ListTab = 'artists';
    public sort: StatsSort = 'playtime';
    public showAll: boolean = false;
    public drill?: Drill;
    public period: StatsPeriod = 'all';
    public years: number[] = [];
    public periodMenuOpen: boolean = false;
    public exportMenuOpen: boolean = false;
    public makingImage: boolean = false;

    public report: StatsReport = EMPTY_REPORT;
    public extras: StatsExtras = NO_EXTRAS;
    public picked: StatsPicks = {};
    public logStartText: string = '';

    public rows: StatsRow[] = [];
    /** The first few of them, or all once asked for. */
    public shownRows: StatsRow[] = [];
    public drillAlbumRows: StatsRow[] = [];
    public drillSongRows: StatsRow[] = [];
    public drillTitle: string = '';
    public drillTotals: { playtimeMs: number; plays: number; songs: number; path: string } = {
        playtimeMs: 0,
        plays: 0,
        songs: 0,
        path: '',
    };
    private subscription?: Subscription;

    public constructor(
        private history: PlayHistoryService,
        public library: MobileLibraryService,
        public media: StatsMediaService,
        private picture: StatsPictureService,
        private genres: GenreTreeService,
        private zone: NgZone,
    ) {}

    public readonly fmtTime = formatPlaytime;
    public readonly periodName = periodName;

    public get emptyText(): string {
        return this.period === 'all'
            ? 'Nothing played yet. Your stats show up here once you have listened to some music.'
            : 'Nothing played in this period.';
    }

    public showHow = false;

    public readonly kinds: ListTab[] = ['artists', 'albums', 'songs', 'genres'];

    /** What the period menu offers. */
    public get periods(): StatsPeriod[] {
        return ['week', 'month', 'year', ...this.years, 'all'];
    }

    /** True when the summary card has something on it. */
    public get hasSummary(): boolean {
        return this.report.plays > 0 || this.report.playtimeMs > 0;
    }

    public ngOnInit(): void {
        this.load();
        this.subscription = this.history.changed$.subscribe(() => this.load());
    }

    public ngOnDestroy(): void {
        this.subscription?.unsubscribe();
    }

    /** Android back: closes the artist/album page, then the lists. False when there's nothing to close. */
    public back(): boolean {
        if (this.exportMenuOpen) {
            this.exportMenuOpen = false;
            return true;
        }
        if (this.periodMenuOpen) {
            this.periodMenuOpen = false;
            return true;
        }
        if (this.screen === 'details' && this.drill) {
            this.closeDrill();
            return true;
        }
        if (this.screen === 'details') {
            this.setScreen('summary');
            return true;
        }
        return false;
    }

    public togglePeriodMenu(): void {
        // Only years that actually have plays are offered.
        this.years = this.history.getYearsWithPlays();
        this.periodMenuOpen = !this.periodMenuOpen;
    }

    public setScreen(screen: Screen): void {
        this.screen = screen;
        this.drill = undefined;
        this.rebuild();
    }

    public setPeriod(p: StatsPeriod): void {
        this.periodMenuOpen = false;
        this.period = p;
        this.picked = {};
        this.load();
    }

    public setTab(tab: ListTab): void {
        this.tab = tab;
        this.showAll = false;
        this.rebuild();
    }

    public setSort(sort: StatsSort): void {
        this.sort = sort;
        this.rebuild();
    }

    public toggleShowAll(): void {
        this.showAll = !this.showAll;
        this.showRows();
    }

    public openList(tab: ListTab): void {
        this.screen = 'details';
        this.drill = undefined;
        this.setTab(tab);
    }

    public openArtist(artist: ArtistStat): void {
        slidePages(this.zone, 'open');
        this.screen = 'details';
        if (this.tab === 'genres') this.tab = 'artists';
        this.drill = { kind: 'artist', artist };
        this.rebuild();
    }

    public openAlbum(album: AlbumStat): void {
        slidePages(this.zone, 'open');
        this.screen = 'details';
        if (this.tab === 'genres') this.tab = 'albums';
        this.drill = { kind: 'album', album };
        this.rebuild();
    }

    public closeDrill(): void {
        slidePages(this.zone, 'back');
        this.drill = undefined;
        this.rebuild();
    }

    /** Plays the listed songs that are still in the library, starting with the tapped one. */
    public playSongs(songs: SongStat[], index: number): void {
        const tapped = this.media.trackFor(songs[index]?.path);
        if (!tapped) {
            this.toast.emit('This song is no longer in your library');
            return;
        }
        const tracks = songs.map((s) => this.media.trackFor(s.path)).filter((t): t is TrackModel => t != undefined);
        this.play.emit({ tracks, index: tracks.indexOf(tapped) });
    }

    private load(): void {
        try {
            this.report = withGenreTree(this.history.getReport(this.period), this.genres.tree);
            this.extras = this.history.getExtras(this.period, this.report);
            const start = this.history.getListenLogStart();
            this.logStartText = start
                ? new Date(start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
                : '';
        } catch {
            this.report = EMPTY_REPORT;
            this.extras = NO_EXTRAS;
            this.logStartText = '';
        }
        // Keep an open artist or album page, with its new numbers.
        if (this.drill?.kind === 'artist') {
            const key = this.drill.artist.key;
            const artist = this.report.artists.find((a) => a.key === key);
            this.drill = artist ? { kind: 'artist', artist } : undefined;
        } else if (this.drill?.kind === 'album') {
            const key = this.drill.album.key;
            const album = this.report.albums.find((a) => a.key === key);
            this.drill = album ? { kind: 'album', album } : undefined;
        }
        this.rebuild();
    }

    private rebuild(): void {
        if (this.screen !== 'details') return;
        if (this.drill) {
            this.buildDrill(this.drill);
            return;
        }
        const r = this.report;
        switch (this.tab) {
            case 'artists':
                this.rows = sortStats(r.artists, this.sort, (a) => a.artist).map((a, i) => this.artistRow(a, i));
                break;
            case 'albums':
                this.rows = sortStats(r.albums, this.sort, (a) => a.album).map((a, i) => this.albumRow(a, i));
                break;
            case 'songs': {
                const songs = sortStats(r.songs, this.sort, (s) => s.song);
                this.rows = songs.map((s, i) => this.songRow(songs, i));
                break;
            }
            case 'genres':
                this.rows = r.genres.map((g, i) => this.genreRow(g, i));
                break;
        }
        this.showRows();
    }

    private showRows(): void {
        this.shownRows = this.showAll ? this.rows : this.rows.slice(0, TOP);
        this.requestPhotos(this.shownRows);
    }

    private buildDrill(drill: Drill): void {
        const r = this.report;
        if (drill.kind === 'artist') {
            const a = drill.artist;
            this.drillTitle = a.artist;
            this.drillTotals = { playtimeMs: a.playtimeMs, plays: a.plays, songs: a.songs, path: a.path };
            const songs = sortStats(
                r.songs.filter((s) => s.artistKey === a.key),
                this.sort,
                (s) => s.song,
            );
            const albumKeys = new Set(songs.map((s) => s.albumKey));
            this.drillAlbumRows = sortStats(
                r.albums.filter((x) => albumKeys.has(x.key)),
                this.sort,
                (x) => x.album,
            ).map((x, i) => this.albumRow(x, i));
            this.drillSongRows = songs.map((_, i) => this.songRow(songs, i));
            this.media.requestPhoto(a.key, a.artist);
        } else {
            const al = drill.album;
            this.drillTitle = al.album;
            this.drillTotals = { playtimeMs: al.playtimeMs, plays: al.plays, songs: al.songs, path: al.path };
            this.drillAlbumRows = [];
            const songs = sortStats(
                r.songs.filter((s) => s.albumKey === al.key),
                this.sort,
                (s) => s.song,
            );
            this.drillSongRows = songs.map((_, i) => this.songRow(songs, i));
        }
    }

    private artistRow(a: ArtistStat, i: number): StatsRow {
        return {
            id: 'ar:' + a.key,
            rank: i + 1,
            title: a.artist,
            sub: a.songs === 1 ? '1 song' : `${a.songs} songs`,
            time: formatPlaytime(a.playtimeMs),
            meta: playsText(a.plays),
            track: this.media.trackFor(a.path),
            artLabel: a.artist,
            photoFor: a.key,
            round: true,
            open: () => this.openArtist(a),
        };
    }

    private albumRow(a: AlbumStat, i: number): StatsRow {
        return {
            id: 'al:' + a.key,
            rank: i + 1,
            title: a.album,
            sub: a.artist,
            time: formatPlaytime(a.playtimeMs),
            meta: playsText(a.plays),
            track: this.media.trackFor(a.path),
            artLabel: a.album,
            round: false,
            open: () => this.openAlbum(a),
        };
    }

    private songRow(songs: SongStat[], i: number): StatsRow {
        const s = songs[i];
        return {
            id: 's:' + s.path,
            rank: i + 1,
            title: s.song,
            sub: s.artist,
            time: formatPlaytime(s.playtimeMs),
            meta: playsText(s.plays),
            track: this.media.trackFor(s.path),
            artLabel: s.album,
            round: false,
            open: () => this.playSongs(songs, i),
        };
    }

    private genreRow(g: GenreStat, i: number): StatsRow {
        const node = this.genres.tree.find(g.genre);
        return {
            id: 'g:' + g.genre,
            rank: i + 1,
            title: g.genre,
            sub: node?.up ? `in ${topOf(node).name}` : '',
            time: formatPlaytime(g.playtimeMs),
            meta: playsText(g.plays),
            artLabel: '',
            iconStyle: node ? this.genres.style(node) : genreIconStyle(g.genre),
            round: false,
            open: () => undefined,
        };
    }

    /** Looks up photos for the artists on screen (a handful at a time, only when shown). */
    private requestPhotos(rows: StatsRow[]): void {
        for (const r of rows) {
            if (r.photoFor) void this.media.requestPhoto(r.photoFor, r.title);
        }
    }

    /** Opens the phone's share sheet with the summary card as a picture. */
    public async shareImageAsync(): Promise<void> {
        const png = await this.makeImageAsync();
        if (!png) return;
        try {
            await DopamineNative.shareFile({
                fileName: this.imageFileName(),
                mimeType: 'image/png',
                base64: png,
                title: 'Share your stats',
            });
        } catch {
            this.toast.emit("Couldn't share the picture");
        }
    }

    /** Saves the summary card as a picture in Pictures/Dopamine. */
    public async saveImageAsync(): Promise<void> {
        const png = await this.makeImageAsync();
        if (!png) return;
        try {
            await DopamineNative.saveToDownloads({
                fileName: this.imageFileName(),
                mimeType: 'image/png',
                base64: png,
                collection: 'pictures',
            });
            this.toast.emit('Saved to Pictures/Dopamine');
        } catch {
            this.toast.emit("Couldn't save the picture");
        }
    }

    private imageFileName(): string {
        const date = new Date().toISOString().substring(0, 10);
        return `Dopamine stats - ${periodFileLabel(this.period)} - ${date}.png`;
    }

    private async makeImageAsync(): Promise<string | undefined> {
        this.exportMenuOpen = false;
        if (!this.hasSummary || this.makingImage) return undefined;
        this.makingImage = true;
        try {
            return await this.picture.makePngAsync(this.report, this.extras, this.period);
        } catch {
            this.toast.emit("Couldn't make the picture");
            return undefined;
        } finally {
            this.makingImage = false;
        }
    }

    public async exportAsync(): Promise<void> {
        const date = new Date().toISOString().substring(0, 10);
        const r = this.report;
        const what: ListTab = this.screen === 'details' ? this.tab : 'songs';
        const fileName = `Dopamine top ${what} - ${periodFileLabel(this.period)} - ${date}.csv`;
        const text =
            what === 'artists'
                ? artistsCsv(r.artists)
                : what === 'albums'
                  ? albumsCsv(r.albums)
                  : what === 'genres'
                    ? genresCsv(r.genres)
                    : songsCsv(r.songs);
        try {
            await DopamineNative.saveToDownloads({ fileName, mimeType: 'text/csv', text });
            this.toast.emit('Saved to Downloads/Dopamine');
        } catch {
            this.toast.emit("Couldn't save the file");
        }
    }
}
