/**
 * Lyrics files (.lrc): lines that start with the time they're sung, like "[01:23.45] text".
 * A line can carry several times (a chorus), "[offset:+250]" moves every line (in ms, plus
 * means sooner), and "enhanced" files time single words with <01:23.45>, which are dropped.
 * Tags such as [ar:Artist] or [ti:Title] are skipped. A file without any times gives plain lines.
 */

export interface LyricLine {
    /** Seconds into the song (0 for plain lyrics). */
    time: number;
    text: string;
}

export interface ParsedLyrics {
    synced: boolean;
    lines: LyricLine[];
}

const leadingStamps: RegExp = /^(\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\])+/;
const stamp: RegExp = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const wordStamp: RegExp = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
// ID tags such as [ar:Artist]; a section label like [Chorus] in plain lyrics stays.
const tagLine: RegExp = /^\s*\[(?:ar|al|ti|au|by|re|ve|tool|length|lang|la|#)\s*:[^\]]*\]\s*$/i;
const offsetTag: RegExp = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/i;

function seconds(m: string, s: string, fraction: string | undefined): number {
    const f: number = fraction ? parseInt(fraction, 10) / Math.pow(10, fraction.length) : 0;
    return parseInt(m, 10) * 60 + parseInt(s, 10) + f;
}

export function parseLrc(text: string): ParsedLyrics {
    const rows: string[] = text.replace(/^﻿/, '').split(/\r\n|\r|\n/);
    let offset: number = 0;
    const timed: Array<LyricLine & { order: number }> = [];
    const plain: string[] = [];

    for (const row of rows) {
        const o = offsetTag.exec(row);
        if (o) {
            offset = parseInt(o[1], 10) / 1000;
            continue;
        }
        const stamps = leadingStamps.exec(row);
        if (stamps) {
            const words: string = row.substring(stamps[0].length).replace(wordStamp, '').trim();
            for (const m of stamps[0].matchAll(stamp)) {
                timed.push({ time: seconds(m[1], m[2], m[3]), text: words, order: timed.length });
            }
            continue;
        }
        if (tagLine.test(row)) {
            continue;
        }
        plain.push(row.replace(wordStamp, '').trim());
    }

    if (timed.length === 0) {
        while (plain.length > 0 && plain[0] === '') plain.shift();
        while (plain.length > 0 && plain[plain.length - 1] === '') plain.pop();
        return { synced: false, lines: plain.map((t) => ({ time: 0, text: t })) };
    }

    timed.sort((a, b) => a.time - b.time || a.order - b.order);
    // Empty lines before the first words and at the very end carry nothing to show.
    while (timed.length > 0 && timed[timed.length - 1].text === '') timed.pop();
    const firstWords: number = timed.findIndex((l) => l.text !== '');
    const lines: LyricLine[] = timed.slice(Math.max(0, firstWords)).map((l) => ({ time: Math.max(0, l.time - offset), text: l.text }));

    return { synced: lines.length > 0, lines };
}

/** The line being sung at `seconds`: the last one that has started (-1 before the first). */
export function lineIndexAt(lines: LyricLine[], seconds: number): number {
    let lo: number = 0;
    let hi: number = lines.length - 1;
    let found: number = -1;
    while (lo <= hi) {
        const mid: number = (lo + hi) >> 1;
        if (lines[mid].time <= seconds) {
            found = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return found;
}
