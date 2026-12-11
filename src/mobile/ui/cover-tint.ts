import { TrackModel } from '../../app/services/track/track-model';
import { ArtPalette, artPalette, mainColor, rgbToHsl } from './art-colors';

/**
 * Colors taken from a cover, for the colored tops of album and playlist pages and the mini
 * player. Each cover is read once (drawn small on a canvas) and remembered.
 */
export class CoverTints {
    private cache = new Map<string, ArtPalette | null>();
    private pending = new Set<string>();

    /**
     * @param changed called when a cover has been read, so the page can redraw.
     * @param coverUrl finds the url of a song's cover: the stored one, or the one inside the file.
     */
    public constructor(
        private changed: () => void,
        private coverUrl: (track: TrackModel) => Promise<string>,
    ) {}

    /** The palette for a song's cover, or undefined until it has been read (or if it can't be). */
    public forTrack(track: TrackModel | undefined, lightTheme: boolean): ArtPalette | undefined {
        if (!track) return undefined;
        const key = `${lightTheme ? 'l' : 'd'}|${track.albumKey || track.path}`;
        const hit = this.cache.get(key);
        if (hit !== undefined) return hit ?? undefined;
        if (!this.pending.has(key)) {
            this.pending.add(key);
            void this.readTrackAsync(track, lightTheme).then((p) => {
                this.cache.set(key, p ?? null);
                this.pending.delete(key);
                this.changed();
            });
        }
        return undefined;
    }

    /** The palette for a plain color such as "#7a2348" (mix covers). */
    public forColor(hex: string, lightTheme: boolean): ArtPalette | undefined {
        const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
        if (!m) return undefined;
        return artPalette(rgbToHsl(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)), lightTheme);
    }

    private async readTrackAsync(track: TrackModel, lightTheme: boolean): Promise<ArtPalette | undefined> {
        try {
            const url = await this.coverUrl(track);
            return url ? await this.readAsync(url, lightTheme) : undefined;
        } catch {
            return undefined;
        }
    }

    private async readAsync(url: string, lightTheme: boolean): Promise<ArtPalette | undefined> {
        try {
            const img = new Image();
            img.src = url;
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 32;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return undefined;
            ctx.drawImage(img, 0, 0, 32, 32);
            const color = mainColor(ctx.getImageData(0, 0, 32, 32).data);
            return color ? artPalette(color, lightTheme) : undefined;
        } catch {
            return undefined;
        }
    }
}
