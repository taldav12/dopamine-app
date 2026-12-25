import { ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, NgZone, OnDestroy, OnInit, Output } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { IconComponent } from './icon.component';

/** Moving further than this is a drag (pulling the player down), not a tap. */
const MAX_MOVE_PX = 6;

/**
 * The heart in the player. It changes when the finger lands, not when it lifts a tenth of a second
 * later, and it's drawn before the rest of the app is checked. A drag that started on it changes it back.
 */
@Component({
    selector: 'app-mobile-heart-button',
    standalone: true,
    imports: [IconComponent],
    template: `
        <button class="m-iconbtn m-iconbtn--accent" [attr.aria-label]="shown ? 'Remove from favorites' : 'Add to favorites'">
            <i [icon]="shown ? 'heart' : 'heart-outline'"></i>
        </button>
    `,
    styles: ':host { display: flex; flex: none; }',
})
export class MobileHeartButtonComponent implements OnInit, OnDestroy {
    @Input({ required: true }) public track!: TrackModel;
    /** The heart was tapped: change it on this song. Comes from outside Angular's zone. */
    @Output() public tapped: EventEmitter<TrackModel> = new EventEmitter();

    /** The finger that's down, and the song it landed on. */
    private press?: { id: number; x: number; y: number; track: TrackModel };
    /** When a press was last dealt with: the click that follows it is the same tap. */
    private handledAt: number = -Infinity;
    private el: HTMLElement;

    public constructor(
        el: ElementRef<HTMLElement>,
        private zone: NgZone,
        private changes: ChangeDetectorRef,
    ) {
        this.el = el.nativeElement;
    }

    /** What the heart shows: already the other way around while a finger is on it. */
    public get shown(): boolean {
        const loved = this.track.love === 1;
        return this.press?.track === this.track ? !loved : loved;
    }

    public ngOnInit(): void {
        this.zone.runOutsideAngular(() => {
            this.el.addEventListener('pointerdown', this.down);
            this.el.addEventListener('pointermove', this.move);
            this.el.addEventListener('pointerup', this.up);
            this.el.addEventListener('pointercancel', this.cancel);
            this.el.addEventListener('click', this.click);
        });
    }

    public ngOnDestroy(): void {
        this.el.removeEventListener('pointerdown', this.down);
        this.el.removeEventListener('pointermove', this.move);
        this.el.removeEventListener('pointerup', this.up);
        this.el.removeEventListener('pointercancel', this.cancel);
        this.el.removeEventListener('click', this.click);
    }

    private down = (e: PointerEvent): void => {
        if (this.press || e.button !== 0) return;
        this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, track: this.track };
        this.changes.detectChanges();
    };

    private move = (e: PointerEvent): void => {
        if (e.pointerId !== this.press?.id) return;
        if (Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > MAX_MOVE_PX) this.cancel(e);
    };

    private up = (e: PointerEvent): void => {
        if (e.pointerId !== this.press?.id) return;
        const track = this.press.track;
        this.press = undefined;
        this.handledAt = e.timeStamp;
        // The song changed under the finger: the tap was meant for the one before.
        this.tapped.emit(track);
        this.changes.detectChanges();
    };

    private cancel = (e: PointerEvent): void => {
        if (e.pointerId !== this.press?.id) return;
        this.press = undefined;
        this.handledAt = e.timeStamp;
        this.changes.detectChanges();
    };

    /** A keyboard or screen reader presses it without a finger. */
    private click = (e: MouseEvent): void => {
        if (e.detail !== 0 && e.timeStamp - this.handledAt < 500) return;
        this.tapped.emit(this.track);
        this.changes.detectChanges();
    };
}
