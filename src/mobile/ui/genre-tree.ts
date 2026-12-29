import { GENRE_SPELLINGS, GENRE_TREE, NOT_ON_RYM } from './genre-tree-data';

/** Where genres go that the tree doesn't know, and songs without any. Always the last main genre. */
export const NOT_PLACED = 'Not placed yet';
export const NO_GENRE = 'No genre';

/** Where someone put a genre themselves: its name in lower case, and the main genre ('' for none yet). */
export type GenreMoves = Record<string, string>;

export interface GenreSong {
    path: string;
    /** As stored: ";Rock;;Indie;" */
    genres: string;
}

/** A genre in the library, with the genres under it. */
export interface GenreNode {
    name: string;
    up?: GenreNode;
    /** Most songs first. */
    kids: GenreNode[];
    /** Its songs and those of every genre under it, by path. */
    paths: Set<string>;
    /** How the music files write this genre itself, and in how many songs. */
    spellings: Map<string, number>;
}

/** A genre the tree has a place for, whether or not there are songs of it. */
interface Entry {
    name: string;
    up?: Entry;
    /** Main genres it could be in as well. */
    also: string[];
}

export interface GenreToPlace {
    name: string;
    songs: number;
    /** The main genre it's in now, or the one its name points to ('' for none). */
    main: string;
}

export interface GenrePlacedHere extends GenreToPlace {
    /** The genre its songs are counted with, when it isn't shown by itself. */
    joined: string;
}

export interface GenreElsewhere extends GenreToPlace {
    also: string[];
}

/** Where a song's first genre is, for the stats: the main genre, and the genre right under it (or the main one itself). */
export interface GenrePlace {
    main: string;
    kind: string;
}

function keyOf(name: string): string {
    return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The same for "Hip Hop", "hip-hop" and "HipHop", and for "Drum & Bass" and "Drum and Bass". */
function looseKey(name: string): string {
    return name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/&|\band\b/g, '')
        .replace(/[^\p{L}\p{N}]/gu, '');
}

interface Catalog {
    entries: Map<string, Entry>;
    spellings: Map<string, string[]>;
    loose: Map<string, string>;
    mains: string[];
}

let loaded: Catalog | undefined;

/** The whole tree, read the first time it's needed. */
function catalog(): Catalog {
    if (loaded) return loaded;
    const lines = GENRE_TREE.split('\n').map((l) => l.split('\t'));
    const list: Entry[] = lines.map(([name]) => ({ name, also: [] }));
    lines.forEach(([, up, also], i) => {
        if (up) list[i].up = list[Number(up)];
        if (also) list[i].also = also.split(',').map((n) => list[Number(n)].name);
    });
    const spellings = new Map<string, string[]>();
    for (const line of GENRE_SPELLINGS.split('\n')) {
        const [from, to] = line.split('\t');
        spellings.set(from, to ? to.split('|') : []);
    }
    const loose = new Map<string, string>();
    for (const key of [...list.map((e) => keyOf(e.name)), ...spellings.keys()]) {
        const l = looseKey(key);
        if (l && !loose.has(l)) loose.set(l, key);
    }
    loaded = {
        entries: new Map(list.map((e) => [keyOf(e.name), e])),
        spellings,
        loose,
        mains: list.filter((e) => !e.up).map((e) => e.name),
    };
    return loaded;
}

const SEPARATOR = /[,|/]/;
/** The ones that surely split first: "Pop/Rock, Dance" is Pop/Rock and Dance. */
const SEPARATORS = [/\s*[,|]\s*/, /\s+\/\s+/, /\//];

function byCount(a: GenreNode, b: GenreNode): number {
    return b.paths.size - a.paths.size || a.name.localeCompare(b.name);
}

/** The main genre it's under when nobody moves it. */
function homeOf(e: Entry): string {
    let top = e;
    while (top.up) top = top.up;
    return top.name;
}

interface Own {
    paths: Set<string>;
    spellings: Map<string, number>;
}

/** The library's genres, each in one place under a main genre. */
export class GenreTree {
    /** Main genres, most songs first; the ones without a place yet come last. */
    public readonly mains: GenreNode[] = [];
    private readonly nodes: Map<string, GenreNode> = new Map();
    private readonly bySong: Map<string, GenreNode[]> = new Map();
    /** Genres that aren't in the catalog: placed by hand, by their name, or not at all. */
    private readonly extra: Map<string, Entry> = new Map();
    private readonly found: Map<string, Entry[]> = new Map();
    private readonly unplaced: Entry = { name: NOT_PLACED, also: [] };
    private readonly noGenre: Entry = { name: NO_GENRE, up: this.unplaced, also: [] };

    public constructor(
        songs: readonly GenreSong[],
        private readonly moves: GenreMoves = {},
    ) {
        // Every genre that songs have, then its place among the others.
        const own = new Map<Entry, Own>();
        const ownOf = (e: Entry): Own => {
            let o = own.get(e);
            if (!o) own.set(e, (o = { paths: new Set(), spellings: new Map() }));
            return o;
        };
        const entriesOf = new Map<string, Entry[]>();
        for (const song of songs) {
            const entries = new Set<Entry>();
            for (const raw of song.genres.split(';')) {
                if (!raw.trim()) continue;
                for (const e of this.entriesFor(raw)) {
                    entries.add(e);
                    const spellings = ownOf(e).spellings;
                    spellings.set(raw, (spellings.get(raw) ?? 0) + 1);
                }
            }
            if (entries.size === 0) for (const e of this.leftovers(song.genres)) entries.add(e);
            for (const e of entries) ownOf(e).paths.add(song.path);
            entriesOf.set(song.path, [...entries]);
        }

        const shown = this.shownEntries([...own.keys()]);
        const nodeOf = new Map<Entry, GenreNode>();
        const node = (e: Entry): GenreNode => {
            let n = nodeOf.get(e);
            if (n) return n;
            n = { name: e.name, kids: [], paths: new Set(), spellings: own.get(e)?.spellings ?? new Map() };
            nodeOf.set(e, n);
            this.nodes.set(keyOf(e.name), n);
            const up = this.shownUp(e, (x) => shown.has(x));
            if (up) {
                n.up = node(up);
                n.up.kids.push(n);
            } else {
                this.mains.push(n);
            }
            return n;
        };
        for (const [e, { paths }] of own) {
            for (let n: GenreNode | undefined = node(e); n; n = n.up) for (const p of paths) n.paths.add(p);
        }
        for (const [path, entries] of entriesOf) this.bySong.set(path, entries.map(node));

        const last = (n: GenreNode): number => (n.name === NOT_PLACED ? 1 : 0);
        this.mains.sort((a, b) => last(a) - last(b) || byCount(a, b));
        for (const n of nodeOf.values()) n.kids.sort(byCount);
    }

    // ---- Finding a genre's place ----

    private moveOf(key: string): string | undefined {
        return Object.prototype.hasOwnProperty.call(this.moves, key) ? this.moves[key] : undefined;
    }

    private upOf(e: Entry): Entry | undefined {
        // Main genres stay where they are.
        if (!e.up) return undefined;
        const to = this.moveOf(keyOf(e.name));
        if (to === undefined) return e.up;
        if (to === '') return this.unplaced;
        const main = catalog().entries.get(keyOf(to));
        return main && !main.up ? main : e.up;
    }

    /** The genres worth a line: the ones with songs of their own, and those that hold several of them together. */
    private shownEntries(own: Entry[]): Set<Entry> {
        const under = new Map<Entry, Set<Entry>>();
        for (const e of own) {
            for (let x = e, up = this.upOf(x); up; x = up, up = this.upOf(x)) under.set(up, (under.get(up) ?? new Set()).add(x));
        }
        return new Set([...own, ...[...under].filter(([, kids]) => kids.size > 1).map(([e]) => e)]);
    }

    /** The nearest genre above it that's shown. Main genres always are. */
    private shownUp(e: Entry, isShown: (e: Entry) => boolean): Entry | undefined {
        let up = this.upOf(e);
        while (up?.up && !isShown(up)) up = this.upOf(up);
        return up;
    }

    /** What a genre in a music file stands for: usually one genre, several for "Pop/Dance", none when it's too vague. */
    private entriesFor(raw: string): Entry[] {
        let found = this.found.get(raw);
        if (!found) this.found.set(raw, (found = this.lookUp(raw) ?? [this.addExtra(raw, this.unplaced)]));
        return found;
    }

    private lookUp(raw: string): Entry[] | undefined {
        const c = catalog();
        const key = keyOf(raw);
        const known = (k: string): Entry[] | undefined => {
            const to = c.spellings.get(k);
            if (to) return to.map((n) => c.entries.get(keyOf(n))).filter((e): e is Entry => e !== undefined);
            const e = c.entries.get(k);
            return e && [e];
        };
        if (!c.entries.has(key)) {
            const main = this.moveOf(key);
            if (main !== undefined) return [this.addExtra(raw, c.entries.get(keyOf(main)) ?? this.unplaced)];
        }
        // Not across a separator: "Dance/Pop" is dance and pop, not dance-pop.
        const hit = known(key) ?? (SEPARATOR.test(raw) ? undefined : known(c.loose.get(looseKey(raw)) ?? ''));
        if (hit) return hit;
        for (const separator of SEPARATORS) {
            const parts = raw.split(separator).filter((p) => p.trim());
            if (parts.length < 2) continue;
            const each = parts.map((p) => this.lookUp(p));
            if (each.some((x) => x !== undefined)) return each.flatMap((x, i) => x ?? [this.addExtra(parts[i], this.unplaced)]);
        }
        // "Alternative X" goes with X, whatever X is.
        const x = /^alt(?:ernative)?[\s-]+(.+)$/.exec(key)?.[1];
        const up = x === undefined ? undefined : this.lookUp(x)?.[0];
        return up && [this.addExtra(raw, up)];
    }

    private addExtra(raw: string, up: Entry): Entry {
        const key = keyOf(raw);
        let e = this.extra.get(key);
        if (!e) this.extra.set(key, (e = { name: raw.replace(/\s+/g, ' ').trim(), up, also: [] }));
        return e;
    }

    /** For a song none of whose genres have a place. */
    private leftovers(genres: string): Entry[] {
        const vague = genres.split(';').filter((g) => g.trim());
        return vague.length > 0 ? vague.map((g) => this.addExtra(g, this.unplaced)) : [this.noGenre];
    }

    private mainOf(e: Entry): Entry {
        let top = e;
        for (let up = this.upOf(top); up; up = this.upOf(top)) top = up;
        return top;
    }

    // ---- Reading it ----

    /** The genre with this name (in any case), if there are songs of it. */
    public find(name: string): GenreNode | undefined {
        return this.nodes.get(keyOf(name));
    }

    /** Every genre, each right before the ones under it, with how deep it is. */
    public all(): Array<{ node: GenreNode; depth: number }> {
        const out: Array<{ node: GenreNode; depth: number }> = [];
        const add = (nodes: GenreNode[], depth: number): void => {
            for (const node of nodes) {
                out.push({ node, depth });
                add(node.kids, depth + 1);
            }
        };
        add(this.mains, 0);
        return out;
    }

    /** The genres a song has itself. */
    public genresOf(path: string): GenreNode[] {
        return this.bySong.get(path) ?? [];
    }

    /** How music files write a genre, with every genre under it or `only` this one. */
    public spellingsOf(name: string, only: boolean = false): string[] {
        const node = this.find(name);
        if (!node) return [];
        const nodes = only ? [node] : [node, ...descendants(node)];
        return [...new Set(nodes.flatMap((n) => [...n.spellings.keys()]))];
    }

    /** For the stats, whose songs may be gone from the library: every genre a song counts in, main ones too. */
    public countedIn(genres: string): string[] {
        const names = new Set<string>();
        for (const e of this.entriesOfSong(genres)) {
            for (let x: Entry | undefined = e; x; x = this.shownUp(x, this.isShown)) names.add(x.name);
        }
        return [...names];
    }

    /** For the stats: the place of a song's first genre. */
    public firstPlace(genres: string): GenrePlace {
        const first = this.entriesOfSong(genres)[0];
        let kind = first;
        for (let up = this.shownUp(kind, this.isShown); up?.up; up = this.shownUp(kind, this.isShown)) kind = up;
        return { main: this.mainOf(first).name, kind: kind.name };
    }

    private entriesOfSong(genres: string): Entry[] {
        const entries = genres.split(';').flatMap((g) => (g.trim() ? this.entriesFor(g) : []));
        return entries.length > 0 ? entries : this.leftovers(genres);
    }

    private isShown = (e: Entry): boolean => this.find(e.name) !== undefined;

    // ---- Changing it ----

    /** Every main genre there is, the library's first. */
    public get allMains(): string[] {
        const mine = this.mains.map((n) => n.name).filter((n) => n !== NOT_PLACED);
        return [...mine, ...catalog().mains.filter((n) => !mine.includes(n))];
    }

    /** Genres without a place, with the main genre their name points to. */
    public get toPlace(): GenreToPlace[] {
        const left = this.find(NOT_PLACED)?.kids ?? [];
        return left.filter((n) => n.name !== NO_GENRE).map((n) => ({ name: n.name, songs: n.paths.size, main: this.guess(n.name) }));
    }

    private guess(name: string): string {
        // The last word says most: "Modern Metal" is a kind of metal.
        for (const word of keyOf(name)
            .split(/[\s/-]+/)
            .reverse()) {
            const e = this.lookUp(word)?.[0];
            const main = e && this.mainOf(e).name;
            if (main && main !== NOT_PLACED) return main;
        }
        return '';
    }

    /** Genres that aren't on Rate Your Music but do have a place. */
    public get placedHere(): GenrePlacedHere[] {
        const c = catalog();
        const out: GenrePlacedHere[] = [];
        for (const name of new Set([...NOT_ON_RYM, ...[...this.extra.values()].map((e) => e.name)])) {
            const own = this.find(name);
            if (own) {
                const main = topOf(own).name;
                if (main !== NOT_PLACED) out.push({ name, songs: own.paths.size, main, joined: '' });
                continue;
            }
            // Counted as another genre, like Indie with Indie Rock.
            const into = c.spellings.get(keyOf(name))?.[0];
            const node = into ? this.find(into) : undefined;
            if (!node) continue;
            const songs = [...node.spellings]
                .filter(([s]) => s.split(SEPARATOR).some((part) => keyOf(part) === keyOf(name)))
                .reduce((sum, [, n]) => sum + n, 0);
            if (songs > 0) out.push({ name, songs, main: topOf(node).name, joined: node.name });
        }
        return out.sort((a, b) => b.songs - a.songs);
    }

    /** Genres that Rate Your Music has under several main genres, unless a genre above them is one already. */
    public get inTwoPlaces(): GenreElsewhere[] {
        const c = catalog();
        const out: GenreElsewhere[] = [];
        const listed = new Set<GenreNode>();
        for (const { node } of this.all()) {
            if (node.up && listed.has(node.up)) {
                listed.add(node);
                continue;
            }
            const e = c.entries.get(keyOf(node.name));
            if (!e?.up || e.also.length === 0) continue;
            const main = topOf(node).name;
            const home = homeOf(e);
            const also = [home, ...e.also].filter((m) => m !== main);
            // All metal is rock there too; that isn't a choice worth asking about.
            if (main === 'Metal' && also.every((m) => m === 'Rock')) continue;
            listed.add(node);
            out.push({ name: node.name, songs: node.paths.size, main, also });
        }
        return out.sort((a, b) => b.songs - a.songs);
    }

    /** Genres written in more than one way, the most mixed ones first. */
    public get joinedSpellings(): Array<{ name: string; others: string[] }> {
        return [...this.nodes.values()]
            .map((n) => ({
                name: n.name,
                // Without the likes of "Pop, Dance", which count in each.
                others: [...n.spellings.keys()]
                    .filter((s) => s !== n.name && this.entriesFor(s).length === 1)
                    .sort((a, b) => a.localeCompare(b)),
            }))
            .filter((x) => x.others.length > 0)
            .sort((a, b) => b.others.length - a.others.length || a.name.localeCompare(b.name));
    }

    /** The moves with this genre under another main genre ('' takes its place away). */
    public withMove(name: string, main: string): GenreMoves {
        const key = keyOf(name);
        const { [key]: _before, ...moves } = this.moves;
        const c = catalog();
        const e = c.entries.get(key) ?? c.entries.get(keyOf(c.spellings.get(key)?.[0] ?? ''));
        // Back where it would be anyway: nothing to remember.
        return e && homeOf(e) === main ? moves : { ...moves, [key]: main };
    }
}

export function topOf(node: GenreNode): GenreNode {
    return node.up ? topOf(node.up) : node;
}

export function descendants(node: GenreNode): GenreNode[] {
    return node.kids.flatMap((k) => [k, ...descendants(k)]);
}

/** From the main genre down to this one. */
export function trailOf(node: GenreNode): GenreNode[] {
    return node.up ? [...trailOf(node.up), node] : [node];
}
