import { genreIcon, genreIconStyle } from './genre-icons';

describe('genreIcon', () => {
    it('matches exact names and aliases', () => {
        expect(genreIcon('Pop').color).toBe('#E8417A');
        expect(genreIcon('  HIP HOP ').color).toBe(genreIcon('Rap').color);
        expect(genreIcon('R&B').color).toBe('#9D174D');
    });

    it('matches a genre word inside a longer name', () => {
        expect(genreIcon('Progressive Metal').color).toBe(genreIcon('Metal').color);
        expect(genreIcon('Melodic Punk').color).toBe(genreIcon('Rock').color);
    });

    it('falls back to a note with a stable colour', () => {
        const a = genreIcon('Zydeco');
        expect(a.svg).toContain('M9 18V6');
        expect(genreIcon('Zydeco').color).toBe(a.color);
        expect(genreIcon('').svg).toBe(a.svg);
    });

    it('builds a background style', () => {
        const style = genreIconStyle('Classical');
        expect(style['background-image']).toContain('data:image/svg+xml');
        expect(style['background-image']).toContain('#92400E');
    });

    it('uses the picture for genres that have one', () => {
        expect(genreIcon('Rock').image).toBe('assets/images/genres/rock.jpg');
        expect(genreIcon('EDM').image).toBe('assets/images/genres/edm.jpg');
        expect(genreIcon('Hip Hop').image).toBe('assets/images/genres/hip-hop.jpg');
        expect(genreIcon('R&B').image).toBe('assets/images/genres/rnb.jpg');
        expect(genreIcon('World').image).toBe('assets/images/genres/world.jpg');
        expect(genreIcon('Soundtrack').image).toBe('assets/images/genres/soundtrack.jpg');
        expect(genreIcon('Soul').image).toBeUndefined();
        const style = genreIconStyle('Metal');
        expect(style['background-image']).toContain('assets/images/genres/metal.jpg');
        expect(style['background-size']).toBe('cover, 100% 100%');
    });

    it('gives Israeli music its own picture, in English or Hebrew', () => {
        const israeli = genreIcon('Israeli');
        expect(israeli.image).toBe('assets/images/genres/israeli.jpg');
        for (const name of ['Israeli Pop', 'Israeli Rock', 'Israeli Hip Hop', 'Hebrew', 'Mizrahi', 'ישראלי', 'מוזיקה ישראלית', 'מזרחית']) {
            expect(genreIcon(name)).toBe(israeli);
        }
    });

    it('gives comedy its own picture', () => {
        const comedy = genreIcon('Comedy');
        expect(comedy.image).toBe('assets/images/genres/comedy.jpg');
        for (const name of ['Stand-Up Comedy', 'Standup', 'Humor', 'Humour', 'Parody', 'Comedy Rock', 'סטנדאפ']) {
            expect(genreIcon(name)).toBe(comedy);
        }
    });

    it('gives Christmas its own picture', () => {
        const christmas = genreIcon('Christmas');
        expect(christmas.image).toBe('assets/images/genres/christmas.jpg');
        for (const name of ['Xmas', 'Holiday', 'Christmas Pop', 'Christmas Carols', 'כריסמס']) {
            expect(genreIcon(name)).toBe(christmas);
        }
    });

    it('gives Adult Contemporary its own picture', () => {
        const adult = genreIcon('Adult Contemporary');
        expect(adult.image).toBe('assets/images/genres/adult-contemporary.jpg');
        for (const name of ['AC', 'Hot AC', 'Adult Contemporary Pop', 'Easy Listening']) {
            expect(genreIcon(name)).toBe(adult);
        }
        expect(genreIcon('Contemporary R&B')).toBe(genreIcon('R&B'));
    });

    it('gives Eurovision its own picture', () => {
        const eurovision = genreIcon('Eurovision');
        expect(eurovision.image).toBe('assets/images/genres/eurovision.jpg');
        for (const name of ['Eurovision Song Contest', 'Eurovision 2026', 'Eurovision Pop', 'אירוויזיון']) {
            expect(genreIcon(name)).toBe(eurovision);
        }
    });

    it('gives Dance, Reggae, Folk, Singer-Songwriter and Psychedelia their own pictures', () => {
        expect(genreIcon('Reggae').image).toBe('assets/images/genres/reggae.jpg');
        expect(genreIcon('Dance').image).toBe('assets/images/genres/dance.jpg');
        expect(genreIcon('Folk').image).toBe('assets/images/genres/folk.jpg');
        expect(genreIcon('Psychedelia').image).toBe('assets/images/genres/psychedelia.jpg');
        expect(genreIcon('Psychedelic Rock')).toBe(genreIcon('Psychedelia'));
        const songwriter = genreIcon('Singer-Songwriter');
        expect(songwriter.image).toBe('assets/images/genres/singer-songwriter.jpg');
        for (const name of ['Singer/Songwriter', 'Singer Songwriter', 'Singer - Songwriter']) {
            expect(genreIcon(name)).toBe(songwriter);
        }
    });

    it('shows house and big room as electronic', () => {
        for (const name of ['House', 'Deep House', 'Tech House', 'Progressive House', 'Funky House', 'Big Room', 'Big Room House']) {
            expect(genreIcon(name)).toBe(genreIcon('EDM'));
        }
        expect(genreIcon('Dance')).not.toBe(genreIcon('EDM'));
    });

    it('shows reggaeton as latin, not reggae', () => {
        expect(genreIcon('Reggaeton')).toBe(genreIcon('Latin'));
        expect(genreIcon('Reggaetón')).toBe(genreIcon('Latin'));
        expect(genreIcon('Reggae')).not.toBe(genreIcon('Latin'));
    });

    it('shares one picture between close genres', () => {
        expect(genreIcon('Gangsta Rap')).toBe(genreIcon('Hip Hop'));
        expect(genreIcon('Pop Punk')).toBe(genreIcon('Rock'));
        expect(genreIcon('Funk')).toBe(genreIcon('R&B'));
        expect(genreIcon('Indie Rock')).toBe(genreIcon('Alternative'));
    });
});
