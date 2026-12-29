import { rowHeights } from './text-scale';

describe('row heights', () => {
    it('are the usual ones at the normal text size', () => {
        expect(rowHeights(1)).toEqual({ song: 60, lyric: 84, row: 72, card: 58 });
    });

    it('grow with the text, and never go below the usual ones', () => {
        expect(rowHeights(2)).toEqual({ song: 102, lyric: 148, row: 114, card: 96 });
        expect(rowHeights(0.85)).toEqual(rowHeights(1));
    });
});
