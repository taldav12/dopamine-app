/**
 * "Top charts" on Home: the daily Spotify chart (as republished by kworb.net), minus the songs
 * already in the library. Plain functions, so they can be tested without the app.
 */

export type TrendingRegion = 'global' | 'il' | 'us';
export type TrendingPeriod = 'day' | 'week' | 'year';
/** 'none' on charts that don't say how songs moved (the year's). */
export type TrendingMove = 'up' | 'down' | 'same' | 'new' | 'none';

export interface ChartSong {
    rank: number;
    title: string;
    artist: string;
    move: TrendingMove;
    /** Set on the shelf's songs: already in the library. */
    owned?: boolean;
}

export interface LibrarySong {
    title: string;
    artists: string[];
}

export const TRENDING_COUNT = 10;
/** "Show next 10" goes this far down the list. */
export const TRENDING_MAX = 100;

/** The oldest single year kworb has a "released in" list for. */
export const TRENDING_FIRST_YEAR = 2010;
/** kworb's songs_2005 page covers 2005–2009 together. */
export const TRENDING_EARLY_YEARS = 2005;

/** The years you can pick under "Year", newest first: this year back to 2010, then 2005–09. */
export function trendingYears(now: Date = new Date()): { year: number; label: string }[] {
    const out: { year: number; label: string }[] = [];
    for (let y = now.getFullYear(); y >= TRENDING_FIRST_YEAR; y--) out.push({ year: y, label: String(y) });
    out.push({ year: TRENDING_EARLY_YEARS, label: '2005–09' });
    return out;
}

/** How a year's list is named in the shelf's note. */
export function trendingYearLabel(year: number): string {
    return year === TRENDING_EARLY_YEARS ? '2005–2009' : String(year);
}

/** The oldest year the US list (Billboard Year-End Hot 100) is offered for. */
export const BILLBOARD_FIRST_YEAR = 1960;

/** The US years you can pick under "Year", newest first. */
export function billboardYears(now: Date = new Date()): { year: number; label: string }[] {
    const out: { year: number; label: string }[] = [];
    for (let y = now.getFullYear(); y >= BILLBOARD_FIRST_YEAR; y--) out.push({ year: y, label: String(y) });
    return out;
}

export function billboardYearEndUrl(year: number): string {
    return `https://www.billboard.com/charts/year-end/${year}/hot-100-songs/`;
}

/**
 * Which year a Billboard year-end page is really for, from its canonical link, its og:url or its
 * title; 0 when the page doesn't say. Billboard sends years it has no page for (before 2006)
 * to 2006's page, so the year asked for and the page's year can differ.
 */
export function billboardPageYear(html: string): number {
    const link =
        /<link[^>]*rel="canonical"[^>]*href="[^"]*\/year-end\/(\d{4})\//i.exec(html) ??
        /<link[^>]*href="[^"]*\/year-end\/(\d{4})\/[^"]*"[^>]*rel="canonical"/i.exec(html) ??
        /<meta[^>]*property="og:url"[^>]*content="[^"]*\/year-end\/(\d{4})\//i.exec(html) ??
        /<title>[^<]*?\b((?:19|20)\d\d)\b[^<]*<\/title>/i.exec(html);
    return link ? Number(link[1]) : 0;
}

/** billboard.com has year-end Hot 100 pages from this year on; older years are read from Wikipedia. */
export const BILLBOARD_SITE_FIRST_YEAR = 2006;

/** True when a fetched Billboard page is the asked-for year's, by where it ended up and what it says. */
export function isBillboardYearPage(html: string, year: number, finalUrl?: string): boolean {
    if (year < BILLBOARD_SITE_FIRST_YEAR) return false;
    if (finalUrl && !finalUrl.includes(`/year-end/${year}/`)) return false;
    const pageYear = billboardPageYear(html);
    return pageYear === 0 || pageYear === year;
}

/** The same list on Wikipedia, for years Billboard's site doesn't have or can't be read. */
export function wikipediaYearEndUrl(year: number): string {
    return `https://en.wikipedia.org/wiki/Billboard_Year-End_Hot_100_singles_of_${year}`;
}

/**
 * Billboard's year-end chart page: one "o-chart-results-list-row-container" per song, with the
 * title in h3#title-of-a-story and the artist in the first c-label span after it.
 */
export function parseBillboardYearEnd(html: string): ChartSong[] {
    const out: ChartSong[] = [];
    const parts = html.split(/class="[^"]*o-chart-results-list-row-container/i).slice(1);
    for (const part of parts) {
        const h3 = /<h3[^>]*id="title-of-a-story"[^>]*>([\s\S]*?)<\/h3>/i.exec(part);
        if (!h3) continue;
        const title = htmlText(h3[1]);
        const after = part.slice(h3.index + h3[0].length);
        let artist = '';
        for (const m of after.matchAll(/<span[^>]*class="[^"]*c-label[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)) {
            const t = htmlText(m[1]);
            if (t && !/^[-\d\s]*$/.test(t) && !/^(new|re-?entry)$/i.test(t)) {
                artist = t;
                break;
            }
        }
        if (!title || !artist) continue;
        out.push({ rank: out.length + 1, title, artist, move: 'none' });
    }
    return out;
}

/**
 * Wikipedia's "Billboard Year-End Hot 100 singles of <year>" page: a wikitable with
 * No. | Title (in quotes) | Artist(s).
 */
export function parseWikipediaYearEnd(html: string): ChartSong[] {
    const start = html.search(/<table[^>]*class="[^"]*wikitable/i);
    if (start < 0) return [];
    const end = html.indexOf('</table>', start);
    const body = html.slice(start, end > start ? end : undefined);
    const out: ChartSong[] = [];
    for (const row of body.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
        const cells = [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => htmlText(m[1]));
        if (cells.length < 3 || !/^\d+$/.test(cells[0])) continue;
        const title = cells[1].replace(/^["“]+|["”]+$/g, '').trim();
        const artist = cells[2];
        if (!title || !artist) continue;
        out.push({ rank: out.length + 1, title, artist, move: 'none' });
    }
    return out;
}

export function kworbUrl(region: TrendingRegion, period: TrendingPeriod = 'day', year: number = new Date().getFullYear()): string {
    // There's no year list for Israel; its all-time totals stand in.
    // There's no year list for a country; its all-time weekly chart totals stand in.
    if (period === 'year') return region === 'global' ? `https://kworb.net/spotify/songs_${year}.html` : `https://kworb.net/spotify/country/${region}_weekly_totals.html`;
    return `https://kworb.net/spotify/country/${region}_${period === 'week' ? 'weekly' : 'daily'}.html`;
}

/** The chart's date as kworb prints it ("… - 2026/12/10"), as "10 Dec"; empty when not found. */
export function kworbChartDate(html: string): string {
    const m = /(20\d\d)\/(\d\d)\/(\d\d)/.exec(html);
    if (!m) return '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function htmlText(html: string): string {
    return html
        .replace(/<[^>]*>/g, '')
        .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
        .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
        .replace(/\s+/g, ' ')
        .trim();
}

function moveOf(text: string): TrendingMove {
    const t = text.trim().toUpperCase();
    if (t === 'NEW' || t === 'RE') return 'new';
    if (t.startsWith('+')) return 'up';
    if (t.startsWith('-')) return 'down';
    return 'same';
}

/**
 * Reads kworb's daily chart page: table#spotifydaily, one row per song, cells are position,
 * change ("=", "+3", "-2", "NEW", "RE") and "Artist - Title (w/ Other)".
 */
export function parseKworbChart(html: string): ChartSong[] {
    const start = html.search(/<table[^>]*id=["']?spotify(daily|weekly)/i);
    const end = start >= 0 ? html.indexOf('</table>', start) : -1;
    const body = start >= 0 ? html.slice(start, end > start ? end : undefined) : html;
    const out: ChartSong[] = [];
    const seen = new Set<number>();
    for (const row of body.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
        const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
        if (cells.length < 3) continue;
        const rank = parseInt(htmlText(cells[0]), 10);
        if (!(rank > 0) || seen.has(rank)) continue;
        const both = htmlText(cells[2]);
        const dash = both.indexOf(' - ');
        if (dash <= 0) continue;
        const artist = both.slice(0, dash).trim();
        const title = both
            .slice(dash + 3)
            .replace(/\s*\((w\/|with|feat\.?|ft\.?)\s[^)]*\)\s*$/i, '')
            .trim();
        if (!artist || !title) continue;
        seen.add(rank);
        out.push({ rank, title, artist, move: moveOf(htmlText(cells[1])) });
    }
    return out.sort((a, b) => a.rank - b.rank);
}

function splitArtistTitle(both: string): { artist: string; title: string } | undefined {
    const dash = both.indexOf(' - ');
    if (dash <= 0) return undefined;
    const artist = both.slice(0, dash).trim();
    const title = both
        .slice(dash + 3)
        .replace(/\s*\((w\/|with|feat\.?|ft\.?)\s[^)]*\)\s*$/i, '')
        .trim();
    return artist && title ? { artist, title } : undefined;
}

/**
 * kworb's "Most streamed songs released in <year>" page, or a country's all-time weekly chart
 * totals: one row per song, first cell "Artist - Title", then numbers. Rows are already in
 * order; there are no moves.
 */
export function parseKworbYear(html: string): ChartSong[] {
    const start = html.search(/<table/i);
    const body = start >= 0 ? html.slice(start) : html;
    const out: ChartSong[] = [];
    for (const row of body.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
        const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
        if (cells.length < 2) continue;
        const song = splitArtistTitle(htmlText(cells[0]));
        if (!song) continue;
        out.push({ rank: out.length + 1, ...song, move: 'none' });
    }
    return out;
}

/** Last.fm's chart.getTopTracks / geo.getTopTracks answer, as a chart (no moves known). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseLastFmChart(json: any): ChartSong[] {
    const list = json?.tracks?.track ?? json?.toptracks?.track ?? [];
    if (!Array.isArray(list)) return [];
    return list
        .map((t, i) => ({
            rank: i + 1,
            title: String(t?.name ?? '').trim(),
            artist: String(t?.artist?.name ?? t?.artist ?? '').trim(),
            move: 'same' as TrendingMove,
        }))
        .filter((s) => s.title && s.artist);
}

/**
 * The genres with a chart of their own: iTunes' number for each (0 is every genre), used for one
 * country's chart, and Deezer's, used for the worldwide one. Deezer has no K-pop, and its classical
 * list is mostly crooners, so those two come from iTunes everywhere.
 */
export const CHART_GENRES: { id: number; label: string; deezer?: number }[] = [
    { id: 0, label: 'All genres' },
    { id: 14, label: 'Pop', deezer: 132 },
    { id: 18, label: 'Hip-hop', deezer: 116 },
    { id: 15, label: 'R&B', deezer: 165 },
    { id: 17, label: 'Dance', deezer: 113 },
    { id: 7, label: 'Electronic', deezer: 106 },
    { id: 21, label: 'Rock', deezer: 152 },
    { id: 20, label: 'Alternative', deezer: 85 },
    { id: 6, label: 'Country', deezer: 84 },
    { id: 12, label: 'Latin', deezer: 197 },
    { id: 51, label: 'K-pop' },
    { id: 24, label: 'Reggae', deezer: 144 },
    { id: 11, label: 'Jazz', deezer: 129 },
    { id: 2, label: 'Blues', deezer: 153 },
    { id: 5, label: 'Classical' },
    { id: 16, label: 'Soundtrack', deezer: 173 },
];

/** iTunes has no worldwide chart, so when Deezer's can't be used these countries' are put together. */
export const GENRE_WORLD_COUNTRIES = ['us', 'gb', 'de', 'fr', 'ca', 'au'];

export function itunesGenreUrl(country: string, genre: number): string {
    return `https://itunes.apple.com/${country}/rss/topsongs/limit=100/genre=${genre}/json`;
}

export function deezerChartUrl(deezerGenre: number): string {
    return `https://api.deezer.com/chart/${deezerGenre}/tracks?limit=100`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseDeezerChart(json: any): ChartSong[] {
    const list = Array.isArray(json?.data) ? json.data : [];
    return list
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((t: any) => ({ title: String(t?.title ?? '').trim(), artist: String(t?.artist?.name ?? '').trim() }))
        .filter((s: { title: string; artist: string }) => s.title && s.artist)
        .map((s: { title: string; artist: string }, i: number) => ({ rank: i + 1, ...s, move: 'none' as TrendingMove }));
}

/** iTunes' top songs feed. A feed with a single song has an object where the list would be. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseItunesChart(json: any): ChartSong[] {
    const entries = json?.feed?.entry ?? [];
    const out: ChartSong[] = [];
    for (const e of Array.isArray(entries) ? entries : [entries]) {
        const title = String(e?.['im:name']?.label ?? '').trim();
        const artist = String(e?.['im:artist']?.label ?? '').trim();
        if (title && artist) out.push({ rank: out.length + 1, title, artist, move: 'none' });
    }
    return out;
}

/**
 * Several countries' charts as one: a song gets 100 points for a first place, 99 for a second and
 * so on in each country, and the most points come first.
 */
export function combineCharts(charts: ChartSong[][]): ChartSong[] {
    const all = new Map<string, { song: ChartSong; points: number }>();
    for (const chart of charts) {
        const seen = new Set<string>();
        for (const song of chart) {
            const key = previewKey(song);
            // The same song can be on a chart twice (album and single); its best place counts.
            if (seen.has(key)) continue;
            seen.add(key);
            const points = Math.max(1, 101 - song.rank);
            const known = all.get(key);
            if (known) known.points += points;
            else all.set(key, { song, points });
        }
    }
    return [...all.values()].sort((a, b) => b.points - a.points).map(({ song }, i) => ({ ...song, rank: i + 1 }));
}

/** Lower case, no accents or punctuation, so tags and chart names compare equal. */
export function normalizeName(s: string): string {
    return (s ?? '')
        .normalize('NFKD')
        .replace(/\p{M}+/gu, '')
        .toLocaleLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .replace(/\s+/g, ' ');
}

const EXTRA =
    /\b(feat|ft|featuring|with|w|remaster(ed)?|remix|radio edit|edit|version|mono|stereo|live|acoustic|explicit|clean|bonus|deluxe|original mix|from)\b/i;

/** The title without "(feat. X)", "- Remastered 2011", "[Radio Edit]" and the like. */
export function normalizeTitle(title: string): string {
    let t = (title ?? '').replace(/\s*[([]([^)\]]*)[)\]]/g, (m, inner: string) => (EXTRA.test(inner) ? ' ' : m));
    t = t.replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/i, '');
    t = t.replace(/\s+[-–—]\s+(.*)$/, (m, rest: string) => (EXTRA.test(rest) || /\b(19|20)\d\d\b/.test(rest) ? '' : m));
    return normalizeName(t);
}

/** Every artist named in a tag: "A, B & C feat. D" gives A, B, C and D. */
export function splitArtists(s: string): string[] {
    return (s ?? '')
        .split(/\s*(?:,|;|\/|&|\bx\b|\band\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s*/i)
        .map(normalizeName)
        .filter((a) => a.length > 0);
}

/** Title → the artists the library has it by. */
export function libraryIndex(songs: LibrarySong[]): Map<string, Set<string>> {
    const index = new Map<string, Set<string>>();
    for (const s of songs) {
        const title = normalizeTitle(s.title);
        if (!title) continue;
        let artists = index.get(title);
        if (!artists) index.set(title, (artists = new Set()));
        for (const a of s.artists) for (const one of splitArtists(a)) artists.add(one);
    }
    return index;
}

export function isInLibrary(song: ChartSong, index: Map<string, Set<string>>): boolean {
    const artists = index.get(normalizeTitle(song.title));
    if (!artists) return false;
    return splitArtists(song.artist).some((a) => artists.has(a));
}

/** The first `count` chart songs that aren't in the library, keeping their chart order. */
export function pickTrending(chart: ChartSong[], index: Map<string, Set<string>>, count: number = TRENDING_COUNT): ChartSong[] {
    return chart.filter((s) => !isInLibrary(s, index)).slice(0, count);
}

/** The first `count` chart songs, in chart order, each marked when it's already in the library. */
export function markOwned(chart: ChartSong[], index: Map<string, Set<string>>, count: number = TRENDING_COUNT): ChartSong[] {
    return chart.slice(0, count).map((s) => ({ ...s, owned: isInLibrary(s, index) }));
}

/** The library song a chart song matched (same title, an artist in common), to play it. */
export function findOwned<T extends LibrarySong>(song: ChartSong, songs: T[]): T | undefined {
    const title = normalizeTitle(song.title);
    const artists = new Set(splitArtists(song.artist));
    return songs.find((s) => normalizeTitle(s.title) === title && s.artists.some((a) => splitArtists(a).some((x) => artists.has(x))));
}

/** A colour for the song's tile, the same every day. */
export function tileGradient(song: ChartSong): string {
    let h = 0;
    for (const c of `${song.artist}|${song.title}`) h = (h * 31 + c.codePointAt(0)!) >>> 0;
    const hue = h % 360;
    return `linear-gradient(135deg, hsl(${hue} 70% 42%), hsl(${(hue + 30) % 360} 85% 72%))`;
}

/** Cover art and a 30-second audio preview for a chart song, found on iTunes or Deezer. */
export interface SongPreview {
    art?: string;
    audio?: string;
    /** Deezer's preview links stop working after a while; the track id gets a fresh one. */
    deezerId?: number;
}

/** One key per song, the same however the chart spells "feat." and the like. */
export function previewKey(song: { title: string; artist: string }): string {
    return `${splitArtists(song.artist)[0] ?? ''}|${normalizeTitle(song.title)}`;
}

/** iTunes Search: https://itunes.apple.com/search, songs only. */
export function itunesSearchUrl(song: ChartSong, region: TrendingRegion): string {
    const term = encodeURIComponent(`${splitArtists(song.artist)[0] ?? song.artist} ${song.title}`);
    return `https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=10&country=${region === 'il' ? 'IL' : 'US'}`;
}

export function deezerSearchUrl(song: ChartSong): string {
    return `https://api.deezer.com/search?limit=10&q=${encodeURIComponent(`${song.artist} ${song.title}`)}`;
}

/** Same title, and at least one artist in common (or, failing that, the main artist's name inside theirs). */
function sameSong(song: ChartSong, title: string, artist: string): boolean {
    const a = normalizeTitle(title);
    const b = normalizeTitle(song.title);
    if (!a || !b || (a !== b && !a.startsWith(`${b} `) && !b.startsWith(`${a} `))) return false;
    const theirs = splitArtists(artist);
    const ours = splitArtists(song.artist);
    if (ours.some((x) => theirs.includes(x))) return true;
    const all = normalizeName(artist);
    return ours.length > 0 && all.includes(ours[0]);
}

/** The best iTunes result for the song, with a bigger cover than the 100 px one it gives. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseItunesSearch(json: any, song: ChartSong): SongPreview | undefined {
    const list = Array.isArray(json?.results) ? json.results : [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hit = list.find((r: any) => r?.previewUrl && sameSong(song, String(r?.trackName ?? ''), String(r?.artistName ?? '')));
    if (!hit) return undefined;
    const art = typeof hit.artworkUrl100 === 'string' ? hit.artworkUrl100.replace(/\/\d+x\d+bb\./, '/200x200bb.') : undefined;
    return { art, audio: String(hit.previewUrl) };
}

/** The best Deezer result for the song. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseDeezerSearch(json: any, song: ChartSong): SongPreview | undefined {
    const list = Array.isArray(json?.data) ? json.data : [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hit = list.find((r: any) => r?.preview && sameSong(song, String(r?.title ?? ''), String(r?.artist?.name ?? '')));
    if (!hit) return undefined;
    return { art: hit.album?.cover_medium ?? hit.album?.cover ?? undefined, audio: String(hit.preview), deezerId: Number(hit.id) || undefined };
}

/** Deezer preview links carry "exp=<unix seconds>"; true once that has passed (or is about to). */
export function previewExpired(url: string, now: number = Date.now()): boolean {
    const m = /[?&~=]exp=(\d+)/.exec(url);
    return m != undefined && parseInt(m[1], 10) * 1000 < now + 60 * 1000;
}
