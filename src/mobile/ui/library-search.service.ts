import { Injectable } from '@angular/core';
import { AlbumModel } from '../../app/services/album/album-model';
import { GenreModel } from '../../app/services/genre/genre-model';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { TrackModel } from '../../app/services/track/track-model';
import { searchItems, searchText } from './library-search';
import { MobileArtist, MobileLibraryService } from './mobile-library.service';

export interface SearchResults {
    artists: MobileArtist[];
    albums: AlbumModel[];
    songs: TrackModel[];
    /** 'favorites' is the Favorites list, which isn't a playlist file. */
    playlists: Array<PlaylistModel | 'favorites'>;
    genres: GenreModel[];
}

const NOTHING: SearchResults = { artists: [], albums: [], songs: [], playlists: [], genres: [] };

/** Looks through songs, albums, artists, playlists and genres at once. */
@Injectable({ providedIn: 'root' })
export class LibrarySearchService {
    /** The searchable text of everything, worked out once per library change rather than on every key. */
    private index?: { version: number; fields: Map<object, string[]> };
    private last?: { key: string; playlists: PlaylistModel[]; results: SearchResults };

    public constructor(private library: MobileLibraryService) {}

    public search(query: string, playlists: PlaylistModel[]): SearchResults {
        const q = searchText(query);
        if (!q) return NOTHING;
        const key = `${this.library.version}|${q}`;
        if (this.last?.key === key && this.last.playlists === playlists) return this.last.results;
        const fields = this.fields();
        const of = (item: object): string[] => fields.get(item) ?? [];
        const lists: Array<PlaylistModel | 'favorites'> = ['favorites', ...playlists];
        const results: SearchResults = {
            artists: searchItems(this.library.artists, (item) => of(item), q),
            albums: searchItems(this.library.albums, (item) => of(item), q),
            songs: searchItems(this.library.tracks, (item) => of(item), q),
            playlists: searchItems(lists, (p) => [searchText(p === 'favorites' ? 'Favorites' : p.name)], q),
            genres: searchItems(this.library.genres, (item) => of(item), q),
        };
        this.last = { key, playlists, results };
        return results;
    }

    private fields(): Map<object, string[]> {
        if (this.index?.version !== this.library.version) {
            const fields = new Map<object, string[]>();
            for (const a of this.library.artists) fields.set(a, [searchText(a.name)]);
            for (const a of this.library.albums) fields.set(a, [searchText(a.albumTitle), searchText(a.albumArtist)]);
            for (const g of this.library.genres) fields.set(g, [searchText(g.displayName)]);
            for (const t of this.library.tracks) {
                fields.set(t, [searchText(t.title), searchText(t.artists), searchText(t.albumTitle), searchText(t.albumArtists)]);
            }
            this.index = { version: this.library.version, fields };
        }
        return this.index.fields;
    }
}
