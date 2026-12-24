import { SPLIT_COLORS, splitColors } from './genre-split';

describe('splitColors', () => {
    it('gives every genre its own color', () => {
        const colors = splitColors(['Metal', 'Rock', 'Pop', 'Soul', 'Electronic'], new Map());
        expect(new Set(colors).size).toBe(5);
        expect(colors.every((c) => SPLIT_COLORS.includes(c))).toBe(true);
    });

    it('keeps a genre its color when the order changes', () => {
        const known = new Map<string, string>();
        const [metal, rock] = splitColors(['Metal', 'Rock', 'Pop'], known);
        const [rock2, metal2] = splitColors(['Rock', 'Metal', 'Jazz'], known);
        expect(rock2).toBe(rock);
        expect(metal2).toBe(metal);
    });

    it('never puts two look-alike colors side by side', () => {
        const known = new Map([
            ['A', '#e76624'],
            ['B', '#d28e05'],
            ['C', '#00a888'],
            ['D', '#e24d8b'],
        ]);
        const colors = splitColors(['A', 'B', 'C', 'D'], known);
        const pairs = colors.slice(1).map((c, i) => [colors[i], c].sort().join('|'));
        expect(pairs).not.toContain('#d28e05|#e76624');
        expect(pairs).not.toContain('#00a888|#e24d8b');
    });
});
