import { Injectable } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { genreColor, genreIconStyle, hasOwnPicture, NOT_PLACED_STYLE } from './genre-icons';
import { GenreMoves, GenreNode, GenreTree, NOT_PLACED, topOf } from './genre-tree';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';

/** The library's genre tree, built when a screen first needs it and again after the library or a genre's place changes. */
@Injectable({ providedIn: 'root' })
export class GenreTreeService {
    /** The genres whose own genres show in the Library list. */
    public readonly open: Set<string> = new Set();
    private built?: { version: string; tree: GenreTree };
    private moved: number = 0;
    private tracks: Map<string, TrackModel[]> = new Map();

    public constructor(
        private library: MobileLibraryService,
        private settings: MobileSettingsStore,
    ) {}

    /** Changes whenever the tree does. */
    public get version(): string {
        return `${this.library.version}|${this.moved}`;
    }

    public get tree(): GenreTree {
        // Playlists can ask before the first screen has loaded the library.
        if (this.library.version === 0) this.library.reload();
        const version = this.version;
        if (this.built?.version !== version) {
            const songs = this.library.tracks.map((t) => ({ path: t.path, genres: rawGenres(t) }));
            this.built = { version, tree: new GenreTree(songs, this.settings.genreMoves) };
            this.tracks.clear();
        }
        return this.built.tree;
    }

    /** The songs of a genre and of every genre under it. */
    public tracksOf(name: string): TrackModel[] {
        const node = this.tree.find(name);
        if (!node) return [];
        let tracks = this.tracks.get(node.name);
        if (!tracks) {
            tracks = this.library.sortByAlbum(this.library.tracks.filter((t) => node.paths.has(t.path)));
            this.tracks.set(node.name, tracks);
        }
        return tracks;
    }

    /** Puts a genre under another main genre ('' for none). Returns what undoes it. */
    public move(name: string, main: string): GenreMoves {
        const before = this.settings.genreMoves;
        this.restore(this.tree.withMove(name, main));
        return before;
    }

    public restore(moves: GenreMoves): void {
        this.settings.genreMoves = moves;
        this.moved++;
    }

    /** The picture: its own if it has one, else its main genre's. */
    public style(node: GenreNode): Record<string, string> {
        const name = pictureName(node);
        return name === NOT_PLACED ? NOT_PLACED_STYLE : genreIconStyle(name);
    }

    public color(node: GenreNode): string {
        const name = pictureName(node);
        return name === NOT_PLACED ? '#5F5F66' : genreColor(name);
    }
}

function pictureName(node: GenreNode): string {
    return hasOwnPicture(node.name) ? node.name : topOf(node).name;
}

function rawGenres(t: TrackModel): string {
    return (t as unknown as { track: { genres?: string } }).track.genres ?? '';
}
