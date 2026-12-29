import { GenreMoves, GenreTree, NO_GENRE, NOT_PLACED, trailOf } from './genre-tree';

/** One song for each text of genres. */
function treeOf(genres: string[], moves: GenreMoves = {}): GenreTree {
    return new GenreTree(
        genres.map((g, i) => ({ path: String(i), genres: g })),
        moves,
    );
}

function trail(tree: GenreTree, name: string): string {
    const node = tree.find(name);
    return node
        ? trailOf(node)
              .map((n) => n.name)
              .join(' > ')
        : 'none';
}

describe('genre tree', () => {
    it('puts genres under their main genre and counts each song once', () => {
        const tree = treeOf([';Nu Metal;', ';Alternative Metal;', ';Nu Metal;;Metal;', ';Pop;']);
        expect(trail(tree, 'Nu Metal')).toBe('Metal > Alternative Metal > Nu Metal');
        expect(tree.find('Metal')?.paths.size).toBe(3);
        expect(tree.find('Alternative Metal')?.paths.size).toBe(3);
        expect(tree.mains.map((m) => m.name)).toEqual(['Metal', 'Pop']);
    });

    it('leaves out genres without songs, unless they hold several together', () => {
        expect(trail(treeOf([';Nu Metal;']), 'Nu Metal')).toBe('Metal > Nu Metal');
        const tree = treeOf([';Nu Metal;', ';Rap Metal;']);
        expect(trail(tree, 'Rap Metal')).toBe('Metal > Alternative Metal > Rap Metal');
    });

    it('puts "Alternative X" under X, and Alternative under Rock', () => {
        const tree = treeOf([
            ';Alternative;',
            ';Alternative Pop;',
            ';Alternative Metal;',
            ';Alternative Punk;',
            ';Alternative Polka;',
            ';Alt-Country;',
        ]);
        expect(trail(tree, 'Alternative Rock')).toBe('Rock > Alternative Rock');
        expect(trail(tree, 'Alternative Pop')).toBe('Pop > Alternative Pop');
        expect(trail(tree, 'Alternative Metal')).toBe('Metal > Alternative Metal');
        expect(trail(tree, 'Alternative Punk')).toBe('Punk & Hardcore > Alternative Punk');
        expect(trail(tree, 'Alternative Polka')).toMatch(/> Alternative Polka$/);
        expect(tree.find('Alternative Polka')?.up?.name).not.toBe(NOT_PLACED);
        expect(tree.find(NOT_PLACED)).toBeUndefined();
    });

    it('joins spellings, and splits several genres in one text', () => {
        const tree = treeOf([
            ';Rap;',
            ';Hip Hop;',
            ';HIP-HOP;',
            ';Drum & Bass;',
            ';Drum and Bass;',
            ';מזרחית;',
            ';Pop/Rock;',
            ';Pop, Dance;',
        ]);
        expect(tree.find('Hip-Hop')?.paths.size).toBe(3);
        expect(tree.find('Drum and Bass')?.paths.size).toBe(2);
        expect(trail(tree, 'Mizrahi')).toBe('Israeli > Mizrahi');
        expect(tree.genresOf('6').map((n) => n.name)).toEqual(['Pop Rock']);
        expect(tree.genresOf('7').map((n) => n.name)).toEqual(['Pop', 'Dance']);
        expect(tree.spellingsOf('Hip-Hop').sort()).toEqual(['HIP-HOP', 'Hip Hop', 'Rap']);
    });

    it('keeps what it cannot place together, after the main genres', () => {
        const tree = treeOf([';Music;', ';Music;', '', ';Ballad;', ';Ballad;;Pop;', ';Pop;']);
        expect(tree.mains.map((m) => m.name)).toEqual(['Pop', NOT_PLACED]);
        expect(trail(tree, 'Music')).toBe(`${NOT_PLACED} > Music`);
        expect(tree.find(NO_GENRE)?.paths.size).toBe(1);
        // "Ballad" says too little to be a genre, but its songs don't get lost.
        expect([...(tree.find('Ballad')?.paths ?? [])]).toEqual(['3']);
        expect(tree.toPlace.map((g) => g.name)).toEqual(['Music', 'Ballad']);
    });

    it('gives genres that are not on Rate Your Music a place', () => {
        const tree = treeOf([';Classic Rock;', ';Indie;', ';Eurovision;']);
        expect(trail(tree, 'Classic Rock')).toBe('Rock > Classic Rock');
        expect(trail(tree, 'Indie Rock')).toBe('Rock > Indie Rock');
        expect(tree.placedHere).toContainEqual({ name: 'Indie', songs: 1, main: 'Rock', joined: 'Indie Rock' });
    });

    it('moves genres with everything under them, and back', () => {
        const songs = [';EDM;', ';House;', ';Music;', ';Classic Rock;'];
        const before = treeOf(songs);
        const moved = before.withMove('EDM', 'Dance');
        const tree = treeOf(songs, moved);
        expect(trail(tree, 'House')).toBe('Dance > EDM > House');
        expect(tree.inTwoPlaces[0]).toMatchObject({ name: 'EDM', main: 'Dance', also: ['Electronic'] });
        expect(tree.withMove('EDM', 'Electronic')).toEqual({});

        const placed = treeOf(songs, before.withMove('Music', 'Pop'));
        expect(trail(placed, 'Music')).toBe('Pop > Music');
        expect(trail(treeOf(songs, placed.withMove('Music', '')), 'Music')).toBe(`${NOT_PLACED} > Music`);
        expect(trail(treeOf(songs, before.withMove('Classic Rock', '')), 'Classic Rock')).toBe(`${NOT_PLACED} > Classic Rock`);
        expect(trail(treeOf([';Indie;'], before.withMove('Indie', 'Pop')), 'Indie')).toBe('Pop > Indie');
    });

    it('is not confused by odd names', () => {
        const tree = treeOf([';constructor;', ';__proto__;', ';/;', ';%;'], { rock: 'Pop', edm: 'Nothing' });
        expect(tree.find(NOT_PLACED)?.paths.size).toBe(4);
        expect(trail(treeOf([';Rock;'], { rock: 'Pop' }), 'Rock')).toBe('Rock');
        expect(trail(treeOf([';EDM;'], { edm: 'Nothing' }), 'EDM')).toBe('Electronic > EDM');
    });

    it('knows where a song counts in the stats, also when it is gone from the library', () => {
        const tree = treeOf([';Nu Metal;', ';Alternative Metal;', ';Pop;']);
        expect(tree.countedIn(';Nu Metal;;Pop;')).toEqual(['Nu Metal', 'Alternative Metal', 'Metal', 'Pop']);
        expect(tree.firstPlace(';Nu Metal;;Pop;')).toEqual({ main: 'Metal', kind: 'Alternative Metal' });
        expect(tree.firstPlace(';Shoegaze;')).toEqual({ main: 'Rock', kind: 'Shoegaze' });
        expect(tree.firstPlace('')).toEqual({ main: NOT_PLACED, kind: NO_GENRE });
    });
});
