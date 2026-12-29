import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    EventEmitter,
    Input,
    OnChanges,
    Output,
    SimpleChanges,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    ArtistStat,
    formatPlaytime,
    NO_EXTRAS,
    SongStat,
    StatsExtras,
    StatsPeriod,
    StatsReport,
} from '../../app/services/play-history/play-stats';
import { MobileAlbumArtComponent } from './album-art.component';
import { heroTint, imageMainColorAsync } from './art-colors';
import { GenreTreeService } from './genre-tree.service';
import { genreIconStyle } from './genre-icons';
import { IconComponent } from './icon.component';
import {
    changeLine,
    ClockChart,
    clockChart,
    DAY_PARTS,
    EMPTY_REPORT,
    EQ_BLOCKS,
    GenrePiece,
    genrePieces,
    listenedLabel,
    newText,
    percentOf,
    TOP,
    WeekChart,
    weekChart,
} from './stats-figures';
import { StatsMediaService } from './stats-media.service';

/** The day and part of the day tapped in the charts; until then, the ones with the most listening. */
export interface StatsPicks {
    day?: number;
    part?: number;
}

/** The equalizer's blocks from the bottom up, in the genre pictures' colors: purple, teal, mint. */
const EQ_COLORS = Array.from({ length: EQ_BLOCKS }, (_, i) => {
    const at = Math.round((i / (EQ_BLOCKS - 1)) * 200);
    return at <= 100 ? `color-mix(in srgb, #2cc9d3 ${at}%, #a855f7)` : `color-mix(in srgb, #3bfcab ${at - 100}%, #2cc9d3)`;
});

/** Card colors already read from photos and covers, by url ('' = couldn't read). */
const tintCache = new Map<string, string>();

/**
 * The Summary half of Stats: the big card with the listening time over the top artist's photo,
 * then genre, song, weekday, clock, artist and song cards.
 */
@Component({
    selector: 'app-mobile-stats-summary',
    standalone: true,
    imports: [IconComponent, MobileAlbumArtComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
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
                                [track]="media.trackFor(topArtist.path)"
                                [label]="topArtist.artist"
                                [size]="800"
                            ></app-mobile-album-art>
                        }
                    }
                </div>
                <div class="s-star__in">
                    <button class="s-star__main" (click)="openList.emit('songs')">
                        <span class="s-star__label">{{ listenedLabel }}</span>
                        <span class="s-star__time" [style.--len]="fmtTime(report.playtimeMs).length">{{ fmtTime(report.playtimeMs) }}</span>
                        <span class="s-star__change">{{ change }}</span>
                    </button>
                    <div class="s-star__foot">
                        <button (click)="topArtist && openArtist.emit(topArtist)">
                            <span>Top artist</span>
                            <b>{{ topArtist?.artist ?? '–' }}</b>
                            <span>{{ topArtist ? fmtTime(topArtist.playtimeMs) : '' }}</span>
                        </button>
                        <button (click)="openList.emit('artists')">
                            <span>Artists</span>
                            <b>{{ report.artists.length.toLocaleString() }}</b>
                            <span>{{ newText(extras.newArtists) }}</span>
                        </button>
                        <button (click)="openList.emit('songs')">
                            <span>Songs</span>
                            <b>{{ report.songs.length.toLocaleString() }}</b>
                            <span>{{ newText(extras.newSongs) }}</span>
                        </button>
                    </div>
                </div>
            </section>

            <div class="s-kpis">
                <button class="s-kpi s-kpi--pic" (click)="openList.emit('genres')">
                    <span class="s-kpi__top">
                        <span class="s-kpi__label">Top genre</span>
                        <i icon="right" class="s-kpi__chev" aria-hidden="true"></i>
                    </span>
                    <span class="s-kpi__body">
                        <span class="s-kpi__name">{{ topGenre }}</span>
                        <span class="s-kpi__sub">{{ genreShare }}</span>
                    </span>
                    @if (report.mainGenres[0]) {
                        <span class="s-kpi__pic" [style]="genreStyle(topGenre)"></span>
                    } @else {
                        <span class="s-kpi__pic"></span>
                    }
                </button>
                <button class="s-kpi s-kpi--pic" (click)="topSongs.length && play.emit({ songs: topSongs, index: 0 })">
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
                            <app-mobile-album-art [track]="media.trackFor(s.path)" [label]="s.album" [size]="400"></app-mobile-album-art>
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
                                (click)="picked.day = i"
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
                                <button [class.is-on]="p === shownPart" [attr.aria-pressed]="p === shownPart" (click)="picked.part = p">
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
                    <button class="s-card__all" (click)="openList.emit('artists')">See all</button>
                </div>
                @for (a of topArtists; track $index; let i = $index) {
                    <button class="s-bar-row" (click)="openArtist.emit(a)">
                        <span class="s-bar-row__n">{{ i + 1 }}</span>
                        <span class="s-bar-row__thumb is-round">
                            @if (media.photos.get(a.key)) {
                                <img [src]="media.photos.get(a.key)" alt="" />
                            } @else {
                                <app-mobile-album-art
                                    [track]="media.trackFor(a.path)"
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
                            <span class="s-track"><span [style.width.%]="share(a.playtimeMs, topArtists[0].playtimeMs)"></span></span>
                        </span>
                    </button>
                }
            </div>

            @if (genreSplit.length > 0) {
                <section class="s-card">
                    <div class="s-card__h">
                        <h3>Top genres</h3>
                        <button class="s-card__all" (click)="openList.emit('genres')">See all</button>
                    </div>
                    <div class="s-eq" role="group" aria-label="Listening by genre">
                        @for (g of genreSplit; track $index) {
                            <button
                                class="s-eq__col"
                                [class.is-on]="g === shownGenre"
                                [attr.aria-pressed]="g === shownGenre"
                                [attr.aria-label]="g.name + ', ' + percent(g.ms)"
                                (click)="openGenre = g.name"
                            >
                                <span class="s-eq__bar">
                                    @for (color of eqColors; track $index) {
                                        <span [style.background]="$index < g.lit ? color : null"></span>
                                    }
                                </span>
                                <span class="s-eq__pic" [class.is-four]="g.pictures.length > 1">
                                    @for (name of g.pictures; track $index) {
                                        <span [style]="genreStyle(name)"></span>
                                    }
                                </span>
                                <b>{{ percent(g.ms) }}</b>
                                <span class="s-eq__name" dir="auto">{{ g.label }}</span>
                            </button>
                        }
                    </div>
                    @if (shownGenre; as g) {
                        <div class="s-kinds" aria-live="polite">
                            <div class="s-kinds__h">
                                <span dir="auto">{{ g.name }}</span>
                                <b>{{ percent(g.ms) }}</b>
                            </div>
                            @for (k of g.kinds; track $index) {
                                <div>
                                    <span dir="auto">{{ k.name }}</span>
                                    <span class="s-kinds__bar"><span [style.width.%]="share(k.ms, longestKind(g))"></span></span>
                                    <b>{{ percent(k.ms) }}</b>
                                </div>
                            } @empty {
                                <div class="s-kinds__none">No smaller genres in your listening</div>
                            }
                        </div>
                    }
                </section>
            }

            <div class="s-card">
                <div class="s-card__h">
                    <h3>Top songs</h3>
                    <button class="s-card__all" (click)="openList.emit('songs')">See all</button>
                </div>
                @if (topSongs[0]; as s) {
                    <button class="s-first" (click)="play.emit({ songs: topSongs, index: 0 })">
                        <span class="s-first__art">
                            <app-mobile-album-art [track]="media.trackFor(s.path)" [label]="s.album" [size]="400"></app-mobile-album-art>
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
                    <button class="s-bar-row" (click)="play.emit({ songs: topSongs, index: i + 1 })">
                        <span class="s-bar-row__n">{{ i + 2 }}</span>
                        <span class="s-bar-row__thumb">
                            <app-mobile-album-art [track]="media.trackFor(t.path)" [label]="t.song" [size]="120"></app-mobile-album-art>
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
    `,
    styles: [
        `
            :host {
                display: contents;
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

            /* Genres: an equalizer on the genre pictures, then what's in the picked one. */
            .s-eq {
                display: flex;
                justify-content: center;
                padding: 10px 10px 0;
            }
            .s-sum .s-eq__col {
                flex: 1 1 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                min-width: 0;
                max-width: 72px;
                padding: 6px 3px 8px;
                border-radius: 14px;
                text-align: center;
                transition: background 0.15s;
            }
            .s-eq__col.is-on {
                background: var(--m-card-hi);
            }
            .s-eq__bar {
                display: flex;
                flex-direction: column-reverse;
                gap: 3px;
                width: 100%;
                margin-bottom: 8px;
            }
            .s-eq__bar span {
                height: 10px;
                border-radius: 3px;
                background: color-mix(in srgb, var(--m-text) 9%, transparent);
                transition: background var(--s-move);
            }
            .s-eq__pic {
                display: grid;
                width: 100%;
                aspect-ratio: 1;
                border-radius: 10px;
                overflow: hidden;
                background: var(--m-card-hi);
            }
            .s-eq__pic.is-four {
                grid-template: 1fr 1fr / 1fr 1fr;
            }
            .s-eq__col b {
                margin-top: 7px;
                font-size: 16px;
                font-weight: 600;
                line-height: 1.2;
            }
            .s-eq__name {
                width: calc(100% + 6px);
                font-size: 12px;
                line-height: 1.35;
                color: var(--m-text2);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .s-kinds {
                padding: 14px 16px 6px;
            }
            .s-kinds > div {
                display: flex;
                align-items: center;
                gap: 12px;
                min-height: 34px;
                font-size: 14px;
            }
            .s-kinds > div > span:first-child {
                flex: none;
                width: 42%;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .s-kinds > .s-kinds__h {
                font-size: 16px;
                font-weight: 600;
            }
            .s-kinds > .s-kinds__h > span:first-child {
                flex: 1;
                width: auto;
            }
            .s-kinds > .s-kinds__none {
                color: var(--m-text2);
            }
            .s-kinds__bar {
                flex: 1;
                height: 8px;
                border-radius: 4px;
                overflow: hidden;
                background: var(--m-card-hi);
            }
            .s-kinds__bar span {
                display: block;
                height: 100%;
                border-radius: 4px;
                background: linear-gradient(90deg, #2cc9d3, #3bfcab);
                transition: width var(--s-move);
            }
            .s-kinds b {
                flex: none;
                min-width: 34px;
                text-align: right;
                font-weight: 500;
                font-variant-numeric: tabular-nums;
            }
            .s-kinds__h b {
                font-weight: 600;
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
        `,
    ],
})
export class MobileStatsSummaryComponent implements OnChanges {
    @Input() public report: StatsReport = EMPTY_REPORT;
    @Input() public extras: StatsExtras = NO_EXTRAS;
    @Input() public period: StatsPeriod = 'all';
    @Input() public picked: StatsPicks = {};
    /** Songs may have come into the library, so covers are looked for again. */
    @Input() public libraryVersion: number = 0;
    @Output() public openList: EventEmitter<'artists' | 'songs' | 'genres'> = new EventEmitter();
    @Output() public openArtist: EventEmitter<ArtistStat> = new EventEmitter();
    @Output() public play: EventEmitter<{ songs: SongStat[]; index: number }> = new EventEmitter();

    public readonly fmtTime = formatPlaytime;
    public readonly newText = newText;
    public readonly genreStyle = genreIconStyle;
    public readonly dayParts = DAY_PARTS;
    public readonly eqColors = EQ_COLORS;
    /** Morning first, night last. */
    public readonly partOrder = [1, 2, 3, 0];

    public week: WeekChart = { days: [], max: 0, top: -1, headline: '' };
    public clock: ClockChart = { hours: [], parts: [], max: 0, top: 0, label: '' };
    /** Under the listening time: the change since the stretch before, or the plays. */
    public change: string = '';
    public listenedLabel: string = '';
    public genreShare: string = '';
    public genreSplit: GenrePiece[] = [];
    /** The genre tapped in the equalizer; until then, the first one's kinds show. */
    public openGenre: string = '';
    public topArtists: ArtistStat[] = [];
    public topSongs: SongStat[] = [];
    public topArtist?: ArtistStat;
    public topArtistPhoto: string = '';
    public topGenre: string = '–';
    /** The big card's color, from the top artist's photo or cover ('' = none read yet). */
    public heroTint: string = '';
    private heroTintFor: string = '';

    public constructor(
        public media: StatsMediaService,
        private genres: GenreTreeService,
        private cd: ChangeDetectorRef,
    ) {
        media.photoFound$.pipe(takeUntilDestroyed()).subscribe(() => cd.markForCheck());
    }

    public ngOnChanges(changes: SimpleChanges): void {
        if (changes['report'] || changes['extras'] || changes['period']) this.build();
    }

    public get shownDay(): number {
        return this.picked.day ?? this.week.top;
    }

    public get shownPart(): number {
        return this.picked.part ?? this.clock.top;
    }

    /** "2h 10m on Friday", or the average for longer periods. */
    public get dayText(): string {
        const day = this.week.days[this.shownDay];
        if (!day) return '';
        return this.period === 'week' ? `${day.value} on ${day.name}` : `${day.value} on an average ${day.name}`;
    }

    private build(): void {
        const r = this.report;
        this.topArtists = r.artists.slice(0, TOP);
        this.topSongs = r.songs.slice(0, TOP);
        this.topArtist = r.artists[0];
        this.topGenre = r.mainGenres[0]?.genre ?? '–';
        this.genreSplit = genrePieces(r, this.genres.tree);
        this.genreShare = r.mainGenres.length > 0 ? `${this.percent(r.mainGenres[0].playtimeMs)} of listening` : '';
        this.change = changeLine(r, this.extras, this.period).long;
        this.listenedLabel = listenedLabel(this.period);
        this.week = weekChart(this.extras, this.period);
        this.clock = clockChart(this.extras);

        for (const a of this.topArtists.slice(1)) void this.media.requestPhoto(a.key, a.artist);
        const wanted = this.topArtist;
        this.topArtistPhoto = wanted ? (this.media.photos.get(wanted.key) ?? '') : '';
        if (!wanted) return;
        if (this.topArtistPhoto) {
            void this.tintHeroAsync(wanted, this.topArtistPhoto);
            return;
        }
        void this.media.requestPhoto(wanted.key, wanted.artist).then((url) => {
            if (this.topArtist?.key !== wanted.key) return;
            this.topArtistPhoto = url;
            this.cd.markForCheck();
            void this.tintHeroAsync(wanted, url);
        });
    }

    public onTopPhotoError(): void {
        this.topArtistPhoto = '';
        if (this.topArtist) void this.tintHeroAsync(this.topArtist, '');
    }

    /** A bar's length in percent of the longest one. */
    public share(value: number, max: number): number {
        return max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
    }

    public get shownGenre(): GenrePiece | undefined {
        return this.genreSplit.find((g) => g.name === this.openGenre) ?? this.genreSplit[0];
    }

    public longestKind(g: GenrePiece): number {
        return Math.max(...g.kinds.map((k) => k.ms));
    }

    /** Share of the period's listening time, as "34%". */
    public percent(ms: number): string {
        return percentOf(ms, this.report);
    }

    /** Colors the big card from the top artist's photo, or from their cover without one. The old color stays until then. */
    private async tintHeroAsync(artist: ArtistStat, photo: string): Promise<void> {
        const key = photo || `cover:${artist.path}`;
        if (key === this.heroTintFor) return;
        this.heroTintFor = key;
        let tint = tintCache.get(key);
        if (tint === undefined) {
            const url = photo || (await this.media.coverUrlAsync(artist.path, 200));
            const color = url ? await imageMainColorAsync(url) : undefined;
            tint = color ? heroTint(color) : '';
            tintCache.set(key, tint);
        }
        if (this.heroTintFor !== key) return;
        this.heroTint = tint;
        this.cd.markForCheck();
    }
}
