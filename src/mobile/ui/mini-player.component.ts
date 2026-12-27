import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, NgZone, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import { PlaybackProgress } from '../../app/services/playback/playback-progress';
import { PlaybackService } from '../../app/services/playback/playback.service';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileAlbumArtComponent } from './album-art.component';
import { IconComponent } from './icon.component';
import { MobileLibraryService } from './mobile-library.service';
import { SongLinesComponent } from './song-lines.component';

/** The playing song above the tabs: tap to open the player, swipe to skip. Its looks are in shell-styles/_dock.scss. */
@Component({
    selector: 'app-mobile-mini-player',
    standalone: true,
    imports: [IconComponent, MobileAlbumArtComponent, SongLinesComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div
            class="m-mini"
            [style.background]="tint || null"
            role="button"
            aria-label="Open now playing"
            (click)="tap()"
            (pointerdown)="pointerDown($event)"
            (pointermove)="pointerMove($event)"
            (pointerup)="pointerUp($event)"
            (pointercancel)="pointerCancel()"
        >
            <div class="m-mini__progress"><div [style.width.%]="progressPercent"></div></div>
            <div class="m-mini__swipe">
                <div class="m-mini__slider" [class.is-settling]="swipe.settling" [style.transform]="'translateX(' + swipe.dx + 'px)'">
                    @if (swipe.previous; as p) {
                        <div class="m-mini__song m-mini__song--prev" aria-hidden="true">
                            <app-mobile-album-art class="m-mini__art" [track]="p"></app-mobile-album-art>
                            <app-mobile-song-lines
                                class="m-mini__text"
                                [title]="p.title"
                                [artist]="library.performerOf(p)"
                                [still]="true"
                            ></app-mobile-song-lines>
                        </div>
                    }
                    <div class="m-mini__song">
                        <app-mobile-album-art class="m-mini__art" [track]="track"></app-mobile-album-art>
                        <app-mobile-song-lines
                            class="m-mini__text"
                            [title]="track.title"
                            [artist]="library.performerOf(track)"
                            [still]="covered"
                        ></app-mobile-song-lines>
                    </div>
                    @if (swipe.next; as n) {
                        <div class="m-mini__song m-mini__song--next" aria-hidden="true">
                            <app-mobile-album-art class="m-mini__art" [track]="n"></app-mobile-album-art>
                            <app-mobile-song-lines
                                class="m-mini__text"
                                [title]="n.title"
                                [artist]="library.performerOf(n)"
                                [still]="true"
                            ></app-mobile-song-lines>
                        </div>
                    }
                </div>
            </div>
            <div class="m-mini__buttons">
                <button
                    class="m-iconbtn m-iconbtn--big"
                    aria-label="Previous"
                    (click)="$event.stopPropagation(); playback.playPreviousAsync()"
                >
                    <i icon="previous-slim"></i>
                </button>
                <button
                    class="m-iconbtn m-iconbtn--big"
                    [attr.aria-label]="playback.canPause ? 'Pause' : 'Play'"
                    (click)="$event.stopPropagation(); playback.togglePlaybackAsync()"
                >
                    <i [icon]="playback.canPause ? 'pause-slim' : 'play-slim'"></i>
                </button>
                <button class="m-iconbtn m-iconbtn--big" aria-label="Next" (click)="$event.stopPropagation(); playback.playNextAsync()">
                    <i icon="next-slim"></i>
                </button>
            </div>
        </div>
    `,
    styles: [':host { display: contents; }'],
})
export class MobileMiniPlayerComponent {
    @Input({ required: true }) public track!: TrackModel;
    /** The color of the song's cover. */
    @Input() public tint: string = '';
    /** Now playing is open over it. */
    @Input() public covered: boolean = false;
    @Output() public open: EventEmitter<void> = new EventEmitter();
    private progress: PlaybackProgress;

    public constructor(
        public playback: PlaybackService,
        public library: MobileLibraryService,
        private zone: NgZone,
        private cd: ChangeDetectorRef,
    ) {
        this.progress = playback.progress;
        playback.progressChanged$.pipe(takeUntilDestroyed()).subscribe((p) => {
            this.progress = p;
            cd.markForCheck();
        });
        merge(playback.playbackStarted$, playback.playbackPaused$, playback.playbackResumed$, playback.playbackStopped$)
            .pipe(takeUntilDestroyed())
            .subscribe(() => cd.markForCheck());
    }

    public get progressPercent(): number {
        return this.progress.totalSeconds > 0 ? (100 * this.progress.progressSeconds) / this.progress.totalSeconds : 0;
    }

    // ---- Mini player swipe: drag the song left for the next one, right for the previous one ----

    public swipe: { dx: number; settling: boolean; previous?: TrackModel; next?: TrackModel } = { dx: 0, settling: false };
    private pointer?: { id: number; x0: number; y0: number; t0: number; width: number; dragging: boolean };
    private dragged: boolean = false;
    private static readonly gap: number = 16;

    public tap(): void {
        if (this.dragged) {
            this.dragged = false;

            return;
        }
        this.open.emit();
    }

    public pointerDown(e: PointerEvent): void {
        this.dragged = false;
        const target = e.target as HTMLElement;
        if (this.swipe.settling || target.closest('button') != undefined || (e.pointerType === 'mouse' && e.button !== 0)) {
            return;
        }
        const swipeArea = (e.currentTarget as HTMLElement).querySelector('.m-mini__swipe');
        const width: number = swipeArea?.clientWidth ?? 0;
        if (width <= 0) {
            return;
        }
        this.pointer = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, width, dragging: false };
    }

    public pointerMove(e: PointerEvent): void {
        const p = this.pointer;
        if (p == undefined || p.id !== e.pointerId) {
            return;
        }
        let dx: number = e.clientX - p.x0;
        const dy: number = e.clientY - p.y0;
        if (!p.dragging) {
            if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
                this.pointer = undefined;

                return;
            }
            if (Math.abs(dx) < 8) {
                return;
            }
            p.dragging = true;
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            this.swipe = { dx: 0, settling: false, previous: this.playback.trackBeforeCurrent, next: this.playback.trackAfterCurrent };
        }
        // Nothing on that side: the song only gives a little, like a rubber band.
        if ((dx > 0 && this.swipe.previous == undefined) || (dx < 0 && this.swipe.next == undefined)) {
            dx = dx * 0.25;
        }
        this.swipe.dx = Math.max(-p.width, Math.min(p.width, dx));
    }

    public pointerUp(e: PointerEvent): void {
        const p = this.pointer;
        this.pointer = undefined;
        if (p == undefined || p.id !== e.pointerId || !p.dragging) {
            return;
        }
        this.dragged = true;
        const dx: number = this.swipe.dx;
        // Past a third of the way, or a quick flick, skips.
        const flick: boolean = e.timeStamp - p.t0 < 250 && Math.abs(dx) > 40;
        const far: boolean = Math.abs(dx) > p.width / 3 || flick;
        if (far && dx < 0 && this.swipe.next != undefined) {
            this.finishSwipe(-(p.width + MobileMiniPlayerComponent.gap), () => this.playback.playNextAsync());
        } else if (far && dx > 0 && this.swipe.previous != undefined) {
            this.finishSwipe(p.width + MobileMiniPlayerComponent.gap, () => this.playback.playTrackBeforeCurrentAsync());
        } else {
            this.finishSwipe(0);
        }
    }

    public pointerCancel(): void {
        const p = this.pointer;
        this.pointer = undefined;
        if (p?.dragging) {
            this.finishSwipe(0);
        }
    }

    /** Slides the song to `dx` (off to one side, or back to the middle), then skips if asked. */
    private finishSwipe(dx: number, skip?: () => Promise<void>): void {
        this.swipe.settling = true;
        this.swipe.dx = dx;
        setTimeout(
            () =>
                this.zone.run(async () => {
                    try {
                        if (skip != undefined) {
                            await skip();
                        }
                    } finally {
                        this.swipe = { dx: 0, settling: false };
                        this.cd.markForCheck();
                    }
                }),
            220,
        );
    }
}
