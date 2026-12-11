import { TrackModel } from '../../app/services/track/track-model';

/** Up to four songs with different covers, in playlist order. */
export function mosaicTracks(tracks: TrackModel[]): TrackModel[] {
    const seen = new Set<string>();
    const out: TrackModel[] = [];
    for (const t of tracks) {
        const key = t.albumKey || t.path;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(t);
        if (out.length === 4) break;
    }
    return out;
}
