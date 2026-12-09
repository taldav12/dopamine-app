/**
 * The library as Android Auto shows it: tabs, lists and songs. The app builds this snapshot and
 * hands it to the phone's player service, which answers the car from it. The car can connect
 * while the app itself isn't running, so the service needs its own copy.
 */

export type CarTab = 'recent' | 'playlists' | 'albums' | 'artists' | 'genres';

export const CAR_TABS: CarTab[] = ['recent', 'playlists', 'albums', 'artists', 'genres'];
/** Android Auto shows at most four tabs. */
export const CAR_MAX_TABS = 4;
export const CAR_DEFAULT_TABS: CarTab[] = ['recent', 'playlists', 'albums', 'artists'];

export const CAR_TAB_TITLES: Record<CarTab, string> = {
    recent: 'Recent',
    playlists: 'Playlists',
    albums: 'Albums',
    artists: 'Artists',
    genres: 'Genres',
};

export interface CarSong {
    path: string;
    title: string;
    /** Who the song is by, as the app shows it. */
    artist: string;
    album: string;
    albumKey: string;
    durationMs: number;
    discNumber: number;
    number: number;
    /** When the song was added to the library (any unit, larger is newer). */
    dateAdded: number;
    love: number;
}

export interface CarInput {
    /** Every song, in library order. */
    songs: CarSong[];
    albums: Array<{ key: string; title: string; artist: string }>;
    artists: Array<{ name: string; albumKeys: string[]; paths: string[] }>;
    genres: Array<{ name: string; paths: string[] }>;
    playlists: Array<{ name: string; paths: string[] }>;
    /** Songs you listened to, newest first (repeats allowed). */
    recentPaths: string[];
    /** Most played songs first. */
    mostPlayedPaths: string[];
    tabs: CarTab[];
}

/** A song: path, title, artist, album, length in ms, and the id of its album's list ('' if none). */
export type CarTrack = [string, string, string, string, number, string];

export interface CarList {
    id: string;
    title: string;
    subtitle: string;
    /** album, artist, playlist or genre: decides how the car draws it. */
    kind: 'album' | 'artist' | 'playlist' | 'genre';
    /** The songs, as positions in CarLibrary.tracks. */
    tracks: number[];
    /** Artists only: their albums' list ids, shown inside the artist. */
    albums?: string[];
}

export interface CarLibrary {
    v: 1;
    tabs: Array<{ id: CarTab; title: string; items: string[] }>;
    tracks: CarTrack[];
    lists: CarList[];
}

/** The list that holds every song; "shuffle:all" in a tab is a "Shuffle all" button. */
export const CAR_ALL = 'all';
const RECENT_MAX = 15;
const TOP_MAX = 50;

/** The tabs to show: known ones only, no repeats, at most four, and never none. */
export function cleanCarTabs(tabs: readonly string[] | undefined): CarTab[] {
    const seen = new Set<CarTab>();
    for (const t of tabs ?? []) {
        if ((CAR_TABS as string[]).includes(t) && seen.size < CAR_MAX_TABS) seen.add(t as CarTab);
    }
    return seen.size > 0 ? [...seen] : [...CAR_DEFAULT_TABS];
}

function songCount(n: number): string {
    return n === 1 ? '1 song' : `${n} songs`;
}

function albumCount(n: number): string {
    return n === 1 ? '1 album' : `${n} albums`;
}

export function buildCarLibrary(input: CarInput): CarLibrary {
    const indexOf = new Map<string, number>();
    input.songs.forEach((s, i) => {
        if (!indexOf.has(s.path)) indexOf.set(s.path, i);
    });
    const positions = (paths: string[]): number[] => {
        const out: number[] = [];
        for (const p of paths) {
            const i = indexOf.get(p);
            if (i !== undefined) out.push(i);
        }
        return out;
    };

    const lists: CarList[] = [];

    // Albums, with their songs in disc and track order.
    const songsByAlbum = new Map<string, number[]>();
    input.songs.forEach((s, i) => {
        const list = songsByAlbum.get(s.albumKey);
        if (list) list.push(i);
        else songsByAlbum.set(s.albumKey, [i]);
    });
    const albumIdByKey = new Map<string, string>();
    for (const a of input.albums) {
        const tracks = songsByAlbum.get(a.key);
        if (!tracks || albumIdByKey.has(a.key)) continue;
        tracks.sort((x, y) => {
            const sx = input.songs[x];
            const sy = input.songs[y];
            return (sx.discNumber || 0) - (sy.discNumber || 0) || (sx.number || 0) - (sy.number || 0) || sx.path.localeCompare(sy.path);
        });
        const id = `a${albumIdByKey.size}`;
        albumIdByKey.set(a.key, id);
        lists.push({ id, title: a.title || 'Unknown album', subtitle: a.artist, kind: 'album', tracks });
    }
    const tracks: CarTrack[] = input.songs.map((s) => [
        s.path,
        s.title,
        s.artist,
        s.album,
        Math.max(0, Math.round(s.durationMs || 0)),
        albumIdByKey.get(s.albumKey) ?? '',
    ]);

    const artistIds: string[] = [];
    input.artists.forEach((a, n) => {
        const albums = a.albumKeys.map((k) => albumIdByKey.get(k)).filter((id): id is string => id !== undefined);
        const songs = positions(a.paths);
        if (songs.length === 0) return;
        const id = `r${n}`;
        artistIds.push(id);
        lists.push({ id, title: a.name, subtitle: albumCount(albums.length), kind: 'artist', tracks: songs, albums });
    });

    const genreIds: string[] = [];
    input.genres.forEach((g, n) => {
        const songs = positions(g.paths);
        if (songs.length === 0) return;
        const id = `g${n}`;
        genreIds.push(id);
        lists.push({ id, title: g.name, subtitle: songCount(songs.length), kind: 'genre', tracks: songs });
    });

    // Playlists: favorites, most played and recently added first, then your own.
    const playlistIds: string[] = [];
    const addPlaylist = (id: string, title: string, songs: number[]): void => {
        if (songs.length === 0) return;
        playlistIds.push(id);
        lists.push({ id, title, subtitle: songCount(songs.length), kind: 'playlist', tracks: songs });
    };
    lists.push({
        id: CAR_ALL,
        title: 'All songs',
        subtitle: songCount(input.songs.length),
        kind: 'playlist',
        tracks: input.songs.map((_, i) => i),
    });
    addPlaylist(
        'fav',
        'Favorites',
        input.songs.flatMap((s, i) => (s.love === 1 ? [i] : [])),
    );
    addPlaylist('most', 'Most played', positions(input.mostPlayedPaths).slice(0, TOP_MAX));
    const newest = input.songs
        .map((s, i) => [s.dateAdded || 0, i] as const)
        .filter(([d]) => d > 0)
        .sort((x, y) => y[0] - x[0] || x[1] - y[1])
        .slice(0, TOP_MAX)
        .map(([, i]) => i);
    addPlaylist('added', 'Recently added', newest);
    input.playlists.forEach((p, n) => addPlaylist(`p${n}`, p.name, positions(p.paths)));

    // Recent: the albums of the songs you played last, newest first.
    const recent: string[] = [];
    for (const p of input.recentPaths) {
        const i = indexOf.get(p);
        const id = i === undefined ? '' : tracks[i][5];
        if (id && !recent.includes(id)) recent.push(id);
        if (recent.length >= RECENT_MAX) break;
    }

    const shuffleAll = input.songs.length > 0 ? ['shuffle:all'] : [];
    const itemsFor = (tab: CarTab): string[] => {
        switch (tab) {
            case 'recent':
                return recent.length > 0 ? recent : [...shuffleAll, ...playlistIds.slice(0, 1)];
            case 'playlists':
                return [...shuffleAll, ...playlistIds];
            case 'albums':
                return [...albumIdByKey.values()];
            case 'artists':
                return artistIds;
            case 'genres':
                return genreIds;
        }
    };

    return {
        v: 1,
        tabs: cleanCarTabs(input.tabs).map((id) => ({ id, title: CAR_TAB_TITLES[id], items: itemsFor(id) })),
        tracks,
        lists,
    };
}
