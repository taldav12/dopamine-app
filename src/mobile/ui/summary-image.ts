import { hslToHex, mainColor } from './art-colors';

/**
 * The stats summary card as a picture: drawn on a canvas at 1080×1920 (the size of a phone
 * story), in the same look as the stats screen (grey background, rounded cards, blue accents).
 * Drawn by hand rather than copied from the screen, so the picture is sharp and doesn't depend
 * on the screen size.
 */

export interface SummaryTile {
    label: string;
    value: string;
    /** The small line under the value ('' for none). */
    sub: string;
    /** Draws the small line in the accent blue rather than grey. */
    highlight: boolean;
}

export interface SummaryListItem {
    name: string;
    /** Artist photo or album cover, already loaded. */
    image?: CanvasImageSource;
}

export interface SummaryImageData {
    /** Shown in the chip at the top right, e.g. "Past 30 days" or "2026". */
    periodLabel: string;
    topArtist: string;
    /** Under the top artist's name, e.g. "6h 40m · 74 plays". */
    topArtistLine: string;
    /** The top artist's photo, or an album cover, already loaded. */
    photo?: CanvasImageSource;
    /** Listened, top genre, artists and songs. */
    tiles: SummaryTile[];
    topArtists: SummaryListItem[];
    topSongs: SummaryListItem[];
}

export const SUMMARY_IMAGE_WIDTH = 1080;
export const SUMMARY_IMAGE_HEIGHT = 1920;

const FONT = 'opensans, "Open Sans", Roboto, sans-serif';
const BACKGROUND = '#2A2A2C';
const CARD = '#38383B';
const RAISED = '#4A4A4E';
const ACCENT = '#3B9BEA';
const TEXT2 = '#A7A7AB';
const TEXT_SOFT = '#D6D6D9';
/** The glow behind the photo when no color can be read from it. */
const DEFAULT_GLOW = '#3B9BEA';

/** Measures text in the current canvas font. */
export type Measure = (text: string) => number;

/** The text, cut with an ellipsis so it fits in `maxWidth`. */
export function fitText(text: string, maxWidth: number, measure: Measure): string {
    if (measure(text) <= maxWidth) return text;
    const chars = Array.from(text);
    let lo = 0;
    let hi = chars.length;
    // The longest start of the text that still fits with the ellipsis.
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (measure(chars.slice(0, mid).join('').trimEnd() + '…') <= maxWidth) lo = mid;
        else hi = mid - 1;
    }
    return lo === 0 ? '…' : chars.slice(0, lo).join('').trimEnd() + '…';
}

/** The largest font size from `start` down to `min` at which the text fits on one line. */
export function fitFontSize(maxWidth: number, start: number, min: number, measureAt: (size: number) => number): number {
    let size = start;
    while (size > min && measureAt(size) > maxWidth) size -= 2;
    return size;
}

/** Initials for the photo placeholder: "Fleetwood Mac" → "FM". */
export function initials(name: string): string {
    const words = name
        .replace(/^the\s+/i, '')
        .split(/\s+/)
        .filter((w) => w.length > 0);
    return words
        .slice(0, 2)
        .map((w) => Array.from(w)[0].toUpperCase())
        .join('');
}

/** Draws the card. The canvas must be SUMMARY_IMAGE_WIDTH × SUMMARY_IMAGE_HEIGHT. */
export function drawSummaryCard(ctx: CanvasRenderingContext2D, d: SummaryImageData, glow: string = DEFAULT_GLOW): void {
    const W = SUMMARY_IMAGE_WIDTH;
    const H = SUMMARY_IMAGE_HEIGHT;
    const pad = 60;
    const measure: Measure = (t) => ctx.measureText(t).width;

    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, W, H);
    // A soft glow of the photo's color behind it.
    const g = ctx.createRadialGradient(330, 210, 0, 330, 210, 520);
    g.addColorStop(0, withAlpha(glow, 0.4));
    g.addColorStop(1, withAlpha(glow, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';

    // Header: the app's name, and the period in a chip.
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    ctx.arc(pad + 14, 104, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `700 40px ${FONT}`;
    ctx.fillText('Dopamine', pad + 42, 118);
    ctx.font = `700 33px ${FONT}`;
    const chipText = fitText(d.periodLabel, 480, measure);
    const chipW = measure(chipText) + 60;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    roundRect(ctx, W - pad - chipW, 68, chipW, 72, 36);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(chipText, W - pad - chipW + 30, 116);

    // The top artist: photo and name.
    const size = 396;
    const py = 210;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 84;
    ctx.shadowOffsetY = 30;
    ctx.fillStyle = RAISED;
    roundRect(ctx, pad, py, size, size, 72);
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(ctx, pad, py, size, size, 72);
    ctx.clip();
    if (d.photo) {
        drawCover(ctx, d.photo, pad, py, size);
    } else {
        drawInitials(ctx, d.topArtist, pad, py, size, 150);
    }
    ctx.restore();

    const tx = pad + size + 48;
    const tw = W - pad - tx;
    const mid = py + size / 2;
    ctx.fillStyle = TEXT2;
    ctx.font = `700 33px ${FONT}`;
    setLetterSpacing(ctx, '3px');
    ctx.fillText('TOP ARTIST', tx, mid - 70);
    setLetterSpacing(ctx, '0px');
    const nameSize = fitFontSize(tw, 84, 54, (s) => {
        ctx.font = `700 ${s}px ${FONT}`;
        return measure(d.topArtist);
    });
    ctx.font = `700 ${nameSize}px ${FONT}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(fitText(d.topArtist, tw, measure), tx, mid + 20);
    ctx.font = `400 36px ${FONT}`;
    ctx.fillStyle = TEXT_SOFT;
    ctx.fillText(fitText(d.topArtistLine, tw, measure), tx, mid + 78);

    // Four tiles, two by two.
    const gap = 24;
    const tileW = (W - pad * 2 - gap) / 2;
    const tileH = 246;
    let y = py + size + 48;
    d.tiles.slice(0, 4).forEach((t, i) => {
        const x = pad + (i % 2) * (tileW + gap);
        const ty = y + Math.floor(i / 2) * (tileH + gap);
        drawTile(ctx, t, x, ty, tileW, tileH);
    });
    y += tileH * 2 + gap + 30;

    // Top artists and top songs, side by side in one card.
    const rows = Math.max(Math.min(d.topArtists.length, 5), Math.min(d.topSongs.length, 5), 1);
    const rowH = 96;
    const cardH = 36 + 60 + rows * rowH + 18;
    ctx.fillStyle = CARD;
    roundRect(ctx, pad, y, W - pad * 2, cardH, 48);
    ctx.fill();
    const colW = (W - pad * 2 - 36 * 2 - 72) / 2;
    const c1 = pad + 36;
    const c2 = c1 + colW + 72;
    ctx.fillStyle = RAISED;
    ctx.fillRect(W / 2 - 1.5, y + 36, 3, cardH - 72);
    drawList(ctx, 'Top artists', d.topArtists, c1, y + 36, colW, rowH, true);
    drawList(ctx, 'Top songs', d.topSongs, c2, y + 36, colW, rowH, false);
}

function drawTile(ctx: CanvasRenderingContext2D, t: SummaryTile, x: number, y: number, w: number, h: number): void {
    const measure: Measure = (s) => ctx.measureText(s).width;
    const inner = w - 84;
    ctx.fillStyle = CARD;
    roundRect(ctx, x, y, w, h, 48);
    ctx.fill();
    ctx.fillStyle = TEXT2;
    ctx.font = `700 33px ${FONT}`;
    ctx.fillText(fitText(t.label, inner, measure), x + 42, y + 72);
    const size = fitFontSize(inner, 69, 44, (s) => {
        ctx.font = `700 ${s}px ${FONT}`;
        return measure(t.value);
    });
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(fitText(t.value, inner, measure), x + 42, y + 152);
    if (t.sub !== '') {
        const subSize = fitFontSize(inner, 33, 27, (s) => {
            ctx.font = `700 ${s}px ${FONT}`;
            return measure(t.sub);
        });
        ctx.font = `700 ${subSize}px ${FONT}`;
        ctx.fillStyle = t.highlight ? ACCENT : TEXT2;
        ctx.fillText(fitText(t.sub, inner, measure), x + 42, y + 206);
    }
}

function drawList(
    ctx: CanvasRenderingContext2D,
    title: string,
    items: SummaryListItem[],
    x: number,
    y: number,
    width: number,
    rowH: number,
    round: boolean,
): void {
    const measure: Measure = (t) => ctx.measureText(t).width;
    ctx.fillStyle = TEXT2;
    ctx.font = `700 33px ${FONT}`;
    ctx.fillText(title, x, y + 36);
    const art = 78;
    const numW = 42;
    items.slice(0, 5).forEach((item, i) => {
        const top = y + 60 + i * rowH + (rowH - art) / 2;
        const base = top + art / 2 + 13;
        ctx.fillStyle = TEXT2;
        ctx.font = `700 33px ${FONT}`;
        ctx.fillText(String(i + 1), x, base);
        const ax = x + numW;
        ctx.save();
        if (round) {
            ctx.beginPath();
            ctx.arc(ax + art / 2, top + art / 2, art / 2, 0, Math.PI * 2);
        } else {
            roundRect(ctx, ax, top, art, art, 18);
        }
        ctx.clip();
        if (item.image) drawCover(ctx, item.image, ax, top, art);
        else drawInitials(ctx, item.name, ax, top, art, 30);
        ctx.restore();
        ctx.fillStyle = '#fff';
        ctx.font = `700 37px ${FONT}`;
        const nx = ax + art + 24;
        ctx.fillText(fitText(item.name, x + width - nx, measure), nx, base);
    });
}

/** A grey square with the name's initials, for a missing photo or cover. */
function drawInitials(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, fontSize: number): void {
    ctx.fillStyle = RAISED;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = `700 ${fontSize}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials(name) || '♪', x + size / 2, y + size / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

/** The main color of a loaded picture as "#rrggbb", or undefined if it can't be read. */
function pictureColor(img: CanvasImageSource): string | undefined {
    try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 32;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return undefined;
        ctx.drawImage(img, 0, 0, 32, 32);
        const hsl = mainColor(ctx.getImageData(0, 0, 32, 32).data);
        return hsl ? hslToHex({ h: hsl.h, s: Math.min(Math.max(hsl.s, 0.35), 0.8), l: 0.55 }) : undefined;
    } catch {
        return undefined;
    }
}

/** Draws the image filling a square, cropped to the middle (like object-fit: cover). */
function drawCover(ctx: CanvasRenderingContext2D, img: CanvasImageSource, x: number, y: number, size: number): void {
    const { width, height } = sourceSize(img);
    if (!width || !height) return;
    const side = Math.min(width, height);
    ctx.drawImage(img, (width - side) / 2, (height - side) / 2, side, side, x, y, size, size);
}

function sourceSize(img: CanvasImageSource): { width: number; height: number } {
    const i = img as {
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number | SVGAnimatedLength;
        height?: number | SVGAnimatedLength;
    };
    const w = i.naturalWidth || (typeof i.width === 'number' ? i.width : 0);
    const h = i.naturalHeight || (typeof i.height === 'number' ? i.height : 0);
    return { width: w, height: h };
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string): void {
    // Not in every WebView; the picture is fine without it.
    const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
    if ('letterSpacing' in c) c.letterSpacing = value;
}

/** "#3a0ca3" with an opacity, as rgba(). */
export function withAlpha(hex: string, alpha: number): string {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Loads an image from a URL the canvas may read (data:, blob: or same-site). */
export function loadImageAsync(url: string): Promise<HTMLImageElement | undefined> {
    return new Promise((resolve) => {
        if (!url) {
            resolve(undefined);
            return;
        }
        const img = new Image();
        if (/^https?:/i.test(url)) img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(undefined);
        img.src = url;
    });
}

/** Draws the card and returns it as PNG data, base64 without the "data:" prefix. */
export async function renderSummaryPngAsync(d: SummaryImageData): Promise<string> {
    try {
        await Promise.all([document.fonts.load(`700 46px opensans`), document.fonts.load(`400 46px opensans`)]);
    } catch {
        // The fallback font is fine.
    }
    const canvas = document.createElement('canvas');
    canvas.width = SUMMARY_IMAGE_WIDTH;
    canvas.height = SUMMARY_IMAGE_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas');
    const glow = (d.photo !== undefined ? pictureColor(d.photo) : undefined) ?? DEFAULT_GLOW;
    drawSummaryCard(ctx, d, glow);
    try {
        const url = canvas.toDataURL('image/png');
        return url.substring(url.indexOf(',') + 1);
    } catch {
        // A picture the canvas isn't allowed to read: draw again without any.
        const strip = (items: SummaryListItem[]): SummaryListItem[] => items.map((i) => ({ name: i.name }));
        drawSummaryCard(ctx, { ...d, photo: undefined, topArtists: strip(d.topArtists), topSongs: strip(d.topSongs) });
        const url = canvas.toDataURL('image/png');
        return url.substring(url.indexOf(',') + 1);
    }
}
