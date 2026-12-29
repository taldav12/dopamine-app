// Picks a song's lyrics from what LRCLIB (lrclib.net) answers.
import { normalizeTitle } from './musicbrainz';

export interface LrclibSong {
    trackName?: string;
    artistName?: string;
    /** Seconds. */
    duration?: number;
    instrumental?: boolean;
    plainLyrics?: string | null;
    syncedLyrics?: string | null;
}

export interface FoundLyrics {
    /** Empty for a song without words. */
    text: string;
}

/** Another recording of the same song (live, extended) can still have the same words, so this is roomy. */
const LONGEST_DIFFERENCE_S = 15;
/** Without a name to compare, the length has to tell that it's the same song. */
const SAME_LENGTH_S = 3;

/** Written in Latin letters, as opposed to Hebrew, Cyrillic and so on. */
export function isLatin(name: string): boolean {
    return /^[^\p{L}]*\p{Script=Latin}/u.test(name);
}

/** The lyrics, with times if there are any. */
export function lyricsOf(song: LrclibSong): FoundLyrics | undefined {
    const text = song.syncedLyrics?.trim() || song.plainLyrics?.trim() || '';
    return text || song.instrumental ? { text } : undefined;
}

/** The same artist, or one of several. */
function isBy(artist: string, wanted: string): boolean {
    const by = normalizeTitle(artist);
    return by !== '' && wanted !== '' && (` ${by} `.includes(` ${wanted} `) || ` ${wanted} `.includes(` ${by} `));
}

/**
 * The result that is this song: same title and artist, about as long; the closest in length wins.
 * An artist written in other letters ("Omer Adam", "עומר אדם") can't be compared: then the song has
 * to be exactly as long.
 */
export function chooseLyrics(results: LrclibSong[], title: string, artist: string, seconds: number): FoundLyrics | undefined {
    const wantedTitle = normalizeTitle(title);
    const wantedArtist = normalizeTitle(artist);
    const off = (r: LrclibSong): number => (seconds > 0 && r.duration ? Math.abs(r.duration - seconds) : 0);
    const fits = (r: LrclibSong): boolean => {
        const by = r.artistName ?? '';
        if (normalizeTitle(r.trackName ?? '') !== wantedTitle) return false;
        if (isBy(by, wantedArtist)) return off(r) <= LONGEST_DIFFERENCE_S;
        return by !== '' && isLatin(by) !== isLatin(artist) && seconds > 0 && !!r.duration && off(r) <= SAME_LENGTH_S;
    };
    const same = results.filter(fits).sort((a, b) => off(a) - off(b));
    for (const r of same) if (r.syncedLyrics?.trim() || r.plainLyrics?.trim()) return lyricsOf(r);
    return same.length > 0 ? lyricsOf(same[0]) : undefined;
}
