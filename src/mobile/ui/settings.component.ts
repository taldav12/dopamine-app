import { Component, EventEmitter, OnDestroy, OnInit, Output } from '@angular/core';
import { Subscription } from 'rxjs';
import { SettingsBase } from '../../app/common/settings/settings.base';
import { IndexingService } from '../../app/services/indexing/indexing.service';
import { LyricsLibraryService } from './lyrics-library.service';
import { MobileLyricsService } from './mobile-lyrics.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { MetadataLookupService } from './metadata-lookup.service';
import { MobileLibraryService } from './mobile-library.service';
import { DopamineNative } from '../native';
import { MobileFolderPickerComponent } from './folder-picker.component';
import { MobileBridgeService } from './mobile-bridge.service';
import { BackupService } from './backup.service';
import { BackupFile, BackupSummary, formatBytes, summarizeBackup } from './backup';
import { CAR_MAX_TABS, CAR_TAB_TITLES, CAR_TABS, CarTab } from './car-library';
import { CarLibraryService } from './car-library.service';
import { FavoritesKeeperService } from './favorites-keeper.service';
import { prefersLessMotion } from './glide';
import { IconComponent } from './icon.component';
import { SheetDirective } from './sheet.directive';

@Component({
    selector: 'app-mobile-settings',
    standalone: true,
    imports: [IconComponent, MobileFolderPickerComponent, SheetDirective],
    styles: [
        `
            .m-restore {
                padding: 4px 18px 8px;
            }
            .m-restore__date {
                font-size: var(--m-fs-20);
                font-weight: 600;
            }
            .m-restore p {
                margin: 12px 0 0;
                font-size: 14px;
                line-height: 1.45;
                color: var(--m-text2);
            }
            .m-restore__buttons {
                display: flex;
                justify-content: flex-end;
                gap: 10px;
                padding: 10px 18px 6px;
            }
        `,
    ],
    template: `
        <div class="m-scroll m-settings">
            <h2>Library</h2>
            <div class="m-setgroup">
                <div class="m-set">
                    <i icon="library"></i>
                    <div class="m-set__text">
                        <div>Your music</div>
                        <div class="m-set__sub">{{ library.tracks.length }} songs, {{ library.albums.length }} albums</div>
                    </div>
                    <button class="m-pill" [disabled]="indexing.isIndexingCollection" (click)="rescanAsync()">
                        <i icon="sync" [class.m-spin]="indexing.isIndexingCollection"></i>
                        {{ indexing.isIndexingCollection ? 'Scanning' : 'Rescan' }}
                    </button>
                </div>
                <button class="m-set m-set--action" (click)="openFolders()">
                    <i icon="folder-open"></i>
                    <div class="m-set__text">
                        <div>Music folders</div>
                        <div class="m-set__sub">{{ foldersSummary }}</div>
                    </div>
                    <i icon="right" class="m-set__chevron"></i>
                </button>
                <label class="m-set">
                    <i icon="volume"></i>
                    <div class="m-set__text">
                        <div>Song volume badges</div>
                        <div class="m-set__sub">Mark songs with their own level</div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="mobile.songVolumeBadges"
                        (change)="mobile.songVolumeBadges = $any($event.target).checked"
                    />
                </label>
                <label class="m-set">
                    <i icon="palette"></i>
                    <div class="m-set__text">
                        <div>Colors from the album art</div>
                        <div class="m-set__sub">Now playing matches the cover</div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="mobile.artColors"
                        (change)="mobile.artColors = $any($event.target).checked"
                    />
                </label>
                <label class="m-set">
                    <i icon="bars"></i>
                    <div class="m-set__text">
                        <div>Bars that move with the music</div>
                        <div class="m-set__sub">
                            {{ lessMotion ? "Hidden while your phone's animations are off" : 'On Now playing. Tap the cover to show or hide them' }}
                        </div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="mobile.visualizer"
                        (change)="mobile.visualizer = $any($event.target).checked"
                    />
                </label>
            </div>

            <h2>Lyrics</h2>
            <div class="m-setgroup">
                <div class="m-set">
                    <i icon="lyrics"></i>
                    <div class="m-set__text">
                        <div>Lyrics saved for search</div>
                        <div class="m-set__sub">{{ lyricsSummary }}</div>
                    </div>
                </div>
                <button class="m-set m-set--action" (click)="lyricsFolderAsync()">
                    <i icon="folder-open"></i>
                    <div class="m-set__text">
                        <div>Lyrics files (.lrc)</div>
                        <div class="m-set__sub">{{ lyricsFoldersSummary }}</div>
                    </div>
                    <i icon="right" class="m-set__chevron"></i>
                </button>
                <label class="m-set">
                    <i icon="download"></i>
                    <div class="m-set__text">
                        <div>Find missing lyrics online</div>
                        <div class="m-set__sub">{{ mobile.findLyricsOnline ? 'From LRCLIB, by title and artist' : 'Only lyrics from your files' }}</div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="mobile.findLyricsOnline"
                        (change)="setFindLyrics($any($event.target).checked)"
                    />
                </label>
            </div>

            <h2>Audio</h2>
            <div class="m-setgroup">
                <label class="m-set">
                    <i icon="crossfade"></i>
                    <div class="m-set__text">
                        <div>Crossfade</div>
                        <div class="m-set__sub">
                            @if (mobile.crossfade) {
                                Songs blend for {{ crossfadeSeconds }} {{ crossfadeSeconds === 1 ? 'second' : 'seconds' }}
                            } @else {
                                Blend the end of a song into the next
                            }
                        </div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="mobile.crossfade"
                        (change)="mobile.crossfade = $any($event.target).checked"
                    />
                </label>
                @if (mobile.crossfade) {
                    <div class="m-opacity m-opacity--under">
                        <input
                            type="range"
                            min="1"
                            max="12"
                            step="1"
                            [value]="crossfadeSeconds"
                            (input)="crossfadeSeconds = +$any($event.target).value"
                            (change)="mobile.crossfadeSeconds = +$any($event.target).value"
                            aria-label="Crossfade length in seconds"
                        />
                        <span class="m-opacity__value">{{ crossfadeSeconds }} s</span>
                    </div>
                    <label class="m-set m-set--under">
                        <div class="m-set__text">
                            <div>Keep albums as recorded</div>
                            <div class="m-set__sub">No blend between its songs</div>
                        </div>
                        <input
                            type="checkbox"
                            class="m-switch"
                            [checked]="mobile.crossfadeKeepAlbums"
                            (change)="mobile.crossfadeKeepAlbums = $any($event.target).checked"
                        />
                    </label>
                }
                <label class="m-set">
                    <i icon="headphones"></i>
                    <div class="m-set__text">
                        <div>Mono audio</div>
                        <div class="m-set__sub">Same sound in both ears</div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="mobile.monoAudio"
                        (change)="mobile.monoAudio = $any($event.target).checked"
                    />
                </label>
            </div>

            <h2>Widgets</h2>
            <div class="m-setgroup">
                <div class="m-set m-set--top">
                    <i icon="widgets"></i>
                    <div class="m-set__text">
                        <div>Widget background</div>
                        <div class="m-set__sub">How see-through the widgets are</div>
                        <div class="m-opacity">
                            <input
                                type="range"
                                min="0"
                                max="100"
                                step="5"
                                [value]="opacity"
                                (input)="opacity = +$any($event.target).value"
                                (change)="saveOpacity(+$any($event.target).value)"
                                aria-label="Widget background opacity"
                            />
                            <span class="m-opacity__value">{{ opacity }}%</span>
                        </div>
                        <div class="m-opacity__preview" [style.background]="'rgba(22,22,22,' + opacity / 100 + ')'">
                            <i icon="note"></i><span>Song name <span class="m-opacity__dim">- Artist</span></span>
                        </div>
                    </div>
                </div>
            </div>

            <h2>In the car</h2>
            <div class="m-setgroup">
                <div class="m-set m-set--top">
                    <i icon="car"></i>
                    <div class="m-set__text">
                        <div>Tabs on the car screen</div>
                        <div class="m-set__sub">Android Auto shows up to {{ carMaxTabs }}</div>
                        <div class="m-cartabs" role="group" aria-label="Tabs on the car screen">
                            @for (tab of carTabs; track tab) {
                                <button
                                    class="m-chip"
                                    [class.is-on]="isCarTab(tab)"
                                    [attr.aria-pressed]="isCarTab(tab)"
                                    (click)="toggleCarTab(tab)"
                                >
                                    {{ carTabTitle(tab) }}
                                </button>
                            }
                        </div>
                    </div>
                </div>
                <div class="m-set">
                    <i icon="voice"></i>
                    <div class="m-set__text">
                        <div>Ask by voice</div>
                        <div class="m-set__sub">Say “play Rumours on Dopamine”</div>
                    </div>
                </div>
            </div>

            <h2>Online</h2>
            <div class="m-setgroup">
                <label class="m-set">
                    <i icon="cover-download"></i>
                    <div class="m-set__text">
                        <div>Download missing covers</div>
                        <div class="m-set__sub">From Last.fm</div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="settings.downloadMissingAlbumCovers"
                        (change)="settings.downloadMissingAlbumCovers = $any($event.target).checked"
                    />
                </label>
                <label class="m-set">
                    <i icon="person-add"></i>
                    <div class="m-set__text">
                        <div>Fill missing album artists</div>
                        <div class="m-set__sub">Your files stay as they are</div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="mobile.fillMissingAlbumArtists"
                        (change)="setFillArtists($any($event.target).checked)"
                    />
                </label>
                <label class="m-set">
                    <i icon="calendar"></i>
                    <div class="m-set__text">
                        <div>Fill missing year and genre</div>
                        <div class="m-set__sub">Only when the tag is empty</div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="mobile.fillMissingYearAndGenre"
                        (change)="setFillYearGenre($any($event.target).checked)"
                    />
                </label>
                <label class="m-set">
                    <i icon="wifi"></i>
                    <div class="m-set__text">
                        <div>Wi-Fi only</div>
                        <div class="m-set__sub">Covers, lyrics and song info wait for Wi-Fi</div>
                    </div>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="mobile.onlineWifiOnly"
                        (change)="mobile.onlineWifiOnly = $any($event.target).checked"
                    />
                </label>
                <button class="m-set m-set--action" [disabled]="lookup.isRunning" (click)="checkNowAsync()">
                    <i icon="search"></i>
                    <div class="m-set__text">
                        <div>Check library now</div>
                        <div class="m-set__sub">{{ lookupStatus || lookupSummary }}</div>
                    </div>
                </button>
            </div>

            <h2>Backup</h2>
            <div class="m-setgroup">
                <button class="m-set m-set--action" [disabled]="backupBusy" (click)="backUpAsync()">
                    <i icon="backup"></i>
                    <div class="m-set__text">
                        <div>Back up your data</div>
                        <div class="m-set__sub">{{ backupSummary }}</div>
                    </div>
                </button>
                <button class="m-set m-set--action" [disabled]="backupBusy" (click)="restoreInput.click()">
                    <i icon="restore"></i>
                    <div class="m-set__text">
                        <div>Restore from a backup</div>
                        <div class="m-set__sub">Pick a Dopamine backup file</div>
                    </div>
                </button>
                <input #restoreInput type="file" accept="application/json,.json" hidden (change)="pickedAsync(restoreInput)" />
                <button class="m-set m-set--action" (click)="bringBackFavorites()">
                    <i icon="heart-plus"></i>
                    <div class="m-set__text">
                        <div>Bring back favorites</div>
                        <div class="m-set__sub">For songs that lost their heart</div>
                    </div>
                </button>
            </div>

            <h2>About</h2>
            <div class="m-setgroup">
                <div class="m-set">
                    <i icon="info"></i>
                    <div class="m-set__text">
                        <div>Dopamine for Android</div>
                        <div class="m-set__sub">Based on Dopamine by Digimezzo, GPL-3.0</div>
                    </div>
                </div>
                <button class="m-set m-set--action" (click)="openSource()">
                    <i icon="code"></i>
                    <div class="m-set__text">
                        <div>Source code</div>
                        <div class="m-set__sub">github.com/taldav12/dopamine-app</div>
                    </div>
                </button>
            </div>
            <div class="m-list-spacer"></div>
        </div>
        @if (restoring; as r) {
            <div class="m-sheet-backdrop" (click)="cancelRestore()"></div>
            <div class="m-sheet">
                <div class="m-sheet__handle"></div>
                <div class="m-sheet__header"><span>Restore this backup?</span></div>
                <div class="m-restore">
                    <div class="m-restore__date">{{ restoreDate(r.summary) }}</div>
                    <div class="m-set__sub">{{ restoreDetails(r.summary) }}</div>
                    <p>
                        Your playlists, ratings, favorites, play history, song volumes and settings on this phone are replaced with the ones
                        in the backup. Your music files aren't touched. The app restarts when it's done.
                    </p>
                </div>
                <div class="m-restore__buttons">
                    <button class="m-pill" (click)="cancelRestore()">Cancel</button>
                    <button class="m-pill m-pill--accent" [disabled]="backupBusy" (click)="restoreAsync(r.backup)">
                        <i icon="upload"></i> {{ backupBusy ? 'Restoring…' : 'Restore' }}
                    </button>
                </div>
            </div>
        }
        @if (pickingFolders) {
            <app-mobile-folder-picker
                [initial]="folderSnapshot"
                (saved)="saveFoldersAsync($event)"
                (cancel)="closeFolders()"
            ></app-mobile-folder-picker>
        }
    `,
})
export class MobileSettingsComponent implements OnInit, OnDestroy {
    public readonly lessMotion: boolean = prefersLessMotion();
    @Output() public toast: EventEmitter<string> = new EventEmitter();
    public readonly carTabs: CarTab[] = CAR_TABS;
    public readonly carMaxTabs: number = CAR_MAX_TABS;

    public pending: number = 0;
    public pickingFolders: boolean = false;
    public opacity: number = 95;
    /** Follows the slider while it's dragged; saved when it's let go. */
    public crossfadeSeconds: number = 5;
    public folderSnapshot: string[] = [];
    private removeBack?: () => void;
    public missing: number = 0;
    public lookupStatus: string = '';
    public backupBusy: boolean = false;
    public restoring?: { backup: BackupFile; summary: BackupSummary };
    private removeRestoreBack?: () => void;
    private subscriptions: Subscription = new Subscription();

    public constructor(
        public settings: SettingsBase,
        public mobile: MobileSettingsStore,
        public lookup: MetadataLookupService,
        public indexing: IndexingService,
        public library: MobileLibraryService,
        private bridge: MobileBridgeService,
        private backups: BackupService,
        private carLibrary: CarLibraryService,
        private lyrics: MobileLyricsService,
        private savedLyrics: LyricsLibraryService,
        private favoritesKeeper: FavoritesKeeperService,
    ) {}

    public bringBackFavorites(): void {
        const count = this.favoritesKeeper.bringBack();
        if (count > 0) this.library.reload();
        this.toast.emit(
            count === 0 ? 'No missing favorites found' : count === 1 ? 'Brought back 1 favorite' : `Brought back ${count} favorites`,
        );
    }

    public get lyricsSummary(): string {
        const { withLyrics, checked, total } = this.savedLyrics.progress;
        const have = `${withLyrics.toLocaleString()} of ${total.toLocaleString()} songs`;
        return this.savedLyrics.isCollecting ? `${have}, ${(total - checked).toLocaleString()} still to check` : have;
    }

    public setFindLyrics(v: boolean): void {
        this.mobile.findLyricsOnline = v;
        if (v) this.savedLyrics.collectSoon(0);
    }

    public lyricsFolders: string[] = [];

    public get lyricsFoldersSummary(): string {
        if (this.lyricsFolders.length === 0) return 'Allow access to show synced lyrics';
        const names = this.lyricsFolders.map(
            (f) => f.replace(/^\/storage\/emulated\/0\/?/, '').replace(/^\/storage\/[^/]+\/?/, 'SD card/') || 'Phone storage',
        );
        return `From ${names.join(', ')}`;
    }

    /** Lets the app read .lrc files: Android asks which folder (the Music folder). */
    public async lyricsFolderAsync(): Promise<void> {
        try {
            if (await this.lyrics.pickFolderAsync()) this.lyricsFolders = await this.lyrics.foldersAsync();
        } catch {
            // The picker isn't there (very old phones): nothing changes.
        }
    }

    public isCarTab(tab: CarTab): boolean {
        return this.mobile.carTabs.includes(tab);
    }

    public carTabTitle(tab: CarTab): string {
        return CAR_TAB_TITLES[tab];
    }

    /** Tabs keep their usual order; at least one stays, at most four. */
    public toggleCarTab(tab: CarTab): void {
        const on = this.mobile.carTabs;
        if (on.includes(tab)) {
            if (on.length === 1) {
                this.toast.emit('The car needs at least one tab');
                return;
            }
            this.mobile.carTabs = on.filter((t) => t !== tab);
        } else {
            if (on.length >= CAR_MAX_TABS) {
                this.toast.emit(`Android Auto shows up to ${CAR_MAX_TABS} tabs: turn one off first`);
                return;
            }
            this.mobile.carTabs = CAR_TABS.filter((t) => t === tab || on.includes(t));
        }
        this.carLibrary.markDirty(500);
    }

    public ngOnInit(): void {
        void this.lyrics.foldersAsync().then((f) => (this.lyricsFolders = f));
        this.opacity = this.mobile.widgetOpacity;
        this.crossfadeSeconds = this.mobile.crossfadeSeconds;
        this.refreshPending();
        void this.savedLyrics.loadAsync();
        this.subscriptions.add(this.lookup.progress$.subscribe((p) => (this.lookupStatus = p)));
        this.subscriptions.add(this.lookup.applied$.subscribe(() => this.refreshPending()));
        this.subscriptions.add(this.indexing.indexingFinished$.subscribe(() => this.refreshPending()));
    }

    public ngOnDestroy(): void {
        this.subscriptions.unsubscribe();
        this.removeBack?.();
        this.removeRestoreBack?.();
    }

    private refreshPending(): void {
        try {
            this.pending = this.lookup.pendingCount();
            this.missing = this.lookup.findMissing().length;
        } catch {
            this.pending = 0;
            this.missing = 0;
        }
    }

    public get foldersSummary(): string {
        const folders = this.mobile.musicFolders;
        if (folders.length === 0) return 'All music on this phone';
        const names = folders.map((f) => f.replace(/^\/storage\/emulated\/0\//, '').replace(/^\/storage\//, 'SD card: '));
        return names.join(', ');
    }

    public saveOpacity(value: number): void {
        this.mobile.widgetOpacity = value;
        this.opacity = this.mobile.widgetOpacity;
        void this.bridge.updateWidgetsAsync();
    }

    public openFolders(): void {
        this.folderSnapshot = this.mobile.musicFolders;
        this.pickingFolders = true;
        this.removeBack = this.bridge.pushBackHandler(() => {
            this.closeFolders();
            return true;
        });
    }

    public closeFolders(): void {
        this.pickingFolders = false;
        this.removeBack?.();
        this.removeBack = undefined;
    }

    public async saveFoldersAsync(folders: string[]): Promise<void> {
        this.closeFolders();
        const before = this.mobile.musicFolders.join('|');
        if (before === folders.join('|')) return;
        this.mobile.musicFolders = folders;
        this.toast.emit('Updating your library…');
        await this.indexing.indexCollectionAlwaysAsync();
    }

    public get lookupSummary(): string {
        const albums = (n: number): string => (n === 1 ? '1 album' : `${n} albums`);
        if (this.pending > 0) return `${albums(this.pending)} to look up`;
        if (this.missing > 0) return `${albums(this.missing)} not found on MusicBrainz`;
        return 'Nothing missing';
    }

    public setFillArtists(v: boolean): void {
        this.mobile.fillMissingAlbumArtists = v;
        this.refreshPending();
    }

    public setFillYearGenre(v: boolean): void {
        this.mobile.fillMissingYearAndGenre = v;
        this.refreshPending();
    }

    public async rescanAsync(): Promise<void> {
        await this.indexing.indexCollectionAlwaysAsync();
    }

    public async checkNowAsync(): Promise<void> {
        await this.lookup.runIfEnabledAsync(true);
        this.refreshPending();
        this.toast.emit('Library check finished');
    }

    public get backupSummary(): string {
        const last = this.mobile.lastBackupAt;
        if (!last) return 'Playlists, favorites, stats and settings';
        return `Last backup: ${new Date(last).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }

    public async backUpAsync(): Promise<void> {
        if (this.backupBusy) return;
        this.backupBusy = true;
        try {
            await this.backups.exportAsync();
            this.mobile.lastBackupAt = Date.now();
            this.toast.emit('Backup saved to Downloads/Dopamine');
        } catch {
            this.toast.emit("Couldn't save the backup");
        } finally {
            this.backupBusy = false;
        }
    }

    public async pickedAsync(input: HTMLInputElement): Promise<void> {
        const file = input.files?.[0];
        // Lets the same file be picked again later.
        input.value = '';
        if (!file) return;
        try {
            const backup = await this.backups.readAsync(file);
            this.restoring = { backup, summary: summarizeBackup(backup) };
            this.removeRestoreBack = this.bridge.pushBackHandler(() => {
                this.cancelRestore();
                return true;
            });
        } catch (e) {
            this.toast.emit(e instanceof Error ? e.message : "Couldn't read that file");
        }
    }

    public cancelRestore(): void {
        if (this.backupBusy) return;
        this.restoring = undefined;
        this.removeRestoreBack?.();
        this.removeRestoreBack = undefined;
    }

    public async restoreAsync(backup: BackupFile): Promise<void> {
        if (this.backupBusy) return;
        this.backupBusy = true;
        try {
            await this.backups.restoreAsync(backup);
        } catch {
            this.backupBusy = false;
            this.toast.emit("Couldn't restore the backup. Close the app, open it again and try once more.");
        }
    }

    public restoreDate(s: BackupSummary): string {
        if (s.createdAt.getTime() === 0) return 'Backup';
        return `Backup from ${s.createdAt.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
    }

    public restoreDetails(s: BackupSummary): string {
        const playlists = s.playlists === 1 ? '1 playlist' : `${s.playlists} playlists`;
        return `${playlists} · ${formatBytes(s.bytes)}`;
    }

    public openSource(): void {
        void DopamineNative.openUrl({ url: 'https://github.com/taldav12/dopamine-app' });
    }
}
