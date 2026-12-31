import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, HostListener, Input, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileChartTileComponent } from './chart-tile.component';
import { IconComponent } from './icon.component';
import { IsraelSongs } from './israel-charts';
import { billboardYears, ChartSong, TRENDING_COUNT, TrendingPeriod, TrendingRegion, trendingYears } from './trending';
import { TrendingPreviewService } from './trending-preview.service';
import { TrendingService, TrendingView } from './trending.service';

/** Home's "Top charts": the day's, week's or year's chart, ten songs at a time. Its looks are in shell-styles/_home.scss. */
@Component({
    selector: 'app-mobile-top-charts',
    standalone: true,
    imports: [IconComponent, MobileChartTileComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './top-charts.component.html',
    styles: [':host { display: contents; }'],
})
export class MobileTopChartsComponent {
    /** The chart marks the songs you have, so it's worked out again when the library changes. */
    @Input() public libraryVersion: number = 0;
    /** One of your own songs was tapped. */
    @Output() public play: EventEmitter<TrackModel> = new EventEmitter();

    public constructor(
        private charts: TrendingService,
        public previews: TrendingPreviewService,
        cd: ChangeDetectorRef,
    ) {
        merge(charts.changed$, previews.changed$)
            .pipe(takeUntilDestroyed())
            .subscribe(() => cd.markForCheck());
    }

    /** A tap anywhere outside an open list closes it, and still does what it was for. */
    @HostListener('document:pointerdown', ['$event'])
    public onDocumentPointerDown(e: Event): void {
        const t = e.target as Element | null;
        if (this.menu && !t?.closest?.('.m-trend__menu, .m-trend__opener')) this.menu = undefined;
    }

    /** "Top charts": the day's chart without the songs you have. */
    public get view(): TrendingView {
        return this.charts.view;
    }

    private shownMemo?: { view: TrendingView; page: number; songs: ChartSong[] };

    private get pages(): number {
        return Math.max(1, Math.ceil(this.charts.view.songs.length / TRENDING_COUNT));
    }

    /** The ten songs on the shelf right now. */
    public get shown(): ChartSong[] {
        const view = this.charts.view;
        const page = Math.min(this.charts.page, this.pages - 1);
        const m = this.shownMemo;
        if (m?.view === view && m.page === page) return m.songs;
        const songs = view.songs.slice(page * TRENDING_COUNT, (page + 1) * TRENDING_COUNT);
        this.shownMemo = { view, page, songs };
        if (songs.length > 0) {
            // Covers and previews for the songs on screen (saved, so only new songs are looked up).
            void this.previews.lookupAsync(songs, this.charts.region);
        }
        return songs;
    }

    /** The place of the first song on screen, minus one (0, 10, 20…). */
    public get offset(): number {
        return Math.min(this.charts.page, this.pages - 1) * TRENDING_COUNT;
    }

    /** "11–20 of 100" between the arrows. */
    public get rangeLabel(): string {
        const total = this.charts.view.songs.length;
        const from = this.offset + 1;
        return `${from}–${Math.min(from + TRENDING_COUNT - 1, total)} of ${total}`;
    }

    public get hasPages(): boolean {
        return this.pages > 1;
    }

    public get canPrev(): boolean {
        return this.offset > 0;
    }

    public get canNext(): boolean {
        return Math.min(this.charts.page, this.pages - 1) < this.pages - 1;
    }

    public step(by: number): void {
        const page = Math.max(0, Math.min(this.pages - 1, Math.min(this.charts.page, this.pages - 1) + by));
        if (page === this.charts.page) return;
        this.charts.page = page;
        this.previews.stop();
    }

    /** A song you have plays your own copy; the others play their 30-second preview. */
    public canPlay(s: ChartSong): boolean {
        return !!s.owned || this.previews.hasPreview(s);
    }

    public tap(s: ChartSong): void {
        const track = this.charts.ownedTrack(s);
        if (track) {
            this.previews.stop();
            this.play.emit(track);
            return;
        }
        if (this.previews.hasPreview(s)) void this.previews.toggleAsync(s);
    }

    public get region(): TrendingRegion {
        return this.charts.region;
    }

    public get loading(): boolean {
        return this.charts.isLoading;
    }

    public readonly periods: { id: TrendingPeriod; label: string }[] = [
        { id: 'day', label: 'Today' },
        { id: 'week', label: 'Week' },
        { id: 'year', label: 'Year' },
    ];

    public readonly regions: { id: TrendingRegion; label: string }[] = [
        { id: 'global', label: 'Global' },
        { id: 'us', label: 'US' },
        { id: 'il', label: 'Israel' },
    ];

    public get regionName(): string {
        return this.regions.find((r) => r.id === this.region)?.label ?? '';
    }

    public get periodIndex(): number {
        return this.periods.findIndex((p) => p.id === this.period);
    }

    public get period(): TrendingPeriod {
        return this.charts.period;
    }

    public setPeriod(p: TrendingPeriod): void {
        if (p === this.charts.period) return;
        this.charts.period = p;
        this.charts.page = 0;
        this.previews.stop();
    }

    private readonly worldYears = trendingYears();
    private readonly usYears = billboardYears();

    private israelYearsMemo?: { key: string; years: { year: number; label: string }[] };

    /** Worldwide: kworb's lists back to 2005–09. US: Billboard's Year-End Hot 100 back to 1960. Israel: the radio charts. */
    public get years(): { year: number; label: string }[] {
        if (this.charts.region === 'il') {
            const years = this.charts.israelYears;
            const key = years.join();
            if (this.israelYearsMemo?.key !== key) this.israelYearsMemo = { key, years: years.map((year) => ({ year, label: String(year) })) };
            return this.israelYearsMemo!.years;
        }
        return this.charts.region === 'us' ? this.usYears : this.worldYears;
    }

    /** Which of the shelf's two lists is open. */
    public menu?: 'region' | 'year';

    public readonly israelSongs: { id: IsraelSongs; label: string }[] = [
        { id: 'he', label: 'Hebrew' },
        { id: 'in', label: 'International' },
    ];

    /** Israel's year charts come in two; the switch is only there for those. */
    public get songsSwitch(): boolean {
        return this.charts.region === 'il' && this.charts.period === 'year';
    }

    public get songs(): IsraelSongs {
        return this.charts.israelSongs;
    }

    public setSongs(v: IsraelSongs): void {
        if (v === this.charts.israelSongs) return;
        this.charts.israelSongs = v;
        this.charts.page = 0;
        this.previews.stop();
    }

    /** The Year tab's label once Year is on: the picked year. */
    public get yearChip(): string {
        const y = this.year;
        return this.years.find((o) => o.year === y)?.label ?? String(y);
    }

    public toggleMenu(menu: 'region' | 'year'): void {
        this.menu = this.menu === menu ? undefined : menu;
        // Low on the screen, the list would open behind the player and the bottom bar.
        if (this.menu) setTimeout(() => document.querySelector('.m-trend__menu')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    }

    /** The year that's picked; this year when none was. */
    public get year(): number {
        return this.charts.year || new Date().getFullYear();
    }

    public setYear(y: number): void {
        this.menu = undefined;
        if (y === this.year && this.charts.period === 'year') return;
        this.charts.year = y;
        this.setPeriod('year');
        this.charts.page = 0;
        this.previews.stop();
    }

    public setRegion(r: TrendingRegion): void {
        this.menu = undefined;
        this.charts.region = r;
        this.charts.page = 0;
    }
}
