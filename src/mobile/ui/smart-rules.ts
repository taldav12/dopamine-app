import { SmartPlaylistDefinition } from '../../app/services/playlist/smart-playlist-parser';

/** What a rule's value is picked with. */
export type RuleInput = 'text' | 'number' | 'stars' | 'love';

export interface Option {
    /** The name in the playlist file. */
    id: string;
    label: string;
}
export interface RuleField extends Option {
    input: RuleInput;
}
export interface SmartRule {
    field: string;
    operator: string;
    value: string;
    /** Genre picked from the tree: with every genre under it ('yes'), or just that one ('no'). */
    under?: 'yes' | 'no';
}
export interface SmartPlaylistDraft {
    matchAny: boolean;
    limited: boolean;
    limitValue: string;
    limitUnit: string;
    rules: SmartRule[];
}

export const RULE_FIELDS: RuleField[] = [
    { id: 'artist', label: 'Artist', input: 'text' },
    { id: 'albumartist', label: 'Album artist', input: 'text' },
    { id: 'genre', label: 'Genre', input: 'text' },
    { id: 'title', label: 'Title', input: 'text' },
    { id: 'albumtitle', label: 'Album title', input: 'text' },
    { id: 'bitrate', label: 'Bitrate', input: 'number' },
    { id: 'tracknumber', label: 'Track number', input: 'number' },
    { id: 'trackcount', label: 'Track count', input: 'number' },
    { id: 'discnumber', label: 'Disc number', input: 'number' },
    { id: 'disccount', label: 'Disc count', input: 'number' },
    { id: 'year', label: 'Year', input: 'number' },
    { id: 'bpm', label: 'BPM', input: 'number' },
    { id: 'rating', label: 'Rating', input: 'stars' },
    { id: 'love', label: 'Love', input: 'love' },
    { id: 'playcount', label: 'Plays', input: 'number' },
    { id: 'skipcount', label: 'Skips', input: 'number' },
];

const IS: Option = { id: 'is', label: 'is' };
const IS_NOT: Option = { id: 'isnot', label: 'is not' };
const TEXT_OPERATORS: Option[] = [IS, IS_NOT, { id: 'contains', label: 'contains' }, { id: 'doesnotcontain', label: 'does not contain' }];
const NUMBER_OPERATORS: Option[] = [IS, IS_NOT, { id: 'greaterthan', label: 'greater than' }, { id: 'lessthan', label: 'less than' }];

export const LIMIT_UNITS: Option[] = [
    { id: 'songs', label: 'Songs' },
    { id: 'minutes', label: 'Minutes' },
    { id: 'MB', label: 'Megabytes' },
    { id: 'GB', label: 'Gigabytes' },
];

/** Loved songs are saved as 1, disliked ones as -1. */
export const LOVE_VALUES: Option[] = [
    { id: '1', label: 'Loved' },
    { id: '-1', label: 'Disliked' },
    { id: '0', label: 'Neither' },
];

export function fieldOf(rule: SmartRule): RuleField {
    return RULE_FIELDS.find((f) => f.id === rule.field) ?? RULE_FIELDS[0];
}

/** "Genre is" and "is not" are picked from the tree; "contains" is typed. */
export function picksGenre(rule: SmartRule): boolean {
    return rule.field === 'genre' && (rule.operator === 'is' || rule.operator === 'isnot');
}

export function operatorsFor(input: RuleInput): Option[] {
    if (input === 'text') return TEXT_OPERATORS;
    return input === 'love' ? [IS, IS_NOT] : NUMBER_OPERATORS;
}

export function newRule(): SmartRule {
    return { field: 'artist', operator: 'is', value: '' };
}

export function newDraft(): SmartPlaylistDraft {
    return { matchAny: false, limited: false, limitValue: '25', limitUnit: 'songs', rules: [newRule()] };
}

/** The rule looking at another field. The value stays when it still makes sense there. */
export function withField(rule: SmartRule, field: string): SmartRule {
    const before = fieldOf(rule).input;
    const now = fieldOf({ ...rule, field }).input;
    const operator = operatorsFor(now).some((o) => o.id === rule.operator) ? rule.operator : 'is';
    return { field, operator, value: before === now ? rule.value : '' };
}

export function isRuleComplete(rule: SmartRule): boolean {
    const value = rule.value.trim();
    return fieldOf(rule).input === 'number' ? /^\d+$/.test(value) : value.length > 0;
}

export function canSaveDraft(draft: SmartPlaylistDraft): boolean {
    return draft.rules.length > 0 && draft.rules.every(isRuleComplete) && (!draft.limited || Number(draft.limitValue) > 0);
}

/**
 * A rating is saved as 0 to 10, two for each star. Tapping the star that's already picked takes
 * half of it off, and tapping it once more clears the rating.
 */
export function tapStar(value: string, star: number): string {
    if (value === String(star * 2)) return String(star * 2 - 1);
    if (value === String(star * 2 - 1)) return '0';
    return String(star * 2);
}

export function ratingLabel(value: string): string {
    if (value === '') return '';
    const stars = Number(value) / 2;
    return stars === 0 ? 'Not rated' : String(stars);
}

/** The saved rules, ready to change. Rules this app doesn't know are left out, as when it plays them. */
export function draftFrom(definition: SmartPlaylistDefinition): SmartPlaylistDraft {
    const draft = newDraft();
    draft.matchAny = definition.match === 'any';
    if (definition.limitType != undefined && definition.limitValue != undefined) {
        draft.limited = true;
        draft.limitValue = String(definition.limitValue);
        draft.limitUnit = LIMIT_UNITS.find((u) => u.id === definition.limitType)?.id ?? 'songs';
    }
    const rules = definition.rules.filter((r) => {
        const field = RULE_FIELDS.find((f) => f.id === r.field);
        return field != undefined && operatorsFor(field.input).some((o) => o.id === r.operator);
    });
    if (rules.length > 0) draft.rules = rules.map((r) => ({ ...r }));
    return draft;
}

function escapeXml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** The playlist file, the same as the desktop app writes. */
export function smartPlaylistXml(name: string, draft: SmartPlaylistDraft): string {
    const lines = ['<?xml version="1.0" encoding="utf-8"?>', '<smartplaylist>'];
    lines.push(`  <name>${escapeXml(name)}</name>`);
    lines.push(`  <match>${draft.matchAny ? 'any' : 'all'}</match>`);
    if (draft.limited) lines.push(`  <limit type="${draft.limitUnit}">${Number(draft.limitValue)}</limit>`);
    for (const rule of draft.rules) {
        const under = picksGenre(rule) && rule.under ? ` under="${rule.under}"` : '';
        lines.push(`  <rule field="${rule.field}" operator="${rule.operator}"${under}>${escapeXml(rule.value.trim())}</rule>`);
    }
    lines.push('</smartplaylist>');
    return lines.join('\n');
}
