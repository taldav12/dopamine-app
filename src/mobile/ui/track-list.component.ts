import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DoCheck, EventEmitter, Input, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { NgTemplateOutlet } from '@angular/common';
import { TrackModel } from '../../app/services/track/track-model';
import { PlaybackService } from '../../app/services/playback/playback.service';
import { IconComponent } from './icon.component';
import { KeepScrollDirective } from './keep-scroll.directive';
import { LyricMatch } from './lyrics-search';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { SongVolumeService } from './song-volume.service';
import { ROWS } from './text-scale';

export interface TrackMenuRequest {
    track: TrackModel;
    index: number;
}

/** Scrolling list of songs, with the page header passed as content above it. Tap plays from that song; long-press or ⋮ opens the song menu. */
@Component({
    selector: 'app-mobile-track-list',
    standalone: true,
    imports: [IconComponent, KeepScrollDirective, NgTemplateOutlet, ScrollingModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (plain) {
            @for (t of tracks; track t.path; let i = $index) {
                <ng-container *ngTemplateOutlet="row; context: { $implicit: t, index: i }"></ng-container>
            }
        } @else {
            <!-- One scrolling area: the page's header (if any) scrolls away above the songs. -->
            <div class="m-tracklist-scroll" cdkVirtualScrollingElement [appKeepScroll]="scrollKey">
                <ng-content></ng-content>
                <cdk-virtual-scroll-viewport class="m-tracklist" [itemSize]="lyric ? lyricRowHeight : rowHeight" [minBufferPx]="600" [maxBufferPx]="1200">
                    <ng-container *cdkVirtualFor="let t of tracks; let i = index; trackBy: trackByPath">
                        <ng-container *ngTemplateOutlet="row; context: { $implicit: t, index: i }"></ng-container>
                    </ng-container>
                </cdk-virtual-scroll-viewport>
                @if (tracks.length === 0) {
                    <div class="m-empty">{{ emptyText }}</div>
                }
                <div class="m-list-spacer"></div>
            </div>
        }

        <ng-template #row let-t let-i="index">
            <div
                class="m-track"
                [class.m-track--playing]="isPlaying(t)"
                [style.height.px]="lyric ? lyricRowHeight : null"
                (click)="play.emit(i)"
                (contextmenu)="$event.preventDefault(); menu.emit({ track: t, index: i })"
            >
                @if (cover && !showNumber) {
                    <div class="m-track__thumb">
                        @if (cover(t); as src) {
                            <img [src]="src" alt="" loading="lazy" />
                        } @else {
                            <i icon="note"></i>
                        }
                        @if (isPlaying(t)) {
                            <span class="m-track__thumb-playing"><i icon="volume"></i></span>
                        }
                    </div>
                } @else {
                    <div class="m-track__lead">
                        @if (isPlaying(t)) {
                            <i icon="volume"></i>
                        } @else if (showNumber) {
                            {{ t.number > 0 ? t.number : '' }}
                        } @else {
                            <i icon="note"></i>
                        }
                    </div>
                }
                <div class="m-track__text">
                    <div class="m-track__title">{{ t.title }}</div>
                    @if (subtitle(t) || volumeBadge(t)) {
                        <div class="m-track__sub">
                            @if (volumeBadge(t); as b) {
                                <span class="m-volbadge"><i icon="volume"></i>{{ b }}</span>
                            }
                            {{ subtitle(t) }}
                        </div>
                    }
                    @if (lyric?.(t); as l) {
                        <div class="m-track__lyric" dir="auto">{{ l.before }}<b>{{ l.hit }}</b>{{ l.after }}</div>
                    }
                </div>
                <div class="m-track__dur">{{ duration(t) }}</div>
                <button class="m-iconbtn" aria-label="Song options" (click)="$event.stopPropagation(); menu.emit({ track: t, index: i })">
                    <i icon="more"></i>
                </button>
            </div>
        </ng-template>
    `,
})
export class MobileTrackListComponent implements DoCheck {
    @Input() public tracks: TrackModel[] = [];
    @Input() public showNumber: boolean = false;
    /** Just the rows, for a few songs on a page that scrolls by itself. */
    @Input() public plain: boolean = false;
    /** The name its scroll position is remembered under. */
    @Input() public scrollKey: string = '';
    @Input() public emptyText: string = 'No songs';
    /** The line under the title; none when it's empty. */
    @Input() public subtitle: (t: TrackModel) => string = (t) => t.artists;
    @Input() public cover?: (t: TrackModel) => string;
    /** The line of the lyrics a song was found by, shown under it. */
    @Input() public lyric?: (t: TrackModel) => LyricMatch | undefined;
    @Output() public play: EventEmitter<number> = new EventEmitter();
    @Output() public menu: EventEmitter<TrackMenuRequest> = new EventEmitter();

    public readonly rowHeight: number = ROWS.song;
    public readonly lyricRowHeight: number = ROWS.lyric;

    public constructor(
        private playback: PlaybackService,
        private songVolumes: SongVolumeService,
        private mobileSettings: MobileSettingsStore,
        private library: MobileLibraryService,
        private cd: ChangeDetectorRef,
    ) {
        songVolumes.changed$.pipe(takeUntilDestroyed()).subscribe(() => cd.markForCheck());
    }

    private drawnFor: string = '';

    /**
     * The rows are drawn again only when something they show has changed: another song plays, the
     * library was read again, or the volume badges were switched on or off.
     */
    public ngDoCheck(): void {
        const now = `${this.library.version}|${this.mobileSettings.songVolumeBadges}|${this.playback.currentTrack?.path}`;
        if (now === this.drawnFor) return;
        this.drawnFor = now;
        this.cd.markForCheck();
    }

    /** "140%" next to songs whose own volume was changed, if the badges are switched on. */
    public volumeBadge(t: TrackModel): string {
        return this.mobileSettings.songVolumeBadges && this.songVolumes.isAdjusted(t.path) ? `${this.songVolumes.get(t.path)}%` : '';
    }

    public trackByPath = (_: number, t: TrackModel): string => t.path;

    public isPlaying(t: TrackModel): boolean {
        return this.playback.currentTrack?.path === t.path;
    }

    public duration(t: TrackModel): string {
        const s = Math.round(t.durationInMilliseconds / 1000);
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
}
