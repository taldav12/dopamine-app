import { matchRank, searchItems, searchText } from './library-search';

describe('library search', () => {
    it('ignores case, accents, vowel points and quote marks', () => {
        expect(searchText(' Beyoncé ')).toBe('beyonce');
        expect(searchText('Don’t Stop')).toBe('dont stop');
        expect(searchText('שָׁלוֹם')).toBe('שלום');
        expect(searchText('צה״ל')).toBe('צהל');
        expect(searchText(undefined)).toBe('');
    });

    it('ranks the same text, then a start, then a word start, then anywhere', () => {
        expect(matchRank('mira', 'mira')).toBe(0);
        expect(matchRank('mira solen', 'mira')).toBe(1);
        expect(matchRank('songs for mira', 'mira')).toBe(2);
        expect(matchRank('admirable', 'mira')).toBe(3);
        expect(matchRank('samira and mira', 'mira')).toBe(2);
        expect(matchRank('שיר לשלום', 'לשלום')).toBe(2);
        expect(matchRank('glass harbour', 'mira')).toBeUndefined();
    });

    const songs = [
        ['admirable', 'the tall order', 'night garage'],
        ['undertow', 'mira solen', 'glass harbour'],
        ['letter to mira', 'ada fenn', 'low sun'],
        ['mira', 'kestrel', 'signal'],
        ['orchard', 'ada fenn', 'mira mira'],
    ];
    const find = (q: string): string[] => searchItems(songs, (s) => s, q).map((s) => s[0]);

    it('puts names before artists and albums', () => {
        expect(find('Mira')).toEqual(['mira', 'letter to mira', 'admirable', 'undertow', 'orchard']);
    });

    it('finds words spread over the name and the artist', () => {
        expect(find('undertow mira')).toEqual(['undertow']);
        expect(find('undertow kestrel')).toEqual([]);
    });

    it('finds nothing for an empty search', () => {
        expect(find('  ')).toEqual([]);
        expect(find('"')).toEqual([]);
    });
});
