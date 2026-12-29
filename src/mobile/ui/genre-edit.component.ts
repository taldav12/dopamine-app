import { Component, EventEmitter, Input, Output } from '@angular/core';
import { GenreMoves, NOT_PLACED, NO_GENRE } from './genre-tree';
import { GenreTreeService } from './genre-tree.service';
import { genreIconStyle } from './genre-icons';
import { IconComponent } from './icon.component';
import { KeepScrollDirective } from './keep-scroll.directive';
import { SheetDirective } from './sheet.directive';

/** How many rows a part of the page shows before "Show more". */
const SHOWN = 7;

interface EditRow {
    name: string;
    sub: string;
    /** The main genre it's in, or the one suggested. */
    main: string;
    /** Rate Your Music has no such genre, so it can also have no place. */
    own: boolean;
}

interface Part {
    title: string;
    sub: string;
    place: boolean;
    rows: EditRow[];
}

/** "Edit tree": genres that need a place, and the ones that could be somewhere else. */
@Component({
    selector: 'app-mobile-genre-edit',
    standalone: true,
    imports: [IconComponent, KeepScrollDirective, SheetDirective],
    template: `
        <div class="m-scroll" [appKeepScroll]="scrollKey">
            @for (p of view.parts; track p.title) {
                <div class="m-gedit__head">
                    <h2>{{ p.title }}</h2>
                    <div class="m-row__sub m-gedit__sub">{{ p.sub }}</div>
                </div>
                <div class="m-gedit__card">
                    @for (r of shown(p.title, p.rows); track r.name) {
                        <button class="m-gedit__row" (click)="moving = r">
                            <span class="m-row__text">
                                <span class="m-row__title"
                                    ><bdi>{{ r.name }}</bdi></span
                                >
                                <span class="m-row__sub m-gedit__sub">{{ r.sub }}</span>
                            </span>
                            @if (p.place) {
                                <span class="m-gedit__place">Place</span>
                            } @else {
                                <i icon="down"></i>
                            }
                        </button>
                    }
                    @if (p.rows.length > shown(p.title, p.rows).length) {
                        <button class="m-gedit__more" (click)="all.add(p.title)">
                            Show {{ p.rows.length - shown(p.title, p.rows).length }} more
                        </button>
                    }
                </div>
            }
            @if (view.joined.length > 0) {
                <div class="m-gedit__head">
                    <h2>Spellings it joined</h2>
                    <div class="m-row__sub m-gedit__sub">Your music files stay as they are</div>
                </div>
                <div class="m-gedit__card">
                    @for (r of shown('joined', view.joined); track r.name) {
                        <div class="m-gedit__row">
                            <span class="m-row__text">
                                <span class="m-row__title"
                                    ><bdi>{{ r.name }}</bdi></span
                                >
                                <span class="m-row__sub m-gedit__sub"
                                    ><bdi>{{ r.others.join(', ') }}</bdi></span
                                >
                            </span>
                        </div>
                    }
                    @if (view.joined.length > shown('joined', view.joined).length) {
                        <button class="m-gedit__more" (click)="all.add('joined')">
                            Show {{ view.joined.length - shown('joined', view.joined).length }} more
                        </button>
                    }
                </div>
            }
            @if (view.noGenre > 0) {
                <div class="m-gedit__head">
                    <h2>No genre at all</h2>
                    <div class="m-row__sub m-gedit__sub">
                        {{ view.noGenre === 1 ? '1 song has' : view.noGenre + ' songs have' }} an empty genre, so the tree can't place
                        {{ view.noGenre === 1 ? 'it' : 'them' }}
                    </div>
                </div>
            }
            <div class="m-list-spacer"></div>
        </div>

        @if (moving; as m) {
            <div class="m-sheet-backdrop" (click)="moving = undefined"></div>
            <div class="m-sheet m-ask" role="dialog" aria-label="Choose a main genre">
                <div class="m-sheet__handle"></div>
                <div class="m-sheet__header">
                    <span
                        >Put “<bdi>{{ m.name }}</bdi
                        >” under</span
                    >
                </div>
                <div class="m-ask__body m-ask__body--scroll m-picker">
                    <div class="m-picker__list">
                        @for (main of view.mains; track main) {
                            <button
                                class="m-picker__item"
                                [class.is-on]="main === m.main"
                                [attr.aria-pressed]="main === m.main"
                                (click)="put(m, main)"
                            >
                                <span class="m-gedit__pic" [style]="style(main)"></span>
                                <span class="m-row__text">{{ main }}</span>
                                @if (main === m.main) {
                                    <i icon="check"></i>
                                }
                            </button>
                        }
                        @if (m.own && !needsPlace(m)) {
                            <button class="m-picker__item" (click)="put(m, '')">
                                <span class="m-row__text">{{ notPlaced }}</span>
                            </button>
                        }
                    </div>
                </div>
            </div>
        }
    `,
})
export class MobileGenreEditComponent {
    @Input() public scrollKey: string = '';
    /** A genre got another place: what to say, and what takes it back. */
    @Output() public moved: EventEmitter<{ text: string; before: GenreMoves }> = new EventEmitter();

    public readonly notPlaced = NOT_PLACED;
    public readonly style = genreIconStyle;
    /** The row whose new place is being picked. */
    public moving?: EditRow;
    /** The parts that show all their rows. */
    public readonly all: Set<string> = new Set();
    private memo?: { version: string; view: MobileGenreEditComponent['view'] };

    public constructor(private genres: GenreTreeService) {}

    public get view(): { parts: Part[]; joined: Array<{ name: string; others: string[] }>; noGenre: number; mains: string[] } {
        const version = this.genres.version;
        if (this.memo?.version !== version) this.memo = { version, view: this.build() };
        return this.memo.view;
    }

    private build(): MobileGenreEditComponent['view'] {
        const tree = this.genres.tree;
        const songs = (n: number): string => (n === 1 ? '1 song' : `${n.toLocaleString()} songs`);
        const parts: Part[] = [
            {
                title: 'Needs a place',
                sub: 'In your files, but not a genre on Rate Your Music',
                place: true,
                rows: tree.toPlace.map((g) => ({
                    name: g.name,
                    sub: `${songs(g.songs)} · ${g.main ? `looks like ${g.main}` : 'no good match'}`,
                    main: g.main,
                    own: true,
                })),
            },
            {
                title: 'Not on Rate Your Music',
                sub: 'These have a place anyway. Tap to change it',
                place: false,
                rows: tree.placedHere.map((g) => ({
                    name: g.name,
                    sub: `${songs(g.songs)} · ${g.joined ? `counted as ${g.joined}` : `in ${g.main}`}`,
                    main: g.main,
                    own: true,
                })),
            },
            {
                title: 'In two places on Rate Your Music',
                sub: 'Each has one place here. Tap to move it',
                place: false,
                rows: tree.inTwoPlaces.map((g) => ({
                    name: g.name,
                    sub: `${songs(g.songs)} · in ${g.main}, also fits ${g.also.join(' and ')}`,
                    main: g.main,
                    own: false,
                })),
            },
        ];
        return {
            parts: parts.filter((p) => p.rows.length > 0),
            joined: tree.joinedSpellings,
            noGenre: tree.find(NO_GENRE)?.paths.size ?? 0,
            mains: tree.allMains,
        };
    }

    public shown<T>(part: string, rows: T[]): T[] {
        return this.all.has(part) || rows.length <= SHOWN + 1 ? rows : rows.slice(0, SHOWN);
    }

    public needsPlace(row: EditRow): boolean {
        return this.view.parts.some((p) => p.place && p.rows.includes(row));
    }

    public put(row: EditRow, main: string): void {
        this.moving = undefined;
        if (main === row.main && !this.needsPlace(row)) return;
        const before = this.genres.move(row.name, main);
        this.moved.emit({ text: main ? `${row.name} is now under ${main}` : `${row.name} has no place now`, before });
    }

    /** The Android back button: closes the list of main genres first. */
    public back(): boolean {
        if (!this.moving) return false;
        this.moving = undefined;
        return true;
    }
}
