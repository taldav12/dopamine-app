import { NgZone } from '@angular/core';
import { prefersLessMotion, tween } from './tween';

let finish: (() => void) | undefined;

/**
 * Slides between a page and the one opened from it, the way Android does: opening moves
 * everything to the left (the new page comes in from the right), going back moves everything to
 * the right again. Call this just before switching pages. A still copy of the page being left
 * slides out while the real new page slides in beside it; the bottom bar and mini player stay put.
 */
export function slidePages(zone: NgZone, direction: 'open' | 'back'): void {
    // Pages switched quickly one after another: the earlier slide ends at once.
    finish?.();
    const app = document.querySelector<HTMLElement>('.m-app');
    const parts = app ? Array.from(app.querySelectorAll<HTMLElement>(':scope > .m-header, :scope > .m-main')) : [];
    if (!app || parts.length === 0) return;

    // The app's own element carries the cover's color behind the page, so its copy does too.
    const copy = app.cloneNode(false) as HTMLElement;
    copy.classList.add('m-page-leaving');
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    parts.forEach((part) => copy.append(part.cloneNode(true)));
    app.append(copy);
    copyScroll(parts, copy.children);

    const fade = prefersLessMotion();
    const side = direction === 'open' ? -1 : 1;
    parts.forEach((part) => part.getAnimations().forEach((a) => a.cancel()));
    const place = (p: number): void => {
        if (fade) {
            copy.style.opacity = `${1 - p}`;
            return;
        }
        copy.style.transform = `translate3d(${side * 100 * p}%, 0, 0)`;
        parts.forEach((part) => (part.style.transform = `translate3d(${side * 100 * (p - 1)}%, 0, 0)`));
    };
    zone.runOutsideAngular(() => {
        const stop = tween(fade ? 180 : 320, place, () => finish?.());
        finish = () => {
            finish = undefined;
            stop();
            copy.remove();
            parts.forEach((part) => (part.style.transform = ''));
        };
    });
}

/** Copied elements start scrolled to the top: put each where the original is. */
function copyScroll(from: ArrayLike<Element>, to: ArrayLike<Element>): void {
    for (let i = 0; i < from.length; i++) {
        if (from[i].scrollTop) to[i].scrollTop = from[i].scrollTop;
        if (from[i].scrollLeft) to[i].scrollLeft = from[i].scrollLeft;
        copyScroll(from[i].children, to[i].children);
    }
}
