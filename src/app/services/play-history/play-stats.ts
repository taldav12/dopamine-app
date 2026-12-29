// Builds the listening stats (top songs, albums, artists, genres) from the play history.

import { isCompilationArtist, mainArtist, splitDelimited, UNKNOWN_ARTIST } from '../../common/utils/artist-names';

/** Rolling windows ('year' = past 12 months), all time, or a calendar year such as 2026. */
export type StatsPeriod = 'week' | 'month' | 'year' | 'all' | number;

/** One song's totals for a period, as the database reports them. */
export interface SongTotalsRow {
    path: string;
    title: string;
    fileName: string;
    album: string;
    albumArtists: string; // stored as ;Name;;Other;
    artists: string; // stored as ;Name;;Other;
    genres: string; // stored as ;Rock;;Indie;
    /** Counted plays (a minute of listening, or start to end for short songs). */
    plays: number;
    /** Time spent listening. */
    playtimeMs: number;
    /** Listens that were skipped, out of `rated` listens that count toward the skip ratio. */
    skips: number;
    rated: number;
    lastPlayed: number;
}

interface Totals {
    plays: number;
    playtimeMs: number;
    /** Listens that were skipped, out of `rated` listens that count toward the skip ratio. */
    skips: number;
    rated: number;
    lastPlayed: number;
}

export interface SongStat extends Totals {
    path: string;
    song: string;
    album: string;
    artist: string;
    /** Which album and artist entries the song counts toward (AlbumStat.key, ArtistStat.key). */
    albumKey: string;
    artistKey: string;
    /** As stored: ;Rock;;Indie; */
    genres: string;
}

export interface AlbumStat extends Totals {
    key: string;
    album: string;
    artist: string;
    songs: number;
    /** The album's most listened song, for its cover. */
    path: string;
}

export interface ArtistStat extends Totals {
    key: string;
    artist: string;
    songs: number;
    /** The artist's most listened song, for a cover when there's no photo. */
    path: string;
}

export interface GenreStat {
    genre: string;
    playtimeMs: number;
    plays: number;
}

export interface StatsReport {
    songs: SongStat[];
    albums: AlbumStat[];
    artists: ArtistStat[];
    /** A song with several genres counts in each of them. */
    genres: GenreStat[];
    /** Each song counts only in its first genre, so the shares of the listening time add up to 100%. */
    mainGenres: GenreStat[];
    playtimeMs: number;
    plays: number;
}

export type StatsSort = 'playtime' | 'plays';

/** Listens shorter than this don't count toward the skip ratio. */
export const SKIP_MIN_LISTEN_MS = 30_000;
/** Hearing this much of a song counts as listening to it. */
export const FULL_LISTEN_SHARE = 0.7;
/** Moving on during the last part of a song isn't a skip. */
export const SKIPPABLE_END_MS = 20_000;

/**
 * How a listen counts toward the skip ratio, as SQL over a listen's columns (ListenedMs,
 * DurationMs, EndPositionMs, Completed): under 30 seconds it doesn't count at all; it's a full
 * listen when the song ended, when 70% or more of it was heard, or when you moved on only in its
 * last 20 seconds. Anything else is a skip. A listen that didn't end, of a song of unknown
 * length, doesn't count either.
 */
export function ratedListenSql(t: string): string {
    return `(${t}.ListenedMs >= ${SKIP_MIN_LISTEN_MS} AND (${t}.Completed = 1 OR ${t}.DurationMs > 0))`;
}

export function skippedListenSql(t: string): string {
    const reached = `(CASE WHEN ${t}.EndPositionMs >= 0 THEN ${t}.EndPositionMs ELSE ${t}.ListenedMs END)`;
    return (
        `(${t}.ListenedMs >= ${SKIP_MIN_LISTEN_MS} AND ${t}.Completed = 0 AND ${t}.DurationMs > 0` +
        ` AND ${t}.ListenedMs < ${t}.DurationMs * ${FULL_LISTEN_SHARE} AND ${reached} < ${t}.DurationMs - ${SKIPPABLE_END_MS})`
    );
}

/** Share of counted listens that were skipped, or undefined when there are none yet. */
export function skipRatio(t: Pick<Totals, 'skips' | 'rated'>): number | undefined {
    return t.rated > 0 ? t.skips / t.rated : undefined;
}

export const UNKNOWN = UNKNOWN_ARTIST;
const DAY = 24 * 60 * 60 * 1000;

/** Start of the period, as ms since epoch (rolling windows: past 7 days, 30 days, 12 months). */
export function periodStart(period: StatsPeriod, now: number): number {
    if (typeof period === 'number') return new Date(period, 0, 1).getTime();
    switch (period) {
        case 'week':
            return now - 7 * DAY;
        case 'month':
            return now - 30 * DAY;
        case 'year':
            return now - 365 * DAY;
        default:
            return 0;
    }
}

/** End of the period (exclusive), as ms since epoch. */
export function periodEnd(period: StatsPeriod, now: number): number {
    if (typeof period === 'number') return new Date(period + 1, 0, 1).getTime();
    return now + DAY;
}

export { isCompilationArtist, splitDelimited };

/** Album artist, falling back to the song's first artist, then "Unknown". */
export function displayAlbumArtist(row: Pick<SongTotalsRow, 'albumArtists' | 'artists'>): string {
    const albumArtists = splitDelimited(row.albumArtists);
    if (albumArtists.length > 0) return albumArtists.join(', ');
    return splitDelimited(row.artists)[0] ?? UNKNOWN;
}

/** Who gets the credit in the artists ranking: the main artist (see mainArtist). */
export function creditedArtist(row: Pick<SongTotalsRow, 'albumArtists' | 'artists'>): string {
    return mainArtist(row);
}

function songName(row: Pick<SongTotalsRow, 'title' | 'fileName'>): string {
    if (row.title && row.title.trim().length > 0) return row.title;
    return (row.fileName ?? '').replace(/\.[^.]+$/, '') || UNKNOWN;
}

function emptyTotals(): Totals {
    return { plays: 0, playtimeMs: 0, skips: 0, rated: 0, lastPlayed: 0 };
}

function add(into: Totals, from: Totals): void {
    into.plays += from.plays;
    into.playtimeMs += from.playtimeMs;
    into.skips += from.skips;
    into.rated += from.rated;
    into.lastPlayed = Math.max(into.lastPlayed, from.lastPlayed);
}

/** Orders a list: most listening time first (the default), or most plays. */
export function sortStats<T extends Totals>(list: T[], by: StatsSort, name: (t: T) => string): T[] {
    return [...list].sort((a, b) => {
        if (by === 'plays' && a.plays !== b.plays) return b.plays - a.plays;
        return b.playtimeMs - a.playtimeMs || b.plays - a.plays || b.lastPlayed - a.lastPlayed || name(a).localeCompare(name(b));
    });
}

function sortGenres(genres: Map<string, GenreStat>): GenreStat[] {
    return [...genres.values()].sort((a, b) => b.playtimeMs - a.playtimeMs || b.plays - a.plays || a.genre.localeCompare(b.genre));
}

/** Songs, albums, artists and genres for a period, each ranked by listening time. */
export function buildStatsReport(rows: SongTotalsRow[]): StatsReport {
    const songs: SongStat[] = [];
    const albums = new Map<string, AlbumStat & { best: number }>();
    const artists = new Map<string, ArtistStat & { best: number }>();
    const genres = new Map<string, GenreStat>();
    const mainGenres = new Map<string, GenreStat>();
    const addGenre = (to: Map<string, GenreStat>, genre: string, r: SongTotalsRow): void => {
        const key = genre.toLowerCase();
        const g = to.get(key) ?? { genre, playtimeMs: 0, plays: 0 };
        g.playtimeMs += r.playtimeMs;
        g.plays += r.plays;
        to.set(key, g);
    };
    let playtimeMs = 0;
    let plays = 0;

    for (const r of rows) {
        const totals: Totals = { plays: r.plays, playtimeMs: r.playtimeMs, skips: r.skips, rated: r.rated, lastPlayed: r.lastPlayed };
        const album = r.album && r.album.trim() ? r.album : UNKNOWN;
        const albumArtist = displayAlbumArtist(r);
        const albumKey = `${album.toLowerCase()}|${albumArtist.toLowerCase()}`;
        const artistName = creditedArtist(r);
        const artistKey = artistName.toLowerCase();
        songs.push({ path: r.path, song: songName(r), album, artist: albumArtist, albumKey, artistKey, genres: r.genres, ...totals });
        playtimeMs += r.playtimeMs;
        plays += r.plays;

        const a = albums.get(albumKey) ?? { key: albumKey, album, artist: albumArtist, songs: 0, path: r.path, best: -1, ...emptyTotals() };
        add(a, totals);
        a.songs += 1;
        if (r.playtimeMs > a.best) {
            a.best = r.playtimeMs;
            a.path = r.path;
        }
        albums.set(albumKey, a);

        const ar = artists.get(artistKey) ?? { key: artistKey, artist: artistName, songs: 0, path: r.path, best: -1, ...emptyTotals() };
        add(ar, totals);
        ar.songs += 1;
        if (r.playtimeMs > ar.best) {
            ar.best = r.playtimeMs;
            ar.path = r.path;
        }
        artists.set(artistKey, ar);

        const songGenres = splitDelimited(r.genres);
        for (const genre of new Set(songGenres)) addGenre(genres, genre, r);
        if (songGenres.length > 0) addGenre(mainGenres, songGenres[0], r);
    }

    const strip = <T extends { best: number }>(x: T): Omit<T, 'best'> => {
        const { best: _best, ...rest } = x;
        return rest;
    };

    return {
        songs: sortStats(songs, 'playtime', (s) => s.song),
        albums: sortStats([...albums.values()].map(strip) as AlbumStat[], 'playtime', (s) => s.album),
        artists: sortStats([...artists.values()].map(strip) as ArtistStat[], 'playtime', (s) => s.artist),
        genres: sortGenres(genres),
        mainGenres: sortGenres(mainGenres),
        playtimeMs,
        plays,
    };
}

/** More about a period, for the summary: when you listened, and what was new. */
export interface StatsExtras {
    /** Listening time per day of the week, Monday first. */
    weekdayMs: number[];
    /** How many of each weekday (Monday first) the listening covers: from the period's start, or the first listen with a known hour if later, to today. */
    weekdayCount: number[];
    /** Listening time per hour of the day, midnight first. */
    hourMs: number[];
    /** Listening time in the same stretch of time just before (past 7 and 30 days only). */
    previousMs?: number;
    /** Songs and artists heard for the first time in the period (not for all time, nor without older plays). */
    newSongs?: number;
    newArtists?: number;
}

export const NO_EXTRAS: StatsExtras = {
    weekdayMs: [0, 0, 0, 0, 0, 0, 0],
    weekdayCount: [0, 0, 0, 0, 0, 0, 0],
    hourMs: new Array<number>(24).fill(0),
};

/** Listening time in one hour, counted in hours since 1970: of the clock where the listen happened when `local`, else UTC. */
export interface HourRow {
    h: number;
    local: number;
    ms: number;
}

/** Listening time at an hour of the week: weekday 0 is Monday, hour 0 is midnight. */
export interface HourOfWeek {
    weekday: number;
    hour: number;
    ms: number;
}

/** Adds up listening per hour of the week. Hours in UTC (listens from before the time zone was kept) use the phone's time zone. */
export function hoursOfWeek(rows: HourRow[]): HourOfWeek[] {
    const totals = new Map<number, number>();
    for (const { h, local, ms } of rows) {
        // The middle of the hour, so a time zone a half hour off still lands on the right day.
        const date = new Date(h * 3_600_000 + 1_800_000);
        const weekday = ((local ? date.getUTCDay() : date.getDay()) + 6) % 7;
        const key = weekday * 24 + (local ? date.getUTCHours() : date.getHours());
        totals.set(key, (totals.get(key) ?? 0) + ms);
    }
    return [...totals].map(([key, ms]) => ({ weekday: Math.floor(key / 24), hour: key % 24, ms }));
}

/** Listening time of one song on one day of a year: day 0 is 1 January. */
export interface DayOfYear {
    path: string;
    day: number;
    ms: number;
}

/** The day of the year of a moment, by the clock where it happened (minutes ahead of UTC) or else the phone's. */
export function dayOfYear(year: number, at: number, offsetMin?: number): number {
    const there = at + 60_000 * (offsetMin ?? -new Date(at).getTimezoneOffset());
    const day = Math.floor((there - Date.UTC(year, 0, 1)) / DAY);
    // Another time zone's clock can already, or still, be in the year next to this one.
    return Math.max(0, Math.min(daysInYear(year) - 1, day));
}

export function daysInYear(year: number): number {
    return Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY);
}

/** Listening time per day of the week, Monday first. */
export function weekdayTotals(hours: HourOfWeek[]): number[] {
    const days = new Array<number>(7).fill(0);
    for (const { weekday, ms } of hours) days[weekday] += ms;
    return days;
}

/** Listening time per hour of the day, midnight first. */
export function hourTotals(hours: HourOfWeek[]): number[] {
    const day = new Array<number>(24).fill(0);
    for (const { hour, ms } of hours) day[hour] += ms;
    return day;
}

/** How many Mondays, Tuesdays, ... (Monday first) there are from one day to another, both days included, in the phone's time zone. */
export function weekdayCounts(from: number, to: number): number[] {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    if (!(to >= from)) return counts;
    const day = new Date(from);
    day.setHours(12, 0, 0, 0);
    const last = new Date(to);
    last.setHours(12, 0, 0, 0);
    for (let i = 0; i < 40_000 && day.getTime() <= last.getTime(); i++) {
        counts[(day.getDay() + 6) % 7] += 1;
        day.setDate(day.getDate() + 1);
    }
    return counts;
}

export type PlayedSong = Pick<SongTotalsRow, 'path' | 'albumArtists' | 'artists'>;

/** How many of the period's songs and artists aren't among the songs played before it. */
export function countNew(report: StatsReport, before: PlayedSong[]): { songs: number; artists: number } {
    const songs = new Set(before.map((s) => s.path));
    const artists = new Set(before.map((s) => creditedArtist(s).toLowerCase()));
    return {
        songs: report.songs.filter((s) => !songs.has(s.path)).length,
        artists: report.artists.filter((a) => !artists.has(a.key)).length,
    };
}

/** "3h 12m", "45m", "<1m". */
export function formatPlaytime(ms: number): string {
    const minutes = Math.round(ms / 60_000);
    if (minutes < 1) return ms > 0 ? '<1m' : '0m';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return `${m}m`;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "12%", or "–" when there's nothing to go on yet. */
export function formatSkipRatio(t: Pick<Totals, 'skips' | 'rated'>): string {
    const r = skipRatio(t);
    return r === undefined ? '–' : `${Math.round(r * 100)}%`;
}

function csvCell(value: string | number): string {
    const s = String(value);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: Array<Array<string | number>>): string {
    // The BOM makes Excel open the file as UTF-8, so names in Hebrew, accents etc. show correctly.
    return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function minutes(ms: number): number {
    return Math.round(ms / 60_000);
}

export function songsCsv(stats: SongStat[]): string {
    return toCsv(
        ['Song Name', 'Album', 'Artist', '# Plays', 'Minutes Played'],
        stats.map((s) => [s.song, s.album, s.artist, s.plays, minutes(s.playtimeMs)]),
    );
}

export function albumsCsv(stats: AlbumStat[]): string {
    return toCsv(
        ['Album', 'Artist', '# Plays', '# Songs', 'Minutes Played'],
        stats.map((s) => [s.album, s.artist, s.plays, s.songs, minutes(s.playtimeMs)]),
    );
}

export function genresCsv(stats: GenreStat[]): string {
    return toCsv(
        ['Genre', '# Plays', 'Minutes Played'],
        stats.map((s) => [s.genre, s.plays, minutes(s.playtimeMs)]),
    );
}

export function artistsCsv(stats: ArtistStat[]): string {
    return toCsv(
        ['Artist', '# Plays', '# Songs', 'Minutes Played'],
        stats.map((s) => [s.artist, s.plays, s.songs, minutes(s.playtimeMs)]),
    );
}
