import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { StatsSort } from '../../app/services/play-history/play-stats';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileAlbumArtComponent } from './album-art.component';
import { StatsMediaService } from './stats-media.service';

/** One line in a ranked list, whatever it lists. */
export interface StatsRow {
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

/** A ranked list in Stats: artists, albums, songs or genres, with their pictures, listening time and plays. */
@Component({
    selector: 'app-mobile-stats-list',
    standalone: true,
    imports: [MobileAlbumArtComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="s-list">
            @if (ranked) {
                <div class="s-ranked">
                    <span>Ranked by</span>
                    <button
                        [attr.aria-label]="'Ranked by ' + sortLabel + ', tap to change'"
                        (click)="sortChange.emit(sort === 'playtime' ? 'plays' : 'playtime')"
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
                        @if (r.photoFor && media.photos.get(r.photoFor)) {
                            <img [src]="media.photos.get(r.photoFor)" alt="" />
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
    `,
    styles: [
        `
            :host {
                display: contents;
            }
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
        `,
    ],
})
export class MobileStatsListComponent {
    @Input() public rows: StatsRow[] = [];
    /** With the "Ranked by" button on top. */
    @Input() public ranked: boolean = false;
    @Input() public sort: StatsSort = 'playtime';
    @Output() public sortChange: EventEmitter<StatsSort> = new EventEmitter();

    public constructor(
        public media: StatsMediaService,
        cd: ChangeDetectorRef,
    ) {
        media.photoFound$.pipe(takeUntilDestroyed()).subscribe(() => cd.markForCheck());
    }

    public get sortLabel(): string {
        return this.sort === 'playtime' ? 'Listening time' : 'Plays';
    }
}
