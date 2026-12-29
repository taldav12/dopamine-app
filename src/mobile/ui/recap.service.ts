import { Injectable } from '@angular/core';
import { PlayHistoryService } from '../../app/services/play-history/play-history.service';
import { dayOfYear, daysInYear } from '../../app/services/play-history/play-stats';
import { GenreTreeService } from './genre-tree.service';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { buildRecap, enoughForRecap, Recap, recapIsNew, recapYear } from './recap';
import { withGenreTree } from './stats-figures';

/** The year recap: whether there is one to offer, and what's in it. */
@Injectable({ providedIn: 'root' })
export class RecapService {
    /** The year whose recap can be opened, if there is one. Stats offers it all year. */
    public year?: number;
    /** The year on Home's card, while the recap is new and the card wasn't closed. */
    public cardYear?: number;

    public constructor(
        private history: PlayHistoryService,
        private library: MobileLibraryService,
        private genres: GenreTreeService,
        private settings: MobileSettingsStore,
    ) {}

    /** Looks whether there's a recap. Called when a screen that offers it opens. */
    public refresh(now: Date = new Date()): void {
        const year = recapYear(now);
        if (this.year !== year) {
            this.year = undefined;
            try {
                if (enoughForRecap(this.history.getYearSize(year))) this.year = year;
            } catch {
                // No history to read: no recap.
            }
        }
        this.cardYear = recapIsNew(now) && this.settings.recapCardHidden !== this.year ? this.year : undefined;
    }

    public hideCard(): void {
        if (this.cardYear) this.settings.recapCardHidden = this.cardYear;
        this.cardYear = undefined;
    }

    public build(year: number, now: number = Date.now()): Recap {
        const report = withGenreTree(this.history.getReport(year), this.genres.tree);
        const first = this.history.getYearSize(year).first;
        const released = new Map(this.library.tracks.map((t) => [t.path, t.year]));
        return buildRecap({
            year,
            report,
            days: this.history.getYearDays(year),
            startedThisYear: first !== undefined && new Date(first).getFullYear() === year,
            today: new Date(now).getFullYear() > year ? daysInYear(year) - 1 : dayOfYear(year, now),
            releaseYear: (path) => released.get(path) ?? 0,
        });
    }
}
