import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MobileChartTileComponent } from './chart-tile.component';
import { IconComponent } from './icon.component';
import { ChartSong } from './trending';
import { TrendingPreviewService } from './trending-preview.service';

/** On a Spotify playlist's page: the songs that aren't on the phone, each with a 30-second preview. */
@Component({
    selector: 'app-mobile-missing-songs',
    standalone: true,
    imports: [IconComponent, MobileChartTileComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <button class="m-sp__missing" (click)="open = !open; openChange.emit(open)">
            <span class="m-row__text">
                <span class="m-row__title">{{ songs.length === 1 ? '1 song' : songs.length + ' songs' }} you don't have yet</span>
                <span class="m-row__sub">{{ open ? 'Tap one to hear 30 seconds' : summary }}</span>
            </span>
            <i [icon]="open ? 'up' : 'down'"></i>
        </button>
        @if (open) {
            <div class="m-sp__missinglist">
                @for (s of all ? songs : songs.slice(0, 5); track $index) {
                    <div
                        class="m-trend__row m-sp__ghost"
                        [class.can-play]="previews.hasPreview(s)"
                        [class.is-playing]="previews.isPlaying(s)"
                        [attr.role]="previews.hasPreview(s) ? 'button' : null"
                        [attr.aria-label]="
                            previews.hasPreview(s) ? (previews.isPlaying(s) ? 'Stop preview' : 'Play a 30-second preview') : null
                        "
                        (click)="previews.hasPreview(s) && previews.toggleAsync(s)"
                    >
                        <app-mobile-chart-tile
                            class="m-trend__tile m-sp__ghosttile"
                            [song]="s"
                            [canPlay]="previews.hasPreview(s)"
                        ></app-mobile-chart-tile>
                        <span class="m-trend__text">
                            <span class="m-trend__title" dir="auto">{{ s.title }}</span>
                            <span class="m-trend__artist" dir="auto">{{ s.artist }}</span>
                        </span>
                    </div>
                }
                @if (!all && songs.length > 5) {
                    <button class="m-sp__more" (click)="all = true">Show all {{ songs.length }}</button>
                }
                <div class="m-xfer__note">Add them to your phone and tap Sync: they slot into their place.</div>
            </div>
        }
    `,
    styles: [':host { display: contents; }'],
})
export class MobileMissingSongsComponent {
    @Input() public songs: ChartSong[] = [];
    @Input() public open: boolean = true;
    @Output() public openChange: EventEmitter<boolean> = new EventEmitter();
    /** Show every song, not only the first 5. */
    public all: boolean = false;

    public constructor(
        public previews: TrendingPreviewService,
        cd: ChangeDetectorRef,
    ) {
        previews.changed$.pipe(takeUntilDestroyed()).subscribe(() => cd.markForCheck());
    }

    public get summary(): string {
        const missing = this.songs;
        if (missing.length === 1) return missing[0].title;
        if (missing.length === 2) return `${missing[0].title} and ${missing[1].title}`;
        return `${missing[0].title}, ${missing[1].title} and ${missing.length - 2} more`;
    }
}
