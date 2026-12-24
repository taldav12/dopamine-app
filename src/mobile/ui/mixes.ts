/**
 * Mixes made from your own listening: a few daily mixes grouped by genre (or by artist when
 * the songs have no genres), On Repeat (most played in the last 30 days) and Forgotten
 * favorites (hearted songs you haven't played in a while). Plain functions, so they're easy to
 * test; MixesService feeds them the library and play history.
 */

const DAY = 24 * 60 * 60 * 1000;
/** A hearted song counts as forgotten after this long without a play. */
export const FORGOTTEN_AFTER_MS = 90 * DAY;
const MIX_SIZE = 30;
const MAX_DAILY_MIXES = 5;
const MIN_DAILY_MIXES = 3;
/** A group needs at least this many songs you like to become a mix. */
const MIN_FAVORITES_FOR_MIX = 6;
const ON_REPEAT_SIZE = 30;
const ON_REPEAT_MIN = 5;
const FORGOTTEN_MAX = 100;

export interface MixSong {
    path: string;
    /** The main artist, as the app shows it. */
    artist: string;
    /** The song's first genre ('' if none). */
    genre: string;
    love: number;
    /** When the song was added to the library, in ms (0 if unknown). */
    addedMs: number;
}

export interface MixPlays {
    plays: number;
    playtimeMs: number;
    skips: number;
    rated: number;
    lastPlayed: number;
}

export interface MixInput {
    songs: MixSong[];
    /** All-time totals per song path. */
    allTime: Map<string, MixPlays>;
    /** Totals for the last 30 days per song path. */
    month: Map<string, MixPlays>;
    now: number;
}

export type MixKind = 'daily' | 'repeat' | 'forgotten';

export interface Mix {
    id: string;
    kind: MixKind;
    /** Daily mixes: 1, 2, 3… */
    number: number;
    title: string;
    subtitle: string;
    /** Two colors for the cover. */
    colors: [string, string];
    paths: string[];
}

export interface MixSet {
    daily: Mix[];
    onRepeat?: Mix;
    forgotten?: Mix;
}

/** The mixes as last shown, stored so Home can show them right away at the next start. */
export interface SavedMixes {
    /** The day and library the daily mixes were made for. */
    dailyKey: string;
    mixes: MixSet;
    /** When the songs in Forgotten favorites were last played. */
    lastPlayed: Array<[string, number]>;
}

export function mixesToSave(dailyKey: string, mixes: MixSet, lastPlayed: Map<string, number>): SavedMixes {
    const forgotten = mixes.forgotten?.paths ?? [];
    return { dailyKey, mixes, lastPlayed: forgotten.map((p) => [p, lastPlayed.get(p) ?? 0]) };
}

/** Reads stored mixes; undefined when there's nothing usable in the text. */
export function parseSavedMixes(text: string): SavedMixes | undefined {
    const isMix = (m: Mix | undefined): boolean =>
        typeof m?.id === 'string' && typeof m.title === 'string' && Array.isArray(m.colors) && Array.isArray(m.paths);
    try {
        const saved = JSON.parse(text) as SavedMixes;
        const { daily, onRepeat, forgotten } = saved.mixes;
        const all = [...daily, ...[onRepeat, forgotten].filter((m) => m !== undefined)];
        return typeof saved.dailyKey === 'string' && Array.isArray(saved.lastPlayed) && all.every(isMix) ? saved : undefined;
    } catch {
        return undefined;
    }
}

const COLORS: Array<[string, string]> = [
    ['#dc2626', '#7c2d12'],
    ['#0ea5e9', '#1e3a8a'],
    ['#f59e0b', '#be185d'],
    ['#22c55e', '#14532d'],
    ['#a855f7', '#4c1d95'],
    ['#14b8a6', '#134e4a'],
];

/** The day's date in the phone's time zone, so mixes change once a day. */
export function dayKey(now: number): string {
    const d = new Date(now);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function hash(text: string): number {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** The same "random" order all day for the same seed. */
export function seededShuffle<T>(items: T[], seed: string): T[] {
    let a = hash(seed) || 1;
    const next = (): number => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

function isSkippedOften(p: MixPlays | undefined): boolean {
    return p !== undefined && p.rated >= 3 && p.skips / p.rated > 0.5;
}

/** How much you like a song, from plays, hearts and recent listening. 0: no sign yet. */
function liking(song: MixSong, input: MixInput): number {
    const all = input.allTime.get(song.path);
    const month = input.month.get(song.path);
    return (all?.plays ?? 0) + (song.love === 1 ? 4 : 0) + 2 * (month?.plays ?? 0);
}

function artistsLine(paths: string[], byPath: Map<string, MixSong>, input: MixInput): string {
    const weight = new Map<string, number>();
    for (const p of paths) {
        const s = byPath.get(p);
        if (!s || !s.artist) continue;
        weight.set(s.artist, (weight.get(s.artist) ?? 0) + 1 + liking(s, input));
    }
    const top = [...weight.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
    if (top.length === 0) return '';
    if (top.length === 1) return top[0];
    if (top.length === 2) return `${top[0]} and ${top[1]}`;
    return `${top[0]}, ${top[1]} and more`;
}

interface Group {
    key: string;
    title: string;
    members: MixSong[];
    score: number;
}

function groupsBy(songs: MixSong[], keyOf: (s: MixSong) => string, input: MixInput): Group[] {
    const groups = new Map<string, Group>();
    for (const s of songs) {
        const key = keyOf(s);
        if (!key) continue;
        const id = key.toLocaleLowerCase();
        let g = groups.get(id);
        if (!g) {
            g = { key: id, title: key, members: [], score: 0 };
            groups.set(id, g);
        }
        g.members.push(s);
        g.score += liking(s, input);
    }
    return [...groups.values()];
}

/** One mix: mostly songs you like from the group, plus some you rarely play. */
function fillMix(group: Group, input: MixInput, seed: string): string[] {
    const liked = group.members
        .filter((s) => liking(s, input) > 0 && !isSkippedOften(input.allTime.get(s.path)))
        .sort((a, b) => liking(b, input) - liking(a, input) || a.path.localeCompare(b.path));
    const favorites = seededShuffle(liked.slice(0, 40), `${seed}|fav`).slice(0, Math.round(MIX_SIZE * 0.6));
    const chosen = new Set(favorites.map((s) => s.path));
    const rarely = group.members.filter(
        (s) => !chosen.has(s.path) && (input.allTime.get(s.path)?.plays ?? 0) <= 1 && !isSkippedOften(input.allTime.get(s.path)),
    );
    const discover = seededShuffle(rarely, `${seed}|new`).slice(0, MIX_SIZE - favorites.length);
    const more = seededShuffle(
        liked.filter((s) => !chosen.has(s.path)),
        `${seed}|more`,
    ).slice(0, Math.max(0, MIX_SIZE - favorites.length - discover.length));
    return seededShuffle([...favorites, ...discover, ...more], `${seed}|order`).map((s) => s.path);
}

function dailyMixes(input: MixInput): Mix[] {
    const byPath = new Map(input.songs.map((s) => [s.path, s]));
    const enough = (g: Group): boolean => g.members.filter((s) => liking(s, input) > 0).length >= MIN_FAVORITES_FOR_MIX;
    const byScore = (a: Group, b: Group): number => b.score - a.score || a.key.localeCompare(b.key);
    const picked: Group[] = groupsBy(input.songs, (s) => s.genre, input)
        .filter(enough)
        .sort(byScore)
        .slice(0, MAX_DAILY_MIXES);
    if (picked.length < MIN_DAILY_MIXES) {
        // Few genres (or none in the tags): add mixes for the artists you play most.
        const taken = new Set(picked.flatMap((g) => g.members.map((s) => s.path)));
        for (const g of groupsBy(input.songs, (s) => s.artist, input)
            .filter(enough)
            .sort(byScore)) {
            if (picked.length >= MIN_DAILY_MIXES) break;
            if (g.members.every((s) => taken.has(s.path))) continue;
            picked.push(g);
        }
    }
    const day = dayKey(input.now);
    return picked.map((g, i) => {
        const paths = fillMix(g, input, `${day}|${g.key}`);
        return {
            id: `daily-${g.key}`,
            kind: 'daily' as const,
            number: i + 1,
            title: g.title,
            subtitle: artistsLine(paths, byPath, input),
            colors: COLORS[i % COLORS.length],
            paths,
        };
    });
}

function onRepeat(input: MixInput): Mix | undefined {
    const inLibrary = new Set(input.songs.map((s) => s.path));
    const paths = [...input.month.entries()]
        .filter(([path, p]) => inLibrary.has(path) && p.plays >= 2)
        .sort((a, b) => b[1].plays - a[1].plays || b[1].playtimeMs - a[1].playtimeMs || a[0].localeCompare(b[0]))
        .slice(0, ON_REPEAT_SIZE)
        .map(([path]) => path);
    if (paths.length < ON_REPEAT_MIN) return undefined;
    return {
        id: 'repeat',
        kind: 'repeat',
        number: 0,
        title: 'On Repeat',
        subtitle: 'Your most played songs of the last 30 days',
        colors: ['#3b9bea', '#1e3a8a'],
        paths,
    };
}

/** Hearted songs not played for 3 months (or never, if they've been in the library that long). */
function forgotten(input: MixInput): Mix | undefined {
    const cutoff = input.now - FORGOTTEN_AFTER_MS;
    const found: Array<{ path: string; last: number }> = [];
    for (const s of input.songs) {
        if (s.love !== 1) continue;
        const last = input.allTime.get(s.path)?.lastPlayed ?? 0;
        if (last > 0 ? last < cutoff : s.addedMs > 0 && s.addedMs < cutoff) found.push({ path: s.path, last });
    }
    if (found.length === 0) return undefined;
    // Longest forgotten first; songs never played go last, oldest in the library first.
    const added = new Map(input.songs.map((s) => [s.path, s.addedMs]));
    found.sort((a, b) => {
        if (a.last > 0 !== b.last > 0) return a.last > 0 ? -1 : 1;
        return (a.last || added.get(a.path)!) - (b.last || added.get(b.path)!) || a.path.localeCompare(b.path);
    });
    return {
        id: 'forgotten',
        kind: 'forgotten',
        number: 0,
        title: 'Forgotten favorites',
        subtitle: 'Songs you hearted but haven’t played in 3 months or more',
        colors: ['#e879f9', '#7e22ce'],
        paths: found.slice(0, FORGOTTEN_MAX).map((f) => f.path),
    };
}

export function buildMixes(input: MixInput): MixSet {
    return { daily: dailyMixes(input), onRepeat: onRepeat(input), forgotten: forgotten(input) };
}

/** "3 months ago", "1 year ago"… for when a song was last played. */
export function agoLabel(then: number, now: number): string {
    if (!(then > 0)) return '';
    const days = Math.floor((now - then) / DAY);
    if (days < 1) return 'today';
    if (days < 30) return days === 1 ? 'yesterday' : `${days} days ago`;
    const months = Math.floor(days / 30.44);
    if (months < 12) return months <= 1 ? '1 month ago' : `${months} months ago`;
    const years = Math.floor(days / 365.25);
    return years <= 1 ? '1 year ago' : `${years} years ago`;
}
