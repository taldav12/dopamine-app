import { lyricsRank, matchIn, plain, searchable } from './lyrics-search';

// All lyrics in these tests are made up.
const train = searchable(['We hung the paper lanterns low', '', 'And waited for the morning train', "Don't go, the café said"]);
const hebrew = searchable(['השארתי לך חלון פתוח', 'וְהָרוּחַ נכנסה במקומך', 'ואת רקדת עם הרוח']);
const find = (l: typeof train, q: string): string | undefined => {
    const m = matchIn(l, plain(q));
    return m && `${m.before}[${m.hit}]${m.after}`;
};

describe('lyrics search', () => {
    it('ignores case, accents and punctuation', () => {
        expect(find(train, 'PAPER lanterns')).toBe('We hung the [paper lanterns] low');
        expect(find(train, 'dont go the cafe')).toBe("[Don't go, the café] said");
    });

    it('finds words that run on into the next line', () => {
        expect(find(train, 'lanterns low and waited')).toBe('We hung the paper [lanterns low / And waited] for the morning train');
    });

    it('cuts a long beginning so the words are in sight', () => {
        expect(find(train, 'train')).toBe('… for the morning [train]');
    });

    it('finds Hebrew without vowel points, also behind a prefix, but whole words first', () => {
        expect(find(hebrew, 'נכנסה')).toBe('וְהָרוּחַ [נכנסה] במקומך');
        expect(find(hebrew, 'הרוח')).toBe('ואת רקדת עם [הרוח]');
        expect(find(searchable(['וְהָרוּחַ נכנסה']), 'הרוח')).toBe('וְ[הָרוּחַ] נכנסה');
    });

    it('ranks the start of a word above the inside of one', () => {
        expect(lyricsRank(train, 'morn')).toBe(1);
        expect(lyricsRank(train, 'orning')).toBe(3);
        expect(lyricsRank(train, 'evening')).toBeUndefined();
        expect(find(train, 'evening')).toBeUndefined();
    });
});
