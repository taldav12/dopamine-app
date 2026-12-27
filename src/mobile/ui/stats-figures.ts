import { formatPlaytime, StatsExtras, StatsPeriod, StatsReport } from '../../app/services/play-history/play-stats';
import { splitColors } from './genre-split';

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

/** One piece of the genre bar. */
export interface GenrePiece {
    name: string;
    ms: number;
    color: string;
}

const OTHER_COLOR = '#85858a';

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

/** The genre bar: the top main genres (each song counts once) and the rest. `colors` remembers which color a genre has. */
export function genrePieces(r: StatsReport, colors: Map<string, string>): GenrePiece[] {
    const top = r.mainGenres.slice(0, TOP).filter((g) => g.playtimeMs > 0);
    if (top.length === 0) return [];
    const picked = splitColors(
        top.map((g) => g.genre),
        colors,
    );
    const pieces = top.map((g, i) => ({ name: g.genre, ms: g.playtimeMs, color: picked[i] }));
    const other = r.playtimeMs - top.reduce((sum, g) => sum + g.playtimeMs, 0);
    // Under half a percent it would read "0%".
    if (other > r.playtimeMs / 200) pieces.push({ name: 'Other', ms: other, color: OTHER_COLOR });
    return pieces;
}
