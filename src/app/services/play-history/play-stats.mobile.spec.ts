import {
    buildStatsReport,
    creditedArtist,
    displayAlbumArtist,
    formatPlaytime,
    formatSkipRatio,
    periodEnd,
    periodStart,
    SongTotalsRow,
    songsCsv,
    sortStats,
    weekdayCounts,
} from './play-stats';

function row(p: Partial<SongTotalsRow>): SongTotalsRow {
    return {
        path: '/a.mp3',
        title: 'T',
        fileName: 'a.mp3',
        album: 'A',
        albumArtists: '',
        artists: '',
        genres: '',
        plays: 1,
        playtimeMs: 0,
        skips: 0,
        rated: 0,
        lastPlayed: 0,
        ...p,
    };
}

const MIN = 60_000;

describe('play stats', () => {
    it('shows the album artist, then the song artist, then Unknown', () => {
        expect(displayAlbumArtist(row({ albumArtists: ';The Harbors;', artists: ';Someone;' }))).toBe('The Harbors');
        expect(displayAlbumArtist(row({ albumArtists: '', artists: ';The Harbors;' }))).toBe('The Harbors');
        expect(displayAlbumArtist(row({ albumArtists: '', artists: '' }))).toBe('Unknown');
    });

    it('credits compilation songs to the song artist in the artists ranking', () => {
        expect(creditedArtist(row({ albumArtists: ';Various Artists;', artists: ';Smash Mouth;' }))).toBe('Smash Mouth');
        expect(creditedArtist(row({ albumArtists: ';VA;', artists: ';Smash Mouth;' }))).toBe('Smash Mouth');
        expect(creditedArtist(row({ albumArtists: ';Ara Okafor;', artists: ';Ara Okafor feat. X;' }))).toBe('Ara Okafor');
        expect(creditedArtist(row({ albumArtists: ';Various Artists;', artists: ';Smash Mouth;;Guest;' }))).toBe('Smash Mouth');
    });

    it('ranks songs by listening time, with names from the file when untagged', () => {
        const { songs } = buildStatsReport([
            row({ path: '1', title: 'Low', plays: 3, playtimeMs: 5 * MIN, albumArtists: ';Various Artists;', artists: ';Smash Mouth;' }),
            row({ path: '2', title: 'High', plays: 2, playtimeMs: 9 * MIN }),
            row({ path: '3', title: '', fileName: '03 Intro.flac', plays: 9, playtimeMs: MIN }),
        ]);
        expect(songs.map((s) => s.song)).toEqual(['High', 'Low', '03 Intro']);
        expect(songs[1].artist).toBe('Various Artists');
        expect(sortStats(songs, 'plays', (s) => s.song).map((s) => s.song)).toEqual(['03 Intro', 'Low', 'High']);
    });

    it('adds up artists, albums and genres across songs', () => {
        const report = buildStatsReport([
            row({
                path: '1',
                plays: 3,
                playtimeMs: 3 * MIN,
                album: 'Shrek',
                albumArtists: ';Various Artists;',
                artists: ';Smash Mouth;',
                genres: ';Soundtrack;',
            }),
            row({ path: '2', plays: 2, playtimeMs: 8 * MIN, album: 'Astro Lounge', albumArtists: ';Smash Mouth;', genres: ';Rock;;Pop;' }),
            row({ path: '3', plays: 4, playtimeMs: 4 * MIN, album: 'Low Tide', albumArtists: ';The Harbors;', genres: ';Rock;' }),
        ]);
        expect(report.artists.map((a) => [a.artist, a.plays, a.playtimeMs, a.songs, a.path])).toEqual([
            ['Smash Mouth', 5, 11 * MIN, 2, '2'],
            ['The Harbors', 4, 4 * MIN, 1, '3'],
        ]);
        expect(report.albums.map((a) => [a.album, a.artist])).toEqual([
            ['Astro Lounge', 'Smash Mouth'],
            ['Low Tide', 'The Harbors'],
            ['Shrek', 'Various Artists'],
        ]);
        expect(report.genres.map((g) => [g.genre, g.playtimeMs])).toEqual([
            ['Rock', 12 * MIN],
            ['Pop', 8 * MIN],
            ['Soundtrack', 3 * MIN],
        ]);
        // Only the first genre of each song: adds up to the whole listening time.
        expect(report.mainGenres.map((g) => [g.genre, g.playtimeMs, g.plays])).toEqual([
            ['Rock', 12 * MIN, 6],
            ['Soundtrack', 3 * MIN, 3],
        ]);
        expect(report.playtimeMs).toBe(15 * MIN);
        expect(report.plays).toBe(9);
        const smash = report.artists[0].key;
        expect(report.songs.filter((s) => s.artistKey === smash).map((s) => s.path)).toEqual(['2', '1']);
    });

    it('adds up skips for artists and the whole period', () => {
        const report = buildStatsReport([
            row({ path: '1', albumArtists: ';A;', skips: 1, rated: 2 }),
            row({ path: '2', albumArtists: ';A;', skips: 2, rated: 2 }),
            row({ path: '3', albumArtists: ';B;' }),
        ]);
        expect(report.artists.map((a) => [a.artist, a.skips, a.rated])).toEqual([
            ['A', 3, 4],
            ['B', 0, 0],
        ]);
        expect(formatSkipRatio(report.artists[0])).toBe('75%');
        expect(formatSkipRatio(report.artists[1])).toBe('–');
    });

    it('formats listening time', () => {
        expect(formatPlaytime(0)).toBe('0m');
        expect(formatPlaytime(20_000)).toBe('<1m');
        expect(formatPlaytime(45 * MIN)).toBe('45m');
        expect(formatPlaytime(120 * MIN)).toBe('2h');
        expect(formatPlaytime(192 * MIN)).toBe('3h 12m');
    });

    it('writes CSV with the requested columns and escapes commas', () => {
        const [song] = buildStatsReport([
            row({ title: 'Hello, world', album: 'A', albumArtists: ';B;', plays: 2, playtimeMs: 7 * MIN }),
        ]).songs;
        expect(songsCsv([song])).toBe('﻿Song Name,Album,Artist,# Plays,Minutes Played\r\n"Hello, world",A,B,2,7\r\n');
    });

    it('uses rolling periods', () => {
        const now = 1_000_000_000_000;
        expect(periodStart('week', now)).toBe(now - 7 * 86_400_000);
        expect(periodStart('all', now)).toBe(0);
    });

    it('covers a whole calendar year', () => {
        expect(periodStart(2026, 0)).toBe(new Date(2026, 0, 1).getTime());
        expect(periodEnd(2026, 0)).toBe(new Date(2027, 0, 1).getTime());
    });
});

describe('weekdayCounts', () => {
    it('counts each weekday between two days, both included, Monday first', () => {
        const mon = new Date(2026, 11, 7, 9).getTime();
        expect(weekdayCounts(mon, new Date(2026, 11, 7, 23).getTime())).toEqual([1, 0, 0, 0, 0, 0, 0]);
        expect(weekdayCounts(mon, new Date(2026, 11, 20, 1).getTime())).toEqual([2, 2, 2, 2, 2, 2, 2]);
        expect(weekdayCounts(mon, mon - 1)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    });
});
