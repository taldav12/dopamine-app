import { glide, Look, prefersLessMotion } from './glide';

interface DragDown {
    /** What the finger can pull on. */
    area: HTMLElement;
    /** What moves with it. */
    moving: HTMLElement;
    /** Fades as `moving` goes down (the dark area behind a sheet). */
    behind?: () => HTMLElement | undefined;
    /** Whether a drag may start on this spot (not on a slider, or a list scrolled part way). */
    mayStart: (target: Element) => boolean;
    /** Pulled far enough, or flicked: close it, from `at` (0 in place, 1 all the way down). */
    close: (at: number) => void;
}

/** Follows a finger pulling a screen or sheet down, and closes it when it's let go far enough. Returns a function that stops listening. */
export function dragDownToClose({ area, moving, behind, mayStart, close }: DragDown): () => void {
    let start: { x: number; y: number; id: number } | undefined;
    let dragging = false;
    let at = 0;
    let last = { y: 0, t: 0 };
    let speed = 0;

    const look = (y: number): void => {
        moving.style.transform = y > 0 ? `translate3d(0, ${y}px, 0)` : '';
        const back = behind?.();
        if (back) back.style.opacity = y > 0 ? String(1 - y / moving.offsetHeight) : '';
    };
    const down = (e: TouchEvent): void => {
        start = undefined;
        if (e.touches.length !== 1 || !mayStart(e.target as Element)) return;
        const t = e.touches[0];
        start = { x: t.clientX, y: t.clientY, id: t.identifier };
        dragging = false;
    };
    const move = (e: TouchEvent): void => {
        if (!start) return;
        const t = Array.from(e.touches).find((x) => x.identifier === start?.id);
        if (!t) return;
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (!dragging) {
            if (dy < -4 || Math.abs(dx) > Math.max(8, dy)) {
                start = undefined;
                return;
            }
            if (dy < 6) return;
            dragging = true;
            // From here, so it doesn't jump by the distance it took to tell this is a drag.
            start.y = t.clientY;
            last = { y: t.clientY, t: e.timeStamp };
            speed = 0;
            // The opening animation holds the element in place; the finger takes over.
            moving.style.animation = 'none';
        }
        if (e.cancelable) e.preventDefault();
        at = Math.max(0, t.clientY - start.y);
        const dt = e.timeStamp - last.t;
        if (dt > 0) speed = 0.6 * ((t.clientY - last.y) / dt) + 0.4 * speed;
        last = { y: t.clientY, t: e.timeStamp };
        look(at);
    };
    const up = (e: TouchEvent): void => {
        if (!start || !dragging) return;
        start = undefined;
        dragging = false;
        const height = moving.offsetHeight || 1;
        const letGo = e.type === 'touchend' && (at > Math.min(160, height * 0.3) || (speed > 0.5 && at > 24));
        if (letGo) close(at / height);
        else springBack(height);
    };
    /** Back up to its place. */
    const springBack = (height: number): void => {
        const from = at / height;
        const back = behind?.();
        const parts: Array<[HTMLElement, Look]> = [[moving, (p) => ({ transform: `translate3d(0, ${height * p}px, 0)` })]];
        if (back) parts.push([back, (p) => ({ opacity: 1 - p })]);
        glide(parts, from, 0, prefersLessMotion() ? 1 : 220, () => look(0));
    };
    area.addEventListener('touchstart', down, { passive: true });
    area.addEventListener('touchmove', move, { passive: false });
    area.addEventListener('touchend', up);
    area.addEventListener('touchcancel', up);
    return () => {
        area.removeEventListener('touchstart', down);
        area.removeEventListener('touchmove', move);
        area.removeEventListener('touchend', up);
        area.removeEventListener('touchcancel', up);
    };
}

/** Whether every scrolling box between the spot and `within` is at its top, so pulling down can't mean scrolling. */
export function atTopOf(target: Element, within: Element): boolean {
    for (let el: Element | null = target; el; el = el.parentElement) {
        if (el.scrollTop > 0) return false;
        if (el === within) return true;
    }
    return true;
}
