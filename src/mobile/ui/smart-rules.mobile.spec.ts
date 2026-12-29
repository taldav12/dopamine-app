import { SmartPlaylistDefinition, SmartPlaylistParser } from '../../app/services/playlist/smart-playlist-parser';
import { canSaveDraft, draftFrom, newDraft, ratingLabel, smartPlaylistXml, tapStar, withField } from './smart-rules';

jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));

function read(xml: string): SmartPlaylistDefinition {
    return new SmartPlaylistParser({ getFileContentAsString: () => xml } as never).parse('x.dspl');
}

describe('smart playlist rules', () => {
    it('reads back what it wrote', () => {
        const draft = {
            matchAny: true,
            limited: true,
            limitValue: '90',
            limitUnit: 'minutes',
            rules: [
                { field: 'artist', operator: 'contains', value: `Simon & "Garfunkel" <'60s>` },
                { field: 'rating', operator: 'greaterthan', value: '7' },
                { field: 'love', operator: 'is', value: '-1' },
                { field: 'playcount', operator: 'is', value: '0' },
            ],
        };
        const xml = smartPlaylistXml('שנות ה2000 & more', draft);
        expect(read(xml).name).toBe('שנות ה2000 & more');
        expect(draftFrom(read(xml))).toEqual(draft);
    });

    it('keeps whether a genre comes with everything under it', () => {
        const rules = [
            { field: 'genre', operator: 'is', value: 'R&B, Soul & Funk', under: 'yes' as const },
            { field: 'genre', operator: 'isnot', value: 'House', under: 'no' as const },
        ];
        expect(draftFrom(read(smartPlaylistXml('a', { ...newDraft(), rules }))).rules).toEqual(rules);
        const typed = smartPlaylistXml('a', { ...newDraft(), rules: [{ field: 'genre', operator: 'contains', value: 'x', under: 'yes' }] });
        expect(typed).not.toContain('under');
    });

    it('leaves the limit out when it is off', () => {
        const xml = smartPlaylistXml('a', newDraft());
        expect(xml).not.toContain('<limit');
        expect(draftFrom(read(xml)).limited).toBe(false);
    });

    it('leaves out rules it does not know, and starts with one rule', () => {
        const definition = { name: 'a', match: 'all' as const, limitType: undefined, limitValue: undefined };
        const known = { field: 'genre', operator: 'is', value: 'Rock' };
        expect(draftFrom({ ...definition, rules: [{ field: 'mood', operator: 'is', value: 'x' }, known] }).rules).toEqual([known]);
        expect(draftFrom({ ...definition, rules: [] }).rules).toEqual(newDraft().rules);
    });

    it('can be saved once every rule and the limit are filled in', () => {
        const draft = newDraft();
        expect(canSaveDraft(draft)).toBe(false);
        draft.rules[0].value = 'Queen';
        expect(canSaveDraft(draft)).toBe(true);
        draft.limited = true;
        draft.limitValue = '0';
        expect(canSaveDraft(draft)).toBe(false);
        draft.limitValue = '5';
        draft.rules.push({ field: 'year', operator: 'is', value: 'abc' });
        expect(canSaveDraft(draft)).toBe(false);
    });

    it('keeps the value and comparison when the new field takes them', () => {
        const rule = { field: 'artist', operator: 'contains', value: 'Queen' };
        expect(withField(rule, 'albumartist')).toEqual({ ...rule, field: 'albumartist' });
        expect(withField(rule, 'year')).toEqual({ field: 'year', operator: 'is', value: '' });
    });

    it('goes from a full star to half to none', () => {
        expect(tapStar('', 3)).toBe('6');
        expect(tapStar('6', 3)).toBe('5');
        expect(tapStar('5', 3)).toBe('0');
        expect(tapStar('5', 4)).toBe('8');
        expect(['', '0', '5', '6'].map(ratingLabel)).toEqual(['', 'Not rated', '2.5', '3']);
    });
});
