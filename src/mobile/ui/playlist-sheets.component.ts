import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { TrackModel } from '../../app/services/track/track-model';
import { MobilePlaylistArtComponent } from './playlist-art.component';
import { PlaylistEditorService } from './playlist-editor.service';
import { SheetDirective } from './sheet.directive';

/** A playlist that was just made or changed. */
export interface SavedPlaylist {
    path: string;
    /** It's new, not a change to one that was there. */
    created: boolean;
}

export const NAME_TAKEN = 'You already have a playlist with that name';

/** Bottom sheet that asks before a playlist is deleted. */
@Component({
    selector: 'app-mobile-delete-playlist',
    standalone: true,
    imports: [MobilePlaylistArtComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet m-ask" role="dialog" aria-label="Delete playlist">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header"><span>Delete playlist?</span></div>
            <div class="m-ask__card">
                <app-mobile-playlist-art
                    class="m-ask__art"
                    [kind]="playlist.isSmartPlaylist ? 'smart' : 'playlist'"
                    [tracks]="tracks"
                    [label]="playlist.name"
                    [size]="168"
                ></app-mobile-playlist-art>
                <div class="m-row__text">
                    <div class="m-row__title"><bdi>{{ playlist.name }}</bdi></div>
                    <div class="m-row__sub">Your songs stay on your phone</div>
                </div>
            </div>
            <div class="m-ask__buttons">
                <button class="m-ask__btn" (click)="close.emit()">Cancel</button>
                <button class="m-ask__btn m-ask__btn--danger" (click)="confirm.emit()">Delete</button>
            </div>
        </div>
    `,
})
export class MobileDeletePlaylistComponent {
    @Input() public playlist!: PlaylistModel;
    @Input() public tracks: TrackModel[] = [];
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public confirm: EventEmitter<void> = new EventEmitter();
}

/** Bottom sheet for naming a new playlist, or renaming one. */
@Component({
    selector: 'app-mobile-playlist-name',
    standalone: true,
    imports: [SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet m-ask" role="dialog" [attr.aria-label]="playlist ? 'Edit playlist' : 'New playlist'">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header"><span>{{ playlist ? 'Edit playlist' : 'New playlist' }}</span></div>
            <div class="m-ask__body">
                <input
                    #field
                    class="m-ask__input"
                    type="text"
                    dir="auto"
                    aria-label="Playlist name"
                    placeholder="Playlist name"
                    autocomplete="off"
                    enterkeyhint="done"
                    [value]="name"
                    (input)="name = $any($event.target).value; error = ''"
                    (keyup.enter)="save()"
                />
                @if (error) {
                    <div class="m-ask__error" role="alert">{{ error }}</div>
                }
            </div>
            <div class="m-ask__buttons">
                <button class="m-ask__btn" (click)="close.emit()">Cancel</button>
                <button class="m-ask__btn m-ask__btn--accent" [disabled]="!canSave" (click)="save()">{{ playlist ? 'Save' : 'Create' }}</button>
            </div>
        </div>
    `,
})
export class MobilePlaylistNameComponent implements OnInit, AfterViewInit {
    /** The playlist to rename; a new one is made without it. */
    @Input() public playlist?: PlaylistModel;
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public saved: EventEmitter<SavedPlaylist> = new EventEmitter();
    @ViewChild('field') private field!: ElementRef<HTMLInputElement>;

    public name: string = '';
    public error: string = '';

    public constructor(private editor: PlaylistEditorService) {}

    public ngOnInit(): void {
        this.name = this.playlist?.name ?? '';
    }

    public ngAfterViewInit(): void {
        // Straight away, while it still counts as part of the tap: that brings up the keyboard.
        this.field.nativeElement.focus({ preventScroll: true });
    }

    public get canSave(): boolean {
        return this.editor.isNameUsable(this.name);
    }

    public save(): void {
        if (!this.canSave) return;
        if (this.editor.isNameTaken(this.name, this.playlist)) {
            this.error = NAME_TAKEN;
            return;
        }
        try {
            const path = this.playlist ? this.editor.rename(this.playlist, this.name) : this.editor.create(this.name);
            this.saved.emit({ path, created: !this.playlist });
        } catch (e) {
            console.warn(e);
            this.error = "Couldn't save the playlist";
        }
    }
}
