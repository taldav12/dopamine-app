/**
 * Colors for the now-playing screen, taken from the album cover: the cover's main color, made
 * dark enough (or light enough, on a light theme) to sit behind white (or dark) text, plus a
 * matching tone for the play button, slider and heart.
 */

export interface Hsl {
    h: number; // 0..360
    s: number; // 0..1
    l: number; // 0..1
}

export interface ArtPalette {
    /** Top of the background; it fades into the theme's own background further down. */
    background: string;
    /** Play button, slider and heart. */
    tone: string;
    /** Icons drawn on the tone (the play button's icon). */
    onTone: string;
}

export function rgbToHsl(r: number, g: number, b: number): Hsl {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h: number;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return { h: h * 60, s, l };
}

export function hslToHex({ h, s, l }: Hsl): string {
    const k = (n: number): number => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const hex = (x: number): string =>
        Math.round(Math.max(0, Math.min(1, x)) * 255)
            .toString(16)
            .padStart(2, '0');
    return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

/**
 * The cover's main color from its pixels (RGBA, as a canvas gives them). Colorful pixels count
 * more than grey ones, and near-black or near-white ones hardly at all, so a bright cover with a
 * white border still gives its color. Undefined for an empty or see-through picture.
 */
export function mainColor(pixels: Uint8ClampedArray | number[]): Hsl | undefined {
    // Buckets of similar colors (4 bits per channel), each with its weight and color sums.
    const buckets = new Map<number, { w: number; r: number; g: number; b: number }>();
    for (let i = 0; i + 3 < pixels.length; i += 4) {
        const r = pixels[i];
        const g = pixels[i + 1];
        const b = pixels[i + 2];
        if (pixels[i + 3] < 128) continue;
        const { s, l } = rgbToHsl(r, g, b);
        const edge = l < 0.08 || l > 0.94 ? 0.05 : 1;
        const w = edge * (0.15 + s * s * 2);
        const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        const bucket = buckets.get(key) ?? { w: 0, r: 0, g: 0, b: 0 };
        bucket.w += w;
        bucket.r += r * w;
        bucket.g += g * w;
        bucket.b += b * w;
        buckets.set(key, bucket);
    }
    let best: { w: number; r: number; g: number; b: number } | undefined;
    for (const bucket of buckets.values()) if (!best || bucket.w > best.w) best = bucket;
    if (!best || best.w <= 0) return undefined;
    return rgbToHsl(best.r / best.w, best.g / best.w, best.b / best.w);
}

/** Relative luminance of a "#rrggbb" color (0 black … 1 white), as used for contrast ratios. */
export function luminance(hex: string): number {
    const c = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** Moves the lightness until the color is dark (or light) enough. Yellow needs more than blue. */
function fit(h: number, s: number, l: number, ok: (hex: string) => boolean, step: number): string {
    let hex = hslToHex({ h, s, l });
    for (let i = 0; i < 100 && !ok(hex); i++) {
        l = Math.max(0, Math.min(1, l + step));
        hex = hslToHex({ h, s, l });
    }
    return hex;
}

/** The screen's colors for a cover color, on a dark or a light theme. */
export function artPalette(color: Hsl, lightTheme: boolean): ArtPalette {
    // Grey covers stay grey; colorful ones keep their hue, never shouting.
    const s = color.s < 0.12 ? 0 : Math.min(color.s, 0.7);
    const toneS = s === 0 ? 0 : Math.max(s, 0.5);
    if (lightTheme) {
        return {
            // Dark text stays at 7:1 or more; white on the tone at 4.5:1 or more.
            background: fit(color.h, Math.min(s, 0.55), 0.84, (x) => luminance(x) >= 0.6, 0.01),
            tone: fit(color.h, toneS, 0.4, (x) => luminance(x) <= 0.17, -0.01),
            onTone: '#ffffff',
        };
    }
    return {
        // White text stays at 7:1 or more.
        background: fit(color.h, s, Math.min(0.27, Math.max(0.18, color.l * 0.55)), (x) => luminance(x) <= 0.1, -0.01),
        // Bright enough to stand out on the dark theme, and to carry a dark icon.
        tone: fit(color.h, toneS, 0.7, (x) => luminance(x) >= 0.36, 0.01),
        onTone: hslToHex({ h: color.h, s: Math.min(s, 0.6), l: 0.12 }),
    };
}

/** True for a light theme background such as "rgb(250, 250, 250)". */
export function isLightColor(css: string): boolean {
    const m = css.match(/(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/);
    if (!m) return false;
    return rgbToHsl(+m[1], +m[2], +m[3]).l > 0.6;
}

/** Background for a stats tile in a given color: deep enough for white text, keeping the hue. */
export function tileBackground(color: Hsl): string {
    const s = color.s < 0.12 ? 0 : Math.min(color.s, 0.65);
    const top = hslToHex({ h: color.h, s, l: 0.32 });
    const bottom = hslToHex({ h: color.h, s, l: 0.17 });
    return `linear-gradient(140deg, ${top}, ${bottom})`;
}

/** Same as tileBackground, from a "#rrggbb" color. */
export function tileBackgroundHex(hex: string): string {
    const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (!m) return '';
    return tileBackground(rgbToHsl(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)));
}

/** The main color of a picture at a url, or undefined if it can't be read. */
export async function imageMainColorAsync(url: string): Promise<Hsl | undefined> {
    try {
        const img = new Image();
        // Photos from the web need CORS to be read back from the canvas.
        if (/^https?:/i.test(url)) img.crossOrigin = 'anonymous';
        img.src = url;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 32;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return undefined;
        ctx.drawImage(img, 0, 0, 32, 32);
        return mainColor(ctx.getImageData(0, 0, 32, 32).data);
    } catch {
        return undefined;
    }
}
