// How artist tags are read and which artist a song is "by".
//
// Tagging convention: the album artist is the song's main artist; everyone on the song (the main
// artist and anyone featured) is in the artist tag, a.k.a. contributing artists. Android's media
// scanner reports several artists as one value joined with "/" (ID3v2.3 style) or ";", so the
// artist tag is split on those. Names that really contain one ("AC/DC") are kept whole when
// they're an album artist anywhere in the library.

const COMPILATION = /^(various( artists)?|va|v\.a\.|soundtrack|original soundtrack|ost|compilation)$/i;

export const UNKNOWN_ARTIST = 'Unknown';

export function isCompilationArtist(name: string): boolean {
    return COMPILATION.test(name.trim());
}

/** Values of a field stored as ";Name;;Other;". */
export function splitDelimited(value: string | undefined | null): string[] {
    if (!value) return [];
    return value
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
}

/**
 * The artists in an artist tag as the scanner reports it: "Fort Minor/Styles of Beyond" →
 * ["Fort Minor", "Styles of Beyond"]. `keepWhole`: names to leave in one piece (lowercase).
 */
export function splitArtistTag(value: string | undefined | null, keepWhole: ReadonlySet<string> = new Set()): string[] {
    if (!value) return [];
    let text = String(value);
    // Protect names like "AC/DC" by swapping them for placeholders while splitting.
    const kept: string[] = [];
    for (const name of keepWhole) {
        if (!/[/;]/.test(name)) continue;
        const at = text.toLowerCase().indexOf(name);
        if (at < 0) continue;
        kept.push(text.substring(at, at + name.length));
        text = `${text.substring(0, at)}\u0001${kept.length - 1}\u0001${text.substring(at + name.length)}`;
    }
    const names: string[] = [];
    for (const part of text.split(/[/;\u0000]/)) {
        const name = part.replace(/\u0001(\d+)\u0001/g, (_, i: string) => kept[Number(i)]).trim();
        if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
    }
    return names;
}

/** Album artists that contain a separator ("AC/DC"), lowercase: kept whole when splitting artist tags. */
export function namesWithSeparators(albumArtists: Array<string | undefined | null>): Set<string> {
    const names = new Set<string>();
    for (const a of albumArtists) {
        const name = (a ?? '').trim().toLowerCase();
        if (name && /[/;]/.test(name)) names.add(name);
    }
    return names;
}

/**
 * Who a song is by: its album artist (the main artist), or on compilations ("Various Artists")
 * and songs without an album artist, the first artist of the song itself. Fields as stored
 * (";Name;;Other;").
 */
export function mainArtist(row: { albumArtists: string | undefined | null; artists: string | undefined | null }): string {
    const albumArtists = splitDelimited(row.albumArtists);
    const artists = splitDelimited(row.artists);
    const isCompilation = albumArtists.length === 0 || albumArtists.every(isCompilationArtist);
    if (!isCompilation) return albumArtists.join(', ');
    if (artists.length > 0) return artists[0];
    if (albumArtists.length > 0) return albumArtists.join(', ');
    return UNKNOWN_ARTIST;
}

/** mainArtist for a library song (a TrackModel). */
export function songMainArtist(song: unknown): string {
    const raw = (song as { track?: { albumArtists?: string; artists?: string } }).track;
    return mainArtist({ albumArtists: raw?.albumArtists, artists: raw?.artists });
}

/** A song title as lyrics sites list it: without "(feat. …)", "[ft. …]" or " featuring …". */
export function titleForLookup(title: string): string {
    return title
        .replace(/\s*[([](feat\.?|ft\.?|featuring)\s[^)\]]*[)\]]/gi, '')
        .replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/i, '')
        .trim();
}
