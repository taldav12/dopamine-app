import { planMarquee, readsRightToLeft } from './marquee';

describe('planMarquee', () => {
    it('leaves text that fits alone', () => {
        expect(planMarquee([100, 150], 150)).toEqual({ duration: 0, lines: [undefined, undefined] });
    });

    it('does nothing before the line has a width', () => {
        expect(planMarquee([100], 0).lines).toEqual([undefined]);
    });

    it('pauses 1.2 s, then moves 30px a second until the second copy is in place', () => {
        const plan = planMarquee([250], 150);
        expect(plan.duration).toBe(11200); // 1.2 s + (250 + 50) / 30
        expect(plan.lines[0]).toEqual({ gap: 50, distance: 300, from: 1200 / 11200, to: 1 });
    });

    it('moves two long lines at the same speed, in rounds that start together', () => {
        const [title, artist] = planMarquee([250, 190], 150).lines;
        expect(title?.to).toBe(1);
        expect(artist?.to).toBeCloseTo((1200 + 8000) / 11200);
        expect(artist?.from).toBe(title?.from);
    });

    it('moves only the line that is too long', () => {
        const plan = planMarquee([90, 190], 150);
        expect(plan.lines[0]).toBeUndefined();
        expect(plan.lines[1]?.to).toBe(1);
    });
});

describe('readsRightToLeft', () => {
    it('goes by the first letter', () => {
        expect(readsRightToLeft('לתת את הנשמה (Live)')).toBe(true);
        expect(readsRightToLeft('1. (שיר)')).toBe(true);
        expect(readsRightToLeft('Live - לתת')).toBe(false);
        expect(readsRightToLeft('1999')).toBe(false);
    });
});
