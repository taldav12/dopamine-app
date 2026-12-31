import { Injectable, NgZone } from '@angular/core';
import { CapacitorHttp } from '@capacitor/core';
import { Observable, Subject } from 'rxjs';
import { OnlinePolicy } from '../../app/common/io/online-policy';
import { PlaybackService } from '../../app/services/playback/playback.service';
import {
    ChartSong,
    deezerSearchUrl,
    itunesSearchUrl,
    otherArtistNames,
    parseDeezerSearch,
    parseItunesSearch,
    previewExpired,
    previewKey,
    SongPreview,
    TrendingRegion,
} from './trending';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');

const FILE = '/dopamine/trending-previews.json';
/** A song that wasn't found is looked up again after this long. */
const MISS_RETRY_MS = 3 * 24 * 60 * 60 * 1000;
/** Songs not seen on the shelf for this long are dropped from the saved file. */
const FORGET_MS = 30 * 24 * 60 * 60 * 1000;

interface SavedPreview extends SongPreview {
    /** When it was looked up. */
    at: number;
    /** Last time the song was on the shelf. */
    seen: number;
    miss?: boolean;
    /** The miss came after trying the artists' other names too. */
    names?: boolean;
}

/**
 * Covers and 30-second audio previews for the "Top charts" shelf, from the iTunes Search API
 * (Deezer when iTunes doesn't have the song). Both are free and need no key. Results are saved on
 * the phone, so covers show offline too. Tapping a song plays its preview (audio only) and pauses
 * the music; the music carries on when the preview ends or is stopped.
 */
@Injectable({ providedIn: 'root' })
export class TrendingPreviewService {
    private saved: Record<string, SavedPreview> = {};
    private busy = false;
    private queued?: { songs: ChartSong[]; region: TrendingRegion };
    private audio?: HTMLAudioElement;
    private resumeMusic = false;
    private changedSubject: Subject<void> = new Subject();
    public changed$: Observable<void> = this.changedSubject.asObservable();

    /** The song whose preview is playing (or starting). */
    public playingKey = '';
    /** 0..1 through the preview. */
    public progress = 0;
    public isStarting = false;

    public constructor(
        private playback: PlaybackService,
        private zone: NgZone,
    ) {
        try {
            if (vfs.exists(FILE)) this.saved = JSON.parse(vfs.readFile(FILE, 'utf-8')) ?? {};
        } catch {
            this.saved = {};
        }
        // Pressing play on your own music stops the preview.
        this.playback.playbackResumed$.subscribe(() => this.stopIfOwnMusic());
        this.playback.playbackStarted$.subscribe(() => this.stopIfOwnMusic());
    }

    public artOf(song: ChartSong): string | undefined {
        return this.saved[previewKey(song)]?.art;
    }

    public hasPreview(song: ChartSong): boolean {
        const p = this.saved[previewKey(song)];
        return p != undefined && !p.miss && !!p.audio;
    }

    /** Its preview is playing, or about to. */
    public isPlaying(song: ChartSong): boolean {
        return this.playingKey === previewKey(song);
    }

    /** Looks up the shelf's songs that haven't been looked up yet, one at a time. */
    public async lookupAsync(songs: ChartSong[], region: TrendingRegion): Promise<void> {
        if (this.busy) {
            // Looked up once the current batch is done ("Show next 10" while covers are still loading).
            // Several lists can ask at once (the shelf and a Spotify playlist): look them all up.
            this.queued = { songs: [...(this.queued?.songs ?? []), ...songs], region };
            return;
        }
        const now = Date.now();
        let touched = false;
        for (const s of songs) {
            const p = this.saved[previewKey(s)];
            if (p && p.seen < now - 60 * 60 * 1000) {
                p.seen = now;
                touched = true;
            }
        }
        const todo = songs.filter((s) => {
            const p = this.saved[previewKey(s)];
            if (!p) return true;
            // Misses from before other names were tried are worth another look right away.
            return p.miss === true && (now - p.at > MISS_RETRY_MS || (!p.names && otherArtistNames(s).length > 0));
        });
        if (todo.length === 0) {
            if (touched) this.save();
            return;
        }
        this.busy = true;
        try {
            if (!(await OnlinePolicy.isAllowedAsync())) return;
            for (const s of todo) {
                const found = (await this.fromItunesAsync(s, region)) ?? (await this.fromDeezerAsync(s)) ?? (await this.underOtherNamesAsync(s));
                this.saved[previewKey(s)] = found ? { ...found, at: Date.now(), seen: Date.now() } : { at: Date.now(), seen: Date.now(), miss: true, names: true };
                this.zone.run(() => this.changedSubject.next());
            }
            this.save();
        } finally {
            this.busy = false;
            const next = this.queued;
            this.queued = undefined;
            if (next) void this.lookupAsync(next.songs, next.region);
        }
    }

    /** Plays the song's preview, or stops it if it's the one playing. */
    public async toggleAsync(song: ChartSong): Promise<void> {
        const key = previewKey(song);
        if (this.playingKey === key) {
            this.stop();
            return;
        }
        const p = this.saved[key];
        if (!p || p.miss || !p.audio) return;
        this.stop(false);
        this.playingKey = key;
        this.progress = 0;
        this.isStarting = true;
        this.changedSubject.next();

        let url = p.audio;
        if (p.deezerId && previewExpired(url)) {
            const fresh = await this.getJsonAsync(`https://api.deezer.com/track/${p.deezerId}`);
            if (typeof fresh?.preview === 'string' && fresh.preview) {
                url = p.audio = fresh.preview;
                this.save();
            }
        }
        // Tapped something else while the link was being refreshed.
        if (this.playingKey !== key) return;

        if (this.playback.isPlaying && this.playback.canPause) {
            this.resumeMusic = true;
            this.playback.pause();
        }
        const audio = new Audio(url);
        this.audio = audio;
        audio.addEventListener('playing', () => this.update(audio, () => (this.isStarting = false)));
        audio.addEventListener('timeupdate', () =>
            this.update(audio, () => (this.progress = audio.duration > 0 ? audio.currentTime / audio.duration : 0)),
        );
        audio.addEventListener('ended', () => this.update(audio, () => this.stop()));
        audio.addEventListener('error', () => this.update(audio, () => this.stop()));
        try {
            await audio.play();
        } catch {
            if (this.audio === audio) this.stop();
        }
    }

    /** Stops the preview; the music carries on if the preview paused it. */
    public stop(resume: boolean = true): void {
        const wasPlaying = this.playingKey !== '';
        if (this.audio) {
            const a = this.audio;
            this.audio = undefined;
            a.pause();
            a.removeAttribute('src');
            a.load();
        }
        this.playingKey = '';
        this.progress = 0;
        this.isStarting = false;
        if (resume && this.resumeMusic) {
            this.resumeMusic = false;
            void this.playback.resumeAsync();
        }
        if (wasPlaying) this.changedSubject.next();
    }

    private stopIfOwnMusic(): void {
        if (this.playingKey === '') return;
        // The music was started by the user, not by us: don't resume it a second time.
        this.resumeMusic = false;
        this.stop(false);
    }

    private update(audio: HTMLAudioElement, change: () => void): void {
        if (this.audio !== audio) return;
        this.zone.run(() => {
            change();
            this.changedSubject.next();
        });
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private async getJsonAsync(url: string): Promise<any> {
        try {
            const r = await CapacitorHttp.get({ url, responseType: 'json', connectTimeout: 10000, readTimeout: 15000 });
            if (r.status < 200 || r.status >= 300) return undefined;
            return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
        } catch {
            return undefined;
        }
    }

    private async fromItunesAsync(song: ChartSong, region: TrendingRegion): Promise<SongPreview | undefined> {
        const found = parseItunesSearch(await this.getJsonAsync(itunesSearchUrl(song, region)), song);
        // Hebrew songs are often missing from the Israeli store under their Hebrew names; try the US one too.
        if (!found && region === 'il') return parseItunesSearch(await this.getJsonAsync(itunesSearchUrl(song, 'global')), song);
        return found;
    }

    private async fromDeezerAsync(song: ChartSong): Promise<SongPreview | undefined> {
        return parseDeezerSearch(await this.getJsonAsync(deezerSearchUrl(song)), song);
    }

    /** Not found as the chart writes it: search again under the artists' other names, English ones included. */
    private async underOtherNamesAsync(song: ChartSong): Promise<SongPreview | undefined> {
        const names = otherArtistNames(song);
        for (const artist of names) {
            const found = parseDeezerSearch(await this.getJsonAsync(deezerSearchUrl({ ...song, artist })), song);
            if (found) return found;
        }
        const english = names.find((n) => /^[^א-ת]+$/.test(n));
        if (english === undefined) return undefined;
        return parseItunesSearch(await this.getJsonAsync(itunesSearchUrl({ ...song, artist: english }, 'global')), song);
    }

    private save(): void {
        const cutoff = Date.now() - FORGET_MS;
        for (const [k, p] of Object.entries(this.saved)) if (p.seen < cutoff) delete this.saved[k];
        try {
            vfs.writeFile(FILE, JSON.stringify(this.saved));
        } catch {
            // Kept until the app closes.
        }
    }
}
