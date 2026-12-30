import { ScrollingModule } from '@angular/cdk/scrolling';
import { Component, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { IconComponent } from './icon.component';
import { searchItems, searchText } from './library-search';
import { MobileLibraryService } from './mobile-library.service';
import { ROWS } from './text-scale';
import { Vibe } from './vibes';
import { VibesService } from './vibes.service';

/** A page over everything for picking songs to put in a vibe: the ones without any vibe, or a search. */
@Component({
    selector: 'app-mobile-vibe-add',
    standalone: true,
    imports: [IconComponent, ScrollingModule],
    template: `
        <div class="m-vadd" role="dialog" [attr.aria-label]="'Add to ' + vibe.name">
            <header class="m-header">
                <button class="m-iconbtn" aria-label="Close" (click)="close.emit()"><i icon="close"></i></button>
                <h1 class="m-title m-title--small">Add to {{ vibe.name }}</h1>
            </header>
            <div class="m-vadd__find">
                <div class="m-search">
                    <input
                        #find
                        type="search"
                        enterkeyhint="search"
                        dir="auto"
                        autocomplete="off"
                        aria-label="Search your songs"
                        placeholder="Search your songs"
                        [value]="query"
                        (input)="look(find.value)"
                        (keyup.enter)="find.blur()"
                    />
                    @if (query) {
                        <button class="m-iconbtn" aria-label="Clear search" (click)="look(''); find.focus()"><i icon="close"></i></button>
                    }
                </div>
            </div>
            <div class="m-vadd__head">{{ searching ? 'From all your songs' : "Songs that aren't in any vibe yet" }}</div>
            <cdk-virtual-scroll-viewport #list class="m-scroll" [itemSize]="rowHeight" [minBufferPx]="600" [maxBufferPx]="1200">
                <button
                    *cdkVirtualFor="let t of songs; trackBy: byPath"
                    class="m-track m-vadd__song"
                    role="checkbox"
                    [attr.aria-checked]="already.has(t.path) || chosen.has(t.path)"
                    [disabled]="already.has(t.path)"
                    (click)="flip(t)"
                >
                    <span class="m-track__thumb">
                        @if (library.coverFor(t); as src) {
                            <img [src]="src" alt="" loading="lazy" />
                        } @else {
                            <i icon="note"></i>
                        }
                    </span>
                    <span class="m-row__text">
                        <span class="m-row__title">{{ t.title }}</span>
                        <span class="m-row__sub"
                            >{{ library.performerOf(t) }}{{ already.has(t.path) ? ' · Already in ' + vibe.name : '' }}</span
                        >
                    </span>
                    <span class="m-tick" [class.is-on]="already.has(t.path) || chosen.has(t.path)"><i icon="check"></i></span>
                </button>
                @if (songs.length === 0) {
                    <div class="m-empty">
                        {{
                            searching
                                ? 'No song on your phone matches that.'
                                : 'Every song is in a vibe already. Search to add one here too.'
                        }}
                    </div>
                }
            </cdk-virtual-scroll-viewport>
            <div class="m-vadd__foot">
                <button class="m-ask__btn m-ask__btn--accent" [disabled]="chosen.size === 0" (click)="done()">{{ doneLabel }}</button>
            </div>
        </div>
    `,
    styles: [':host { display: contents; }'],
})
export class MobileVibeAddComponent implements OnInit {
    @Input({ required: true }) public vibe!: Vibe;
    @Output() public close: EventEmitter<void> = new EventEmitter();
    /** The songs picked, in the order they were tapped. */
    @Output() public add: EventEmitter<TrackModel[]> = new EventEmitter();
    @ViewChild('list', { read: ElementRef }) private list?: ElementRef<HTMLElement>;

    public readonly rowHeight: number = ROWS.song;
    public query: string = '';
    public songs: TrackModel[] = [];
    /** In the vibe before this page opened. */
    public already: Set<string> = new Set();
    public chosen: Map<string, TrackModel> = new Map();
    private free: TrackModel[] = [];
    private fields?: Map<TrackModel, string[]>;

    public constructor(
        public library: MobileLibraryService,
        private vibes: VibesService,
    ) {}

    public ngOnInit(): void {
        this.already = new Set(this.vibes.songsOf(this.vibe.id).map((t) => t.path));
        this.free = this.vibes.songsWithoutVibe();
        this.songs = this.free;
    }

    public get searching(): boolean {
        return searchText(this.query) !== '';
    }

    public get doneLabel(): string {
        const n = this.chosen.size;
        return n === 0 ? 'Choose songs to add' : n === 1 ? 'Add 1 song' : `Add ${n} songs`;
    }

    public byPath = (_: number, t: TrackModel): string => t.path;

    public look(query: string): void {
        this.query = query;
        this.fields ??= new Map(
            this.library.tracks.map((t) => [t, [searchText(t.title), searchText(t.artists), searchText(t.albumTitle)]]),
        );
        const fields = this.fields;
        this.songs = this.searching ? searchItems([...fields.keys()], (t) => fields.get(t)!, query) : this.free;
        if (this.list) this.list.nativeElement.scrollTop = 0;
    }

    public flip(t: TrackModel): void {
        if (!this.chosen.delete(t.path)) this.chosen.set(t.path, t);
    }

    public done(): void {
        if (this.chosen.size > 0) this.add.emit([...this.chosen.values()]);
    }
}
