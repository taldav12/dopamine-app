import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { equalizerColors } from './stats-figures';

/** How much of each column is lit, when it isn't told. */
const LEVELS = [0.5, 0.8, 0.9, 0.7, 0.5, 0.9, 0.7, 0.4, 0.4, 0.6];
const SPEEDS = [0.9, 1.3, 1.05, 1.5, 0.8, 1.2, 1.4];

/** The equalizer as a decoration, in the genre pictures' colors. Fills the box it's put in. */
@Component({
    selector: 'app-mobile-equalizer',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true', '[class.is-moving]': 'moving' },
    template: `
        @for (c of levels; track $index) {
            <span class="e-col">
                <span class="e-blocks">
                    @for (color of colors; track $index) {
                        <span></span>
                    }
                </span>
                <!-- Two layers sliding against each other: the lit blocks stay put while the edge above them moves. -->
                <span class="e-lit" [style.--off]="c.off" [style.animation-duration.s]="c.speed" [style.animation-delay.s]="c.delay">
                    <span class="e-blocks" [style.animation-duration.s]="c.speed" [style.animation-delay.s]="c.delay">
                        @for (color of colors; track $index) {
                            <span [style.background]="color"></span>
                        }
                    </span>
                </span>
            </span>
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                gap: var(--eq-col-gap, 5px);
            }
            .e-col {
                position: relative;
                flex: 1 1 0;
                overflow: hidden;
            }
            .e-blocks {
                display: flex;
                flex-direction: column;
                gap: var(--eq-gap, 3px);
                height: 100%;
            }
            .e-blocks > span {
                flex: 1 1 0;
                border-radius: var(--eq-round, 2px);
                background: var(--eq-off, #38383b);
            }
            .e-lit {
                /* Whole blocks: --off is the part of them that isn't lit. */
                --cut: calc((100% + var(--eq-gap, 3px)) * var(--off));
                position: absolute;
                inset: 0;
                overflow: hidden;
                transform: translateY(var(--cut));
            }
            .e-lit > .e-blocks {
                transform: translateY(calc(-1 * var(--cut)));
            }
            :host(.is-moving) .e-lit {
                animation: e-edge ease-in-out infinite alternate;
            }
            :host(.is-moving) .e-lit > .e-blocks {
                animation: e-stay ease-in-out infinite alternate;
            }
            @keyframes e-edge {
                from {
                    transform: translateY(78%);
                }
                to {
                    transform: translateY(4%);
                }
            }
            @keyframes e-stay {
                from {
                    transform: translateY(-78%);
                }
                to {
                    transform: translateY(-4%);
                }
            }
            @media (prefers-reduced-motion: reduce) {
                :host(.is-moving) .e-lit,
                :host(.is-moving) .e-lit > .e-blocks {
                    animation: none;
                }
            }
        `,
    ],
})
export class EqualizerComponent implements OnChanges {
    @Input() public moving: boolean = false;
    @Input() public rows: number = 10;
    @Input() public columns: number = 6;
    /** Lit blocks per column, for a still equalizer with its own shape. */
    @Input() public lit?: number[];
    public levels: Array<{ off: number; speed: number; delay: number }> = [];
    public colors: string[] = [];

    public ngOnChanges(): void {
        // The first color is the bottom block's; the blocks are drawn from the top.
        this.colors = equalizerColors(this.rows).reverse();
        const lit = this.lit ?? Array.from({ length: this.columns }, (_, c) => Math.round(LEVELS[c % LEVELS.length] * this.rows));
        this.levels = lit.map((n, c) => ({ off: 1 - n / this.rows, speed: SPEEDS[c % SPEEDS.length], delay: -c * 0.37 }));
    }
}
