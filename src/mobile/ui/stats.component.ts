import { Component, EventEmitter, OnDestroy, OnInit, Output } from '@angular/core';
import { Subscription } from 'rxjs';
import { PlayHistoryService } from '../../app/services/play-history/play-history.service';
import { ArtistStat, artistsCsv, SongStat, songsCsv, StatsPeriod } from '../../app/services/play-history/play-stats';
import { DopamineNative } from '../native';

/** Most played songs and artists, filtered by period, with CSV export. */
@Component({
    selector: 'app-mobile-stats',
    standalone: true,
    template: `
        <div class="m-stats">
            <div class="m-seg">
                <button [class.is-on]="view === 'songs'" (click)="setView('songs')">songs</button>
                <button [class.is-on]="view === 'artists'" (click)="setView('artists')">artists</button>
            </div>
            <div class="m-chips">
                @for (p of periods; track p.key) {
                    <button class="m-chip" [class.is-on]="period === p.key" (click)="setPeriod(p.key)">{{ p.label }}</button>
                }
                <div class="m-header__spacer"></div>
                <button class="m-iconbtn" aria-label="Export to CSV" (click)="exportAsync()"><i class="las la-file-export"></i></button>
            </div>
            <div class="m-scroll">
                @if (view === 'songs') {
                    <table class="m-table">
                        <colgroup><col style="width: 32%" /><col style="width: 27%" /><col style="width: 27%" /><col style="width: 14%" /></colgroup>
                        <thead>
                            <tr><th>Song</th><th>Album</th><th>Artist</th><th class="num">#</th></tr>
                        </thead>
                        <tbody>
                            @for (s of songs; track s.path) {
                                <tr>
                                    <td>{{ s.song }}</td>
                                    <td class="dim">{{ s.album }}</td>
                                    <td class="dim">{{ s.artist }}</td>
                                    <td class="num">{{ s.plays }}</td>
                                </tr>
                            }
                        </tbody>
                    </table>
                    @if (songs.length === 0) {
                        <div class="m-empty">{{ emptyText }}</div>
                    }
                } @else {
                    <table class="m-table">
                        <colgroup><col style="width: 58%" /><col style="width: 21%" /><col style="width: 21%" /></colgroup>
                        <thead>
                            <tr><th>Artist</th><th class="num">Songs</th><th class="num">#</th></tr>
                        </thead>
                        <tbody>
                            @for (a of artists; track a.artist) {
                                <tr>
                                    <td>{{ a.artist }}</td>
                                    <td class="num dim">{{ a.songs }}</td>
                                    <td class="num">{{ a.plays }}</td>
                                </tr>
                            }
                        </tbody>
                    </table>
                    @if (artists.length === 0) {
                        <div class="m-empty">{{ emptyText }}</div>
                    }
                }
                <div class="m-footnote">
                    {{ periodNote }} A song counts as played after a minute of listening; songs shorter than a minute count when played start to end.
                    Compilation songs count toward the song's own artist in the artists list.
                </div>
                <div class="m-list-spacer"></div>
            </div>
        </div>
    `,
})
export class MobileStatsComponent implements OnInit, OnDestroy {
    @Output() public toast: EventEmitter<string> = new EventEmitter();

    public view: 'songs' | 'artists' = 'songs';
    public period: StatsPeriod = 'all';
    public songs: SongStat[] = [];
    public artists: ArtistStat[] = [];
    public readonly periods: Array<{ key: StatsPeriod; label: string }> = [
        { key: 'week', label: 'week' },
        { key: 'month', label: 'month' },
        { key: 'year', label: 'year' },
        { key: 'all', label: 'all time' },
    ];
    private subscription?: Subscription;

    public constructor(private history: PlayHistoryService) {}

    public get emptyText(): string {
        return this.period === 'all' ? 'Nothing played yet. Songs show up here once you have listened to them.' : 'Nothing played in this period.';
    }

    public get periodNote(): string {
        switch (this.period) {
            case 'week':
                return 'Past 7 days.';
            case 'month':
                return 'Past 30 days.';
            case 'year':
                return 'Past 12 months.';
            default:
                return '';
        }
    }

    public ngOnInit(): void {
        this.load();
        this.subscription = this.history.changed$.subscribe(() => this.load());
    }

    public ngOnDestroy(): void {
        this.subscription?.unsubscribe();
    }

    public setView(v: 'songs' | 'artists'): void {
        this.view = v;
    }

    public setPeriod(p: StatsPeriod): void {
        this.period = p;
        this.load();
    }

    private load(): void {
        try {
            this.songs = this.history.getSongStats(this.period);
            this.artists = this.history.getArtistStats(this.period);
        } catch {
            this.songs = [];
            this.artists = [];
        }
    }

    public async exportAsync(): Promise<void> {
        const date = new Date().toISOString().substring(0, 10);
        const label = this.periods.find((p) => p.key === this.period)!.label.replace(' ', '-');
        const fileName = `Dopamine most played ${this.view} - ${label} - ${date}.csv`;
        const text = this.view === 'songs' ? songsCsv(this.songs) : artistsCsv(this.artists);
        try {
            await DopamineNative.saveToDownloads({ fileName, mimeType: 'text/csv', text });
            this.toast.emit('Saved to Downloads/Dopamine');
        } catch {
            this.toast.emit("Couldn't save the file");
        }
    }
}
