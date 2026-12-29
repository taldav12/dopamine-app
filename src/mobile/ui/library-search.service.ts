import { Injectable } from '@angular/core';
import { AlbumModel } from '../../app/services/album/album-model';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { TrackModel } from '../../app/services/track/track-model';
import { GenreNode } from './genre-tree';
import { GenreTreeService } from './genre-tree.service';
import { searchItems, searchText } from './library-search';
import { MobileArtist, MobileLibraryService } from './mobile-library.service';

export interface SearchResults {
    artists: MobileArtist[];
    albums: AlbumModel[];
    songs: TrackModel[];
    /** 'favorites' is the Favorites list, which isn't a playlist file. */
    playlists: Array<PlaylistModel | 'favorites'>;
    genres: GenreNode[];
}

const NOTHING: SearchResults = { artists: [], albums: [], songs: [], playlists: [], genres: [] };

/** Looks through songs, albums, artists, playlists and genres at once. */
@Injectable({ providedIn: 'root' })
export class LibrarySearchService {
    /** The searchable text of everything, worked out once per library change rather than on every key. */
    private index?: { version: string; fields: Map<object, string[]> };
    private last?: { key: string; playlists: PlaylistModel[]; results: SearchResults };

    public constructor(
        private library: MobileLibraryService,
        private genres: GenreTreeService,
    ) {}

    public search(query: string, playlists: PlaylistModel[]): SearchResults {
        const q = searchText(query);
        if (!q) return NOTHING;
        const key = `${this.genres.version}|${q}`;
        if (this.last?.key === key && this.last.playlists === playlists) return this.last.results;
        const fields = this.fields();
        const of = (item: object): string[] => fields.get(item) ?? [];
        const lists: Array<PlaylistModel | 'favorites'> = ['favorites', ...playlists];
        const results: SearchResults = {
            artists: searchItems(this.library.artists, (item) => of(item), q),
            albums: searchItems(this.library.albums, (item) => of(item), q),
            songs: searchItems(this.library.tracks, (item) => of(item), q),
            playlists: searchItems(lists, (p) => [searchText(p === 'favorites' ? 'Favorites' : p.name)], q),
            genres: searchItems(
                this.genres.tree.all().map((x) => x.node),
                (item) => of(item),
                q,
            ),
        };
        this.last = { key, playlists, results };
        return results;
    }

    private fields(): Map<object, string[]> {
        if (this.index?.version !== this.genres.version) {
            const fields = new Map<object, string[]>();
            for (const a of this.library.artists) fields.set(a, [searchText(a.name)]);
            for (const a of this.library.albums) fields.set(a, [searchText(a.albumTitle), searchText(a.albumArtist)]);
            // Also by the way the music files write it: "rap" finds Hip-Hop.
            for (const { node } of this.genres.tree.all())
                fields.set(node, [searchText(node.name), ...[...node.spellings.keys()].map(searchText)]);
            for (const t of this.library.tracks) {
                fields.set(t, [searchText(t.title), searchText(t.artists), searchText(t.albumTitle), searchText(t.albumArtists)]);
            }
            this.index = { version: this.genres.version, fields };
        }
        return this.index.fields;
    }
}
