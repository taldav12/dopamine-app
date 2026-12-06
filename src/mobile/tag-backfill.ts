/* eslint-disable @typescript-eslint/no-require-imports */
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
    genre: string;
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
