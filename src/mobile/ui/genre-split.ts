/** The most genres the split bar shows by name; the rest are "Other". */
export const SPLIT_COLORS = ['#3b9bea', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#9887ef'];

/** Pairs that are hard to tell apart side by side, for some or all eyes. */
const TOO_CLOSE = new Set(['#00a888|#e24d8b', '#d28e05|#e76624']);

function clash(a: string | undefined, b: string): boolean {
    return a !== undefined && TOO_CLOSE.has([a, b].sort().join('|'));
}

/**
 * A color for each genre of the split bar, in the bar's order. A genre keeps the color it had
 * before (in `known`, which this updates) when it can, so switching period doesn't repaint it,
 * unless the color is taken or too close to its neighbor's.
 */
export function splitColors(genres: string[], known: Map<string, string>): string[] {
    const kept = new Set(genres.map((g) => known.get(g)));
    const used = new Set<string>();
    let last: string | undefined;
    return genres.map((genre) => {
        const free = SPLIT_COLORS.filter((c) => !used.has(c));
        const fits = free.filter((c) => !clash(last, c));
        const before = known.get(genre);
        const color =
            (before !== undefined && fits.includes(before) ? before : undefined) ??
            fits.find((c) => !kept.has(c)) ??
            fits[0] ??
            free[0] ??
            SPLIT_COLORS[0];
        used.add(color);
        known.set(genre, color);
        last = color;
        return color;
    });
}
