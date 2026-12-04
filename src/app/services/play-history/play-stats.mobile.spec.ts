import { buildArtistStats, buildSongStats, creditedArtist, displayAlbumArtist, PlayHistoryRow, songsCsv, periodStart, periodEnd } from './play-stats';

function row(p: Partial<PlayHistoryRow>): PlayHistoryRow {
    return { path: '/a.mp3', title: 'T', fileName: 'a.mp3', album: 'A', albumArtists: '', artists: '', plays: 1, lastPlayed: 0, ...p };
}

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
    });

    it('ranks songs by plays', () => {
        const stats = buildSongStats([
            row({ path: '1', title: 'Low', plays: 3, albumArtists: ';Various Artists;', artists: ';Smash Mouth;' }),
            row({ path: '2', title: 'High', plays: 9 }),
            row({ path: '3', title: '', fileName: '03 Intro.flac', plays: 1 }),
        ]);
        expect(stats.map((s) => s.song)).toEqual(['High', 'Low', '03 Intro']);
        expect(stats[1].artist).toBe('Various Artists');
    });

    it('adds up artist plays across songs', () => {
        const stats = buildArtistStats([
            row({ path: '1', plays: 3, albumArtists: ';Various Artists;', artists: ';Smash Mouth;' }),
            row({ path: '2', plays: 2, albumArtists: ';Smash Mouth;', artists: ';Smash Mouth;' }),
            row({ path: '3', plays: 4, albumArtists: ';The Harbors;' }),
        ]);
        expect(stats).toEqual([
            { artist: 'Smash Mouth', plays: 5, songs: 2, lastPlayed: 0 },
            { artist: 'The Harbors', plays: 4, songs: 1, lastPlayed: 0 },
        ]);
    });

    it('writes CSV with the requested columns and escapes commas', () => {
        const csv = songsCsv([{ path: 'x', song: 'Hello, world', album: 'A', artist: 'B', plays: 2, lastPlayed: 0 }]);
        expect(csv).toBe('﻿Song Name,Album,Artist,# Plays\r\n"Hello, world",A,B,2\r\n');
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
