import { normalizeTitle, splitArtists } from './trending';

/** The vibes: songs by mood, filled from lists made by Deezer's editors plus what you add yourself. */

export type VibeId = 'happy' | 'sad' | 'party' | 'chill' | 'love' | 'workout';

export interface Vibe {
    id: VibeId;
    name: string;
    image: string;
    /** The main color of its picture, for the top of its page. */
    color: string;
}

const vibe = (id: VibeId, name: string, color: string): Vibe => ({ id, name, color, image: `assets/images/vibes/${id}.jpg` });

/** In the order they're shown. */
export const VIBES: readonly Vibe[] = [
    vibe('happy', 'Happy', '#8A5F12'),
    vibe('sad', 'Sad', '#3C5A86'),
    vibe('party', 'Party', '#94356F'),
    vibe('chill', 'Chill', '#2A6E68'),
    vibe('love', 'Love', '#9C3444'),
    vibe('workout', 'Workout', '#994419'),
];

export function vibeOf(id: VibeId): Vibe {
    return VIBES.find((v) => v.id === id)!;
}

// ---- Deezer's lists ----

export interface VibeList {
    /** Deezer's number for the playlist. */
    id: number;
    name: string;
    vibe: VibeId;
    /** Places in VibeLists.songs. */
    songs: number[];
}

/** Every list with all its songs, also the ones that aren't on the phone (yet). Each song is written once. */
export interface VibeLists {
    fetchedAt: number;
    lists: VibeList[];
    /** Title and artist. */
    songs: Array<[string, string]>;
}

/** A list as just read from Deezer. */
export interface FreshList {
    name: string;
    songs: Array<[string, string]>;
}

/** Deezer's answer for one playlist, or undefined when it isn't one (an error, a list that's gone or empty). */
export function parseDeezerList(answer: unknown): FreshList | undefined {
    const a = answer as { title?: unknown; tracks?: { data?: unknown } } | undefined;
    const data = a?.tracks?.data;
    if (!Array.isArray(data)) return undefined;
    const songs: Array<[string, string]> = [];
    for (const t of data as Array<{ title?: string; title_short?: string; artist?: { name?: string } }>) {
        const title = t?.title_short || t?.title;
        const artist = t?.artist?.name;
        if (title && artist) songs.push([title, artist]);
    }
    if (songs.length === 0) return undefined;
    return { name: typeof a?.title === 'string' ? a.title.trim() : '', songs };
}

/** The lists with the newly read ones in place; a list that couldn't be read keeps its songs. */
export function updateLists(before: VibeLists, fresh: ReadonlyMap<number, FreshList>, now: number): VibeLists {
    const songs: Array<[string, string]> = [];
    const places = new Map<string, number>();
    const place = (song: [string, string]): number => {
        const key = song.join('\n');
        let at = places.get(key);
        if (at === undefined) {
            at = songs.push(song) - 1;
            places.set(key, at);
        }
        return at;
    };
    const lists = before.lists.map((list) => {
        const read = fresh.get(list.id);
        return { ...list, name: read?.name || list.name, songs: (read?.songs ?? list.songs.map((i) => before.songs[i])).map(place) };
    });
    return { fetchedAt: now, lists, songs };
}

/**
 * Which lists there are comes with the app. Their songs come from whichever was read last: the
 * copy that came with the app, or the one the phone read since.
 */
export function newestLists(bundled: VibeLists, saved: VibeLists | undefined): VibeLists {
    if (!saved || !Array.isArray(saved.lists) || !Array.isArray(saved.songs) || !(saved.fetchedAt > bundled.fetchedAt)) return bundled;
    const read = new Map(saved.lists.map((l) => [l.id, { name: l.name, songs: l.songs.map((i) => saved.songs[i]).filter((s) => s) }]));
    return updateLists(bundled, read, saved.fetchedAt);
}

// ---- Matching with the library ----

/** The part of a song that matching looks at. */
export interface VibeSong {
    path: string;
    title: string;
    artists: string[];
}

/** One key per artist: a song is the same when its title and one of its artists are. */
export function songKeys(title: string, artists: readonly string[]): string[] {
    const name = normalizeTitle(title);
    if (!name) return [];
    return [...new Set(artists.flatMap(splitArtists))].map((a) => `${name}\n${a}`);
}

/** Song key → the lists it's in, as places in VibeLists.lists. */
export type ListIndex = Map<string, number[]>;

export function listIndex(lists: VibeLists): ListIndex {
    const keys = lists.songs.map(([title, artist]) => songKeys(title, [artist]));
    const index: ListIndex = new Map();
    lists.lists.forEach((list, at) => {
        for (const song of list.songs) {
            for (const key of keys[song] ?? []) {
                const places = index.get(key);
                if (!places) index.set(key, [at]);
                else if (places[places.length - 1] !== at) places.push(at);
            }
        }
    });
    return index;
}

/** The names of the lists a song is in, per vibe. */
export type SongLists = Partial<Record<VibeId, string[]>>;

export function listsOf(keys: readonly string[], index: ListIndex, lists: readonly VibeList[]): SongLists | undefined {
    const places = new Set(keys.flatMap((k) => index.get(k) ?? []));
    if (places.size === 0) return undefined;
    const out: SongLists = {};
    for (const at of places) (out[lists[at].vibe] ??= []).push(lists[at].name);
    return out;
}

// ---- What you changed by hand ----

/** Title and artists are kept too, to find the song again after its file moved. */
export type HandSong = VibeSong;

/** Per vibe, the songs you added and the ones you took out, newest first. A song is never in both. */
export interface HandPicks {
    added: Partial<Record<VibeId, HandSong[]>>;
    removed: Partial<Record<VibeId, HandSong[]>>;
}

export function cleanHandPicks(v: unknown): HandPicks {
    const side = (x: unknown): Partial<Record<VibeId, HandSong[]>> => {
        const out: Partial<Record<VibeId, HandSong[]>> = {};
        for (const { id } of VIBES) {
            const songs = (x as Record<string, unknown> | undefined)?.[id];
            if (!Array.isArray(songs)) continue;
            out[id] = songs
                .filter((s) => typeof s?.path === 'string')
                .map((s) => ({
                    path: s.path,
                    title: String(s.title ?? ''),
                    artists: Array.isArray(s.artists) ? s.artists.map(String) : [],
                }));
        }
        return out;
    };
    const o = (v ?? {}) as { added?: unknown; removed?: unknown };
    return { added: side(o.added), removed: side(o.removed) };
}

/** Puts songs in a vibe, or takes them out. `inLists` tells whether Deezer has the song there by itself. */
export function pick(picks: HandPicks, id: VibeId, songs: readonly HandSong[], on: boolean, inLists: (s: HandSong) => boolean): HandPicks {
    const paths = new Set(songs.map((s) => s.path));
    const others = (list: HandSong[] | undefined): HandSong[] => (list ?? []).filter((s) => !paths.has(s.path));
    // Only what differs from Deezer's lists needs remembering.
    const added = on ? songs.filter((s) => !inLists(s)) : [];
    const removed = on ? [] : songs.filter(inLists);
    return {
        added: { ...picks.added, [id]: [...added, ...others(picks.added[id])] },
        removed: { ...picks.removed, [id]: [...removed, ...others(picks.removed[id])] },
    };
}

// ---- The result ----

export interface FilledVibe<T> {
    /** Yours first, newest first; then Deezer's, the songs in most lists first. */
    songs: T[];
    added: Set<string>;
    removed: Set<string>;
}

export interface LibrarySongOf<T> extends VibeSong {
    track: T;
    keys: string[];
    lists?: SongLists;
}

/** The picks with songs whose files were moved or renamed pointed at where they are now. */
export function followMoved(picks: HandPicks, library: ReadonlyArray<LibrarySongOf<unknown>>): HandPicks {
    const paths = new Set(library.map((s) => s.path));
    let byKey: Map<string, string> | undefined;
    const follow = (songs: HandSong[]): HandSong[] =>
        songs.map((song) => {
            if (paths.has(song.path)) return song;
            byKey ??= new Map(library.flatMap((s) => s.keys.map((k): [string, string] => [k, s.path])));
            const path = songKeys(song.title, song.artists)
                .map((k) => byKey!.get(k))
                .find((x) => x !== undefined);
            return path === undefined ? song : { ...song, path };
        });
    const side = (x: HandPicks['added']): HandPicks['added'] =>
        Object.fromEntries(Object.entries(x).map(([id, songs]) => [id, follow(songs)])) as HandPicks['added'];
    return { added: side(picks.added), removed: side(picks.removed) };
}

/** Fills every vibe from the lists and what you changed by hand; yours always wins. */
export function fillVibes<T>(library: ReadonlyArray<LibrarySongOf<T>>, picks: HandPicks): Record<VibeId, FilledVibe<T>> {
    const byPath = new Map(library.map((s) => [s.path, s]));
    const present = (songs: HandSong[] | undefined): Set<string> => new Set((songs ?? []).map((s) => s.path).filter((p) => byPath.has(p)));
    const out = {} as Record<VibeId, FilledVibe<T>>;
    for (const { id } of VIBES) {
        const added = present(picks.added[id]);
        const removed = present(picks.removed[id]);
        const listed = library.filter((s) => s.lists?.[id] && !added.has(s.path) && !removed.has(s.path));
        listed.sort((a, b) => b.lists![id]!.length - a.lists![id]!.length);
        out[id] = { songs: [...[...added].map((p) => byPath.get(p)!), ...listed].map((s) => s.track), added, removed };
    }
    return out;
}
