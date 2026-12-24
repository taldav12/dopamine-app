// The queue is an Angular service; the decorator isn't needed to test it.
jest.mock('@angular/core', () => ({ Injectable: () => (): void => undefined }));

import { Queue } from './queue';
import { TrackModel } from '../track/track-model';

// Just enough of a song for the queue: it only compares and clones them.
function song(path: string): TrackModel {
    const t = { path } as unknown as TrackModel & { clone(): TrackModel };
    t.clone = () => song(path);
    return t;
}

function queueOf(paths: string[], order?: number[]): Queue {
    const shuffler = { shuffle: <T>(xs: T[]): T[] => xs };
    const logger = { info: (): void => undefined };
    const q = new Queue(shuffler as never, logger as never);
    q.setTracks(paths.map(song), false);
    if (order) q.restoreTracks(q.tracks, order);
    return q;
}

const order = (q: Queue): string[] => q.tracksInPlaybackOrder.map((t) => t.path);

describe('Queue: play next', () => {
    it('puts songs right after the playing one, in their own order', () => {
        const q = queueOf(['a', 'b', 'c', 'd']);
        q.insertTracksAfter(q.tracks[1], [song('x'), song('y')]);
        expect(order(q)).toEqual(['a', 'b', 'x', 'y', 'c', 'd']);
    });

    it('follows the playback order when shuffled', () => {
        const q = queueOf(['a', 'b', 'c', 'd'], [2, 0, 3, 1]);
        q.insertTracksAfter(q.tracks[0], [song('x')]);
        expect(order(q)).toEqual(['c', 'a', 'x', 'd', 'b']);
        expect(q.getNextTrack(q.tracks[0], false)?.path).toBe('x');
    });

    it('goes at the end when the playing song is the last one', () => {
        const q = queueOf(['a', 'b']);
        q.insertTracksAfter(q.tracks[1], [song('x')]);
        expect(order(q)).toEqual(['a', 'b', 'x']);
    });

    it('goes first when nothing in the queue is playing', () => {
        const q = queueOf(['a', 'b']);
        q.insertTracksAfter(undefined, [song('x')]);
        expect(order(q)).toEqual(['x', 'a', 'b']);
    });

    it('can add a song that is already in the queue', () => {
        const q = queueOf(['a', 'b', 'c']);
        q.insertTracksAfter(q.tracks[0], [song('c')]);
        expect(order(q)).toEqual(['a', 'c', 'b', 'c']);
    });
});

describe('Queue: undoing a removal', () => {
    it('puts the song back in the same place, shuffled or not', () => {
        for (const playbackOrder of [
            [0, 1, 2, 3],
            [2, 0, 3, 1],
        ]) {
            for (let i = 0; i < 4; i++) {
                const q = queueOf(['a', 'b', 'c', 'd'], [...playbackOrder]);
                const before = order(q);
                const removed = q.tracks[i];
                const place = q.getPlaceOf(removed);
                q.removeTracks([removed]);
                expect(order(q)).not.toContain(removed.path);
                q.putBack(removed, place);
                expect(order(q)).toEqual(before);
                expect(q.tracks.map((t) => t.path)).toEqual(['a', 'b', 'c', 'd']);
            }
        }
    });

    it('still works when the queue has become shorter', () => {
        const q = queueOf(['a', 'b', 'c', 'd']);
        const last = q.tracks[3];
        const place = q.getPlaceOf(last);
        q.removeTracks([last, q.tracks[2], q.tracks[1]]);
        q.putBack(last, place);
        expect(order(q)).toEqual(['a', 'd']);
    });

    it('ignores a song that was never in the queue, or is in it already', () => {
        const q = queueOf(['a', 'b']);
        q.putBack(song('x'), q.getPlaceOf(song('x')));
        q.putBack(q.tracks[0], { trackIndex: 1, playbackOrderIndex: 1 });
        expect(order(q)).toEqual(['a', 'b']);
    });
});
