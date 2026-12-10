import { lineIndexAt, parseLrc } from './lrc';

describe('parseLrc', () => {
    it('reads timed lines in order, skipping tags', () => {
        const p = parseLrc('﻿[ar:Someone]\r\n[ti:A song]\r\n[00:12.50]First line\r\n[00:15.2]Second line\r\n[01:02.345] Third line ');
        expect(p.synced).toBe(true);
        expect(p.lines).toEqual([
            { time: 12.5, text: 'First line' },
            { time: 15.2, text: 'Second line' },
            { time: 62.345, text: 'Third line' },
        ]);
    });

    it('repeats a line that carries several times, sorted by time', () => {
        const p = parseLrc('[00:10.00]Verse\n[00:05.00][00:20.00]Chorus\n[00:30]Outro');
        expect(p.lines.map((l) => `${l.time} ${l.text}`)).toEqual(['5 Chorus', '10 Verse', '20 Chorus', '30 Outro']);
    });

    it('applies the offset (plus means sooner)', () => {
        expect(parseLrc('[offset:+500]\n[00:10.00]A').lines[0].time).toBeCloseTo(9.5);
        expect(parseLrc('[offset:-250]\n[00:10.00]A').lines[0].time).toBeCloseTo(10.25);
        expect(parseLrc('[offset:+5000]\n[00:01.00]A').lines[0].time).toBe(0);
    });

    it('drops word timings and keeps instrumental gaps', () => {
        const p = parseLrc('[00:00.00]\n[00:01.00]<00:01.00>Hello <00:01.50>world\n[00:04.00]\n[00:09.00]Back\n[00:12.00]');
        expect(p.lines).toEqual([
            { time: 1, text: 'Hello world' },
            { time: 4, text: '' },
            { time: 9, text: 'Back' },
        ]);
    });

    it('gives plain lines for a file without times', () => {
        const p = parseLrc('\n[ar:X]\nJust words\n\nMore words\n\n');
        expect(p.synced).toBe(false);
        expect(p.lines.map((l) => l.text)).toEqual(['Just words', '', 'More words']);
    });

    it('gives nothing for an empty file', () => {
        expect(parseLrc('')).toEqual({ synced: false, lines: [] });
        expect(parseLrc('[00:01.00]\n[00:02.00]').lines).toEqual([]);
    });
});

describe('lineIndexAt', () => {
    const lines = [
        { time: 5, text: 'a' },
        { time: 10, text: 'b' },
        { time: 10, text: 'c' },
        { time: 20, text: 'd' },
    ];
    it('finds the line that has started last', () => {
        expect(lineIndexAt(lines, 0)).toBe(-1);
        expect(lineIndexAt(lines, 5)).toBe(0);
        expect(lineIndexAt(lines, 9.99)).toBe(0);
        expect(lineIndexAt(lines, 10)).toBe(2);
        expect(lineIndexAt(lines, 100)).toBe(3);
        expect(lineIndexAt([], 3)).toBe(-1);
    });
});

describe('parseLrc on plain lyrics', () => {
    it('keeps section labels', () => {
        expect(parseLrc('[Chorus]\nLa la\n[ti:Song]').lines.map((l) => l.text)).toEqual(['[Chorus]', 'La la']);
    });
});
