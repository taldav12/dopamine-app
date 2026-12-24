import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { PlaylistServiceBase } from '../../app/services/playlist/playlist.service.base';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { TrackModel } from '../../app/services/track/track-model';
import { FileAccessBase } from '../../app/common/io/file-access.base';
import { IconComponent } from './icon.component';
import { SheetDirective } from './sheet.directive';

interface Choice {
    playlist: PlaylistModel;
    count: number;
    /** The songs were all in this playlist when the sheet opened. */
    alreadyIn: boolean;
    /** Ticked now: unticking one that was already in takes the songs out. */
    checked: boolean;
    /** This playlist's entries for the songs, used to take them out. */
    entries: TrackModel[];
}

/** Bottom sheet for putting songs into (or taking them out of) one or more playlists at once. */
@Component({
    selector: 'app-mobile-add-to-playlist',
    standalone: true,
    imports: [IconComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="cancel.emit()"></div>
        <div class="m-sheet m-sheet--tall">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header">
                <span>Add to playlist</span>
                <button class="m-textbtn" (click)="saveAsync()">{{ anyChanged ? 'Done' : 'Close' }}</button>
            </div>
            @if (creating) {
                <div class="m-newpl">
                    <input
                        #name
                        type="text"
                        placeholder="Playlist name"
                        [value]="newName"
                        (input)="newName = $any($event.target).value; error = ''"
                        (keyup.enter)="createAsync()"
                        autofocus
                    />
                    <button class="m-pill m-pill--accent" (click)="createAsync()">Create</button>
                </div>
                @if (error) {
                    <div class="m-error">{{ error }}</div>
                }
            } @else {
                <button class="m-sheet__item m-sheet__item--accent" (click)="creating = true"><i icon="plus"></i> New playlist</button>
            }
            <div class="m-sheet__list">
                @for (c of choices; track c.playlist.path) {
                    <label class="m-check">
                        <input type="checkbox" [checked]="c.checked" (change)="c.checked = $any($event.target).checked" />
                        <span class="m-check__box"><i icon="check"></i></span>
                        <span class="m-check__name">{{ c.playlist.name }}</span>
                        <span class="m-check__count">{{ c.alreadyIn && !c.checked ? 'will be removed' : c.count }}</span>
                    </label>
                }
                @if (!loading && choices.length === 0) {
                    <div class="m-empty">No playlists yet. Create your first one above.</div>
                }
                <div class="m-check is-disabled">
                    <span class="m-check__box m-check__box--smart"><i icon="heart"></i></span>
                    <span class="m-check__name">Favorites</span>
                    <span class="m-check__count">Use the heart</span>
                </div>
            </div>
        </div>
    `,
})
export class MobileAddToPlaylistComponent implements OnInit {
    @Input() public tracks: TrackModel[] = [];
    /** Names of the playlists the songs were added to and taken out of. */
    @Output() public done: EventEmitter<{ added: string[]; removed: string[] }> = new EventEmitter();
    @Output() public cancel: EventEmitter<void> = new EventEmitter();

    public choices: Choice[] = [];
    public loading: boolean = true;
    public creating: boolean = false;
    public newName: string = '';
    public error: string = '';
    private saving: boolean = false;

    public constructor(
        private playlistService: PlaylistServiceBase,
        private fileAccess: FileAccessBase,
    ) {}

    public get anyChanged(): boolean {
        return this.choices.some((c) => c.checked !== c.alreadyIn);
    }

    public async ngOnInit(): Promise<void> {
        await this.loadAsync();
    }

    private async loadAsync(): Promise<void> {
        this.loading = true;
        // Keep what was already ticked or unticked when the list reloads (after "new playlist").
        const before = new Map(this.choices.map((c) => [c.playlist.path, c.checked]));
        const all = (await this.playlistService.getPlaylistsInParentFolder()).filter((p) => !p.isDefault);
        all.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        const paths = new Set(this.tracks.map((t) => t.path));
        const choices: Choice[] = [];
        for (const p of all.filter((x) => !x.isSmartPlaylist)) {
            const inPlaylist = (await this.playlistService.getTracksAsync([p])).tracks;
            const present = new Set(inPlaylist.map((t) => t.path));
            const alreadyIn = paths.size > 0 && [...paths].every((x) => present.has(x));
            const entries = inPlaylist.filter((t) => paths.has(t.path));
            choices.push({ playlist: p, count: inPlaylist.length, alreadyIn, checked: before.get(p.path) ?? alreadyIn, entries });
        }
        this.choices = choices;
        this.loading = false;
    }

    public async createAsync(): Promise<void> {
        const name = this.newName.trim().replace(/[\\/:*?"<>|]/g, '');
        if (!name) {
            this.error = 'Enter a name';
            return;
        }
        const folder = this.playlistService.playlistsParentFolderPath;
        const path = this.fileAccess.combinePath([folder, `${name}.m3u`]);
        if (this.fileAccess.pathExists(path)) {
            this.error = 'A playlist with that name already exists';
            return;
        }
        this.fileAccess.createFullDirectoryPathIfDoesNotExist(folder);
        this.fileAccess.createFile(path);
        this.playlistService.notifyPlaylistsChanged();
        this.creating = false;
        this.newName = '';
        await this.loadAsync();
        const created = this.choices.find((c) => c.playlist.path === path);
        if (created) created.checked = true;
    }

    public async saveAsync(): Promise<void> {
        // A second tap on Done while saving does nothing.
        if (this.saving) return;
        this.saving = true;
        const added: string[] = [];
        const removed: string[] = [];
        try {
            for (const c of this.choices.filter((x) => x.checked && !x.alreadyIn)) {
                const existing = new Set((await this.playlistService.getTracksAsync([c.playlist])).tracks.map((t) => t.path));
                const toAdd = this.tracks.filter((t) => !existing.has(t.path));
                if (toAdd.length > 0) {
                    await this.playlistService.addTracksToPlaylistAsync(c.playlist.path, c.playlist.name, toAdd);
                }
                added.push(c.playlist.name);
            }
            for (const c of this.choices.filter((x) => !x.checked && x.alreadyIn)) {
                if (c.entries.length === 0) continue;
                await this.playlistService.removeTracksFromPlaylistsAsync(c.entries);
                removed.push(c.playlist.name);
            }
        } finally {
            this.saving = false;
        }
        if (added.length > 0) this.playlistService.notifyPlaylistTracksChanged();
        this.done.emit({ added, removed });
    }
}
