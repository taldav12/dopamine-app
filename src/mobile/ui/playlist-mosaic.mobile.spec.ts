import { mosaicTracks } from './playlist-mosaic';
import { TrackModel } from '../../app/services/track/track-model';

const t = (path: string, albumKey: string): TrackModel => ({ path, albumKey }) as unknown as TrackModel;

describe('mosaicTracks', () => {
    it('takes the first four different albums in order', () => {
        const picked = mosaicTracks([t('1', 'a'), t('2', 'a'), t('3', 'b'), t('4', 'c'), t('5', 'b'), t('6', 'd'), t('7', 'e')]);
        expect(picked.map((x) => x.path)).toEqual(['1', '3', '4', '6']);
    });

    it('returns fewer when the playlist has fewer albums', () => {
        expect(mosaicTracks([t('1', 'a'), t('2', 'a')]).length).toBe(1);
        expect(mosaicTracks([])).toEqual([]);
    });
});
