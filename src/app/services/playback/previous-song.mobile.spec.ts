// "Previous" in the phone app, also after the queue started over. Plain TypeScript: no Angular needed.
jest.mock('@angular/core', () => ({ Injectable: () => (): void => undefined }));
jest.mock('../../../environments/environment', () => ({ AppConfig: { mobile: true } }));
// Services the constructor only needs as types.
for (const m of [
    '../track/track.service.base',
    '../media-session/media-session.service',
    './audio-player/audio-player.factory',
    './queue-persister',
    '../play-history/play-history.service',
]) {
    jest.mock(m, () => ({}));
}

import { Subject } from 'rxjs';
import { PlaybackService } from './playback.service';
import { Queue } from './queue';
import { TrackModel } from '../track/track-model';

function song(path: string): TrackModel {
    const t = { path, title: path, durationInMilliseconds: 200_000, increaseSkipCount: (): void => undefined } as unknown as TrackModel & {
        clone(): TrackModel;
    };
    t.clone = () => song(path);
    return t;
}

const logger = { info: (): void => undefined, warn: (): void => undefined, error: (e: Error): void => fail(e) } as never;

describe('Previous in the phone app', () => {
    let service: PlaybackService;
    let player: any;
    let before: string[];
    let upcoming: string[];
    let shuffles: number;
    const names = (tracks: readonly TrackModel[]): string => tracks.map((t) => t.path).join('');
    const playing = (): string | undefined => service.currentTrack?.path;

    beforeEach(() => {
        shuffles = 0;
        player = {
            playbackFinished$: new Subject<void>(),
            playbackFailed$: new Subject<string>(),
            playingPreloadedTrack$: new Subject<TrackModel>(),
            progressSeconds: 0,
            totalSeconds: 200,
            isPaused: false,
            playAsync: async () => undefined,
            stop: () => undefined,
            pause: () => undefined,
            setVolume: () => undefined,
            setPlaybackRate: () => undefined,
            preloadUpcoming: (tracks: TrackModel[]) => (upcoming = tracks.map((t) => t.path)),
            setSongsBefore: (tracks: TrackModel[]) => (before = tracks.map((t) => t.path)),
        };
        const noEvents = {
            playEvent$: new Subject(),
            pauseEvent$: new Subject(),
            previousTrackEvent$: new Subject(),
            nextTrackEvent$: new Subject(),
        };
        (global as any).window = global;
        (global as any).document = { hidden: false, addEventListener: () => undefined };
        service = new PlaybackService(
            { create: () => player } as never,
            { saveSkipCount: () => undefined } as never,
            {} as never,
            {} as never,
            {} as never,
            {
                ...noEvents,
                setMetadataAsync: async () => undefined,
                clearMetadata: () => undefined,
                updatePlaybackState: () => undefined,
            } as never,
            { save: () => undefined } as never,
            {} as never,
            {} as never,
            // Every shuffle starts one song further on, so every pass has another order.
            new Queue({ shuffle: <T>(xs: T[]): T[] => [...xs.slice(++shuffles % 4), ...xs.slice(0, shuffles % 4)] } as never, logger),
            { clamp: (x: number) => x } as never,
            { volume: 1 } as never,
            logger,
            { recordListen: () => undefined } as never,
        );
    });

    afterEach(() => service.stopPlayback());

    const start = async (from: string): Promise<void> => {
        const songs = ['a', 'b', 'c', 'd'].map(song);
        await service.enqueueAndPlayTracksStartingFromGivenTrackAsync(
            songs,
            songs.find((s) => s.path === from)!,
        );
    };

    /** The notification or widget: the player moves by itself and the app follows. */
    const outside = (reason: 'next' | 'previous'): void => {
        const path = reason === 'next' ? upcoming[0] : before[before.length - 1];
        player.lastTransitionReason = reason;
        player.playingPreloadedTrack$.next(service.queuedTracks.find((t) => t.path === path));
    };

    it('restarts the first song of a queue that has not started over', async () => {
        await start('a');
        expect(before).toEqual([]);
        await service.playPreviousAsync();
        expect(playing()).toBe('a');
    });

    it('goes back to the last song after the queue started over', async () => {
        await start('d');
        await service.playNextAsync();
        expect(playing()).toBe('a');
        expect(before.join('')).toBe('abcd');
        expect(service.trackBeforeCurrent?.path).toBe('d');
        await service.playPreviousAsync();
        expect(playing()).toBe('d');
        expect(before.join('')).toBe('abc');
    });

    it('still restarts that first song after 3 seconds', async () => {
        await start('d');
        await service.playNextAsync();
        player.progressSeconds = 3.1;
        await service.playPreviousAsync();
        expect(playing()).toBe('a');
    });

    it('with shuffle, goes back to the song that played before and on to the same songs again', async () => {
        service.forceShuffled();
        await start('b');
        const first = names(service.queuedTracks);
        await service.playNextAsync();
        const second = names(service.queuedTracks);
        expect(second).not.toBe(first);
        await service.playPreviousAsync();
        expect(playing()).toBe('b');
        expect(names(service.queuedTracks)).toBe(first);
        await service.playNextAsync();
        expect(names(service.queuedTracks)).toBe(second);
        expect(playing()).toBe(second[0]);
    });

    it('does the same from the notification and widget', async () => {
        service.forceShuffled();
        await start('b');
        const first = names(service.queuedTracks);
        outside('next');
        const second = names(service.queuedTracks);
        expect(playing()).toBe(second[0]);
        outside('previous');
        expect(playing()).toBe('b');
        expect(names(service.queuedTracks)).toBe(first);
        outside('previous');
        expect(playing()).toBe(first[2]);
        outside('next');
        outside('next');
        expect(playing()).toBe(second[0]);
    });

    it('forgets the last round when another queue starts', async () => {
        await start('d');
        await service.playNextAsync();
        await start('a');
        expect(before).toEqual([]);
        await service.playPreviousAsync();
        expect(playing()).toBe('a');
    });
});
