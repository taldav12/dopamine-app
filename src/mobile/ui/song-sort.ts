/** The orders the Songs list can be in. */
export type SongSort = 'title' | 'artist' | 'album' | 'added';

export const SONG_SORTS: ReadonlyArray<{ id: SongSort; label: string }> = [
    { id: 'title', label: 'Title A to Z' },
    { id: 'artist', label: 'Artist A to Z' },
    { id: 'album', label: 'Album A to Z' },
    { id: 'added', label: 'Recently added' },
];

export function cleanSongSort(v: unknown): SongSort {
    return SONG_SORTS.find((s) => s.id === v)?.id ?? 'title';
}

/** The parts of a song that sorting looks at. */
export interface SortableSong {
    path: string;
    albumTitle: string;
    discNumber: number;
    number: number;
    dateAdded: number;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const key = (s: string): string => s.replace(/^(the|a|an)\s+/i, '').trim();

/**
 * The songs in another order. They come in by title, and that order is kept wherever the picked
 * one leaves songs level: an artist's songs go by album and track number, songs added together by title.
 */
export function sortSongs<T extends SortableSong>(songs: readonly T[], sort: SongSort, artistOf: (s: T) => string): readonly T[] {
    if (sort === 'title') return songs;
    if (sort === 'added') return [...songs].sort((a, b) => b.dateAdded - a.dateAdded);
    const rows = songs.map((song) => ({ song, artist: sort === 'artist' ? key(artistOf(song)) : '', album: key(song.albumTitle) }));
    rows.sort(
        (a, b) =>
            collator.compare(a.artist, b.artist) ||
            collator.compare(a.album, b.album) ||
            (a.song.discNumber || 0) - (b.song.discNumber || 0) ||
            (a.song.number || 0) - (b.song.number || 0),
    );
    return rows.map((r) => r.song);
}
