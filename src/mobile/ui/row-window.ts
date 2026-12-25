/** The rows of a long list that are really on the page: from `first` up to, not including, `last`. */
export interface RowWindow {
    first: number;
    last: number;
}

/** Rows made ready above and below the ones on screen, and how close to the edge more are added. */
const AHEAD = 40;
const NEAR = 15;

/** A few screens of rows around one row. */
export function windowAround(index: number, count: number, ahead: number = AHEAD): RowWindow {
    const center = Math.max(0, Math.min(index, count - 1));
    return { first: Math.max(0, center - ahead), last: Math.min(count, center + ahead) };
}

/**
 * The window with rows added when the visible ones (`top` to `bottom`) come near its edge. The same
 * object when there's nothing to add. It only grows, so a row in use never disappears.
 */
export function growWindow(w: RowWindow, top: number, bottom: number, count: number): RowWindow {
    const first = top - NEAR < w.first ? Math.max(0, Math.min(w.first, top - AHEAD)) : w.first;
    const last = bottom + NEAR > w.last ? Math.min(count, Math.max(w.last, bottom + AHEAD)) : w.last;
    return first === w.first && last === w.last ? w : { first, last };
}
