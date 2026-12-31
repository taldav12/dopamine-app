import { readFileSync } from 'fs';
import { join } from 'path';
import { IsraelCharts, israelArtists, israelPageUrl, israelSong, israelSongs, israelYears, nearestYear, parseIsraelYear } from './israel-charts';
import { findOwned, libraryIndex, markOwned } from './trending';

const NAMES = { 'ליידי גאגא': 'Lady Gaga', 'ברונו מארס': 'Bruno Mars', 'רוזה (זמרת)': 'ROSÉ', 'נועה קירל': 'Noa Kirel' };
const rows = (n: number): string => Array.from({ length: n }, (_, i) => `# "שיר ${i + 1}" – זמר`).join('\n');

describe('israel yearly charts', () => {
    const bundled = JSON.parse(readFileSync(join(__dirname, '../../assets/charts/israel.json'), 'utf8')) as IsraelCharts;

    it('comes with every year, each one a clean list', () => {
        expect(israelYears(bundled.he)[0]).toBe(2026);
        expect(israelYears(bundled.he)).toHaveLength(2026 - 1969 + 1);
        expect(israelYears(bundled.in)).toHaveLength(2025 - 1962 + 1);
        for (const charts of [bundled.he, bundled.in]) {
            for (const [station, songs] of Object.values(charts)) {
                expect(station).toBeTruthy();
                expect(songs.length).toBeGreaterThanOrEqual(15);
                for (const [title, artist] of songs) {
                    expect(title.trim()).toBeTruthy();
                    expect(artist.trim()).toBeTruthy();
                    expect(title + artist).not.toMatch(/[[\]{}|<>\u0001-\u001f]/);
                }
            }
        }
    });

    it('goes to the nearest year when a kind has no chart for the picked one', () => {
        expect(nearestYear([2025, 2024, 1962], 2026)).toBe(2025);
        expect(nearestYear([2026, 1970, 1969], 1963)).toBe(1969);
        expect(nearestYear([2026, 2025], 0)).toBe(2026);
        expect(nearestYear([], 2020)).toBe(0);
    });

    it('gives international artists their own names', () => {
        expect(israelArtists('[[ליידי גאגא]] ו[[ברונו מארס]]', 'in', NAMES).artist).toBe('Lady Gaga & Bruno Mars');
        expect(israelArtists('[[רוזה (זמרת)|רוזה]] ביחד עם [[ברונו מארס]]', 'in', NAMES).artist).toBe('ROSÉ feat. Bruno Mars');
        expect(israelArtists('[[Imagine Dragons|אימג\'ין דראגונז]]', 'in', NAMES).artist).toBe('Imagine Dragons');
    });

    it('keeps Hebrew artists as written, with the English spelling beside them', () => {
        expect(israelSong('"[[פאם פאם]]"', '[[נועה קירל]] ([[רון ביטון]] ונועה קירל)', 'he', NAMES)).toEqual(['פאם פאם', 'נועה קירל', 'Noa Kirel']);
    });

    it('finds a song the library has under the English spelling', () => {
        const songs = israelSongs(['Galgalatz', [['פאם פאם', 'נועה קירל', 'Noa Kirel']]]);
        const track = { title: 'פאם פאם', artists: ['Noa Kirel'] };
        expect(markOwned(songs, libraryIndex([track]))[0].owned).toBe(true);
        expect(findOwned(songs[0], [track])).toBe(track);
    });

    it('reads a new year from the wiki text', () => {
        const wiki = `== תשפ"ז – 2027 ==\n=== [[גלגלצ]] ===\n{{טורים\n| תוכן = # "[[יהלומים – Bling Bling]]" – [[נועה קירל]]\n${rows(20)}\n}}\n=== [[רשת ג]] ===\n# "אחר" – אחר`;
        const year = parseIsraelYear(wiki, 'he', 2027, NAMES);
        expect(year?.[0]).toBe('Galgalatz');
        expect(year?.[1]).toHaveLength(21);
        expect(year?.[1][0]).toEqual(['יהלומים – Bling Bling', 'נועה קירל', 'Noa Kirel']);
        expect(parseIsraelYear(wiki, 'he', 2028, NAMES)).toBeUndefined();
    });

    it('waits for a list that is still being written, and copes with a missing dash', () => {
        expect(parseIsraelYear(`=== 2026 ===\n${rows(5)}`, 'in', 2026, NAMES)).toBeUndefined();
        const year = parseIsraelYear(`=== 2026 ===\n# "[[apt.]]" [[רוזה (זמרת)|רוזה]] ו[[ברונו מארס]]\n${rows(20)}`, 'in', 2026, NAMES);
        expect(year?.[1][0]).toEqual(['apt.', 'ROSÉ & Bruno Mars']);
    });

    it('asks for the page of the newest years', () => {
        expect(israelPageUrl('in')).toMatch(/^https:\/\/he\.wikipedia\.org\/wiki\/%D7.*\?action=raw$/);
    });
});
