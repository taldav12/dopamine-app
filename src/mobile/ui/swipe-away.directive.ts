import { Directive, ElementRef, EventEmitter, Input, NgZone, OnDestroy, OnInit, Output } from '@angular/core';
import { prefersLessMotion } from './glide';
import { haptic } from './haptics';

/**
 * Swipe a row sideways to remove it. The row holds one .m-swipe__front, which follows the finger;
 * the .m-swipe__behind next to it shows in the gap. Up and down still scrolls the list.
 */
@Directive({ selector: '[appSwipeAway]', standalone: true })
export class SwipeAwayDirective implements OnInit, OnDestroy {
    /** Off for a row that can't be removed: it only gives a little. */
    @Input('appSwipeAway') public enabled: boolean = true;
    /** The row has slid out and closed up. */
    @Output() public swipedAway: EventEmitter<void> = new EventEmitter();

    private start?: { id: number; x: number; y: number; t: number };
    private dragging: boolean = false;
    private far: boolean = false;
    private leaving: boolean = false;
    private dx: number = 0;
    private row: HTMLElement;

    public constructor(
        el: ElementRef<HTMLElement>,
        private zone: NgZone,
    ) {
        this.row = el.nativeElement;
    }

    public ngOnInit(): void {
        this.zone.runOutsideAngular(() => {
            this.row.addEventListener('pointerdown', this.down);
            this.row.addEventListener('pointermove', this.move);
            this.row.addEventListener('pointerup', this.up);
            this.row.addEventListener('pointercancel', this.up);
            this.row.addEventListener('click', this.click, true);
        });
    }

    public ngOnDestroy(): void {
        this.row.removeEventListener('pointerdown', this.down);
        this.row.removeEventListener('pointermove', this.move);
        this.row.removeEventListener('pointerup', this.up);
        this.row.removeEventListener('pointercancel', this.up);
        this.row.removeEventListener('click', this.click, true);
    }

    private get front(): HTMLElement | null {
        return this.row.querySelector<HTMLElement>('.m-swipe__front');
    }

    private get behind(): HTMLElement | null {
        return this.row.querySelector<HTMLElement>('.m-swipe__behind');
    }

    private down = (e: PointerEvent): void => {
        this.dragging = false;
        if (this.leaving || (e.target as Element).closest('[data-no-swipe]') || (e.pointerType === 'mouse' && e.button !== 0)) return;
        this.start = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    };

    private move = (e: PointerEvent): void => {
        const s = this.start;
        if (!s || s.id !== e.pointerId) return;
        const dx = e.clientX - s.x;
        if (!this.dragging) {
            if (Math.abs(e.clientY - s.y) > 10 && Math.abs(e.clientY - s.y) > Math.abs(dx)) {
                this.start = undefined;
                return;
            }
            if (Math.abs(dx) < 10) return;
            this.dragging = true;
            this.far = false;
            this.row.setPointerCapture?.(e.pointerId);
        }
        this.show(this.enabled ? dx : dx * 0.15);
        const far = this.enabled && Math.abs(dx) > this.row.offsetWidth * 0.35;
        if (far !== this.far) {
            this.far = far;
            this.behind?.classList.toggle('is-far', far);
            if (far) haptic('threshold');
        }
    };

    private up = (e: PointerEvent): void => {
        const s = this.start;
        this.start = undefined;
        if (!s || !this.dragging) return;
        const flick = e.timeStamp - s.t < 250 && Math.abs(this.dx) > 60;
        if (e.type === 'pointerup' && this.enabled && (this.far || flick)) this.leave();
        else this.settle(0, 180, () => this.show(0));
    };

    /** The tap that ends a swipe must not play the song. */
    private click = (e: MouseEvent): void => {
        if (!this.dragging) return;
        this.dragging = false;
        e.stopPropagation();
        e.preventDefault();
    };

    private show(dx: number): void {
        this.dx = dx;
        const front = this.front;
        const behind = this.behind;
        if (front) front.style.transform = dx ? `translate3d(${dx}px, 0, 0)` : '';
        if (behind) {
            behind.style.width = `${Math.abs(dx)}px`;
            behind.classList.toggle('is-left', dx > 0);
        }
    }

    private settle(to: number, duration: number, done: () => void): void {
        const front = this.front;
        const behind = this.behind;
        if (!front || prefersLessMotion()) {
            done();
            return;
        }
        const timing = { duration, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'forwards' as const };
        const slide = front.animate([{ transform: `translateX(${this.dx}px)` }, { transform: `translateX(${to}px)` }], timing);
        const gap = behind?.animate([{ width: `${Math.abs(this.dx)}px` }, { width: `${Math.abs(to)}px` }], timing);
        slide.onfinish = () => {
            done();
            slide.cancel();
            gap?.cancel();
        };
    }

    /** Out to the side, then the rows below close up. */
    private leave(): void {
        this.leaving = true;
        const width = this.row.offsetWidth;
        const to = Math.sign(this.dx) * width;
        this.settle(to, 160, () => {
            this.show(to);
            const gone = (): void => this.zone.run(() => this.swipedAway.emit());
            if (prefersLessMotion()) {
                gone();
                return;
            }
            const close = this.row.animate([{ height: `${this.row.offsetHeight}px` }, { height: '0px' }], {
                duration: 160,
                easing: 'cubic-bezier(0.2, 0, 0, 1)',
                fill: 'forwards',
            });
            close.onfinish = () => {
                gone();
                // Still here (it was the only copy of the row): show it again.
                setTimeout(() => {
                    if (!this.row.isConnected) return;
                    close.cancel();
                    this.show(0);
                    this.leaving = false;
                });
            };
        });
    }
}
