// The queue saved and read back. Plain TypeScript: the Angular decorators aren't needed.
jest.mock('@angular/core', () => ({ Injectable: () => (): void => undefined }));
jest.mock('../track/track-model-factory', () => ({ TrackModelFactory: class {} }));

import { Queue } from './queue';
import { QueuePersister } from './queue-persister';
import { TrackModel } from '../track/track-model';
import { QueuedTrack } from '../../data/entities/queued-track';

function song(path: string): TrackModel {
    const t = { path } as unknown as TrackModel & { clone(): TrackModel };
    t.clone = () => song(path);
    return t;
}

const logger = { info: (): void => undefined, error: (e: Error): void => fail(e) } as never;
const shuffler = { shuffle: <T>(xs: T[]): T[] => [...xs].reverse() } as never;

describe('QueuePersister', () => {
    let saved: QueuedTrack[];
    let library: string[];

    const persister = (): QueuePersister =>
        new QueuePersister(
            { saveQueuedTracks: (t: QueuedTrack[]) => (saved = t), getSavedQueuedTracks: () => saved } as never,
            // The database gives the songs in its own order, each once.
            { getTracksForPaths: (paths: string[]) => library.filter((p) => paths.includes(p)).map((path) => ({ path })) } as never,
            { createFromTrack: (t: { path: string }) => song(t.path) } as never,
            { albumKeyIndex: '' } as never,
            logger,
        );

    /** Saves the queue, and reads it back into a new one. */
    const restart = (queue: Queue, playing?: TrackModel, seconds: number = 0): { queue: Queue; playing?: TrackModel; seconds: number } => {
        persister().save(queue, playing, seconds);
        const info = persister().restore();
        const restored = new Queue(shuffler, logger);
        restored.restoreTracks(info.tracks, info.playbackOrder);
        return { queue: restored, playing: info.playingTrack, seconds: info.progressSeconds };
    };

    const order = (q: Queue): string[] => q.tracksInPlaybackOrder.map((t) => t.path);

    beforeEach(() => (library = ['c', 'a', 'd', 'b']));

    it('keeps the playing order, the song and its position', () => {
        const queue = new Queue(shuffler, logger);
        queue.setTracks(['a', 'b', 'c', 'd'].map(song), true);
        const after = restart(queue, queue.tracks[1], 42);
        expect(order(after.queue)).toEqual(['d', 'c', 'b', 'a']);
        expect(after.playing).toBe(after.queue.tracks[1]);
        expect(after.playing?.path).toBe('b');
        expect(after.seconds).toBe(42);
    });

    it('goes back to the original order when shuffle is switched off after a restart', () => {
        const queue = new Queue(shuffler, logger);
        queue.setTracks(['a', 'b', 'c', 'd'].map(song), true);
        const after = restart(queue).queue;
        after.unShuffle();
        expect(order(after)).toEqual(['a', 'b', 'c', 'd']);
    });

    it('leaves out songs that are gone, without repeating the first one', () => {
        const queue = new Queue(shuffler, logger);
        queue.setTracks(['a', 'b', 'c', 'd'].map(song), false);
        library = ['c', 'a', 'd'];
        expect(order(restart(queue).queue)).toEqual(['a', 'c', 'd']);
    });

    it('keeps a song that is in the queue twice, and knows which one is playing', () => {
        const queue = new Queue(shuffler, logger);
        queue.setTracks(['a', 'b', 'c'].map(song), false);
        queue.insertTracksAfter(queue.tracks[1], [song('a')]);
        expect(order(queue)).toEqual(['a', 'b', 'a', 'c']);
        const after = restart(queue, queue.tracks[3]);
        expect(order(after.queue)).toEqual(['a', 'b', 'a', 'c']);
        expect(after.queue.getPlaybackOrderIndex(after.playing!)).toBe(2);
    });
});

describe('Queue: songs in playback order', () => {
    it('is the same list until the queue changes', () => {
        const queue = new Queue(shuffler, logger);
        queue.setTracks(['a', 'b', 'c'].map(song), false);
        const list = queue.tracksInPlaybackOrder;
        expect(queue.tracksInPlaybackOrder).toBe(list);

        const changes: Array<[() => void, string]> = [
            [() => queue.addTracks([song('d')]), 'abcd'],
            [() => queue.insertTracksAfter(queue.tracks[0], [song('e')]), 'aebcd'],
            [() => queue.moveTrackInPlaybackOrder(0, 4), 'ebcda'],
            [() => queue.removeTracks([queue.tracks[1]]), 'ecda'],
            [() => queue.putBack(song('b'), { trackIndex: 1, playbackOrderIndex: 1 }), 'ebcda'],
            [() => queue.unShuffle(), 'abcde'],
            [() => queue.shuffle(), 'edcba'],
            [() => queue.setPlaybackOrder([...queue.tracksInPlaybackOrder].reverse()), 'abcde'],
            [() => queue.restoreTracks([song('x'), song('y')], [1, 0]), 'yx'],
            [() => queue.setTracks([song('z')], false), 'z'],
        ];
        for (const [change, expected] of changes) {
            change();
            expect(order(queue)).toBe(expected);
        }
        function order(q: Queue): string {
            return q.tracksInPlaybackOrder.map((t) => t.path).join('');
        }
    });
});
