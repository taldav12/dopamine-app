import { combineCharts, parseDeezerChart, itunesGenreUrl, parseItunesChart, findOwned, markOwned, ChartSong, kworbChartDate, kworbUrl, parseKworbYear, libraryIndex, TRENDING_MAX, parseDeezerSearch, parseItunesSearch, previewExpired, previewKey, normalizeTitle, parseKworbChart, parseLastFmChart, pickTrending, splitArtists, trendingYearLabel, trendingYears, billboardYears, billboardYearEndUrl, parseBillboardYearEnd, parseWikipediaYearEnd, wikipediaYearEndUrl, billboardPageYear, isBillboardYearPage } from './trending';

const PAGE = `<html><body><span>Spotify Daily Chart - Global - 2026/12/11</span>
<table id="spotifydaily" class="sortable"><thead><tr><th>Pos</th><th>P+</th><th>Artist and Title</th><th>Days</th></tr></thead><tbody>
<tr><td>1</td><td class="np">=</td><td class="text mp"><div><a href="../artist/a.html">Wham!</a> - <a href="../track/1.html">Last Christmas</a></div></td><td>604</td></tr>
<tr><td>2</td><td>+3</td><td class="text mp"><div><a href="x">Kaia Brook</a> - <a href="y">Hollow Heart</a> (w/ J. Ren)</div></td><td>12</td></tr>
<tr><td>3</td><td>-1</td><td class="text mp"><div><a href="x">Simon &amp; Garfunkel</a> - <a href="y">It&#39;s Over</a></div></td><td>3</td></tr>
<tr><td>4</td><td>NEW</td><td class="text mp"><div><a href="x">נועה לוי</a> - <a href="y">שקיעה בתל אביב</a></div></td><td>1</td></tr>
</tbody></table><table><tr><td>99</td><td>=</td><td>Not - Chart</td></tr></table></body></html>`;

function chart(n: number): ChartSong[] {
    return Array.from({ length: n }, (_, i) => ({ rank: i + 1, title: `Song ${i + 1}`, artist: `Artist ${i + 1}`, move: 'same' as const }));
}

describe('trending now', () => {
    it('reads the kworb chart table', () => {
        const songs = parseKworbChart(PAGE);
        expect(songs).toEqual([
            { rank: 1, title: 'Last Christmas', artist: 'Wham!', move: 'same' },
            { rank: 2, title: 'Hollow Heart', artist: 'Kaia Brook', move: 'up' },
            { rank: 3, title: "It's Over", artist: 'Simon & Garfunkel', move: 'down' },
            { rank: 4, title: 'שקיעה בתל אביב', artist: 'נועה לוי', move: 'new' },
        ]);
    });

    it('reads a Last.fm chart', () => {
        const json = {
            tracks: {
                track: [
                    { name: 'A', artist: { name: 'B' } },
                    { name: '', artist: { name: 'C' } },
                ],
            },
        };
        expect(parseLastFmChart(json)).toEqual([{ rank: 1, title: 'A', artist: 'B', move: 'same' }]);
        expect(parseLastFmChart(undefined)).toEqual([]);
    });

    it('ignores feat., remaster and edit tags, case and accents', () => {
        expect(normalizeTitle('Hollow Heart (feat. J. Ren)')).toBe('hollow heart');
        expect(normalizeTitle('Run It Back - Remastered 2011')).toBe('run it back');
        expect(normalizeTitle('Café Lights [Radio Edit]')).toBe('cafe lights');
        expect(normalizeTitle('Love (Part II)')).toBe('love part ii');
        expect(normalizeTitle('Up - Down')).toBe('up down');
        expect(splitArtists('Kaia Brook, J. Ren & Mo feat. Zed')).toEqual(['kaia brook', 'j ren', 'mo', 'zed']);
    });

    it('leaves out songs you have, and reads on to fill ten', () => {
        const list = chart(15);
        const index = libraryIndex([
            { title: 'song 2 (Remastered)', artists: ['ARTIST 2'] },
            { title: 'Song 3', artists: ['Someone else'] },
            { title: 'Song 5', artists: ['Other;Artist 5'] },
            { title: 'Song 7', artists: ['Artist 7, Guest'] },
        ]);
        const picked = pickTrending(list, index);
        expect(picked).toHaveLength(10);
        expect(picked.map((s) => s.rank)).toEqual([1, 3, 4, 6, 8, 9, 10, 11, 12, 13]);
    });

    it('matches Hebrew titles too', () => {
        const index = libraryIndex([{ title: 'שקיעה בתל אביב', artists: ['נועה לוי'] }]);
        expect(pickTrending(parseKworbChart(PAGE), index).map((s) => s.rank)).toEqual([1, 2, 3]);
    });

    it('can fill the shelf up to 100 songs you do not have', () => {
        const list = chart(200);
        const index = libraryIndex(list.filter((s) => s.rank % 2 === 0).map((s) => ({ title: s.title, artists: [s.artist] })));
        const picked = pickTrending(list, index, TRENDING_MAX);
        expect(picked.length).toBe(100);
        expect(picked[99].rank).toBe(199);
    });

    it('reads the weekly chart table and its date', () => {
        const week = PAGE.replace('spotifydaily', 'spotifyweekly').replace('Daily Chart - Global - 2026/12/11', 'Weekly Chart - Global - 2026/12/10');
        expect(parseKworbChart(week).map((s) => s.title)).toEqual(['Last Christmas', 'Hollow Heart', "It's Over", 'שקיעה בתל אביב']);
        expect(kworbChartDate(week)).toBe(new Date(2026, 11, 10).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }));
        expect(kworbChartDate('<html></html>')).toBe('');
    });

    it('reads the year list, in order and without moves', () => {
        const html = `<h2>Spotify Most Streamed Songs Released In 2026</h2><table><tr><th>Artist and Title</th><th>Streams</th></tr>
<tr><td class="text"><a href="a">Kaia Brook</a> - <a href="t">Hollow Heart</a> (w/ J. Ren)</td><td>2,351,032,442</td><td>1,824,056</td></tr>
<tr><td class="text"><a href="a">Wham!</a> - <a href="t">Last Christmas</a></td><td>2,306,785,313</td><td>1,767,603</td></tr></table>`;
        expect(parseKworbYear(html)).toEqual([
            { rank: 1, artist: 'Kaia Brook', title: 'Hollow Heart', move: 'none' },
            { rank: 2, artist: 'Wham!', title: 'Last Christmas', move: 'none' },
        ]);
    });

    it('builds the chart addresses', () => {
        expect(kworbUrl('il', 'day')).toBe('https://kworb.net/spotify/country/il_daily.html');
        expect(kworbUrl('global', 'week')).toBe('https://kworb.net/spotify/country/global_weekly.html');
        expect(kworbUrl('global', 'year', 2026)).toBe('https://kworb.net/spotify/songs_2026.html');
        expect(kworbUrl('il', 'year', 2026)).toBe('https://kworb.net/spotify/country/il_weekly_totals.html');
        expect(kworbUrl('us', 'day')).toBe('https://kworb.net/spotify/country/us_daily.html');
        expect(kworbUrl('us', 'year', 2026)).toBe('https://kworb.net/spotify/country/us_weekly_totals.html');
    });

    describe('previews', () => {
        const song: ChartSong = { rank: 1, title: 'Hollow Heart', artist: 'Kaia Brook', move: 'same' };

        it('picks the iTunes result for the same song, with a bigger cover', () => {
            const json = {
                results: [
                    { trackName: 'Hollow Heart', artistName: 'Someone Else', previewUrl: 'https://a/wrong.m4a', artworkUrl100: 'https://x/100x100bb.jpg' },
                    { trackName: 'Hollow Heart (feat. J. Ren)', artistName: 'Kaia Brook & J. Ren', previewUrl: 'https://a/ok.m4a', artworkUrl100: 'https://x/img/100x100bb.jpg' },
                ],
            };
            expect(parseItunesSearch(json, song)).toEqual({ art: 'https://x/img/200x200bb.jpg', audio: 'https://a/ok.m4a' });
        });

        it('finds nothing rather than a different song', () => {
            const json = { results: [{ trackName: 'Other Song', artistName: 'Kaia Brook', previewUrl: 'https://a/x.m4a' }] };
            expect(parseItunesSearch(json, song)).toBeUndefined();
            expect(parseItunesSearch(undefined, song)).toBeUndefined();
        });

        it('reads Deezer search results', () => {
            const json = { data: [{ id: 42, title: 'Hollow Heart', artist: { name: 'Kaia Brook' }, preview: 'https://cdn/p.mp3?hdnea=exp=1~acl', album: { cover_medium: 'https://c/250.jpg' } }] };
            expect(parseDeezerSearch(json, song)).toEqual({ art: 'https://c/250.jpg', audio: 'https://cdn/p.mp3?hdnea=exp=1~acl', deezerId: 42 });
        });

        it('knows when a Deezer link has expired', () => {
            expect(previewExpired('https://cdn/p.mp3?hdnea=exp=1000~acl', 2000 * 1000)).toBe(true);
            expect(previewExpired('https://cdn/p.mp3?hdnea=exp=9000~acl', 2000 * 1000)).toBe(false);
            expect(previewExpired('https://audio-ssl.itunes.apple.com/p.m4a', 2000 * 1000)).toBe(false);
        });

        it('keys a song the same however its title is written', () => {
            expect(previewKey({ title: 'Hollow Heart (feat. J. Ren)', artist: 'Kaia Brook, J. Ren' })).toBe(previewKey(song));
        });
    });

    it('reads Billboard year-end pages, and Wikipedia when needed', () => {
        const row = (rank: number, title: string, artist: string) => `
            <div class="o-chart-results-list-row-container">
              <ul class="o-chart-results-list-row">
                <li class="o-chart-results-list__item"><span class="c-label a-font-primary-bold-l">${rank}</span></li>
                <li class="o-chart-results-list__item">
                  <h3 id="title-of-a-story" class="c-title a-no-trucate">
                    ${title}
                  </h3>
                  <span class="c-label a-no-trucate a-font-primary-s">
                    ${artist}
                  </span>
                </li>
              </ul>
            </div>`;
        const bb = `<html><body>${row(1, 'Lose Control', 'Teddy Swims')}${row(2, 'A Bar Song (Tipsy)', 'Shaboozey')}${row(3, 'Hips Don&#039;t Lie', 'Shakira Featuring Wyclef Jean')}</body></html>`;
        expect(parseBillboardYearEnd(bb)).toEqual([
            { rank: 1, title: 'Lose Control', artist: 'Teddy Swims', move: 'none' },
            { rank: 2, title: 'A Bar Song (Tipsy)', artist: 'Shaboozey', move: 'none' },
            { rank: 3, title: "Hips Don't Lie", artist: 'Shakira Featuring Wyclef Jean', move: 'none' },
        ]);
        const wiki = `<table class="wikitable sortable"><tbody>
            <tr><th>No.</th><th>Title</th><th>Artist(s)</th></tr>
            <tr><th>1</th><td>"<a href="/wiki/x">Lose Control</a>"</td><td><a href="/wiki/y">Teddy Swims</a></td></tr>
            <tr><td>2</td><td>"A Bar Song (Tipsy)"</td><td>Shaboozey</td></tr>
        </tbody></table>`;
        expect(parseWikipediaYearEnd(wiki)).toEqual([
            { rank: 1, title: 'Lose Control', artist: 'Teddy Swims', move: 'none' },
            { rank: 2, title: 'A Bar Song (Tipsy)', artist: 'Shaboozey', move: 'none' },
        ]);
        expect(billboardYearEndUrl(1999)).toBe('https://www.billboard.com/charts/year-end/1999/hot-100-songs/');
        expect(wikipediaYearEndUrl(1999)).toBe('https://en.wikipedia.org/wiki/Billboard_Year-End_Hot_100_singles_of_1999');
        const years = billboardYears(new Date(2026, 11, 17));
        expect(years[0].year).toBe(2026);
        expect(years[years.length - 1].year).toBe(1960);
    });

    it("won't take another year's Billboard page for the year asked for", () => {
        const page2006 = '<html><head><title>Billboard Year-End Hot 100 Songs 2006</title><link rel="canonical" href="https://www.billboard.com/charts/year-end/2006/hot-100-songs/"></head></html>';
        expect(billboardPageYear(page2006)).toBe(2006);
        expect(isBillboardYearPage(page2006, 2006)).toBe(true);
        expect(isBillboardYearPage(page2006, 2005)).toBe(false);
        expect(isBillboardYearPage('<html></html>', 2005, 'https://www.billboard.com/charts/year-end/2006/hot-100-songs/')).toBe(false);
        expect(isBillboardYearPage('<html></html>', 2006, 'https://www.billboard.com/charts/year-end/2006/hot-100-songs/')).toBe(true);
        expect(billboardPageYear('<meta property="og:url" content="https://www.billboard.com/charts/year-end/1999/hot-100-songs/">')).toBe(1999);
        expect(billboardPageYear('<html></html>')).toBe(0);
    });

    it('keeps songs you have in place and marks them', () => {
        const chart: ChartSong[] = [
            { rank: 1, title: 'Lose Control', artist: 'Teddy Swims', move: 'none' },
            { rank: 2, title: 'Espresso', artist: 'Sabrina Carpenter', move: 'none' },
        ];
        const lib = [{ title: 'Espresso (Radio Edit)', artists: ['Sabrina Carpenter'], id: 7 }];
        const marked = markOwned(chart, libraryIndex(lib), 10);
        expect(marked.map((s) => s.owned)).toEqual([false, true]);
        expect(marked.map((s) => s.rank)).toEqual([1, 2]);
        expect(findOwned(marked[1], lib)?.id).toBe(7);
        expect(findOwned(marked[0], lib)).toBeUndefined();
    });

    it('offers every year back to 2010, then 2005–09', () => {
        const years = trendingYears(new Date(2026, 11, 17));
        expect(years[0]).toEqual({ year: 2026, label: '2026' });
        expect(years[years.length - 2]).toEqual({ year: 2010, label: '2010' });
        expect(years[years.length - 1]).toEqual({ year: 2005, label: '2005–09' });
        expect(years.length).toBe(18);
        expect(kworbUrl('global', 'year', 2005)).toBe('https://kworb.net/spotify/songs_2005.html');
        expect(trendingYearLabel(2005)).toBe('2005–2009');
        expect(trendingYearLabel(2019)).toBe('2019');
    });

    it("reads iTunes' genre chart", () => {
        const entry = (title: string, artist: string) => ({ 'im:name': { label: title }, 'im:artist': { label: artist } });
        expect(itunesGenreUrl('il', 21)).toBe('https://itunes.apple.com/il/rss/topsongs/limit=100/genre=21/json');
        const songs = parseItunesChart({ feed: { entry: [entry('A', 'B'), entry('', 'X'), entry('C', 'D')] } });
        expect(songs).toEqual([
            { rank: 1, title: 'A', artist: 'B', move: 'none' },
            { rank: 2, title: 'C', artist: 'D', move: 'none' },
        ]);
        expect(parseItunesChart({ feed: { entry: entry('Only', 'One') } })).toHaveLength(1);
        expect(parseItunesChart({ feed: {} })).toEqual([]);
        expect(parseItunesChart(undefined)).toEqual([]);
    });

    it("reads Deezer's genre chart", () => {
        const songs = parseDeezerChart({ data: [{ title: 'A', artist: { name: 'B' } }, { title: '' }, { title: 'C', artist: { name: 'D' } }] });
        expect(songs.map((s) => [s.rank, s.title, s.artist])).toEqual([
            [1, 'A', 'B'],
            [2, 'C', 'D'],
        ]);
        expect(parseDeezerChart({ error: {} })).toEqual([]);
    });

    it("puts countries' charts together, each song once", () => {
        const songs = (...titles: string[]): ChartSong[] => titles.map((title, i) => ({ rank: i + 1, title, artist: 'Z', move: 'none' }));
        const all = combineCharts([songs('One', 'Two', 'Two (Radio Edit)', 'Three'), songs('Two', 'Four')]);
        expect(all.map((s) => s.title)).toEqual(['Two', 'One', 'Four', 'Three']);
        expect(all.map((s) => s.rank)).toEqual([1, 2, 3, 4]);
    });
});
