/**
 * Text too long for its line scrolls by, like Android's own marquee (TextView.java): 30dp a second
 * after a 1.2 s pause, with the beginning following a third of the line behind the end.
 */
const SPEED = 30;
const PAUSE = 1200;
/** Three times is enough to read it; text that never stops moving distracts. */
export const MARQUEE_ROUNDS = 3;

export interface MarqueeLine {
    /** Empty space before the text comes around again, in px. */
    gap: number;
    /** How far it moves in a round, in px: then the second copy is where the first one began. */
    distance: number;
    /** When it starts and stops moving, as parts of the round. */
    from: number;
    to: number;
}

export interface Marquee {
    /** One round of all lines, in ms. */
    duration: number;
    /** One for each width; undefined for text that fits. */
    lines: Array<MarqueeLine | undefined>;
}

/** Lines under each other start every round together, so the shorter one waits for the longer. */
export function planMarquee(widths: number[], room: number): Marquee {
    const gap = Math.round(room / 3);
    const longest = Math.max(0, ...widths.filter((w) => w > room));
    if (room <= 0 || longest === 0) return { duration: 0, lines: widths.map(() => undefined) };
    const duration = PAUSE + ((longest + gap) / SPEED) * 1000;
    return {
        duration,
        lines: widths.map((w) =>
            w > room
                ? { gap, distance: w + gap, from: PAUSE / duration, to: Math.min(1, (PAUSE + ((w + gap) / SPEED) * 1000) / duration) }
                : undefined,
        ),
    };
}

/** Hebrew and Arabic text begins at the right: decided by its first letter, like dir="auto". */
export function readsRightToLeft(text: string): boolean {
    const letter = /\p{L}/u.exec(text)?.[0] ?? '';
    return /[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(letter);
}
