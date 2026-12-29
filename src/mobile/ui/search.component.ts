import { ScrollingModule } from '@angular/cdk/scrolling';
import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, EventEmitter, Input, NgZone, OnInit, Output } from '@angular/core';
import { AlbumModel } from '../../app/services/album/album-model';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileAlbumArtComponent } from './album-art.component';
import { GenreTreeService } from './genre-tree.service';
import { GenreNode, trailOf } from './genre-tree';
import { IconComponent } from './icon.component';
import { KeepScrollDirective } from './keep-scroll.directive';
import { LibrarySearchService, SearchResults } from './library-search.service';
import { MobileArtist, MobileLibraryService } from './mobile-library.service';
import { MobilePlaylistArtComponent } from './playlist-art.component';
import { ROWS } from './text-scale';
import { MobileTrackListComponent, TrackMenuRequest } from './track-list.component';

export type SearchScope = 'all' | keyof SearchResults;

/** Something found that has a page of its own. */
export type SearchHit =
    | { kind: 'artist'; artist: MobileArtist }
    | { kind: 'album'; album: AlbumModel }
    | { kind: 'playlist'; playlist: PlaylistModel }
    | { kind: 'favorites' }
    | { kind: 'genre'; genre: GenreNode };

interface Row {
    id: string;
    title: string;
    sub: string;
    hit: SearchHit;
}

interface Section {
    scope: Exclude<SearchScope, 'all' | 'songs'>;
    title: string;
    total: number;
    rows: Row[];
}

/** How many of each kind show under All, before "See all". */
const SHOWN = 3;
const SHOWN_SONGS = 5;

/** Search results: a few of everything under All, or the full list of one kind. The search box is in the page's header. */
@Component({
    selector: 'app-mobile-search',
    standalone: true,
    imports: [
        IconComponent,
        KeepScrollDirective,
        MobileAlbumArtComponent,
        MobilePlaylistArtComponent,
        MobileTrackListComponent,
        NgTemplateOutlet,
        ScrollingModule,
    ],
    template: `
        <div class="m-scopes" role="group" aria-label="Show">
            @for (s of scopes; track s.id) {
                <button class="m-chip" [class.is-on]="scope === s.id" [attr.aria-pressed]="scope === s.id" (click)="show(s.id)">
                    {{ s.label }}
                </button>
            }
        </div>
        @if (!query.trim()) {
            <div class="m-empty">Search your songs, albums, artists, playlists and genres.</div>
        } @else if (scope === 'songs' && results.songs.length > 0) {
            <app-mobile-track-list
                [scrollKey]="resultsKey"
                [tracks]="results.songs"
                [subtitle]="artistAndAlbum"
                [cover]="cover"
                (play)="play.emit({ tracks: results.songs, index: $event })"
                (menu)="menu.emit({ request: $event, tracks: results.songs })"
            ></app-mobile-track-list>
        } @else if (scope !== 'all' && scope !== 'songs' && rowsOf(scope).length > 0) {
            <cdk-virtual-scroll-viewport
                class="m-scroll"
                [appKeepScroll]="resultsKey"
                [itemSize]="rowHeight"
                [minBufferPx]="600"
                [maxBufferPx]="1200"
            >
                <ng-container *cdkVirtualFor="let r of rowsOf(scope); trackBy: trackRow">
                    <ng-container *ngTemplateOutlet="row; context: { $implicit: r }"></ng-container>
                </ng-container>
            </cdk-virtual-scroll-viewport>
        } @else if (scope === 'all' && (sections.length > 0 || results.songs.length > 0)) {
            <div class="m-scroll" [appKeepScroll]="resultsKey">
                @for (s of sections; track s.scope) {
                    @if (s.scope === 'playlists') {
                        <ng-container *ngTemplateOutlet="songs"></ng-container>
                    }
                    @if (s.rows.length > 0) {
                        <div class="m-found__head">
                            <h2>{{ s.title }}</h2>
                            @if (s.total > s.rows.length) {
                                <button class="m-textbtn" (click)="show(s.scope)">See all {{ s.total }}</button>
                            }
                        </div>
                        @for (r of s.rows; track r.id) {
                            <ng-container *ngTemplateOutlet="row; context: { $implicit: r }"></ng-container>
                        }
                    }
                }
                <div class="m-list-spacer"></div>
            </div>
        } @else {
            <div class="m-empty">
                Nothing found for “{{ query.trim() }}”{{ scope === 'all' ? '' : ' in ' + scope }}.
                @if (scope !== 'all') {
                    <div><button class="m-textbtn" (click)="show('all')">Search everything</button></div>
                }
            </div>
        }

        <ng-template #songs>
            @if (results.songs.length > 0) {
                <div class="m-found__head">
                    <h2>Songs</h2>
                    @if (results.songs.length > shownSongs) {
                        <button class="m-textbtn" (click)="show('songs')">See all {{ results.songs.length }}</button>
                    }
                </div>
                <app-mobile-track-list
                    [tracks]="firstSongs"
                    [plain]="true"
                    [subtitle]="artistAndAlbum"
                    [cover]="cover"
                    (play)="play.emit({ tracks: results.songs, index: $event })"
                    (menu)="menu.emit({ request: $event, tracks: results.songs })"
                ></app-mobile-track-list>
            }
        </ng-template>

        <ng-template #row let-r>
            <button class="m-row m-row--fixed" (click)="open.emit(r.hit)">
                @switch (r.hit.kind) {
                    @case ('artist') {
                        @if (r.hit.artist.cover) {
                            <img class="m-avatar m-avatar--img" [src]="r.hit.artist.cover" alt="" loading="lazy" />
                        } @else {
                            <div class="m-avatar"><i icon="artist"></i></div>
                        }
                    }
                    @case ('album') {
                        <app-mobile-album-art
                            class="m-row__art"
                            [path]="library.coverForAlbum(r.hit.album)"
                            [label]="r.title"
                        ></app-mobile-album-art>
                    }
                    @case ('playlist') {
                        <app-mobile-playlist-art
                            class="m-avatar m-avatar--square m-avatar--art"
                            [kind]="r.hit.playlist.isSmartPlaylist ? 'smart' : 'playlist'"
                            [tracks]="playlistCovers.get(r.hit.playlist.path)"
                            [label]="r.title"
                        ></app-mobile-playlist-art>
                    }
                    @case ('favorites') {
                        <app-mobile-playlist-art class="m-avatar m-avatar--square m-avatar--art" kind="favorites"></app-mobile-playlist-art>
                    }
                    @case ('genre') {
                        <div class="m-avatar m-avatar--square" [style]="genres.style($any(r.hit).genre)"></div>
                    }
                }
                <div class="m-row__text">
                    <div class="m-row__title" dir="auto">{{ r.title }}</div>
                    @if (r.sub) {
                        <div class="m-row__sub">{{ r.sub }}</div>
                    }
                </div>
            </button>
        </ng-template>
    `,
})
export class MobileSearchComponent implements OnInit {
    @Input() public query: string = '';
    @Input() public scope: SearchScope = 'all';
    @Output() public scopeChange: EventEmitter<SearchScope> = new EventEmitter();
    /** The name this page's scroll positions are remembered under. */
    @Input() public scrollKey: string = '';
    @Input() public playlists: PlaylistModel[] = [];
    /** Songs whose covers make up each playlist's picture, by playlist path. */
    @Input() public playlistCovers: Map<string, TrackModel[]> = new Map();
    @Input() public playlistSub: (p: PlaylistModel) => string = () => '';
    @Output() public open: EventEmitter<SearchHit> = new EventEmitter();
    @Output() public play: EventEmitter<{ tracks: TrackModel[]; index: number }> = new EventEmitter();
    @Output() public menu: EventEmitter<{ request: TrackMenuRequest; tracks: TrackModel[] }> = new EventEmitter();

    public readonly scopes: ReadonlyArray<{ id: SearchScope; label: string }> = [
        { id: 'all', label: 'All' },
        { id: 'songs', label: 'Songs' },
        { id: 'albums', label: 'Albums' },
        { id: 'artists', label: 'Artists' },
        { id: 'playlists', label: 'Playlists' },
        { id: 'genres', label: 'Genres' },
    ];
    public readonly shownSongs: number = SHOWN_SONGS;
    public readonly rowHeight: number = ROWS.row;

    public constructor(
        public library: MobileLibraryService,
        public genres: GenreTreeService,
        private finder: LibrarySearchService,
        private host: ElementRef<HTMLElement>,
        private zone: NgZone,
    ) {}

    public ngOnInit(): void {
        // Scrolling the results puts the keyboard away.
        this.zone.runOutsideAngular(() =>
            this.host.nativeElement.addEventListener('touchmove', () => (document.activeElement as HTMLElement | null)?.blur(), {
                passive: true,
            }),
        );
    }

    public get results(): SearchResults {
        return this.finder.search(this.query, this.playlists);
    }

    /** Each list of results has its own place; other words start at the top. */
    public get resultsKey(): string {
        return `${this.scrollKey}/${this.scope}/${this.query.trim()}`;
    }

    public show(scope: SearchScope): void {
        this.scope = scope;
        this.scopeChange.emit(scope);
    }

    // Built again only when the results change, not on every screen update.
    private memo?: { from: SearchResults; sections: Section[]; firstSongs: TrackModel[]; rows: Map<string, Row[]> };
    private get built(): NonNullable<typeof this.memo> {
        const from = this.results;
        if (this.memo?.from !== from) {
            const rows = new Map<string, Row[]>();
            const section = (scope: Section['scope'], title: string): Section => {
                const all = this.buildRows(from, scope);
                rows.set(scope, all);
                return { scope, title, total: all.length, rows: all.slice(0, SHOWN) };
            };
            // Songs come between albums and playlists. Playlists is always there, so the songs have their place.
            const sections = [
                section('artists', 'Artists'),
                section('albums', 'Albums'),
                section('playlists', 'Playlists'),
                section('genres', 'Genres'),
            ];
            const any = from.songs.length > 0 || sections.some((s) => s.total > 0);
            this.memo = { from, sections: any ? sections : [], firstSongs: from.songs.slice(0, SHOWN_SONGS), rows };
        }
        return this.memo;
    }

    public get sections(): Section[] {
        return this.built.sections;
    }

    public get firstSongs(): TrackModel[] {
        return this.built.firstSongs;
    }

    public rowsOf(scope: Section['scope']): Row[] {
        return this.built.rows.get(scope) ?? [];
    }

    private buildRows(from: SearchResults, scope: Section['scope']): Row[] {
        const songs = (n: number): string => (n === 1 ? '1 song' : `${n} songs`);
        switch (scope) {
            case 'artists':
                return from.artists.map((artist) => ({
                    id: artist.name,
                    title: artist.name,
                    sub: `${artist.albumCount === 1 ? '1 album' : `${artist.albumCount} albums`} · ${songs(artist.trackCount)}`,
                    hit: { kind: 'artist', artist },
                }));
            case 'albums':
                return from.albums.map((album) => ({
                    id: album.albumKey,
                    title: album.albumTitle,
                    sub: album.year > 0 ? `${album.albumArtist} · ${album.year}` : album.albumArtist,
                    hit: { kind: 'album', album },
                }));
            case 'playlists':
                return from.playlists.map((p) =>
                    p === 'favorites'
                        ? { id: p, title: 'Favorites', sub: "Songs you've hearted", hit: { kind: 'favorites' } }
                        : { id: p.path, title: p.name, sub: this.playlistSub(p), hit: { kind: 'playlist', playlist: p } },
                );
            case 'genres':
                return from.genres.map((genre) => ({
                    id: genre.name,
                    title: genre.name,
                    sub: [
                        songs(genre.paths.size),
                        ...(genre.up
                            ? [
                                  `in ${trailOf(genre)
                                      .slice(0, -1)
                                      .map((n) => n.name)
                                      .join(' › ')}`,
                              ]
                            : []),
                    ].join(' · '),
                    hit: { kind: 'genre', genre },
                }));
        }
    }

    public trackRow = (_: number, r: Row): string => r.id;
    public cover = (t: TrackModel): string => this.library.coverFor(t);
    public artistAndAlbum = (t: TrackModel): string => `${this.library.performerOf(t)} · ${t.albumTitle}`;
}
