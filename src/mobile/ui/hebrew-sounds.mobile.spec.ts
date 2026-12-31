import { soundQuery, soundScore } from './hebrew-sounds';
import { searchItems, searchText } from './library-search';

const fits = (typed: string, ...names: string[]): boolean => {
    const query = soundQuery(searchText(typed));
    return query !== undefined && soundScore(names.map(searchText), query) !== undefined;
};

describe('Hebrew by sound', () => {
    it.each([
        ['shemesh', 'שמש'],
        ['shamesh', 'שמש'],
        ['shalom', 'שלום'],
        ['layla', 'לילה'],
        ['laila', 'לילה'],
        ['leila', 'לילה'],
        ['shir', 'שיר'],
        ['ahava', 'אהבה'],
        ['yerushalayim', 'ירושלים'],
        ['yerushalaim', 'ירושלים'],
        ['tel aviv', 'תל אביב'],
        ['chaim', 'חיים'],
        ['haim', 'חיים'],
        ['boker tov', 'בוקר טוב'],
        ['eretz', 'ארץ'],
        ['erets', 'ארץ'],
        ['ruach', 'רוח'],
        ['ani', 'אני'],
        ['hu', 'הוא'],
        ['lo', 'לא'],
        ['yom', 'יום'],
        ['mitzvah', 'מצווה'],
    ])('%s finds %s', (typed, name) => expect(fits(typed, name)).toBe(true));

    it.each([
        ['omer adam', 'עומר אדם'],
        ['eyal golan', 'אייל גולן'],
        ['noa kirel', 'נועה קירל'],
        ['eden hason', 'עדן חסון'],
        ['eden hasson', 'עדן חסון'],
        ['ben el tavori', 'בן אל תבורי'],
        ['static', 'סטטיק ובן אל תבורי'],
        ['arik einstein', 'אריק איינשטיין'],
        ['shlomo artzi', 'שלמה ארצי'],
        ['zohar argov', 'זוהר ארגוב'],
        ['hadag nahash', 'הדג נחש'],
        ['kaveret', 'כוורת'],
        ['mashina', 'משינה'],
        ['ehud banai', 'אהוד בנאי'],
        ['eviatar banai', 'אביתר בנאי'],
        ['idan raichel', 'עידן רייכל'],
        ['berry sakharof', 'ברי סחרוף'],
        ['sarit hadad', 'שרית חדד'],
        ['ishay ribo', 'ישי ריבו'],
        ['osher cohen', 'אושר כהן'],
        ['itay levi', 'איתי לוי'],
        ['itay levy', 'איתי לוי'],
        ['moshe peretz', 'משה פרץ'],
        ['ofra haza', 'עפרה חזה'],
        ['yehudit ravitz', 'יהודית רביץ'],
        ['yehoram gaon', 'יהורם גאון'],
        ['harel skaat', 'הראל סקעת'],
        ['ninet tayeb', 'נינט טייב'],
        ['dudu tassa', 'דודו טסה'],
        ['agam buhbut', 'אגם בוחבוט'],
        ['anna zak', 'אנה זק'],
        ['ravid plotnik', 'רביד פלוטניק'],
        ['matti caspi', 'מתי כספי'],
        ['yoni rechter', 'יוני רכטר'],
        ['naomi shemer', 'נעמי שמר'],
        ['achinoam nini', 'אחינועם ניני'],
        ['teapacks', 'טיפקס'],
        ['yaakov shwekey', 'יעקב שוואקי'],
        ['hanan ben ari', 'חנן בן ארי'],
        ['svika pick', 'צביקה פיק'],
        ['tzvika pick', 'צביקה פיק'],
        ['yuval dayan', 'יובל דיין'],
        ['jasmin moallem', 'יסמין מועלם'],
        ['chava alberstein', 'חוה אלברשטיין'],
        ['rami kleinstein', 'רמי קליינשטיין'],
        ['miri mesika', 'מירי מסיקה'],
        ['izhar cohen', 'יזהר כהן'],
        ['pablo rosenberg', 'פבלו רוזנברג'],
        ['hana laszlo', 'חנה לסלאו'],
        ['guy mazig', 'גיא מזיג'],
        ['rita', 'ריטה'],
        ['tuna', 'טונה'],
        ['david broza', 'דויד ברוזה'],
        ['yitzhak klepter', 'יצחק קלפטר'],
    ])('%s finds %s', (typed, name) => expect(fits(typed, name)).toBe(true));

    it('finds a word with something attached in front, and a word that is half typed', () => {
        expect(fits('shemesh', 'השמש')).toBe(true);
        expect(fits('ha shemesh', 'השמש')).toBe(true);
        expect(fits('ata ve ani', 'אתה ואני')).toBe(true);
        expect(fits('yerush', 'ירושלים של זהב')).toBe(true);
        expect(fits('omer ad', 'עומר אדם')).toBe(true);
    });

    it('takes short words only whole', () => {
        expect(fits('noa', 'נועה')).toBe(true);
        expect(fits('noa', 'נגמר')).toBe(false);
        expect(fits('to', 'תודה')).toBe(false);
        expect(fits('or', 'אור')).toBe(true);
        expect(fits('or', 'אור ירח')).toBe(false);
        expect(fits('yom', 'היום')).toBe(true);
        expect(fits('bad', 'לא לבד')).toBe(false);
        expect(fits('shir', 'שיר')).toBe(true);
        expect(fits('shir', 'שירן')).toBe(false);
    });

    it('does not translate, and leaves other words alone', () => {
        expect(fits('sun', 'שמש')).toBe(false);
        expect(fits('shemesh', 'ירח')).toBe(false);
        expect(fits('shemesh', 'Sunshine')).toBe(false);
        expect(soundQuery('שמש')).toBeUndefined();
        expect(soundQuery('1999')).toBeUndefined();
    });

    it('finds words spread over the song and the artist, whichever letters each is in', () => {
        expect(fits('omer shemesh', 'שמש', 'עומר אדם')).toBe(true);
        expect(fits('shemesh omer', 'שמש', 'Omer Adam')).toBe(true);
        expect(fits('omer yareach', 'שמש', 'עומר אדם')).toBe(false);
    });

    it('puts what was really typed first, then the closest sound', () => {
        const songs = [['אור השמש'], ['שמש בלילה'], ['יש שמש'], ['שמש'], ['my shemesh']];
        expect(searchItems(songs, (s) => s, 'shemesh').map((s) => s[0])).toEqual(['my shemesh', 'שמש', 'שמש בלילה', 'יש שמש', 'אור השמש']);
    });
});
