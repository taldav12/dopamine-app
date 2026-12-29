import { ArtistStat, buildStatsReport, dayOfYear, SongTotalsRow } from '../../app/services/play-history/play-stats';
import {
    buildRace,
    buildRecap,
    countUp,
    dateName,
    enoughForRecap,
    genreNote,
    listeningAge,
    longTime,
    raceStepAt,
    recapIsNew,
    RecapInput,
    recapYear,
    shareWords,
    storyMs,
} from './recap';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** The day of 2026 (0 is 1 January). */
const day = (month: number, date: number): number => dayOfYear(2026, Date.UTC(2026, month - 1, date, 12), 0);

const artist = (name: string): ArtistStat => ({ key: name.toLowerCase(), artist: name, path: name, songs: 1 }) as ArtistStat;

/** Minutes per day from 4 December, per artist. */
function race(perArtist: Record<string, number[]>, last: number = day(12, 28)): ReturnType<typeof buildRace> {
    const perDay = new Map(
        Object.entries(perArtist).map(([name, minutes]) => {
            const line = new Array<number>(365).fill(0);
            minutes.forEach((m, i) => (line[day(12, 4) + i] = m * MIN));
            return [name.toLowerCase(), line];
        }),
    );
    return buildRace(2026, Object.keys(perArtist).map(artist), perDay, last);
}

function row(path: string, artistName: string, genre: string, minutes: number): SongTotalsRow {
    return {
        path,
        title: path,
        fileName: path,
        album: 'Album',
        albumArtists: `;${artistName};`,
        artists: `;${artistName};`,
        genres: `;${genre};`,
        plays: Math.ceil(minutes / 4),
        playtimeMs: minutes * MIN,
        skips: 0,
        rated: 0,
        lastPlayed: 0,
    };
}

function input(more: Partial<RecapInput> = {}): RecapInput {
    const report = buildStatsReport([
        row('a', 'Tool', 'Metal', 90),
        row('b', 'Toto', 'Rock', 60),
        row('c', 'Train', 'Pop', 30),
        row('d', 'Unknown', 'Pop', 120),
    ]);
    const days = report.songs.flatMap((s) => [
        { path: s.path, day: day(12, 5), ms: s.playtimeMs / 3 },
        { path: s.path, day: day(12, 9), ms: (s.playtimeMs * 2) / 3 },
    ]);
    return { year: 2026, report, days, startedThisYear: true, today: day(12, 29), releaseYear: () => 2003, ...more };
}

describe('Year recap', () => {
    it('comes out on 20 December, shows on Home until the end of January and in Stats until the next one', () => {
        const at = (y: number, m: number, d: number): [number, boolean] => {
            const now = new Date(y, m - 1, d, 12);
            return [recapYear(now), recapIsNew(now)];
        };
        expect(at(2026, 12, 19)).toEqual([2025, false]);
        expect(at(2026, 12, 20)).toEqual([2026, true]);
        expect(at(2027, 1, 31)).toEqual([2026, true]);
        expect(at(2027, 2, 1)).toEqual([2026, false]);
        expect(enoughForRecap({ playtimeMs: 59 * MIN, songs: 20 })).toBe(false);
        expect(enoughForRecap({ playtimeMs: 60 * MIN, songs: 4 })).toBe(false);
        expect(enoughForRecap({ playtimeMs: 60 * MIN, songs: 5 })).toBe(true);
    });

    it('knows the day of the year by the clock where the listen happened', () => {
        expect(dayOfYear(2026, Date.UTC(2026, 0, 1, 23), 0)).toBe(0);
        expect(dayOfYear(2026, Date.UTC(2026, 0, 1, 23), 120)).toBe(1);
        // Still last year there, but it counts in this one.
        expect(dayOfYear(2026, Date.UTC(2026, 0, 1, 1), -300)).toBe(0);
        expect(dayOfYear(2026, Date.UTC(2026, 11, 31, 23), 120)).toBe(364);
        expect(dateName(2026, day(12, 9))).toBe('9 December');
        expect(dateName(2028, 60, true)).toBe('1 Mar');
    });

    it('says how the top genre won', () => {
        const note = (...ms: number[]): string =>
            genreNote(
                ms.map((m, i) => ({ name: ['Metal', 'Rock', 'Pop'][i], ms: m })),
                100,
            );
        expect(note(30, 28)).toBe('But only just: Rock is two points behind.');
        expect(note(30, 29)).toBe('But only just: Rock is one point behind.');
        expect(note(30, 30)).toBe('But only just: Rock is right behind.');
        expect(note(40, 30)).toBe('40% of your listening. Rock came second.');
        expect(note(60, 20)).toBe('At least twice as much as Rock, in second place.');
        expect(note(97)).toBe('97% of your listening.');
        expect(note()).toBe('');
    });

    it('writes times and shares in words', () => {
        expect(longTime(185 * MIN)).toBe('3 hours and 5 minutes');
        expect(longTime(61 * MIN)).toBe('1 hour and 1 minute');
        expect(longTime(35 * MIN)).toBe('35 minutes');
        expect(longTime(2 * HOUR)).toBe('2 hours');
        expect([0.18, 0.25, 0.33, 0.47, 0.5, 0.8].map((s) => shareWords(s).replace(' of your listening is from', ''))).toEqual([
            '18%',
            'A quarter',
            'A third',
            'Nearly half',
            'Half',
            'More than half',
        ]);
    });

    it('runs the race day by day, slower when the lead changes', () => {
        const r = race({ 'Linkin Park': [5, 40, 0, 0, 60], Tool: [10, 0, 0, 0, 70], Toto: [0, 0, 0, 0, 10] }, day(12, 8))!;
        expect(r.steps.map((s) => s.date)).toEqual(['4 December', '5 December', '6 December', '7 December', '8 December']);
        expect(r.steps[0].call).toBe('Tool is off to an early start.');
        expect(r.steps[0].rows.map((x) => x.place)).toEqual([1, 0, 2]);
        expect(r.steps[1].call).toBe('Linkin Park took the lead on 5 December and kept it.');
        expect(r.steps[1].pace).toBe(1500);
        expect(r.steps[2].pace).toBe(200);
        expect(r.steps[4].rows[0]).toEqual({ time: '105m', width: 100, place: 0 });
        expect(raceStepAt(r, 0)).toBe(r.steps[0]);
        expect(raceStepAt(r, r.steps[2].at)).toBe(r.steps[2]);
        expect(raceStepAt(r, Number.MAX_SAFE_INTEGER)).toBe(r.steps[4]);
    });

    it('tells who came back and who led all along', () => {
        const back = race({ A: [10, 0, 0, 30], B: [5, 20, 0, 0] }, day(12, 7))!;
        expect(back.steps.map((s) => s.call)).toEqual([
            'A is off to an early start.',
            'B takes the lead.',
            'B takes the lead.',
            'A took it back on 7 December.',
        ]);
        const all = race({ A: [10, 1, 1, 1], B: [5, 1, 1, 1] }, day(12, 7))!;
        expect(all.steps[1].call).toBe('A is off to an early start.');
        expect(all.steps[3].call).toBe('A led from start to finish.');
        // Drawing level doesn't take the lead.
        expect(race({ A: [5, 5, 10, 9], B: [10, 0, 0, 0] }, day(12, 7))!.steps[1].rows[1].place).toBe(0);
    });

    it('needs two artists and four days for a race', () => {
        expect(race({ A: [10, 1, 1, 1, 1], B: [5] })).toBeDefined();
        expect(buildRace(2026, [artist('A')], new Map([['a', [MIN, MIN, MIN, MIN]]]), 3)).toBeUndefined();
        expect(race({ A: [10], B: [5] }, day(12, 6))).toBeUndefined();
    });

    it('goes week by week through a whole year, in about 20 seconds at most', () => {
        const names = ['A', 'B', 'C', 'D', 'E'];
        // The lead changes all the time.
        const lines = names.map((n, i): [string, number[]] => [
            n.toLowerCase(),
            Array.from({ length: 365 }, (_, d) => (Math.floor(d / 7) % 5 === i ? (d + 30) * MIN : 0)),
        ]);
        const r = buildRace(2026, names.map(artist), new Map(lines), 364)!;
        expect(r.steps.length).toBe(53);
        expect(r.steps[52].date).toBe('31 December');
        expect(r.steps[52].rows[4].time).toMatch(/h/);
        expect(r.durationMs).toBeLessThan(20_000);
        const at = r.steps.map((s) => s.at);
        expect(at).toEqual([...at].sort((a, b) => a - b));
    });

    it('names the day the lead changed, also between two weekly steps', () => {
        const line = (days: Record<number, number>): number[] => Array.from({ length: 365 }, (_, d) => (days[d] ?? 0) * MIN);
        const perDay = new Map([
            ['a', line({ 0: 10, [day(11, 18)]: 50 })],
            ['b', line({ 0: 20, 100: 20 })],
        ]);
        const steps = buildRace(2026, [artist('A'), artist('B')], perDay, 364)!.steps;
        expect(steps[steps.length - 1].call).toBe('A took the lead on 18 November and kept it.');
    });

    it('takes the listening age from the busiest five release years', () => {
        const songs = [2001, 2003, 2005].map((releaseYear) => ({ releaseYear, ms: 20 * MIN }));
        songs.push({ releaseYear: 1981, ms: 30 * MIN }, { releaseYear: 0, ms: 10 * MIN }, { releaseYear: 2031, ms: MIN });
        const age = listeningAge(2026, songs, 101 * MIN)!;
        expect([age.from, age.to, age.age]).toEqual([2001, 2005, 41]);
        expect(age.share).toBe('More than half of your listening is from');
        expect(age.bars.filter((b) => b.on).length).toBe(5);
        expect(age.ticks.filter((t) => t.on).map((t) => t.year)).toEqual([2003]);
        expect(age.ticks.every((t) => t.left > 0 && t.left < 100)).toBe(true);
    });

    it('has no listening age when the release years are mostly missing, and sensible ones at the ends', () => {
        const only = (releaseYear: number): number | undefined => listeningAge(2026, [{ releaseYear, ms: MIN }], MIN)?.age;
        expect(listeningAge(2026, [{ releaseYear: 2000, ms: MIN }], 3 * MIN)).toBeUndefined();
        expect(only(2026)).toBe(20);
        expect(only(1925)).toBe(100);
    });

    it('puts the stories together', () => {
        const r = buildRecap(input());
        expect(r.stories).toEqual(['intro', 'minutes', 'genre', 'songs', 'race', 'artist', 'age', 'share']);
        expect(r.minutes).toBe(300);
        expect(r.minutesNote).toBe('That’s 5 hours since 5 December, when Dopamine started counting.');
        expect(r.bars?.title).toBe('Biggest day: 9 December');
        expect(r.bars?.bars.length).toBe(25);
        // Songs without an artist don't make one.
        expect(r.artists.map((a) => a.artist)).toEqual(['Tool', 'Toto', 'Train']);
        expect(r.artistNote).toBe('1 hour and 30 minutes together, from your first play on 5 December.');
        expect(r.genres[0].name).toBe('Pop');
        for (const s of r.stories) expect(storyMs(s, r) === 0).toBe(s === 'intro' || s === 'share');
    });

    it('leaves out what it has no numbers for', () => {
        // Only a yearly total was kept, nobody knows when the songs came out, and no genres.
        const report = buildStatsReport([row('a', 'Tool', '', 3000)]);
        const r = buildRecap(input({ report, days: [], releaseYear: () => 0 }));
        expect(r.stories).toEqual(['intro', 'minutes', 'songs', 'artist', 'share']);
        expect(r.bars).toBeUndefined();
        expect(r.minutesNote).toBe('That’s 2 full days of music.');
        expect(r.artistNote).toBe('50 hours together, over 750 plays.');
    });

    it('shows months instead of days for a long year', () => {
        const base = input();
        const days = base.report.songs.map((s, i) => ({ path: s.path, day: day(2 + i * 3, 10), ms: s.playtimeMs }));
        const r = buildRecap({ ...base, days });
        expect(r.bars?.bars.length).toBe(11);
        expect([r.bars?.from, r.bars?.to]).toEqual(['Feb', 'Dec']);
        expect(r.bars?.title).toBe('Biggest month: February');
        expect(r.bars?.sub).toBe('2h. Biggest day: 10 February, 2h');
    });

    it('counts up to the number', () => {
        expect([0, 200, 1900, 9000].map((t) => countUp(2536, t, 200, 1700))).toEqual([0, 0, 2536, 2536]);
    });
});
