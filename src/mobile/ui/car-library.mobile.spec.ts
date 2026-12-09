import { buildCarLibrary, CarInput, CarSong, cleanCarTabs, CAR_DEFAULT_TABS } from './car-library';

function song(path: string, over: Partial<CarSong> = {}): CarSong {
    return {
        path,
        title: path.toUpperCase(),
        artist: 'Fleetwood Mac',
        album: 'Rumours',
        albumKey: 'k-rumours',
        durationMs: 200000,
        discNumber: 1,
        number: 1,
        dateAdded: 0,
        love: 0,
        ...over,
    };
}

function input(over: Partial<CarInput> = {}): CarInput {
    return {
        songs: [
            song('/m/dreams.mp3', { number: 2, dateAdded: 5 }),
            song('/m/second-hand-news.mp3', { number: 1, love: 1 }),
            song('/m/tusk.mp3', { album: 'Tusk', albumKey: 'k-tusk', dateAdded: 9 }),
            song('/m/other.mp3', { artist: 'Someone', album: 'Loose', albumKey: 'k-loose' }),
        ],
        albums: [
            { key: 'k-rumours', title: 'Rumours', artist: 'Fleetwood Mac' },
            { key: 'k-tusk', title: 'Tusk', artist: 'Fleetwood Mac' },
            { key: 'k-loose', title: 'Loose', artist: 'Someone' },
        ],
        artists: [
            {
                name: 'Fleetwood Mac',
                albumKeys: ['k-rumours', 'k-tusk'],
                paths: ['/m/dreams.mp3', '/m/second-hand-news.mp3', '/m/tusk.mp3'],
            },
            { name: 'Nobody', albumKeys: [], paths: ['/m/missing.mp3'] },
        ],
        genres: [{ name: 'Rock', paths: ['/m/dreams.mp3', '/m/tusk.mp3'] }],
        playlists: [
            { name: 'Drive', paths: ['/m/tusk.mp3', '/m/gone.mp3', '/m/dreams.mp3'] },
            { name: 'Empty', paths: [] },
        ],
        recentPaths: ['/m/tusk.mp3', '/m/tusk.mp3', '/m/dreams.mp3', '/m/gone.mp3'],
        mostPlayedPaths: ['/m/dreams.mp3'],
        tabs: ['recent', 'playlists', 'albums', 'artists'],
        ...over,
    };
}

describe('cleanCarTabs', () => {
    it('keeps known tabs once, in the given order, up to four', () => {
        expect(cleanCarTabs(['genres', 'albums', 'albums', 'nope', 'recent', 'artists', 'playlists'])).toEqual([
            'genres',
            'albums',
            'recent',
            'artists',
        ]);
    });

    it('falls back to the default tabs when none are left', () => {
        expect(cleanCarTabs([])).toEqual(CAR_DEFAULT_TABS);
        expect(cleanCarTabs(undefined)).toEqual(CAR_DEFAULT_TABS);
        expect(cleanCarTabs(['x'])).toEqual(CAR_DEFAULT_TABS);
    });
});

describe('buildCarLibrary', () => {
    const lib = buildCarLibrary(input());
    const list = (id: string) => lib.lists.find((l) => l.id === id)!;
    const paths = (id: string) => list(id).tracks.map((i) => lib.tracks[i][0]);

    it('lists every song with its album list id', () => {
        expect(lib.tracks.map((t) => t[0])).toEqual(['/m/dreams.mp3', '/m/second-hand-news.mp3', '/m/tusk.mp3', '/m/other.mp3']);
        expect(lib.tracks[0]).toEqual(['/m/dreams.mp3', '/M/DREAMS.MP3', 'Fleetwood Mac', 'Rumours', 200000, 'a0']);
        expect(lib.tracks[2][5]).toBe('a1');
    });

    it('puts album songs in track order', () => {
        expect(paths('a0')).toEqual(['/m/second-hand-news.mp3', '/m/dreams.mp3']);
        expect(list('a0')).toMatchObject({ title: 'Rumours', subtitle: 'Fleetwood Mac', kind: 'album' });
    });

    it('gives artists their albums and skips artists with no songs', () => {
        expect(list('r0')).toMatchObject({ title: 'Fleetwood Mac', subtitle: '2 albums', albums: ['a0', 'a1'] });
        expect(lib.lists.find((l) => l.id === 'r1')).toBeUndefined();
    });

    it('builds the ready-made playlists and skips songs that are gone', () => {
        expect(paths('fav')).toEqual(['/m/second-hand-news.mp3']);
        expect(paths('most')).toEqual(['/m/dreams.mp3']);
        expect(paths('added')).toEqual(['/m/tusk.mp3', '/m/dreams.mp3']);
        expect(paths('p0')).toEqual(['/m/tusk.mp3', '/m/dreams.mp3']);
        expect(list('p0').subtitle).toBe('2 songs');
        expect(lib.lists.find((l) => l.id === 'p1')).toBeUndefined();
        expect(paths('all')).toHaveLength(4);
    });

    it('fills the tabs', () => {
        expect(lib.tabs.map((t) => t.id)).toEqual(['recent', 'playlists', 'albums', 'artists']);
        expect(lib.tabs[0].items).toEqual(['a1', 'a0']);
        expect(lib.tabs[1].items).toEqual(['shuffle:all', 'fav', 'most', 'added', 'p0']);
        expect(lib.tabs[2].items).toEqual(['a0', 'a1', 'a2']);
        expect(lib.tabs[3].items).toEqual(['r0']);
    });

    it('offers shuffle when nothing was played yet', () => {
        const fresh = buildCarLibrary(input({ recentPaths: [] }));
        expect(fresh.tabs[0].items).toEqual(['shuffle:all', 'fav']);
    });

    it('shows genres when chosen', () => {
        const withGenres = buildCarLibrary(input({ tabs: ['genres'] }));
        expect(withGenres.tabs).toEqual([{ id: 'genres', title: 'Genres', items: ['g0'] }]);
    });

    it('copes with an empty library', () => {
        const empty = buildCarLibrary(
            input({ songs: [], albums: [], artists: [], genres: [], playlists: [], recentPaths: [], mostPlayedPaths: [] }),
        );
        expect(empty.tracks).toEqual([]);
        expect(empty.tabs.every((t) => t.items.length === 0)).toBe(true);
    });
});
