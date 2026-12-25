import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { DopamineNative } from '../native';
import { MobileAlbumArtComponent } from './album-art.component';
import { MobileLibraryService } from './mobile-library.service';
import { MobilePlaylistArtComponent } from './playlist-art.component';
import { SPOTIFY_LINK_LIMIT, SpotifyMatch, SpotifyPlaylist, spotifyPlaylistId, spotifyShortLink } from './spotify-playlist';
import { SpotifyPlaylistsService, SpotifySyncOutcome } from './spotify-playlists.service';
import { IconComponent } from './icon.component';
import { IconName } from './icons';
import { SheetDirective } from './sheet.directive';

/** Spotify's own icon (green circle, dark waves), marking playlists that came from Spotify. */
@Component({
    selector: 'app-spotify-icon',
    standalone: true,
    template: `
        <svg [attr.width]="size" [attr.height]="size" viewBox="0 0 24 24" role="img" aria-label="From Spotify">
            <circle cx="12" cy="12" r="10.5" fill="#000" />
            <path
                fill="#1ED760"
                d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"
            />
        </svg>
    `,
    styles: [':host{display:inline-flex;flex-shrink:0;line-height:0}'],
})
export class SpotifyIconComponent {
    @Input() public size: number = 16;
}

type Filter = 'all' | 'found' | 'check' | 'missing';

/**
 * "From a Spotify link": paste or share a playlist link, see which songs are on the phone, check
 * the close matches, then save it as a playlist that stays linked to Spotify. A .csv export
 * (for playlists over 100 songs) comes in through `csv` and skips the link step.
 */
@Component({
    selector: 'app-mobile-spotify-import',
    standalone: true,
    imports: [IconComponent, SheetDirective, SpotifyIconComponent, MobileAlbumArtComponent, MobilePlaylistArtComponent],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        @if (!playlist) {
            <div class="m-sheet">
                <div class="m-sheet__handle"></div>
                <div class="m-sheet__header">
                    <span class="m-sp__titleline"><app-spotify-icon [size]="20"></app-spotify-icon> From a Spotify link</span>
                </div>
                <label class="m-xfer__label" for="sp-link">Playlist link</label>
                <div class="m-newpl m-sp__link">
                    <input
                        id="sp-link"
                        type="url"
                        inputmode="url"
                        placeholder="open.spotify.com/playlist/…"
                        [value]="link"
                        (input)="link = $any($event.target).value; error = ''; pasted = false"
                        (keydown.enter)="findAsync()"
                    />
                    @if (link) {
                        <button class="m-iconbtn" aria-label="Clear link" (click)="link = ''; pasted = false; error = ''">
                            <i icon="close"></i>
                        </button>
                    } @else {
                        <button class="m-pill" (click)="pasteAsync()"><i icon="paste"></i> Paste</button>
                    }
                </div>
                @if (error) {
                    <div class="m-sp__error">{{ error }}</div>
                } @else if (pasted) {
                    <div class="m-xfer__note m-sp__hint"><i icon="paste"></i> Pasted from your clipboard</div>
                } @else {
                    <div class="m-xfer__note">In Spotify, open the playlist, tap Share › Copy link. Or share it straight to Dopamine.</div>
                }
                <div class="m-xfer__buttons">
                    <button class="m-pill m-xfer__grow" (click)="close.emit()">Cancel</button>
                    <button class="m-pill m-pill--accent m-xfer__grow2" [disabled]="busy || !looksLikeLink" (click)="findAsync()">
                        {{ busy ? 'Reading the playlist…' : 'Find my songs' }}
                    </button>
                </div>
                <div class="m-xfer__note">
                    The playlist must be public. A link shows its first {{ limit }} songs; for longer ones, export a .csv and use Import
                    from a file.
                </div>
            </div>
        } @else {
            <div class="m-sheet m-sheet--tall m-sp">
                <div class="m-sheet__handle"></div>
                <div class="m-sp__top">
                    <app-mobile-playlist-art
                        class="m-sp__art"
                        kind="playlist"
                        [tracks]="coverTracks"
                        [label]="name"
                        [size]="200"
                    ></app-mobile-playlist-art>
                    <div class="m-sp__name">
                        <label class="m-xfer__label m-sp__namelabel" for="sp-name">Name</label>
                        <input id="sp-name" type="text" [value]="name" (input)="name = $any($event.target).value" />
                        <div class="m-row__sub">
                            {{ countLabel(playlist.tracks.length) }}{{ playlist.id ? ' on Spotify' : ''
                            }}{{ playlist.owner ? ' · by ' + playlist.owner : '' }}
                        </div>
                    </div>
                </div>
                <div class="m-sp__summary">
                    <div class="m-sp__big">
                        <b>{{ inLibrary }} of {{ matches.length }}</b
                        ><span>on your phone</span>
                    </div>
                    <div class="m-sp__bar" aria-hidden="true">
                        <span class="m-sp__bar--found" [style.flex]="count('found')"></span>
                        <span class="m-sp__bar--check" [style.flex]="count('check')"></span>
                        <span class="m-sp__bar--missing" [style.flex]="count('missing')"></span>
                    </div>
                </div>
                <div class="m-xfer__chips m-sp__chips">
                    <button class="m-xfer__chip" [class.is-on]="filter === 'all'" (click)="filter = 'all'">All {{ matches.length }}</button>
                    <button class="m-xfer__chip" [class.is-on]="filter === 'found'" (click)="filter = 'found'">
                        Found {{ count('found') }}
                    </button>
                    @if (count('check') > 0) {
                        <button class="m-xfer__chip m-sp__chip--check" [class.is-on]="filter === 'check'" (click)="filter = 'check'">
                            Check {{ count('check') }}
                        </button>
                    }
                    @if (count('missing') > 0) {
                        <button class="m-xfer__chip" [class.is-on]="filter === 'missing'" (click)="filter = 'missing'">
                            Missing {{ count('missing') }}
                        </button>
                    }
                </div>
                <div class="m-sheet__list">
                    @for (m of shown; track $index) {
                        <button
                            class="m-row m-sp__row"
                            [class.is-missing]="m.status === 'missing'"
                            [disabled]="m.candidates.length === 0"
                            (click)="openCheck(m)"
                        >
                            @if (m.match && m.status !== 'missing') {
                                <app-mobile-album-art
                                    class="m-avatar m-avatar--square"
                                    [track]="m.match"
                                    [size]="96"
                                ></app-mobile-album-art>
                            } @else {
                                <div class="m-avatar m-avatar--square"><i icon="note"></i></div>
                            }
                            <div class="m-row__text">
                                <div class="m-row__title">{{ m.track.title }}</div>
                                @if (m.status === 'check' && !m.chosen) {
                                    <div class="m-row__sub m-sp__warn">
                                        Is it "{{ m.match?.rawTitle }}"{{ artistOf(m.match) ? ' by ' + artistOf(m.match) : '' }}? Tap to
                                        check
                                    </div>
                                } @else if (m.status === 'missing' && m.chosen) {
                                    <div class="m-row__sub">{{ m.track.artist }} · left out</div>
                                } @else {
                                    <div class="m-row__sub">{{ m.track.artist }}</div>
                                }
                            </div>
                            <span
                                class="m-sp__st"
                                [class]="'m-sp__st m-sp__st--' + (m.status === 'check' && m.chosen ? 'found' : m.status)"
                            >
                                <i [icon]="matchIcon(m)"></i>
                            </span>
                        </button>
                    }
                    @if (playlist.id && playlist.tracks.length >= limit) {
                        <div class="m-sp__limit">
                            <b>Only the first {{ limit }} songs came through</b>
                            <span
                                >A Spotify link shows at most {{ limit }} songs. For a longer playlist, export it as a .csv and use Import
                                from a file.</span
                            >
                        </div>
                    }
                </div>
                @if (playlist.id && count('missing') > 0) {
                    <div class="m-xfer__note m-sp__foot">
                        Linked to Spotify: songs you add to your phone later fill their spot when you sync.
                    </div>
                }
                <div class="m-xfer__buttons">
                    <button class="m-pill m-xfer__grow" (click)="close.emit()">Cancel</button>
                    <button
                        class="m-pill m-pill--accent m-xfer__grow2"
                        [disabled]="busy || !name.trim() || inLibrary === 0"
                        (click)="importAsync()"
                    >
                        {{ busy ? 'Importing…' : 'Import ' + countLabel(inLibrary) }}
                    </button>
                </div>
            </div>
            @if (checking; as c) {
                <div class="m-sheet-backdrop m-sp__over" (click)="checking = undefined"></div>
                <div class="m-sheet m-sp__over">
                    <div class="m-sheet__handle"></div>
                    <div class="m-sheet__header"><span>Is this the same song?</span></div>
                    <div class="m-sheet__list">
                        <div class="m-sp__theirs">
                            <span class="m-sp__small">On Spotify</span>
                            <b>{{ c.track.title }}</b>
                            <span class="m-row__sub"
                                >{{ c.track.artist }}{{ c.track.durationMs ? ' · ' + length(c.track.durationMs) : '' }}</span
                            >
                        </div>
                        <span class="m-xfer__label">On your phone</span>
                        @for (t of c.candidates; track t.path) {
                            <label class="m-row m-sp__pick" [class.is-on]="picked === t.path">
                                <app-mobile-album-art class="m-avatar m-avatar--square" [track]="t" [size]="96"></app-mobile-album-art>
                                <span class="m-row__text">
                                    <span class="m-row__title">{{ t.rawTitle || t.title }}</span>
                                    <span class="m-row__sub"
                                        >{{ artistOf(t) }}{{ t.rawAlbumTitle ? ' · ' + t.rawAlbumTitle : '' }} ·
                                        {{ length(t.durationInMilliseconds) }}</span
                                    >
                                </span>
                                <input type="radio" name="sp-pick" [checked]="picked === t.path" (change)="picked = t.path" />
                            </label>
                        }
                        <label class="m-xfer__keep">
                            <input type="checkbox" [checked]="rememberPick" (change)="rememberPick = $any($event.target).checked" />
                            Remember this next time
                        </label>
                    </div>
                    <div class="m-xfer__buttons">
                        <button class="m-pill m-xfer__grow" (click)="leaveOut(c)">Leave it out</button>
                        <button class="m-pill m-pill--accent m-xfer__grow" [disabled]="!picked" (click)="usePick(c)">Use this one</button>
                    </div>
                </div>
            }
        }
    `,
})
export class MobileSpotifyImportComponent implements OnInit {
    /** A link shared from Spotify, or one found on the clipboard. */
    @Input() public initialLink: string = '';
    /** A playlist read from a .csv file. */
    @Input() public csv?: SpotifyPlaylist;
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public imported: EventEmitter<{ name: string; found: number; total: number }> = new EventEmitter();
    @Output() public toast: EventEmitter<string> = new EventEmitter();

    public readonly limit: number = SPOTIFY_LINK_LIMIT;
    public link: string = '';
    public pasted: boolean = false;
    public error: string = '';
    public busy: boolean = false;
    public playlist?: SpotifyPlaylist;
    public matches: SpotifyMatch<TrackModel>[] = [];
    public name: string = '';
    public filter: Filter = 'all';
    public coverTracks: TrackModel[] = [];
    public checking?: SpotifyMatch<TrackModel>;
    public picked: string = '';
    public rememberPick: boolean = true;

    public constructor(
        private spotify: SpotifyPlaylistsService,
        private library: MobileLibraryService,
    ) {}

    public async ngOnInit(): Promise<void> {
        if (this.csv) {
            this.show(this.csv);
            return;
        }
        if (this.initialLink) {
            this.link = this.initialLink;
            await this.findAsync();
            return;
        }
        // A link copied in Spotify just before is filled in by itself.
        const clip = await this.clipboardAsync();
        if (clip && !this.link && (spotifyPlaylistId(clip) || spotifyShortLink(clip))) {
            this.link = clip.trim();
            this.pasted = true;
        }
    }

    public get looksLikeLink(): boolean {
        return spotifyPlaylistId(this.link) != undefined || spotifyShortLink(this.link) != undefined;
    }

    public async pasteAsync(): Promise<void> {
        const clip = await this.clipboardAsync();
        if (clip) {
            this.link = clip.trim();
            this.pasted = true;
            this.error = this.looksLikeLink ? '' : "That isn't a Spotify playlist link.";
        } else {
            this.error = 'Nothing to paste. Copy the playlist link in Spotify first.';
        }
    }

    public async findAsync(): Promise<void> {
        if (this.busy || !this.link.trim()) return;
        this.busy = true;
        this.error = '';
        try {
            this.show(await this.spotify.fetchAsync(this.link));
        } catch (e) {
            this.error = e instanceof Error ? e.message : "Couldn't read that playlist.";
        } finally {
            this.busy = false;
        }
    }

    private show(playlist: SpotifyPlaylist): void {
        this.playlist = playlist;
        this.name = playlist.name;
        this.matches = this.spotify.match(playlist, this.library.tracks);
        this.refreshCovers();
    }

    private refreshCovers(): void {
        this.coverTracks = this.matches.filter((m) => m.status !== 'missing' && m.match).map((m) => m.match as TrackModel);
    }

    public count(status: Exclude<Filter, 'all'>): number {
        return this.matches.filter((m) => m.status === status).length;
    }

    public get inLibrary(): number {
        return this.matches.filter((m) => m.status !== 'missing').length;
    }

    public get shown(): SpotifyMatch<TrackModel>[] {
        return this.filter === 'all' ? this.matches : this.matches.filter((m) => m.status === this.filter);
    }

    public openCheck(m: SpotifyMatch<TrackModel>): void {
        if (m.candidates.length === 0) return;
        this.checking = m;
        this.picked = m.status === 'missing' ? m.candidates[0].path : (m.match?.path ?? m.candidates[0].path);
        this.rememberPick = true;
    }

    public usePick(m: SpotifyMatch<TrackModel>): void {
        const t = m.candidates.find((c) => c.path === this.picked);
        if (!t) return;
        this.replace(m, { ...m, status: 'found', match: t, chosen: true });
        if (this.rememberPick) this.spotify.remember(m.track.uri, t.path);
    }

    public leaveOut(m: SpotifyMatch<TrackModel>): void {
        this.replace(m, { ...m, status: 'missing', match: undefined, chosen: true });
        if (this.rememberPick) this.spotify.remember(m.track.uri, '');
    }

    private replace(old: SpotifyMatch<TrackModel>, next: SpotifyMatch<TrackModel>): void {
        this.matches = this.matches.map((m) => (m === old ? next : m));
        this.checking = undefined;
        this.refreshCovers();
    }

    public async importAsync(): Promise<void> {
        if (this.busy || !this.playlist) return;
        this.busy = true;
        try {
            const saved = await this.spotify.importAsync(this.playlist, this.matches, this.name.trim());
            this.imported.emit({ name: saved, found: this.inLibrary, total: this.matches.length });
        } catch (e) {
            console.warn(e);
            this.toast.emit("Couldn't import the playlist");
        } finally {
            this.busy = false;
        }
    }

    /** Found (or picked by hand), still to check, or not on the phone. */
    public matchIcon(m: SpotifyMatch<TrackModel>): IconName {
        if (m.status === 'missing') return 'close';
        return m.status === 'check' && !m.chosen ? 'question' : 'check';
    }

    public countLabel(n: number): string {
        return n === 1 ? '1 song' : `${n} songs`;
    }

    public artistOf(t?: TrackModel): string {
        return (t?.rawArtists ?? []).filter((a) => a).join(', ');
    }

    public length(ms: number): string {
        if (!(ms > 0)) return '';
        const s = Math.round(ms / 1000);
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }

    private async clipboardAsync(): Promise<string> {
        try {
            return (await DopamineNative.getClipboardText()).text ?? '';
        } catch {
            try {
                return await navigator.clipboard.readText();
            } catch {
                return '';
            }
        }
    }
}

/** What a sync changed, and the daily sync switch. */
@Component({
    selector: 'app-mobile-spotify-sync',
    standalone: true,
    imports: [IconComponent, SheetDirective, SpotifyIconComponent],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header">
                <span class="m-sp__titleline"
                    ><app-spotify-icon [size]="20"></app-spotify-icon>
                    {{ result.changed ? 'Synced with Spotify' : 'Already up to date' }}</span
                >
            </div>
            <div class="m-sheet__list">
                <div class="m-sp__results">
                    @if (result.added > 0) {
                        <div class="m-sp__result">
                            <span class="m-sp__st m-sp__st--found"><i icon="check"></i></span>{{ songs(result.added) }} new on
                            Spotify, added from your phone
                        </div>
                    }
                    @if (result.filled.length > 0) {
                        <div class="m-sp__result">
                            <span class="m-sp__st m-sp__st--found"><i icon="check"></i></span>{{ filledLabel }} on your phone now,
                            so {{ result.filled.length === 1 ? 'it' : 'they' }} filled
                            {{ result.filled.length === 1 ? 'its spot' : 'their spots' }}
                        </div>
                    }
                    @if (result.removed > 0) {
                        <div class="m-sp__result">
                            <span class="m-sp__st m-sp__st--missing"><i icon="minus"></i></span>{{ songs(result.removed) }} taken
                            off on Spotify, taken off here too
                        </div>
                    }
                    @if (result.toCheck > 0) {
                        <div class="m-sp__result m-sp__warn">
                            <span class="m-sp__st m-sp__st--check"><i icon="question"></i></span>{{ songs(result.toCheck) }} matched
                            by a close guess
                        </div>
                    }
                    @if (result.missing > 0) {
                        <div class="m-sp__result">
                            <span class="m-sp__st m-sp__st--missing"><i icon="close"></i></span>{{ songs(result.missing) }} still
                            not on your phone
                        </div>
                    }
                    @if (result.kept > 0) {
                        <div class="m-sp__result">
                            <span class="m-sp__st m-sp__st--found"><i icon="plus"></i></span>{{ songs(result.kept) }} you added in
                            Dopamine stay at the end
                        </div>
                    }
                    @if (!result.changed && result.added + result.removed + result.filled.length === 0) {
                        <div class="m-sp__result">
                            <span class="m-sp__st m-sp__st--found"><i icon="check"></i></span>Nothing changed since the last sync
                        </div>
                    }
                </div>
                @if (result.limited) {
                    <div class="m-sp__limit">
                        <b>Only the first 100 songs came through</b>
                        <span
                            >A Spotify link shows at most 100 songs. For a longer playlist, export it as a .csv and use Import from a
                            file.</span
                        >
                    </div>
                }
                <label class="m-xfer__keep">
                    <input type="checkbox" [checked]="autoSync" (change)="autoSyncChange.emit($any($event.target).checked)" />
                    Sync by itself once a day{{ wifiOnly ? ' on Wi-Fi' : '' }}
                </label>
            </div>
            <div class="m-xfer__buttons">
                <button class="m-pill m-pill--accent m-xfer__grow" (click)="close.emit()">Done</button>
            </div>
        </div>
    `,
})
export class MobileSpotifySyncComponent {
    @Input() public result!: SpotifySyncOutcome;
    @Input() public autoSync: boolean = false;
    @Input() public wifiOnly: boolean = false;
    @Output() public autoSyncChange: EventEmitter<boolean> = new EventEmitter();
    @Output() public close: EventEmitter<void> = new EventEmitter();

    public songs(n: number): string {
        return n === 1 ? '1 song' : `${n} songs`;
    }

    public get filledLabel(): string {
        const f = this.result.filled;
        if (f.length === 1) return `"${f[0]}" is`;
        if (f.length === 2) return `"${f[0]}" and "${f[1]}" are`;
        return `"${f[0]}" and ${f.length - 1} more are`;
    }
}
