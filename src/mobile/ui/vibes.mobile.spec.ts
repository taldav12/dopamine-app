import { readFileSync } from 'fs';
import {
    cleanHandPicks,
    fillVibes,
    followMoved,
    FreshList,
    HandPicks,
    LibrarySongOf,
    listIndex,
    listsOf,
    newestLists,
    parseDeezerList,
    pick,
    songKeys,
    updateLists,
    VibeLists,
    VIBES,
} from './vibes';

const LISTS: VibeLists = {
    fetchedAt: 1000,
    lists: [
        { id: 1, name: '00s Sad', vibe: 'sad', songs: [0, 1] },
        { id: 2, name: 'Sad Pop', vibe: 'sad', songs: [1] },
        { id: 3, name: 'Party Hits', vibe: 'party', songs: [2] },
    ],
    songs: [
        ['First Song', 'Ann'],
        ['Second Song', 'Bob'],
        ['Third Song', 'Cat & Dog'],
    ],
};
const NONE: HandPicks = { added: {}, removed: {} };

function library(songs: Array<[string, string, string[]]>, lists: VibeLists = LISTS): Array<LibrarySongOf<string>> {
    const index = listIndex(lists);
    return songs.map(([path, title, artists]) => {
        const keys = songKeys(title, artists);
        return { track: path, path, title, artists, keys, lists: listsOf(keys, index, lists.lists) };
    });
}

const SONGS = library([
    ['/a.mp3', 'First Song (Remastered 2011)', ['Ann']],
    ['/b.mp3', 'Second Song', ['Zed', 'BOB']],
    ['/c.mp3', 'Third Song', ['Dog']],
    ['/d.mp3', 'First Song', ['Someone Else']],
]);
const hand = (i: number) => ({ path: SONGS[i].path, title: SONGS[i].title, artists: SONGS[i].artists });
const inLists = (id: 'sad' | 'party') => (s: { path: string }) => SONGS.find((x) => x.path === s.path)?.lists?.[id] !== undefined;

describe('matching', () => {
    it('finds songs by title and any of their artists', () => {
        expect(SONGS.map((s) => s.lists)).toEqual([
            { sad: ['00s Sad'] },
            { sad: ['00s Sad', 'Sad Pop'] },
            { party: ['Party Hits'] },
            undefined,
        ]);
    });

    it('puts the songs in most lists first', () => {
        const vibes = fillVibes(SONGS, NONE);
        expect(vibes.sad.songs).toEqual(['/b.mp3', '/a.mp3']);
        expect(vibes.party.songs).toEqual(['/c.mp3']);
        expect(vibes.love.songs).toEqual([]);
    });

    it('picks up a song that is added to the library later, from the saved lists', () => {
        const before = library([['/a.mp3', 'First Song', ['Ann']]]);
        const after = library([
            ['/a.mp3', 'First Song', ['Ann']],
            ['/new.mp3', 'Third Song', ['Cat']],
        ]);
        expect(fillVibes(before, NONE).party.songs).toEqual([]);
        expect(fillVibes(after, NONE).party.songs).toEqual(['/new.mp3']);
    });

    it('ignores songs without a title or artist', () => {
        expect(songKeys('', ['Ann'])).toEqual([]);
        expect(songKeys('First Song', [])).toEqual([]);
    });
});

describe('picks by hand', () => {
    it('shows added songs first, newest first', () => {
        let picks = pick(NONE, 'sad', [hand(2)], true, inLists('sad'));
        picks = pick(picks, 'sad', [hand(3)], true, inLists('sad'));
        const { songs, added } = fillVibes(SONGS, picks).sad;
        expect(songs).toEqual(['/d.mp3', '/c.mp3', '/b.mp3', '/a.mp3']);
        expect([...added]).toEqual(['/d.mp3', '/c.mp3']);
    });

    it('keeps a song out that was taken out, and lets it back in', () => {
        const out = pick(NONE, 'sad', [hand(0)], false, inLists('sad'));
        expect(fillVibes(SONGS, out).sad.songs).toEqual(['/b.mp3']);
        expect(fillVibes(SONGS, out).sad.removed.has('/a.mp3')).toBe(true);
        const back = pick(out, 'sad', [hand(0)], true, inLists('sad'));
        expect(back).toEqual({ added: { sad: [] }, removed: { sad: [] } });
    });

    it('forgets an added song that is taken out again', () => {
        const picks = pick(pick(NONE, 'sad', [hand(3)], true, inLists('sad')), 'sad', [hand(3)], false, inLists('sad'));
        expect(picks).toEqual({ added: { sad: [] }, removed: { sad: [] } });
    });

    it('stays the way you left it when the lists change', () => {
        let picks = pick(NONE, 'sad', [hand(3)], true, inLists('sad'));
        picks = pick(picks, 'sad', [hand(0)], false, inLists('sad'));
        const changed = updateLists(
            LISTS,
            new Map([
                [
                    2,
                    {
                        name: 'Sad Pop',
                        songs: [
                            ['First Song', 'Someone Else'],
                            ['First Song', 'Ann'],
                        ],
                    } as FreshList,
                ],
            ]),
            5000,
        );
        const now = library(
            SONGS.map((s) => [s.path, s.title, s.artists]),
            changed,
        );
        const sad = fillVibes(now, picks).sad;
        expect(sad.songs).toEqual(['/d.mp3', '/b.mp3']);
    });

    it('follows a song whose file was moved, and waits for one that is gone', () => {
        const picks = pick(NONE, 'love', [hand(3), { path: '/gone.mp3', title: 'Gone', artists: ['X'] }], true, () => false);
        const moved = library([['/new/d.mp3', 'First Song', ['Someone Else']]]);
        const followed = followMoved(picks, moved);
        expect(followed.added.love!.map((s) => s.path)).toEqual(['/new/d.mp3', '/gone.mp3']);
        expect(fillVibes(moved, followed).love.songs).toEqual(['/new/d.mp3']);
    });

    it('reads a damaged file as far as it goes', () => {
        expect(cleanHandPicks(null)).toEqual(NONE);
        expect(cleanHandPicks({ added: { sad: [{ path: '/a' }, 5, null], other: [{ path: '/b' }] }, removed: 'x' })).toEqual({
            added: { sad: [{ path: '/a', title: '', artists: [] }] },
            removed: {},
        });
    });
});

describe("Deezer's lists", () => {
    it('reads an answer', () => {
        const answer = {
            title: ' 00s Sad ',
            tracks: { data: [{ title: 'A (Live)', title_short: 'A', artist: { name: 'Ann' } }, { title: 'B' }] },
        };
        expect(parseDeezerList(answer)).toEqual({ name: '00s Sad', songs: [['A', 'Ann']] });
    });

    it('takes no error or empty list for an answer', () => {
        expect(parseDeezerList({ error: { code: 4, message: 'Quota limit exceeded' } })).toBeUndefined();
        expect(parseDeezerList({ title: 'x', tracks: { data: [] } })).toBeUndefined();
        expect(parseDeezerList(undefined)).toBeUndefined();
    });

    it('keeps the songs of a list that could not be read', () => {
        const next = updateLists(LISTS, new Map([[1, { name: 'Sad 2000s', songs: [['New Song', 'Eve']] } as FreshList]]), 2000);
        expect(next.fetchedAt).toBe(2000);
        expect(next.lists.map((l) => [l.name, l.songs.map((i) => next.songs[i][0])])).toEqual([
            ['Sad 2000s', ['New Song']],
            ['Sad Pop', ['Second Song']],
            ['Party Hits', ['Third Song']],
        ]);
        // Songs no list has any more are gone.
        expect(next.songs).toHaveLength(3);
    });

    it('uses the phone’s copy only when it is newer than the one that came with the app', () => {
        const saved = updateLists(LISTS, new Map([[1, { name: '00s Sad', songs: [['New Song', 'Eve']] } as FreshList]]), 2000);
        expect(newestLists(LISTS, undefined)).toBe(LISTS);
        expect(newestLists({ ...LISTS, fetchedAt: 3000 }, saved).songs).toBe(LISTS.songs);
        expect(newestLists(LISTS, { fetchedAt: 9000 } as VibeLists)).toBe(LISTS);
        expect(newestLists(LISTS, saved)).toEqual(saved);
    });

    it('comes with lists for every vibe', () => {
        const bundled = JSON.parse(readFileSync('src/assets/vibes/lists.json', 'utf-8')) as VibeLists;
        for (const v of VIBES) expect(bundled.lists.filter((l) => l.vibe === v.id).length).toBeGreaterThan(10);
        expect(new Set(bundled.lists.map((l) => l.id)).size).toBe(bundled.lists.length);
        for (const l of bundled.lists) expect(l.songs.every((i) => bundled.songs[i]?.length === 2)).toBe(true);
    });
});
