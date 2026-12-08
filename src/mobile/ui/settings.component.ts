import { Component, EventEmitter, OnDestroy, OnInit, Output } from '@angular/core';
import { Subscription } from 'rxjs';
import { SettingsBase } from '../../app/common/settings/settings.base';
import { IndexingService } from '../../app/services/indexing/indexing.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { MetadataLookupService } from './metadata-lookup.service';
import { MobileLibraryService } from './mobile-library.service';
import { DopamineNative } from '../native';
import { MobileFolderPickerComponent } from './folder-picker.component';
import { MobileBridgeService } from './mobile-bridge.service';

@Component({
    selector: 'app-mobile-settings',
    standalone: true,
    imports: [MobileFolderPickerComponent],
    template: `
        <div class="m-scroll m-settings">
            <h2>library</h2>
            <div class="m-set">
                <div class="m-set__text">
                    <div>Your music</div>
                    <div class="m-set__sub">{{ library.tracks.length }} songs, {{ library.albums.length }} albums</div>
                </div>
                <button class="m-pill" [disabled]="indexing.isIndexingCollection" (click)="rescanAsync()">
                    <i class="las la-sync" [class.m-spin]="indexing.isIndexingCollection"></i> {{ indexing.isIndexingCollection ? 'scanning' : 'rescan' }}
                </button>
            </div>

            <button class="m-set m-set--action" (click)="openFolders()">
                <i class="las la-folder-open"></i>
                <div class="m-set__text">
                    <div>Music folders</div>
                    <div class="m-set__sub">{{ foldersSummary }}</div>
                </div>
                <i class="las la-angle-right m-set__chevron"></i>
            </button>

            <label class="m-set">
                <div class="m-set__text">
                    <div>Song volume badges</div>
                    <div class="m-set__sub">Show a speaker and the level next to songs whose volume you changed</div>
                </div>
                <input type="checkbox" class="m-switch" [checked]="mobile.songVolumeBadges" (change)="mobile.songVolumeBadges = $any($event.target).checked" />
            </label>

            <h2>widgets</h2>
            <div class="m-set m-set--slider">
                <div class="m-set__text">
                    <div>Widget background</div>
                    <div class="m-set__sub">How see-through the home screen widgets are</div>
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
                        <i class="las la-music"></i><span>Song name <span class="m-opacity__dim">- Artist</span></span>
                    </div>
                </div>
            </div>

            <h2>online</h2>
            <label class="m-set">
                <div class="m-set__text">
                    <div>Download missing covers</div>
                    <div class="m-set__sub">From Last.fm</div>
                </div>
                <input type="checkbox" class="m-switch" [checked]="settings.downloadMissingAlbumCovers" (change)="settings.downloadMissingAlbumCovers = $any($event.target).checked" />
            </label>
            <label class="m-set">
                <div class="m-set__text">
                    <div>Fill missing album artists</div>
                    <div class="m-set__sub">Looked up on MusicBrainz. Kept in the app; your files aren't changed</div>
                </div>
                <input type="checkbox" class="m-switch" [checked]="mobile.fillMissingAlbumArtists" (change)="setFillArtists($any($event.target).checked)" />
            </label>
            <label class="m-set">
                <div class="m-set__text">
                    <div>Fill missing year and genre</div>
                    <div class="m-set__sub">Only when the tag is empty</div>
                </div>
                <input type="checkbox" class="m-switch" [checked]="mobile.fillMissingYearAndGenre" (change)="setFillYearGenre($any($event.target).checked)" />
            </label>
            <label class="m-set">
                <div class="m-set__text">
                    <div>Wi-Fi only</div>
                    <div class="m-set__sub">Download album covers, lyrics and missing song info only on Wi-Fi, to save mobile data</div>
                </div>
                <input type="checkbox" class="m-switch" [checked]="mobile.onlineWifiOnly" (change)="mobile.onlineWifiOnly = $any($event.target).checked" />
            </label>
            <button class="m-set m-set--action" [disabled]="lookup.isRunning" (click)="checkNowAsync()">
                <i class="las la-search"></i>
                <div class="m-set__text">
                    <div>Check library now</div>
                    <div class="m-set__sub">{{ lookupStatus || lookupSummary }}</div>
                </div>
            </button>

            <h2>about</h2>
            <div class="m-set">
                <div class="m-set__text">
                    <div>Dopamine for Android</div>
                    <div class="m-set__sub">Based on Dopamine by Digimezzo. Free software under the GPL-3.0 license.</div>
                </div>
            </div>
            <button class="m-set m-set--action" (click)="openSource()">
                <i class="lab la-github"></i>
                <div class="m-set__text"><div>Source code</div><div class="m-set__sub">github.com/taldav12/dopamine-app</div></div>
            </button>
            <div class="m-list-spacer"></div>
        </div>
        @if (pickingFolders) {
            <app-mobile-folder-picker [initial]="folderSnapshot" (saved)="saveFoldersAsync($event)" (cancel)="closeFolders()"></app-mobile-folder-picker>
        }
    `,
})
export class MobileSettingsComponent implements OnInit, OnDestroy {
    @Output() public toast: EventEmitter<string> = new EventEmitter();

    public pending: number = 0;
    public pickingFolders: boolean = false;
    public opacity: number = 95;
    public folderSnapshot: string[] = [];
    private removeBack?: () => void;
    public missing: number = 0;
    public lookupStatus: string = '';
    private subscriptions: Subscription = new Subscription();

    public constructor(
        public settings: SettingsBase,
        public mobile: MobileSettingsStore,
        public lookup: MetadataLookupService,
        public indexing: IndexingService,
        public library: MobileLibraryService,
        private bridge: MobileBridgeService,
    ) {}

    public ngOnInit(): void {
        this.opacity = this.mobile.widgetOpacity;
        this.refreshPending();
        this.subscriptions.add(this.lookup.progress$.subscribe((p) => (this.lookupStatus = p)));
        this.subscriptions.add(this.lookup.applied$.subscribe(() => this.refreshPending()));
        this.subscriptions.add(this.indexing.indexingFinished$.subscribe(() => this.refreshPending()));
    }

    public ngOnDestroy(): void {
        this.subscriptions.unsubscribe();
        this.removeBack?.();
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
        if (this.missing > 0) return `${albums(this.missing)} not found on MusicBrainz, shown with the song's own artist`;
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

    public openSource(): void {
        void DopamineNative.openUrl({ url: 'https://github.com/taldav12/dopamine-app' });
    }
}
