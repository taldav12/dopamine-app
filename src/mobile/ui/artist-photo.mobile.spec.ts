jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));
jest.mock('../../app/data/database-factory', () => ({ DatabaseFactory: class {} }));

import { choosePhoto, lookupNames } from './artist-photo.service';

describe('artist photos', () => {
    it('tries the full name, then the first credited artist', () => {
        expect(lookupNames('Tyler, The Creator')).toEqual(['Tyler, The Creator', 'Tyler']);
        expect(lookupNames('Ara Okafor')).toEqual(['Ara Okafor']);
    });

    it('only takes a real photo of an artist with the same name', () => {
        const results = [
            { name: 'Smash Mouth Tribute', picture_xl: 'https://img/tribute.jpg' },
            { name: 'Smash Mouth', picture_xl: 'https://cdn/images/artist//1000x1000.jpg' },
            { name: 'smash mouth', picture_xl: 'https://cdn/images/artist/abc/1000x1000.jpg' },
        ];
        expect(choosePhoto('Smash Mouth', results)).toBe('https://cdn/images/artist/abc/1000x1000.jpg');
        expect(choosePhoto('Beyoncé', [{ name: 'Beyonce', picture_big: 'https://cdn/images/artist/b/500.jpg' }])).toBe(
            'https://cdn/images/artist/b/500.jpg',
        );
        expect(choosePhoto('Nobody', results)).toBe('');
    });
});
