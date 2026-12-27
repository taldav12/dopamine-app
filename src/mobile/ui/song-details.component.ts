import { Component, EventEmitter, Input, NgZone, OnInit, Output } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { DopamineNative } from '../native';
import { MobileAlbumArtComponent } from './album-art.component';
import { MobileLibraryService } from './mobile-library.service';
import { SheetDirective } from './sheet.directive';
import { DetailGroup, DetailRow, songDetailGroups } from './song-details';

const EPOCH_TICKS = 621355968000000000;
const TICKS_PER_MS = 10000;

/** What the song's file says about itself: sound, tags and the file. A tap on a line copies it. */
@Component({
    selector: 'app-mobile-song-details',
    standalone: true,
    imports: [MobileAlbumArtComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet m-sheet--grouped" role="dialog" aria-label="Song details">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__head">
                <app-mobile-album-art class="m-sheet__art" [track]="track"></app-mobile-album-art>
                <div class="m-row__text">
                    <div class="m-row__title">{{ track.title }}</div>
                    <div class="m-row__sub">{{ library.performerOf(track) }}</div>
                </div>
            </div>
            @if (state === 'failed') {
                <div class="sd__failed">Couldn't read this file. It may have been moved or deleted.</div>
            }
            @for (group of groups; track group.title) {
                <h3 class="sd__title">{{ group.title }}</h3>
                <div class="m-sheet__group">
                    @for (row of group.rows; track row.label) {
                        <button class="sd__row" [disabled]="!row.value" (click)="copyAsync(row)">
                            <span class="sd__label">{{ row.label }}</span>
                            <span class="sd__value" dir="auto">{{ row.value || (state === 'ready' ? 'Not set' : '') }}</span>
                        </button>
                    }
                </div>
            }
        </div>
    `,
    styles: [
        `
            :host {
                display: contents;
            }
            .sd__title {
                flex-shrink: 0;
                margin: 0;
                padding: 8px 18px;
                font-size: 16px;
                font-weight: 600;
            }
            .sd__failed {
                padding: 0 18px 8px;
                font-size: 14px;
                color: var(--m-text2);
            }
            .sd__row {
                display: flex;
                align-items: baseline;
                gap: 12px;
                width: 100%;
                min-height: 44px;
                padding: 11px 18px;
                text-align: left;
            }
            .sd__row + .sd__row {
                box-shadow: inset 0 1px 0 var(--m-line);
            }
            .sd__row:active:enabled {
                background: var(--m-hover);
            }
            .sd__label {
                flex: 0 0 100px;
                font-size: 14px;
                color: var(--m-text2);
            }
            .sd__value {
                flex: 1;
                min-width: 0;
                overflow-wrap: anywhere;
                text-align: left;
            }
            .sd__row:disabled {
                opacity: 1;
            }
            .sd__row:disabled .sd__value {
                color: var(--m-text2);
            }
        `,
    ],
})
export class MobileSongDetailsComponent implements OnInit {
    @Input({ required: true }) public track!: TrackModel;
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public toast: EventEmitter<string> = new EventEmitter();

    public groups: DetailGroup[] = [];
    public state: 'reading' | 'ready' | 'failed' = 'reading';

    public constructor(
        public library: MobileLibraryService,
        private zone: NgZone,
    ) {}

    public async ngOnInit(): Promise<void> {
        const { path, dateAdded } = this.track;
        const addedMs = dateAdded > 0 ? Math.round((dateAdded - EPOCH_TICKS) / TICKS_PER_MS) : 0;
        this.groups = songDetailGroups(path, addedMs);
        try {
            const details = await DopamineNative.getSongDetails({ path });
            this.zone.run(() => {
                this.groups = songDetailGroups(path, addedMs, details);
                this.state = 'ready';
            });
        } catch {
            this.zone.run(() => {
                // Only what's known without the file.
                this.groups = this.groups.filter((g) => g.title === 'File');
                this.state = 'failed';
            });
        }
    }

    public async copyAsync(row: DetailRow): Promise<void> {
        try {
            await DopamineNative.setClipboardText({ text: row.value });
            this.zone.run(() => this.toast.emit(`${row.label} copied`));
        } catch {
            this.zone.run(() => this.toast.emit("Couldn't copy"));
        }
    }
}
