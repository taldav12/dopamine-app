import { TrackModel } from '../../app/services/track/track-model';
import { MetadataService } from '../../app/services/metadata/metadata.service';
import { Constants } from '../../app/common/application/constants';
import { toFileUrl } from '../../app/common/utils/file-url';

// Covers of the songs around the one playing are looked up and decoded ahead of time, so that
// on next/previous the new cover shows at once instead of a moment after the title.

/** Cover urls already worked out (a cover read from inside the file is slow to get). */
const urls = new Map<string, string>();
const MAX_URLS = 60;
/** Decoded covers kept alive, so the browser can draw them straight away. */
const decoded = new Map<string, HTMLImageElement>();
const MAX_DECODED = 8;

function remember<T>(map: Map<string, T>, key: string, value: T, max: number): void {
    map.delete(key);
    map.set(key, value);
    while (map.size > max) map.delete(map.keys().next().value as string);
}

/** The cover's url: the stored cover, else the one inside the file; '' if there is none. */
export async function coverUrlAsync(metadata: MetadataService, track: TrackModel, size: number): Promise<string> {
    const cached = metadata.getAlbumArtworkPath(track.albumKey);
    if (cached) return toFileUrl(cached);
    const key = `${track.path}|${size}`;
    const hit = urls.get(key);
    if (hit !== undefined) return hit;
    const made = await metadata.createAlbumImageUrlAsync(track, size);
    const url = made === Constants.emptyImage ? '' : made;
    remember(urls, key, url, MAX_URLS);
    return url;
}

/** Gets the covers of these songs ready (looked up and decoded), at the given sizes. */
export function preloadCovers(metadata: MetadataService, tracks: (TrackModel | undefined)[], sizes: number[]): void {
    for (const t of tracks) {
        if (!t) continue;
        for (const size of sizes) {
            void coverUrlAsync(metadata, t, size)
                .then((url) => {
                    if (!url || decoded.has(url)) return;
                    const img = new Image();
                    img.src = url;
                    remember(decoded, url, img, MAX_DECODED);
                    return img.decode();
                })
                .catch(() => undefined);
        }
    }
}
