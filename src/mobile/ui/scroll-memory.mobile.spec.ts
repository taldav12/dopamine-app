import { ScrollMemory } from './scroll-memory';

describe('ScrollMemory', () => {
    it('starts at the top and remembers each list on its own', () => {
        const memory = new ScrollMemory();
        memory.save('library/artists', 1200);
        expect(memory.get('library/artists')).toBe(1200);
        expect(memory.get('library/albums')).toBe(0);
    });

    it('goes back to the top when the list was scrolled there', () => {
        const memory = new ScrollMemory();
        memory.save('library/artists', 1200);
        memory.save('library/artists', 0);
        expect(memory.get('library/artists')).toBe(0);
    });

    it('forgets a page with everything in it, and nothing else', () => {
        const memory = new ScrollMemory();
        memory.save('library#1', 10);
        memory.save('library#1/songs', 20);
        memory.save('library#10', 30);
        memory.save('library/artists', 40);
        memory.forget('library#1');
        expect(memory.get('library#1')).toBe(0);
        expect(memory.get('library#1/songs')).toBe(0);
        expect(memory.get('library#10')).toBe(30);
        expect(memory.get('library/artists')).toBe(40);
    });
});
