/** What the Playlists list shows for one playlist: its song count and the songs whose covers make its picture. */
export interface PlaylistSummary {
    /** The playlist file's last-changed time when this was worked out. */
    mtime: number;
    count: number;
    /** Paths of the (up to four) songs whose covers make the picture. */
    covers: string[];
}

export type PlaylistSummaries = Record<string, PlaylistSummary>;

/** Reads the saved summaries; anything unreadable counts as nothing saved. */
export function parsePlaylistSummaries(text: string | undefined): PlaylistSummaries {
    if (text == undefined || text === '') return {};
    try {
        const data: unknown = JSON.parse(text);
        if (data == undefined || typeof data !== 'object' || Array.isArray(data)) return {};
        const out: PlaylistSummaries = {};
        for (const [path, v] of Object.entries(data as Record<string, unknown>)) {
            const s = v as Partial<PlaylistSummary> | undefined;
            if (s && typeof s.mtime === 'number' && typeof s.count === 'number' && Array.isArray(s.covers)) {
                out[path] = { mtime: s.mtime, count: s.count, covers: s.covers.filter((c): c is string => typeof c === 'string') };
            }
        }
        return out;
    } catch {
        return {};
    }
}

/**
 * The saved summary for a playlist, if the playlist file hasn't changed since and every cover song
 * is still in the library. Otherwise the playlist has to be read again.
 */
export function freshSummary<T>(
    saved: PlaylistSummaries,
    path: string,
    mtime: number,
    trackByPath: Map<string, T>,
): { count: number; covers: T[] } | undefined {
    const s = saved[path];
    if (s == undefined || s.mtime !== mtime) return undefined;
    const covers: T[] = [];
    for (const p of s.covers) {
        const t = trackByPath.get(p);
        if (t == undefined) return undefined;
        covers.push(t);
    }
    return { count: s.count, covers };
}

/** Keeps only the summaries for playlists that still exist. */
export function prunePlaylistSummaries(saved: PlaylistSummaries, paths: string[]): PlaylistSummaries {
    const out: PlaylistSummaries = {};
    for (const p of paths) if (saved[p] != undefined) out[p] = saved[p];
    return out;
}
