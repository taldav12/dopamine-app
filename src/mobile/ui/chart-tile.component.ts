import { ChangeDetectionStrategy, ChangeDetectorRef, Component, HostBinding, Input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { IconComponent } from './icon.component';
import { ChartSong, tileGradient } from './trending';
import { TrendingPreviewService } from './trending-preview.service';

/** The picture of a song that's on a chart or a Spotify list, with its play button and the preview's progress. */
@Component({
    selector: 'app-mobile-chart-tile',
    standalone: true,
    imports: [IconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (previews.artOf(song); as art) {
            <img [src]="art" alt="" loading="lazy" decoding="async" />
        } @else {
            <i icon="note"></i>
        }
        @if (canPlay) {
            <span class="m-trend__play">
                @if (previews.isPlaying(song)) {
                    <i [icon]="previews.isStarting ? 'spinner' : 'stop'"></i>
                } @else {
                    <i icon="play"></i>
                }
            </span>
        }
        @if (previews.isPlaying(song)) {
            <span class="m-trend__bar" [style.width.%]="previews.progress * 100"></span>
        }
    `,
})
export class MobileChartTileComponent {
    @Input({ required: true }) public song!: ChartSong;
    @Input() public canPlay: boolean = false;

    public constructor(
        public previews: TrendingPreviewService,
        cd: ChangeDetectorRef,
    ) {
        previews.changed$.pipe(takeUntilDestroyed()).subscribe(() => cd.markForCheck());
    }

    @HostBinding('style.background') public get background(): string {
        return tileGradient(this.song);
    }
}
