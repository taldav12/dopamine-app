jest.mock('@angular/core', () => ({ Injectable: () => (c: unknown) => c }));
// Only the classes under test are loaded; their collaborators are stubbed below.
for (const m of [
    '../../services/indexing/embedded-album-artwork-getter',
    '../../services/indexing/external-album-artwork-getter',
    '../../services/indexing/online-album-artwork-getter',
    '../../services/lyrics/embedded-lyrics-getter',
    '../../services/lyrics/lrc-lyrics-getter',
    '../../services/lyrics/online-lyrics-getter',
    '../../services/lyrics/srt-lyrics-getter',
    '../logger',
    '../settings/settings.base',
]) {
    jest.doMock(m, () => ({}));
}
import { OnlinePolicy } from './online-policy';
/* eslint-disable @typescript-eslint/no-require-imports */
const { AlbumArtworkGetter } = require('../../services/indexing/album-artwork-getter');
const { LyricsService } = require('../../services/lyrics/lyrics.service');

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('OnlinePolicy (Wi-Fi only)', () => {
    afterEach(() => OnlinePolicy.use(() => Promise.resolve(true)));

    function artworkGetter(online: jest.Mock): any {
        return new AlbumArtworkGetter(
            { getEmbeddedArtwork: () => undefined } as any,
            { getExternalArtworkAsync: () => Promise.resolve(undefined) } as any,
            { getOnlineArtworkAsync: online } as any,
            { downloadMissingAlbumCovers: true } as any,
        );
    }

    function lyricsService(online: jest.Mock): any {
        const none = { getLyricsAsync: () => Promise.resolve(undefined) };
        return new LyricsService(none as any, none as any, none as any, { getLyricsAsync: online } as any, { downloadLyricsOnline: true } as any, {
            error: () => undefined,
            info: () => undefined,
        } as any);
    }

    it('downloads covers and lyrics when allowed', async () => {
        const cover = jest.fn().mockResolvedValue(Buffer.from([1]));
        const lyrics = jest.fn().mockResolvedValue(undefined);
        await artworkGetter(cover).getAlbumArtworkAsync({} as any, true);
        await lyricsService(lyrics).getLyricsAsync({ path: '/a.mp3' } as any);
        expect(cover).toHaveBeenCalledTimes(1);
        expect(lyrics).toHaveBeenCalledTimes(1);
    });

    it('skips covers and lyrics on mobile data', async () => {
        OnlinePolicy.use(() => Promise.resolve(false));
        const cover = jest.fn().mockResolvedValue(Buffer.from([1]));
        const lyrics = jest.fn().mockResolvedValue(undefined);
        expect(await artworkGetter(cover).getAlbumArtworkAsync({} as any, true)).toBeUndefined();
        const result = await lyricsService(lyrics).getLyricsAsync({ path: '/a.mp3' } as any);
        expect(cover).not.toHaveBeenCalled();
        expect(lyrics).not.toHaveBeenCalled();
        expect(result).toBeDefined();
    });
});
