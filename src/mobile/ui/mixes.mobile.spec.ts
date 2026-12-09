import { agoLabel, buildMixes, dayKey, MixInput, MixPlays, MixSong, seededShuffle } from './mixes';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 9, 12).getTime();

function song(path: string, artist: string, genre: string, over: Partial<MixSong> = {}): MixSong {
    return { path, artist, genre, love: 0, addedMs: NOW - 400 * DAY, ...over };
}

function plays(n: number, lastPlayed: number, over: Partial<MixPlays> = {}): MixPlays {
    return { plays: n, playtimeMs: n * 200_000, skips: 0, rated: n, lastPlayed, ...over };
}

/** A library of `n` songs per genre, the first `liked` of each played a few times. */
function library(genres: string[], n: number, liked: number): MixInput {
    const songs: MixSong[] = [];
    const allTime = new Map<string, MixPlays>();
    for (const g of genres) {
        for (let i = 0; i < n; i++) {
            const path = `/${g}/${i}.mp3`;
            songs.push(song(path, `${g} artist ${i % 4}`, g));
            if (i < liked) allTime.set(path, plays(3 + i, NOW - 2 * DAY));
        }
    }
    return { songs, allTime, month: new Map(), now: NOW };
}

describe('daily mixes', () => {
    it('makes one mix per genre you listen to, the most liked first', () => {
        const input = library(['Rock', 'Jazz', 'Pop'], 40, 10);
        // Pop gets more listening.
        for (let i = 0; i < 10; i++) input.allTime.set(`/Pop/${i}.mp3`, plays(50, NOW - DAY));
        const { daily } = buildMixes(input);
        expect(daily.map((m) => m.title)).toEqual(['Pop', 'Jazz', 'Rock']);
        expect(daily.map((m) => m.number)).toEqual([1, 2, 3]);
        for (const m of daily) {
            expect(m.paths).toHaveLength(30);
            expect(new Set(m.paths).size).toBe(30);
            expect(m.paths.every((p) => p.startsWith(`/${m.title}/`))).toBe(true);
            // Mostly songs you like, some you rarely play.
            const likedCount = m.paths.filter((p) => input.allTime.has(p)).length;
            expect(likedCount).toBe(10);
        }
        expect(daily[0].subtitle).toMatch(/^Pop artist \d, Pop artist \d and more$/);
    });

    it('skips genres with too few songs you like, and songs you usually skip', () => {
        const input = library(['Rock', 'Jazz'], 30, 8);
        for (let i = 0; i < 8; i++) input.allTime.set(`/Jazz/${i}.mp3`, plays(1, NOW - DAY));
        input.allTime.set('/Rock/0.mp3', plays(10, NOW - DAY, { skips: 8, rated: 10 }));
        // Jazz: only one play each, so after the skips rule it still counts; make it too few.
        for (let i = 3; i < 8; i++) input.allTime.delete(`/Jazz/${i}.mp3`);
        const titles = buildMixes(input).daily.map((m) => m.title);
        expect(titles[0]).toBe('Rock');
        expect(titles).not.toContain('Jazz');
        expect(buildMixes(input).daily[0].paths).not.toContain('/Rock/0.mp3');
    });

    it('falls back to artists when songs have no genres', () => {
        const input = library([''], 0, 0);
        for (const artist of ['A', 'B', 'C']) {
            for (let i = 0; i < 10; i++) {
                const path = `/${artist}/${i}.mp3`;
                input.songs.push(song(path, artist, ''));
                input.allTime.set(path, plays(2, NOW - DAY));
            }
        }
        const { daily } = buildMixes(input);
        expect(daily.map((m) => m.title).sort()).toEqual(['A', 'B', 'C']);
        expect(daily[0].paths).toHaveLength(10);
    });

    it('changes from day to day but not within a day', () => {
        const input = library(['Rock'], 80, 40);
        const morning = buildMixes(input).daily[0].paths;
        const evening = buildMixes({ ...input, now: NOW + 6 * 60 * 60 * 1000 }).daily[0].paths;
        const tomorrow = buildMixes({ ...input, now: NOW + DAY }).daily[0].paths;
        expect(evening).toEqual(morning);
        expect(tomorrow).not.toEqual(morning);
    });

    it('makes nothing for a library with no listening yet', () => {
        expect(buildMixes(library(['Rock'], 50, 0)).daily).toEqual([]);
    });
});

describe('On Repeat', () => {
    it('lists the most played songs of the last 30 days', () => {
        const input = library(['Rock'], 10, 0);
        input.month = new Map([
            ['/Rock/1.mp3', plays(9, NOW)],
            ['/Rock/2.mp3', plays(4, NOW)],
            ['/Rock/3.mp3', plays(6, NOW)],
            ['/Rock/4.mp3', plays(2, NOW)],
            ['/Rock/5.mp3', plays(3, NOW)],
            ['/Rock/6.mp3', plays(1, NOW)],
            ['/gone.mp3', plays(20, NOW)],
        ]);
        expect(buildMixes(input).onRepeat?.paths).toEqual(['/Rock/1.mp3', '/Rock/3.mp3', '/Rock/2.mp3', '/Rock/5.mp3', '/Rock/4.mp3']);
    });

    it('waits until there are a few songs', () => {
        const input = library(['Rock'], 10, 0);
        input.month = new Map([['/Rock/1.mp3', plays(9, NOW)]]);
        expect(buildMixes(input).onRepeat).toBeUndefined();
    });
});

describe('Forgotten favorites', () => {
    it('lists hearted songs not played for 3 months, longest forgotten first', () => {
        const input = library(['Rock'], 6, 0);
        input.songs[0].love = 1; // played 4 months ago
        input.songs[1].love = 1; // played last week
        input.songs[2].love = 1; // played a year ago
        input.songs[3].love = 1; // never played, in the library for over a year
        input.songs[4].love = 1; // never played, added last month
        input.songs[4].addedMs = NOW - 30 * DAY;
        input.songs[5].love = 0; // not hearted
        input.allTime.set('/Rock/0.mp3', plays(5, NOW - 120 * DAY));
        input.allTime.set('/Rock/1.mp3', plays(5, NOW - 7 * DAY));
        input.allTime.set('/Rock/2.mp3', plays(5, NOW - 365 * DAY));
        input.allTime.set('/Rock/5.mp3', plays(5, NOW - 365 * DAY));
        expect(buildMixes(input).forgotten?.paths).toEqual(['/Rock/2.mp3', '/Rock/0.mp3', '/Rock/3.mp3']);
    });

    it('is left out when nothing is forgotten', () => {
        expect(buildMixes(library(['Rock'], 5, 5)).forgotten).toBeUndefined();
    });
});

describe('helpers', () => {
    it('shuffles the same way for the same seed', () => {
        const xs = Array.from({ length: 20 }, (_, i) => i);
        expect(seededShuffle(xs, 'a')).toEqual(seededShuffle(xs, 'a'));
        expect(seededShuffle(xs, 'a')).not.toEqual(seededShuffle(xs, 'b'));
        expect([...seededShuffle(xs, 'a')].sort((a, b) => a - b)).toEqual(xs);
    });

    it('names days and time ago', () => {
        expect(dayKey(NOW)).toBe('2026-12-9');
        expect(agoLabel(NOW - 5 * DAY, NOW)).toBe('5 days ago');
        expect(agoLabel(NOW - 40 * DAY, NOW)).toBe('1 month ago');
        expect(agoLabel(NOW - 150 * DAY, NOW)).toBe('4 months ago');
        expect(agoLabel(NOW - 400 * DAY, NOW)).toBe('1 year ago');
        expect(agoLabel(0, NOW)).toBe('');
    });
});
