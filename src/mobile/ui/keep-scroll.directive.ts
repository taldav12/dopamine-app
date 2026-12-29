import { Directive, ElementRef, Input, NgZone, OnChanges, OnDestroy } from '@angular/core';
import { prefersLessMotion } from './glide';
import { ScrollMemory } from './scroll-memory';

/** Long lists get their full height a moment after they're drawn: how many frames to wait for it. */
const TRIES = 10;

/** Remembers how far this list is scrolled under the given name, and starts there when it's drawn again. */
@Directive({ selector: '[appKeepScroll]', standalone: true })
export class KeepScrollDirective implements OnChanges, OnDestroy {
    /** Nothing is remembered when it's empty. */
    @Input('appKeepScroll') public key: string = '';

    private readonly el: HTMLElement;
    private frame: number = 0;

    public constructor(
        host: ElementRef<HTMLElement>,
        private memory: ScrollMemory,
        private zone: NgZone,
    ) {
        this.el = host.nativeElement;
        zone.runOutsideAngular(() => this.el.addEventListener('scroll', this.onScroll, { passive: true }));
    }

    /** Drawn for the first time, or the same list element now shows another page. */
    public ngOnChanges(): void {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        if (!this.key) return;
        const top = this.memory.get(this.key);
        this.zone.runOutsideAngular(() => this.restore(top, TRIES));
    }

    public ngOnDestroy(): void {
        cancelAnimationFrame(this.frame);
        this.el.removeEventListener('scroll', this.onScroll);
    }

    private restore(top: number, tries: number): void {
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            this.el.scrollTop = top;
            if (this.el.scrollTop < top - 1 && tries > 1) this.restore(top, tries - 1);
        });
    }

    private onScroll = (): void => {
        // Not while it's still on its way to the remembered place.
        if (this.key && !this.frame) this.memory.save(this.key, this.el.scrollTop);
    };
}

/** Glides a list back to its start. From far down it first jumps close, so it's quick however long the list is. */
export function scrollToStart(list: HTMLElement): void {
    if (prefersLessMotion()) {
        list.scrollTo({ top: 0, behavior: 'instant' });
        return;
    }
    const near = list.clientHeight * 1.5;
    if (list.scrollTop > near) list.scrollTo({ top: near, behavior: 'instant' });
    list.scrollTo({ top: 0, behavior: 'smooth' });
}
