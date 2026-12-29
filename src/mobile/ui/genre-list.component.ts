import { Component, EventEmitter, Output } from '@angular/core';
import { GenreNode, NOT_PLACED, descendants } from './genre-tree';
import { GenreTreeService } from './genre-tree.service';
import { IconComponent } from './icon.component';
import { KeepScrollDirective } from './keep-scroll.directive';

/** Px from the screen's edge to the first line of the tree, and from one line to the next. */
const FIRST_LINE = 43;
const STEP = 28;

interface GenreRow {
    node: GenreNode;
    main: boolean;
    sub: string;
    /** Where this row's own line is. */
    x: number;
    /** The lines that go on past this row, for the genres above it that have more to come. */
    lines: number[];
    last: boolean;
}

/** The library's Genres list: main genres that open in place to show the genres under them. */
@Component({
    selector: 'app-mobile-genre-list',
    standalone: true,
    imports: [IconComponent, KeepScrollDirective],
    template: `
        @if (genres.tree.mains.length === 0) {
            <div class="m-empty">No genres</div>
        } @else {
            <div class="m-actions">
                <span class="m-actions__count">{{ countLine }}</span>
                <button class="m-textbtn" (click)="toggleAll()">{{ genres.open.size > 0 ? 'Close all' : 'Open all' }}</button>
                <button class="m-textbtn" (click)="edit.emit()">Edit tree</button>
            </div>
            <div class="m-scroll" appKeepScroll="library/genres">
                @for (r of rows; track r.node.name) {
                    <div class="m-gtree" [class.m-gtree--kid]="!r.main" [style.padding-left.px]="r.main ? 0 : r.x + 24">
                        @if (!r.main) {
                            @for (x of r.lines; track x) {
                                <span class="m-gtree__line" [style.left.px]="x"></span>
                            }
                            <span class="m-gtree__line" [class.is-last]="r.last" [style.left.px]="r.x"></span>
                            <span class="m-gtree__elbow" [style.left.px]="r.x"></span>
                        }
                        <button class="m-gtree__go" [class.m-row]="r.main" (click)="pick.emit(r.node.name)">
                            @if (r.main) {
                                <span class="m-avatar m-avatar--square" [style]="genres.style(r.node)"></span>
                                <span class="m-row__text">
                                    <span class="m-row__title m-gtree__name"
                                        ><bdi>{{ r.node.name }}</bdi></span
                                    >
                                    <span class="m-row__sub m-gtree__name">{{ r.sub }}</span>
                                </span>
                            } @else {
                                <span class="m-row__title"
                                    ><bdi>{{ r.node.name }}</bdi></span
                                >
                                <span class="m-gtree__count" [class.is-leaf]="r.node.kids.length === 0">{{
                                    r.node.paths.size.toLocaleString()
                                }}</span>
                            }
                        </button>
                        @if (r.node.kids.length > 0) {
                            <button
                                class="m-iconbtn m-gtree__more"
                                [class.is-open]="genres.open.has(r.node.name)"
                                [attr.aria-expanded]="genres.open.has(r.node.name)"
                                [attr.aria-label]="(genres.open.has(r.node.name) ? 'Close ' : 'Open ') + r.node.name"
                                (click)="toggle(r.node)"
                            >
                                <i icon="down"></i>
                            </button>
                        }
                    </div>
                }
                <div class="m-list-spacer"></div>
            </div>
        }
    `,
})
export class MobileGenreListComponent {
    @Output() public pick: EventEmitter<string> = new EventEmitter();
    @Output() public edit: EventEmitter<void> = new EventEmitter();

    private memo?: { key: string; rows: GenreRow[] };
    private opened: number = 0;

    public constructor(public genres: GenreTreeService) {}

    public get countLine(): string {
        const all = this.genres.tree
            .all()
            .filter(({ node, depth }) => node.name !== NOT_PLACED && !(depth > 0 && node.up?.name === NOT_PLACED));
        return `${all.filter((x) => x.depth === 0).length} main, ${all.length} in all`;
    }

    /** Built again only when the tree changes or a genre opens or closes. */
    public get rows(): GenreRow[] {
        const key = `${this.genres.version}|${this.opened}`;
        if (this.memo?.key !== key) this.memo = { key, rows: this.build() };
        return this.memo.rows;
    }

    private build(): GenreRow[] {
        const rows: GenreRow[] = [];
        const add = (kids: GenreNode[], x: number, lines: number[]): void => {
            kids.forEach((node, i) => {
                const last = i === kids.length - 1;
                rows.push({ node, main: false, sub: '', x, lines, last });
                if (this.genres.open.has(node.name)) add(node.kids, x + STEP, last ? lines : [...lines, x]);
            });
        };
        for (const node of this.genres.tree.mains) {
            rows.push({ node, main: true, sub: subOf(node), x: 0, lines: [], last: false });
            if (this.genres.open.has(node.name)) add(node.kids, FIRST_LINE, []);
        }
        return rows;
    }

    public toggle(node: GenreNode): void {
        if (!this.genres.open.delete(node.name)) this.genres.open.add(node.name);
        this.opened++;
    }

    public toggleAll(): void {
        if (this.genres.open.size > 0) this.genres.open.clear();
        else for (const { node } of this.genres.tree.all()) if (node.kids.length > 0) this.genres.open.add(node.name);
        this.opened++;
    }
}

function subOf(node: GenreNode): string {
    const songs = node.paths.size === 1 ? '1 song' : `${node.paths.size.toLocaleString()} songs`;
    if (node.name === NOT_PLACED) return songs;
    const kinds = descendants(node).length;
    return kinds === 0 ? songs : `${songs} · ${kinds === 1 ? '1 kind' : `${kinds} kinds`}`;
}
