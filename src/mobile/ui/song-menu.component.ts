import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileAlbumArtComponent } from './album-art.component';
import { IconComponent } from './icon.component';
import { MobileLibraryService } from './mobile-library.service';
import { SheetDirective } from './sheet.directive';
import { SongVolumeService } from './song-volume.service';
import { VibesService } from './vibes.service';

export type SongMenuAction = 'play' | 'next' | 'queue' | 'playlist' | 'vibes' | 'love' | 'album' | 'artist' | 'volume' | 'details' | 'unqueue' | 'remove';

/** What a long press on a song opens. Its looks are in shell-styles/_sheets.scss. */
@Component({
    selector: 'app-mobile-song-menu',
    standalone: true,
    imports: [IconComponent, MobileAlbumArtComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet m-sheet--grouped">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__head">
                <app-mobile-album-art class="m-sheet__art" [track]="track"></app-mobile-album-art>
                <div class="m-row__text">
                    <div class="m-row__title">{{ track.title }}</div>
                    <div class="m-row__sub">{{ library.performerOf(track) }}</div>
                </div>
            </div>
            <div class="m-sheet__group">
                <button class="m-sheet__item" (click)="pick.emit('play')"><i icon="play"></i> Play</button>
                <button class="m-sheet__item" (click)="pick.emit('next')"><i icon="play-next"></i> Play next</button>
                <button class="m-sheet__item" (click)="pick.emit('queue')"><i icon="queue"></i> Add to queue</button>
                <button class="m-sheet__item" (click)="pick.emit('playlist')"><i icon="playlist-add"></i> Add to playlist…</button>
                <button class="m-sheet__item" (click)="pick.emit('vibes')">
                    <i icon="mood"></i> <span class="m-sheet__label">Vibes…</span><span class="m-sheet__value m-sheet__value--names">{{ vibes.namesFor(track) }}</span>
                </button>
            </div>
            <div class="m-sheet__group">
                <button class="m-sheet__item" (click)="pick.emit('love')">
                    <i [icon]="track.love === 1 ? 'heart' : 'heart-outline'"></i>
                    {{ track.love === 1 ? 'Remove from favorites' : 'Add to favorites' }}
                </button>
                <button class="m-sheet__item" (click)="pick.emit('album')"><i icon="album"></i> Go to album</button>
                <button class="m-sheet__item" (click)="pick.emit('artist')"><i icon="artist"></i> Go to artist</button>
                <button class="m-sheet__item" (click)="pick.emit('volume')">
                    <i icon="volume"></i> Song volume…<span class="m-sheet__value">{{ songVolumes.get(track.path) }}%</span>
                </button>
                <button class="m-sheet__item" (click)="pick.emit('details')"><i icon="info"></i> Song details</button>
                @if (queued) {
                    <button class="m-sheet__item" (click)="pick.emit('unqueue')"><i icon="playlist-remove"></i> Remove from queue</button>
                }
                @if (removable) {
                    <button class="m-sheet__item m-sheet__item--danger" (click)="pick.emit('remove')">
                        <i icon="playlist-remove"></i> Remove from this playlist
                    </button>
                }
            </div>
        </div>
    `,
    styles: [':host { display: contents; }'],
})
export class MobileSongMenuComponent {
    @Input({ required: true }) public track!: TrackModel;
    /** In the queue, and not the song that's playing. */
    @Input() public queued: boolean = false;
    /** Opened in a playlist it can be taken out of. */
    @Input() public removable: boolean = false;
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public pick: EventEmitter<SongMenuAction> = new EventEmitter();

    public constructor(
        public library: MobileLibraryService,
        public songVolumes: SongVolumeService,
        public vibes: VibesService,
    ) {}
}
