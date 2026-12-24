/** Leaves softly, settles softly. */
const EASING = 'cubic-bezier(0.35, 0, 0.15, 1)';
const STEPS = 10;

/** How a part looks at a point between 0 and 1. Distances in px: percentages can't run on the graphics thread everywhere. */
export type Look = (at: number) => { transform?: string; opacity?: number };

export interface Glide {
    /** Where it is now, for turning around mid-way. */
    position(): number;
    /** Drops it where it is; `done` isn't called. */
    stop(): void;
}

/**
 * Moves parts of the screen together from one point to another. The browser animates it on the
 * phone's graphics thread, so it stays smooth while the app is busy drawing the page that's
 * arriving. `done` runs at the end, before the parts are let go, so it can put the final state
 * in place without a flicker.
 */
export function glide(parts: Array<[HTMLElement, Look]>, from: number, to: number, duration: number, done: () => void): Glide {
    const animations = parts.map(([el, look]) =>
        el.animate(
            Array.from({ length: STEPS + 1 }, (_, i) => look(from + ((to - from) * i) / STEPS)),
            { duration, easing: EASING, fill: 'both' },
        ),
    );
    const letGo = (): void => animations.forEach((a) => a.cancel());
    let running = true;
    const position = (): number => from + (to - from) * (animations[0]?.effect?.getComputedTiming().progress ?? 1);
    const end = (): void => {
        if (!running) return;
        running = false;
        done();
        letGo();
    };
    if (animations.length > 0) animations[0].onfinish = end;
    else end();
    return {
        position,
        stop: () => {
            running = false;
            letGo();
        },
    };
}

/** The phone asks for less motion: fade instead of sliding. */
export function prefersLessMotion(): boolean {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
