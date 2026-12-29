import {
    ArtistStat,
    DayOfYear,
    daysInYear,
    formatPlaytime,
    SongStat,
    StatsReport,
    UNKNOWN,
} from '../../app/services/play-history/play-stats';
import { EQ_BLOCKS, GenrePiece, genrePieces, playsText, TOP } from './stats-figures';

/**
 * The year recap: which year is out, and everything its stories say. The stories themselves are in
 * recap-stories.component.ts.
 */

/** A year's recap comes out on this day of December. */
const OUT_ON = 20;
/** Less than this doesn't make a recap. */
const MIN_PLAYTIME_MS = 60 * 60_000;
const MIN_SONGS = 5;
/** Up to this many days are drawn one bar per day, more than that one per month. */
const MAX_DAY_BARS = 62;
/** Up to this many days the race goes day by day, more than that week by week. */
const MAX_DAY_STEPS = 45;
/** The race never takes longer than this, however long the year was. */
const MAX_RACE_MS = 16_000;
/** Before its first step, and at the end to read the result. */
const RACE_START_MS = 1100;
const RACE_END_MS = 2500;

export type StoryKind = 'intro' | 'minutes' | 'genre' | 'songs' | 'race' | 'artist' | 'age' | 'share';

export interface RecapInput {
    year: number;
    /** The year's report, with the genres on the tree. */
    report: StatsReport;
    /** Listening per song and day. May cover less than the report when old listens were only kept as totals. */
    days: DayOfYear[];
    /** The app started keeping history in this year. */
    startedThisYear: boolean;
    /** The day of the year it is now, or the year's last one. */
    today: number;
    releaseYear: (path: string) => number;
}

export interface RecapBars {
    title: string;
    sub: string;
    /** Heights in percent of the tallest. */
    bars: Array<{ height: number; top: boolean }>;
    from: string;
    to: string;
    label: string;
}

export interface RaceStep {
    /** When it comes, in ms from the start of the story. */
    at: number;
    /** How long the bars take to get there. */
    pace: number;
    date: string;
    /** Per artist, as in Race.artists. */
    rows: Array<{ time: string; width: number; place: number }>;
    call: string;
}

export interface Race {
    /** In the order they finish. */
    artists: ArtistStat[];
    steps: RaceStep[];
    durationMs: number;
}

export interface ListeningAge {
    age: number;
    from: number;
    to: number;
    /** "A quarter of your listening is from" */
    share: string;
    /** Per release year, heights in percent of the tallest. */
    bars: Array<{ height: number; on: boolean }>;
    /** Where the years are written, in percent from the left. */
    ticks: Array<{ year: number; left: number; on: boolean }>;
}

export interface Recap {
    year: number;
    report: StatsReport;
    minutes: number;
    minutesNote: string;
    bars?: RecapBars;
    genres: GenrePiece[];
    genreNote: string;
    songs: SongStat[];
    race?: Race;
    artists: ArtistStat[];
    artistNote: string;
    age?: ListeningAge;
    stories: StoryKind[];
}

// ---- When it's there ----

/** The newest year whose recap is out: this year's from 20 December, until then last year's. */
export function recapYear(now: Date): number {
    return now.getMonth() === 11 && now.getDate() >= OUT_ON ? now.getFullYear() : now.getFullYear() - 1;
}

/** Home shows the card until the end of January. */
export function recapIsNew(now: Date): boolean {
    return now.getMonth() === 0 || (now.getMonth() === 11 && now.getDate() >= OUT_ON);
}

export function enoughForRecap(size: { playtimeMs: number; songs: number }): boolean {
    return size.playtimeMs >= MIN_PLAYTIME_MS && size.songs >= MIN_SONGS;
}

// ---- Words ----

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function monthAndDate(year: number, day: number): { month: number; date: number } {
    const d = new Date(Date.UTC(year, 0, 1 + day));
    return { month: d.getUTCMonth(), date: d.getUTCDate() };
}

/** "9 December" */
export function dateName(year: number, day: number, short: boolean = false): string {
    const { month, date } = monthAndDate(year, day);
    return `${date} ${short ? MONTHS[month].slice(0, 3) : MONTHS[month]}`;
}

function count(n: number, one: string): string {
    return `${n.toLocaleString('en-US')} ${n === 1 ? one : one + 's'}`;
}

/** "3 hours and 5 minutes" */
export function longTime(ms: number): string {
    const minutes = Math.max(1, Math.round(ms / 60_000));
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return count(m, 'minute');
    return m === 0 ? count(h, 'hour') : `${count(h, 'hour')} and ${count(m, 'minute')}`;
}

/** "A quarter of your listening is from" */
export function shareWords(share: number): string {
    const pct = Math.round(share * 100);
    const words =
        pct >= 56
            ? 'More than half'
            : pct >= 48
              ? 'Half'
              : pct >= 45
                ? 'Nearly half'
                : pct >= 31 && pct <= 35
                  ? 'A third'
                  : pct >= 23 && pct <= 27
                    ? 'A quarter'
                    : `${pct}%`;
    return `${words} of your listening is from`;
}

const SMALL = ['no', 'one', 'two', 'three'];

/** How the top genre won. */
export function genreNote(genres: Array<{ name: string; ms: number }>, totalMs: number): string {
    const [first, second] = genres;
    if (!first || totalMs <= 0) return '';
    const pct = (ms: number): number => Math.round((ms / totalMs) * 100);
    if (!second) return `${pct(first.ms)}% of your listening.`;
    const gap = pct(first.ms) - pct(second.ms);
    if (gap === 0) return `But only just: ${second.name} is right behind.`;
    if (gap <= 3) return `But only just: ${second.name} is ${SMALL[gap]} ${gap === 1 ? 'point' : 'points'} behind.`;
    if (first.ms >= second.ms * 2) return `At least twice as much as ${second.name}, in second place.`;
    return `${pct(first.ms)}% of your listening. ${second.name} came second.`;
}

function minutesNote(ms: number, since: string): string {
    const hours = Math.floor(ms / 3_600_000);
    if (since) return `That’s ${count(hours, 'hour')} since ${since}, when Dopamine started counting.`;
    return `That’s ${hours >= 48 ? count(Math.floor(hours / 24), 'full day') : count(hours, 'hour')} of music.`;
}

// ---- Listening per day ----

function buildBars(year: number, totals: number[], first: number, last: number): RecapBars | undefined {
    const max = Math.max(...totals);
    if (!(max > 0) || last - first < 2) return undefined;
    const best = totals.indexOf(max);
    const height = (ms: number, of: number): number => Math.max(2, Math.round((ms / of) * 100));
    if (last - first < MAX_DAY_BARS) {
        return {
            title: `Biggest day: ${dateName(year, best)}`,
            sub: `${formatPlaytime(max)} in one day`,
            bars: totals.slice(first, last + 1).map((ms, i) => ({ height: height(ms, max), top: first + i === best })),
            from: dateName(year, first, true),
            to: dateName(year, last, true),
            label: `Your listening per day, ${dateName(year, first)} to ${dateName(year, last)}`,
        };
    }
    const from = monthAndDate(year, first).month;
    const to = monthAndDate(year, last).month;
    const months = new Array<number>(to - from + 1).fill(0);
    totals.forEach((ms, day) => {
        const m = monthAndDate(year, day).month;
        if (m >= from && m <= to) months[m - from] += ms;
    });
    const top = Math.max(...months);
    const topAt = months.indexOf(top);
    return {
        title: `Biggest month: ${MONTHS[from + topAt]}`,
        sub: `${formatPlaytime(top)}. Biggest day: ${dateName(year, best)}, ${formatPlaytime(max)}`,
        bars: months.map((ms, i) => ({ height: height(ms, top), top: i === topAt })),
        from: MONTHS[from].slice(0, 3),
        to: MONTHS[to].slice(0, 3),
        label: `Your listening per month, ${MONTHS[from]} to ${MONTHS[to]}`,
    };
}

// ---- The race for number 1 ----

/** The top artists' listening time adding up over the year, day by day or week by week. */
export function buildRace(year: number, artists: ArtistStat[], perDay: Map<string, number[]>, last: number): Race | undefined {
    if (artists.length < 2) return undefined;
    const lines = artists.map((a) => perDay.get(a.key) ?? []);
    const first = Math.min(...lines.map((l) => l.findIndex((ms) => ms > 0)).filter((d) => d >= 0));
    if (!Number.isFinite(first)) return undefined;
    const stride = last - first < MAX_DAY_STEPS ? 1 : 7;
    const ends: number[] = [];
    // Counted back from the last day, so that one is always in.
    for (let day = last; day >= first; day -= stride) ends.unshift(day);
    if (ends.length < 4) return undefined;

    const sumsOn = (end: number): number[] =>
        lines.map((l) => {
            let sum = 0;
            for (let d = 0; d <= end; d++) sum += l[d] ?? 0;
            return sum;
        });
    const sums = ends.map(sumsOn);
    /** The day in the step when the artist got in front for good. */
    const leadDay = (step: number, a: number): string => {
        let day = ends[step];
        const after = ends[step - 1] ?? first - 1;
        while (day - 1 > after && sumsOn(day - 1).every((ms, i, all) => i === a || ms < all[a])) day--;
        return dateName(year, day);
    };
    const final = sums[sums.length - 1];
    const max = Math.max(...final);
    // Long races count in hours, short ones in minutes.
    const time = (ms: number): string => (max >= 10 * 3_600_000 ? formatPlaytime(ms) : `${Math.round(ms / 60_000)}m`);

    const steps: RaceStep[] = [];
    const led = new Set<number>();
    let leader = -1;
    let lastChange = -1;
    sums.forEach((ms, i) => {
        // Whoever is in front stays there when someone else draws level.
        const order = artists.map((_, a) => a).sort((a, b) => ms[b] - ms[a] || Number(b === leader) - Number(a === leader) || a - b);
        const date = dateName(year, ends[i]);
        const changed = order[0] !== leader;
        let call = steps[i - 1]?.call ?? '';
        if (changed) {
            leader = order[0];
            const name = artists[leader].artist;
            call =
                i === 0
                    ? `${name} is off to an early start.`
                    : led.has(leader)
                      ? `${name} is back in front on ${leadDay(i, leader)}.`
                      : `${name} takes the lead.`;
            led.add(leader);
            lastChange = i;
        }
        const before = sums[i - 1] ?? ms.map(() => 0);
        const jump = max > 0 ? Math.max(...ms.map((m, a) => m - before[a])) / max : 0;
        steps.push({
            at: 0,
            pace: i === 0 ? 300 : changed ? 1500 : jump > 0.11 ? 800 : jump > 0.016 ? 420 : 200,
            date,
            rows: ms.map((m, a) => ({ time: time(m), width: max > 0 ? Math.round((m / max) * 1000) / 10 : 0, place: order.indexOf(a) })),
            call,
        });
    });
    const winner = artists[leader].artist;
    const decided = leadDay(lastChange, leader);
    const ending =
        led.size === 1 && lastChange === 0
            ? `${winner} led from start to finish.`
            : led.size > 1 && steps[lastChange].call.includes('back in front')
              ? `${winner} took it back on ${decided}.`
              : `${winner} took the lead on ${decided} and kept it.`;
    if (lastChange === 0) steps[steps.length - 1].call = ending;
    else for (const s of steps.slice(lastChange)) s.call = ending;

    const total = steps.slice(1).reduce((sum, s) => sum + s.pace, 0);
    const squeeze = Math.min(1, MAX_RACE_MS / Math.max(1, total));
    let at = RACE_START_MS;
    for (const s of steps.slice(1)) {
        s.pace = Math.round(s.pace * squeeze);
        s.at = at;
        at += s.pace;
    }
    return { artists, steps, durationMs: at + RACE_END_MS };
}

// ---- Listening age ----

/**
 * The five release years you listened to most, taken as the music of when you were 16 to 21.
 * Undefined when too little of the music says when it came out.
 */
export function listeningAge(year: number, songs: Array<{ releaseYear: number; ms: number }>, totalMs: number): ListeningAge | undefined {
    const perYear = new Map<number, number>();
    let known = 0;
    for (const s of songs) {
        if (!Number.isInteger(s.releaseYear) || s.releaseYear < 1900 || s.releaseYear > year || !(s.ms > 0)) continue;
        perYear.set(s.releaseYear, (perYear.get(s.releaseYear) ?? 0) + s.ms);
        known += s.ms;
    }
    if (known <= 0 || known < totalMs / 2) return undefined;
    const ms = (y: number): number => perYear.get(y) ?? 0;
    let from = 0;
    let best = -1;
    for (let y = Math.min(year - 4, ...perYear.keys()); y <= year - 4; y++) {
        const sum = ms(y) + ms(y + 1) + ms(y + 2) + ms(y + 3) + ms(y + 4);
        // On a tie the newer years: the younger age.
        if (sum >= best) {
            best = sum;
            from = y;
        }
    }
    const to = from + 4;

    // A few very old songs don't squeeze everything else together.
    let start = Math.min(...perYear.keys());
    for (let before = 0; before + ms(start) < known / 100; start++) before += ms(start);
    start = Math.min(start, from - 2, year - 24);
    const years = Array.from({ length: year - start + 1 }, (_, i) => start + i);
    const max = Math.max(...years.map(ms));
    const left = (y: number): number => ((y - start + 0.5) / years.length) * 100;
    const mid = from + 2;
    const every = years.length > 60 ? 20 : years.length > 28 ? 10 : 5;
    const ticks = years
        .filter((y) => y % every === 0 && Math.abs(left(y) - left(mid)) > 13 && left(y) > 4 && left(y) < 96)
        .map((y) => ({ year: y, left: left(y), on: false }));
    return {
        age: Math.min(100, year - from + 16),
        from,
        to,
        share: shareWords(best / totalMs),
        bars: years.map((y) => ({ height: Math.max(2, Math.round((ms(y) / max) * 100)), on: y >= from && y <= to })),
        ticks: [...ticks, { year: mid, left: left(mid), on: true }],
    };
}

// ---- All of it ----

export function buildRecap(input: RecapInput): Recap {
    const { year, report, days } = input;
    const length = daysInYear(year);
    const totals = new Array<number>(length).fill(0);
    const artistOf = new Map(report.songs.map((s) => [s.path, s.artistKey]));
    const perArtist = new Map<string, number[]>();
    let covered = 0;
    for (const { path, day, ms } of days) {
        totals[day] += ms;
        covered += ms;
        const key = artistOf.get(path);
        if (key == undefined) continue;
        const line = perArtist.get(key) ?? new Array<number>(length).fill(0);
        line[day] += ms;
        perArtist.set(key, line);
    }
    // Without nearly every listen, the days and the race would tell another story than the totals.
    const hasDays = covered >= report.playtimeMs * 0.95;
    const first = Math.max(
        0,
        totals.findIndex((ms) => ms > 0),
    );
    const last = Math.max(input.today, first);
    // Counting from the first week of January is counting the whole year.
    const since = hasDays && input.startedThisYear && first > 6;

    const artists = report.artists.filter((a) => a.artist !== UNKNOWN).slice(0, TOP);
    const top = artists[0];
    const firstPlay = top ? (perArtist.get(top.key) ?? []).findIndex((ms) => ms > 0) : -1;
    const genres = genrePieces(report)
        .filter((g) => g.name !== 'Other')
        .slice(0, TOP);
    const tallest = Math.max(1, ...genres.map((g) => g.ms));

    const recap: Recap = {
        year,
        report,
        minutes: Math.round(report.playtimeMs / 60_000),
        minutesNote: minutesNote(report.playtimeMs, since ? dateName(year, first) : ''),
        bars: hasDays ? buildBars(year, totals, first, last) : undefined,
        genres: genres.map((g) => ({ ...g, lit: Math.max(1, Math.round((g.ms / tallest) * EQ_BLOCKS)) })),
        genreNote: genreNote(
            genres.map((g) => ({ name: g.label, ms: g.ms })),
            report.playtimeMs,
        ),
        songs: report.songs.slice(0, TOP),
        race: hasDays ? buildRace(year, artists, perArtist, last) : undefined,
        artists,
        artistNote: !top
            ? ''
            : since && firstPlay >= 0
              ? `${longTime(top.playtimeMs)} together, from your first play on ${dateName(year, firstPlay)}.`
              : `${longTime(top.playtimeMs)} together, over ${playsText(top.plays)}.`,
        age: listeningAge(
            year,
            report.songs.map((s) => ({ releaseYear: input.releaseYear(s.path), ms: s.playtimeMs })),
            report.playtimeMs,
        ),
        stories: [],
    };
    const has: Record<StoryKind, boolean> = {
        intro: true,
        minutes: true,
        genre: recap.genres.length > 0,
        songs: recap.songs.length > 0,
        race: !!recap.race,
        artist: !!top,
        age: !!recap.age,
        share: true,
    };
    const order: StoryKind[] = ['intro', 'minutes', 'genre', 'songs', 'race', 'artist', 'age', 'share'];
    return { ...recap, stories: order.filter((s) => has[s]) };
}

/** How long a story stays, in ms. 0: until a tap. */
export function storyMs(kind: StoryKind, recap: Recap): number {
    if (kind === 'race') return recap.race?.durationMs ?? 0;
    return { intro: 0, minutes: 7000, genre: 8000, songs: 9000, artist: 7000, age: 9000, share: 0 }[kind];
}

/** A number counting up from `from` ms on, slowing down at the end. */
export function countUp(to: number, elapsed: number, from: number, duration: number): number {
    const at = Math.max(0, Math.min(1, (elapsed - from) / duration));
    return Math.round(to * (1 - (1 - at) ** 3));
}

/** The race's step at a moment of its story. */
export function raceStepAt(race: Race, elapsed: number): RaceStep {
    let step = race.steps[0];
    for (const s of race.steps.slice(1)) if (s.at <= elapsed) step = s;
    return step;
}
