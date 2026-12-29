import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { IconComponent } from './icon.component';
import { descendants, NO_GENRE, NOT_PLACED } from './genre-tree';
import { GenreTreeService } from './genre-tree.service';
import { PlaylistEditorService } from './playlist-editor.service';
import { NAME_TAKEN, SavedPlaylist } from './playlist-sheets.component';
import { SheetDirective } from './sheet.directive';
import {
    canSaveDraft,
    fieldOf,
    LIMIT_UNITS,
    LOVE_VALUES,
    newDraft,
    newRule,
    operatorsFor,
    Option,
    picksGenre,
    ratingLabel,
    RULE_FIELDS,
    SmartPlaylistDraft,
    SmartRule,
    tapStar,
    withField,
} from './smart-rules';

interface PickerOption extends Option {
    /** How far down the genre tree. */
    depth?: number;
    /** Genres: how many songs. */
    count?: number;
}

/** A list to pick one thing from, over the sheet. */
interface Picker {
    title: string;
    options: PickerOption[];
    current: string;
    pick: (id: string) => void;
}

/** Bottom sheet for a playlist that fills itself: its name, its rules and its size. */
@Component({
    selector: 'app-mobile-smart-playlist',
    standalone: true,
    imports: [IconComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet m-ask" role="dialog" [attr.aria-label]="title">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header"><span>{{ title }}</span></div>
            <div class="m-ask__body m-ask__body--scroll">
                <input
                    class="m-ask__input"
                    type="text"
                    dir="auto"
                    aria-label="Playlist name"
                    placeholder="Playlist name"
                    autocomplete="off"
                    [value]="name"
                    (input)="name = $any($event.target).value; error = ''"
                />

                <div class="m-seg m-rules__match" role="group" aria-label="Songs must match">
                    <span class="m-seg__pill" [style.transform]="draft.matchAny ? 'translateX(100%)' : 'none'"></span>
                    <button [class.is-on]="!draft.matchAny" [attr.aria-pressed]="!draft.matchAny" (click)="draft.matchAny = false">Match all rules</button>
                    <button [class.is-on]="draft.matchAny" [attr.aria-pressed]="draft.matchAny" (click)="draft.matchAny = true">Match any rule</button>
                </div>

                @for (rule of draft.rules; track rule; let i = $index) {
                    @if (i > 0) {
                        <div class="m-rules__join">{{ draft.matchAny ? 'or' : 'and' }}</div>
                    }
                    <div class="m-rule" role="group" [attr.aria-label]="'Rule ' + (i + 1)">
                        <div class="m-rule__top">
                            <button class="m-drop" aria-haspopup="dialog" (click)="pickField(rule)"><span>{{ fieldOf(rule).label }}</span><i icon="down"></i></button>
                            <button class="m-drop" aria-haspopup="dialog" (click)="pickOperator(rule)"><span>{{ operatorLabel(rule) }}</span><i icon="down"></i></button>
                            @if (draft.rules.length > 1) {
                                <button class="m-iconbtn m-rule__remove" [attr.aria-label]="'Remove rule ' + (i + 1)" (click)="remove(rule)"><i icon="close"></i></button>
                            }
                        </div>
                        @switch (fieldOf(rule).input) {
                            @case ('stars') {
                                <div class="m-rule__stars" role="group" aria-label="Rating">
                                    @for (star of [1, 2, 3, 4, 5]; track star) {
                                        <button [attr.aria-label]="star === 1 ? '1 star' : star + ' stars'" [attr.aria-pressed]="+rule.value > star * 2 - 2" (click)="rule.value = tapStar(rule.value, star)">
                                            <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="starPath" /></svg>
                                            <svg class="m-rule__star" viewBox="0 0 24 24" aria-hidden="true" [style.clip-path]="starClip(rule, star)"><path [attr.d]="starPath" /></svg>
                                        </button>
                                    }
                                    <span class="m-rule__rating" aria-live="polite">{{ ratingLabel(rule.value) }}</span>
                                </div>
                            }
                            @case ('love') {
                                <div class="m-rule__love" role="group" aria-label="Love">
                                    @for (o of loveValues; track o.id) {
                                        <button [class.is-on]="rule.value === o.id" [attr.aria-pressed]="rule.value === o.id" (click)="rule.value = o.id">{{ o.label }}</button>
                                    }
                                </div>
                            }
                            @default {
                                @if (picksGenre(rule)) {
                                    <button class="m-drop m-drop--genre" aria-haspopup="dialog" [attr.aria-label]="'Genre: ' + (rule.value || 'none picked')" [class.is-empty]="!rule.value" (click)="pickGenre(rule)">
                                        <span dir="auto">{{ rule.value || 'Pick a genre' }}</span><i icon="down"></i>
                                    </button>
                                    @if (underText(rule); as under) {
                                        <label class="m-rule__under">
                                            <span class="m-row__text">
                                                <span>Include everything under it</span>
                                                <span class="m-rules__limitsub">{{ under }}</span>
                                            </span>
                                            <input type="checkbox" class="m-switch" role="switch" [checked]="rule.under === 'yes'" (change)="rule.under = $any($event.target).checked ? 'yes' : 'no'" />
                                        </label>
                                    }
                                } @else {
                                <input
                                    class="m-ask__input m-rule__value"
                                    type="text"
                                    dir="auto"
                                    autocomplete="off"
                                    [attr.inputmode]="fieldOf(rule).input === 'number' ? 'numeric' : 'text'"
                                    [attr.aria-label]="fieldOf(rule).label"
                                    [placeholder]="fieldOf(rule).label"
                                    [value]="rule.value"
                                    (input)="typeValue(rule, $any($event.target))"
                                />
                                }
                            }
                        }
                    </div>
                }
                <button class="m-rules__add" (click)="add()"><i icon="plus"></i> Add rule</button>

                <div class="m-rules__limit">
                    <label class="m-rules__limitrow">
                        <span class="m-row__text">
                            <span>Limit the size</span>
                            <span class="m-rules__limitsub">{{ limitText }}</span>
                        </span>
                        <input type="checkbox" class="m-switch" role="switch" [checked]="draft.limited" (change)="draft.limited = $any($event.target).checked" />
                    </label>
                    @if (draft.limited) {
                        <div class="m-rules__size">
                            <input
                                class="m-ask__input m-rule__value"
                                type="text"
                                inputmode="numeric"
                                maxlength="6"
                                aria-label="Limit"
                                [value]="draft.limitValue"
                                (input)="typeLimit($any($event.target))"
                            />
                            <button class="m-drop" aria-haspopup="dialog" (click)="pickUnit()"><span>{{ unitLabel }}</span><i icon="down"></i></button>
                        </div>
                    }
                </div>
            </div>
            @if (error) {
                <div class="m-ask__error m-ask__error--foot" role="alert">{{ error }}</div>
            }
            <div class="m-ask__buttons">
                <button class="m-ask__btn" (click)="close.emit()">Cancel</button>
                <button class="m-ask__btn m-ask__btn--accent" [disabled]="!canSave" (click)="save()">{{ playlist ? 'Save' : 'Create' }}</button>
            </div>
        </div>

        @if (picker; as p) {
            <div class="m-sheet-backdrop m-sheet-backdrop--over" (click)="picker = undefined"></div>
            <div class="m-sheet m-sheet--over m-ask" role="dialog" [attr.aria-label]="p.title">
                <div class="m-sheet__handle"></div>
                <div class="m-sheet__header"><span>{{ p.title }}</span></div>
                <div class="m-ask__body m-ask__body--scroll m-picker">
                    <div class="m-picker__list">
                        @for (o of p.options; track o.id) {
                            <button class="m-picker__item" [class.is-on]="o.id === p.current" [attr.aria-pressed]="o.id === p.current" [style.padding-left.px]="16 + (o.depth ?? 0) * 22" (click)="choose(o.id)">
                                <span class="m-row__text" dir="auto">{{ o.label }}</span>
                                @if (o.count !== undefined) {
                                    <span class="m-rules__limitsub">{{ o.count }}</span>
                                }
                                @if (o.id === p.current) {
                                    <i icon="check"></i>
                                }
                            </button>
                        }
                    </div>
                </div>
            </div>
        }
    `,
})
export class MobileSmartPlaylistComponent implements OnInit {
    /** The playlist to change; a new one is made without it. */
    @Input() public playlist?: PlaylistModel;
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public saved: EventEmitter<SavedPlaylist> = new EventEmitter();

    public readonly loveValues = LOVE_VALUES;
    public readonly fieldOf = fieldOf;
    public readonly picksGenre = picksGenre;
    public readonly tapStar = tapStar;
    public readonly ratingLabel = ratingLabel;
    public readonly starPath = 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.9l-5.4 3 1.1-6.1-4.5-4.2 6.1-.8z';

    public name: string = '';
    public draft: SmartPlaylistDraft = newDraft();
    public picker?: Picker;
    public error: string = '';

    public constructor(
        private editor: PlaylistEditorService,
        private genres: GenreTreeService,
    ) {}

    public ngOnInit(): void {
        if (!this.playlist) return;
        this.name = this.playlist.name;
        try {
            this.draft = this.editor.readSmart(this.playlist);
        } catch (e) {
            console.warn(e);
            this.error = "Couldn't read this playlist's rules. Saving replaces them.";
        }
    }

    /** The Android back button: closes the list first. Returns false when only the sheet is left. */
    public back(): boolean {
        if (!this.picker) return false;
        this.picker = undefined;
        return true;
    }

    public get title(): string {
        return this.playlist ? 'Edit smart playlist' : 'New smart playlist';
    }

    public get canSave(): boolean {
        return this.editor.isNameUsable(this.name) && canSaveDraft(this.draft);
    }

    public get unitLabel(): string {
        return LIMIT_UNITS.find((u) => u.id === this.draft.limitUnit)?.label ?? '';
    }

    public get limitText(): string {
        if (!this.draft.limited) return 'No limit';
        return Number(this.draft.limitValue) > 0 ? `Up to ${this.draft.limitValue} ${this.unitLabel.toLowerCase()}` : 'Enter a number';
    }

    public operatorLabel(rule: SmartRule): string {
        return operatorsFor(fieldOf(rule).input).find((o) => o.id === rule.operator)?.label ?? '';
    }

    /** How much of a star is filled: all, half or none. */
    public starClip(rule: SmartRule, star: number): string {
        const filled = Math.min(2, Math.max(0, Number(rule.value) - (star - 1) * 2));
        return `inset(0 ${100 - filled * 50}% 0 0)`;
    }

    public add(): void {
        this.draft.rules.push(newRule());
    }

    public remove(rule: SmartRule): void {
        this.draft.rules = this.draft.rules.filter((r) => r !== rule);
    }

    public typeValue(rule: SmartRule, input: HTMLInputElement): void {
        if (fieldOf(rule).input === 'number') input.value = input.value.replace(/\D/g, '');
        rule.value = input.value;
    }

    public typeLimit(input: HTMLInputElement): void {
        input.value = input.value.replace(/\D/g, '');
        this.draft.limitValue = input.value;
    }

    public pickField(rule: SmartRule): void {
        this.openPicker('What to check', RULE_FIELDS, rule.field, (id) => Object.assign(rule, withField(rule, id)));
    }

    public pickOperator(rule: SmartRule): void {
        this.openPicker('How to compare', operatorsFor(fieldOf(rule).input), rule.operator, (id) => (rule.operator = id));
    }

    public pickGenre(rule: SmartRule): void {
        const options = this.genres.tree
            .all()
            .filter(({ node }) => node.name !== NOT_PLACED && node.name !== NO_GENRE)
            .map(({ node, depth }) => ({
                id: node.name,
                label: node.name,
                // Under "Not placed yet", which isn't in this list.
                depth: node.up?.name === NOT_PLACED ? 0 : depth,
                count: node.paths.size,
            }));
        this.openPicker('Genre', options, rule.value, (id) => {
            rule.value = id;
            rule.under ??= 'yes';
        });
    }

    /** The genres under a rule's genre, or '' when there are none. */
    public underText(rule: SmartRule): string {
        const node = rule.value ? this.genres.tree.find(rule.value) : undefined;
        const names = node ? descendants(node).map((n) => n.name) : [];
        return names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', ');
    }

    public pickUnit(): void {
        this.openPicker('Limit by', LIMIT_UNITS, this.draft.limitUnit, (id) => (this.draft.limitUnit = id));
    }

    private openPicker(title: string, options: PickerOption[], current: string, pick: (id: string) => void): void {
        // The keyboard would cover the list.
        (document.activeElement as HTMLElement | null)?.blur();
        this.picker = { title, options, current, pick };
    }

    public choose(id: string): void {
        this.picker?.pick(id);
        this.picker = undefined;
    }

    public save(): void {
        if (!this.canSave) return;
        if (this.editor.isNameTaken(this.name, this.playlist)) {
            this.error = NAME_TAKEN;
            return;
        }
        try {
            const path = this.editor.saveSmart(this.name, this.draft, this.playlist);
            this.saved.emit({ path, created: !this.playlist });
        } catch (e) {
            console.warn(e);
            this.error = "Couldn't save the playlist";
        }
    }
}
