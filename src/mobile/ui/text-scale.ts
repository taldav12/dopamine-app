/**
 * The phone's text size setting (Android: Display size and text). The WebView makes every font
 * that much bigger, but not the px heights around it, so rows read the scale from here.
 */

/** How much bigger (or smaller) the phone draws text: 1 is the normal size, 2 is double. */
export function measureTextScale(): number {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;line-height:1;font-size:100px';
    probe.textContent = 'x';
    document.body.append(probe);
    const scale = probe.getBoundingClientRect().height / 100;
    probe.remove();
    return scale > 0 ? scale : 1;
}

export interface RowHeights {
    /** A song: title and artist beside a 44px cover. */
    song: number;
    /** A song found by its lyrics: the line under title and artist. */
    lyric: number;
    /** An artist, album, playlist or genre: title and details beside a 56px picture. */
    row: number;
    /** Title and artist under an album cover in the grid, with the gap to the next row. */
    card: number;
}

/** Row heights in px. Smaller text than normal keeps the normal rows: they're the size of a finger. */
export function rowHeights(scale: number): RowHeights {
    const s = Math.max(1, scale);
    return { song: Math.round(18 + 42 * s), lyric: Math.round(20 + 64 * s), row: Math.round(30 + 42 * s), card: Math.round(20 + 38 * s) };
}

const scale = typeof document === 'undefined' ? 1 : measureTextScale();

/** Heights for this phone. Changing the text size restarts the app's screen, so they're worked out once. */
export const ROWS: RowHeights = rowHeights(scale);

/** The scale and row heights for the styles, set on the app's outer element. */
export function textScaleStyles(): Record<string, string> {
    return { '--m-ts': String(Math.max(1, scale)), '--m-song-h': `${ROWS.song}px`, '--m-row-h': `${ROWS.row}px` };
}
