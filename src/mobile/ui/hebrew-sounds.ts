/**
 * Finding Hebrew names by typing how they sound in English letters: "shemesh" finds "שמש".
 * What was typed becomes a pattern of the Hebrew letters that could write it. Nothing is translated.
 */

/** The Hebrew letters one or more English consonants can stand for; longer spellings go first. */
const CONSONANTS: Array<[string, string]> = [
    ['tch', 'צ'],
    ['sh', 'ש'],
    // "Svika" is צביקה.
    ['sv', '[סשצ](?:ב|ו{1,2})'],
    ['ch', '[חכךצץ]'],
    ['kh', '[חכך]'],
    ['th', '[תט]ה?'],
    ['ph', '[פף]'],
    ['ck', '[קכך]'],
    ['tz', '(?:[צץ]|[טת][סז])'],
    ['ts', '(?:[צץ]|[טת]ס)'],
    ['zh', '(?:ז|[זצ][הח])'],
    ['sz', '[סשז]'],
    ['dj', 'ג'],
    ['b', 'ב'],
    ['c', '[קכךס]'],
    ['d', 'ד'],
    ['f', '[פף]'],
    ['g', 'ג'],
    ['h', '[הח]'],
    ['j', '[גי]'],
    ['k', '[קכך]'],
    ['l', 'ל'],
    ['m', '[מם]'],
    ['n', '[נן]'],
    ['p', '[פף]'],
    ['q', 'ק'],
    ['r', 'ר'],
    ['s', '[סשז]'],
    ['t', '[טת]'],
    ['v', '(?:ב|ו{1,2})'],
    ['w', 'ו{1,2}'],
    ['x', '[קכ]ס'],
    ['y', 'י{1,2}'],
    ['z', '[זצץ]'],
];

/** The letters that may write a vowel. Mostly Hebrew doesn't write it at all. */
const VOWELS: Record<string, string> = { a: 'אע', e: 'אעי', i: 'אעי', o: 'אעו', u: 'אעו' };

/** "the", "and", "in", "to" and so on are written onto the front of a Hebrew word. */
const ATTACHED = '[הושבלכמ]{1,2}';
/** A short word fits too much with any of them in front ("bad" would find לבד), so only "the" counts. */
const ATTACHED_TO_SHORT = 'ה';
const WORD_START = '(?<![\\p{L}\\p{N}])';
const WORD_END = '(?![\\p{L}\\p{N}])';
const BETWEEN_WORDS = '[^\\p{L}\\p{N}]+';

/** With fewer sounds than this the start of a word fits far too much, so only whole words count. */
const ENOUGH_SOUNDS = 3;
/** Anything shorter ("or", "me") has to be the whole name. */
const ENOUGH_LETTERS = 3;

interface Sounds {
    pattern: string;
    /** How many letters the Hebrew word must have at the least. */
    count: number;
}

function soundsOf(word: string): Sounds {
    let pattern = '';
    let count = 0;
    let at = 0;
    while (at < word.length) {
        const vowels = /^[aeiou]+/.exec(word.substring(at))?.[0];
        if (vowels !== undefined) {
            const letters = [...new Set([...vowels].flatMap((v) => [...VOWELS[v]]))].join('');
            if (at === 0) {
                // A word can't start with a vowel in Hebrew: a silent letter carries it.
                pattern += `${/^[ei]/.test(vowels) ? '[אעי]' : '[אע]'}[${letters}]{0,${vowels.length}}`;
                count++;
            } else {
                // A name can also end in a silent ה.
                const silent = at + vowels.length === word.length ? 'ה' : '';
                pattern += `[${letters}${silent}]{0,${vowels.length + 1}}`;
            }
            at += vowels.length;
            continue;
        }
        const [latin, hebrew] = CONSONANTS.find(([l]) => word.startsWith(l, at))!;
        at += latin.length;
        // "Danny" is דני.
        const doubled = latin.length === 1 && word[at] === latin;
        if (doubled) at++;
        pattern += doubled ? `(?:${hebrew}){1,2}` : hebrew;
        count++;
    }
    // "Guy" is גיא.
    if (/[aeiou]y$/.test(word)) pattern += 'א?';
    return { pattern, count };
}

/** What was typed, ready to be looked for by sound. */
export interface SoundQuery {
    phrase: RegExp;
    /** The same with "the", "in" and so on attached in front: "shemesh" in "השמש". */
    attached?: RegExp;
    words: Array<{ text: string; sounds?: RegExp }>;
}

/** Undefined when nothing in it could be Hebrew in English letters. `query` went through searchText. */
export function soundQuery(query: string): SoundQuery | undefined {
    // "ha shemesh" and "ve ani" are one word in Hebrew.
    const typed = query.replace(/(?<![\p{L}\p{N}])(ha|ve)[\s-]+(?=[a-z])/gu, '$1');
    const words = typed.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== '');
    const parts = words.map((w) => (/^[a-z]+$/.test(w) ? soundsOf(w) : undefined));
    const count = parts.reduce((sum, p) => sum + (p?.count ?? 0), 0);
    if (count === 0) return undefined;

    // The last word may still be half typed.
    const unfinished = count >= ENOUGH_SOUNDS;
    const patterns = words.map((w, i) => parts[i]?.pattern ?? w);
    const phrase = patterns.join(BETWEEN_WORDS) + (unfinished ? '' : WORD_END);
    if (words.join('').length < ENOUGH_LETTERS) return { phrase: new RegExp(`^${phrase}$`, 'u'), words: [] };
    const attached = unfinished ? ATTACHED : ATTACHED_TO_SHORT;
    return {
        phrase: new RegExp(WORD_START + phrase, 'u'),
        attached: new RegExp(WORD_START + attached + phrase, 'u'),
        words: words.map((text, i) => ({
            text,
            sounds:
                parts[i] &&
                new RegExp(`${WORD_START}(?:${attached})?${patterns[i]}${unfinished && i === words.length - 1 ? '' : WORD_END}`, 'u'),
        })),
    };
}

/** How well a name fits by sound: 0 all of it, 1 its start, 2 a later word, 3 with something attached in front. */
function soundRank(text: string, query: SoundQuery): number | undefined {
    const match = query.phrase.exec(text);
    if (match) return match.index > 0 ? 2 : match[0].length === text.length ? 0 : 1;
    return query.attached?.test(text) === true ? 3 : undefined;
}

/** Like searchScore, by sound. Lower is better. */
export function soundScore(fields: string[], query: SoundQuery): number | undefined {
    if (!fields.some((f) => /[א-ת]/.test(f))) return undefined;
    for (let i = 0; i < fields.length; i++) {
        const rank = soundRank(fields[i], query);
        if (rank !== undefined) return i * 10 + rank;
    }
    // Words spread over the fields; the artist may well be written in English and the song in Hebrew.
    if (query.words.length > 1 && query.words.every((w) => fields.some((f) => f.includes(w.text) || w.sounds?.test(f)))) return 100;
    return undefined;
}
