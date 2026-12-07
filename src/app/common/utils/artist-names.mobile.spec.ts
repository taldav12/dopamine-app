import { mainArtist, namesWithSeparators, splitArtistTag, titleForLookup } from './artist-names';

describe('artist names', () => {
    it('splits the artist tag the way Android reports it', () => {
        expect(splitArtistTag('Fort Minor/Styles of Beyond')).toEqual(['Fort Minor', 'Styles of Beyond']);
        expect(splitArtistTag('Fort Minor; Styles of Beyond')).toEqual(['Fort Minor', 'Styles of Beyond']);
        expect(splitArtistTag('A\u0000B')).toEqual(['A', 'B']);
        expect(splitArtistTag('Fort Minor')).toEqual(['Fort Minor']);
        expect(splitArtistTag('A / a / B')).toEqual(['A', 'B']);
        expect(splitArtistTag('')).toEqual([]);
    });

    it('keeps names with a slash whole when they are an album artist in the library', () => {
        const keep = namesWithSeparators(['AC/DC', 'Fort Minor', undefined]);
        expect([...keep]).toEqual(['ac/dc']);
        expect(splitArtistTag('AC/DC', keep)).toEqual(['AC/DC']);
        expect(splitArtistTag('Someone/AC/DC', keep)).toEqual(['Someone', 'AC/DC']);
        expect(splitArtistTag('AC/DC')).toEqual(['AC', 'DC']);
    });

    it('takes the album artist as the main artist, or the first song artist on compilations', () => {
        expect(mainArtist({ albumArtists: ';Fort Minor;', artists: ';Fort Minor;;Styles of Beyond;' })).toBe('Fort Minor');
        expect(mainArtist({ albumArtists: ';Various Artists;', artists: ';Smash Mouth;;Someone;' })).toBe('Smash Mouth');
        expect(mainArtist({ albumArtists: '', artists: ';Fort Minor;;Styles of Beyond;' })).toBe('Fort Minor');
        expect(mainArtist({ albumArtists: '', artists: '' })).toBe('Unknown');
    });

    it('looks lyrics up by the plain title', () => {
        expect(titleForLookup('Remember The Name')).toBe('Remember The Name');
        expect(titleForLookup('Remember The Name (feat. Styles of Beyond)')).toBe('Remember The Name');
        expect(titleForLookup('Song [ft. X] (Live)')).toBe('Song (Live)');
        expect(titleForLookup('Song featuring X & Y')).toBe('Song');
        expect(titleForLookup('Left Foot (Featherweight Mix)')).toBe('Left Foot (Featherweight Mix)');
    });
});
