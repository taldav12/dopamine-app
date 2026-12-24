import { NgZone } from '@angular/core';
import { prefersLessMotion, tween } from './tween';

/**
 * Closing a page the way its arrow points: call this just before switching to the page underneath.
 * A still copy of the open page is laid over the app and slides out to the left, showing the page
 * underneath. The bottom bar and mini player stay in place above it.
 */
export function slidePageAway(zone: NgZone): void {
    const app = document.querySelector<HTMLElement>('.m-app');
    const parts = app?.querySelectorAll<HTMLElement>(':scope > .m-header, :scope > .m-main');
    if (!app || !parts?.length) return;

    // The app's own element carries the cover's color behind the page, so its copy does too.
    const copy = app.cloneNode(false) as HTMLElement;
    copy.classList.add('m-page-away');
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    parts.forEach((part) => copy.append(part.cloneNode(true)));
    // Pages closed quickly one after another: the later one is under the one still leaving.
    app.insertBefore(copy, app.querySelector(':scope > .m-page-away'));
    copyScroll(parts, copy.children);

    const fade = prefersLessMotion();
    zone.runOutsideAngular(() =>
        tween(
            fade ? 180 : 340,
            (p) => {
                if (fade) copy.style.opacity = `${1 - p}`;
                else copy.style.transform = `translate3d(${-100 * p}%, 0, 0)`;
            },
            () => copy.remove(),
        ),
    );
}

/** Copied elements start scrolled to the top: put each where the original is. */
function copyScroll(from: ArrayLike<Element>, to: ArrayLike<Element>): void {
    for (let i = 0; i < from.length; i++) {
        if (from[i].scrollTop) to[i].scrollTop = from[i].scrollTop;
        if (from[i].scrollLeft) to[i].scrollLeft = from[i].scrollLeft;
        copyScroll(from[i].children, to[i].children);
    }
}
