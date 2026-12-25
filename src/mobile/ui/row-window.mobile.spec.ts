import { growWindow, windowAround } from './row-window';

describe('the rows of a long list that are on the page', () => {
    it('starts around one row, inside the list', () => {
        expect(windowAround(500, 1000)).toEqual({ first: 460, last: 540 });
        expect(windowAround(3, 1000)).toEqual({ first: 0, last: 43 });
        expect(windowAround(999, 1000)).toEqual({ first: 959, last: 1000 });
        expect(windowAround(-1, 5)).toEqual({ first: 0, last: 5 });
        expect(windowAround(-1, 0)).toEqual({ first: 0, last: 0 });
    });

    it('grows when scrolling gets near its edge, and never shrinks', () => {
        const w = windowAround(500, 1000);
        expect(growWindow(w, 500, 510, 1000)).toBe(w);
        expect(growWindow(w, 520, 530, 1000)).toEqual({ first: 460, last: 570 });
        expect(growWindow(w, 465, 475, 1000)).toEqual({ first: 425, last: 540 });
        expect(growWindow(w, 990, 1000, 1000)).toEqual({ first: 460, last: 1000 });
        const all = { first: 0, last: 1000 };
        expect(growWindow(all, 0, 10, 1000)).toBe(all);
        expect(growWindow(all, 990, 1000, 1000)).toBe(all);
    });
});
