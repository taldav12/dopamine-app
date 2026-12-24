import { NgTemplateOutlet } from '@angular/common';
import { Component, EventEmitter, NgZone, OnDestroy, OnInit, Output } from '@angular/core';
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
import { slidePages } from './page-slide';
import { MobileAlbumArtComponent } from './album-art.component';
import { ArtistPhotoService } from './artist-photo.service';
import { MobileLibraryService } from './mobile-library.service';
import { loadImageAsync, renderSummaryPngAsync } from './summary-image';
import { genreIconStyle } from './genre-icons';
import { heroTint, imageMainColorAsync } from './art-colors';
import { splitColors } from './genre-split';
import { IconComponent } from './icon.component';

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
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Tallest bar of the weekday chart, in px. */
const WEEK_BAR_PX = 112;
/** Longest bar of the listening clock, in px. */
const CLOCK_BAR_PX = 40;

interface WeekChart {
    days: Array<{ name: string; value: string; px: number }>;
    max: number;
    /** The day with the most listening, or -1. */
    top: number;
    headline: string;
}

/** Quarters of the day, from midnight, as the listening clock groups them. */
const DAY_PARTS = [
    { name: 'Night', when: '0:00 to 6:00' },
    { name: 'Morning', when: '6:00 to 12:00' },
    { name: 'Afternoon', when: '12:00 to 18:00' },
    { name: 'Evening', when: '18:00 to 0:00' },
];

interface ClockChart {
    hours: Array<{ px: number; part: number }>;
    /** Per part of the day (as DAY_PARTS): its share and its busiest hour. */
    parts: Array<{ percent: number; peak: string }>;
    max: number;
    /** The part with the most listening. */
    top: number;
    label: string;
}

/** One piece of the genre bar. */
interface GenrePiece {
    name: string;
    ms: number;
    color: string;
}

const OTHER_COLOR = '#85858a';
/** Card colors already read from photos and covers, by url ('' = couldn't read). */
const tintCache = new Map<string, string>();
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
    imports: [IconComponent, MobileAlbumArtComponent, NgTemplateOutlet],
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
                    @if (report.plays === 0 && report.playtimeMs === 0) {
                        <div class="m-empty">{{ emptyText }}</div>
                    } @else {
                        <!-- The shareable card is drawn separately (summary-image.ts); this is the on-screen summary. -->
                        <div class="s-sum">
                            <!-- The big card: listening time over the top artist's photo, in the photo's color. -->
                            <section class="s-star" [style.--tint]="heroTint || null">
                                <div class="s-star__pic" aria-hidden="true">
                                    @if (topArtist) {
                                        @if (topArtistPhoto) {
                                            <img [src]="topArtistPhoto" alt="" (error)="onTopPhotoError()" />
                                        } @else {
                                            <app-mobile-album-art
                                                [track]="trackFor(topArtist.path)"
                                                [label]="topArtist.artist"
                                                [size]="800"
                                            ></app-mobile-album-art>
                                        }
                                    }
                                </div>
                                <div class="s-star__in">
                                    <button class="s-star__main" (click)="openList('songs')">
                                        <span class="s-star__label">{{ listenedLabel }}</span>
                                        <span class="s-star__time" [style.--len]="fmtTime(report.playtimeMs).length">{{
                                            fmtTime(report.playtimeMs)
                                        }}</span>
                                        <span class="s-star__change">{{ change.long }}</span>
                                    </button>
                                    <div class="s-star__foot">
                                        <button (click)="topArtist && openArtist(topArtist)">
                                            <span>Top artist</span>
                                            <b>{{ topArtist?.artist ?? '–' }}</b>
                                            <span>{{ topArtist ? fmtTime(topArtist.playtimeMs) : '' }}</span>
                                        </button>
                                        <button (click)="openList('artists')">
                                            <span>Artists</span>
                                            <b>{{ report.artists.length.toLocaleString() }}</b>
                                            <span>{{ newText(extras.newArtists) }}</span>
                                        </button>
                                        <button (click)="openList('songs')">
                                            <span>Songs</span>
                                            <b>{{ report.songs.length.toLocaleString() }}</b>
                                            <span>{{ newText(extras.newSongs) }}</span>
                                        </button>
                                    </div>
                                </div>
                            </section>

                            <div class="s-kpis">
                                <button class="s-kpi s-kpi--pic" (click)="openList('genres')">
                                    <span class="s-kpi__top">
                                        <span class="s-kpi__label">Top genre</span>
                                        <i icon="right" class="s-kpi__chev" aria-hidden="true"></i>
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
                                <button class="s-kpi s-kpi--pic" (click)="topSongs.length && playSongs(topSongs, 0)">
                                    <span class="s-kpi__top">
                                        <span class="s-kpi__label">Top song</span>
                                        <i icon="right" class="s-kpi__chev" aria-hidden="true"></i>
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
                                            <app-mobile-album-art
                                                [track]="trackFor(s.path)"
                                                [label]="s.album"
                                                [size]="400"
                                            ></app-mobile-album-art>
                                        }
                                    </span>
                                </button>
                            </div>

                            @if (week.max > 0) {
                                <section class="s-card">
                                    <h3 class="s-head">{{ week.headline }}</h3>
                                    <div class="s-card__note" aria-live="polite">{{ dayText }}</div>
                                    <div class="s-week" role="group" aria-label="Listening by day of the week">
                                        @for (d of week.days; track d.name; let i = $index) {
                                            <button
                                                class="s-week__day"
                                                [class.is-on]="i === shownDay"
                                                [attr.aria-pressed]="i === shownDay"
                                                [attr.aria-label]="d.name + ', ' + d.value"
                                                (click)="pickedDay = i"
                                            >
                                                <span class="s-week__val">{{ i === shownDay ? d.value : '' }}</span>
                                                <span class="s-week__bar" [style.height.px]="d.px"></span>
                                                <span class="s-week__name">{{ d.name.slice(0, 3) }}</span>
                                            </button>
                                        }
                                    </div>
                                </section>
                            }

                            @if (clock.max > 0) {
                                <section class="s-card">
                                    <h3 class="s-head">{{ dayParts[clock.top].name }}s are your music time</h3>
                                    <div class="s-card__note" aria-live="polite">
                                        {{ clock.parts[shownPart].percent }}% of your listening, from {{ dayParts[shownPart].when }}
                                    </div>
                                    <div class="s-clock">
                                        <div class="s-clock__face" role="img" [attr.aria-label]="clock.label">
                                            @for (h of clock.hours; track $index) {
                                                <span class="s-clock__hour" [style.transform]="'rotate(' + ($index + 0.5) * 15 + 'deg)'">
                                                    <span [class.is-on]="h.part === shownPart" [style.height.px]="h.px"></span>
                                                </span>
                                            }
                                            <span class="s-clock__mid">
                                                <b>{{ clock.parts[shownPart].peak }}</b>
                                                <span>busiest</span>
                                            </span>
                                            <span class="s-clock__n is-0">0</span>
                                            <span class="s-clock__n is-6">6</span>
                                            <span class="s-clock__n is-12">12</span>
                                            <span class="s-clock__n is-18">18</span>
                                        </div>
                                        <div class="s-clock__parts" role="group" aria-label="Part of the day">
                                            @for (p of partOrder; track p) {
                                                <button
                                                    [class.is-on]="p === shownPart"
                                                    [attr.aria-pressed]="p === shownPart"
                                                    (click)="pickedPart = p"
                                                >
                                                    <span>{{ dayParts[p].name }}</span>
                                                    <b>{{ clock.parts[p].percent }}%</b>
                                                </button>
                                            }
                                        </div>
                                    </div>
                                </section>
                            }

                            <div class="s-card">
                                <div class="s-card__h">
                                    <h3>Top artists</h3>
                                    <button class="s-card__all" (click)="openList('artists')">See all</button>
                                </div>
                                @for (a of topArtists; track $index; let i = $index) {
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

                            @if (genreSplit.length > 0) {
                                <section class="s-card">
                                    <div class="s-card__h">
                                        <h3>Top genres</h3>
                                        <button class="s-card__all" (click)="openList('genres')">See all</button>
                                    </div>
                                    <div class="s-split" aria-hidden="true">
                                        @for (g of genreSplit; track $index) {
                                            <span [style.flex-grow]="g.ms" [style.background]="g.color"></span>
                                        }
                                    </div>
                                    <div class="s-split-names">
                                        @for (g of genreSplit; track $index) {
                                            <button (click)="openList('genres')">
                                                <i [style.background]="g.color"></i>
                                                <span>{{ g.name }}</span>
                                                <b>{{ percent(g.ms) }}</b>
                                            </button>
                                        }
                                    </div>
                                </section>
                            }

                            <div class="s-card">
                                <div class="s-card__h">
                                    <h3>Top songs</h3>
                                    <button class="s-card__all" (click)="openList('songs')">See all</button>
                                </div>
                                @if (topSongs[0]; as s) {
                                    <button class="s-first" (click)="playSongs(topSongs, 0)">
                                        <span class="s-first__art">
                                            <app-mobile-album-art
                                                [track]="trackFor(s.path)"
                                                [label]="s.album"
                                                [size]="400"
                                            ></app-mobile-album-art>
                                        </span>
                                        <span class="s-first__text">
                                            <span class="s-first__n">1</span>
                                            <span class="s-first__title">{{ s.song }}</span>
                                            <span class="s-first__sub">{{ s.artist }}</span>
                                            <span class="s-first__sub">{{ s.plays }} {{ s.plays === 1 ? 'play' : 'plays' }}</span>
                                        </span>
                                    </button>
                                }
                                @for (t of topSongs.slice(1, 3); track t.path; let i = $index) {
                                    <button class="s-bar-row" (click)="playSongs(topSongs, i + 1)">
                                        <span class="s-bar-row__n">{{ i + 2 }}</span>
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
                    <button class="s-back" (click)="closeDrill()"><i icon="back"></i> {{ tab }}</button>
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
                        <ng-container *ngTemplateOutlet="list; context: { rows: shownRows, ranked: tab !== 'genres' }"></ng-container>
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
                    Compilation songs count toward the song's own artist. A song with several genres counts in each of them. Listens older
                    than about 12 months are shown as totals per calendar year. Every single listen is still kept, and is part of your
                    backups.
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
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M8 4v16M8 20l-4-4M8 20l4-4M16 20V4M16 4l-4 4M16 4l4 4" />
                            </svg>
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

            /* Summary: the big card, two picture tiles, then cards (weekdays, clock, artists, genres, songs) */
            .s-sum {
                /* Bars slide to their new size when the period changes. */
                --s-move: 0.5s cubic-bezier(0.3, 1, 0.4, 1);
                /* Bars that aren't the picked one. */
                --s-quiet: color-mix(in srgb, var(--m-text) 31%, var(--m-card));
                display: flex;
                flex-direction: column;
                gap: 12px;
                padding: 4px 16px 0;
            }
            .s-sum button {
                text-align: left;
                color: inherit;
            }
            /* Two equal picture tiles: genre and song. */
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
            .s-bar-row:active {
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
                font-size: 14px;
                color: var(--m-text2);
            }
            .s-kpi__body {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }
            .s-kpi__name {
                font-weight: 600;
                line-height: 1.15;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                font-variant-numeric: tabular-nums;
            }
            .s-kpi__name {
                font-size: var(--m-fs-20);
            }
            .s-kpi__sub {
                min-height: 16px;
                font-size: 12px;
                font-weight: 500;
                color: var(--m-text2);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .s-kpi__chev {
                font-size: 18px;
                color: var(--m-text2);
            }
            .s-kpi--pic .s-kpi__body {
                margin-top: -6px;
            }
            .s-kpi--pic .s-kpi__name {
                font-size: var(--m-fs-20);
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
                font-size: var(--m-fs-20);
                font-weight: 600;
            }
            .s-card__all {
                min-height: 48px;
                margin: -6px -6px -6px 0;
                padding: 0 6px;
                font-size: 14px;
                font-weight: 500;
                color: var(--m-accent-text) !important;
            }
            .s-card__note {
                padding: 0 16px;
                font-size: 14px;
                color: var(--m-text2);
            }
            .s-head {
                margin: 4px 0 0;
                padding: 0 16px;
                font-size: var(--m-fs-20);
                font-weight: 600;
                line-height: 1.3;
            }
            /* The big card */
            .s-star {
                --tint: color-mix(in srgb, var(--m-accent) 32%, #14181d);
                position: relative;
                overflow: hidden;
                border-radius: 28px;
                background: var(--tint);
                color: #fff;
            }
            .s-star__pic {
                position: relative;
                height: 220px;
                overflow: hidden;
            }
            .s-star__pic img,
            .s-star__pic app-mobile-album-art {
                display: block;
                width: 100%;
                height: 100%;
                aspect-ratio: auto;
                object-fit: cover;
                object-position: 50% 25%;
            }
            /* The photo melts into the card's color. */
            .s-star__pic::after {
                content: '';
                position: absolute;
                inset: 0 0 -1px;
                background: linear-gradient(
                    180deg,
                    transparent 40%,
                    color-mix(in srgb, var(--tint) 90%, transparent) 70%,
                    var(--tint) 100%
                );
            }
            .s-star__in {
                container-type: inline-size;
                position: relative;
                margin-top: -58px;
                padding: 0 20px 12px;
            }
            .s-star__main {
                display: flex;
                flex-direction: column;
                width: 100%;
            }
            .s-star__label {
                font-size: 16px;
                font-weight: 500;
            }
            .s-star__time {
                margin-left: -3px;
                /* 64px, or smaller when a long time wouldn't fit the card. */
                font-size: min(64px, calc(100cqw / (var(--len) * 0.6 * var(--m-ts))));
                font-weight: 600;
                line-height: 1.1;
                letter-spacing: -0.04em;
                white-space: nowrap;
            }
            .s-star__change {
                font-size: 14px;
                font-weight: 500;
                color: rgba(255, 255, 255, 0.85);
            }
            .s-star__foot {
                display: grid;
                grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr) minmax(0, 1fr);
                column-gap: 14px;
                margin-top: 16px;
                padding-top: 12px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }
            .s-star__foot button {
                display: flex;
                flex-direction: column;
                min-width: 0;
                min-height: 64px;
            }
            .s-star__foot span,
            .s-star__foot b {
                width: 100%;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .s-star__foot span {
                font-size: 14px;
                color: rgba(255, 255, 255, 0.85);
            }
            .s-star__foot b + span {
                font-size: 12px;
            }
            .s-star__foot b {
                font-size: 16px;
                font-weight: 600;
                line-height: 1.3;
            }

            /* Listening per weekday: each column is a button as tall as the chart. */
            .s-week {
                display: flex;
                height: calc(124px + 52px * var(--m-ts));
                padding: 12px 10px 4px;
            }
            .s-sum .s-week__day {
                flex: 1;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: flex-end;
                gap: 6px;
                min-width: 0;
            }
            .s-week__val {
                min-height: 18px;
                font-size: 14px;
                font-weight: 600;
                line-height: 1.3;
                white-space: nowrap;
            }
            .s-week__bar {
                width: 32px;
                max-width: 80%;
                border-radius: 8px 8px 3px 3px;
                background: var(--s-quiet);
                transition:
                    height var(--s-move),
                    background 0.2s;
            }
            .s-week__day.is-on .s-week__bar,
            .s-clock__hour > .is-on {
                background: var(--m-accent);
            }
            .s-week__name {
                font-size: 12px;
                font-weight: 500;
                color: var(--m-text2);
            }
            .s-week__day.is-on .s-week__name {
                color: var(--m-text);
            }

            /* Listening clock: 24 bars around the middle, midnight at the top. */
            .s-clock {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: center;
                gap: 6px;
                padding: 16px 8px 8px 12px;
            }
            .s-clock__face {
                position: relative;
                flex: none;
                width: 188px;
                height: 188px;
            }
            .s-clock__hour {
                position: absolute;
                left: 50%;
                top: 50%;
                width: 0;
                height: 0;
            }
            .s-clock__hour > span {
                position: absolute;
                left: -4px;
                bottom: 36px;
                width: 8px;
                border-radius: 3px;
                background: var(--s-quiet);
                transition:
                    height var(--s-move),
                    background 0.2s;
            }
            .s-clock__mid {
                position: absolute;
                inset: 58px;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                font-size: 12px;
                line-height: 1.3;
                color: var(--m-text2);
            }
            .s-clock__mid b {
                font-size: var(--m-fs-20);
                line-height: 1.2;
                color: var(--m-text);
            }
            .s-clock__n {
                position: absolute;
                font-size: 12px;
                font-weight: 500;
                line-height: 1.3;
                color: var(--m-text2);
            }
            .s-clock__n.is-0,
            .s-clock__n.is-12 {
                left: 0;
                right: 0;
                text-align: center;
            }
            .s-clock__n.is-0 {
                top: 0;
            }
            .s-clock__n.is-12 {
                bottom: 0;
            }
            .s-clock__n.is-6,
            .s-clock__n.is-18 {
                top: calc(50% - 8px);
            }
            .s-clock__n.is-6 {
                right: 4px;
            }
            .s-clock__n.is-18 {
                left: 0;
            }
            /* Beside the clock; under it when the phone's text is too big for that. */
            .s-clock__parts {
                flex: 1 1 calc(100px * var(--m-ts));
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .s-clock__parts button {
                display: flex;
                align-items: center;
                justify-content: space-between;
                min-height: 48px;
                padding: 0 8px;
                border-radius: 12px;
                font-size: 14px;
                color: var(--m-text2);
            }
            .s-clock__parts button.is-on {
                background: var(--m-card-hi);
                color: var(--m-text);
            }
            .s-clock__parts b {
                color: var(--m-text);
            }

            /* Genres: one bar split by share, then the names. */
            .s-split {
                display: flex;
                gap: 2px;
                height: 44px;
                margin: 10px 16px 6px;
                border-radius: 12px;
                overflow: hidden;
            }
            .s-split span {
                flex: 1 1 0;
                min-width: 4px;
                transition: flex-grow var(--s-move);
            }
            .s-split-names {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                column-gap: 28px;
                padding: 0 16px;
            }
            .s-split-names button {
                display: flex;
                align-items: center;
                gap: 8px;
                min-width: 0;
                min-height: 48px;
                font-size: 14px;
            }
            .s-split-names i {
                flex: none;
                width: 12px;
                height: 12px;
                border-radius: 4px;
            }
            .s-split-names span {
                flex: 1;
                min-width: 0;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            /* The most played song, with a big cover. */
            .s-first {
                display: flex;
                align-items: center;
                gap: 16px;
                width: 100%;
                padding: 8px 16px 12px;
            }
            .s-first:active {
                background: var(--m-card-hi);
            }
            .s-first__art {
                flex: none;
                width: 132px;
                height: 132px;
                border-radius: 12px;
                overflow: hidden;
                box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35);
            }
            .s-first__text {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
            }
            .s-first__n {
                font-size: 16px;
                font-weight: 600;
                color: var(--m-text2);
            }
            .s-first__title {
                display: -webkit-box;
                -webkit-box-orient: vertical;
                -webkit-line-clamp: 2;
                overflow: hidden;
                font-size: var(--m-fs-20);
                font-weight: 600;
                line-height: 1.25;
                overflow-wrap: anywhere;
            }
            .s-first__sub {
                font-size: 14px;
                color: var(--m-text2);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            @media (prefers-reduced-motion: reduce) {
                .s-sum {
                    --s-move: 0s;
                }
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
                font-weight: 600;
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
                font-size: 16px;
                font-weight: 500;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .s-bar-row__sub {
                margin-top: -4px;
                font-size: 14px;
                font-weight: 400;
                color: var(--m-text2);
            }
            .s-bar-row__num {
                flex: none;
                font-size: 14px;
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
                transition: width var(--s-move, 0s);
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

            /* Lists */
            .s-ranked {
                display: flex;
                align-items: center;
                justify-content: space-between;
                min-height: 48px;
                padding: 0 6px 0 16px;
                font-size: 14px;
                color: var(--m-text2);
            }
            .s-ranked button {
                display: flex;
                align-items: center;
                gap: 6px;
                min-height: 48px;
                padding: 0 10px;
                font-weight: 500;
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
                font-weight: 600;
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
                font-size: 14px;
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
                font-weight: 600;
                color: var(--m-accent-text);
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
    public week: WeekChart = { days: [], max: 0, top: -1, headline: '' };
    public clock: ClockChart = { hours: [], parts: [], max: 0, top: 0, label: '' };
    /** The day and part of the day tapped in the charts; until then, the ones with the most listening. */
    public pickedDay?: number;
    public pickedPart?: number;
    public readonly dayParts = DAY_PARTS;
    /** Morning first, night last. */
    public readonly partOrder = [1, 2, 3, 0];
    /** Under the listening time: the change since the stretch before, or the plays (short for the picture, long on screen). */
    public change: { text: string; long: string; up: boolean } = { text: '', long: '', up: false };
    public genreShare: string = '';
    public genreSplit: GenrePiece[] = [];
    private genreColors = new Map<string, string>();
    public topArtists: ArtistStat[] = [];
    public topSongs: SongStat[] = [];
    public topArtist?: ArtistStat;
    public topArtistPhoto: string = '';
    public topGenre: string = '–';
    /** The big card's color, from the top artist's photo or cover ('' = none read yet). */
    public heroTint = '';
    private heroTintFor = '';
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
        private zone: NgZone,
    ) {}

    public readonly fmtTime = formatPlaytime;

    public get emptyText(): string {
        return this.period === 'all'
            ? 'Nothing played yet. Your stats show up here once you have listened to some music.'
            : 'Nothing played in this period.';
    }

    public showHow = false;

    public readonly kinds: ListTab[] = ['artists', 'albums', 'songs', 'genres'];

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

    public get listenedLabel(): string {
        if (typeof this.period === 'number') return `You listened in ${this.period}`;
        return {
            week: 'You listened this week',
            month: 'You listened this month',
            year: 'You listened, past 12 months',
            all: 'You listened, all time',
        }[this.period];
    }

    public get shownDay(): number {
        return this.pickedDay ?? this.week.top;
    }

    public get shownPart(): number {
        return this.pickedPart ?? this.clock.top;
    }

    /** "2h 10m on Friday", or the average for longer periods. */
    public get dayText(): string {
        const day = this.week.days[this.shownDay];
        if (!day) return '';
        return this.period === 'week' ? `${day.value} on ${day.name}` : `${day.value} on an average ${day.name}`;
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
        this.pickedDay = undefined;
        this.pickedPart = undefined;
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
        this.genreSplit = this.splitGenres(r);
        this.genreShare = r.genres.length > 0 ? `${this.percent(r.genres[0].playtimeMs)} of listening` : '';
        this.change = this.changeLine();
        this.week = this.weekChart();
        this.clock = this.clockChart();
        const totals = r.songs.reduce((t, s) => ({ skips: t.skips + s.skips, rated: t.rated + s.rated }), { skips: 0, rated: 0 });
        this.overallSkip = formatSkipRatio(totals);

        for (const a of this.topArtists.slice(1)) void this.requestPhoto(a.key, a.artist);
        this.topArtistPhoto = this.topArtist ? (this.photos.get(this.topArtist.key) ?? '') : '';
        const wanted = this.topArtist;
        if (!wanted) return;
        if (this.topArtistPhoto) {
            void this.tintHeroAsync(wanted, this.topArtistPhoto);
            return;
        }
        void this.requestPhoto(wanted.key, wanted.artist).then((url) => {
            if (this.topArtist?.key !== wanted.key) return;
            this.topArtistPhoto = url;
            void this.tintHeroAsync(wanted, url);
        });
    }

    public onTopPhotoError(): void {
        this.topArtistPhoto = '';
        if (this.topArtist) void this.tintHeroAsync(this.topArtist, '');
    }

    private splitGenres(r: StatsReport): GenrePiece[] {
        const top = r.genres.slice(0, TOP).filter((g) => g.playtimeMs > 0);
        if (top.length === 0) return [];
        const colors = splitColors(
            top.map((g) => g.genre),
            this.genreColors,
        );
        const pieces = top.map((g, i) => ({ name: g.genre, ms: g.playtimeMs, color: colors[i] }));
        const other = r.playtimeMs - top.reduce((sum, g) => sum + g.playtimeMs, 0);
        // Under half a percent it would read "0%".
        if (other > r.playtimeMs / 200) pieces.push({ name: 'Other', ms: other, color: OTHER_COLOR });
        return pieces;
    }

    private changeLine(): { text: string; long: string; up: boolean } {
        const before = this.extras.previousMs;
        const now = this.report.playtimeMs;
        if (before !== undefined && before > 0) {
            const pct = Math.round(((now - before) / before) * 100);
            const week = this.period === 'week';
            const since = week ? 'last week' : 'prior 30 days';
            const sinceLong = week ? 'last week' : 'the 30 days before';
            if (pct === 0) return { text: `Same as ${since}`, long: `Same as ${sinceLong}`, up: false };
            return {
                text: `${pct > 0 ? '+' : '−'}${Math.abs(pct)}% vs ${since}`,
                long: `${Math.abs(pct)}% ${pct > 0 ? 'more' : 'less'} than ${sinceLong}`,
                up: pct > 0,
            };
        }
        const plays = this.playsText(this.report.plays);
        return { text: plays, long: plays, up: false };
    }

    private weekChart(): WeekChart {
        // A week has one of each day, so its bars are that day's listening. Longer periods show
        // the average per day: each weekday's total over how many of that weekday the period has.
        const perDay = this.period !== 'week';
        const ms = this.extras.weekdayMs.map((m, i) => (perDay ? m / Math.max(1, this.extras.weekdayCount[i] ?? 0) : m));
        const max = Math.max(0, ...ms);
        const top = max > 0 ? ms.indexOf(max) : -1;
        const days = ms.map((m, i) => ({
            name: WEEKDAYS[i],
            value: formatPlaytime(m),
            px: max > 0 ? Math.max(3, Math.round((m / max) * WEEK_BAR_PX)) : 3,
        }));
        const over = typeof this.period === 'number' && this.period < new Date().getFullYear();
        const headline =
            top < 0 ? '' : perDay ? `${WEEKDAYS[top]}s ${over ? 'were' : 'are'} your biggest day` : `${WEEKDAYS[top]} was your biggest day`;
        return { days, max, top, headline };
    }

    private clockChart(): ClockChart {
        const ms = this.extras.hourMs;
        const max = Math.max(0, ...ms);
        const total = ms.reduce((a, b) => a + b, 0);
        const hourName = (h: number): string => `${String(h).padStart(2, '0')}:00`;
        const sums = DAY_PARTS.map((_, p) => ms.slice(p * 6, p * 6 + 6).reduce((a, b) => a + b, 0));
        return {
            hours: ms.map((m, h) => ({ px: max > 0 ? Math.max(3, Math.round((m / max) * CLOCK_BAR_PX)) : 3, part: Math.floor(h / 6) })),
            parts: sums.map((sum, p) => {
                const hours = ms.slice(p * 6, p * 6 + 6);
                return {
                    percent: total > 0 ? Math.round((sum / total) * 100) : 0,
                    peak: sum > 0 ? hourName(p * 6 + hours.indexOf(Math.max(...hours))) : '–',
                };
            }),
            max,
            top: sums.indexOf(Math.max(...sums)),
            label: 'Listening time by hour: ' + ms.map((m, h) => `${hourName(h)} ${formatPlaytime(m)}`).join(', '),
        };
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

    /** Colors the big card from the top artist's photo, or from their cover without one. The old color stays until then. */
    private async tintHeroAsync(artist: ArtistStat, photo: string): Promise<void> {
        const key = photo || `cover:${artist.path}`;
        if (key === this.heroTintFor) return;
        this.heroTintFor = key;
        let tint = tintCache.get(key);
        if (tint === undefined) {
            const url = photo || (await this.coverUrlAsync(artist.path, 200));
            const color = url ? await imageMainColorAsync(url) : undefined;
            tint = color ? heroTint(color) : '';
            tintCache.set(key, tint);
        }
        if (this.heroTintFor === key) this.heroTint = tint;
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

    /** Where the album cover of a song in the library is, or '' if it has none. */
    private async coverUrlAsync(path: string | undefined, size: number): Promise<string> {
        const track = this.trackFor(path);
        if (!track) return '';
        try {
            const cached = this.metadata.getAlbumArtworkPath(track.albumKey);
            const url = cached ? toFileUrl(cached) : await this.metadata.createAlbumImageUrlAsync(track, size);
            return url === Constants.emptyImage ? '' : url;
        } catch {
            return '';
        }
    }

    /** The album cover of a song in the library, if it has one. */
    private async loadCoverAsync(path: string | undefined, size: number): Promise<HTMLImageElement | undefined> {
        const url = await this.coverUrlAsync(path, size);
        return url ? await loadImageAsync(url).catch(() => undefined) : undefined;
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
