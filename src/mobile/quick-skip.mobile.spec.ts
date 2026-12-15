// Next/previous from the app's own buttons should move the native player to the song it already
// holds (as the widget does), not stop it and load the file again, which was slower.

const calls: { method: string; options: any }[] = [];
const listeners: Record<string, (e: any) => void> = {};
let skipAnswer = true;

jest.mock('./native', () => ({
    DopamineNative: new Proxy(
        {},
        {
            get: (_target, method: string) => async (options: unknown, fn?: (e: any) => void) => {
                calls.push({ method, options });
                if (method === 'addListener') {
                    listeners[options as string] = fn!;
                    return { remove: async () => undefined };
                }
                if (method === 'playerSkip') return { skipped: skipAnswer };
                return undefined;
            },
        },
    ),
}));

(global as any).AudioContext = class {
    public createAnalyser(): unknown {
        return {};
    }
    public suspend(): Promise<void> {
        return Promise.resolve();
    }
};

import { NativeAudioPlayer } from './native-audio-player';

function track(path: string): any {
    return { path, title: path, artists: '', albumTitle: '', durationInMilliseconds: 1000, love: 0 };
}

async function settle(): Promise<void> {
    for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe('Quick skip from the app', () => {
    beforeEach(() => {
        calls.length = 0;
        skipAnswer = true;
    });

    it('moves to the next song the player holds, without reloading', async () => {
        const player = new NativeAudioPlayer();
        await settle();
        const [a, b, c] = ['a', 'b', 'c'].map(track);
        await player.playAsync(a);
        player.preloadUpcoming([b, c]);
        await settle();
        calls.length = 0;

        const started: string[] = [];
        player.playingPreloadedTrack$.subscribe((t) => started.push(t.path));
        const done = player.skipToNeighbourAsync(b, 'next');
        await settle();
        listeners['playerTransitioned']({ path: 'b', reason: 'next', at: Date.now() });

        expect(await done).toBe(true);
        expect(started).toEqual(['b']);
        expect(calls.map((x) => x.method)).toEqual(['playerSkip']);
        expect(calls[0].options).toEqual({ path: 'b', direction: 'next' });
        player.stop();
    });

    it('goes back to the song played before', async () => {
        const player = new NativeAudioPlayer();
        await settle();
        const [a, b] = ['a', 'b'].map(track);
        await player.playAsync(a);
        player.preloadUpcoming([b]);
        await settle();
        listeners['playerTransitioned']({ path: 'b', reason: 'auto', at: Date.now() });
        calls.length = 0;

        const done = player.skipToNeighbourAsync(a, 'previous');
        await settle();
        listeners['playerTransitioned']({ path: 'a', reason: 'previous', at: Date.now() });

        expect(await done).toBe(true);
        expect(calls[0]).toEqual({ method: 'playerSkip', options: { path: 'a', direction: 'previous' } });
        player.stop();
    });

    it('leaves the song to the app when the player does not hold it next', async () => {
        const player = new NativeAudioPlayer();
        await settle();
        const [a, b, c] = ['a', 'b', 'c'].map(track);
        await player.playAsync(a);
        player.preloadUpcoming([b, c]);
        await settle();
        calls.length = 0;

        expect(await player.skipToNeighbourAsync(c, 'next')).toBe(false);
        expect(calls).toEqual([]);

        skipAnswer = false;
        expect(await player.skipToNeighbourAsync(b, 'next')).toBe(false);
        player.stop();
    });
});
