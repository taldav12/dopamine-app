import { AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, OnChanges, OnDestroy } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { MetadataService } from '../../app/services/metadata/metadata.service';
import { Constants } from '../../app/common/application/constants';
import { toFileUrl } from '../../app/common/utils/file-url';
import { IconComponent } from './icon.component';
import { prefersLessMotion } from './glide';

const PALETTE = ['#534AB7', '#0F6E56', '#993C1D', '#185FA5', '#72243E', '#3B6D11', '#854F0B', '#444441'];

/** Album cover that loads when it scrolls into view, with a colored placeholder until then. */
@Component({
    selector: 'app-mobile-album-art',
    standalone: true,
    imports: [IconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="m-art" [style.background]="url ? 'transparent' : color">
            @if (url) {
                <img [src]="url" alt="" loading="lazy" (error)="url = ''" />
            } @else {
                <i icon="note"></i>
            }
            @if (leaving; as old) {
                <div
                    class="m-art__old"
                    [style.background]="old.url ? 'transparent' : old.color"
                    [style.animation-duration.ms]="fadeMs"
                    (animationend)="leaving = undefined"
                >
                    @if (old.url) {
                        <img [src]="old.url" alt="" />
                    } @else {
                        <i icon="note"></i>
                    }
                </div>
            }
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
                aspect-ratio: 1;
            }
            .m-art,
            .m-art__old {
                width: 100%;
                height: 100%;
                border-radius: inherit;
                overflow: hidden;
                display: flex;
                align-items: center;
                justify-content: center;
                color: rgba(255, 255, 255, 0.55);
                font-size: 2em;
            }
            .m-art {
                position: relative;
            }
            .m-art__old {
                position: absolute;
                inset: 0;
                font-size: inherit;
                animation: m-art-leave linear both;
            }
            @keyframes m-art-leave {
                to {
                    opacity: 0;
                }
            }
            img {
                width: 100%;
                height: 100%;
                object-fit: cover;
                display: block;
            }
        `,
    ],
})
export class MobileAlbumArtComponent implements OnChanges, AfterViewInit, OnDestroy {
    @Input() public path?: string;
    @Input() public track?: TrackModel;
    @Input() public label?: string;
    @Input() public size: number = 400;
    /** The cover before this one fades away over it for this long (songs blending into each other). */
    @Input() public fadeMs: number = 0;

    public url: string = '';
    public color: string = PALETTE[0];
    public leaving?: { url: string; color: string };
    private shown?: { url: string; color: string };
    private visible: boolean = false;
    private observer?: IntersectionObserver;
    private loadedFor: string = '';

    public constructor(
        private el: ElementRef<HTMLElement>,
        private metadata: MetadataService,
        private cd: ChangeDetectorRef,
    ) {}

    public ngOnChanges(): void {
        const key = this.label ?? this.track?.albumTitle ?? this.path ?? '';
        let h = 0;
        for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
        this.color = PALETTE[Math.abs(h) % PALETTE.length];
        if (this.visible) void this.loadAsync();
    }

    public ngAfterViewInit(): void {
        this.observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((e) => e.isIntersecting)) {
                    this.visible = true;
                    this.observer?.disconnect();
                    void this.loadAsync();
                }
            },
            { rootMargin: '300px' },
        );
        this.observer.observe(this.el.nativeElement);
    }

    public ngOnDestroy(): void {
        this.observer?.disconnect();
    }

    private async loadAsync(): Promise<void> {
        const key = this.track?.path ?? this.path ?? '';
        if (key === this.loadedFor) return;
        this.loadedFor = key;
        let url = '';
        if (this.track) {
            // The cached cover is quickest; reading the cover embedded in the file is the fallback.
            const cached = this.metadata.getAlbumArtworkPath(this.track.albumKey);
            url = cached ? toFileUrl(cached) : '';
            if (!url) url = await this.metadata.createAlbumImageUrlAsync(this.track, this.size);
        } else {
            url = this.path ?? '';
        }
        // Another song was set while this cover was being read.
        if (key !== this.loadedFor) return;
        this.url = url === Constants.emptyImage ? '' : url;
        const before = this.shown;
        this.shown = { url: this.url, color: this.color };
        const same = before?.url === this.url && (!!this.url || before.color === this.color);
        this.leaving = this.fadeMs > 0 && !same && !prefersLessMotion() ? before : undefined;
        this.cd.markForCheck();
    }
}
