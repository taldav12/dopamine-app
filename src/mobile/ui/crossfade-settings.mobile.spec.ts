// Crossfade settings: what's remembered, and what the player is told.
const sent: any[] = [];
let file: string | undefined;

jest.mock('../native', () => ({ DopamineNative: { playerSetCrossfade: async (o: unknown) => void sent.push(o) } }));
jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));
jest.mock('../shims/vfs', () => ({
    exists: () => file !== undefined,
    readFile: () => file,
    writeFile: (_: string, text: string) => void (file = text),
}));

import { MobileSettingsStore } from './mobile-settings.store';

describe('Crossfade settings', () => {
    beforeEach(() => {
        sent.length = 0;
        file = undefined;
    });

    it('is off at first, set to 5 seconds and leaving albums alone', () => {
        const s = new MobileSettingsStore();
        s.applyCrossfade();
        expect([s.crossfade, s.crossfadeSeconds, s.crossfadeKeepAlbums]).toEqual([false, 5, true]);
        expect(sent).toEqual([{ seconds: 0, keepAlbums: true }]);
    });

    it('tells the player about each change and remembers it', () => {
        const s = new MobileSettingsStore();
        s.crossfade = true;
        s.crossfadeSeconds = 8;
        s.crossfadeKeepAlbums = false;
        s.crossfade = false;
        expect(sent).toEqual([
            { seconds: 5, keepAlbums: true },
            { seconds: 8, keepAlbums: true },
            { seconds: 8, keepAlbums: false },
            { seconds: 0, keepAlbums: false },
        ]);
        const again = new MobileSettingsStore();
        expect([again.crossfade, again.crossfadeSeconds, again.crossfadeKeepAlbums]).toEqual([false, 8, false]);
    });

    it('takes 5 seconds when the saved length makes no sense', () => {
        file = JSON.stringify({ crossfade: true, crossfadeSeconds: 90 });
        expect(new MobileSettingsStore().crossfadeSeconds).toBe(5);
    });
});
