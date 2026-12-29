// The phone app passes over songs that can't be played. Plain TypeScript: no Angular needed.
jest.mock('@angular/core', () => ({ Injectable: () => (): void => undefined }));
jest.mock('../../../environments/environment', () => ({ AppConfig: { mobile: true } }));
// Services the constructor only needs as types.
for (const m of ['../track/track.service.base', '../media-session/media-session.service', './audio-player/audio-player.factory', './queue-persister', '../play-history/play-history.service']) {
    jest.mock(m, () => ({}));
}

import { Subject } from 'rxjs';
import { PlaybackService } from './playback.service';
import { Queue } from './queue';
import { TrackModel } from '../track/track-model';

function song(path: string): TrackModel {
    const t = { path, title: path, durationInMilliseconds: 200_000, increaseSkipCount: jest.fn() } as unknown as TrackModel & {
        clone(): TrackModel;
    };
    t.clone = () => song(path);
    return t;
}

const logger = { info: (): void => undefined, warn: (): void => undefined, error: (e: Error): void => fail(e) } as never;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
/** Waits for it to come true (a slow machine can take long over it), then for anything that would wrongly follow. */
async function until(done: () => boolean): Promise<void> {
    for (const start = Date.now(); !done() && Date.now() - start < 4000; ) await settle();
    await settle();
}

describe('Songs that cannot be played', () => {
    let broken: string[];
    let played: string[];
    let skipped: string[];
    let listens: string[];
    let dialogs: number;
    let service: PlaybackService;
    let player: any;

    beforeEach(() => {
        broken = [];
        played = [];
        skipped = [];
        listens = [];
        dialogs = 0;
        const failed = new Subject<string>();
        player = {
            playbackFinished$: new Subject<void>(),
            playbackFailed$: failed,
            playingPreloadedTrack$: new Subject<TrackModel>(),
            progressSeconds: 0,
            totalSeconds: 200,
            isPaused: false,
            playAsync: async (t: TrackModel) => {
                played.push(t.path);
                // As on the phone, this can come before the app has settled on the song.
                if (broken.includes(t.path)) failed.next(t.path);
            },
            stop: () => undefined,
            pause: () => undefined,
            setVolume: () => undefined,
            setPlaybackRate: () => undefined,
            preloadUpcoming: () => undefined,
        };
        const noEvents = { playEvent$: new Subject(), pauseEvent$: new Subject(), previousTrackEvent$: new Subject(), nextTrackEvent$: new Subject() };
        (global as any).window = global;
        (global as any).document = { hidden: false, addEventListener: () => undefined };
        service = new PlaybackService(
            { create: () => player } as never,
            { saveSkipCount: () => undefined } as never,
            {} as never,
            {} as never,
            { cannotPlayAudioFileAsync: async () => void dialogs++ } as never,
            { ...noEvents, setMetadataAsync: async () => undefined, clearMetadata: () => undefined, updatePlaybackState: () => undefined } as never,
            { save: () => undefined } as never,
            { getFileExtension: () => '.mp3' } as never,
            {} as never,
            new Queue({ shuffle: <T>(xs: T[]): T[] => [...xs] } as never, logger),
            { clamp: (x: number) => x } as never,
            { volume: 1 } as never,
            logger,
            { recordListen: (t: TrackModel) => listens.push(t.path) } as never,
        );
        service.trackSkipped$.subscribe((t) => skipped.push(t.path));
    });

    afterEach(() => service.stopPlayback());

    it('goes on to the next song that works, and leaves the broken ones out of the stats', async () => {
        broken = ['b', 'c'];
        await service.enqueueAndPlayTracksAsync(['b', 'c', 'd'].map(song));
        await until(() => service.currentTrack?.path === 'd' && skipped.length === 2);
        expect(service.currentTrack?.path).toBe('d');
        expect(service.isPlaying).toBe(true);
        expect(skipped).toEqual(['b', 'c']);
        expect(listens).toEqual([]);
        expect(dialogs).toBe(0);
    });

    it('stops with a message when the only song is broken', async () => {
        broken = ['a'];
        await service.enqueueAndPlayTracksAsync([song('a')]);
        await until(() => dialogs > 0);
        expect(service.isPlaying).toBe(false);
        expect(played).toEqual(['a']);
        expect(skipped).toEqual([]);
        expect(dialogs).toBe(1);
    });

    it('stops after ten in a row instead of going round for ever', async () => {
        broken = Array.from({ length: 30 }, (_, i) => `x${i}`);
        await service.enqueueAndPlayTracksAsync(broken.map(song));
        await until(() => dialogs > 0);
        expect(service.isPlaying).toBe(false);
        expect(played.length).toBe(10);
        expect(dialogs).toBe(1);
    });

    it('follows the player when it passed over a song by itself', async () => {
        await service.enqueueAndPlayTracksAsync(['a', 'b'].map(song));
        player.lastTransitionReason = 'error';
        player.playingPreloadedTrack$.next(service.queuedTracks[1]);
        expect(service.currentTrack?.path).toBe('b');
        expect(skipped).toEqual(['a']);
        expect(listens).toEqual([]);
    });

    it('ignores a failure of a song that is no longer the current one', async () => {
        await service.enqueueAndPlayTracksAsync(['a', 'b'].map(song));
        player.playbackFailed$.next('gone');
        await settle();
        expect(service.currentTrack?.path).toBe('a');
        expect(dialogs).toBe(0);
    });
});
