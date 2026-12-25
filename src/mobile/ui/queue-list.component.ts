import {
    AfterViewInit,
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    ElementRef,
    EventEmitter,
    Input,
    NgZone,
    OnChanges,
    OnDestroy,
    Output,
    SimpleChanges,
} from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { PlaybackService } from '../../app/services/playback/playback.service';
import { TrackModel } from '../../app/services/track/track-model';
import { IconComponent } from './icon.component';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { growWindow, RowWindow, windowAround } from './row-window';
import { SongVolumeService } from './song-volume.service';
import { SwipeAwayDirective } from './swipe-away.directive';
import { ROWS } from './text-scale';
import { TrackMenuRequest } from './track-list.component';

/** How far a song can be dragged in one go, in rows. */
const DRAG_ROWS = 200;

/**
 * The queue in the player. It can hold the whole library, so only the songs near the ones on screen
 * are on the page (the space of the others is kept free), and it's only redrawn when an input changes.
 */
@Component({
    selector: 'app-mobile-queue-list',
    standalone: true,
    imports: [IconComponent, CdkDropList, CdkDrag, CdkDragHandle, SwipeAwayDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    styles: [':host { display: block; height: 100%; }'],
    template: `
        <div class="m-np__queue" cdkDropList cdkDropListLockAxis="y" [class.is-dragging]="dragging" (cdkDropListDropped)="move($event)">
            <div [style.height.px]="rows.first * rowHeight"></div>
            @for (q of shown; track q) {
                @let i = rows.first + $index;
                <!-- Swipe a song away to remove it; hold it for its menu. -->
                <div
                    class="m-track m-swipe"
                    cdkDrag
                    [cdkDragData]="q"
                    cdkDragPreviewContainer="parent"
                    cdkDragBoundary=".m-np__queue"
                    (cdkDragStarted)="dragging = true"
                    [class.m-track--playing]="i === current"
                    [class.is-played]="i < current"
                    [appSwipeAway]="i !== current"
                    (swipedAway)="removed.emit(q)"
                    (click)="play(q)"
                    (contextmenu)="openMenu($event, q, i)"
                >
                    <div class="m-swipe__behind" aria-hidden="true"><i icon="delete"></i></div>
                    <div class="m-swipe__front">
                        <div class="m-track__lead">
                            @if (i === current) {
                                <i icon="volume"></i>
                            } @else {
                                {{ i + 1 }}
                            }
                        </div>
                        <div class="m-track__text">
                            <div class="m-track__title">{{ q.title }}</div>
                            <div class="m-track__sub">
                                @if (volumeBadge(q); as b) {
                                    <span class="m-volbadge"><i icon="volume"></i>{{ b }}</span>
                                }
                                {{ library.performerOf(q) }}
                            </div>
                        </div>
                        <div
                            class="m-np__grip"
                            cdkDragHandle
                            data-no-swipe
                            aria-label="Drag to move"
                            (pointerdown)="prepareToDrag(i)"
                            (click)="$event.stopPropagation()"
                        >
                            <i icon="grip"></i>
                        </div>
                    </div>
                </div>
            }
            @if (!dragging) {
                <div [style.height.px]="(queue.length - rows.last) * rowHeight"></div>
            }
        </div>
    `,
})
export class MobileQueueListComponent implements OnChanges, AfterViewInit, OnDestroy {
    /** The songs in playing order: a new list whenever the queue changes. */
    @Input() public queue: readonly TrackModel[] = [];
    /** Where the playing song is in it (-1 when it isn't). */
    @Input() public current: number = -1;
    /** Changes when what the rows say may have changed: song details, volume badges. */
    @Input() public details: string = '';
    /** A song was swiped out of the queue. */
    @Output() public removed: EventEmitter<TrackModel> = new EventEmitter();
    /** Open the song menu for a song in the queue. */
    @Output() public menu: EventEmitter<TrackMenuRequest> = new EventEmitter();

    public rows: RowWindow = { first: 0, last: 0 };
    public shown: readonly TrackModel[] = [];
    public rowHeight: number = ROWS.song + 4;
    /** A song is being dragged; taps that end a drag don't play anything. */
    public dragging: boolean = false;
    private check?: ReturnType<typeof setTimeout>;

    public constructor(
        public library: MobileLibraryService,
        private playback: PlaybackService,
        private songVolumes: SongVolumeService,
        private mobileSettings: MobileSettingsStore,
        private host: ElementRef<HTMLElement>,
        private zone: NgZone,
        private changes: ChangeDetectorRef,
    ) {}

    private get list(): HTMLElement {
        return this.host.nativeElement.firstElementChild as HTMLElement;
    }

    public ngOnChanges(changes: SimpleChanges): void {
        if (!changes['queue'] && !changes['current']) return;
        const { first, last } = this.rows;
        const count = this.queue.length;
        this.show(changes['queue']?.firstChange || first >= count ? windowAround(this.current, count) : { first, last: Math.min(last, count) });
        // A changed queue can leave empty space on screen without any scrolling.
        clearTimeout(this.check);
        this.zone.runOutsideAngular(() => (this.check = setTimeout(this.scrolled)));
    }

    public ngAfterViewInit(): void {
        this.rowHeight = this.list.querySelector<HTMLElement>('.m-track')?.offsetHeight ?? this.rowHeight;
        this.changes.detectChanges();
        this.zone.runOutsideAngular(() => this.list.addEventListener('scroll', this.scrolled, { passive: true }));
    }

    public ngOnDestroy(): void {
        clearTimeout(this.check);
        this.list.removeEventListener('scroll', this.scrolled);
    }

    private show(rows: RowWindow): void {
        this.rows = rows;
        this.shown = this.queue.slice(rows.first, rows.last);
    }

    private scrolled = (): void => {
        // Rows added in the middle of a drag would upset it.
        if (this.dragging) return;
        const { scrollTop, clientHeight } = this.list;
        const top = Math.floor(scrollTop / this.rowHeight);
        const rows = growWindow(this.rows, top, top + Math.ceil(clientHeight / this.rowHeight), this.queue.length);
        if (rows === this.rows) return;
        this.show(rows);
        this.changes.detectChanges();
    };

    /**
     * Puts the playing song at the top of the list. Near the end of the queue the list can't scroll
     * that far, so it simply stops at the bottom with the song further down.
     */
    public scrollToCurrent(smooth: boolean): void {
        if (this.current < 0) return;
        const far = this.current < this.rows.first || this.current >= this.rows.last;
        if (far && !this.dragging) {
            this.show(windowAround(this.current, this.queue.length));
            this.changes.detectChanges();
        }
        this.list.scrollTo({ top: this.current * this.rowHeight, behavior: smooth && !far ? 'smooth' : 'auto' });
    }

    /** "140%" next to songs whose own volume was changed, if the badges are switched on. */
    public volumeBadge(t: TrackModel): string {
        return this.mobileSettings.songVolumeBadges && this.songVolumes.isAdjusted(t.path) ? `${this.songVolumes.get(t.path)}%` : '';
    }

    public play(q: TrackModel): void {
        if (!this.dragging) void this.playback.playQueuedTrackAsync(q);
    }

    /** Holding a song opens its menu, but not by the handle: that hold is the start of moving it. */
    public openMenu(e: Event, track: TrackModel, index: number): void {
        e.preventDefault();
        if (this.dragging || (e.target as Element).closest('.m-np__grip')) return;
        this.menu.emit({ track, index });
    }

    /** The rows the song may be dragged over have to be there before it moves. */
    public prepareToDrag(index: number): void {
        const around = windowAround(index, this.queue.length, DRAG_ROWS);
        this.show({ first: Math.min(around.first, this.rows.first), last: Math.max(around.last, this.rows.last) });
        this.changes.detectChanges();
    }

    /** A song was dragged to a new place in the queue. */
    public move(e: CdkDragDrop<unknown>): void {
        this.playback.reorderQueue(this.rows.first + e.previousIndex, this.rows.first + e.currentIndex);
        // The click that follows letting go must not play the song.
        setTimeout(() => {
            this.dragging = false;
            this.changes.markForCheck();
        }, 50);
    }
}
