import { SmartPlaylistRule } from '../app/services/playlist/smart-playlist-parser';
import { GenreTreeQueryBuilder } from './genre-tree-query-builder';
import { GenreTree } from './ui/genre-tree';

jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));
jest.mock('./ui/genre-tree.service', () => ({ GenreTreeService: class {} }));

const tree = new GenreTree([
    { path: 'a', genres: ';Rap;' },
    { path: 'b', genres: ';Trap;' },
    { path: 'c', genres: ";Rock 'n' Roll;" },
]);

function where(rule: Partial<SmartPlaylistRule>): string {
    const full = { field: 'genre', operator: 'is', value: 'Hip-Hop', ...rule };
    return new GenreTreeQueryBuilder({ tree } as never).buildWhereClause({
        name: '',
        match: 'all',
        limitType: undefined,
        limitValue: undefined,
        rules: [full],
    });
}

describe('smart playlists with genres from the tree', () => {
    it('finds every spelling, with or without the genres under it', () => {
        expect(where({ under: 'yes' })).toBe("((INSTR(t.Genres, ';Rap;') > 0 OR INSTR(t.Genres, ';Trap;') > 0))");
        expect(where({ under: 'no' })).toBe("((INSTR(t.Genres, ';Rap;') > 0))");
        expect(where({ under: 'yes', operator: 'isnot' })).toMatch(/^\(NOT COALESCE\(\(INSTR/);
    });

    it('finds nothing for a genre that is gone, and escapes quotes', () => {
        expect(where({ under: 'yes', value: 'Polka' })).toBe('((0))');
        const name = tree.genresOf('c')[0].name;
        expect(where({ under: 'no', value: name })).toContain("';Rock ''n'' Roll;'");
    });

    it('leaves typed genres as they were', () => {
        expect(where({})).toContain("LIKE '%;hip-hop;%'");
        expect(where({ under: 'yes', operator: 'contains' })).toContain("LIKE '%hip-hop%'");
    });
});
