import { checkScan, songsInFolders } from './scan-guard';

const lib = (n: number): string[] => Array.from({ length: n }, (_, i) => `/storage/emulated/0/Music/${i}.mp3`);

describe('checkScan', () => {
    it('trusts any scan when the library is empty', () => {
        expect(checkScan([], new Set()).trust).toBe(true);
    });

    it('does not trust an empty scan when the library has songs', () => {
        const r = checkScan(lib(3), new Set());
        expect(r.trust).toBe(false);
        expect(r.missing).toBe(3);
    });

    it('does not trust a scan that misses most of a big library', () => {
        const all = lib(100);
        expect(checkScan(all, new Set(all.slice(0, 40))).trust).toBe(false);
    });

    it('trusts a scan that misses a few songs', () => {
        const all = lib(100);
        const r = checkScan(all, new Set(all.slice(0, 90)));
        expect(r.trust).toBe(true);
        expect(r.missing).toBe(10);
    });

    it('trusts a small library losing most songs, as long as the scan found something', () => {
        const all = lib(5);
        expect(checkScan(all, new Set(all.slice(0, 1))).trust).toBe(true);
    });
});

describe('songsInFolders', () => {
    it('keeps every song when no folders are chosen', () => {
        expect(songsInFolders(['/a/1.mp3', '/b/2.mp3'], [])).toEqual(['/a/1.mp3', '/b/2.mp3']);
    });

    it('keeps only songs inside the chosen folders', () => {
        expect(songsInFolders(['/a/1.mp3', '/ab/2.mp3', '/b/3.mp3'], ['/a'])).toEqual(['/a/1.mp3']);
    });
});
