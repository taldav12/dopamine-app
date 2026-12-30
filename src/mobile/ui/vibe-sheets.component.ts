import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileAlbumArtComponent } from './album-art.component';
import { IconComponent } from './icon.component';
import { MobileLibraryService } from './mobile-library.service';
import { SheetDirective } from './sheet.directive';
import { SongVibe, VibesService } from './vibes.service';

/** Bottom sheet with the six vibes for one song: a tap puts the song in a vibe or takes it out. */
@Component({
    selector: 'app-mobile-song-vibes',
    standalone: true,
    imports: [IconComponent, MobileAlbumArtComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet m-vibes" role="dialog" aria-label="Vibes for this song">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header"><span>Vibes for this song</span></div>
            <div class="m-sheet__head">
                <app-mobile-album-art class="m-sheet__art" [track]="track"></app-mobile-album-art>
                <div class="m-row__text">
                    <div class="m-row__title">{{ track.title }}</div>
                    <div class="m-row__sub">{{ library.performerOf(track) }}</div>
                </div>
            </div>
            <div class="m-vibes__list">
                @for (v of vibes.vibesFor(track); track v.vibe.id) {
                    <button class="m-vibes__row" role="checkbox" [attr.aria-checked]="v.on" (click)="flip(v)">
                        <img [src]="v.vibe.image" alt="" />
                        <span class="m-row__text">
                            <span class="m-row__title">{{ v.vibe.name }}</span>
                            <span class="m-row__sub">{{ v.why }}</span>
                        </span>
                        <span class="m-tick" [class.is-on]="v.on"><i icon="check"></i></span>
                    </button>
                }
            </div>
            <div class="m-ask__buttons"><button class="m-ask__btn m-ask__btn--accent" (click)="close.emit()">Done</button></div>
        </div>
    `,
    styles: [':host { display: contents; }'],
})
export class MobileSongVibesComponent {
    @Input({ required: true }) public track!: TrackModel;
    @Output() public close: EventEmitter<void> = new EventEmitter();

    public constructor(
        public library: MobileLibraryService,
        public vibes: VibesService,
    ) {}

    public flip(v: SongVibe): void {
        this.vibes.set([this.track], v.vibe.id, !v.on);
    }
}

/** Bottom sheet that says which of Deezer's lists fill a vibe. */
@Component({
    selector: 'app-mobile-vibe-lists',
    standalone: true,
    imports: [SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet m-vibes" role="dialog" aria-label="Where these songs come from">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header"><span>Where these songs come from</span></div>
            <p class="m-vibes__about">
                These lists are made by Deezer's editors. A song shows up here when it is in one of them and on your phone. The app checks
                the lists for changes once a week.
            </p>
            <div class="m-vibes__names">
                @for (name of names; track $index) {
                    <div dir="auto">{{ name }}</div>
                }
            </div>
        </div>
    `,
    styles: [':host { display: contents; }'],
})
export class MobileVibeListsComponent {
    @Input({ required: true }) public names!: string[];
    @Output() public close: EventEmitter<void> = new EventEmitter();
}
