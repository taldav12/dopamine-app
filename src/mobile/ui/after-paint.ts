/** Runs slow work once the screen has shown the answer to a tap, so the tap feels immediate. */
export function afterPaint(work: () => void): void {
    if (document.hidden) {
        work();
        return;
    }
    let done = false;
    const once = (): void => {
        if (done) return;
        done = true;
        work();
    };
    // Frames stop when the app leaves the screen; the timer makes sure the work still happens.
    requestAnimationFrame(() => setTimeout(once));
    setTimeout(once, 200);
}
