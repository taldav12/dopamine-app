import { Injectable } from '@angular/core';
import { CapacitorHttp } from '@capacitor/core';
import { Observable, Subject } from 'rxjs';
import { TrackModel } from '../../app/services/track/track-model';
import { OnlinePolicy } from '../../app/common/io/online-policy';
import { dayKey } from './mixes';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { IsraelCharts, israelPageUrl, IsraelSongs, israelSongs, IsraelYear, israelYears, nearestYear, parseIsraelYear } from './israel-charts';
import {
    billboardYearEndUrl,
    BILLBOARD_SITE_FIRST_YEAR,
    isBillboardYearPage,
    ChartSong,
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
/** Israel's yearly charts up to when the app was built; they don't change any more. */
const ISRAEL_FILE = 'assets/charts/israel.json';
/** Israel's years published since, read from Wikipedia. */
const ISRAEL_NEW_FILE = '/dopamine/israel-years.json';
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
    source: 'spotify' | 'lastfm' | 'billboard';
    songs: ChartSong[];
    /** The chart's own date ("10 Dec"), for the weekly chart. */
    date?: string;
    /** The year of the year's list. */
    year?: number;
}

/** Charts are saved per region and period: "global|day", "il|week", "global|year". */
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
    private israel?: IsraelCharts;
    private israelLoading?: Promise<void>;
    /** The day Wikipedia was last asked for a new year. */
    private israelAsked: string = '';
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

    /** The picked year for the chosen region's year list (worldwide or US); 0 is this year. */
    public get year(): number {
        if (this.region === 'il') return nearestYear(this.israelYears, this.settings.trendingYearIl);
        return this.region === 'us' ? this.settings.trendingYearUs : this.settings.trendingYear;
    }

    public set year(y: number) {
        if (this.region === 'il') {
            // The newest year stays the newest one when the next is published.
            this.settings.trendingYearIl = y === this.israelYears[0] ? 0 : y;
            this.changedSubject.next();
            return;
        }
        const v = y === new Date().getFullYear() ? 0 : y;
        if (v === this.year) return;
        if (this.region === 'us') this.settings.trendingYearUs = v;
        else this.settings.trendingYear = v;
        this.changedSubject.next();
        void this.refreshIfStaleAsync();
    }

    /** Israel's year charts: Hebrew songs, or international ones. */
    public get israelSongs(): IsraelSongs {
        return this.settings.trendingSongsIl;
    }

    public set israelSongs(v: IsraelSongs) {
        if (v === this.settings.trendingSongsIl) return;
        this.settings.trendingSongsIl = v;
        this.changedSubject.next();
    }

    /** The years there's an Israeli chart for, newest first; empty until the charts are read. */
    public get israelYears(): number[] {
        return this.israel ? israelYears(this.israel[this.israelSongs]) : [];
    }

    private get isIsraelYear(): boolean {
        return this.region === 'il' && this.period === 'year';
    }

    private get key(): ChartKey {
        const base = `${this.region}|${this.period}`;
        // The US year list is Billboard's now; "us|year" was the all-time Spotify totals, and
        // "|bb<y>" lists could hold another year's songs (Billboard swaps years it has no page for).
        if (this.period === 'year' && this.region === 'us') return `${base}|bby${this.year}`;
        if (this.isIsraelYear) return `${base}|${this.israelSongs}|${this.year}`;
        return this.period === 'year' && this.year > 0 ? `${base}|${this.year}` : base;
    }

    public get isLoading(): boolean {
        return this.isIsraelYear ? this.israelLoading !== undefined : this.loading.has(this.key);
    }

    /** The shelf's songs for the chosen chart. Cheap to call on every screen update. */
    public get view(): TrendingView {
        const region = this.region;
        const period = this.period;
        if (this.isIsraelYear) return this.israelView();
        const chart = this.saved[this.key];
        const key = `${this.key}|${region}|${chart?.fetchedAt ?? 0}|${this.library.version}|${dayKey(Date.now())}`;
        if (this.memo?.key === key) return this.memo.view;
        let view: TrendingView = { songs: [], note: '', stale: false };
        if (chart) {
            const index = libraryIndex(this.library.tracks.map((t) => ({ title: t.rawTitle || t.title, artists: t.rawArtists })));
            const stale = chart.day !== dayKey(Date.now());
            const where = region === 'il' ? 'Israel' : region === 'us' ? 'US' : 'worldwide';
            let label: string;
            if (period === 'year' && region === 'us') {
                label = `Billboard Year-End Hot 100 · ${chart.year ?? new Date(chart.fetchedAt).getFullYear()}`;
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

    private israelView(): TrendingView {
        const year = this.year;
        const chart = this.israel?.[this.israelSongs][year];
        // Not remembered while the charts are still being read.
        if (!chart) return { songs: [], note: '', stale: false };
        const key = `${this.key}|${this.library.version}`;
        if (this.memo?.key === key) return this.memo.view;
        const index = libraryIndex(this.library.tracks.map((t) => ({ title: t.rawTitle || t.title, artists: t.rawArtists })));
        const view = { songs: markOwned(israelSongs(chart), index, TRENDING_MAX), note: `${chart[0]} yearly chart · ${year}`, stale: false };
        this.memo = { key, view };
        return view;
    }

    /** Reads the charts that came with the app, then once a day asks Wikipedia for years that are missing. */
    private async loadIsraelAsync(): Promise<void> {
        await this.readIsraelOnceAsync();
        const today = dayKey(Date.now());
        if (!this.israel || this.israelAsked === today) return;
        this.israelAsked = today;
        if (!(await OnlinePolicy.isAllowedAsync())) {
            this.israelAsked = '';
            return;
        }
        let found = false;
        for (const songs of ['he', 'in'] as IsraelSongs[]) {
            const charts = this.israel[songs];
            const missing: number[] = [];
            for (let y = israelYears(charts)[0] + 1; y <= new Date().getFullYear(); y++) missing.push(y);
            if (missing.length === 0) continue;
            const wiki = await this.getTextAsync(israelPageUrl(songs));
            for (const y of wiki ? missing : []) {
                const chart = parseIsraelYear(wiki!, songs, y, this.israel.names);
                if (!chart) continue;
                charts[y] = chart;
                this.saveIsraelYear(songs, y, chart);
                found = true;
            }
        }
        if (found) this.changedSubject.next();
    }

    private async readIsraelOnceAsync(): Promise<void> {
        if (this.israel) return;
        this.israelLoading ??= this.readIsraelAsync().finally(() => {
            this.israelLoading = undefined;
            this.changedSubject.next();
        });
        await this.israelLoading;
    }

    private async readIsraelAsync(): Promise<void> {
        try {
            const answer = await fetch(ISRAEL_FILE);
            if (!answer.ok) return;
            const charts = (await answer.json()) as IsraelCharts;
            const newer = this.savedIsraelYears();
            this.israel = { names: charts.names, he: { ...newer.he, ...charts.he }, in: { ...newer.in, ...charts.in } };
        } catch {
            // Tried again the next time the shelf is shown.
        }
    }

    private savedIsraelYears(): Record<IsraelSongs, Record<string, IsraelYear>> {
        try {
            if (vfs.exists(ISRAEL_NEW_FILE)) return { he: {}, in: {}, ...JSON.parse(vfs.readFile(ISRAEL_NEW_FILE, 'utf-8')) };
        } catch {
            // Read from Wikipedia again.
        }
        return { he: {}, in: {} };
    }

    private saveIsraelYear(songs: IsraelSongs, year: number, chart: IsraelYear): void {
        const all = this.savedIsraelYears();
        all[songs][year] = chart;
        try {
            vfs.writeFile(ISRAEL_NEW_FILE, JSON.stringify(all));
        } catch {
            // Still shown until the app closes.
        }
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
        if (this.isIsraelYear) return this.loadIsraelAsync();
        // The Year tab lists the years before you pick one.
        if (this.region === 'il') void this.readIsraelOnceAsync();
        const region = this.region;
        const period = this.period;
        const key = this.key;
        const year = period === 'year' ? this.year : 0;
        const now = Date.now();
        if (this.saved[key]?.day === dayKey(now) || this.loading.has(key)) return;
        if (now - (this.lastTry[key] ?? 0) < RETRY_AFTER_MS) return;
        this.lastTry[key] = now;
        this.loading.add(key);
        this.changedSubject.next();
        try {
            if (!(await OnlinePolicy.isAllowedAsync())) return;
            const chart =
                period === 'year' && region === 'us'
                    ? await this.yearFromBillboardAsync(year)
                    : period === 'year'
                    ? await this.yearFromKworbAsync(year)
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
     * any yet, last year's.
     */
    private async yearFromKworbAsync(picked: number): Promise<SavedChart | undefined> {
        const thisYear = new Date().getFullYear();
        const years = picked > 0 ? [picked] : [thisYear, thisYear - 1];
        for (const year of years) {
            const html = await this.getTextAsync(kworbUrl('global', 'year', year));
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
