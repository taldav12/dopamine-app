import { Injectable } from '@angular/core';
import { CapacitorHttp } from '@capacitor/core';
import { Observable, Subject } from 'rxjs';
import { OnlinePolicy } from '../../app/common/io/online-policy';
import { dayKey } from './mixes';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { ChartSong, kworbUrl, libraryIndex, parseKworbChart, parseLastFmChart, pickTrending, TRENDING_MAX, TrendingRegion } from './trending';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');

const FILE = '/dopamine/trending.json';
/** Kept from each chart, so there are enough left after taking out the songs you have. */
const KEEP = 200;
/** After a failed try, wait this long before the next one. */
const RETRY_AFTER_MS = 30 * 60 * 1000;
/**
 * Last.fm is only asked when kworb can't be read. It needs a free API key
 * (https://www.last.fm/api/account/create); with none, it's skipped.
 */
const LASTFM_API_KEY = '';

interface SavedChart {
    day: string;
    fetchedAt: number;
    source: 'spotify' | 'lastfm';
    songs: ChartSong[];
}

export interface TrendingView {
    songs: ChartSong[];
    /** Empty when nothing has been loaded yet. */
    note: string;
    stale: boolean;
}

/** The "Trending now" shelf on Home: the day's chart, saved on the phone for offline use. */
@Injectable({ providedIn: 'root' })
export class TrendingService {
    private saved: Partial<Record<TrendingRegion, SavedChart>> = {};
    private lastTry: Partial<Record<TrendingRegion, number>> = {};
    private loading = new Set<TrendingRegion>();
    private memo?: { key: string; view: TrendingView };
    private changedSubject: Subject<void> = new Subject();
    public changed$: Observable<void> = this.changedSubject.asObservable();

    public constructor(
        private library: MobileLibraryService,
        private settings: MobileSettingsStore,
    ) {
        try {
            if (vfs.exists(FILE)) this.saved = JSON.parse(vfs.readFile(FILE, 'utf-8')) ?? {};
        } catch {
            this.saved = {};
        }
    }

    public get region(): TrendingRegion {
        return this.settings.trendingRegion;
    }

    public set region(r: TrendingRegion) {
        if (r === this.settings.trendingRegion) return;
        this.settings.trendingRegion = r;
        this.changedSubject.next();
        void this.refreshIfStaleAsync();
    }

    public get isLoading(): boolean {
        return this.loading.has(this.region);
    }

    /** The shelf's songs for the chosen chart. Cheap to call on every screen update. */
    public get view(): TrendingView {
        const region = this.region;
        const chart = this.saved[region];
        const key = `${region}|${chart?.fetchedAt ?? 0}|${this.library.version}|${dayKey(Date.now())}`;
        if (this.memo?.key === key) return this.memo.view;
        let view: TrendingView = { songs: [], note: '', stale: false };
        if (chart) {
            const index = libraryIndex(this.library.tracks.map((t) => ({ title: t.rawTitle || t.title, artists: t.rawArtists })));
            const stale = chart.day !== dayKey(Date.now());
            const where = region === 'il' ? 'Israel' : 'worldwide';
            const chartName = chart.source === 'lastfm' ? `Last.fm chart, ${where}` : `Spotify daily chart, ${where}`;
            view = {
                songs: pickTrending(chart.songs, index, TRENDING_MAX),
                note: stale ? `Offline · from ${this.dayLabel(chart.fetchedAt)}` : `${chartName} · today`,
                stale,
            };
        }
        this.memo = { key, view };
        return view;
    }

    private dayLabel(ms: number): string {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        if (dayKey(ms) === dayKey(yesterday.getTime())) return 'yesterday';
        return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    }

    /** Loads today's chart once a day, when online lookups are allowed. */
    public async refreshIfStaleAsync(): Promise<void> {
        const region = this.region;
        const now = Date.now();
        if (this.saved[region]?.day === dayKey(now) || this.loading.has(region)) return;
        if (now - (this.lastTry[region] ?? 0) < RETRY_AFTER_MS) return;
        this.lastTry[region] = now;
        this.loading.add(region);
        this.changedSubject.next();
        try {
            if (!(await OnlinePolicy.isAllowedAsync())) return;
            const chart = (await this.fromKworbAsync(region)) ?? (await this.fromLastFmAsync(region));
            if (chart) {
                this.saved[region] = chart;
                try {
                    vfs.writeFile(FILE, JSON.stringify(this.saved));
                } catch {
                    // Still shown until the app closes.
                }
            }
        } finally {
            this.loading.delete(region);
            this.changedSubject.next();
        }
    }

    private async getTextAsync(url: string): Promise<string | undefined> {
        try {
            // Through the phone, so the site's cross-site rules don't apply.
            const r = await CapacitorHttp.get({ url, responseType: 'text', connectTimeout: 15000, readTimeout: 20000 });
            if (r.status < 200 || r.status >= 300) return undefined;
            return typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
        } catch {
            return undefined;
        }
    }

    private async fromKworbAsync(region: TrendingRegion): Promise<SavedChart | undefined> {
        const html = await this.getTextAsync(kworbUrl(region));
        const songs = html ? parseKworbChart(html) : [];
        if (songs.length < 20) return undefined;
        return { day: dayKey(Date.now()), fetchedAt: Date.now(), source: 'spotify', songs: songs.slice(0, KEEP) };
    }

    private async fromLastFmAsync(region: TrendingRegion): Promise<SavedChart | undefined> {
        if (!LASTFM_API_KEY) return undefined;
        const method = region === 'il' ? 'geo.gettoptracks&country=Israel' : 'chart.gettoptracks';
        const text = await this.getTextAsync(
            `https://ws.audioscrobbler.com/2.0/?method=${method}&limit=${KEEP}&format=json&api_key=${LASTFM_API_KEY}`,
        );
        let songs: ChartSong[] = [];
        try {
            songs = text ? parseLastFmChart(JSON.parse(text)) : [];
        } catch {
            songs = [];
        }
        if (songs.length < 20) return undefined;
        return { day: dayKey(Date.now()), fetchedAt: Date.now(), source: 'lastfm', songs };
    }
}
