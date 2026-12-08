import { fitFontSize, fitText, initials, withAlpha } from './summary-image';

// A pretend font: every character is 10 wide.
const measure = (t: string): number => Array.from(t).length * 10;

describe('summary image', () => {
    it('leaves text that fits alone', () => {
        expect(fitText('Lorde', 100, measure)).toBe('Lorde');
    });

    it('cuts long names with an ellipsis', () => {
        const cut = fitText('Random Access Memories', 100, measure);
        expect(cut.endsWith('…')).toBe(true);
        expect(measure(cut)).toBeLessThanOrEqual(100);
        expect(cut).toBe('Random Ac…');
    });

    it("doesn't leave a space before the ellipsis", () => {
        expect(fitText('Arctic Monkeys', 80, measure)).toBe('Arctic…');
    });

    it('keeps letters made of two characters whole', () => {
        expect(fitText('🎵🎵🎵🎵🎵', 30, measure)).toBe('🎵🎵…');
    });

    it('shrinks a long genre until it fits, down to a smallest size', () => {
        const at = (size: number): number => size * 5;
        expect(fitFontSize(400, 80, 48, at)).toBe(80);
        expect(fitFontSize(300, 80, 48, at)).toBe(60);
        expect(fitFontSize(10, 80, 48, at)).toBe(48);
    });

    it('makes initials for the photo placeholder', () => {
        expect(initials('Fleetwood Mac')).toBe('FM');
        expect(initials('The Beatles')).toBe('B');
        expect(initials('beyoncé')).toBe('B');
        expect(initials('')).toBe('');
    });

    it('adds transparency to a color', () => {
        expect(withAlpha('#3a0ca3', 0.5)).toBe('rgba(58, 12, 163, 0.5)');
        expect(withAlpha('red', 0.5)).toBe('red');
    });
});
