import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { getLastScan, scanMediaAsync } from '../mobile-init';
import { IconComponent } from './icon.component';
import { SheetDirective } from './sheet.directive';

interface Dir {
    path: string;
    name: string;
    songs: number; // songs in this folder and everything below it
    children: Dir[];
}

/** Sheet for choosing which folders the library takes music from. */
@Component({
    selector: 'app-mobile-folder-picker',
    standalone: true,
    imports: [IconComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="cancel.emit()"></div>
        <div class="m-sheet m-sheet--tall">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header">
                <span>Music folders</span>
                <button class="m-textbtn" (click)="save()">Done</button>
            </div>

            <label class="m-check">
                <input type="checkbox" [checked]="selected.length === 0" (change)="selected = []" />
                <span class="m-check__box"><i icon="check"></i></span>
                <span class="m-check__name">All music on this phone</span>
                <span class="m-check__count">{{ total }}</span>
            </label>

            <div class="m-crumb m-crumb--picker">
                @if (stack.length > 1) {
                    <button class="m-iconbtn" aria-label="Up one folder" (click)="up()"><i icon="back"></i></button>
                }
                <span>{{ current?.path }}</span>
            </div>

            <div class="m-sheet__list">
                @if (loading) {
                    <div class="m-empty">Looking for music…</div>
                }
                @for (d of current?.children ?? []; track d.path) {
                    <div class="m-check m-check--folder" [class.is-disabled]="coveredByParent(d.path)">
                        <label class="m-check__tap">
                            <input type="checkbox" [checked]="isSelected(d.path) || coveredByParent(d.path)" [disabled]="coveredByParent(d.path)" (change)="toggle(d.path, $any($event.target).checked)" />
                            <span class="m-check__box"><i icon="check"></i></span>
                        </label>
                        <button class="m-check__open" (click)="open(d)" [disabled]="d.children.length === 0">
                            <span class="m-check__name"><i icon="folder"></i> {{ d.name }}</span>
                            <span class="m-check__count">{{ d.songs }}</span>
                            @if (d.children.length > 0) {
                                <i icon="right"></i>
                            }
                        </button>
                    </div>
                }
            </div>

            <div class="m-picker__foot">
                @if (selected.length === 0) {
                    Using all {{ total }} songs on your phone.
                } @else {
                    Using {{ selectedSongs }} songs from {{ selected.length === 1 ? '1 folder' : selected.length + ' folders' }}.
                }
            </div>
        </div>
    `,
})
export class MobileFolderPickerComponent implements OnInit {
    @Input() public initial: string[] = [];
    @Output() public saved: EventEmitter<string[]> = new EventEmitter();
    @Output() public cancel: EventEmitter<void> = new EventEmitter();

    public selected: string[] = [];
    public stack: Dir[] = [];
    public loading: boolean = true;
    public total: number = 0;
    private songsByDir: Map<string, number> = new Map();

    public get current(): Dir | undefined {
        return this.stack[this.stack.length - 1];
    }

    public get selectedSongs(): number {
        return this.selected.reduce((n, p) => n + (this.songsByDir.get(p) ?? 0), 0);
    }

    public async ngOnInit(): Promise<void> {
        this.selected = [...this.initial];
        let tracks = getLastScan();
        if (tracks.length === 0) tracks = await scanMediaAsync();
        const root = this.buildTree(tracks.map((t) => t.path));
        this.total = tracks.length;
        // Skip down through folders that hold nothing but one subfolder (e.g. /storage/emulated/0).
        const stack: Dir[] = [root];
        let d = root;
        while (d.children.length === 1 && d.songs === d.children[0].songs && d.children[0].path.split('/').length <= 4) {
            d = d.children[0];
            stack.push(d);
        }
        this.stack = stack;
        this.loading = false;
    }

    private buildTree(paths: string[]): Dir {
        const root: Dir = { path: '/storage', name: 'storage', songs: 0, children: [] };
        const index = new Map<string, Dir>([[root.path, root]]);
        const get = (path: string): Dir => {
            let d = index.get(path);
            if (d) return d;
            const parent = get(path.substring(0, path.lastIndexOf('/')) || root.path);
            d = { path, name: path.substring(path.lastIndexOf('/') + 1), songs: 0, children: [] };
            parent.children.push(d);
            index.set(path, d);
            return d;
        };
        for (const p of paths) {
            if (!p.startsWith(root.path + '/')) continue;
            let dir = get(p.substring(0, p.lastIndexOf('/')));
            // Count the song in its folder and every folder above it.
            for (;;) {
                dir.songs++;
                if (dir === root) break;
                dir = index.get(dir.path.substring(0, dir.path.lastIndexOf('/')) || root.path)!;
            }
        }
        for (const d of index.values()) {
            d.children.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
            this.songsByDir.set(d.path, d.songs);
        }
        return root;
    }

    public open(d: Dir): void {
        if (d.children.length > 0) this.stack = [...this.stack, d];
    }

    public up(): void {
        if (this.stack.length > 1) this.stack = this.stack.slice(0, -1);
    }

    public isSelected(path: string): boolean {
        return this.selected.includes(path);
    }

    public coveredByParent(path: string): boolean {
        return this.selected.some((s) => path.startsWith(s + '/'));
    }

    public toggle(path: string, on: boolean): void {
        if (on) {
            // A folder includes everything inside it, so drop any of its subfolders.
            this.selected = [...this.selected.filter((s) => !s.startsWith(path + '/')), path];
        } else {
            this.selected = this.selected.filter((s) => s !== path);
        }
    }

    public save(): void {
        this.saved.emit([...this.selected].sort());
    }
}
