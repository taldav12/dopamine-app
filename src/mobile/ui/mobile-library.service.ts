import { Injectable } from '@angular/core';
import { AlbumServiceBase } from '../../app/services/album/album-service.base';
import { AlbumModel } from '../../app/services/album/album-model';
import { TrackServiceBase } from '../../app/services/track/track.service.base';
import { TrackModel } from '../../app/services/track/track-model';
import { GenreServiceBase } from '../../app/services/genre/genre.service.base';
import { GenreModel } from '../../app/services/genre/genre-model';
import { displayAlbumArtist } from '../../app/services/play-history/play-stats';
import { mainArtist } from '../../app/common/utils/artist-names';

export interface MobileArtist {
    name: string;
    cover: string;
    trackCount: number;
    albumCount: number;
    tracks: TrackModel[];
}

export interface MobileFolder {
    path: string;
    name: string;
    folders: MobileFolder[];
    tracks: TrackModel[];
    trackCount: number;
}

function sortKey(s: string): string {
    return s
        .replace(/^(the|a|an)\s+/i, '')
        .trim()
        .toLocaleLowerCase();
}

const byName = new Intl.Collator();
const byNameAndNumber = new Intl.Collator(undefined, { numeric: true });
const byFolderName = new Intl.Collator(undefined, { sensitivity: 'base' });

/**
 * A copy of `items` in order of their names, then of `then`. The names are made ready once per item:
 * done inside the comparison it's most of the work for a big library.
 */
function sortedByName<T>(items: readonly T[], name: (item: T) => string, collator: Intl.Collator, then: (a: T, b: T) => number = () => 0): T[] {
    return items
        .map((item) => ({ item, key: sortKey(name(item)) }))
        .sort((a, b) => collator.compare(a.key, b.key) || then(a.item, b.item))
        .map((x) => x.item);
}

/** Library data for the phone screens, built from Dopamine's own services. */
@Injectable({ providedIn: 'root' })
export class MobileLibraryService {
    private _tracks: TrackModel[] = [];
    private _albums: AlbumModel[] = [];
    private _artists: MobileArtist[] = [];
    private _genres: GenreModel[] = [];
    private _rootFolder?: MobileFolder;
    private _artworkByAlbum: Map<string, string> = new Map();
    /** Changes every time the library is reloaded; screens use it to know when to refresh. */
    public version: number = 0;
    /** Goes up when a heart changes. Apart from version, so a heart doesn't rebuild every list. */
    public loveVersion: number = 0;
    /** Each genre's songs, kept until the library changes (Mixes and Android Auto ask for all of them). */
    private genreTracks: Map<string, TrackModel[]> = new Map();
    private genreTracksVersion: number = -1;

    public constructor(
        private albumService: AlbumServiceBase,
        private trackService: TrackServiceBase,
        private genreService: GenreServiceBase,
    ) {}

    public get tracks(): TrackModel[] {
        return this._tracks;
    }

    public get albums(): AlbumModel[] {
        return this._albums;
    }

    public get artists(): MobileArtist[] {
        return this._artists;
    }

    public get genres(): GenreModel[] {
        return this._genres;
    }

    public get rootFolder(): MobileFolder | undefined {
        return this._rootFolder;
    }

    public reload(): void {
        this._tracks = sortedByName(this.trackService.getVisibleTracks().tracks, (t) => t.title, byNameAndNumber, (a, b) => byName.compare(a.path, b.path));
        this._albums = sortedByName(this.albumService.getAllAlbums(), (a) => a.albumTitle, byName, (a, b) => byName.compare(a.albumArtist, b.albumArtist));
        this._genres = sortedByName(this.genreService.getGenres(), (g) => g.displayName, byName);
        // Cover image URLs are worked out once per reload, not every time the screen redraws.
        this._artworkByAlbum = new Map(this._albums.filter((a) => a.artworkId).map((a) => [a.albumKey, a.artworkPath]));
        this._artists = this.buildArtists(this._tracks);
        for (const a of this._artists) a.cover = this.coverForArtist(a);
        this._rootFolder = this.buildFolders(this._tracks);
        this.version++;
    }

    /** Songs you've hearted, in library order. */
    public get favorites(): TrackModel[] {
        return this._tracks.filter((t) => t.love === 1);
    }

    /** Keeps the library's copy of a song in step when its heart changes elsewhere. */
    public setLove(path: string, love: number): void {
        const t = this._tracks.find((x) => x.path === path);
        if (!t) return;
        t.love = love;
        for (const tracks of this.genreTracks.values()) {
            for (const copy of tracks) if (copy.path === path) copy.love = love;
        }
        this.loveVersion++;
    }

    /** Stored cover for the song's album, or '' if there isn't one (yet). */
    public coverFor(track: TrackModel): string {
        return this._artworkByAlbum.get(track.albumKey) ?? '';
    }

    public coverForAlbum(album: AlbumModel): string {
        return this._artworkByAlbum.get(album.albumKey) ?? '';
    }

    /** A cover to show for an artist: one of their albums'. */
    public coverForArtist(artist: MobileArtist): string {
        for (const t of artist.tracks) {
            const c = this._artworkByAlbum.get(t.albumKey);
            if (c) return c;
        }
        return '';
    }

    public artistOf(track: TrackModel): string {
        const raw = track as unknown as { track: { albumArtists?: string; artists?: string } };
        return displayAlbumArtist({ albumArtists: raw.track.albumArtists ?? '', artists: raw.track.artists ?? '' });
    }

    /** Who the song is by: the main artist (album artist; on compilations the song's first artist). */
    public performerOf(track: TrackModel): string {
        const raw = track as unknown as { track: { albumArtists?: string; artists?: string } };
        return mainArtist({ albumArtists: raw.track.albumArtists, artists: raw.track.artists });
    }

    private buildArtists(tracks: TrackModel[]): MobileArtist[] {
        const map = new Map<string, MobileArtist>();
        for (const t of tracks) {
            const name = this.artistOf(t);
            const key = name.toLocaleLowerCase();
            let a = map.get(key);
            if (!a) {
                a = { name, cover: '', trackCount: 0, albumCount: 0, tracks: [] };
                map.set(key, a);
            }
            a.tracks.push(t);
            a.trackCount++;
        }
        for (const a of map.values()) {
            a.albumCount = new Set(a.tracks.map((t) => t.albumKey)).size;
            a.tracks = this.sortByAlbum(a.tracks);
        }
        const artists = sortedByName([...map.values()], (a) => a.name, byNameAndNumber);
        // "Unknown" goes last.
        return [...artists.filter((a) => a.name !== 'Unknown'), ...artists.filter((a) => a.name === 'Unknown')];
    }

    public sortByAlbum(tracks: TrackModel[]): TrackModel[] {
        return [...tracks].sort(
            (a, b) =>
                (b.year || 0) - (a.year || 0) ||
                (a.albumTitle === b.albumTitle ? 0 : byName.compare(sortKey(a.albumTitle), sortKey(b.albumTitle))) ||
                (a.discNumber || 0) - (b.discNumber || 0) ||
                (a.number || 0) - (b.number || 0) ||
                byName.compare(a.path, b.path),
        );
    }

    public tracksForAlbum(album: AlbumModel): TrackModel[] {
        return [...this.trackService.getTracksForAlbums([album.albumKey]).tracks].sort(
            (a, b) => (a.discNumber || 0) - (b.discNumber || 0) || (a.number || 0) - (b.number || 0) || byName.compare(a.path, b.path),
        );
    }

    public tracksForGenre(genre: GenreModel): TrackModel[] {
        if (this.genreTracksVersion !== this.version) {
            this.genreTracks.clear();
            this.genreTracksVersion = this.version;
        }
        let tracks = this.genreTracks.get(genre.name);
        if (tracks == undefined) {
            tracks = this.sortByAlbum(this.trackService.getTracksForGenres([genre.name]).tracks);
            this.genreTracks.set(genre.name, tracks);
        }
        return [...tracks];
    }

    public albumsForArtist(artist: MobileArtist): AlbumModel[] {
        const keys = new Set(artist.tracks.map((t) => t.albumKey));
        return this._albums.filter((a) => keys.has(a.albumKey));
    }

    private buildFolders(tracks: TrackModel[]): MobileFolder | undefined {
        if (tracks.length === 0) return undefined;
        const root: MobileFolder = { path: '', name: 'Music', folders: [], tracks: [], trackCount: 0 };
        const index = new Map<string, MobileFolder>();
        // Start below the common prefix (e.g. /storage/emulated/0) so the first screen is useful.
        const dirs = tracks.map((t) => t.path.substring(0, t.path.lastIndexOf('/')));
        let prefix = dirs[0];
        for (const d of dirs) {
            while (prefix && !(d === prefix || d.startsWith(prefix + '/'))) {
                prefix = prefix.substring(0, prefix.lastIndexOf('/'));
            }
        }
        const top = /^\/storage\/(emulated\/\d+|[^/]+)$/.test(prefix) ? prefix : /^(\/storage\/emulated\/\d+|\/storage\/[^/]+)/.exec(prefix)?.[1] ?? prefix;
        root.path = top;
        index.set(top, root);
        const folderFor = (dir: string): MobileFolder => {
            const existing = index.get(dir);
            if (existing) return existing;
            const parent = folderFor(dir.substring(0, dir.lastIndexOf('/')) || top);
            const f: MobileFolder = { path: dir, name: dir.substring(dir.lastIndexOf('/') + 1), folders: [], tracks: [], trackCount: 0 };
            parent.folders.push(f);
            index.set(dir, f);
            return f;
        };
        for (const t of tracks) {
            const dir = t.path.substring(0, t.path.lastIndexOf('/'));
            folderFor(dir.length >= top.length ? dir : top).tracks.push(t);
        }
        const finish = (f: MobileFolder): number => {
            f.folders.sort((a, b) => byFolderName.compare(a.name, b.name));
            f.tracks.sort((a, b) => byNameAndNumber.compare(a.fileName, b.fileName));
            f.trackCount = f.tracks.length + f.folders.reduce((n, c) => n + finish(c), 0);
            return f.trackCount;
        };
        finish(root);
        return root;
    }

    public allTracksIn(folder: MobileFolder): TrackModel[] {
        return [...folder.tracks, ...folder.folders.flatMap((f) => this.allTracksIn(f))];
    }
}
