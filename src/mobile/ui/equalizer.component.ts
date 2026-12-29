import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { equalizerColors } from './stats-figures';

/** How far down from the top each column is lit, in percent. */
const LEVELS = [62, 38, 50, 22, 8, 30, 46, 14, 34, 56];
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
                <span class="e-lit" [style.--cut.%]="c.cut" [style.animation-duration.s]="c.speed" [style.animation-delay.s]="c.delay">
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
export class EqualizerComponent {
    @Input() public moving: boolean = false;
    public levels: Array<{ cut: number; speed: number; delay: number }> = [];
    public colors: string[] = [];

    @Input() public set rows(rows: number) {
        // The first color is the bottom block's; the blocks are drawn from the top.
        this.colors = equalizerColors(rows).reverse();
    }

    @Input() public set columns(columns: number) {
        this.levels = Array.from({ length: columns }, (_, c) => ({
            cut: Math.round((LEVELS[(c + 2) % LEVELS.length] / 100) * 10) * 10,
            speed: SPEEDS[c % SPEEDS.length],
            delay: -c * 0.37,
        }));
    }
}
