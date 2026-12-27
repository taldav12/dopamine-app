import { Injectable } from '@angular/core';
import { CapacitorHttp } from '@capacitor/core';
import { ArtistStat, formatPlaytime, StatsExtras, StatsPeriod, StatsReport } from '../../app/services/play-history/play-stats';
import { changeLine, newText, percentOf, periodPictureLabel, playsText, TOP } from './stats-figures';
import { StatsMediaService } from './stats-media.service';
import { loadImageAsync, renderSummaryPngAsync } from './summary-image';

/** Makes the picture of the summary that can be shared or saved (drawn by summary-image.ts). */
@Injectable()
export class StatsPictureService {
    public constructor(private media: StatsMediaService) {}

    /** The picture as base64 PNG. */
    public async makePngAsync(r: StatsReport, extras: StatsExtras, period: StatsPeriod): Promise<string> {
        const artists = r.artists.slice(0, TOP);
        const songs = r.songs.slice(0, TOP);
        const top = artists.at(0);
        const change = changeLine(r, extras, period);
        const [photo, artistImages, songImages] = await Promise.all([
            this.loadArtistImageAsync(top, 800),
            Promise.all(artists.map((a) => this.loadArtistImageAsync(a, 200))),
            Promise.all(songs.map((s) => this.loadCoverAsync(s.path, 200))),
        ]);
        return await renderSummaryPngAsync({
            periodLabel: periodPictureLabel(period),
            topArtist: top?.artist ?? '–',
            topArtistLine: top ? `${formatPlaytime(top.playtimeMs)} · ${playsText(top.plays)}` : '',
            photo,
            tiles: [
                {
                    label: 'Listened',
                    value: formatPlaytime(r.playtimeMs),
                    sub: change.text.replace(' the ', ' '),
                    highlight: change.up,
                },
                {
                    label: 'Top genre',
                    value: r.mainGenres[0]?.genre ?? '–',
                    sub: r.mainGenres.length > 0 ? `${percentOf(r.mainGenres[0].playtimeMs, r)} of listening` : '',
                    highlight: true,
                },
                {
                    label: 'Artists',
                    value: r.artists.length.toLocaleString(),
                    sub: newText(extras.newArtists),
                    highlight: true,
                },
                { label: 'Songs', value: r.songs.length.toLocaleString(), sub: newText(extras.newSongs), highlight: true },
            ],
            topArtists: artists.map((a, i) => ({ name: a.artist, image: artistImages[i] })),
            topSongs: songs.map((s, i) => ({ name: s.song, image: songImages[i] })),
        });
    }

    /** An artist's photo, else the cover of their most played song. */
    private async loadArtistImageAsync(artist: ArtistStat | undefined, coverSize: number): Promise<HTMLImageElement | undefined> {
        if (!artist) return undefined;
        const url = await this.media.requestPhoto(artist.key, artist.artist).catch(() => '');
        const photo = url !== '' ? await this.loadPhotoAsync(url) : undefined;
        return photo ?? (await this.loadCoverAsync(artist.path, coverSize));
    }

    /**
     * A photo in a form the canvas may read. Online photos are fetched through the phone (no
     * browser cross-site rules).
     */
    private async loadPhotoAsync(url: string): Promise<HTMLImageElement | undefined> {
        try {
            const response = await CapacitorHttp.get({ url, responseType: 'blob' });
            if (response.status >= 200 && response.status < 300 && typeof response.data === 'string') {
                const mime = /\.png(\?|$)/i.test(url) ? 'image/png' : 'image/jpeg';
                const img = await loadImageAsync(`data:${mime};base64,${response.data}`);
                if (img) return img;
            }
        } catch {
            // Try the browser's way.
        }
        return await loadImageAsync(url);
    }

    /** The album cover of a song in the library, if it has one. */
    private async loadCoverAsync(path: string | undefined, size: number): Promise<HTMLImageElement | undefined> {
        const url = await this.media.coverUrlAsync(path, size);
        return url ? await loadImageAsync(url).catch(() => undefined) : undefined;
    }
}
