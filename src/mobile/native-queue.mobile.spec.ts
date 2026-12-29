// The phone's native player gets a long list of upcoming songs so skipping keeps working while
// Android has the app asleep. These check the queue helpers behind that list, and that the app
// only sends the new songs at the end when the queue moves on.

const calls: { method: string; options: any }[] = [];
const listeners: Record<string, (e: any) => void> = {};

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
                return undefined;
            },
        },
    ),
}));

// Plain TypeScript tests: the Angular decorator on Queue isn't needed here.
jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));

(global as any).AudioContext = class {
    public createAnalyser(): unknown {
        return {};
    }
    public suspend(): Promise<void> {
        return Promise.resolve();
    }
};
(global as any).performance = (global as any).performance ?? { now: () => Date.now() };

import { Queue } from '../app/services/playback/queue';
import { NativeAudioPlayer } from './native-audio-player';

const zone: any = { run: (f: () => unknown) => f(), runOutsideAngular: (f: () => unknown) => f() };
(global as any).document = { hidden: false };

function track(path: string, love: number = 0): any {
    return {
        path,
        title: path,
        artists: '',
        albumTitle: '',
        durationInMilliseconds: 1000,
        love,
        clone: function () {
            return this;
        },
    };
}

const shuffler = { shuffle: <T>(a: T[]): T[] => a.reverse() };
const logger = { info: () => undefined };

describe('Queue helpers', () => {
    it('lists the songs after one in playback order', () => {
        const q = new Queue(shuffler as any, logger as any);
        const tracks = ['a', 'b', 'c', 'd'].map((p) => track(p));
        q.setTracks(tracks, false);
        expect(q.getTracksAfter(tracks[1], 10).map((t) => t.path)).toEqual(['c', 'd']);
        expect(q.getTracksAfter(tracks[0], 2).map((t) => t.path)).toEqual(['b', 'c']);
        expect(q.getTracksAfter(tracks[3], 10)).toEqual([]);
    });

    it('takes a planned order and refuses one that is not the queue', () => {
        const q = new Queue(shuffler as any, logger as any);
        const tracks = ['a', 'b', 'c'].map((p) => track(p));
        q.setTracks(tracks, false);
        expect(q.setPlaybackOrder([tracks[2], tracks[0], tracks[1]])).toBe(true);
        expect(q.tracksInPlaybackOrder.map((t) => t.path)).toEqual(['c', 'a', 'b']);
        expect(q.setPlaybackOrder([tracks[0], tracks[0], tracks[1]])).toBe(false);
        expect(q.setPlaybackOrder([tracks[0], track('x'), tracks[1]])).toBe(false);
        expect(q.tracksInPlaybackOrder.map((t) => t.path)).toEqual(['c', 'a', 'b']);
    });

    it('shuffles a copy without changing the queue', () => {
        const q = new Queue(shuffler as any, logger as any);
        const tracks = ['a', 'b', 'c'].map((p) => track(p));
        q.setTracks(tracks, false);
        expect(q.getShuffledTracks().map((t) => t.path)).toEqual(['c', 'b', 'a']);
        expect(q.tracksInPlaybackOrder.map((t) => t.path)).toEqual(['a', 'b', 'c']);
    });
});

describe('NativeAudioPlayer upcoming songs', () => {
    const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
    const setNextCalls = (): any[] => calls.filter((c) => c.method === 'playerSetNext').map((c) => c.options);

    let player: NativeAudioPlayer;

    beforeEach(() => {
        calls.length = 0;
        player = new NativeAudioPlayer(zone);
    });

    afterEach(() => player.stop());

    it('after a song starts, only ever sends the songs it has not sent yet', async () => {
        const songs = ['a', 'b', 'c', 'd', 'e'].map((p) => track(p));
        await player.playAsync(songs[0]);
        player.preloadUpcoming(songs.slice(1, 4));
        await settle();
        player.preloadUpcoming(songs.slice(1, 5));
        await settle();
        player.preloadUpcoming(songs.slice(1, 5));
        await settle();

        const sent = setNextCalls();
        expect(sent.length).toBe(2);
        // Just after loading a song the player holds only that song, so adding is enough.
        expect(sent[0].append).toBe(true);
        expect(sent[0].tracks.map((t: any) => t.path)).toEqual(['b', 'c', 'd']);
        expect(sent[1].append).toBe(true);
        expect(sent[1].tracks.map((t: any) => t.path)).toEqual(['e']);
    });

    it('sends the whole list again when the queue order changed', async () => {
        const songs = ['a', 'b', 'c', 'd'].map((p) => track(p));
        await player.playAsync(songs[0]);
        player.preloadUpcoming([songs[1], songs[2], songs[3]]);
        await settle();
        player.preloadUpcoming([songs[3], songs[1], songs[2]]);
        await settle();

        const sent = setNextCalls();
        expect(sent.length).toBe(2);
        expect(sent[1].append).toBeFalsy();
        expect(sent[1].afterPath).toBe('a');
    });

    it('sends the whole list again when a song became a favorite', async () => {
        await player.playAsync(track('a'));
        player.preloadUpcoming([track('b'), track('c')]);
        await settle();
        player.preloadUpcoming([track('b', 1), track('c'), track('d')]);
        await settle();

        const sent = setNextCalls();
        expect(sent.length).toBe(2);
        expect(sent[1].append).toBeFalsy();
        expect(sent[1].tracks[0].loved).toBe(true);
    });
});

describe('NativeAudioPlayer songs before the current one', () => {
    const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
    const sent = (): any[] => calls.filter((c) => c.method === 'playerSetPrevious').map((c) => c.options);
    const paths = (tracks: any[]): string[] => tracks.map((t) => t.path);
    const songs = ['a', 'b', 'c', 'd', 'e'].map((p) => track(p));

    let player: NativeAudioPlayer;

    beforeEach(async () => {
        calls.length = 0;
        player = new NativeAudioPlayer(zone);
        await settle();
        await player.playAsync(songs[2]);
        player.preloadUpcoming(songs.slice(3));
        player.setSongsBefore(songs.slice(0, 2));
        await settle();
    });

    afterEach(() => player.stop());

    it('gives the player the songs before a song the app just loaded', () => {
        expect(sent().length).toBe(1);
        expect(paths(sent()[0].tracks)).toEqual(['a', 'b']);
        expect(sent()[0].beforePath).toBe('c');
    });

    it('sends nothing while the player moves through the queue by itself', async () => {
        listeners['playerTransitioned']({ path: 'd', at: 1, reason: 'next' });
        player.setSongsBefore(songs.slice(0, 3));
        listeners['playerTransitioned']({ path: 'c', at: 2, reason: 'previous' });
        player.setSongsBefore(songs.slice(0, 2));
        await settle();
        expect(sent().length).toBe(1);
    });

    it('follows "previous" to a song that was not played before', () => {
        const started: string[] = [];
        player.playingPreloadedTrack$.subscribe((t) => started.push(t.path));
        listeners['playerTransitioned']({ path: 'b', at: 1, reason: 'previous' });
        listeners['playerTransitioned']({ path: 'a', at: 2, reason: 'previous' });
        expect(started).toEqual(['b', 'a']);
    });

    it('sends the songs again when the queue before the current song changed', async () => {
        player.setSongsBefore([songs[1], songs[0]]);
        player.setSongsBefore([]);
        await settle();
        expect(sent().map((o) => paths(o.tracks))).toEqual([['a', 'b'], ['b', 'a'], []]);
    });

    it('ignores where the song before stopped, so pressing previous twice goes back', async () => {
        const long = { ...track('long'), durationInMilliseconds: 200000 };
        await player.playAsync(long);
        listeners['playerState']({ isPlaying: false, playWhenReady: true, positionMs: 100000, at: 1 });
        expect(player.progressSeconds).toBeLessThan(0.5);
        listeners['playerState']({ isPlaying: true, playWhenReady: true, positionMs: 20, at: 2 });
        expect(player.progressSeconds).toBeLessThan(0.5);
    });
});

describe('NativeAudioPlayer pauses from outside the app', () => {
    it('passes on when the player paused and resumed, with the times it reported', async () => {
        const player = new NativeAudioPlayer(zone);
        await new Promise((r) => setTimeout(r, 0));
        const seen: any[] = [];
        player.playingChanged$.subscribe((e) => seen.push(e));
        await player.playAsync(track('a'));

        // Paused on the lock screen at 10:00:30, reported once the app wakes.
        listeners['playerState']({ isPlaying: false, playWhenReady: false, positionMs: 30_000, at: 1_000 });
        expect(player.isPaused).toBe(true);
        // A call holds the music up: not playing, but not paused either.
        listeners['playerState']({ isPlaying: true, playWhenReady: true, positionMs: 30_000, at: 2_000 });
        listeners['playerState']({ isPlaying: false, playWhenReady: true, positionMs: 40_000, at: 3_000 });
        expect(player.isPaused).toBe(false);

        expect(seen).toEqual([
            { isPlaying: false, playWhenReady: false, at: 1_000 },
            { isPlaying: true, playWhenReady: true, at: 2_000 },
            { isPlaying: false, playWhenReady: true, at: 3_000 },
        ]);
        player.stop();
    });
});

describe('NativeAudioPlayer crossfade', () => {
    const songs = ['a', 'b', 'c', 'd'].map((p) => track(p));
    let player: NativeAudioPlayer;

    beforeEach(async () => {
        player = new NativeAudioPlayer(zone);
        await new Promise((r) => setTimeout(r, 0));
        await player.playAsync(songs[0]);
        player.preloadUpcoming(songs.slice(1));
    });

    afterEach(() => player.stop());

    it('knows how long the song before is still heard', () => {
        listeners['playerTransitioned']({ path: 'b', at: Date.now(), reason: 'auto', blendMs: 5000 });
        expect(player.blendMs).toBeGreaterThan(4500);
        expect(player.blendMs).toBeLessThanOrEqual(5000);
    });

    it('has nothing to fade after a skip, or for a song the app starts itself', async () => {
        listeners['playerTransitioned']({ path: 'b', at: Date.now(), reason: 'auto', blendMs: 5000 });
        listeners['playerTransitioned']({ path: 'c', at: Date.now(), reason: 'next', blendMs: 0 });
        expect(player.blendMs).toBe(0);
        listeners['playerTransitioned']({ path: 'd', at: Date.now(), reason: 'auto', blendMs: 5000 });
        await player.playAsync(songs[0]);
        expect(player.blendMs).toBe(0);
    });

    it('has nothing left to fade when the news comes after the blend', () => {
        listeners['playerTransitioned']({ path: 'b', at: Date.now() - 60000, reason: 'auto', blendMs: 5000 });
        expect(player.blendMs).toBe(0);
    });
});
