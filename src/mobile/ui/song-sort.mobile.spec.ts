import { cleanSongSort, sortSongs } from './song-sort';

const song = (path: string, artist: string, albumTitle: string, number: number, dateAdded: number, discNumber = 1) => ({
    path,
    artist,
    albumTitle,
    number,
    discNumber,
    dateAdded,
});
// As the library gives them: by title.
const songs = [
    song('Afterimage', 'Kestrel', 'Signal', 2, 50),
    song('Barley', 'Ada Fenn', 'Low Sun', 4, 10),
    song('Orchard', 'Ada Fenn', 'Low Sun', 1, 10),
    song('Redline', 'The Tall Order', 'A Night Garage', 1, 90),
    song('Undertow', 'Ada Fenn', 'Low Sun', 1, 10, 2),
];
const sorted = (sort: Parameters<typeof sortSongs>[1]): string[] => sortSongs(songs, sort, (s) => s.artist).map((s) => s.path);

describe('song sorting', () => {
    it('keeps the library order for titles', () => {
        expect(sorted('title')).toEqual(['Afterimage', 'Barley', 'Orchard', 'Redline', 'Undertow']);
    });

    it('sorts by artist without "The", each album in track order', () => {
        expect(sorted('artist')).toEqual(['Orchard', 'Barley', 'Undertow', 'Afterimage', 'Redline']);
    });

    it('sorts by album without "A"', () => {
        expect(sorted('album')).toEqual(['Orchard', 'Barley', 'Undertow', 'Redline', 'Afterimage']);
    });

    it('puts the newest first, and songs added together by title', () => {
        expect(sorted('added')).toEqual(['Redline', 'Afterimage', 'Barley', 'Orchard', 'Undertow']);
    });

    it('falls back to titles for a saved order it does not know', () => {
        expect(cleanSongSort('artist')).toBe('artist');
        expect(cleanSongSort('mood')).toBe('title');
        expect(cleanSongSort(undefined)).toBe('title');
    });
});
