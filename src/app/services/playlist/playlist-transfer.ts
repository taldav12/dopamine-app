// Playlist export and import: the file formats and how songs from a file are found in the library.
// Plain functions with no Angular or Node imports, so the phone and desktop builds and the tests
// all share them.

/** One song as it is written to an exported playlist. */
export interface TransferTrack {
    path: string;
    title: string;
    artist: string;
    album: string;
    durationMs: number;
}

/** The ".json" playlist file. Smart playlists carry their rules (the .dspl XML) instead of songs. */
export interface PlaylistTransferFile {
    kind: 'dopamine-playlist';
    version: 1;
    name: string;
    exportedAt: string;
    smartPlaylistXml?: string;
    tracks: TransferTrack[];
}

/** What a picked file holds, before anything is saved. */
export interface ParsedPlaylistFile {
    name: string;
    tracks: TransferTrack[];
    smartPlaylistXml?: string;
}

/** The parts of a library song that matching needs (TrackModel has all of them). */
export interface LibraryTrack {
    path: string;
    rawTitle: string;
    rawArtists: string[];
    rawAlbumTitle: string;
    durationInMilliseconds: number;
}

export interface MatchResult<T> {
    found: T[];
    missing: TransferTrack[];
}

export type ExportFormat = 'json' | 'm3u8';

export const PLAYLIST_FILE_KIND = 'dopamine-playlist';
export const PLAYLIST_FILE_ACCEPT = '.json,.m3u,.m3u8,.dspl,application/json,audio/x-mpegurl,audio/mpegurl';

export function toTransferTrack(track: LibraryTrack): TransferTrack {
    return {
        path: track.path,
        title: track.rawTitle ?? '',
        artist: (track.rawArtists ?? []).filter((a) => a && a.trim().length > 0).join(', '),
        album: track.rawAlbumTitle ?? '',
        durationMs: Math.max(0, Math.round(track.durationInMilliseconds ?? 0)),
    };
}

export function buildJsonExport(name: string, tracks: TransferTrack[], exportedAt: Date, smartPlaylistXml?: string): string {
    const file: PlaylistTransferFile = {
        kind: PLAYLIST_FILE_KIND,
        version: 1,
        name,
        exportedAt: exportedAt.toISOString(),
        tracks: smartPlaylistXml != undefined ? [] : tracks,
    };
    if (smartPlaylistXml != undefined) file.smartPlaylistXml = smartPlaylistXml;
    return JSON.stringify(file, undefined, 2);
}

/** Extended M3U: other players show the title and length; Dopamine reads them back to find songs. */
export function buildM3u8Export(name: string, tracks: TransferTrack[]): string {
    const lines: string[] = ['#EXTM3U', `#PLAYLIST:${oneLine(name)}`];
    for (const t of tracks) {
        const seconds = t.durationMs > 0 ? Math.round(t.durationMs / 1000) : -1;
        const label = t.artist && t.title ? `${t.artist} - ${t.title}` : t.title || fileNameOf(t.path);
        lines.push(`#EXTINF:${seconds},${oneLine(label)}`);
        lines.push(t.path);
    }
    return lines.join('\n') + '\n';
}

export function exportFileName(name: string, format: ExportFormat): string {
    return `${safeFileName(name)}.${format}`;
}

/** Reads a picked file. Throws an Error with a message for the person if it isn't a playlist. */
export function parsePlaylistFile(text: string, fileName: string): ParsedPlaylistFile {
    const body = (text ?? '').replace(/^\uFEFF/, '');
    const trimmed = body.trim();
    const fallbackName = stripExtension(fileNameOf(fileName)) || 'Imported playlist';

    if (trimmed.startsWith('{')) return parseJson(trimmed, fallbackName);
    if (trimmed.startsWith('<')) return parseSmartPlaylistXml(trimmed, fallbackName);
    return parseM3u(body, fallbackName);
}

function parseJson(text: string, fallbackName: string): ParsedPlaylistFile {
    let data: Partial<PlaylistTransferFile>;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error("This file isn't a playlist.");
    }
    if (data == undefined || data.kind !== PLAYLIST_FILE_KIND) {
        throw new Error("This file isn't a Dopamine playlist.");
    }
    const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : fallbackName;
    if (typeof data.smartPlaylistXml === 'string' && data.smartPlaylistXml.trim()) {
        return { name, tracks: [], smartPlaylistXml: data.smartPlaylistXml };
    }
    const tracks: TransferTrack[] = (Array.isArray(data.tracks) ? data.tracks : [])
        .filter((t) => t != undefined && typeof t === 'object')
        .map((t) => ({
            path: str(t.path),
            title: str(t.title),
            artist: str(t.artist),
            album: str(t.album),
            durationMs: Number.isFinite(Number(t.durationMs)) ? Math.max(0, Number(t.durationMs)) : 0,
        }))
        .filter((t) => t.path || t.title);
    if (tracks.length === 0) throw new Error('This playlist has no songs.');
    return { name, tracks };
}

function parseSmartPlaylistXml(text: string, fallbackName: string): ParsedPlaylistFile {
    if (!/<smartplaylist[\s>]/i.test(text)) throw new Error("This file isn't a playlist.");
    const m = /<name>([\s\S]*?)<\/name>/i.exec(text);
    const name = m ? unescapeXml(m[1]).trim() : '';
    return { name: name || fallbackName, tracks: [], smartPlaylistXml: text };
}

function parseM3u(text: string, fallbackName: string): ParsedPlaylistFile {
    let name = '';
    const tracks: TransferTrack[] = [];
    let pending: { title: string; artist: string; durationMs: number } | undefined;

    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith('#')) {
            if (/^#PLAYLIST:/i.test(line)) name = line.substring(10).trim();
            const ext = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)[^,]*,(.*)$/i.exec(line);
            if (ext) {
                const seconds = Number(ext[1]);
                const label = ext[2].trim();
                const dash = label.indexOf(' - ');
                pending = {
                    durationMs: seconds > 0 ? Math.round(seconds * 1000) : 0,
                    artist: dash > 0 ? label.substring(0, dash).trim() : '',
                    title: dash > 0 ? label.substring(dash + 3).trim() : label,
                };
            }
            continue;
        }
        tracks.push({ path: decodeFileUrl(line), title: pending?.title ?? '', artist: pending?.artist ?? '', album: '', durationMs: pending?.durationMs ?? 0 });
        pending = undefined;
    }

    if (tracks.length === 0) throw new Error("This file isn't a playlist, or it has no songs.");
    return { name: name || fallbackName, tracks };
}

/**
 * Finds each song of a playlist file in the library, keeping the file's order. Tries, in turn:
 * the same path; the same title and artist (closest length wins); the same file name and length.
 */
export function matchTracks<T extends LibraryTrack>(entries: TransferTrack[], library: T[]): MatchResult<T> {
    const byPath = new Map<string, T>();
    const byTitleArtist = new Map<string, T[]>();
    const byTitle = new Map<string, T[]>();
    const byFileName = new Map<string, T[]>();

    for (const t of library) {
        byPath.set(normPath(t.path), t);
        const title = norm(t.rawTitle);
        if (title) {
            push(byTitle, title, t);
            for (const artist of t.rawArtists ?? []) {
                if (norm(artist)) push(byTitleArtist, `${title}|${norm(artist)}`, t);
            }
        }
        push(byFileName, norm(stripExtension(fileNameOf(t.path))), t);
    }

    const found: T[] = [];
    const missing: TransferTrack[] = [];

    for (const e of entries) {
        const match = findOne(e, byPath, byTitleArtist, byTitle, byFileName);
        if (match) found.push(match);
        else missing.push(e);
    }

    return { found, missing };
}

function findOne<T extends LibraryTrack>(
    e: TransferTrack,
    byPath: Map<string, T>,
    byTitleArtist: Map<string, T[]>,
    byTitle: Map<string, T[]>,
    byFileName: Map<string, T[]>,
): T | undefined {
    if (e.path) {
        const same = byPath.get(normPath(e.path));
        if (same) return same;
    }

    const title = norm(e.title);
    if (title) {
        // An export can list several artists ("A, B"); any one of them is enough.
        const artists = e.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i).map(norm).filter((a) => a);
        const candidates: T[] = [];
        for (const a of artists) candidates.push(...(byTitleArtist.get(`${title}|${a}`) ?? []));
        if (candidates.length > 0) return closest(candidates, e.durationMs, 0);
        // No artist in the file: a title alone counts only when the length agrees too.
        if (artists.length === 0) {
            const byLength = closest(byTitle.get(title) ?? [], e.durationMs, 3000);
            if (byLength) return byLength;
        }
    }

    if (e.path) {
        const sameName = byFileName.get(norm(stripExtension(fileNameOf(e.path)))) ?? [];
        if (sameName.length === 1 && e.durationMs === 0) return sameName[0];
        const byLength = closest(sameName, e.durationMs, 3000);
        if (byLength) return byLength;
    }

    return undefined;
}

/** The candidate closest in length; with a tolerance, none further off than that. */
function closest<T extends LibraryTrack>(candidates: T[], durationMs: number, toleranceMs: number): T | undefined {
    if (candidates.length === 0) return undefined;
    if (durationMs <= 0) return toleranceMs > 0 ? undefined : candidates[0];
    let best: T | undefined;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
        const diff = Math.abs((c.durationInMilliseconds ?? 0) - durationMs);
        if (diff < bestDiff) {
            best = c;
            bestDiff = diff;
        }
    }
    return toleranceMs > 0 && bestDiff > toleranceMs ? undefined : best;
}

/** "Road trip" → "Road trip (2)" while that name is taken (case is ignored). */
export function uniquePlaylistName(name: string, taken: string[]): string {
    const lower = new Set(taken.map((n) => n.toLocaleLowerCase()));
    if (!lower.has(name.toLocaleLowerCase())) return name;
    for (let n = 2; ; n++) {
        const candidate = `${name} (${n})`;
        if (!lower.has(candidate.toLocaleLowerCase())) return candidate;
    }
}

/** A name that works as a file name on Android, Windows, macOS and Linux. */
export function safeFileName(name: string): string {
    const cleaned = (name ?? '')
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\.+|\.+$/g, '');
    return cleaned || 'Imported playlist';
}

/** Puts a new name into smart playlist XML. */
export function renameSmartPlaylistXml(xml: string, name: string): string {
    const escaped = escapeXml(name);
    if (/<name>[\s\S]*?<\/name>/i.test(xml)) return xml.replace(/<name>[\s\S]*?<\/name>/i, `<name>${escaped}</name>`);
    return xml.replace(/<smartplaylist([^>]*)>/i, `<smartplaylist$1>\n  <name>${escaped}</name>`);
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
}

function norm(s: string | undefined): string {
    return (s ?? '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '');
}

function normPath(p: string): string {
    return p.replace(/\\/g, '/').toLocaleLowerCase();
}

function fileNameOf(p: string): string {
    const s = (p ?? '').replace(/\\/g, '/');
    return s.substring(s.lastIndexOf('/') + 1);
}

function stripExtension(name: string): string {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.substring(0, dot) : name;
}

function decodeFileUrl(line: string): string {
    if (!/^file:\/\//i.test(line)) return line;
    try {
        const decoded = decodeURIComponent(line.replace(/^file:\/\//i, ''));
        // file:///C:/Music → C:/Music
        return /^\/[A-Za-z]:\//.test(decoded) ? decoded.substring(1) : decoded;
    } catch {
        return line;
    }
}

function oneLine(s: string): string {
    return s.replace(/[\r\n]+/g, ' ');
}

function str(v: unknown): string {
    return typeof v === 'string' ? v : v == undefined ? '' : String(v);
}

function escapeXml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function unescapeXml(s: string): string {
    return s
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&');
}
