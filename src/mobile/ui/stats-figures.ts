import { formatPlaytime, GenreStat, StatsExtras, StatsPeriod, StatsReport } from '../../app/services/play-history/play-stats';
import { GenreTree, NO_GENRE, NOT_PLACED } from './genre-tree';

/** How many artists, songs and genres the short lists show. */
export const TOP = 5;
export const EMPTY_REPORT: StatsReport = { songs: [], albums: [], artists: [], genres: [], mainGenres: [], playtimeMs: 0, plays: 0 };

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Tallest bar of the weekday chart, in px. */
const WEEK_BAR_PX = 112;
/** Longest bar of the listening clock, in px. */
const CLOCK_BAR_PX = 40;

export interface WeekChart {
    days: Array<{ name: string; value: string; px: number }>;
    max: number;
    /** The day with the most listening, or -1. */
    top: number;
    headline: string;
}

/** Quarters of the day, from midnight, as the listening clock groups them. */
export const DAY_PARTS = [
    { name: 'Night', when: '0:00 to 6:00' },
    { name: 'Morning', when: '6:00 to 12:00' },
    { name: 'Afternoon', when: '12:00 to 18:00' },
    { name: 'Evening', when: '18:00 to 0:00' },
];

export interface ClockChart {
    hours: Array<{ px: number; part: number }>;
    /** Per part of the day (as DAY_PARTS): its share and its busiest hour. */
    parts: Array<{ percent: number; peak: string }>;
    max: number;
    /** The part with the most listening. */
    top: number;
    label: string;
}

/** Lit blocks in the genre equalizer's tallest column. */
export const EQ_BLOCKS = 15;

/** An equalizer column's blocks from the bottom up, in the genre pictures' colors: purple, teal, mint. */
export function equalizerColors(blocks: number): string[] {
    return Array.from({ length: blocks }, (_, i) => {
        const at = Math.round((i / (blocks - 1)) * 200);
        return at <= 100 ? `color-mix(in srgb, #2cc9d3 ${at}%, #a855f7)` : `color-mix(in srgb, #3bfcab ${at - 100}%, #2cc9d3)`;
    });
}

/** One column of the genre equalizer. */
export interface GenrePiece {
    name: string;
    /** The name under the column, short enough to fit there. */
    label: string;
    ms: number;
    /** How many of its EQ_BLOCKS are lit. */
    lit: number;
    /** The genres whose pictures it shows: its own, or up to four of those in "Other". */
    pictures: string[];
    /** The genres in it, most listened first: right under the main genre, or the smaller main genres in "Other". */
    kinds: Array<{ name: string; ms: number }>;
}

/** How many kinds a piece lists by name. */
const KINDS = 6;

// ---- The period, in words ----

/** In the period menu. */
export function periodName(p: StatsPeriod): string {
    if (typeof p === 'number') return String(p);
    return { week: 'Week', month: 'Month', year: 'Past 12 months', all: 'All time' }[p];
}

/** Over the listening time. */
export function listenedLabel(p: StatsPeriod): string {
    if (typeof p === 'number') return `You listened in ${p}`;
    return {
        week: 'You listened this week',
        month: 'You listened this month',
        year: 'You listened, past 12 months',
        all: 'You listened, all time',
    }[p];
}

/** In the names of saved files. */
export function periodFileLabel(p: StatsPeriod): string {
    if (typeof p === 'number') return String(p);
    return { week: 'week', month: 'month', year: '12-months', all: 'all-time' }[p];
}

/** On the shared picture's chip. */
export function periodPictureLabel(p: StatsPeriod): string {
    if (typeof p === 'number') return String(p);
    return { week: 'Past 7 days', month: 'Past 30 days', year: 'Past 12 months', all: 'All time' }[p];
}

// ---- Figures ----

export function playsText(plays: number): string {
    return `${plays.toLocaleString()} ${plays === 1 ? 'play' : 'plays'}`;
}

/** "58 new", or nothing when it isn't known (all time, or no older plays). */
export function newText(n: number | undefined): string {
    return n == undefined ? '' : `${n.toLocaleString()} new`;
}

/** Share of the period's listening time, as "34%". */
export function percentOf(ms: number, report: StatsReport): string {
    return report.playtimeMs > 0 ? `${Math.round((ms / report.playtimeMs) * 100)}%` : '–';
}

/** The change since the stretch before, or the plays: short for the picture, long on screen. */
export function changeLine(report: StatsReport, extras: StatsExtras, period: StatsPeriod): { text: string; long: string; up: boolean } {
    const before = extras.previousMs;
    const now = report.playtimeMs;
    if (before !== undefined && before > 0) {
        const pct = Math.round(((now - before) / before) * 100);
        const week = period === 'week';
        const since = week ? 'last week' : 'prior 30 days';
        const sinceLong = week ? 'last week' : 'the 30 days before';
        if (pct === 0) return { text: `Same as ${since}`, long: `Same as ${sinceLong}`, up: false };
        return {
            text: `${pct > 0 ? '+' : '−'}${Math.abs(pct)}% vs ${since}`,
            long: `${Math.abs(pct)}% ${pct > 0 ? 'more' : 'less'} than ${sinceLong}`,
            up: pct > 0,
        };
    }
    const plays = playsText(report.plays);
    return { text: plays, long: plays, up: false };
}

/** Listening per weekday. */
export function weekChart(extras: StatsExtras, period: StatsPeriod): WeekChart {
    // A week has one of each day, so its bars are that day's listening. Longer periods show
    // the average per day: each weekday's total over how many of that weekday the period has.
    const perDay = period !== 'week';
    const ms = extras.weekdayMs.map((m, i) => (perDay ? m / Math.max(1, extras.weekdayCount[i] ?? 0) : m));
    const max = Math.max(0, ...ms);
    const top = max > 0 ? ms.indexOf(max) : -1;
    const days = ms.map((m, i) => ({
        name: WEEKDAYS[i],
        value: formatPlaytime(m),
        px: max > 0 ? Math.max(3, Math.round((m / max) * WEEK_BAR_PX)) : 3,
    }));
    const over = typeof period === 'number' && period < new Date().getFullYear();
    const headline =
        top < 0 ? '' : perDay ? `${WEEKDAYS[top]}s ${over ? 'were' : 'are'} your biggest day` : `${WEEKDAYS[top]} was your biggest day`;
    return { days, max, top, headline };
}

/** Listening per hour of the day. */
export function clockChart(extras: StatsExtras): ClockChart {
    const ms = extras.hourMs;
    const max = Math.max(0, ...ms);
    const total = ms.reduce((a, b) => a + b, 0);
    const hourName = (h: number): string => `${String(h).padStart(2, '0')}:00`;
    const sums = DAY_PARTS.map((_, p) => ms.slice(p * 6, p * 6 + 6).reduce((a, b) => a + b, 0));
    return {
        hours: ms.map((m, h) => ({ px: max > 0 ? Math.max(3, Math.round((m / max) * CLOCK_BAR_PX)) : 3, part: Math.floor(h / 6) })),
        parts: sums.map((sum, p) => {
            const hours = ms.slice(p * 6, p * 6 + 6);
            return {
                percent: total > 0 ? Math.round((sum / total) * 100) : 0,
                peak: sum > 0 ? hourName(p * 6 + hours.indexOf(Math.max(...hours))) : '–',
            };
        }),
        max,
        top: sums.indexOf(Math.max(...sums)),
        label: 'Listening time by hour: ' + ms.map((m, h) => `${hourName(h)} ${formatPlaytime(m)}`).join(', '),
    };
}

/** The report's genres on the tree: whatever their spelling, with a main genre counting everything under it. */
export function withGenreTree(report: StatsReport, tree: GenreTree): StatsReport {
    const genres = new Map<string, GenreStat>();
    const mainGenres = new Map<string, GenreStat>();
    const add = (to: Map<string, GenreStat>, genre: string, ms: number, plays: number): void => {
        const g = to.get(genre) ?? { genre, playtimeMs: 0, plays: 0 };
        g.playtimeMs += ms;
        g.plays += plays;
        to.set(genre, g);
    };
    for (const s of report.songs) {
        for (const genre of tree.countedIn(s.genres)) add(genres, genre, s.playtimeMs, s.plays);
        add(mainGenres, tree.firstPlace(s.genres).main, s.playtimeMs, s.plays);
    }
    // What has no place isn't anyone's top genre.
    const last = (g: GenreStat): number => (g.genre === NOT_PLACED ? 1 : 0);
    const sorted = (map: Map<string, GenreStat>): GenreStat[] =>
        [...map.values()].sort(
            (a, b) => last(a) - last(b) || b.playtimeMs - a.playtimeMs || b.plays - a.plays || a.genre.localeCompare(b.genre),
        );
    const mains = sorted(mainGenres);
    return {
        ...report,
        genres: sorted(genres).filter((g) => g.genre !== NOT_PLACED && g.genre !== NO_GENRE),
        mainGenres: mains[0]?.genre === NOT_PLACED ? [] : mains,
    };
}

/** The genre equalizer: the top main genres (each song counts once) and the rest. */
export function genrePieces(r: StatsReport, tree?: GenreTree): GenrePiece[] {
    const top = r.mainGenres.slice(0, TOP).filter((g) => g.playtimeMs > 0 && g.genre !== NOT_PLACED);
    if (top.length === 0) return [];
    const kinds = new Map<string, Map<string, number>>();
    for (const s of tree ? r.songs : []) {
        const { main, kind } = tree!.firstPlace(s.genres);
        const of = kinds.get(main) ?? new Map<string, number>();
        const name = kind === main ? `Just ${main}` : kind;
        of.set(name, (of.get(name) ?? 0) + s.playtimeMs);
        kinds.set(main, of);
    }
    const pieces = top.map((g) => {
        const of = [...(kinds.get(g.genre) ?? [])].map(([name, ms]) => ({ name, ms }));
        // Nothing to show when it's all the main genre itself.
        const split = of.some((k) => k.name !== `Just ${g.genre}`);
        return { name: g.genre, label: shortName(g.genre), ms: g.playtimeMs, pictures: [g.genre], kinds: split ? shortened(of) : [] };
    });
    const other = r.playtimeMs - top.reduce((sum, g) => sum + g.playtimeMs, 0);
    // Under half a percent it would read "0%".
    if (other > r.playtimeMs / 200) {
        const rest = r.mainGenres.filter((g) => !top.includes(g)).map((g) => ({ name: g.genre, ms: g.playtimeMs }));
        const named = rest.filter((g) => g.name !== NOT_PLACED).map((g) => g.name);
        // Four make a square; with fewer, the biggest one fills it.
        const pictures = named.length >= 4 ? named.slice(0, 4) : named.slice(0, 1);
        pieces.push({ name: 'Other', label: 'Other', ms: other, pictures, kinds: tree ? shortened(rest) : [] });
    }
    const max = Math.max(...pieces.map((p) => p.ms));
    return pieces.map((p) => ({ ...p, lit: Math.max(1, Math.round((p.ms / max) * EQ_BLOCKS)) }));
}

/** The first of the names joined in one: "R&B" for "R&B, Soul & Funk". */
function shortName(genre: string): string {
    return genre.split(/, | & /)[0];
}

/** The biggest ones by name, and one line for all the others. */
function shortened(kinds: Array<{ name: string; ms: number }>): Array<{ name: string; ms: number }> {
    const sorted = kinds.filter((k) => k.ms > 0).sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name));
    if (sorted.length <= KINDS + 1) return sorted;
    return [...sorted.slice(0, KINDS), { name: 'Everything else', ms: sorted.slice(KINDS).reduce((sum, k) => sum + k.ms, 0) }];
}
