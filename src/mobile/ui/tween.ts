/**
 * Runs an animation frame by frame: `step` gets the eased progress, from 0 to 1, before every
 * frame. Driven from here rather than by CSS transitions, as the lyrics glide is, so it runs on
 * every phone. Returns a function that stops it where it is.
 */
export function tween(duration: number, step: (progress: number) => void, done: () => void): () => void {
    let spent = 0;
    let last: number | undefined;
    let frame = requestAnimationFrame(function next(now: number): void {
        // A slow frame (a long queue being laid out) counts as a short one, so the start isn't skipped.
        spent += last === undefined ? 0 : Math.min(now - last, 34);
        last = now;
        const t = Math.min(1, spent / duration);
        step(1 - Math.pow(1 - t, 3));
        if (t < 1) frame = requestAnimationFrame(next);
        else done();
    });
    return () => cancelAnimationFrame(frame);
}

/** The phone asks for less motion: fade instead of sliding. */
export function prefersLessMotion(): boolean {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
