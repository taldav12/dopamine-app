// Builds the "most played" tables from the play history.

/** Rolling windows ('year' = past 12 months), all time, or a calendar year such as 2026. */
export type StatsPeriod = 'week' | 'month' | 'year' | 'all' | number;

export interface PlayHistoryRow {
    path: string;
    title: string;
    fileName: string;
    album: string;
    albumArtists: string; // stored as ;Name;;Other;
    artists: string; // stored as ;Name;;Other;
    plays: number;
    lastPlayed: number;
}

export interface SongStat {
    path: string;
    song: string;
    album: string;
    artist: string;
    plays: number;
    lastPlayed: number;
}

export interface ArtistStat {
    artist: string;
    plays: number;
    songs: number;
    lastPlayed: number;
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
export function displayAlbumArtist(row: Pick<PlayHistoryRow, 'albumArtists' | 'artists'>): string {
    const albumArtists = splitDelimited(row.albumArtists);
    if (albumArtists.length > 0) return albumArtists.join(', ');
    const artists = splitDelimited(row.artists);
    if (artists.length > 0) return artists.join(', ');
    return UNKNOWN;
}

/** Who gets the credit in the artists ranking: the album artist, except on compilations. */
export function creditedArtist(row: Pick<PlayHistoryRow, 'albumArtists' | 'artists'>): string {
    const albumArtists = splitDelimited(row.albumArtists);
    const artists = splitDelimited(row.artists);
    const isCompilation = albumArtists.length === 0 || albumArtists.every(isCompilationArtist);
    if (!isCompilation) return albumArtists.join(', ');
    if (artists.length > 0) return artists.join(', ');
    if (albumArtists.length > 0) return albumArtists.join(', ');
    return UNKNOWN;
}

function songName(row: PlayHistoryRow): string {
    if (row.title && row.title.trim().length > 0) return row.title;
    return row.fileName.replace(/\.[^.]+$/, '') || UNKNOWN;
}

export function buildSongStats(rows: PlayHistoryRow[]): SongStat[] {
    return rows
        .map((r) => ({
            path: r.path,
            song: songName(r),
            album: r.album && r.album.trim() ? r.album : UNKNOWN,
            artist: displayAlbumArtist(r),
            plays: r.plays,
            lastPlayed: r.lastPlayed,
        }))
        .sort((a, b) => b.plays - a.plays || b.lastPlayed - a.lastPlayed || a.song.localeCompare(b.song));
}

export function buildArtistStats(rows: PlayHistoryRow[]): ArtistStat[] {
    const byArtist = new Map<string, ArtistStat>();
    for (const r of rows) {
        const name = creditedArtist(r);
        const key = name.toLowerCase();
        const s = byArtist.get(key) ?? { artist: name, plays: 0, songs: 0, lastPlayed: 0 };
        s.plays += r.plays;
        s.songs += 1;
        s.lastPlayed = Math.max(s.lastPlayed, r.lastPlayed);
        byArtist.set(key, s);
    }
    return [...byArtist.values()].sort((a, b) => b.plays - a.plays || b.lastPlayed - a.lastPlayed || a.artist.localeCompare(b.artist));
}

function csvCell(value: string | number): string {
    const s = String(value);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: Array<Array<string | number>>): string {
    // The BOM makes Excel open the file as UTF-8, so names in Hebrew, accents etc. show correctly.
    return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function songsCsv(stats: SongStat[]): string {
    return toCsv(
        ['Song Name', 'Album', 'Artist', '# Plays'],
        stats.map((s) => [s.song, s.album, s.artist, s.plays]),
    );
}

export function artistsCsv(stats: ArtistStat[]): string {
    return toCsv(
        ['Artist', '# Plays', '# Songs'],
        stats.map((s) => [s.artist, s.plays, s.songs]),
    );
}
