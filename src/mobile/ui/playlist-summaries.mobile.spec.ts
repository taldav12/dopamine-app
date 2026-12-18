import { freshSummary, parsePlaylistSummaries, prunePlaylistSummaries } from './playlist-summaries';

describe('playlist summaries', () => {
    const saved = { '/a.m3u': { mtime: 5, count: 12, covers: ['/s1', '/s2'] } };
    const tracks = new Map([
        ['/s1', 'one'],
        ['/s2', 'two'],
    ]);

    it('uses the saved summary while the playlist file is unchanged', () => {
        expect(freshSummary(saved, '/a.m3u', 5, tracks)).toEqual({ count: 12, covers: ['one', 'two'] });
    });

    it('reads the playlist again once its file changed', () => {
        expect(freshSummary(saved, '/a.m3u', 6, tracks)).toBeUndefined();
    });

    it('reads the playlist again when a cover song left the library', () => {
        expect(freshSummary(saved, '/a.m3u', 5, new Map([['/s1', 'one']]))).toBeUndefined();
    });

    it('has nothing for a playlist never read', () => {
        expect(freshSummary(saved, '/b.m3u', 5, tracks)).toBeUndefined();
    });

    it('parses what it saved and ignores junk', () => {
        expect(parsePlaylistSummaries(JSON.stringify(saved))).toEqual(saved);
        expect(parsePlaylistSummaries('not json')).toEqual({});
        expect(parsePlaylistSummaries(undefined)).toEqual({});
        expect(parsePlaylistSummaries('{"/x": {"mtime": "no"}}')).toEqual({});
    });

    it('drops deleted playlists', () => {
        expect(prunePlaylistSummaries(saved, ['/b.m3u'])).toEqual({});
        expect(prunePlaylistSummaries(saved, ['/a.m3u'])).toEqual(saved);
    });
});
