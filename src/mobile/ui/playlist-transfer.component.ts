import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { ExportFormat } from '../../app/services/playlist/playlist-transfer';
import { ImportMode, PlaylistImportPreview, PlaylistTransferService } from '../../app/services/playlist/playlist-transfer.service';
import { PlaylistServiceBase } from '../../app/services/playlist/playlist.service.base';
import { TrackModel } from '../../app/services/track/track-model';
import { DopamineNative } from '../native';
import { IconComponent } from './icon.component';
import { SheetDirective } from './sheet.directive';

/** Bottom sheet for exporting one playlist: pick a format, then save to Downloads or share. */
@Component({
    selector: 'app-mobile-playlist-export',
    standalone: true,
    imports: [IconComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__head">
                <div class="m-row__text">
                    <div class="m-row__title">Export "{{ playlist.name }}"</div>
                    <div class="m-row__sub">{{ playlist.isSmartPlaylist ? 'smart playlist' : countLabel }}</div>
                </div>
            </div>
            <div class="m-xfer__label">Format</div>
            <label class="m-xfer__option">
                <input type="radio" name="xfer-format" [checked]="format === 'json'" (change)="format = 'json'" />
                <span>
                    <span class="m-xfer__name">Dopamine playlist (.json)</span>
                    <span class="m-xfer__sub">
                        @if (playlist.isSmartPlaylist) {
                            Keeps the rules, so it keeps filling itself on the other device.
                        } @else {
                            Best for moving to another phone or computer. Saves each song's title, artist, album and length so it can be found even if
                            the files are in a different folder.
                        }
                    </span>
                </span>
            </label>
            <label class="m-xfer__option">
                <input type="radio" name="xfer-format" [checked]="format === 'm3u8'" (change)="format = 'm3u8'" />
                <span>
                    <span class="m-xfer__name">M3U8 (.m3u8)</span>
                    <span class="m-xfer__sub">
                        Standard list of file paths. Opens in most other music players, but only works where the files sit at the same paths.
                        @if (playlist.isSmartPlaylist) {
                            Saves the songs it has right now.
                        }
                    </span>
                </span>
            </label>
            <div class="m-xfer__buttons">
                <button class="m-pill m-xfer__grow" [disabled]="busy" (click)="saveAsync()"><i icon="download"></i> Save to Downloads</button>
                <button class="m-pill m-pill--accent m-xfer__grow" [disabled]="busy" (click)="shareAsync()"><i icon="share"></i> Share…</button>
            </div>
            <div class="m-xfer__note">Share sends the file to Drive, WhatsApp, email or your computer.</div>
        </div>
    `,
})
export class MobilePlaylistExportComponent implements OnInit {
    @Input() public playlist!: PlaylistModel;
    @Input() public trackCount: number = 0;
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public toast: EventEmitter<string> = new EventEmitter();

    public format: ExportFormat = 'json';
    public busy: boolean = false;

    public constructor(private transfer: PlaylistTransferService) {}

    public ngOnInit(): void {
        this.format = 'json';
    }

    public get countLabel(): string {
        return this.trackCount === 1 ? '1 song' : `${this.trackCount} songs`;
    }

    public async saveAsync(): Promise<void> {
        await this.runAsync(async () => {
            const file = await this.transfer.exportAsync(this.playlist, this.format);
            await DopamineNative.saveToDownloads({ fileName: file.fileName, mimeType: file.mimeType, text: file.text });
            this.toast.emit(`Saved ${file.fileName} to Downloads/Dopamine`);
        });
    }

    public async shareAsync(): Promise<void> {
        await this.runAsync(async () => {
            const file = await this.transfer.exportAsync(this.playlist, this.format);
            await DopamineNative.shareFile({ fileName: file.fileName, mimeType: file.mimeType, base64: toBase64(file.text), title: this.playlist.name });
        });
    }

    private async runAsync(work: () => Promise<void>): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        try {
            await work();
            this.close.emit();
        } catch (e) {
            console.warn(e);
            this.toast.emit("Couldn't export the playlist");
        } finally {
            this.busy = false;
        }
    }
}

/** Bottom sheet shown after picking a playlist file: what was found, the name, and what to do on a clash. */
@Component({
    selector: 'app-mobile-playlist-import',
    standalone: true,
    imports: [IconComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet m-sheet--tall m-xfer--import">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__head">
                <div class="m-row__text">
                    <div class="m-row__title">Import playlist</div>
                    <div class="m-row__sub">{{ preview.fileName }} · {{ preview.smartPlaylistXml != undefined ? 'smart playlist' : countLabel(preview.total) }}</div>
                </div>
            </div>
            <div class="m-sheet__list">
                <label class="m-xfer__label" for="xfer-name">Name</label>
                <div class="m-newpl">
                    <input id="xfer-name" type="text" [value]="name" (input)="name = $any($event.target).value" />
                </div>
                @if (nameTaken) {
                    <div class="m-xfer__clash">
                        <div class="m-xfer__clash-text">You already have a playlist called "{{ name.trim() }}"</div>
                        <div class="m-xfer__chips">
                            <button class="m-xfer__chip" [class.is-on]="mode === 'keepBoth'" (click)="mode = 'keepBoth'">Keep both</button>
                            @if (preview.smartPlaylistXml == undefined) {
                                <button class="m-xfer__chip" [class.is-on]="mode === 'add'" (click)="mode = 'add'">Add to existing</button>
                            }
                            <button class="m-xfer__chip" [class.is-on]="mode === 'replace'" (click)="mode = 'replace'">Replace</button>
                        </div>
                    </div>
                }
                @if (preview.smartPlaylistXml == undefined) {
                    <div class="m-xfer__stats">
                        <div class="m-xfer__stat m-xfer__stat--found">
                            <b>{{ preview.found.length }}</b><span>found in your library</span>
                        </div>
                        <div class="m-xfer__stat">
                            <b>{{ preview.missing.length }}</b><span>not found{{ keepMissing ? ', kept' : ', skipped' }}</span>
                        </div>
                    </div>
                    @if (preview.missing.length > 0) {
                        <div class="m-xfer__label">Not found</div>
                        @for (m of preview.missing; track $index) {
                            <div class="m-row m-xfer__missing">
                                <div class="m-avatar m-avatar--square"><i icon="note"></i></div>
                                <div class="m-row__text">
                                    <div class="m-row__title">{{ m.title || fileName(m.path) }}</div>
                                    <div class="m-row__sub">{{ subtitle(m.artist, m.album) }}</div>
                                </div>
                            </div>
                        }
                        <label class="m-xfer__keep">
                            <input type="checkbox" [checked]="keepMissing" (change)="keepMissing = $any($event.target).checked" />
                            Keep missing songs in the file, so they show up if I add them later
                        </label>
                    }
                } @else {
                    <div class="m-xfer__note">The rules come with it, so it fills itself from the music on this device.</div>
                }
            </div>
            <div class="m-xfer__buttons">
                <button class="m-pill m-xfer__grow" (click)="close.emit()">Cancel</button>
                <button class="m-pill m-pill--accent m-xfer__grow2" [disabled]="busy || !canImport" (click)="importAsync()">{{ buttonLabel }}</button>
            </div>
        </div>
    `,
})
export class MobilePlaylistImportComponent implements OnInit {
    @Input() public preview!: PlaylistImportPreview<TrackModel>;
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public imported: EventEmitter<string> = new EventEmitter();
    @Output() public toast: EventEmitter<string> = new EventEmitter();

    public name: string = '';
    public mode: ImportMode = 'keepBoth';
    public keepMissing: boolean = false;
    public busy: boolean = false;

    public constructor(
        private transfer: PlaylistTransferService,
        private playlistService: PlaylistServiceBase,
    ) {}

    public ngOnInit(): void {
        this.name = this.preview.name;
    }

    public get nameTaken(): boolean {
        return this.transfer.isNameTaken(this.preview, this.name);
    }

    public get canImport(): boolean {
        if (!this.name.trim()) return false;
        return this.preview.smartPlaylistXml != undefined || this.preview.found.length > 0 || this.keepMissing;
    }

    public get buttonLabel(): string {
        if (this.busy) return 'Importing…';
        if (this.preview.smartPlaylistXml != undefined) return 'Import';
        const n = this.preview.found.length + (this.keepMissing ? this.preview.missing.length : 0);
        return `Import ${this.countLabel(n)}`;
    }

    public countLabel(n: number): string {
        return n === 1 ? '1 song' : `${n} songs`;
    }

    public subtitle(artist: string, album: string): string {
        return [artist, album].filter((s) => s).join(' · ') || 'unknown artist';
    }

    public fileName(path: string): string {
        return path.replace(/\\/g, '/').split('/').pop() ?? path;
    }

    public async importAsync(): Promise<void> {
        if (this.busy || !this.canImport) return;
        this.busy = true;
        try {
            const mode: ImportMode = this.nameTaken ? this.mode : 'keepBoth';
            const saved = await this.transfer.importAsync(this.preview, this.name, mode, this.keepMissing, this.playlistService.playlistsParentFolderPath);
            this.imported.emit(saved);
        } catch (e) {
            console.warn(e);
            this.toast.emit("Couldn't import the playlist");
        } finally {
            this.busy = false;
        }
    }
}

function toBase64(text: string): string {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
}
