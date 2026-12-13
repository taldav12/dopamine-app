/**
 * On the phone a song "exists" only if Android's music scan listed it. When that scan comes back
 * empty (no music permission yet, storage not ready) or misses most of the library (SD card not
 * mounted, MediaStore still rebuilding), the indexer would delete those songs and add them back
 * later as new ones, losing their hearts, ratings and play counts. This decides when a scan
 * looks too short to trust, so that indexing waits for a better one.
 */

/** Below this many songs, a big share going missing at once is believable. */
export const MIN_LIBRARY_FOR_SHARE_CHECK = 20;
/** A scan that misses more than this share of the library is not trusted. */
export const MAX_MISSING_SHARE = 0.5;

export interface ScanCheck {
    trust: boolean;
    reason: string;
    missing: number;
    library: number;
}

/**
 * @param libraryPaths songs the library has now, in the folders being indexed
 * @param scannedPaths songs Android's scan listed
 */
export function checkScan(libraryPaths: string[], scannedPaths: ReadonlySet<string>): ScanCheck {
    const library = libraryPaths.length;
    const missing = libraryPaths.filter((p) => !scannedPaths.has(p)).length;
    if (library === 0) return { trust: true, reason: 'empty library', missing, library };
    if (scannedPaths.size === 0) return { trust: false, reason: 'the scan found no songs', missing, library };
    if (library >= MIN_LIBRARY_FOR_SHARE_CHECK && missing / library > MAX_MISSING_SHARE) {
        return { trust: false, reason: `the scan misses ${missing} of ${library} songs`, missing, library };
    }
    return { trust: true, reason: 'ok', missing, library };
}

/** The library songs that sit in the indexed folders (all of them when no folders are chosen). */
export function songsInFolders(libraryPaths: string[], folders: string[]): string[] {
    if (folders.length === 0) return libraryPaths;
    const prefixes = folders.map((f) => (f.endsWith('/') ? f : f + '/'));
    return libraryPaths.filter((p) => prefixes.some((pre) => p.startsWith(pre)));
}
