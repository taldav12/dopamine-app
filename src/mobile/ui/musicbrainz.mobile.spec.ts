import { chooseRelease, normalizeTitle, MbRecording } from './musicbrainz';

describe('MusicBrainz matching', () => {
    it('uses the release credit for a soundtrack', () => {
        const recs: MbRecording[] = [
            {
                score: 100,
                title: "I'm a Believer",
                'artist-credit': [{ name: 'Smash Mouth' }],
                tags: [{ name: 'pop rock', count: 3 }],
                releases: [
                    { title: 'Astro Lounge', status: 'Official', date: '1999-06-08' },
                    { title: 'Shrek', status: 'Official', date: '2001-05-15', 'artist-credit': [{ name: 'Various Artists' }] },
                ],
            },
        ];
        expect(chooseRelease(recs, 'Shrek')).toEqual({ albumArtist: 'Various Artists', year: 2001, genre: 'Pop Rock' });
    });

    it("falls back to the recording's artist when the release has no separate credit", () => {
        const recs: MbRecording[] = [{ score: 95, title: 'Low Tide', 'artist-credit': [{ name: 'The Harbors' }], releases: [{ title: 'Low Tide', date: '2004' }] }];
        expect(chooseRelease(recs, 'Low Tide')?.albumArtist).toBe('The Harbors');
    });

    it('joins multiple credited artists', () => {
        const recs: MbRecording[] = [
            { score: 100, title: 'x', releases: [{ title: 'Duets', 'artist-credit': [{ name: 'A', joinphrase: ' & ' }, { name: 'B' }] }] },
        ];
        expect(chooseRelease(recs, 'Duets')?.albumArtist).toBe('A & B');
    });

    it('finds nothing when no release title matches', () => {
        const recs: MbRecording[] = [{ score: 100, title: 'x', 'artist-credit': [{ name: 'A' }], releases: [{ title: 'Other' }] }];
        expect(chooseRelease(recs, 'Shrek')).toBeUndefined();
    });

    it('ignores weak matches', () => {
        const recs: MbRecording[] = [{ score: 40, title: 'x', 'artist-credit': [{ name: 'A' }], releases: [{ title: 'Shrek' }] }];
        expect(chooseRelease(recs, 'Shrek')).toBeUndefined();
    });

    it('matches titles loosely', () => {
        expect(normalizeTitle('Sundial (Deluxe Edition)')).toBe(normalizeTitle('sundial'));
        expect(normalizeTitle('Café Tacvba')).toBe('cafe tacvba');
    });
});
