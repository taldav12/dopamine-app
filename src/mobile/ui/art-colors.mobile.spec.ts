import { artPalette, hslToHex, isLightColor, luminance, mainColor, rgbToHsl, heroTint } from './art-colors';

/** A picture's pixels: `n` pixels of each given color. */
function pixels(...parts: Array<[number, number, number, number]>): number[] {
    const out: number[] = [];
    for (const [r, g, b, n] of parts) for (let i = 0; i < n; i++) out.push(r, g, b, 255);
    return out;
}

function contrast(a: string, b: string): number {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}

describe('art colors', () => {
    it('converts between rgb and hsl', () => {
        expect(rgbToHsl(255, 0, 0)).toEqual({ h: 0, s: 1, l: 0.5 });
        expect(hslToHex({ h: 120, s: 1, l: 0.25 })).toBe('#008000');
        expect(hslToHex(rgbToHsl(59, 155, 234))).toBe('#3b9bea');
    });

    it('finds the main color, ignoring a white border and black text', () => {
        const c = mainColor(pixels([249, 115, 22, 300], [255, 255, 255, 500], [10, 10, 10, 200]))!;
        expect(Math.round(c.h)).toBe(25);
        expect(c.s).toBeGreaterThan(0.9);
    });

    it('prefers a colorful area over a bigger grey one', () => {
        const c = mainColor(pixels([128, 128, 128, 600], [30, 64, 175, 250]))!;
        expect(Math.round(c.h)).toBe(226);
    });

    it('gives grey for a black and white cover, and nothing for an empty one', () => {
        const grey = mainColor(pixels([90, 90, 90, 100], [200, 200, 200, 100]))!;
        expect(grey.s).toBe(0);
        expect(artPalette(grey, false).tone).toMatch(/^#([0-9a-f]{2})\1\1$/);
        expect(mainColor([])).toBeUndefined();
        expect(mainColor([255, 0, 0, 0])).toBeUndefined();
    });

    it('keeps text readable on the dark background, and the play icon readable on the tone', () => {
        for (const h of [0, 30, 60, 90, 120, 180, 200, 260, 320]) {
            const p = artPalette({ h, s: 0.9, l: 0.5 }, false);
            expect(contrast(p.background, '#ffffff')).toBeGreaterThan(7);
            expect(contrast(p.tone, p.onTone)).toBeGreaterThan(4.5);
            expect(contrast(p.tone, '#121212')).toBeGreaterThan(4.5);
            expect(contrast(p.tone, '#2a2a2c')).toBeGreaterThan(4.5);
        }
    });

    it('makes a light version for light themes', () => {
        for (const h of [0, 60, 120, 200, 300]) {
            const p = artPalette({ h, s: 0.8, l: 0.4 }, true);
            expect(contrast(p.background, '#111111')).toBeGreaterThan(7);
            expect(contrast(p.tone, '#ffffff')).toBeGreaterThan(4.5);
        }
    });

    it('tells light theme backgrounds from dark ones', () => {
        expect(isLightColor('rgb(250, 250, 250)')).toBe(true);
        expect(isLightColor('rgb(18, 18, 18)')).toBe(false);
        expect(isLightColor('transparent')).toBe(false);
    });
});

describe('heroTint', () => {
    it.each([0, 60, 120, 180, 240, 300])('is dark enough for white text at hue %i', (h) => {
        const white = 1.05 / (luminance(heroTint({ h, s: 1, l: 0.6 })) + 0.05);
        expect(white).toBeGreaterThanOrEqual(7);
    });
});
