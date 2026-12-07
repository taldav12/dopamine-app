// Builds the listening stats (top songs, albums, artists, genres) from the play history.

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
    genres: GenreStat[];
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

export const UNKNOWN = 'Unknown';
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

export function splitDelimited(value: string | undefined | null): string[] {
    if (!value) return [];
    return value
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
}

const COMPILATION = /^(various( artists)?|va|v\.a\.|soundtrack|original soundtrack|ost|compilation)$/i;

export function isCompilationArtist(name: string): boolean {
    return COMPILATION.test(name.trim());
}

/** Album artist, falling back to the song's own artist, then "Unknown". */
export function displayAlbumArtist(row: Pick<SongTotalsRow, 'albumArtists' | 'artists'>): string {
    const albumArtists = splitDelimited(row.albumArtists);
    if (albumArtists.length > 0) return albumArtists.join(', ');
    const artists = splitDelimited(row.artists);
    if (artists.length > 0) return artists.join(', ');
    return UNKNOWN;
}

/** Who gets the credit in the artists ranking: the album artist, except on compilations. */
export function creditedArtist(row: Pick<SongTotalsRow, 'albumArtists' | 'artists'>): string {
    const albumArtists = splitDelimited(row.albumArtists);
    const artists = splitDelimited(row.artists);
    const isCompilation = albumArtists.length === 0 || albumArtists.every(isCompilationArtist);
    if (!isCompilation) return albumArtists.join(', ');
    if (artists.length > 0) return artists.join(', ');
    if (albumArtists.length > 0) return albumArtists.join(', ');
    return UNKNOWN;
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

/** Songs, albums, artists and genres for a period, each ranked by listening time. */
export function buildStatsReport(rows: SongTotalsRow[]): StatsReport {
    const songs: SongStat[] = [];
    const albums = new Map<string, AlbumStat & { best: number }>();
    const artists = new Map<string, ArtistStat & { best: number }>();
    const genres = new Map<string, GenreStat>();
    let playtimeMs = 0;
    let plays = 0;

    for (const r of rows) {
        const totals: Totals = { plays: r.plays, playtimeMs: r.playtimeMs, skips: r.skips, rated: r.rated, lastPlayed: r.lastPlayed };
        const album = r.album && r.album.trim() ? r.album : UNKNOWN;
        const albumArtist = displayAlbumArtist(r);
        const albumKey = `${album.toLowerCase()}|${albumArtist.toLowerCase()}`;
        const artistName = creditedArtist(r);
        const artistKey = artistName.toLowerCase();
        songs.push({ path: r.path, song: songName(r), album, artist: albumArtist, albumKey, artistKey, ...totals });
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

        for (const genre of new Set(splitDelimited(r.genres))) {
            const key = genre.toLowerCase();
            const g = genres.get(key) ?? { genre, playtimeMs: 0, plays: 0 };
            g.playtimeMs += r.playtimeMs;
            g.plays += r.plays;
            genres.set(key, g);
        }
    }

    const strip = <T extends { best: number }>(x: T): Omit<T, 'best'> => {
        const { best: _best, ...rest } = x;
        return rest;
    };

    return {
        songs: sortStats(songs, 'playtime', (s) => s.song),
        albums: sortStats([...albums.values()].map(strip) as AlbumStat[], 'playtime', (s) => s.album),
        artists: sortStats([...artists.values()].map(strip) as ArtistStat[], 'playtime', (s) => s.artist),
        genres: [...genres.values()].sort((a, b) => b.playtimeMs - a.playtimeMs || b.plays - a.plays || a.genre.localeCompare(b.genre)),
        playtimeMs,
        plays,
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
