import { SaveWhenQuiet } from './save-when-quiet';

interface Song {
    path: string;
    love: number;
}

describe('SaveWhenQuiet', () => {
    let saved: string[];
    let saver: SaveWhenQuiet<Song, number>;
    const tap = (s: Song): void => {
        saver.willChange(s);
        s.love = s.love === 1 ? 0 : 1;
    };

    beforeEach(() => {
        jest.useFakeTimers();
        saved = [];
        saver = new SaveWhenQuiet(
            (s) => s.path,
            (s) => s.love,
            (s) => saved.push(`${s.path} ${s.love}`),
            700,
        );
    });

    afterEach(() => jest.useRealTimers());

    it('saves once, after the last of many quick taps', () => {
        const song = { path: 'a', love: 0 };
        for (let i = 0; i < 9; i++) {
            tap(song);
            jest.advanceTimersByTime(200);
        }
        expect(saved).toEqual([]);
        jest.advanceTimersByTime(700);
        expect(saved).toEqual(['a 1']);
    });

    it('saves nothing when the taps end where they started', () => {
        const song = { path: 'a', love: 1 };
        tap(song);
        tap(song);
        jest.advanceTimersByTime(700);
        expect(saved).toEqual([]);
    });

    it('keeps songs apart, and saves both', () => {
        tap({ path: 'a', love: 0 });
        tap({ path: 'b', love: 1 });
        jest.advanceTimersByTime(700);
        expect(saved).toEqual(['a 1', 'b 0']);
    });

    it('saves right away when asked, and only once', () => {
        tap({ path: 'a', love: 0 });
        saver.flush();
        expect(saved).toEqual(['a 1']);
        jest.advanceTimersByTime(2000);
        expect(saved).toEqual(['a 1']);
    });

    it('leaves out a song that was saved another way', () => {
        const song = { path: 'a', love: 0 };
        tap(song);
        saver.forget(song);
        jest.advanceTimersByTime(700);
        expect(saved).toEqual([]);
    });
});
