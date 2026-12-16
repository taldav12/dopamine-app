/**
 * Spotify playlists rebuilt from the songs already on the phone. A playlist's public share link
 * opens Spotify's embed page, which carries the playlist (up to 100 songs) as JSON, with no
 * sign-in or API key. Plain functions, so they can be tested without the app.
 */
import { normalizeName, normalizeTitle, splitArtists } from './trending';

export interface SpotifyTrack {
    /** spotify:track:…, empty when unknown (a .csv without it). */
    uri: string;
    title: string;
    artist: string;
    durationMs: number;
}

export interface SpotifyPlaylist {
    /** The playlist id from the link; empty for a .csv. */
    id: string;
    name: string;
    owner: string;
    tracks: SpotifyTrack[];
}

/** found: the same song. check: probably the same song, worth a look. missing: not on the phone. */
export type SpotifyMatchStatus = 'found' | 'check' | 'missing';

export interface SpotifyLibraryTrack {
    path: string;
    rawTitle: string;
    rawArtists: string[];
    durationInMilliseconds: number;
}

export interface SpotifyMatch<T extends SpotifyLibraryTrack> {
    track: SpotifyTrack;
    status: SpotifyMatchStatus;
    /** The library song used for it (the best guess for "check"). */
    match?: T;
    /** Songs to pick from on the "Is this the same song?" sheet, best first. */
    candidates: T[];
    /** The person picked the match (or left it out) before, so it isn't asked again. */
    chosen: boolean;
}

/** A Spotify link shows at most this many songs. */
export const SPOTIFY_LINK_LIMIT = 100;

/** Within this, two lengths count as the same recording. */
const SAME_LENGTH_MS = 15000;
/** A song by another artist counts only when the length is this close. */
const OTHER_ARTIST_LENGTH_MS = 4000;

/** The playlist id in a share link or URI, or undefined. */
export function spotifyPlaylistId(text: string): string | undefined {
    const s = text ?? '';
    const web = /open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:user\/[^/\s]+\/)?(?:embed\/)?playlist\/([A-Za-z0-9]{22})/i.exec(
        s,
    );
    if (web) return web[1];
    const uri = /spotify:(?:user:[^:\s]+:)?playlist:([A-Za-z0-9]{22})/i.exec(s);
    return uri ? uri[1] : undefined;
}

/** A short share link (spotify.link/…), which has to be opened to find the playlist. */
export function spotifyShortLink(text: string): string | undefined {
    const m = /https?:\/\/(?:spotify\.link|spotify\.app\.link)\/[A-Za-z0-9_-]+/i.exec(text ?? '');
    return m ? m[0] : undefined;
}

export function spotifyEmbedUrl(id: string): string {
    return `https://open.spotify.com/embed/playlist/${id}`;
}

export function spotifyOpenUrl(id: string): string {
    return `https://open.spotify.com/playlist/${id}`;
}

/** Reads the playlist out of Spotify's embed page. Throws when the page has none. */
export function parseSpotifyEmbed(html: string, id: string = ''): SpotifyPlaylist {
    const entity = embedEntity(html ?? '');
    if (entity == undefined || !Array.isArray(entity.trackList)) throw new Error("Couldn't read that playlist from Spotify.");
    const type = typeof entity.uri === 'string' ? entity.uri.split(':')[1] : entity.type;
    if (type != undefined && type !== 'playlist') throw new Error("That link isn't a playlist.");
    const tracks: SpotifyTrack[] = entity.trackList
        .filter((t: any) => t != undefined && typeof t === 'object' && (t.title || t.name))
        .filter((t: any) => typeof t.uri !== 'string' || !t.uri.startsWith('spotify:episode:'))
        .map((t: any) => ({
            uri: typeof t.uri === 'string' ? t.uri : '',
            title: clean(t.title ?? t.name),
            artist: artistsOf(t),
            durationMs: Number.isFinite(Number(t.duration)) ? Math.max(0, Math.round(Number(t.duration))) : 0,
        }));
    const fromUri = typeof entity.uri === 'string' ? (entity.uri.split(':')[2] ?? '') : '';
    return {
        id: id || fromUri,
        name: clean(entity.name ?? entity.title) || 'Spotify playlist',
        owner: clean(entity.subtitle ?? entity.ownerV2?.data?.name ?? ''),
        tracks,
    };
}

/** The page has had three shapes over the years; any of them works. */
function embedEntity(html: string): any {
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const attrs = m[1];
        const body = m[2].trim();
        if (!body) continue;
        try {
            if (/id=["']__NEXT_DATA__["']/i.test(attrs)) {
                const entity = JSON.parse(body)?.props?.pageProps?.state?.data?.entity;
                if (entity) return entity;
            } else if (/id=["']initial-state["']/i.test(attrs)) {
                const entity = JSON.parse(fromBase64(body))?.data?.entity;
                if (entity) return entity;
            } else if (/id=["']resource["']/i.test(attrs)) {
                const entity = JSON.parse(fromBase64(body));
                if (entity) return entity;
            }
        } catch {
            // Try the next script.
        }
    }
    return undefined;
}

function fromBase64(text: string): string {
    const binary = atob(text.replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
}

function artistsOf(t: any): string {
    const names = (Array.isArray(t.artists) ? t.artists : []).map((a: any) => clean(a?.name ?? a?.profile?.name)).filter((n: string) => n);
    if (names.length > 0) return names.join(', ');
    return clean(t.subtitle ?? t.artist ?? '');
}

function clean(v: unknown): string {
    return typeof v === 'string' ? v.replace(/[   ]/g, ' ').replace(/\s+/g, ' ').trim() : '';
}

/**
 * A playlist saved as .csv by Exportify, TuneMyMusic, Soundiiz and the like: the way to bring a
 * playlist longer than 100 songs. Throws when no title column is found.
 */
export function parseSpotifyCsv(text: string, fileName: string): SpotifyPlaylist {
    const rows = parseCsvRows((text ?? '').replace(/^﻿/, ''));
    if (rows.length < 2) throw new Error('This file has no songs.');
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...names: RegExp[]): number => {
        for (const n of names) {
            const i = head.findIndex((h) => n.test(h));
            if (i >= 0) return i;
        }
        return -1;
    };
    const title = col(/^track name$/, /^track$/, /^title$/, /^song( name)?$/, /^name$/);
    const artist = col(/^artist name\(s\)$/, /^artist names?$/, /^artists?$/);
    const durationMs = col(/^duration \(ms\)$/, /^duration_ms$/, /^track duration \(ms\)$/);
    const uri = col(/^track uri$/, /^spotify - id$/, /^spotify uri$/, /^uri$/);
    const playlist = col(/^playlist name$/, /^playlist$/);
    if (title < 0) throw new Error("This file isn't a playlist: it has no song titles.");

    const tracks: SpotifyTrack[] = [];
    for (const r of rows.slice(1)) {
        const t = clean(r[title]);
        if (!t) continue;
        const rawUri = uri >= 0 ? clean(r[uri]) : '';
        tracks.push({
            uri: rawUri && !rawUri.startsWith('spotify:') && /^[A-Za-z0-9]{22}$/.test(rawUri) ? `spotify:track:${rawUri}` : rawUri,
            title: t,
            // Exportify separates artists with commas, others with semicolons.
            artist:
                artist >= 0
                    ? clean(r[artist])
                          .split(/\s*;\s*/)
                          .join(', ')
                    : '',
            durationMs: durationMs >= 0 && Number.isFinite(Number(r[durationMs])) ? Math.max(0, Math.round(Number(r[durationMs]))) : 0,
        });
    }
    if (tracks.length === 0) throw new Error('This file has no songs.');
    const fromFile =
        (fileName ?? '')
            .replace(/\\/g, '/')
            .split('/')
            .pop()
            ?.replace(/\.[^.]+$/, '') ?? '';
    const name = (playlist >= 0 ? clean(rows[1][playlist]) : '') || fromFile.replace(/_/g, ' ').trim() || 'Imported playlist';
    return { id: '', name, owner: '', tracks };
}

export function isCsvFile(fileName: string): boolean {
    return /\.csv$/i.test(fileName ?? '');
}

function parseCsvRows(text: string): string[][] {
    // Some tools save with semicolons.
    const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
    const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') {
                field += '"';
                i++;
            } else if (c === '"') quoted = false;
            else field += c;
        } else if (c === '"') quoted = true;
        else if (c === sep) {
            row.push(field);
            field = '';
        } else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(field);
            field = '';
            if (row.some((f) => f.length > 0)) rows.push(row);
            row = [];
        } else field += c;
    }
    row.push(field);
    if (row.some((f) => f.length > 0)) rows.push(row);
    return rows;
}

/**
 * Finds each Spotify song on the phone, keeping the playlist's order. `chosen` holds earlier
 * answers from the "Is this the same song?" sheet: track URI → path, or '' for "leave it out".
 */
export function matchSpotifyTracks<T extends SpotifyLibraryTrack>(
    tracks: SpotifyTrack[],
    library: T[],
    chosen: Record<string, string> = {},
): SpotifyMatch<T>[] {
    const byPath = new Map<string, T>();
    const byTitle = new Map<string, T[]>();
    const byCleanTitle = new Map<string, T[]>();
    for (const t of library) {
        byPath.set(t.path, t);
        const exact = normalizeName(t.rawTitle);
        if (exact) push(byTitle, exact, t);
        const cleaned = normalizeTitle(t.rawTitle);
        if (cleaned) push(byCleanTitle, cleaned, t);
    }

    return tracks.map((track) => {
        const remembered = track.uri ? chosen[track.uri] : undefined;
        if (remembered === '') return { track, status: 'missing', candidates: candidatesFor(track, byCleanTitle), chosen: true };
        if (remembered != undefined && byPath.has(remembered)) {
            return { track, status: 'found', match: byPath.get(remembered), candidates: candidatesFor(track, byCleanTitle), chosen: true };
        }
        return { ...matchOne(track, byTitle, byCleanTitle), chosen: false };
    });
}

function matchOne<T extends SpotifyLibraryTrack>(
    track: SpotifyTrack,
    byTitle: Map<string, T[]>,
    byCleanTitle: Map<string, T[]>,
): Omit<SpotifyMatch<T>, 'chosen'> {
    const artists = new Set(splitArtists(track.artist));
    const sameArtist = (t: T): boolean => (t.rawArtists ?? []).some((a) => splitArtists(a).some((x) => artists.has(x)));
    const candidates = candidatesFor(track, byCleanTitle);

    // The very same title and artist.
    const exact = (byTitle.get(normalizeName(track.title)) ?? []).filter(sameArtist);
    if (exact.length > 0) return { track, status: 'found', match: closest(exact, track.durationMs), candidates };

    // Same song once "- Remastered 2011", "(feat. X)" and the like are left out.
    const cleaned = candidates.filter(sameArtist);
    if (cleaned.length > 0) {
        const best = closest(cleaned, track.durationMs);
        const near = track.durationMs <= 0 || lengthDiff(best, track.durationMs) <= SAME_LENGTH_MS;
        return { track, status: near ? 'found' : 'check', match: best, candidates };
    }

    // Same title by someone else (a cover, or tags that name the band differently): only when
    // the length is nearly the same, and the person checks it.
    if (track.durationMs > 0) {
        const others = candidates.filter((t) => lengthDiff(t, track.durationMs) <= OTHER_ARTIST_LENGTH_MS);
        if (others.length > 0) return { track, status: 'check', match: closest(others, track.durationMs), candidates };
    }
    return { track, status: 'missing', candidates };
}

/** Library songs with the same title, the same artist first, then the closest length. At most 5. */
function candidatesFor<T extends SpotifyLibraryTrack>(track: SpotifyTrack, byCleanTitle: Map<string, T[]>): T[] {
    const list = byCleanTitle.get(normalizeTitle(track.title)) ?? [];
    const artists = new Set(splitArtists(track.artist));
    const score = (t: T): number =>
        ((t.rawArtists ?? []).some((a) => splitArtists(a).some((x) => artists.has(x))) ? 0 : 1e9) + lengthDiff(t, track.durationMs);
    return [...list].sort((a, b) => score(a) - score(b)).slice(0, 5);
}

function lengthDiff(t: SpotifyLibraryTrack | undefined, durationMs: number): number {
    if (t == undefined || durationMs <= 0 || !(t.durationInMilliseconds > 0)) return 0;
    return Math.abs(t.durationInMilliseconds - durationMs);
}

function closest<T extends SpotifyLibraryTrack>(list: T[], durationMs: number): T {
    let best = list[0];
    for (const t of list) if (lengthDiff(t, durationMs) < lengthDiff(best, durationMs)) best = t;
    return best;
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
}

/** The songs to write to the playlist file, in Spotify's order (no song twice). */
export function playlistPaths<T extends SpotifyLibraryTrack>(matches: SpotifyMatch<T>[]): string[] {
    const seen = new Set<string>();
    const paths: string[] = [];
    for (const m of matches) {
        if (m.status === 'missing' || m.match == undefined || seen.has(m.match.path)) continue;
        seen.add(m.match.path);
        paths.push(m.match.path);
    }
    return paths;
}

export interface SpotifySyncResult {
    /** New on Spotify and on the phone. */
    added: number;
    /** Missing before, on the phone now. */
    filled: string[];
    /** Taken off the playlist on Spotify. */
    removed: number;
    /** Still to check. */
    toCheck: number;
    /** Still not on the phone. */
    missing: number;
    /** Songs added in Dopamine by hand; they stay, after the Spotify ones. */
    kept: number;
    paths: string[];
    changed: boolean;
}

/**
 * The playlist after a sync: Spotify's songs in Spotify's order, then any songs the person added
 * to it in Dopamine. `lastPaths` are the songs the previous import or sync wrote.
 */
export function syncPlaylist<T extends SpotifyLibraryTrack>(
    before: SpotifyTrack[],
    beforeFound: string[],
    matches: SpotifyMatch<T>[],
    currentPaths: string[],
    lastPaths: string[],
): SpotifySyncResult {
    const key = (t: SpotifyTrack): string => t.uri || `${normalizeTitle(t.title)}|${normalizeName(t.artist)}`;
    const oldKeys = new Set(before.map(key));
    const newKeys = new Set(matches.map((m) => key(m.track)));
    const wasFound = new Set(beforeFound);

    const added = matches.filter((m) => m.status !== 'missing' && !oldKeys.has(key(m.track))).length;
    const filled = matches
        .filter((m) => m.status !== 'missing' && oldKeys.has(key(m.track)) && !wasFound.has(key(m.track)))
        .map((m) => m.track.title);
    const removed = before.filter((t) => !newKeys.has(key(t))).length;

    const spotifyPaths = playlistPaths(matches);
    const fromSpotify = new Set([...lastPaths, ...spotifyPaths]);
    const extras = currentPaths.filter((p) => !fromSpotify.has(p));
    const paths = [...spotifyPaths, ...extras.filter((p, i) => extras.indexOf(p) === i)];
    return {
        added,
        filled,
        removed,
        toCheck: matches.filter((m) => m.status === 'check' && !m.chosen).length,
        missing: matches.filter((m) => m.status === 'missing').length,
        kept: extras.length,
        paths,
        changed: paths.length !== currentPaths.length || paths.some((p, i) => p !== currentPaths[i]),
    };
}

/** Keys of the songs that were on the phone, for the next sync's "now on your phone" count. */
export function foundKeys<T extends SpotifyLibraryTrack>(matches: SpotifyMatch<T>[]): string[] {
    return matches
        .filter((m) => m.status !== 'missing')
        .map((m) => m.track.uri || `${normalizeTitle(m.track.title)}|${normalizeName(m.track.artist)}`);
}
