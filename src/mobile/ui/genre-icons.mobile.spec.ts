import { genreIcon, genreIconStyle } from './genre-icons';

describe('genreIcon', () => {
    it('matches exact names and aliases', () => {
        expect(genreIcon('Pop').color).toBe('#E8417A');
        expect(genreIcon('  HIP HOP ').color).toBe(genreIcon('Rap').color);
        expect(genreIcon('R&B').color).toBe('#9D174D');
    });

    it('matches a genre word inside a longer name', () => {
        expect(genreIcon('Progressive Metal').color).toBe(genreIcon('Metal').color);
        expect(genreIcon('Indie Rock').color).toBe(genreIcon('Indie').color);
        expect(genreIcon('Pop Punk').color).toBe(genreIcon('Punk').color);
    });

    it('falls back to a note with a stable colour', () => {
        const a = genreIcon('Zydeco');
        expect(a.svg).toContain('M9 18V6');
        expect(genreIcon('Zydeco').color).toBe(a.color);
        expect(genreIcon('').svg).toBe(a.svg);
    });

    it('builds a background style', () => {
        const style = genreIconStyle('Jazz');
        expect(style['background-image']).toContain('data:image/svg+xml');
        expect(style['background-image']).toContain('#B45309');
    });
});
