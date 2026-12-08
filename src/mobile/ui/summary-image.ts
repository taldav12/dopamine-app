/**
 * The stats summary card as a picture: drawn on a canvas at 1080×1920 (the size of a phone
 * story), with the same colors and layout as the card on the stats screen. Drawn by hand rather
 * than copied from the screen, so the picture is sharp and doesn't depend on the screen size.
 */

export interface SummaryImageData {
    /** Two background colors and one highlight color. */
    palette: [string, string, string];
    topArtists: string[];
    topSongs: string[];
    minutesListened: string;
    topGenre: string;
    periodTitle: string;
    /** The top artist's photo, or an album cover, already loaded. */
    photo?: CanvasImageSource;
    /** Shown in place of a photo when there's none: the top artist's name. */
    photoLabel: string;
}

export const SUMMARY_IMAGE_WIDTH = 1080;
export const SUMMARY_IMAGE_HEIGHT = 1920;

const FONT = 'opensans, "Open Sans", Roboto, sans-serif';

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
export function drawSummaryCard(ctx: CanvasRenderingContext2D, d: SummaryImageData): void {
    const W = SUMMARY_IMAGE_WIDTH;
    const H = SUMMARY_IMAGE_HEIGHT;
    const [c1, c2, c3] = d.palette;
    const pad = 90;

    // Background: a diagonal from the first color to the second, with a glow of the highlight
    // color in the top right, as on the screen.
    const angle = (160 * Math.PI) / 180;
    const dx = Math.sin(angle);
    const dy = -Math.cos(angle);
    const half = (Math.abs(W * dx) + Math.abs(H * dy)) / 2;
    const bg = ctx.createLinearGradient(W / 2 - dx * half, H / 2 - dy * half, W / 2 + dx * half, H / 2 + dy * half);
    bg.addColorStop(0, c1);
    bg.addColorStop(1, c2);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.85, H * 0.08, 0, W * 0.85, H * 0.08, Math.max(W, H) * 0.38);
    glow.addColorStop(0, withAlpha(c3, 0.55));
    glow.addColorStop(1, withAlpha(c3, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Photo with a tilted block of the highlight color behind it.
    const size = 660;
    const px = (W - size) / 2;
    const py = 150;
    ctx.save();
    ctx.translate(px + size / 2 - 24, py + size / 2 - 24);
    ctx.rotate((-4 * Math.PI) / 180);
    ctx.fillStyle = c3;
    ctx.fillRect(-size / 2, -size / 2, size, size);
    ctx.restore();
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    ctx.shadowBlur = 50;
    ctx.shadowOffsetY = 18;
    ctx.fillStyle = '#222';
    ctx.fillRect(px, py, size, size);
    ctx.restore();
    if (d.photo) {
        drawCover(ctx, d.photo, px, py, size);
    } else {
        ctx.fillStyle = withAlpha(c1, 0.9);
        ctx.fillRect(px, py, size, size);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.font = `700 220px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(initials(d.photoLabel) || '♪', W / 2, py + size / 2);
        ctx.textAlign = 'left';
    }

    // Top artists and top songs, side by side.
    ctx.textBaseline = 'alphabetic';
    const colGap = 50;
    const colW = (W - pad * 2 - colGap) / 2;
    let y = py + size + 140;
    drawList(ctx, 'Top Artists', d.topArtists, pad, y, colW);
    drawList(ctx, 'Top Songs', d.topSongs, pad + colW + colGap, y, colW);

    // Minutes and genre.
    y += 50 + 5 * 66 + 90;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.font = `700 38px ${FONT}`;
    ctx.fillText('Minutes Listened', pad, y);
    ctx.fillText('Top Genre', pad + colW + colGap, y);
    ctx.fillStyle = '#fff';
    ctx.font = `700 104px ${FONT}`;
    ctx.fillText(
        fitText(d.minutesListened, colW, (t) => ctx.measureText(t).width),
        pad,
        y + 112,
    );
    const genreSize = fitFontSize(colW, 80, 48, (s) => {
        ctx.font = `700 ${s}px ${FONT}`;
        return ctx.measureText(d.topGenre).width;
    });
    ctx.font = `700 ${genreSize}px ${FONT}`;
    ctx.fillText(
        fitText(d.topGenre, colW, (t) => ctx.measureText(t).width),
        pad + colW + colGap,
        y + 104,
    );

    // Footer.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.font = `700 34px ${FONT}`;
    setLetterSpacing(ctx, '3px');
    ctx.fillText('DOPAMINE', pad, H - 110);
    ctx.textAlign = 'right';
    ctx.fillText(d.periodTitle, W - pad, H - 110);
    ctx.textAlign = 'left';
    setLetterSpacing(ctx, '0px');
}

function drawList(ctx: CanvasRenderingContext2D, title: string, items: string[], x: number, y: number, width: number): void {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.font = `700 38px ${FONT}`;
    ctx.fillText(title, x, y);
    ctx.font = `700 46px ${FONT}`;
    const numW = 44;
    items.slice(0, 5).forEach((name, i) => {
        const ly = y + 76 + i * 66;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.fillText(String(i + 1), x, ly);
        ctx.fillStyle = '#fff';
        ctx.fillText(
            fitText(name, width - numW, (t) => ctx.measureText(t).width),
            x + numW,
            ly,
        );
    });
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
    drawSummaryCard(ctx, d);
    let url: string;
    try {
        url = canvas.toDataURL('image/png');
    } catch {
        // A photo the canvas isn't allowed to read: draw again without it.
        drawSummaryCard(ctx, { ...d, photo: undefined });
        url = canvas.toDataURL('image/png');
    }
    return url.substring(url.indexOf(',') + 1);
}
