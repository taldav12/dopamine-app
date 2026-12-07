import { Injectable } from '@angular/core';
import { DatabaseFactory } from '../../app/data/database-factory';
import { OnlinePolicy } from '../../app/common/io/online-policy';
import { normalizeTitle } from './musicbrainz';

const RETRY_NOT_FOUND_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

interface DeezerArtist {
    name?: string;
    picture_xl?: string;
    picture_big?: string;
}

/**
 * Names to try, in order: the name as shown, then the first of several credited artists
 * ("A, B" → "A"). Names like "Tyler, The Creator" are found on the first try.
 */
export function lookupNames(artist: string): string[] {
    const full = artist.trim();
    const first = full.split(/\s*[,;]\s*/)[0].trim();
    return first && first !== full ? [full, first] : [full];
}

/** Picks the search result that really is this artist, with a real photo (not Deezer's blank). */
export function choosePhoto(artist: string, results: DeezerArtist[]): string {
    const wanted = normalizeTitle(artist);
    for (const r of results) {
        if (!r.name || normalizeTitle(r.name) !== wanted) continue;
        const url = r.picture_xl || r.picture_big || '';
        // Artists without a photo get a placeholder whose path has no image id: ".../artist//...".
        if (url && !url.includes('/artist//')) return url;
    }
    return '';
}

/**
 * Artist photos for the stats screen, looked up by name on Deezer's public artist search (no
 * account needed) and remembered in the app's database. Follows the "Wi-Fi only" setting.
 */
@Injectable({ providedIn: 'root' })
export class ArtistPhotoService {
    private pending: Map<string, Promise<string>> = new Map();

    public constructor(private databaseFactory: DatabaseFactory) {}

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private db(): any {
        const db = this.databaseFactory.create();
        db.exec(`CREATE TABLE IF NOT EXISTS ArtistPhoto (
                     Name       TEXT PRIMARY KEY,
                     Url        TEXT,
                     CheckedAt  INTEGER);`);
        return db;
    }

    /** The photo's URL, or '' when there isn't one (or it can't be looked up right now). */
    public getPhotoUrlAsync(artist: string): Promise<string> {
        const key = artist.trim().toLowerCase();
        if (!key || key === 'unknown') return Promise.resolve('');
        let p = this.pending.get(key);
        if (p == undefined) {
            p = this.lookUpAsync(artist, key).finally(() => this.pending.delete(key));
            this.pending.set(key, p);
        }
        return p;
    }

    private async lookUpAsync(artist: string, key: string): Promise<string> {
        try {
            const cached = this.db().prepare('SELECT Url AS url, CheckedAt AS checkedAt FROM ArtistPhoto WHERE Name = ?;').get(key) as
                { url: string; checkedAt: number } | undefined;
            if (cached && (cached.url || Date.now() - cached.checkedAt < RETRY_NOT_FOUND_AFTER_MS)) return cached.url;
        } catch {
            return '';
        }

        if (!(await OnlinePolicy.isAllowedAsync())) return '';

        let url = '';
        try {
            for (const name of lookupNames(artist)) {
                const response = await fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=10`, {
                    headers: { Accept: 'application/json' },
                });
                if (!response.ok) return '';
                const body = (await response.json()) as { data?: DeezerArtist[] };
                url = choosePhoto(name, body.data ?? []);
                if (url) break;
            }
        } catch {
            // Offline or the service is down: try again next time.
            return '';
        }

        try {
            this.db().prepare('INSERT OR REPLACE INTO ArtistPhoto (Name, Url, CheckedAt) VALUES (?, ?, ?);').run(key, url, Date.now());
        } catch {
            // Not remembered; looked up again next time.
        }
        return url;
    }
}
