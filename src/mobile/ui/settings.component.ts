import { Component, EventEmitter, OnDestroy, OnInit, Output } from '@angular/core';
import { Subscription } from 'rxjs';
import { SettingsBase } from '../../app/common/settings/settings.base';
import { IndexingService } from '../../app/services/indexing/indexing.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { MetadataLookupService } from './metadata-lookup.service';
import { MobileLibraryService } from './mobile-library.service';
import { DopamineNative } from '../native';

@Component({
    selector: 'app-mobile-settings',
    standalone: true,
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
                    <div>Artist photos</div>
                    <div class="m-set__sub">From Fanart.tv</div>
                </div>
                <input type="checkbox" class="m-switch" [checked]="settings.showArtistImages" (change)="settings.showArtistImages = $any($event.target).checked" />
            </label>
            <label class="m-set">
                <div class="m-set__text">
                    <div>Wi-Fi only</div>
                    <div class="m-set__sub">Look things up only on Wi-Fi, to save mobile data</div>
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
    `,
})
export class MobileSettingsComponent implements OnInit, OnDestroy {
    @Output() public toast: EventEmitter<string> = new EventEmitter();

    public pending: number = 0;
    public missing: number = 0;
    public lookupStatus: string = '';
    private subscriptions: Subscription = new Subscription();

    public constructor(
        public settings: SettingsBase,
        public mobile: MobileSettingsStore,
        public lookup: MetadataLookupService,
        public indexing: IndexingService,
        public library: MobileLibraryService,
    ) {}

    public ngOnInit(): void {
        this.refreshPending();
        this.subscriptions.add(this.lookup.progress$.subscribe((p) => (this.lookupStatus = p)));
        this.subscriptions.add(this.lookup.applied$.subscribe(() => this.refreshPending()));
        this.subscriptions.add(this.indexing.indexingFinished$.subscribe(() => this.refreshPending()));
    }

    public ngOnDestroy(): void {
        this.subscriptions.unsubscribe();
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
