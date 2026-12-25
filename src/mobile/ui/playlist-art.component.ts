import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileAlbumArtComponent } from './album-art.component';
import { mosaicTracks } from './playlist-mosaic';

export type PlaylistArtKind = 'playlist' | 'smart' | 'favorites';

/**
 * Cover for a playlist: the covers of its first four albums in a 2×2 grid (one cover when it
 * has fewer), a heart tile for Favorites and a sparkle tile for smart playlists.
 */
@Component({
    selector: 'app-mobile-playlist-art',
    standalone: true,
    imports: [MobileAlbumArtComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (kind === 'favorites') {
            <div class="pa pa--icon pa--favorites">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 5.5-7 10-7 10z" /></svg>
            </div>
        } @else if (kind === 'smart') {
            <div class="pa pa--icon pa--smart">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M10 4l1.8 5.2L17 11l-5.2 1.8L10 18l-1.8-5.2L3 11l5.2-1.8z" />
                    <path d="M18 3v4M16 5h4M18 15v4M16 17h4" />
                </svg>
            </div>
        } @else if (covers.length === 4) {
            <div class="pa pa--grid">
                @for (t of covers; track t.path) {
                    <app-mobile-album-art [track]="t" [size]="quarter"></app-mobile-album-art>
                }
            </div>
        } @else if (covers.length > 0) {
            <app-mobile-album-art class="pa" [track]="covers[0]" [label]="label" [size]="size"></app-mobile-album-art>
        } @else {
            <div class="pa pa--icon pa--empty">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 18V6l11-2v12" />
                    <circle cx="6.5" cy="18" r="2.5" />
                    <circle cx="17.5" cy="16" r="2.5" />
                </svg>
            </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                aspect-ratio: 1;
                overflow: hidden;
            }
            .pa {
                display: block;
                width: 100%;
                height: 100%;
                border-radius: inherit;
                overflow: hidden;
            }
            .pa--grid {
                display: grid;
                grid-template-columns: 1fr 1fr;
                grid-template-rows: 1fr 1fr;
            }
            .pa--grid app-mobile-album-art {
                width: 100%;
                height: 100%;
                min-width: 0;
                min-height: 0;
            }
            .pa--icon {
                display: flex;
                align-items: center;
                justify-content: center;
            }
            .pa--icon svg {
                width: 55%;
                height: 55%;
                fill: none;
                stroke: #fff;
                stroke-width: 1.8;
                stroke-linecap: round;
                stroke-linejoin: round;
            }
            .pa--favorites {
                background: linear-gradient(140deg, #2f6bff, color-mix(in srgb, #2f6bff 55%, #000));
            }
            .pa--smart {
                background: linear-gradient(140deg, #7c3aed, color-mix(in srgb, #7c3aed 55%, #000));
            }
            .pa--empty {
                background: linear-gradient(140deg, #475569, color-mix(in srgb, #475569 55%, #000));
            }
        `,
    ],
})
export class MobilePlaylistArtComponent {
    @Input() public kind: PlaylistArtKind = 'playlist';
    @Input() public label?: string;
    /** Pixel size the covers are loaded at. */
    @Input() public size: number = 120;
    public covers: TrackModel[] = [];

    @Input() public set tracks(value: TrackModel[] | undefined) {
        this.covers = mosaicTracks(value ?? []);
    }

    public get quarter(): number {
        return Math.max(60, Math.round(this.size / 2));
    }
}
