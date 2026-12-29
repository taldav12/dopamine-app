/** Finding songs by a line of their lyrics. */
import { matchRank } from './library-search';

/** The matching line, cut in three: before the words that were typed, the words, and after them. */
export interface LyricMatch {
    before: string;
    hit: string;
    after: string;
}

/** A song's lyrics, ready to be searched. */
export interface SearchableLyrics {
    lines: string[];
    /** All lines after each other, through plain(). */
    text: string;
}

/** Lyrics shorter than this match nearly every song. */
export const MIN_LYRICS_QUERY = 2;
/** Longer beginnings of a line are cut, so the words that were typed are in sight. */
const LONGEST_BEFORE = 22;

const DROPPED = /[\u0300-\u036f\u0591-\u05bd\u05bf-\u05c7'’‘`´"“”״׳]/g;

/** Like searchText, and punctuation doesn't count either: "oh, you" is found by "oh you". */
export function plain(text: string): string {
    return text
        .normalize('NFD')
        .replace(DROPPED, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

export function searchable(lines: string[]): SearchableLyrics {
    const kept = lines.map((l) => l.trim()).filter((l) => l !== '');
    return { lines: kept, text: plain(kept.join('\n')) };
}

/** plain(), with for each of its characters where in `text` it came from. */
function plainWithPlaces(text: string): { text: string; from: number[]; to: number[] } {
    let out = '';
    const from: number[] = [];
    const to: number[] = [];
    let at = 0;
    for (const char of text) {
        const end = at + char.length;
        const letters = char.normalize('NFD').replace(DROPPED, '').toLowerCase();
        if (letters === '') {
            // An accent or vowel point on its own belongs to the letter before it.
            if (to.length > 0 && out[out.length - 1] !== ' ') to[to.length - 1] = end;
        }
        for (const l of letters) {
            const c = /[\p{L}\p{N}]/u.test(l) ? l : ' ';
            if (c === ' ' && (out === '' || out.endsWith(' '))) continue;
            out += c;
            for (let i = 0; i < c.length; i++) {
                from.push(at);
                to.push(end);
            }
        }
        at = end;
    }
    return { text: out, from, to };
}

/** Where the words are: at the start of a word if they are anywhere, else inside one ("הרוח" in "והרוח"). */
function placeOf(text: string, query: string): number {
    const first = text.indexOf(query);
    for (let i = first; i >= 0; i = text.indexOf(query, i + 1)) if (i === 0 || text[i - 1] === ' ') return i;
    return first;
}

/** 1 for words that start where a word starts, 3 for inside one, undefined for not there. `query` went through plain(). */
export function lyricsRank(lyrics: SearchableLyrics, query: string): number | undefined {
    const rank = matchRank(lyrics.text, query);
    return rank === undefined ? undefined : rank === 3 ? 3 : 1;
}

/** The line that holds the words; two lines ("one / two") when they run on into the next. */
export function matchIn(lyrics: SearchableLyrics, query: string): LyricMatch | undefined {
    const whole = plainWithPlaces(lyrics.lines.join('\n'));
    const at = placeOf(whole.text, query);
    if (at < 0) return undefined;
    const start = whole.from[at];
    const end = whole.to[at + query.length - 1];
    const text = lyrics.lines.join('\n');
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = text.indexOf('\n', end);
    const show = (s: string): string => s.replace(/\n/g, ' / ');
    let before = start === 0 ? '' : text.substring(lineStart, start);
    if (before.length > LONGEST_BEFORE) {
        const words = before.substring(before.length - LONGEST_BEFORE);
        const space = words.indexOf(' ');
        before = `… ${space >= 0 && space < words.length - 1 ? words.substring(space + 1) : words}`;
    }
    return { before, hit: show(text.substring(start, end)), after: text.substring(end, lineEnd < 0 ? undefined : lineEnd) };
}
