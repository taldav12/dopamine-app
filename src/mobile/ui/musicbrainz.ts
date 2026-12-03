// Picks the best matching release from a MusicBrainz recording search.

export interface MbArtistCredit {
    name: string;
    joinphrase?: string;
}

export interface MbRelease {
    title: string;
    status?: string;
    date?: string;
    'artist-credit'?: MbArtistCredit[];
    'release-group'?: { 'primary-type'?: string; 'secondary-types'?: string[] };
}

export interface MbRecording {
    score?: number;
    title: string;
    'artist-credit'?: MbArtistCredit[];
    releases?: MbRelease[];
    tags?: Array<{ name: string; count: number }>;
    'first-release-date'?: string;
}

export function normalizeTitle(s: string): string {
    return (s ?? '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/\s*[([].*?(edition|deluxe|remaster(ed)?|version|expanded|anniversary|bonus).*?[)\]]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

export function creditName(credit: MbArtistCredit[] | undefined): string {
    if (!credit || credit.length === 0) return '';
    return credit
        .map((c) => `${c.name}${c.joinphrase ?? ''}`)
        .join('')
        .trim();
}

function yearOf(date: string | undefined): number {
    const y = parseInt((date ?? '').substring(0, 4), 10);
    return Number.isFinite(y) && y > 1000 ? y : 0;
}

function capitalize(s: string): string {
    return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/**
 * From the recordings found, take the release whose title matches the album. Its artist credit
 * is the album artist (for a soundtrack, typically "Various Artists"). If the release carries no
 * credit of its own, it has the same artist as the recording.
 */
export function chooseRelease(recordings: MbRecording[], album: string): { albumArtist: string; year: number; genre: string } | undefined {
    const target = normalizeTitle(album);
    if (!target) return undefined;
    const candidates: Array<{ rec: MbRecording; rel: MbRelease; rank: number }> = [];
    for (const rec of recordings) {
        if ((rec.score ?? 100) < 70) continue;
        for (const rel of rec.releases ?? []) {
            if (normalizeTitle(rel.title) !== target) continue;
            let rank = rec.score ?? 100;
            if (rel.status === 'Official') rank += 5;
            if (rel['release-group']?.['primary-type'] === 'Album') rank += 3;
            candidates.push({ rec, rel, rank });
        }
    }
    if (candidates.length === 0) return undefined;
    candidates.sort((a, b) => b.rank - a.rank || yearOf(a.rel.date) - yearOf(b.rel.date));
    const best = candidates[0];
    const albumArtist = creditName(best.rel['artist-credit']) || creditName(best.rec['artist-credit']);
    if (!albumArtist) return undefined;
    const years = candidates.map((c) => yearOf(c.rel.date)).filter((y) => y > 0);
    const year = years.length > 0 ? Math.min(...years) : yearOf(best.rec['first-release-date']);
    const tag = [...(best.rec.tags ?? [])].sort((a, b) => b.count - a.count)[0];
    return { albumArtist, year, genre: tag ? capitalize(tag.name) : '' };
}
