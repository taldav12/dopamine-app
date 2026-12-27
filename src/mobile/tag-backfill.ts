/* eslint-disable @typescript-eslint/no-require-imports */
import { splitDelimited } from '../app/common/utils/artist-names';

// Songs indexed before the scanner could read some year/genre tags keep an empty value, because
// Dopamine only re-reads a file when it changes. This fills in just those empty fields from the
// latest scan, without touching anything else (date added, play counts, favorites).
const { DataDelimiter } = require('../../main/background-work/indexing/data-delimiter');

export interface BackfillDb {
    prepare(sql: string): { all(...params: unknown[]): unknown[]; run(...params: unknown[]): unknown };
}

export interface ScannedTags {
    path: string;
    year: number;
    /** All the song's genres, with ";" between them. */
    genre: string;
    /** The genre as Android reports it (only one). */
    androidGenre?: string;
    /** The artist tag as Android reports it, and split into names. */
    artist?: string;
    artists?: string[];
}

export function backfillMissingTags(db: BackfillDb, tracks: ScannedTags[]): number {
    const missing = db
        .prepare("SELECT Path, Year, Genres FROM Track WHERE Year IS NULL OR Year = 0 OR Genres IS NULL OR Genres = ''")
        .all() as Array<{ Path: string; Year: number | null; Genres: string | null }>;
    if (missing.length === 0) return 0;
    const byPath = new Map(tracks.map((t) => [t.path, t]));
    const setYear = db.prepare('UPDATE Track SET Year = ? WHERE Path = ?');
    const setGenres = db.prepare('UPDATE Track SET Genres = ? WHERE Path = ?');
    let changed = 0;
    for (const row of missing) {
        const t = byPath.get(row.Path);
        if (!t) continue;
        if (!row.Year && t.year > 0) {
            setYear.run(t.year, row.Path);
            changed++;
        }
        if (!row.Genres && t.genre) {
            setGenres.run(DataDelimiter.toDelimitedString([t.genre]), row.Path);
            changed++;
        }
    }
    return changed;
}

/**
 * Songs indexed while several artists were kept as one name ("Fort Minor/Styles of Beyond") get
 * them split, like newly scanned songs. Only rows still holding exactly the old joined value change.
 */
export function splitJoinedArtists(db: BackfillDb, tracks: ScannedTags[]): number {
    const update = db.prepare('UPDATE Track SET Artists = ? WHERE Path = ? AND Artists = ?');
    let changed = 0;
    for (const t of tracks) {
        if (!t.artist || !t.artists || t.artists.length < 2) continue;
        const joined = DataDelimiter.toDelimitedString([t.artist]);
        const split = DataDelimiter.toDelimitedString(t.artists);
        if (joined === split) continue;
        const result = update.run(split, t.path, joined) as { changes?: number } | undefined;
        changed += result?.changes ?? 0;
    }
    return changed;
}

/**
 * Songs indexed while only one of their genres was read get all of them, like newly scanned songs.
 * Only rows holding nothing but genres from the file change.
 */
export function addMissingGenres(db: BackfillDb, tracks: ScannedTags[]): number {
    const several = tracks.filter((t) => t.genre.includes(';'));
    if (several.length === 0) return 0;
    const rows = db.prepare("SELECT Path, Genres FROM Track WHERE Genres <> ''").all() as Array<{ Path: string; Genres: string }>;
    const stored = new Map(rows.map((r) => [r.Path, r.Genres]));
    const update = db.prepare('UPDATE Track SET Genres = ? WHERE Path = ?');
    let changed = 0;
    for (const t of several) {
        const before = stored.get(t.path);
        const all = DataDelimiter.toDelimitedString([t.genre]);
        if (!before || before === all) continue;
        const fromFile = new Set([...splitDelimited(all), t.androidGenre ?? ''].map((g) => g.toLowerCase()));
        if (!splitDelimited(before).every((g) => fromFile.has(g.toLowerCase()))) continue;
        update.run(all, t.path);
        changed++;
    }
    return changed;
}
