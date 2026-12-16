import {
    matchSpotifyTracks,
    parseSpotifyCsv,
    parseSpotifyEmbed,
    playlistPaths,
    SpotifyLibraryTrack,
    spotifyPlaylistId,
    spotifyShortLink,
    SpotifyTrack,
    syncPlaylist,
    foundKeys,
} from './spotify-playlist';

const ID = '3cEYpjA9oz9GiPac4AsH4n';

function lib(path: string, title: string, artist: string, seconds: number): SpotifyLibraryTrack {
    return { path, rawTitle: title, rawArtists: [artist], durationInMilliseconds: seconds * 1000 };
}

function sp(uri: string, title: string, artist: string, seconds: number): SpotifyTrack {
    return { uri: `spotify:track:${uri}`, title, artist, durationMs: seconds * 1000 };
}

const entity = {
    type: 'playlist',
    name: 'Late night drive',
    uri: `spotify:playlist:${ID}`,
    subtitle: 'tal.d',
    trackList: [
        { uri: 'spotify:track:a', title: 'Slow Bloom', subtitle: 'Juno Halley', duration: 201000 },
        { uri: 'spotify:track:b', title: 'Velvet Motion', subtitle: 'Leo Halley, Ada Vance', duration: 187000 },
        { uri: 'spotify:episode:c', title: 'A podcast', subtitle: 'Someone', duration: 3600000 },
    ],
};

describe('spotify playlist links', () => {
    it('finds the playlist id in the ways Spotify shares it', () => {
        expect(spotifyPlaylistId(`https://open.spotify.com/playlist/${ID}?si=abc123`)).toBe(ID);
        expect(spotifyPlaylistId(`Check this out https://open.spotify.com/intl-de/playlist/${ID}`)).toBe(ID);
        expect(spotifyPlaylistId(`https://open.spotify.com/user/someone/playlist/${ID}`)).toBe(ID);
        expect(spotifyPlaylistId(`spotify:playlist:${ID}`)).toBe(ID);
        expect(spotifyPlaylistId(`https://open.spotify.com/album/${ID}`)).toBeUndefined();
        expect(spotifyPlaylistId('hello')).toBeUndefined();
        expect(spotifyShortLink('Listen: https://spotify.link/AbC12xyz')).toBe('https://spotify.link/AbC12xyz');
    });

    it('reads the playlist from the page data', () => {
        const html = `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script></body></html>`;
        const p = parseSpotifyEmbed(html, ID);
        expect(p.name).toBe('Late night drive');
        expect(p.owner).toBe('tal.d');
        expect(p.id).toBe(ID);
        expect(p.tracks).toEqual([
            { uri: 'spotify:track:a', title: 'Slow Bloom', artist: 'Juno Halley', durationMs: 201000 },
            { uri: 'spotify:track:b', title: 'Velvet Motion', artist: 'Leo Halley, Ada Vance', durationMs: 187000 },
        ]);
    });

    it('reads the older base64 page shapes too', () => {
        const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o), 'utf-8').toString('base64');
        const initial = `<script id="initial-state" type="text/plain">${b64({ data: { entity: { ...entity, name: 'Ünïcode 🎧' } } })}</script>`;
        expect(parseSpotifyEmbed(initial).name).toBe('Ünïcode 🎧');
        expect(parseSpotifyEmbed(initial).id).toBe(ID);
        const resource = `<script id="resource" type="application/json">${b64(entity)}</script>`;
        expect(parseSpotifyEmbed(resource).tracks.length).toBe(2);
    });

    it('says so when the page has no playlist', () => {
        expect(() => parseSpotifyEmbed('<html><body>Page not found</body></html>')).toThrow();
        const album = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { ...entity, uri: 'spotify:album:x' } } } } } })}</script>`;
        expect(() => parseSpotifyEmbed(album)).toThrow("That link isn't a playlist.");
    });
});

describe('spotify csv exports', () => {
    it('reads an Exportify file', () => {
        const csv = [
            '"Track URI","Track Name","Artist Name(s)","Album Name","Duration (ms)"',
            '"spotify:track:a","Slow Bloom","Juno Halley","Bloom","201000"',
            '"spotify:track:b","Velvet Motion, Part 2","Leo Halley,Ada Vance","Motion","187000"',
        ].join('\r\n');
        const p = parseSpotifyCsv(csv, 'late_night_drive.csv');
        expect(p.name).toBe('late night drive');
        expect(p.id).toBe('');
        expect(p.tracks[1]).toEqual({
            uri: 'spotify:track:b',
            title: 'Velvet Motion, Part 2',
            artist: 'Leo Halley,Ada Vance',
            durationMs: 187000,
        });
    });

    it('reads a TuneMyMusic file with the playlist name in it', () => {
        const csv = 'Track name,Artist name,Album,Playlist name,Type,ISRC\nSlow Bloom,Juno Halley;Maya Sol,Bloom,Road trip,Playlist,X\n';
        const p = parseSpotifyCsv(csv, 'export.csv');
        expect(p.name).toBe('Road trip');
        expect(p.tracks).toEqual([{ uri: '', title: 'Slow Bloom', artist: 'Juno Halley, Maya Sol', durationMs: 0 }]);
    });

    it('refuses a file without titles', () => {
        expect(() => parseSpotifyCsv('a,b\n1,2', 'x.csv')).toThrow();
    });
});

describe('matching spotify songs to the library', () => {
    const library = [
        lib('/m/bloom.mp3', 'Slow Bloom', 'Juno Halley', 200),
        lib('/m/harbour.mp3', 'Harbour Lights', 'Ori Sol', 252),
        lib('/m/harbour-live.mp3', 'Harbour Lights (Live)', 'Ori Sol', 303),
        lib('/m/cover.mp3', 'Paper Moons', 'Someone Else', 180),
        lib('/m/velvet.mp3', 'Velvet Motion', 'Ada Vance', 187),
    ];

    it('sorts songs into found, check and missing', () => {
        const m = matchSpotifyTracks(
            [
                sp('a', 'Slow Bloom', 'Juno Halley', 201),
                sp('b', 'Harbour Lights - 2019 Remaster', 'Ori Sol', 250),
                sp('c', 'Paper Moons', 'Kai Vale', 181),
                sp('d', 'Static Garden', 'Kai Vale', 200),
                sp('e', 'Velvet Motion (feat. Ada Vance)', 'Leo Halley, Ada Vance', 187),
                sp('f', 'Harbour Lights - Remastered 2011', 'Ori Sol', 420),
            ],
            library,
        );
        expect(m.map((x) => x.status)).toEqual(['found', 'found', 'check', 'missing', 'found', 'check']);
        expect(m[1].match?.path).toBe('/m/harbour.mp3');
        expect(m[2].match?.path).toBe('/m/cover.mp3');
        expect(m[5].candidates.map((c) => c.path)).toEqual(['/m/harbour-live.mp3', '/m/harbour.mp3']);
        expect(playlistPaths(m)).toEqual(['/m/bloom.mp3', '/m/harbour.mp3', '/m/cover.mp3', '/m/velvet.mp3', '/m/harbour-live.mp3']);
    });

    it('uses earlier answers', () => {
        const tracks = [sp('c', 'Paper Moons', 'Kai Vale', 181), sp('f', 'Harbour Lights - Remastered 2011', 'Ori Sol', 420)];
        const m = matchSpotifyTracks(tracks, library, { 'spotify:track:c': '', 'spotify:track:f': '/m/harbour.mp3' });
        expect(m.map((x) => [x.status, x.chosen, x.match?.path])).toEqual([
            ['missing', true, undefined],
            ['found', true, '/m/harbour.mp3'],
        ]);
    });
});

describe('syncing a spotify playlist', () => {
    const library = [lib('/m/a.mp3', 'Song A', 'X', 200), lib('/m/b.mp3', 'Song B', 'X', 200), lib('/m/c.mp3', 'Song C', 'X', 200)];

    it('adds new songs, fills missing ones, drops removed ones and keeps songs added by hand', () => {
        const before = [sp('a', 'Song A', 'X', 200), sp('b', 'Song B', 'X', 200), sp('z', 'Song Z', 'X', 200)];
        const old = matchSpotifyTracks(before, library.slice(0, 2));
        const lastPaths = playlistPaths(old);
        // Since then: C was added to the phone and to the Spotify playlist, B was taken off
        // Spotify, Z is still missing, and a song was added to the playlist in Dopamine.
        const after = [sp('c', 'Song C', 'X', 200), sp('a', 'Song A', 'X', 200), sp('z', 'Song Z', 'X', 200)];
        const r = syncPlaylist(before, foundKeys(old), matchSpotifyTracks(after, library), [...lastPaths, '/m/mine.mp3'], lastPaths);
        expect(r.paths).toEqual(['/m/c.mp3', '/m/a.mp3', '/m/mine.mp3']);
        expect(r.added).toBe(1);
        expect(r.removed).toBe(1);
        expect(r.missing).toBe(1);
        expect(r.kept).toBe(1);
        expect(r.changed).toBe(true);
    });

    it('counts a missing song that is on the phone now', () => {
        const before = [sp('a', 'Song A', 'X', 200), sp('c', 'Song C', 'X', 200)];
        const old = matchSpotifyTracks(before, library.slice(0, 1));
        const r = syncPlaylist(before, foundKeys(old), matchSpotifyTracks(before, library), playlistPaths(old), playlistPaths(old));
        expect(r.filled).toEqual(['Song C']);
        expect(r.paths).toEqual(['/m/a.mp3', '/m/c.mp3']);
    });

    it('changes nothing when nothing changed', () => {
        const before = [sp('a', 'Song A', 'X', 200)];
        const old = matchSpotifyTracks(before, library);
        const r = syncPlaylist(before, foundKeys(old), old, playlistPaths(old), playlistPaths(old));
        expect(r.changed).toBe(false);
        expect(r.added + r.removed + r.filled.length).toBe(0);
    });
});
