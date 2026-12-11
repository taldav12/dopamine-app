import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { TrackModel } from '../../app/services/track/track-model';
import { PlaybackService } from '../../app/services/playback/playback.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { SongVolumeService } from './song-volume.service';

export interface TrackMenuRequest {
    track: TrackModel;
    index: number;
}

/** Scrolling list of songs, with the page header passed as content above it. Tap plays from that song; long-press or ⋮ opens the song menu. */
@Component({
    selector: 'app-mobile-track-list',
    standalone: true,
    imports: [ScrollingModule],
    changeDetection: ChangeDetectionStrategy.Default,
    template: `
        <!-- One scrolling area: the page's header (if any) scrolls away above the songs. -->
        <div class="m-tracklist-scroll" cdkVirtualScrollingElement>
            <ng-content></ng-content>
            <cdk-virtual-scroll-viewport class="m-tracklist" [itemSize]="58" [minBufferPx]="600" [maxBufferPx]="1200">
                <div
                    *cdkVirtualFor="let t of tracks; let i = index; trackBy: trackByPath"
                    class="m-track"
                    [class.m-track--playing]="isPlaying(t)"
                    (click)="play.emit(i)"
                    (contextmenu)="$event.preventDefault(); menu.emit({ track: t, index: i })"
                >
                    @if (cover && !showNumber) {
                        <div class="m-track__thumb">
                            @if (cover(t); as src) {
                                <img [src]="src" alt="" loading="lazy" />
                            } @else {
                                <i class="las la-music"></i>
                            }
                            @if (isPlaying(t)) {
                                <span class="m-track__thumb-playing"><i class="las la-volume-up"></i></span>
                            }
                        </div>
                    } @else {
                        <div class="m-track__lead">
                            @if (isPlaying(t)) {
                                <i class="las la-volume-up"></i>
                            } @else if (showNumber) {
                                {{ t.number > 0 ? t.number : '' }}
                            } @else {
                                <i class="las la-music"></i>
                            }
                        </div>
                    }
                    <div class="m-track__text">
                        <div class="m-track__title">{{ t.title }}</div>
                        <div class="m-track__sub">
                            @if (volumeBadge(t); as b) {
                                <span class="m-volbadge"><i class="las la-volume-up"></i>{{ b }}</span>
                            }
                            {{ subtitle ? subtitle(t) : t.artists }}
                        </div>
                    </div>
                    <div class="m-track__dur">{{ duration(t) }}</div>
                    <button class="m-iconbtn" aria-label="Song options" (click)="$event.stopPropagation(); menu.emit({ track: t, index: i })">
                        <i class="las la-ellipsis-v"></i>
                    </button>
                </div>
                @if (tracks.length === 0) {
                    <div class="m-empty">{{ emptyText }}</div>
                }
            </cdk-virtual-scroll-viewport>
            <div class="m-list-spacer"></div>
        </div>
    `,
})
export class MobileTrackListComponent {
    @Input() public tracks: TrackModel[] = [];
    @Input() public showNumber: boolean = false;
    @Input() public emptyText: string = 'No songs';
    @Input() public subtitle?: (t: TrackModel) => string;
    @Input() public cover?: (t: TrackModel) => string;
    @Output() public play: EventEmitter<number> = new EventEmitter();
    @Output() public menu: EventEmitter<TrackMenuRequest> = new EventEmitter();

    public constructor(
        private playback: PlaybackService,
        private songVolumes: SongVolumeService,
        private mobileSettings: MobileSettingsStore,
    ) {}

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
