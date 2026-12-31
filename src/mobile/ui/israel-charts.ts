/**
 * Israel's yearly charts for "Top charts": the radio stations' listener charts, as listed on Hebrew
 * Wikipedia. Finished years come with the app (assets/charts/israel.json); a year that's published
 * later is read from Wikipedia itself. Plain functions, so they can be tested without the app.
 */
import type { ChartSong } from './trending';

/** Hebrew songs, or the international ones (stations chart them apart). */
export type IsraelSongs = 'he' | 'in';

/** One year as it's saved: who made the chart, then "title, artist, other spellings" per song, in order. */
export type IsraelYear = [station: string, songs: Array<[title: string, artist: string, also?: string]>];

export interface IsraelCharts {
    he: Record<string, IsraelYear>;
    in: Record<string, IsraelYear>;
    /** Artists as Hebrew Wikipedia writes them → as they write themselves. */
    names: Record<string, string>;
}

/** The pages new years are added to. */
const PAGES: Record<IsraelSongs, string> = {
    he: 'מצעד הפזמונים העברי השנתי (ה\'תש"ף ואילך)',
    in: 'מצעד הפזמונים הבין-לאומי השנתי (2020 ואילך)',
};

/** A shorter list is one that's still being written. */
const FULL_LIST = 20;

export function israelPageUrl(songs: IsraelSongs): string {
    return `https://he.wikipedia.org/wiki/${encodeURIComponent(PAGES[songs].replace(/ /g, '_'))}?action=raw`;
}

/** The years there's a chart for, newest first. */
export function israelYears(charts: Record<string, IsraelYear>): number[] {
    return Object.keys(charts)
        .map(Number)
        .sort((a, b) => b - a);
}

/** The picked year, or the nearest one there is: Hebrew charts start in 1969, international ones in 1962. 0 is the newest. */
export function nearestYear(years: number[], picked: number): number {
    if (years.length === 0) return 0;
    if (picked <= 0) return years[0];
    return years.reduce((best, y) => (Math.abs(y - picked) < Math.abs(best - picked) ? y : best));
}

export function israelSongs(year: IsraelYear): ChartSong[] {
    return year[1].map(([title, artist, also], i) => ({ rank: i + 1, title, artist, move: 'none', ...(also ? { also } : {}) }));
}

const LINK = /\[\[([^[\]|]*)(?:\|([^[\]]*))?\]\]/g;

/** Wiki text without references, templates and marks; links stay. */
function withoutMarks(s: string): string {
    let t = s.replace(/<!--[\s\S]*?-->|<ref[^>]*\/>|<ref[\s\S]*?<\/ref>|<[^>]*>/g, '').replace(/[\u200e\u200f]/g, '');
    t = t.replace(/\{\{משמאל לימין\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}/g, '$1');
    for (let i = 0; i < 4; i++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
    return t.replace(/'{2,}/g, '').replace(/\s+/g, ' ').trim();
}

function withoutLinks(s: string): string {
    return s.replace(LINK, (_, to: string, shown?: string) => shown ?? to);
}

function cleanTitle(raw: string): string {
    return withoutLinks(withoutMarks(raw))
        .replace(/\s*\(גרסת כיסוי\)|(?<=\S)\s+[–-]\s+גרסה.*$/g, '')
        .replace(/^["“”״\s]+|["“”״,\s]+$/g, '')
        // "?What's Up": the mark slipped to the front of an English title on a right-to-left page.
        .replace(/^([?!])\s*([^?!]+)$/, '$2$1')
        // "Golden" from a film: only what's inside the quotes is the title.
        .replace(/^([^"]{2,})"\s.*$/, '$1');
}

/**
 * The artists of one song. International ones are given their own names ("[[ליידי גאגא]] ו[[ברונו מארס]]"
 * gives "Lady Gaga & Bruno Mars"); Hebrew ones stay as they are, with the English spellings beside them.
 */
export function israelArtists(raw: string, songs: IsraelSongs, names: Record<string, string>): { artist: string; also: string } {
    // The writer and composer follow in brackets.
    const text = withoutMarks(raw).replace(/(?:\s*\((?:[^()[\]]|\[\[[^\]]*\]\]|\([^()]*\))*\)?)+\s*$/, '');
    const links: string[] = [];
    const own = (to: string, shown: string): string => names[to] ?? names[shown] ?? (/[א-ת]/.test(to) ? shown : to.replace(/\s*\([^)]*\)$/, ''));
    // Each link becomes a number between marks, so an "and" inside a name isn't taken for one between names.
    const marked = text.replace(LINK, (_, to: string, shown?: string) => {
        links.push(`${to}|${shown ?? to}`);
        return `\u0001${links.length - 1}\u0001`;
    });
    const show = (part: string): string =>
        part.replace(/\u0001(\d+)\u0001/g, (_, n: string) => {
            const [to, shown] = links[Number(n)].split('|');
            return songs === 'in' ? own(to, shown) : shown;
        });
    const pieces = marked.split(/(\s*,\s*ו?|\s+(?:בהשתתפות|בשיתוף(?: עם)?|(?:ב?יחד )?עם|מארח(?:ת|ים|ות)? את|&|feat\.?)\s+|\s+ו-?(?=[\u0001A-Za-z0-9]))/);
    const people: string[] = [];
    let artist = '';
    pieces.forEach((piece, i) => {
        if (i % 2 === 1) {
            if (songs === 'he') artist += piece;
            else artist += /^\s*,\s*$/.test(piece) ? ', ' : /^\s*,?\s*(ו-?|&)\s*$/.test(piece) ? ' & ' : ' feat. ';
            return;
        }
        const bare = piece.trim();
        const shown = names[bare] && songs === 'in' ? names[bare] : show(piece);
        artist += shown;
        for (const n of bare.split(/\s+ו(?=[א-ת]{2})/)) {
            const [to, name] = /^\u0001\d+\u0001$/.test(n) ? links[Number(n.slice(1, -1))].split('|') : [n, show(n)];
            if (songs === 'he' && n !== marked) people.push(name);
            const english = names[to] ?? names[name];
            if (english) people.push(english);
        }
    });
    artist = artist.replace(/^["\s.,]+|["\s,]+$/g, '').replace(/\s+/g, ' ');
    const also = [...new Set(people.map((p) => p.trim()))].filter((p) => p && p !== artist);
    return { artist, also: songs === 'he' ? also.join(', ') : '' };
}

/** One line of a chart, "title – artist (writer)", as it's saved. */
export function israelSong(title: string, artist: string, songs: IsraelSongs, names: Record<string, string>): IsraelYear[1][number] {
    const by = israelArtists(artist, songs, names);
    return by.also ? [cleanTitle(title), by.artist, by.also] : [cleanTitle(title), by.artist];
}

/**
 * Reads one year from a page's wiki text: Galgalatz's list, the "# " lines under it. Undefined when
 * the year isn't there or its list isn't finished.
 */
export function parseIsraelYear(wiki: string, songs: IsraelSongs, year: number, names: Record<string, string>): IsraelYear | undefined {
    let inYear = false;
    let inChart = false;
    const rows: IsraelYear[1] = [];
    for (const line of wiki.split('\n')) {
        const heading = /^(={2,4})(.*?)={2,4}\s*(?:<|$)/.exec(line);
        if (heading) {
            if (rows.length > 0) break;
            const words = withoutLinks(withoutMarks(heading[2]));
            const named = /(?:^|[^\d–-]|[–-]\s)((?:19|20)\d\d)\s*$/.exec(words);
            const isYear = songs === 'in' ? /^\s*\d{4}\s*$/.test(words) : heading[1] === '==';
            if (isYear) inYear = named !== null && Number(named[1]) === year;
            inChart = inYear && (songs === 'in' || words.includes('גלגלצ'));
            continue;
        }
        if (!inChart) continue;
        const item = /^(?:\{\{טורים.*?|\|?\s*(?:תוכן|1)\s*=\s*)?#\s*(.+)$/.exec(line);
        if (!item) {
            if (rows.length > 0) break;
            continue;
        }
        // Past the closing quote first: a title can have a dash of its own.
        const parts = /^([^"]*"[^"]+"[^\s–—-]*)\s*[–—-]?\s*(.+)$/.exec(item[1]) ?? /^(.+?)\s+[–—-]\s+(.+)$/.exec(item[1]);
        if (!parts) return undefined;
        rows.push(israelSong(parts[1], parts[2], songs, names));
    }
    if (rows.length < FULL_LIST || rows.some(([t, a]) => !t || !a)) return undefined;
    return ['Galgalatz', rows];
}
