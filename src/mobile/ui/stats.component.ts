import { NgTemplateOutlet } from '@angular/common';
import { Component, EventEmitter, OnDestroy, OnInit, Output } from '@angular/core';
import { Subscription } from 'rxjs';
import { CapacitorHttp } from '@capacitor/core';
import { Constants } from '../../app/common/application/constants';
import { toFileUrl } from '../../app/common/utils/file-url';
import { MetadataService } from '../../app/services/metadata/metadata.service';
import { PlayHistoryService } from '../../app/services/play-history/play-history.service';
import {
    AlbumStat,
    albumsCsv,
    ArtistStat,
    artistsCsv,
    formatPlaytime,
    formatSkipRatio,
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
import { MobileAlbumArtComponent } from './album-art.component';
import { ArtistPhotoService } from './artist-photo.service';
import { MobileLibraryService } from './mobile-library.service';
import { loadImageAsync, renderSummaryPngAsync } from './summary-image';
import { genreIcon, genreIconStyle } from './genre-icons';
import { imageMainColorAsync, tileBackground, tileBackgroundHex } from './art-colors';

type Screen = 'summary' | 'details';
type ListTab = 'artists' | 'albums' | 'songs' | 'genres';
type Drill = { kind: 'artist'; artist: ArtistStat } | { kind: 'album'; album: AlbumStat };

/** One line in a ranked list, whatever it lists. */
interface Row {
    id: string;
    rank: number;
    title: string;
    sub: string;
    time: string;
    meta: string;
    track?: TrackModel;
    artLabel: string;
    /** Artist rows: the name to show a photo for. */
    photoFor?: string;
    /** Genre rows: background style that draws the genre icon. */
    iconStyle?: Record<string, string>;
    round: boolean;
    open: () => void;
}

const TOP = 5;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_NAMES = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
const WEEKDAY_DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Tallest bar of the weekday chart, in px. */
const WEEK_BAR_PX = 100;

interface WeekChart {
    days: Array<{ name: string; ms: number; value: string; px: number; top: boolean }>;
    max: number;
    note: string;
    label: string;
}
/** Top artist tile while its photo (and the photo's color) is still loading. */
const PENDING_TILE = 'var(--m-card-hi)';
/** Tile backgrounds already read from photos, by photo url ('' = couldn't read). */
const tileCache = new Map<string, string>();
const EMPTY: StatsReport = { songs: [], albums: [], artists: [], genres: [], playtimeMs: 0, plays: 0 };

/**
 * Listening stats: a summary card in the style of a year-in-review (top artist photo, top 5
 * artists and songs, minutes listened, top genre), and ranked lists of artists, albums, songs
 * and genres by listening time and plays, which open into each artist or album. The skip ratio is
 * shown only as one overall figure for the period.
 */
@Component({
    selector: 'app-mobile-stats',
    standalone: true,
    imports: [MobileAlbumArtComponent, NgTemplateOutlet],
    template: `
        <div class="m-stats">
            <div class="m-seg s-views" role="group" aria-label="View">
                <span class="m-seg__pill" [style.transform]="screen === 'summary' ? 'none' : 'translateX(100%)'"></span>
                <button [class.is-on]="screen === 'summary'" [attr.aria-pressed]="screen === 'summary'" (click)="setScreen('summary')">Summary</button>
                <button [class.is-on]="screen === 'details'" [attr.aria-pressed]="screen === 'details'" (click)="setScreen('details')">Top lists</button>
            </div>
            <!-- Sits in the title row, to the right of "Your stats": the period and share/export. -->
            <div class="s-top">
                <button class="s-period" aria-haspopup="menu" [attr.aria-expanded]="periodMenuOpen" (click)="togglePeriodMenu()">
                    {{ periodName(period) }} <i class="las la-angle-down"></i>
                </button>
                @if (screen === 'summary') {
                    <button
                        class="m-iconbtn"
                        aria-label="Share or save"
                        [disabled]="makingImage"
                        (click)="exportMenuOpen = !exportMenuOpen"
                    >
                        @if (makingImage) {
                            <i class="las la-spinner m-spin"></i>
                        } @else {
                            <svg class="s-share-icon" viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M12 15V4M8 8l4-4 4 4" />
                                <path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" />
                            </svg>
                        }
                    </button>
                } @else {
                    <button class="m-iconbtn" aria-label="Export to CSV" (click)="exportAsync()"><i class="las la-file-export"></i></button>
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
                        Save image to Pictures <i class="las la-image"></i>
                    </button>
                    <button class="m-menu__item" (click)="exportMenuOpen = false; exportAsync()">
                        Export songs as CSV <i class="las la-file-export"></i>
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
                                <i class="las la-check"></i>
                            }
                        </button>
                    }
                </div>
            }

            <div class="m-scroll">
                @if (screen === 'summary') {
                    @if (report.plays === 0 && report.playtimeMs === 0) {
                        <div class="m-empty">{{ emptyText }}</div>
                    } @else {
                        <!-- The shareable card is drawn separately (summary-image.ts); this is the on-screen summary. -->
                        <div class="s-sum">
                            <div class="s-kpis">
                                <div class="s-kpi s-kpi--sum">
                                    <button class="s-kpi__part" (click)="openList('songs')">
                                        <span class="s-kpi__label">Listened</span>
                                        <span class="s-kpi__big">{{ fmtTime(report.playtimeMs) }}</span>
                                        <span class="s-kpi__sub" [class.is-up]="change.up">{{ change.text }}</span>
                                    </button>
                                    <button class="s-kpi__part" (click)="openList('artists')">
                                        <span class="s-kpi__label">Artists</span>
                                        <span class="s-kpi__big">{{ report.artists.length.toLocaleString() }}</span>
                                        <span class="s-kpi__sub is-up">{{ newText(extras.newArtists) }}</span>
                                    </button>
                                    <button class="s-kpi__part" (click)="openList('songs')">
                                        <span class="s-kpi__label">Songs</span>
                                        <span class="s-kpi__big">{{ report.songs.length.toLocaleString() }}</span>
                                        <span class="s-kpi__sub is-up">{{ newText(extras.newSongs) }}</span>
                                    </button>
                                </div>
                                <button class="s-kpi s-kpi--pic" (click)="openList('genres')">
                                    <span class="s-kpi__top">
                                        <span class="s-kpi__label">Top genre</span>
                                        <i class="las la-angle-right s-kpi__chev" aria-hidden="true"></i>
                                    </span>
                                    <span class="s-kpi__body">
                                        <span class="s-kpi__name">{{ topGenre }}</span>
                                        <span class="s-kpi__sub">{{ genreShare }}</span>
                                    </span>
                                    @if (report.genres[0]) {
                                        <span class="s-kpi__pic" [style]="genreStyle(topGenre)"></span>
                                    } @else {
                                        <span class="s-kpi__pic"></span>
                                    }
                                </button>
                                <button class="s-kpi s-kpi--pic" (click)="topArtist && openArtist(topArtist)">
                                    <span class="s-kpi__top">
                                        <span class="s-kpi__label">Top artist</span>
                                        <i class="las la-angle-right s-kpi__chev" aria-hidden="true"></i>
                                    </span>
                                    <span class="s-kpi__body">
                                        <span class="s-kpi__name">{{ topArtist?.artist ?? '–' }}</span>
                                        <span class="s-kpi__sub">{{ topArtist ? fmtTime(topArtist.playtimeMs) : '' }}</span>
                                    </span>
                                    <span class="s-kpi__pic is-round">
                                        @if (topArtist) {
                                            @if (topArtistPhoto) {
                                                <img [src]="topArtistPhoto" alt="" (error)="topArtistPhoto = ''" />
                                            } @else {
                                                <app-mobile-album-art
                                                    [track]="trackFor(topArtist.path)"
                                                    [label]="topArtist.artist"
                                                    [size]="400"
                                                ></app-mobile-album-art>
                                            }
                                        }
                                    </span>
                                </button>
                                <button class="s-kpi s-kpi--pic" (click)="topSongs.length && playSongs(topSongs, 0)">
                                    <span class="s-kpi__top">
                                        <span class="s-kpi__label">Top song</span>
                                        <i class="las la-angle-right s-kpi__chev" aria-hidden="true"></i>
                                    </span>
                                    <span class="s-kpi__body">
                                        <span class="s-kpi__name">{{ topSongs[0]?.song ?? '–' }}</span>
                                        <span class="s-kpi__sub">
                                            @if (topSongs[0]; as s) {
                                                {{ s.artist }} · {{ s.plays }} {{ s.plays === 1 ? 'play' : 'plays' }}
                                            }
                                        </span>
                                    </span>
                                    <span class="s-kpi__pic is-cover">
                                        @if (topSongs[0]; as s) {
                                            <app-mobile-album-art [track]="trackFor(s.path)" [label]="s.album" [size]="400"></app-mobile-album-art>
                                        }
                                    </span>
                                </button>
                            </div>

                            @if (week.max > 0) {
                                <div class="s-card">
                                    <div class="s-card__h">
                                        <h3>{{ weekTitle }}</h3>
                                    </div>
                                    <div class="s-card__note">{{ week.note }}</div>
                                    <div class="s-week" role="img" [attr.aria-label]="week.label">
                                        @for (d of week.days; track d.name) {
                                            <div class="s-week__day" [class.is-top]="d.top">
                                                <span class="s-week__val">{{ d.top ? d.value : '' }}</span>
                                                <span class="s-week__bar" [style.height.px]="d.px"></span>
                                                <span class="s-week__name">{{ d.name }}</span>
                                            </div>
                                        }
                                    </div>
                                </div>
                            }

                            <div class="s-card">
                                <div class="s-card__h">
                                    <h3>Top artists</h3>
                                    <button class="s-card__all" (click)="openList('artists')">See all</button>
                                </div>
                                @for (a of topArtists; track a.key; let i = $index) {
                                    <button class="s-bar-row" (click)="openArtist(a)">
                                        <span class="s-bar-row__n">{{ i + 1 }}</span>
                                        <span class="s-bar-row__thumb is-round">
                                            @if (photos.get(a.key)) {
                                                <img [src]="photos.get(a.key)" alt="" />
                                            } @else {
                                                <app-mobile-album-art
                                                    [track]="trackFor(a.path)"
                                                    [label]="a.artist"
                                                    [size]="120"
                                                ></app-mobile-album-art>
                                            }
                                        </span>
                                        <span class="s-bar-row__main">
                                            <span class="s-bar-row__line">
                                                <span class="s-bar-row__title">{{ a.artist }}</span>
                                                <span class="s-bar-row__num">{{ fmtTime(a.playtimeMs) }}</span>
                                            </span>
                                            <span class="s-track"
                                                ><span [style.width.%]="share(a.playtimeMs, topArtists[0].playtimeMs)"></span
                                            ></span>
                                        </span>
                                    </button>
                                }
                            </div>

                            @if (topGenres.length > 0) {
                                <div class="s-card">
                                    <div class="s-card__h">
                                        <h3>Top genres</h3>
                                        <button class="s-card__all" (click)="openList('genres')">See all</button>
                                    </div>
                                    <div class="s-genres">
                                        @for (g of topGenres; track g.genre) {
                                            <button class="s-genre" (click)="openList('genres')">
                                                <span class="s-genre__name">{{ g.genre }}</span>
                                                <span class="s-track s-track--thick"
                                                    ><span [style.width.%]="share(g.playtimeMs, topGenres[0].playtimeMs)"></span
                                                ></span>
                                                <span class="s-genre__pct">{{ percent(g.playtimeMs) }}</span>
                                            </button>
                                        }
                                    </div>
                                </div>
                            }

                            <div class="s-card">
                                <div class="s-card__h">
                                    <h3>Top songs</h3>
                                    <button class="s-card__all" (click)="openList('songs')">See all</button>
                                </div>
                                @for (t of topSongs.slice(0, 3); track t.path; let i = $index) {
                                    <button class="s-bar-row" (click)="playSongs(topSongs, i)">
                                        <span class="s-bar-row__n">{{ i + 1 }}</span>
                                        <span class="s-bar-row__thumb">
                                            <app-mobile-album-art
                                                [track]="trackFor(t.path)"
                                                [label]="t.song"
                                                [size]="120"
                                            ></app-mobile-album-art>
                                        </span>
                                        <span class="s-bar-row__main">
                                            <span class="s-bar-row__title">{{ t.song }}</span>
                                            <span class="s-bar-row__sub">{{ t.artist }}</span>
                                        </span>
                                        <span class="s-bar-row__num">{{ t.plays }} {{ t.plays === 1 ? 'play' : 'plays' }}</span>
                                    </button>
                                }
                            </div>
                        </div>
                    }
                } @else if (drill) {
                    <button class="s-back" (click)="closeDrill()"><i class="las la-arrow-left"></i> {{ tab }}</button>
                    <div class="s-hero">
                        <div class="s-hero__art" [class.is-round]="drill.kind === 'artist'">
                            @if (drill.kind === 'artist' && photos.get(drill.artist.key)) {
                                <img [src]="photos.get(drill.artist.key)" alt="" />
                            } @else {
                                <app-mobile-album-art
                                    [track]="trackFor(drillTotals.path)"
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
                        <ng-container *ngTemplateOutlet="list; context: { rows: drillAlbumRows }"></ng-container>
                    }
                    <h3 class="s-h">Songs</h3>
                    <ng-container *ngTemplateOutlet="list; context: { rows: drillSongRows }"></ng-container>
                } @else {
                    <div class="s-kinds" role="group" aria-label="List">
                        @for (k of kinds; track k.tab) {
                            <button [class.is-on]="tab === k.tab" [attr.aria-pressed]="tab === k.tab" (click)="setTab(k.tab)">{{ k.label }}</button>
                        }
                        <span class="s-kinds__line" [style.transform]="'translateX(' + kindIndex * 100 + '%)'"></span>
                    </div>
                    @if (rows.length === 0) {
                        <div class="m-empty">{{ emptyText }}</div>
                    } @else {
                        <ng-container *ngTemplateOutlet="list; context: { rows: shownRows, ranked: tab !== 'genres' }"></ng-container>
                        @if (rows.length > top) {
                            <button class="s-more" (click)="toggleShowAll()">
                                {{ showAll ? 'Show top ' + top : 'Show all ' + rows.length }}
                                <i class="las" [class.la-angle-down]="!showAll" [class.la-angle-up]="showAll"></i>
                            </button>
                        }
                    }
                }
                <button class="s-how" (click)="showHow = !showHow">
                    How listening is counted <i class="las" [class.la-angle-down]="!showHow" [class.la-angle-up]="showHow"></i>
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
                    Compilation songs count toward the song's own artist. Listening older than 12 months is kept as yearly totals per song.
                </div>
                <div class="m-list-spacer"></div>
            </div>
        </div>

        <ng-template #list let-rows="rows" let-ranked="ranked">
            <div class="s-list">
                @if (ranked) {
                    <div class="s-ranked">
                        <span>Ranked by</span>
                        <button
                            [attr.aria-label]="'Ranked by ' + sortLabel + ', tap to change'"
                            (click)="setSort(sort === 'playtime' ? 'plays' : 'playtime')"
                        >
                            {{ sortLabel }}
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4v16M8 20l-4-4M8 20l4-4M16 20V4M16 4l-4 4M16 4l4 4" /></svg>
                        </button>
                    </div>
                }
                @for (r of rows; track r.id) {
                    <button class="s-row" (click)="r.open()">
                        <span class="s-rank">{{ r.rank }}</span>
                        <span class="s-thumb" [class.is-round]="r.round" [style]="r.iconStyle ?? null">
                            @if (r.photoFor && photos.get(r.photoFor)) {
                                <img [src]="photos.get(r.photoFor)" alt="" />
                            } @else if (r.track || r.artLabel) {
                                <app-mobile-album-art [track]="r.track" [label]="r.artLabel" [size]="120"></app-mobile-album-art>
                            }
                        </span>
                        <span class="s-text">
                            <span class="s-title">{{ r.title }}</span>
                            @if (r.sub) {
                                <span class="s-sub">{{ r.sub }}</span>
                            }
                        </span>
                        <span class="s-nums">
                            <span class="s-time">{{ ranked && sort === 'plays' ? r.meta : r.time }}</span>
                            <span class="s-meta">{{ ranked && sort === 'plays' ? r.time : r.meta }}</span>
                        </span>
                    </button>
                }
            </div>
        </ng-template>
    `,
    styles: [
        `
            .m-seg--small {
                margin-top: 2px;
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
                height: 44px;
                padding: 0 8px;
                font-size: 14px;
                font-weight: 600;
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
            .m-seg--small button {
                height: 30px;
                font-size: 13px;
            }

            /* Summary: six tiles, then grouped cards (week chart, top artists, genres, songs) */
            .s-sum {
                display: flex;
                flex-direction: column;
                gap: 12px;
                padding: 4px 16px 0;
            }
            .s-sum button {
                text-align: left;
                color: inherit;
            }
            /* Four equal tiles: the summary, then the genre, artist and song pictures. */
            .s-kpis {
                display: grid;
                grid-template-columns: 1fr 1fr;
                grid-auto-rows: 1fr;
                gap: 10px;
            }
            .s-kpi {
                display: flex;
                flex-direction: column;
                justify-content: space-between;
                gap: 2px;
                min-width: 0;
                min-height: 0;
                padding: 10px 14px;
                border-radius: 20px;
                background: var(--m-card);
            }
            /* Picture tiles: label, name, then a picture as wide as the tile (like Spotify's). */
            .s-kpi--pic {
                justify-content: flex-start;
                gap: 10px;
                padding: 14px 14px 16px;
            }
            .s-kpi:active,
            .s-bar-row:active,
            .s-genre:active {
                background: var(--m-card-hi);
            }
            .s-kpi__top {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                min-height: 20px;
            }
            .s-kpi__label {
                font-size: 13px;
                color: var(--m-text2);
            }
            .s-kpi__body {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }
            .s-kpi__big,
            .s-kpi__name {
                font-weight: 800;
                line-height: 1.15;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                font-variant-numeric: tabular-nums;
            }
            .s-kpi__big {
                font-size: 22px;
                letter-spacing: -0.3px;
            }
            .s-kpi__name {
                font-size: 18px;
            }
            .s-kpi__sub {
                min-height: 16px;
                font-size: 12px;
                font-weight: 600;
                color: var(--m-text2);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .s-kpi__sub.is-up {
                color: #8fd0a6;
            }
            /* The summary tile: Listened, Artists and Songs in three equal parts. */
            .s-kpi--sum {
                display: grid;
                grid-template-rows: 1fr 1fr 1fr;
                gap: 0;
                padding: 4px 14px;
            }
            .s-kpi__part {
                display: flex;
                flex-direction: column;
                justify-content: center;
                min-width: 0;
                min-height: 0;
            }
            .s-kpi--sum:active {
                background: var(--m-card);
            }
            .s-kpi__part + .s-kpi__part {
                border-top: 1px solid var(--m-card-hi);
            }
            .s-kpi--sum .s-kpi__big {
                font-size: 22px;
            }
            .s-kpi__chev {
                font-size: 18px;
                color: var(--m-text2);
            }
            .s-kpi--pic .s-kpi__body {
                margin-top: -6px;
            }
            .s-kpi--pic .s-kpi__name {
                font-size: 20px;
                letter-spacing: -0.3px;
            }
            .s-kpi__pic {
                display: block;
                width: 100%;
                aspect-ratio: 1;
                border-radius: 12px;
                overflow: hidden;
                background: var(--m-card-hi);
            }
            .s-kpi__pic.is-cover {
                border-radius: 8px;
                box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35);
            }
            .s-kpi__pic.is-round {
                border-radius: 50%;
            }
            .s-kpi__pic img,
            .s-kpi__pic app-mobile-album-art,
            .s-bar-row__thumb img,
            .s-bar-row__thumb app-mobile-album-art {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: cover;
            }
            .s-card {
                display: flex;
                flex-direction: column;
                padding: 14px 0 10px;
                border-radius: 20px;
                background: var(--m-card);
            }
            .s-card__h {
                display: flex;
                align-items: center;
                justify-content: space-between;
                min-height: 32px;
                padding: 0 16px;
            }
            .s-card__h h3 {
                margin: 0;
                font-size: 17px;
                font-weight: 700;
            }
            .s-card__all {
                height: 44px;
                margin: -6px -6px -6px 0;
                padding: 0 6px;
                font-size: 13px;
                font-weight: 600;
                color: var(--m-accent) !important;
            }
            .s-card__note {
                padding: 0 16px;
                font-size: 13px;
                color: var(--m-text2);
            }
            .s-week {
                display: flex;
                align-items: stretch;
                gap: 8px;
                height: 150px;
                padding: 10px 16px 4px;
            }
            .s-week__day {
                flex: 1;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: flex-end;
                gap: 6px;
                min-width: 0;
            }
            .s-week__val {
                min-height: 14px;
                font-size: 11px;
                font-weight: 700;
                white-space: nowrap;
            }
            .s-week__bar {
                width: 100%;
                max-width: 30px;
                min-height: 3px;
                max-height: 100px;
                border-radius: 6px 6px 2px 2px;
                background: color-mix(in srgb, var(--m-accent) 45%, var(--m-card));
            }
            .s-week__day.is-top .s-week__bar {
                background: var(--m-accent);
            }
            .s-week__name {
                font-size: 12px;
                font-weight: 600;
                color: var(--m-text2);
            }
            .s-week__day.is-top .s-week__name {
                color: var(--m-text);
            }
            .s-bar-row {
                display: flex;
                align-items: center;
                gap: 12px;
                width: 100%;
                padding: 0 16px;
                min-height: 60px;
            }
            .s-bar-row__n {
                flex: none;
                width: 14px;
                text-align: right;
                font-size: 14px;
                font-weight: 700;
                color: var(--m-text2);
            }
            .s-bar-row__thumb {
                flex: none;
                width: 44px;
                height: 44px;
                border-radius: 8px;
                overflow: hidden;
                background: var(--m-card-hi);
            }
            .s-bar-row__thumb.is-round {
                border-radius: 50%;
            }
            .s-bar-row__main {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .s-bar-row__line {
                display: flex;
                justify-content: space-between;
                gap: 8px;
            }
            .s-bar-row__title,
            .s-bar-row__sub {
                font-size: 14px;
                font-weight: 600;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .s-bar-row__sub {
                margin-top: -4px;
                font-size: 12px;
                font-weight: 400;
                color: var(--m-text2);
            }
            .s-bar-row__num {
                flex: none;
                font-size: 13px;
                color: var(--m-text2);
                font-variant-numeric: tabular-nums;
            }
            .s-track {
                display: block;
                height: 4px;
                border-radius: 2px;
                background: var(--m-card-hi);
                overflow: hidden;
            }
            .s-track span {
                display: block;
                height: 100%;
                border-radius: inherit;
                background: var(--m-accent);
            }
            .s-track--thick {
                flex: 1;
                height: 10px;
                border-radius: 5px;
            }
            .s-genres {
                display: flex;
                flex-direction: column;
                padding: 4px 0 2px;
            }
            .s-genre {
                display: flex;
                align-items: center;
                gap: 10px;
                width: 100%;
                height: 30px;
                padding: 0 16px;
            }
            .s-genre__name {
                flex: none;
                width: 96px;
                font-size: 13px;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .s-genre__pct {
                flex: none;
                width: 36px;
                text-align: right;
                font-size: 13px;
                color: var(--m-text2);
                font-variant-numeric: tabular-nums;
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
                font-size: 17px;
                font-weight: 700;
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }
            .s-tiles span {
                font-size: 12px;
                color: var(--m-text2);
            }

            /* Summary / Top lists, and the kind of list: pills like the library's */
            /* Plain tabs with a line that slides to the open one. */
            .s-kinds {
                position: relative;
                display: flex;
                margin: 0 16px 12px;
                box-shadow: inset 0 -1px 0 var(--m-line);
            }
            .s-kinds button {
                flex: 1;
                height: 44px;
                font-size: 15px;
                font-weight: 500;
                color: var(--m-text2);
                transition: color 0.2s;
            }
            .s-kinds .is-on {
                font-weight: 700;
                color: var(--m-text);
            }
            .s-kinds__line {
                position: absolute;
                left: 0;
                bottom: 0;
                width: 25%;
                height: 3px;
                transition: transform 0.38s cubic-bezier(0.3, 1.2, 0.4, 1);
            }
            .s-kinds__line::before {
                content: '';
                position: absolute;
                inset: 0 18px;
                border-radius: 2px;
                background: var(--m-accent);
            }
            @media (prefers-reduced-motion: reduce) {
                .s-kinds__line {
                    transition: none;
                }
            }
            .s-how {
                display: flex;
                align-items: center;
                gap: 6px;
                margin: 18px 16px 0;
                font-size: 13px;
                color: var(--m-text2);
            }

            /* Lists */
            .s-ranked {
                display: flex;
                align-items: center;
                justify-content: space-between;
                height: 40px;
                padding: 0 6px 0 16px;
                font-size: 13px;
                color: var(--m-text2);
            }
            .s-ranked button {
                display: flex;
                align-items: center;
                gap: 6px;
                height: 44px;
                padding: 0 10px;
                font-weight: 600;
                color: var(--m-text);
            }
            .s-ranked svg {
                width: 16px;
                height: 16px;
                fill: none;
                stroke: currentColor;
                stroke-width: 2;
                stroke-linecap: round;
                stroke-linejoin: round;
            }
            .s-list {
                padding: 4px 0;
                margin: 4px 16px 0;
                border-radius: 20px;
                overflow: hidden;
                background: var(--m-card);
            }
            .s-row {
                display: flex;
                align-items: center;
                gap: 12px;
                width: 100%;
                min-height: 60px;
                padding: 0 16px 0 10px;
                text-align: left;
            }
            .s-row:active {
                background: var(--m-hover);
            }
            .s-rank {
                flex: none;
                width: 22px;
                text-align: center;
                font-weight: 700;
                color: var(--m-text2);
                font-variant-numeric: tabular-nums;
            }
            .s-thumb {
                flex: none;
                width: 44px;
                height: 44px;
                border-radius: 8px;
                overflow: hidden;
                background: var(--m-card-hi);
            }
            .s-thumb.is-round {
                border-radius: 50%;
            }
            .s-thumb img,
            .s-thumb app-mobile-album-art {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: cover;
                font-size: 9px;
            }
            .s-text {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
            }
            .s-title,
            .s-sub {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .s-sub {
                font-size: 13px;
                color: var(--m-text2);
            }
            .s-nums {
                flex: none;
                display: flex;
                flex-direction: column;
                align-items: flex-end;
                font-variant-numeric: tabular-nums;
            }
            .s-time {
                font-weight: 700;
                color: var(--m-accent);
            }
            .s-meta {
                font-size: 12px;
                color: var(--m-text2);
                white-space: nowrap;
            }
            .s-more {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 4px;
                width: calc(100% - 32px);
                margin: 6px 16px 0;
                height: 44px;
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
                padding: 2px 16px 8px;
                color: var(--m-accent);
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
                font-size: 24px;
                font-weight: 800;
                line-height: 1.15;
                overflow-wrap: anywhere;
            }
            .s-hero__sub {
                margin-top: 4px;
                color: var(--m-text2);
            }
            .s-h {
                margin: 18px 16px 2px;
                font-size: 13px;
                font-weight: 400;
                color: var(--m-text2);
                text-transform: uppercase;
                letter-spacing: 0.5px;
            }
        `,
    ],
})
export class MobileStatsComponent implements OnInit, OnDestroy {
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

    public report: StatsReport = EMPTY;
    public extras: StatsExtras = NO_EXTRAS;
    public week: WeekChart = { days: [], max: 0, note: '', label: '' };
    /** The Listened tile's second line: the change since the stretch before, or the plays. */
    public change: { text: string; up: boolean } = { text: '', up: false };
    public genreShare: string = '';
    public topGenres: GenreStat[] = [];
    public topArtists: ArtistStat[] = [];
    public topSongs: SongStat[] = [];
    public topArtist?: ArtistStat;
    public topArtistPhoto: string = '';
    public topGenre: string = '–';
    /** Tile colors taken from the top artist's photo and the top genre's icon ('' = period color). */
    public artistTile = '';
    public genreTile = '';
    private artistTileFor = '';
    public overallSkip: string = '–';
    public logStartText: string = '';

    public rows: Row[] = [];
    public drillAlbumRows: Row[] = [];
    public drillSongRows: Row[] = [];
    public drillTitle: string = '';
    public drillTotals: { playtimeMs: number; plays: number; songs: number; path: string } = {
        playtimeMs: 0,
        plays: 0,
        songs: 0,
        path: '',
    };
    /** Artist photos found so far, by artist key. */
    public photos: Map<string, string> = new Map();

    private tracksByPath: Map<string, TrackModel> = new Map();
    private tracksVersion: number = -1;
    /** Artists whose photo was asked for already (found or not). */
    private photoRequests = new Map<string, Promise<string>>();
    private subscription?: Subscription;

    public constructor(
        private history: PlayHistoryService,
        private library: MobileLibraryService,
        private artistPhotos: ArtistPhotoService,
        private metadata: MetadataService,
    ) {}

    public readonly fmtTime = formatPlaytime;

    public get emptyText(): string {
        return this.period === 'all'
            ? 'Nothing played yet. Your stats show up here once you have listened to some music.'
            : 'Nothing played in this period.';
    }

    public showHow = false;

    public readonly kinds: { tab: ListTab; label: string }[] = [
        { tab: 'artists', label: 'Artists' },
        { tab: 'albums', label: 'Albums' },
        { tab: 'songs', label: 'Songs' },
        { tab: 'genres', label: 'Genres' },
    ];

    public get kindIndex(): number {
        return this.kinds.findIndex((k) => k.tab === this.tab);
    }

    public get sortLabel(): string {
        return this.sort === 'playtime' ? 'Listening time' : 'Plays';
    }

    /** What the period menu offers. */
    public get periods(): StatsPeriod[] {
        return ['week', 'month', 'year', ...this.years, 'all'];
    }

    public periodName(p: StatsPeriod): string {
        if (typeof p === 'number') return String(p);
        return { week: 'Week', month: 'Month', year: 'Past 12 months', all: 'All time' }[p];
    }

    /** The weekday chart's title, following the period picked. */
    public get weekTitle(): string {
        if (typeof this.period === 'number') return `Listening in ${this.period}`;
        return {
            week: 'Listening this week',
            month: 'Listening this month',
            year: 'Listening this year',
            all: 'Listening, all time',
        }[this.period];
    }

    private get periodFileLabel(): string {
        if (typeof this.period === 'number') return String(this.period);
        return { week: 'week', month: 'month', year: '12-months', all: 'all-time' }[this.period];
    }

    /** True when the summary card has something on it. */
    public get hasSummary(): boolean {
        return this.report.plays > 0 || this.report.playtimeMs > 0;
    }

    public get shownRows(): Row[] {
        return this.showAll ? this.rows : this.rows.slice(0, TOP);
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
        this.requestPhotos(this.shownRows);
    }

    public openList(tab: ListTab): void {
        this.screen = 'details';
        this.drill = undefined;
        this.setTab(tab);
    }

    public openArtist(artist: ArtistStat): void {
        this.screen = 'details';
        if (this.tab === 'genres') this.tab = 'artists';
        this.drill = { kind: 'artist', artist };
        this.rebuild();
    }

    public openAlbum(album: AlbumStat): void {
        this.screen = 'details';
        if (this.tab === 'genres') this.tab = 'albums';
        this.drill = { kind: 'album', album };
        this.rebuild();
    }

    public closeDrill(): void {
        this.drill = undefined;
        this.rebuild();
    }

    public trackFor(path: string | undefined): TrackModel | undefined {
        if (!path) return undefined;
        if (this.tracksVersion !== this.library.version) {
            this.tracksByPath = new Map(this.library.tracks.map((t) => [t.path, t]));
            this.tracksVersion = this.library.version;
        }
        return this.tracksByPath.get(path);
    }

    /** Plays the listed songs that are still in the library, starting with the tapped one. */
    public playSongs(songs: SongStat[], index: number): void {
        const tapped = this.trackFor(songs[index]?.path);
        if (!tapped) {
            this.toast.emit('This song is no longer in your library');
            return;
        }
        const tracks = songs.map((s) => this.trackFor(s.path)).filter((t): t is TrackModel => t != undefined);
        this.play.emit({ tracks, index: tracks.indexOf(tapped) });
    }

    private load(): void {
        try {
            this.report = this.history.getReport(this.period);
            this.extras = this.history.getExtras(this.period, this.report);
            const start = this.history.getListenLogStart();
            this.logStartText = start
                ? new Date(start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
                : '';
        } catch {
            this.report = EMPTY;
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
        this.buildSummary();
        this.rebuild();
    }

    private buildSummary(): void {
        const r = this.report;
        this.topArtists = r.artists.slice(0, TOP);
        this.topSongs = r.songs.slice(0, TOP);
        this.topArtist = r.artists[0];
        this.topGenre = r.genres[0]?.genre ?? '–';
        this.topGenres = r.genres.slice(0, TOP);
        this.genreShare = r.genres.length > 0 ? `${this.percent(r.genres[0].playtimeMs)} of listening` : '';
        this.change = this.changeLine();
        this.week = this.weekChart();
        this.genreTile = r.genres[0] ? tileBackgroundHex(genreIcon(r.genres[0].genre).color) : '';
        const totals = r.songs.reduce((t, s) => ({ skips: t.skips + s.skips, rated: t.rated + s.rated }), { skips: 0, rated: 0 });
        this.overallSkip = formatSkipRatio(totals);

        for (const a of this.topArtists.slice(1)) void this.requestPhoto(a.key, a.artist);
        this.topArtistPhoto = this.topArtist ? (this.photos.get(this.topArtist.key) ?? '') : '';
        const wanted = this.topArtist;
        if (!wanted) {
            this.tintArtistTile('');
        } else if (this.topArtistPhoto) {
            this.tintArtistTile(this.topArtistPhoto);
        } else {
            // Neutral until we know whether there is a photo, so the tile doesn't flash the
            // period color first.
            this.artistTileFor = '?';
            this.artistTile = PENDING_TILE;
            void this.requestPhoto(wanted.key, wanted.artist).then((url) => {
                if (this.topArtist?.key !== wanted.key) return;
                this.topArtistPhoto = url;
                this.tintArtistTile(url);
            });
        }
    }

    private changeLine(): { text: string; up: boolean } {
        const before = this.extras.previousMs;
        const now = this.report.playtimeMs;
        if (before !== undefined && before > 0) {
            const pct = Math.round(((now - before) / before) * 100);
            const since = this.period === 'week' ? 'last week' : 'prior 30 days';
            if (pct === 0) return { text: `Same as ${since}`, up: false };
            return { text: `${pct > 0 ? '+' : '−'}${Math.abs(pct)}% vs ${since}`, up: pct > 0 };
        }
        const plays = this.report.plays;
        return { text: `${plays.toLocaleString()} ${plays === 1 ? 'play' : 'plays'}`, up: false };
    }

    private weekChart(): WeekChart {
        // A week has one of each day, so its bars are that day's listening. Longer periods show
        // the average per day: each weekday's total over how many of that weekday the period has.
        const perDay = this.period !== 'week';
        const ms = this.extras.weekdayMs.map((m, i) => (perDay ? m / Math.max(1, this.extras.weekdayCount[i] ?? 0) : m));
        const max = Math.max(0, ...ms);
        const topIndex = max > 0 ? ms.indexOf(max) : -1;
        const days = ms.map((m, i) => ({
            name: WEEKDAYS[i],
            ms: m,
            value: formatPlaytime(m) + (perDay ? '/day' : ''),
            px: max > 0 ? Math.max(3, Math.round((m / max) * WEEK_BAR_PX)) : 3,
            top: i === topIndex,
        }));
        let note = '';
        if (topIndex >= 0) {
            note = perDay ? `You listen most on ${WEEKDAY_NAMES[topIndex]}` : `Your top day was ${WEEKDAY_DAY[topIndex]}`;
        }
        const what = perDay ? 'Average listening time per day of the week: ' : 'Listening time by day of the week: ';
        return { days, max, note, label: what + days.map((d) => `${d.name} ${d.value}`).join(', ') };
    }

    /** "58 new", or nothing when it isn't known (all time, or no older plays). */
    public newText(n: number | undefined): string {
        return n == undefined ? '' : `${n.toLocaleString()} new`;
    }

    /** A bar's length in percent of the longest one. */
    public share(value: number, max: number): number {
        return max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
    }

    /** Share of the period's listening time, as "34%". */
    public percent(ms: number): string {
        const total = this.report.playtimeMs;
        return total > 0 ? `${Math.round((ms / total) * 100)}%` : '–';
    }

    /** Colors the top artist tile from the artist's photo (or the period color without one). */
    private tintArtistTile(url: string): void {
        if (url === this.artistTileFor) return;
        this.artistTileFor = url;
        if (!url) {
            this.artistTile = '';
            return;
        }
        const known = tileCache.get(url);
        if (known !== undefined) {
            this.artistTile = known;
            return;
        }
        this.artistTile = PENDING_TILE;
        void imageMainColorAsync(url).then((color) => {
            const tile = color ? tileBackground(color) : '';
            tileCache.set(url, tile);
            if (this.artistTileFor === url) this.artistTile = tile;
        });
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
            this.requestPhoto(a.key, a.artist);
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

    private meta(t: { plays: number }): string {
        return t.plays === 1 ? '1 play' : `${t.plays} plays`;
    }

    private artistRow(a: ArtistStat, i: number): Row {
        return {
            id: 'ar:' + a.key,
            rank: i + 1,
            title: a.artist,
            sub: a.songs === 1 ? '1 song' : `${a.songs} songs`,
            time: formatPlaytime(a.playtimeMs),
            meta: this.meta(a),
            track: this.trackFor(a.path),
            artLabel: a.artist,
            photoFor: a.key,
            round: true,
            open: () => this.openArtist(a),
        };
    }

    private albumRow(a: AlbumStat, i: number): Row {
        return {
            id: 'al:' + a.key,
            rank: i + 1,
            title: a.album,
            sub: a.artist,
            time: formatPlaytime(a.playtimeMs),
            meta: this.meta(a),
            track: this.trackFor(a.path),
            artLabel: a.album,
            round: false,
            open: () => this.openAlbum(a),
        };
    }

    private songRow(songs: SongStat[], i: number): Row {
        const s = songs[i];
        return {
            id: 's:' + s.path,
            rank: i + 1,
            title: s.song,
            sub: s.artist,
            time: formatPlaytime(s.playtimeMs),
            meta: this.meta(s),
            track: this.trackFor(s.path),
            artLabel: s.album,
            round: false,
            open: () => this.playSongs(songs, i),
        };
    }

    public genreStyle(name: string): Record<string, string> {
        return genreIconStyle(name);
    }

    private genreRow(g: GenreStat, i: number): Row {
        return {
            id: 'g:' + g.genre,
            rank: i + 1,
            title: g.genre,
            sub: '',
            time: formatPlaytime(g.playtimeMs),
            meta: g.plays === 1 ? '1 play' : `${g.plays} plays`,
            artLabel: '',
            iconStyle: genreIconStyle(g.genre),
            round: false,
            open: () => undefined,
        };
    }

    /** Looks up photos for the artists on screen (a handful at a time, only when shown). */
    private requestPhotos(rows: Row[]): void {
        for (const r of rows) {
            if (r.photoFor) void this.requestPhoto(r.photoFor, r.title);
        }
    }

    private requestPhoto(key: string, artist: string): Promise<string> {
        let request = this.photoRequests.get(key);
        if (!request) {
            request = this.artistPhotos.getPhotoUrlAsync(artist).then((url) => {
                if (url) this.photos.set(key, url);
                return url;
            });
            this.photoRequests.set(key, request);
        }
        return request;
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
        return `Dopamine stats - ${this.periodFileLabel} - ${date}.png`;
    }

    private async makeImageAsync(): Promise<string | undefined> {
        this.exportMenuOpen = false;
        if (!this.hasSummary || this.makingImage) return undefined;
        this.makingImage = true;
        try {
            const r = this.report;
            const artists = this.topArtists.slice(0, 5);
            const songs = this.topSongs.slice(0, 5);
            const [photo, artistImages, songImages] = await Promise.all([
                this.loadTopPhotoAsync(),
                Promise.all(artists.map((a) => this.loadArtistImageAsync(a))),
                Promise.all(songs.map((s) => this.loadCoverAsync(s.path, 200))),
            ]);
            const top = this.topArtist;
            return await renderSummaryPngAsync({
                periodLabel: this.periodLabel,
                topArtist: top?.artist ?? '–',
                topArtistLine: top ? `${formatPlaytime(top.playtimeMs)} · ${this.playsText(top.plays)}` : '',
                photo,
                tiles: [
                    {
                        label: 'Listened',
                        value: formatPlaytime(r.playtimeMs),
                        sub: this.change.text.replace(' the ', ' '),
                        highlight: this.change.up,
                    },
                    { label: 'Top genre', value: this.topGenre, sub: this.genreShare, highlight: true },
                    {
                        label: 'Artists',
                        value: r.artists.length.toLocaleString(),
                        sub: this.newText(this.extras.newArtists),
                        highlight: true,
                    },
                    { label: 'Songs', value: r.songs.length.toLocaleString(), sub: this.newText(this.extras.newSongs), highlight: true },
                ],
                topArtists: artists.map((a, i) => ({ name: a.artist, image: artistImages[i] })),
                topSongs: songs.map((s, i) => ({ name: s.song, image: songImages[i] })),
            });
        } catch {
            this.toast.emit("Couldn't make the picture");
            return undefined;
        } finally {
            this.makingImage = false;
        }
    }

    /** The period as shown in the picture's chip. */
    private get periodLabel(): string {
        if (typeof this.period === 'number') return String(this.period);
        return { week: 'Past 7 days', month: 'Past 30 days', year: 'Past 12 months', all: 'All time' }[this.period];
    }

    private playsText(plays: number): string {
        return `${plays.toLocaleString()} ${plays === 1 ? 'play' : 'plays'}`;
    }

    /** The top artist's photo in a form the canvas may read; without one, their album cover. */
    private async loadTopPhotoAsync(): Promise<HTMLImageElement | undefined> {
        const photo = this.topArtistPhoto !== '' ? await this.loadPhotoAsync(this.topArtistPhoto) : undefined;
        return photo ?? (await this.loadCoverAsync(this.topArtist?.path, 800));
    }

    /** An artist's photo for the picture's list, else the cover of their most played song. */
    private async loadArtistImageAsync(artist: ArtistStat): Promise<HTMLImageElement | undefined> {
        const url = this.photos.get(artist.key) ?? (await this.requestPhoto(artist.key, artist.artist).catch(() => ''));
        const photo = url !== '' ? await this.loadPhotoAsync(url) : undefined;
        return photo ?? (await this.loadCoverAsync(artist.path, 200));
    }

    /**
     * A photo in a form the canvas may read. Online photos are fetched through the phone (no
     * browser cross-site rules).
     */
    private async loadPhotoAsync(url: string): Promise<HTMLImageElement | undefined> {
        try {
            const response = await CapacitorHttp.get({ url, responseType: 'blob' });
            if (response.status >= 200 && response.status < 300 && typeof response.data === 'string') {
                const mime = /\.png(\?|$)/i.test(url) ? 'image/png' : 'image/jpeg';
                const img = await loadImageAsync(`data:${mime};base64,${response.data}`);
                if (img) return img;
            }
        } catch {
            // Try the browser's way.
        }
        return await loadImageAsync(url);
    }

    /** The album cover of a song in the library, if it has one. */
    private async loadCoverAsync(path: string | undefined, size: number): Promise<HTMLImageElement | undefined> {
        const track = this.trackFor(path);
        if (!track) return undefined;
        try {
            const cached = this.metadata.getAlbumArtworkPath(track.albumKey);
            let url = cached ? toFileUrl(cached) : '';
            if (!url) url = await this.metadata.createAlbumImageUrlAsync(track, size);
            return url && url !== Constants.emptyImage ? await loadImageAsync(url) : undefined;
        } catch {
            return undefined;
        }
    }

    public async exportAsync(): Promise<void> {
        const date = new Date().toISOString().substring(0, 10);
        const r = this.report;
        const what: ListTab = this.screen === 'details' ? this.tab : 'songs';
        const fileName = `Dopamine top ${what} - ${this.periodFileLabel} - ${date}.csv`;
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
