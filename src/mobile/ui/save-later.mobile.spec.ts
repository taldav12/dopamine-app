import { SaveLater } from './save-later';

interface Song {
    path: string;
    love: number;
}

describe('SaveLater', () => {
    let saved: string[];
    let saver: SaveLater<Song, number>;
    const tap = (s: Song): void => {
        saver.willChange(s);
        s.love = s.love === 1 ? 0 : 1;
    };

    beforeEach(() => {
        saved = [];
        saver = new SaveLater(
            (s) => s.path,
            (s) => s.love,
            (s) => saved.push(`${s.path} ${s.love}`),
        );
    });

    it('saves nothing until asked, then once for many taps', () => {
        const song = { path: 'a', love: 0 };
        for (let i = 0; i < 9; i++) tap(song);
        expect(saved).toEqual([]);
        expect(saver.isWaiting).toBe(true);
        saver.flush();
        saver.flush();
        expect(saved).toEqual(['a 1']);
        expect(saver.isWaiting).toBe(false);
    });

    it('saves nothing when the taps end where they started', () => {
        const song = { path: 'a', love: 1 };
        tap(song);
        tap(song);
        saver.flush();
        expect(saved).toEqual([]);
    });

    it('keeps songs apart, and saves both', () => {
        tap({ path: 'a', love: 0 });
        tap({ path: 'b', love: 1 });
        saver.flush();
        expect(saved).toEqual(['a 1', 'b 0']);
    });

    it('leaves out a song that was saved another way', () => {
        const song = { path: 'a', love: 0 };
        tap(song);
        saver.forget(song);
        saver.flush();
        expect(saved).toEqual([]);
    });
});
