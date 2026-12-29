import { StatsExtras, StatsReport } from '../../app/services/play-history/play-stats';
import { changeLine, clockChart, EMPTY_REPORT, genrePieces, percentOf, weekChart, withGenreTree } from './stats-figures';
import { GenreTree } from './genre-tree';

const HOUR = 3_600_000;
const extras = (more: Partial<StatsExtras>): StatsExtras => ({ weekdayMs: [], weekdayCount: [], hourMs: [], ...more }) as StatsExtras;
const report = (more: Partial<StatsReport>): StatsReport => ({ ...EMPTY_REPORT, ...more });

describe('Stats figures', () => {
    it('compares a week with the week before', () => {
        const more = changeLine(report({ playtimeMs: 3 * HOUR }), extras({ previousMs: 2 * HOUR }), 'week');
        expect(more).toEqual({ text: '+50% vs last week', long: '50% more than last week', up: true });
        const less = changeLine(report({ playtimeMs: HOUR }), extras({ previousMs: 2 * HOUR }), 'month');
        expect(less).toEqual({ text: '−50% vs prior 30 days', long: '50% less than the 30 days before', up: false });
    });

    it('shows the plays when there is nothing to compare with', () => {
        expect(changeLine(report({ plays: 1 }), extras({}), 'all').long).toBe('1 play');
        expect(changeLine(report({ plays: 3 }), extras({ previousMs: 0 }), 'week').long).toBe('3 plays');
    });

    it('shows each day of a week as it was, and an average per day for longer periods', () => {
        const e = extras({ weekdayMs: [4 * HOUR, 6 * HOUR, 0, 0, 0, 0, 0], weekdayCount: [1, 3, 1, 1, 1, 1, 1] });
        expect(weekChart(e, 'week').headline).toBe('Tuesday was your biggest day');
        expect(weekChart(e, 'month').headline).toBe('Mondays are your biggest day');
        expect(weekChart(extras({ weekdayMs: [0, 0, 0, 0, 0, 0, 0] }), 'week').top).toBe(-1);
    });

    it('groups the clock in four parts, with the busiest hour of each', () => {
        const hourMs = Array.from({ length: 24 }, (_, h) => (h === 20 ? 3 * HOUR : h === 8 ? HOUR : 0));
        const clock = clockChart(extras({ hourMs }));
        expect(clock.top).toBe(3);
        expect(clock.parts.map((p) => p.percent)).toEqual([0, 25, 0, 75]);
        expect(clock.parts.map((p) => p.peak)).toEqual(['–', '08:00', '–', '20:00']);
    });

    it('adds the rest of the genres as Other, unless it would read 0%', () => {
        const genre = (name: string, playtimeMs: number): never => ({ genre: name, playtimeMs, plays: 1 }) as never;
        const genres = ['a', 'b', 'c', 'd', 'e', 'f'].map((g) => genre(g, HOUR));
        const pieces = genrePieces(report({ mainGenres: genres, playtimeMs: 6 * HOUR }));
        expect(pieces.map((p) => p.name)).toEqual(['a', 'b', 'c', 'd', 'e', 'Other']);
        expect(genrePieces(report({ mainGenres: genres.slice(0, 2), playtimeMs: 2 * HOUR })).length).toBe(2);
        expect(pieces.map((p) => p.lit)).toEqual([15, 15, 15, 15, 15, 15]);
        expect(percentOf(HOUR, report({ playtimeMs: 4 * HOUR }))).toBe('25%');
        expect(percentOf(HOUR, EMPTY_REPORT)).toBe('–');
    });

    it('counts genres by their place in the tree', () => {
        const song = (genres: string, hours: number): never => ({ genres, playtimeMs: hours * HOUR, plays: hours }) as never;
        const songs = [song(';Rap;;Pop;', 3), song(';Hip Hop;', 2), song(';Trap;', 1), song('', 4)];
        const tree = new GenreTree([';Rap;', ';Trap;', ';Pop;', ''].map((genres, i) => ({ path: String(i), genres })));
        const r = withGenreTree(report({ songs, playtimeMs: 10 * HOUR }), tree);
        expect(r.genres.map((g) => [g.genre, g.playtimeMs / HOUR])).toEqual([
            ['Hip-Hop', 6],
            ['Pop', 3],
            ['Trap', 1],
        ]);
        expect(r.mainGenres.map((g) => g.genre)).toEqual(['Hip-Hop', 'Not placed yet']);
        const [hipHop, other] = genrePieces(r, tree);
        expect(hipHop.kinds.map((k) => k.name)).toEqual(['Just Hip-Hop', 'Trap']);
        expect(other.kinds.map((k) => k.name)).toEqual(['Not placed yet']);
    });

    it('scales the genre columns to the tallest, with short names and pictures', () => {
        const genre = (name: string, hours: number): never => ({ genre: name, playtimeMs: hours * HOUR, plays: 1 }) as never;
        const hours: Array<[string, number]> = [
            ['Metal', 30],
            ['Rock', 20],
            ['R&B, Soul & Funk', 10],
            ['Pop', 5],
            ['Punk & Hardcore', 0.1],
        ];
        const four: Array<[string, number]> = [
            ['Jazz', 0.05],
            ['Blues', 0.05],
            ['Latin', 0.05],
            ['Folk', 0.05],
            ['Not placed yet', 5],
        ];
        const all = [...hours, ...four];
        const playtimeMs = all.reduce((sum, [, h]) => sum + h, 0) * HOUR;
        const pieces = genrePieces(report({ mainGenres: all.map(([n, h]) => genre(n, h)), playtimeMs }));
        expect(pieces.map((p) => p.lit)).toEqual([15, 10, 5, 3, 1, 3]);
        expect(pieces.map((p) => p.label)).toEqual(['Metal', 'Rock', 'R&B', 'Pop', 'Punk', 'Other']);
        expect(pieces[0].pictures).toEqual(['Metal']);
        expect(pieces[5].pictures).toEqual(['Jazz', 'Blues', 'Latin', 'Folk']);
    });
});
