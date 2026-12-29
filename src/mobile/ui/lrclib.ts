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

/** The lyrics, with times if there are any. */
export function lyricsOf(song: LrclibSong): FoundLyrics | undefined {
    const text = song.syncedLyrics?.trim() || song.plainLyrics?.trim() || '';
    return text || song.instrumental ? { text } : undefined;
}

/** The result that is this song: same title and artist, about as long; the closest in length wins. */
export function chooseLyrics(results: LrclibSong[], title: string, artist: string, seconds: number): FoundLyrics | undefined {
    const wantedTitle = normalizeTitle(title);
    const wantedArtist = normalizeTitle(artist);
    const off = (r: LrclibSong): number => (seconds > 0 && r.duration ? Math.abs(r.duration - seconds) : 0);
    const same = results
        .filter((r) => {
            const by = normalizeTitle(r.artistName ?? '');
            return (
                normalizeTitle(r.trackName ?? '') === wantedTitle &&
                by !== '' &&
                (` ${by} `.includes(` ${wantedArtist} `) || ` ${wantedArtist} `.includes(` ${by} `)) &&
                off(r) <= LONGEST_DIFFERENCE_S
            );
        })
        .sort((a, b) => off(a) - off(b));
    for (const r of same) if (r.syncedLyrics?.trim() || r.plainLyrics?.trim()) return lyricsOf(r);
    return same.length > 0 ? lyricsOf(same[0]) : undefined;
}
