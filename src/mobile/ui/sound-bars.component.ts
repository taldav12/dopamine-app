import { ChangeDetectionStrategy, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, ViewChild } from '@angular/core';
import { DopamineNative } from '../native';
import { BARS, SoundBars } from './sound-bars';

/** The player is asked for what's coming this often; it's always a good part of a second ahead. */
const ASK_EVERY_MS = 120;
/** At most some 60 pictures a second, also on faster screens. */
const FRAME_MS = 15;

/** Bars that move with the music. Only draws, and only asks the player, while there's something to see. */
@Component({
    selector: 'app-sound-bars',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<canvas #canvas aria-hidden="true"></canvas>`,
    styles: [
        `
            :host,
            canvas {
                display: block;
                width: 100%;
            }
            canvas {
                height: 100%;
            }
        `,
    ],
})
export class SoundBarsComponent implements OnChanges, OnDestroy {
    /** On screen: switched on, and not behind the lyrics or the queue. */
    @Input() public active: boolean = false;
    @Input() public playing: boolean = false;

    @ViewChild('canvas', { static: true }) private canvas!: ElementRef<HTMLCanvasElement>;
    private bars: SoundBars = new SoundBars();
    private frame?: number;
    private drawnAt: number = 0;
    private askedAt: number = -ASK_EVERY_MS;
    private asking: boolean = false;
    /** Frames still to draw after the bars have come to rest, while the row opens and its color settles. */
    private resting: number = 0;

    public constructor(private zone: NgZone) {}

    public ngOnChanges(): void {
        this.resting = 30;
        if (this.active && this.frame === undefined) this.zone.runOutsideAngular(() => (this.frame = requestAnimationFrame(this.next)));
    }

    public ngOnDestroy(): void {
        this.active = false;
        if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    }

    private next = (now: number): void => {
        this.frame = undefined;
        if (!this.active) return;
        if (now - this.drawnAt >= FRAME_MS) {
            this.drawnAt = now;
            if (this.playing && !this.asking && now - this.askedAt >= ASK_EVERY_MS) void this.askAsync(now);
            this.bars.step(performance.now(), this.playing);
            this.draw();
            if (!this.playing && this.bars.isFlat) this.resting--;
        }
        if (this.playing || this.resting > 0) this.frame = requestAnimationFrame(this.next);
    };

    private async askAsync(now: number): Promise<void> {
        this.asking = true;
        this.askedAt = now;
        const sent = performance.now();
        try {
            const batch = await DopamineNative.playerSoundLevels({ run: this.bars.run, after: this.bars.after });
            this.bars.add(batch, (sent + performance.now()) / 2);
        } catch {
            // The player isn't there: the bars stay down.
        } finally {
            this.asking = false;
        }
    }

    private draw(): void {
        const canvas = this.canvas.nativeElement;
        const ctx = canvas.getContext('2d');
        const sharp = window.devicePixelRatio;
        const width = Math.round(canvas.clientWidth * sharp);
        const height = Math.round(canvas.clientHeight * sharp);
        if (!ctx || width === 0 || height === 0) return;
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = getComputedStyle(canvas).color;
        // Bars three fifths of the space each has, round at both ends; silent ones are dots.
        const each = width / (BARS - 0.4);
        const thick = each * 0.6;
        ctx.beginPath();
        this.bars.heights.forEach((h, i) => {
            const tall = Math.min(height, thick + h * (height - thick));
            ctx.roundRect(i * each, height - tall, thick, tall, thick / 2);
        });
        ctx.fill();
    }
}
