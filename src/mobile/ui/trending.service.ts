import { Injectable } from '@angular/core';
import { CapacitorHttp } from '@capacitor/core';
import { Observable, Subject } from 'rxjs';
import { TrackModel } from '../../app/services/track/track-model';
import { OnlinePolicy } from '../../app/common/io/online-policy';
import { dayKey } from './mixes';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';
import {
    billboardYearEndUrl,
    BILLBOARD_SITE_FIRST_YEAR,
    isBillboardYearPage,
    ChartSong,
    CHART_GENRES,
    combineCharts,
    deezerChartUrl,
    parseDeezerChart,
    GENRE_WORLD_COUNTRIES,
    itunesGenreUrl,
    parseItunesChart,
    kworbChartDate,
    kworbUrl,
    parseBillboardYearEnd,
    parseWikipediaYearEnd,
    wikipediaYearEndUrl,
    libraryIndex,
    parseKworbChart,
    parseKworbYear,
    parseLastFmChart,
    findOwned,
    markOwned,
    TRENDING_MAX,
    TrendingPeriod,
    TrendingRegion,
    trendingYearLabel,
} from './trending';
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
    source: 'spotify' | 'lastfm' | 'billboard' | 'itunes' | 'deezer';
    songs: ChartSong[];
    /** The chart's own date ("10 Dec"), for the weekly chart. */
    date?: string;
    /** The year of the year's list. */
    year?: number;
}

/** Charts are saved per region and period, or genre: "global|day", "il|week", "global|year", "us|genre21". */
type ChartKey = string;

export interface TrendingView {
    songs: ChartSong[];
    /** Empty when nothing has been loaded yet. */
    note: string;
    stale: boolean;
}

/** The "Top charts" shelf on Home: the day's chart, saved on the phone for offline use. */
@Injectable({ providedIn: 'root' })
export class TrendingService {
    private saved: Record<ChartKey, SavedChart> = {};
    private lastTry: Record<ChartKey, number> = {};
    private loading = new Set<ChartKey>();
    private memo?: { key: string; view: TrendingView };
    /** Which ten of the chart's songs are on screen: 0 is 1–10, 9 is 91–100. */
    public page: number = 0;
    private changedSubject: Subject<void> = new Subject();
    public changed$: Observable<void> = this.changedSubject.asObservable();

    public constructor(
        private library: MobileLibraryService,
        private settings: MobileSettingsStore,
    ) {
        try {
            if (vfs.exists(FILE)) {
                const read = (JSON.parse(vfs.readFile(FILE, 'utf-8')) ?? {}) as Record<string, SavedChart>;
                // Saved before there were periods: "global" and "il" were the daily charts.
                for (const [k, v] of Object.entries(read)) this.saved[k.includes('|') ? k : `${k}|day`] = v;
            }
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

    public get period(): TrendingPeriod {
        return this.settings.trendingPeriod;
    }

    public set period(p: TrendingPeriod) {
        if (p === this.settings.trendingPeriod) return;
        this.settings.trendingPeriod = p;
        this.changedSubject.next();
        void this.refreshIfStaleAsync();
    }

    /** The picked genre's iTunes number; 0 is every genre. */
    public get genre(): number {
        return this.settings.trendingGenre;
    }

    public set genre(g: number) {
        if (g === this.settings.trendingGenre) return;
        this.settings.trendingGenre = g;
        this.changedSubject.next();
        void this.refreshIfStaleAsync();
    }

    /** The picked year for the chosen region's year list (worldwide or US); 0 is this year. */
    public get year(): number {
        return this.region === 'us' ? this.settings.trendingYearUs : this.settings.trendingYear;
    }

    public set year(y: number) {
        const v = y === new Date().getFullYear() ? 0 : y;
        if (v === this.year) return;
        if (this.region === 'us') this.settings.trendingYearUs = v;
        else this.settings.trendingYear = v;
        this.changedSubject.next();
        void this.refreshIfStaleAsync();
    }

    /** Year lists come per year worldwide (kworb) and for the US (Billboard); Israel only has all-time totals. */
    public get canPickYear(): boolean {
        return this.period === 'year' && (this.region === 'global' || this.region === 'us');
    }

    private get key(): ChartKey {
        // The genre charts only come as today's.
        if (this.genre > 0) return `${this.region}|genre${this.genre}`;
        const base = `${this.region}|${this.period}`;
        // The US year list is Billboard's now; "us|year" was the all-time Spotify totals, and
        // "|bb<y>" lists could hold another year's songs (Billboard swaps years it has no page for).
        if (this.period === 'year' && this.region === 'us') return `${base}|bby${this.year}`;
        return this.canPickYear && this.year > 0 ? `${base}|${this.year}` : base;
    }

    public get isLoading(): boolean {
        return this.loading.has(this.key);
    }

    /** The shelf's songs for the chosen chart. Cheap to call on every screen update. */
    public get view(): TrendingView {
        const region = this.region;
        const period = this.period;
        const chart = this.saved[this.key];
        const key = `${this.key}|${region}|${chart?.fetchedAt ?? 0}|${this.library.version}|${dayKey(Date.now())}`;
        if (this.memo?.key === key) return this.memo.view;
        let view: TrendingView = { songs: [], note: '', stale: false };
        if (chart) {
            const index = libraryIndex(this.library.tracks.map((t) => ({ title: t.rawTitle || t.title, artists: t.rawArtists })));
            const stale = chart.day !== dayKey(Date.now());
            const where = region === 'il' ? 'Israel' : region === 'us' ? 'US' : 'worldwide';
            let label: string;
            if (this.genre > 0) {
                const name = CHART_GENRES.find((g) => g.id === this.genre)?.label ?? '';
                label =
                    chart.source === 'deezer'
                        ? `Deezer ${name} chart · today`
                        : `iTunes ${name} chart, ${region === 'global' ? `${GENRE_WORLD_COUNTRIES.length} countries combined` : where} · today`;
            } else if (period === 'year' && region === 'us') {
                label = `Billboard Year-End Hot 100 · ${chart.year ?? new Date(chart.fetchedAt).getFullYear()}`;
            } else if (period === 'year' && region !== 'global') {
                label = `All-time, ${where} · most streamed on the weekly chart`;
            } else if (period === 'year') {
                label = `Biggest songs released in ${trendingYearLabel(chart.year ?? new Date(chart.fetchedAt).getFullYear())} · worldwide`;
            } else if (period === 'week') {
                label = `Spotify weekly chart, ${where}${chart.date ? ` · week of ${chart.date}` : ''}`;
            } else {
                label = `${chart.source === 'lastfm' ? 'Last.fm chart' : 'Spotify daily chart'}, ${where} · today`;
            }
            view = {
                songs: markOwned(chart.songs, index, TRENDING_MAX),
                note: stale ? `Offline · from ${this.dayLabel(chart.fetchedAt)}` : label,
                stale,
            };
        }
        this.memo = { key, view };
        return view;
    }

    /** The library song a shelf song stands for, when it's one you have. */
    public ownedTrack(s: ChartSong): TrackModel | undefined {
        if (!s.owned) return undefined;
        const hit = findOwned(
            s,
            this.library.tracks.map((t) => ({ title: t.rawTitle || t.title, artists: t.rawArtists, track: t })),
        );
        return hit?.track;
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
        const period = this.period;
        const key = this.key;
        const genre = this.genre;
        const year = this.canPickYear ? this.year : 0;
        const now = Date.now();
        if (this.saved[key]?.day === dayKey(now) || this.loading.has(key)) return;
        if (now - (this.lastTry[key] ?? 0) < RETRY_AFTER_MS) return;
        this.lastTry[key] = now;
        this.loading.add(key);
        this.changedSubject.next();
        try {
            if (!(await OnlinePolicy.isAllowedAsync())) return;
            const chart =
                genre > 0
                    ? await this.genreAsync(region, genre)
                    : period === 'year' && region === 'us'
                    ? await this.yearFromBillboardAsync(year)
                    : period === 'year'
                    ? await this.yearFromKworbAsync(region, year)
                    : ((await this.fromKworbAsync(region, period)) ?? (period === 'day' ? await this.fromLastFmAsync(region) : undefined));
            if (chart) {
                this.saved[key] = chart;
                try {
                    vfs.writeFile(FILE, JSON.stringify(this.saved));
                } catch {
                    // Still shown until the app closes.
                }
            }
        } finally {
            this.loading.delete(key);
            this.changedSubject.next();
        }
    }

    /** A genre's top songs: worldwide from Deezer's streaming chart, for a country from iTunes. */
    private async genreAsync(region: TrendingRegion, genre: number): Promise<SavedChart | undefined> {
        const deezer = CHART_GENRES.find((g) => g.id === genre)?.deezer;
        let source: SavedChart['source'] = 'deezer';
        let songs = region === 'global' && deezer ? combineCharts([parseDeezerChart(await this.getJsonAsync(deezerChartUrl(deezer)))]) : [];
        if (songs.length < 20) {
            source = 'itunes';
            const countries = region === 'global' ? GENRE_WORLD_COUNTRIES : [region];
            songs = combineCharts(await Promise.all(countries.map(async (c) => parseItunesChart(await this.getJsonAsync(itunesGenreUrl(c, genre))))));
        }
        // A small country's genre can have only a few songs, so any number will do.
        if (songs.length === 0) return undefined;
        return { day: dayKey(Date.now()), fetchedAt: Date.now(), source, songs: songs.slice(0, KEEP) };
    }

    private async getJsonAsync(url: string): Promise<unknown> {
        try {
            return JSON.parse((await this.getTextAsync(url)) ?? '');
        } catch {
            return undefined;
        }
    }

    private async getTextAsync(url: string): Promise<string | undefined> {
        return (await this.getPageAsync(url))?.html;
    }

    /** The page's text and the address it ended up at after any redirects. */
    private async getPageAsync(url: string): Promise<{ html: string; url?: string } | undefined> {
        try {
            // Through the phone, so the site's cross-site rules don't apply.
            const r = await CapacitorHttp.get({ url, responseType: 'text', connectTimeout: 15000, readTimeout: 20000 });
            if (r.status < 200 || r.status >= 300) return undefined;
            return { html: typeof r.data === 'string' ? r.data : JSON.stringify(r.data), url: r.url || undefined };
        } catch {
            return undefined;
        }
    }

    private async fromKworbAsync(region: TrendingRegion, period: TrendingPeriod): Promise<SavedChart | undefined> {
        const html = await this.getTextAsync(kworbUrl(region, period));
        const songs = html ? parseKworbChart(html) : [];
        if (songs.length < 20) return undefined;
        const date = period === 'week' && html ? kworbChartDate(html) : undefined;
        return { day: dayKey(Date.now()), fetchedAt: Date.now(), source: 'spotify', songs: songs.slice(0, KEEP), date };
    }

    /**
     * The picked year's biggest songs. For this year (0), early in January, when there are hardly
     * any yet, last year's. For a country, which has no year list, the all-time totals.
     */
    private async yearFromKworbAsync(region: TrendingRegion, picked: number = 0): Promise<SavedChart | undefined> {
        const thisYear = new Date().getFullYear();
        const years = region !== 'global' ? [thisYear] : picked > 0 ? [picked] : [thisYear, thisYear - 1];
        for (const year of years) {
            const html = await this.getTextAsync(kworbUrl(region, 'year', year));
            const songs = html ? parseKworbYear(html) : [];
            if (songs.length >= 50) return { day: dayKey(Date.now()), fetchedAt: Date.now(), source: 'spotify', songs: songs.slice(0, KEEP), year };
        }
        return undefined;
    }

    /**
     * The US year: Billboard's Year-End Hot 100 for the picked year, read from billboard.com, or
     * from Wikipedia's copy when that can't be read. For this year (0), until Billboard has
     * published it (early December), last year's.
     */
    private async yearFromBillboardAsync(picked: number): Promise<SavedChart | undefined> {
        const thisYear = new Date().getFullYear();
        for (const year of picked > 0 ? [picked] : [thisYear, thisYear - 1]) {
            // Billboard has no page before 2006 and quietly shows 2006's instead,
            // so only take its page when it is the year asked for; Wikipedia has every year.
            const bb = year >= BILLBOARD_SITE_FIRST_YEAR ? await this.getPageAsync(billboardYearEndUrl(year)) : undefined;
            let songs = bb && isBillboardYearPage(bb.html, year, bb.url) ? parseBillboardYearEnd(bb.html) : [];
            if (songs.length < 50) {
                const html = await this.getTextAsync(wikipediaYearEndUrl(year));
                songs = html ? parseWikipediaYearEnd(html) : [];
            }
            if (songs.length >= 50) return { day: dayKey(Date.now()), fetchedAt: Date.now(), source: 'billboard', songs: songs.slice(0, KEEP), year };
        }
        return undefined;
    }

    private async fromLastFmAsync(region: TrendingRegion): Promise<SavedChart | undefined> {
        if (!LASTFM_API_KEY) return undefined;
        const method = region === 'il' ? 'geo.gettoptracks&country=Israel' : region === 'us' ? 'geo.gettoptracks&country=United%20States' : 'chart.gettoptracks';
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
