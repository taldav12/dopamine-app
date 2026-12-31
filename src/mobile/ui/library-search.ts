/** Searching the library: what counts as a match, and which matches come first. */
import { soundQuery, soundScore } from './hebrew-sounds';

/** Matches by sound come after all others. */
const BY_SOUND = 1000;

/** Lower case, without accents, Hebrew vowel points or quote marks, so "beyonce" finds "Beyoncé" and "dont" finds "Don't". */
export function searchText(text: string | undefined): string {
    return (text ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f\u0591-\u05bd\u05bf-\u05c7]/g, '')
        .replace(/['’‘`´"“”״׳]/g, '')
        .toLocaleLowerCase()
        .trim();
}

/**
 * How well `text` fits the query: 0 the same, 1 starts with it, 2 a later word starts with it,
 * 3 somewhere inside a word, undefined not at all. Both already went through searchText.
 */
export function matchRank(text: string, query: string): number | undefined {
    const at = text.indexOf(query);
    if (at < 0) return undefined;
    if (at === 0) return text.length === query.length ? 0 : 1;
    for (let i = at; i > 0; i = text.indexOf(query, i + 1)) if (!/[\p{L}\p{N}]/u.test(text[i - 1])) return 2;
    return 3;
}

/** One thing to search: its name, then what else finds it (a song's artist and album), most telling first. */
export type SearchFields = string[];

/** Lower is better. A match in the name beats one in the other fields; words spread over several fields come last. */
export function searchScore(fields: SearchFields, query: string): number | undefined {
    for (let i = 0; i < fields.length; i++) {
        const rank = matchRank(fields[i], query);
        if (rank !== undefined) return i * 10 + rank;
    }
    const words = query.split(/\s+/);
    if (words.length > 1 && words.every((w) => fields.some((f) => f.includes(w)))) return 100;
    return undefined;
}

/**
 * The items that match, best first; equally good ones keep the order they came in.
 * Hebrew names are also found by how they sound in English letters.
 */
export function searchItems<T>(items: readonly T[], fieldsOf: (item: T) => SearchFields, query: string): T[] {
    const q = searchText(query);
    if (!q) return [];
    const sounds = soundQuery(q);
    const hits: Array<{ item: T; score: number }> = [];
    for (const item of items) {
        const fields = fieldsOf(item);
        let score = searchScore(fields, q);
        if (score === undefined && sounds) {
            const bySound = soundScore(fields, sounds);
            if (bySound !== undefined) score = BY_SOUND + bySound;
        }
        if (score !== undefined) hits.push({ item, score });
    }
    return hits.sort((a, b) => a.score - b.score).map((h) => h.item);
}
