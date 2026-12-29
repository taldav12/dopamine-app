import { NgZone } from '@angular/core';
import { glide, Look, prefersLessMotion } from './glide';

let finish: (() => void) | undefined;

/**
 * Slides between a page and the one opened from it, the way Android does: opening moves
 * everything to the left (the new page comes in from the right), going back moves everything to
 * the right again. Call this just before switching pages. A still copy of the page being left
 * slides out while the real new page slides in beside it; the bottom bar and mini player stay put.
 * `arrived` runs once the new page is in place, unless another slide cuts this one short.
 */
export function slidePages(zone: NgZone, direction: 'open' | 'back', arrived?: () => void): void {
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
    // A copied text box is empty: put back what was typed.
    const typed = parts.flatMap((part) => Array.from(part.querySelectorAll('input')));
    copy.querySelectorAll('input').forEach((input, i) => (input.value = typed[i].value));
    // The covers are already loaded: show them in the copy's first frame.
    copy.querySelectorAll('img').forEach((img) => {
        img.loading = 'eager';
        img.decoding = 'sync';
    });
    app.classList.add('is-sliding');
    app.append(copy);
    copyScroll(parts, copy.children);
    // The library's other lists are in the page but hidden; the copy doesn't need them.
    copy.querySelectorAll('.m-layer:not(.is-on)').forEach((layer) => layer.replaceChildren());

    const fade = prefersLessMotion();
    const side = direction === 'open' ? -1 : 1;
    parts.forEach((part) => part.getAnimations().forEach((a) => a.cancel()));
    const width = app.offsetWidth;
    const shift = (x: number) => ({ transform: `translate3d(${x}px, 0, 0)` });
    zone.runOutsideAngular(() => {
        const slide = glide(
            [
                [copy, (p) => (fade ? { opacity: 1 - p } : shift(side * width * p))],
                ...(fade ? [] : parts).map((part): [HTMLElement, Look] => [part, (p) => shift(side * width * (p - 1))]),
            ],
            0,
            1,
            fade ? 180 : 380,
            () => {
                finish?.();
                arrived?.();
            },
        );
        finish = () => {
            finish = undefined;
            slide.stop();
            copy.remove();
            app.classList.remove('is-sliding');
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
