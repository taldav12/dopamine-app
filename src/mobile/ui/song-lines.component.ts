import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Input,
    NgZone,
    OnChanges,
    OnDestroy,
    ViewEncapsulation,
} from '@angular/core';
import { prefersLessMotion } from './glide';
import { MARQUEE_ROUNDS, MarqueeLine, planMarquee, readsRightToLeft } from './marquee';

const FADE = '8px';
/** The fade at the beginning comes and goes over this part of the way. */
const FADE_TIME = 0.05;

/** A song's title and artist under each other. What doesn't fit fades out at the edge and scrolls by. */
@Component({
    selector: 'app-mobile-song-lines',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: `
        <div class="m-mini__title m-marquee">
            <div>
                <span>{{ title }}</span
                ><span class="m-marquee__again" aria-hidden="true">{{ title }}</span>
            </div>
        </div>
        <div class="m-mini__sub m-marquee">
            <div>
                <span>{{ artist }}</span
                ><span class="m-marquee__again" aria-hidden="true">{{ artist }}</span>
            </div>
        </div>
    `,
    styles: [
        `
            /* Registered, so that the fades can be animated. */
            @property --m-fade-left {
                syntax: '<length>';
                inherits: false;
                initial-value: 0px;
            }
            @property --m-fade-right {
                syntax: '<length>';
                inherits: false;
                initial-value: 0px;
            }
            .m-marquee {
                overflow: hidden;
                white-space: nowrap;
            }
            .m-marquee > div {
                display: inline-block;
                vertical-align: top;
            }
            .m-marquee__again {
                display: none;
            }
            .m-marquee.is-long {
                -webkit-mask-image: linear-gradient(
                    90deg,
                    transparent 0,
                    #000 var(--m-fade-left),
                    #000 calc(100% - var(--m-fade-right)),
                    transparent 100%
                );
                mask-image: linear-gradient(
                    90deg,
                    transparent 0,
                    #000 var(--m-fade-left),
                    #000 calc(100% - var(--m-fade-right)),
                    transparent 100%
                );
            }
            .m-marquee.is-long .m-marquee__again {
                display: inline;
            }
        `,
    ],
})
export class SongLinesComponent implements OnChanges, OnDestroy {
    @Input() public title: string = '';
    @Input() public artist: string = '';
    /** Not to be seen now, or only for a moment: nothing moves. */
    @Input() public still: boolean = false;

    private host: HTMLElement;
    private ready: boolean = false;
    private resize?: ResizeObserver;
    private animations: Animation[] = [];

    public constructor(
        el: ElementRef<HTMLElement>,
        private zone: NgZone,
    ) {
        this.host = el.nativeElement;
        afterNextRender(() =>
            this.zone.runOutsideAngular(() => {
                this.ready = true;
                // Also calls once right away. Turning the phone changes the room there is.
                this.resize = new ResizeObserver(() => this.restart());
                this.resize.observe(this.host);
                document.addEventListener('visibilitychange', this.shown);
                // The text gets its real width once the font is there.
                if (document.fonts.status !== 'loaded') void document.fonts.ready.then(() => this.restart());
            }),
        );
    }

    public ngOnChanges(): void {
        // The new text is on screen after this round of change detection.
        if (this.ready) this.zone.runOutsideAngular(() => queueMicrotask(() => this.restart()));
    }

    public ngOnDestroy(): void {
        this.ready = false;
        this.resize?.disconnect();
        document.removeEventListener('visibilitychange', this.shown);
        this.stop();
    }

    /** Back in the app: its rounds may have passed unseen. */
    private shown = (): void => {
        if (!document.hidden) this.restart();
    };

    private stop(): void {
        this.animations.forEach((a) => a.cancel());
        this.animations = [];
    }

    private restart(): void {
        if (!this.ready) return;
        this.stop();
        const boxes = Array.from(this.host.querySelectorAll<HTMLElement>('.m-marquee'));
        const widths = boxes.map((b) => (b.firstElementChild?.firstElementChild as HTMLElement).offsetWidth);
        const plan = planMarquee(widths, this.host.clientWidth);
        const moves: boolean = !this.still && !prefersLessMotion();
        boxes.forEach((box, i) => this.show(box, plan.lines[i], moves ? plan.duration : 0));
    }

    private show(box: HTMLElement, line: MarqueeLine | undefined, duration: number): void {
        box.classList.toggle('is-long', line != undefined);
        box.style.removeProperty('--m-fade-left');
        box.style.removeProperty('--m-fade-right');
        box.style.direction = '';
        if (line == undefined) return;

        const text = box.firstElementChild as HTMLElement;
        const again = text.lastElementChild as HTMLElement;
        const rtl: boolean = readsRightToLeft(again.textContent ?? '');
        const [begin, end] = rtl ? ['--m-fade-right', '--m-fade-left'] : ['--m-fade-left', '--m-fade-right'];
        box.style.direction = rtl ? 'rtl' : 'ltr';
        box.style.setProperty(end, FADE);
        again.style.marginInlineStart = `${line.gap}px`;
        if (duration === 0) return;

        const timing: KeyframeAnimationOptions = { duration, iterations: MARQUEE_ROUNDS };
        const there = `translateX(${rtl ? line.distance : -line.distance}px)`;
        const { from, to } = line;
        const fade = (to - from) * FADE_TIME;
        this.animations.push(
            text.animate(
                [
                    { transform: 'translateX(0)', offset: 0 },
                    { transform: 'translateX(0)', offset: from },
                    { transform: there, offset: to },
                    { transform: there, offset: 1 },
                ],
                timing,
            ),
            box.animate(
                [
                    { [begin]: '0px', offset: 0 },
                    { [begin]: '0px', offset: from },
                    { [begin]: FADE, offset: from + fade },
                    { [begin]: FADE, offset: to - fade },
                    { [begin]: '0px', offset: to },
                    { [begin]: '0px', offset: 1 },
                ],
                timing,
            ),
        );
    }
}
