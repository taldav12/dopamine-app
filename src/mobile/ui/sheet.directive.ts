import { AfterViewInit, Directive, ElementRef, NgZone, OnDestroy } from '@angular/core';
import { atTopOf, dragDownToClose } from './drag-down';
import { glide, Look, prefersLessMotion } from './glide';

/**
 * Every bottom sheet: pull it down to close it, and it slides away when it closes, however it's
 * closed. A sheet follows its .m-sheet-backdrop in the template; a tap there is what closes it.
 */
@Directive({ selector: '.m-sheet', standalone: true })
export class SheetDirective implements AfterViewInit, OnDestroy {
    private backdrop?: HTMLElement;
    private app?: HTMLElement;
    private stop?: () => void;
    /** How far down the finger left it, from 0 to 1. */
    private pulled: number = 0;

    public constructor(
        private el: ElementRef<HTMLElement>,
        private zone: NgZone,
    ) {}

    public ngAfterViewInit(): void {
        const sheet = this.el.nativeElement;
        this.app = sheet.closest<HTMLElement>('.m-app') ?? undefined;
        this.backdrop = this.findBackdrop(sheet);
        this.zone.runOutsideAngular(() => {
            this.stop = dragDownToClose({
                area: sheet,
                moving: sheet,
                behind: () => this.backdrop,
                mayStart: (target) => !target.closest('input[type="range"], input[type="text"]') && atTopOf(target, sheet),
                close: (at) => this.close(at),
            });
        });
    }

    private findBackdrop(sheet: HTMLElement): HTMLElement | undefined {
        for (let el = sheet.previousElementSibling; el; el = el.previousElementSibling) {
            if (el.classList.contains('m-sheet-backdrop')) return el as HTMLElement;
        }
        return undefined;
    }

    private close(at: number): void {
        const sheet = this.el.nativeElement;
        this.pulled = at;
        this.zone.run(() => this.backdrop?.click());
        // Busy, so it stays open (a backup being put back): return to where it was.
        setTimeout(() => {
            if (!sheet.isConnected || sheet.closest('.m-sheet-leaving')) return;
            this.pulled = 0;
            sheet.style.transform = '';
            if (this.backdrop) this.backdrop.style.opacity = '';
        }, 50);
    }

    public ngOnDestroy(): void {
        this.stop?.();
        // Angular takes the sheet off the page at the end of this round of updates, before anything is drawn.
        queueMicrotask(() => this.slideAway());
    }

    /** The sheet is off the page: it goes back for a moment, to slide out. */
    private slideAway(): void {
        const sheet = this.el.nativeElement;
        if (!this.app?.isConnected || sheet.isConnected) return;
        const leaving = document.createElement('div');
        leaving.className = 'm-sheet-leaving';
        leaving.inert = true;
        leaving.setAttribute('aria-hidden', 'true');
        // A sheet can make way for the next one over the same backdrop, which then stays.
        const backdrop = this.backdrop?.isConnected ? undefined : this.backdrop;
        if (backdrop) leaving.append(backdrop);
        leaving.append(sheet);
        this.app.append(leaving);
        const height = sheet.offsetHeight;
        const fade = prefersLessMotion();
        const parts: Array<[HTMLElement, Look]> = [
            [sheet, (p) => (fade ? { opacity: 1 - p } : { transform: `translate3d(0, ${height * p}px, 0)` })],
        ];
        if (backdrop) parts.push([backdrop, (p) => ({ opacity: 1 - p })]);
        this.zone.runOutsideAngular(() => glide(parts, this.pulled, 1, fade ? 120 : 240, () => leaving.remove()));
    }
}
