import {
    AfterViewInit,
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    ElementRef,
    EventEmitter,
    Input,
    NgZone,
    OnDestroy,
    OnInit,
    Output,
    ViewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { formatPlaytime } from '../../app/services/play-history/play-stats';
import { DopamineNative } from '../native';
import { MobileAlbumArtComponent } from './album-art.component';
import { heroTint, imageMainColorAsync } from './art-colors';
import { EqualizerComponent } from './equalizer.component';
import { genreIconStyle } from './genre-icons';
import { prefersLessMotion } from './glide';
import { IconComponent } from './icon.component';
import { countUp, longTime, RaceStep, raceStepAt, Recap, StoryKind, storyMs } from './recap';
import { EQ_BLOCKS, equalizerColors, percentOf, playsText } from './stats-figures';
import { StatsMediaService } from './stats-media.service';
import { StatsPictureService } from './stats-picture.service';
import { measureTextScale } from './text-scale';

/** The size the stories are drawn for, without the status and navigation bars. */
const STAGE = { width: 390, height: 736 };
/** A longer press than this holds the story; a shorter one goes to the next. */
const HOLD_MS = 300;
/** A frame that took longer than this: the app was off the screen. */
const MAX_FRAME_MS = 100;

/**
 * The year recap as full-screen stories: tap for the next one, tap the left side for the one
 * before, hold to stop. One clock runs a story (`elapsed`): the progress bar, the counting
 * numbers and the race follow it, and the rest is CSS animations that start with the story.
 */
@Component({
    selector: 'app-mobile-recap-stories',
    standalone: true,
    imports: [EqualizerComponent, IconComponent, MobileAlbumArtComponent, NgTemplateOutlet],
    providers: [StatsMediaService, StatsPictureService],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './recap-stories.component.html',
    styleUrls: ['./recap-stories.component.scss'],
})
export class MobileRecapStoriesComponent implements OnInit, AfterViewInit, OnDestroy {
    @Input({ required: true }) public recap!: Recap;
    // eslint-disable-next-line @angular-eslint/no-output-native
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public toast: EventEmitter<string> = new EventEmitter();
    @ViewChild('root', { static: true }) private root!: ElementRef<HTMLElement>;

    public at: number = 0;
    public held: boolean = false;
    public zoom: number = 1;
    public sideways: boolean = false;

    public yearDigits: string[] = [];
    public minutesText: string = '';
    public shownMinutes: number = 0;
    public shownAge: number = 0;
    public step?: RaceStep;
    public songTint: string = '';
    public artistTint: string = '';
    /** The picture to share, as a data: address. */
    public picture: string = '';
    public pictureFailed: boolean = false;
    private pictureStarted: boolean = false;

    public readonly eqColors = equalizerColors(EQ_BLOCKS);
    public readonly fmtTime = formatPlaytime;
    public readonly playsText = playsText;
    public readonly genreStyle = genreIconStyle;

    /** How long the story has been on, in ms. */
    private elapsed: number = 0;
    private heldSince: number = 0;
    private frame: number = 0;
    private lastFrame: number = 0;
    private readonly still: boolean = prefersLessMotion();
    private awake?: { release(): Promise<void> };
    private closed: boolean = false;

    public constructor(
        public media: StatsMediaService,
        private pictures: StatsPictureService,
        private zone: NgZone,
        private cd: ChangeDetectorRef,
    ) {
        media.photoFound$.pipe(takeUntilDestroyed()).subscribe(() => cd.markForCheck());
    }

    public get kind(): StoryKind {
        return this.recap.stories[this.at];
    }

    public ngOnInit(): void {
        this.yearDigits = String(this.recap.year).split('');
        this.minutesText = this.recap.minutes.toLocaleString('en-US');
        this.fit();
        void this.loadPicturesAsync();
        void this.stayAwakeAsync();
    }

    public ngAfterViewInit(): void {
        window.addEventListener('resize', this.onResize);
        document.addEventListener('visibilitychange', this.onVisible);
        this.go(0);
        this.zone.runOutsideAngular(() => (this.frame = requestAnimationFrame(this.onFrame)));
    }

    public ngOnDestroy(): void {
        this.closed = true;
        cancelAnimationFrame(this.frame);
        window.removeEventListener('resize', this.onResize);
        document.removeEventListener('visibilitychange', this.onVisible);
        void this.awake?.release().catch(() => undefined);
    }

    // ---- Going through them ----

    public hold(): void {
        this.heldSince = Date.now();
        this.held = true;
    }

    public release(): void {
        this.held = false;
    }

    /** A tap, or a screen reader's click. The click at the end of a long press isn't one. */
    public tap(by: number): void {
        const long = this.heldSince > 0 && Date.now() - this.heldSince > HOLD_MS;
        this.heldSince = 0;
        if (!long) this.go(this.at + by);
    }

    private go(to: number): void {
        this.at = Math.max(0, Math.min(this.recap.stories.length - 1, to));
        this.elapsed = this.still ? Number.MAX_SAFE_INTEGER : 0;
        this.follow();
        // Ready by the time its story comes.
        if (this.at >= this.recap.stories.length - 2) void this.makePictureAsync();
        this.cd.detectChanges();
        this.showProgress();
    }

    private onFrame = (now: number): void => {
        this.frame = requestAnimationFrame(this.onFrame);
        const passed = Math.min(MAX_FRAME_MS, now - (this.lastFrame || now));
        this.lastFrame = now;
        if (this.held || this.still) return;
        this.elapsed += passed;
        const length = storyMs(this.kind, this.recap);
        if (length > 0 && this.elapsed >= length) {
            this.zone.run(() => this.go(this.at + 1));
            return;
        }
        if (this.follow()) this.cd.detectChanges();
        this.showProgress();
    };

    /** Puts the counting numbers and the race where they are at this moment. True when something changed. */
    private follow(): boolean {
        const { recap, elapsed } = this;
        const before = `${this.shownMinutes}|${this.shownAge}|${this.step?.at}`;
        if (this.kind === 'minutes') this.shownMinutes = countUp(recap.minutes, elapsed, 200, 1700);
        if (this.kind === 'age' && recap.age) this.shownAge = countUp(recap.age.age, elapsed, 3400, 1500);
        if (this.kind === 'race' && recap.race) this.step = raceStepAt(recap.race, elapsed);
        return before !== `${this.shownMinutes}|${this.shownAge}|${this.step?.at}`;
    }

    private showProgress(): void {
        const bar = this.root.nativeElement.querySelector<HTMLElement>('.r-seg > .is-now');
        const length = storyMs(this.kind, this.recap);
        if (bar) bar.style.transform = `scaleX(${length > 0 ? Math.min(1, this.elapsed / length) : 1})`;
    }

    // ---- The screen ----

    private onResize = (): void => {
        this.fit();
        this.cd.detectChanges();
    };

    private fit(): void {
        const el = this.root.nativeElement;
        const width = el.clientWidth || window.innerWidth;
        const height = el.clientHeight || window.innerHeight;
        const style = getComputedStyle(el);
        const bars = (parseFloat(style.scrollMarginTop) || 0) + (parseFloat(style.scrollMarginBottom) || 0);
        const text = 1 + (Math.min(1.1, Math.max(1, measureTextScale())) - 1) * 0.6;
        this.sideways = width > height;
        this.zoom = Math.min(width / STAGE.width, (height - bars) / (STAGE.height * text));
    }

    private onVisible = (): void => {
        if (!document.hidden) void this.stayAwakeAsync();
    };

    /** Nobody touches the screen while the stories play, so it's kept on. */
    private async stayAwakeAsync(): Promise<void> {
        try {
            const lock = await (
                navigator as { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }
            ).wakeLock?.request('screen');
            if (this.closed) await lock?.release();
            else this.awake = lock;
        } catch {
            // The screen goes off when it usually does.
        }
    }

    // ---- Pictures ----

    private async loadPicturesAsync(): Promise<void> {
        const [song] = this.recap.songs;
        const [top, ...rest] = this.recap.artists;
        for (const a of rest) void this.media.requestPhoto(a.key, a.artist);
        const [cover, photo] = await Promise.all([
            this.media.coverUrlAsync(song?.path, 200),
            top ? this.media.requestPhoto(top.key, top.artist).catch(() => '') : '',
        ]);
        const artistUrl = photo || (await this.media.coverUrlAsync(top?.path, 200));
        [this.songTint, this.artistTint] = await Promise.all([this.tintAsync(cover), this.tintAsync(artistUrl)]);
        this.cd.markForCheck();
    }

    private async tintAsync(url: string): Promise<string> {
        const color = url ? await imageMainColorAsync(url) : undefined;
        return color ? heroTint(color) : '';
    }

    private async makePictureAsync(): Promise<void> {
        if (this.pictureStarted) return;
        this.pictureStarted = true;
        try {
            this.picture = `data:image/png;base64,${await this.pictures.makeRecapPngAsync(this.recap)}`;
        } catch {
            this.pictureFailed = true;
        }
        this.cd.markForCheck();
    }

    public async shareAsync(): Promise<void> {
        try {
            await DopamineNative.shareFile({ ...this.pictureFile(), title: `Share your ${this.recap.year} recap` });
        } catch {
            this.toast.emit("Couldn't share the picture");
        }
    }

    public async saveAsync(): Promise<void> {
        try {
            await DopamineNative.saveToDownloads({ ...this.pictureFile(), collection: 'pictures' });
            this.toast.emit('Saved to Pictures/Dopamine');
        } catch {
            this.toast.emit("Couldn't save the picture");
        }
    }

    private pictureFile(): { fileName: string; mimeType: string; base64: string } {
        return {
            fileName: `Dopamine recap ${this.recap.year}.png`,
            mimeType: 'image/png',
            base64: this.picture.substring(this.picture.indexOf(',') + 1),
        };
    }

    // ---- Words and figures ----

    public percent(ms: number): string {
        return percentOf(ms, this.recap.report);
    }

    /** "35 minutes", or "13h 51m" to fit beside the cover. */
    public songTime(ms: number): string {
        return ms < 3_570_000 ? longTime(ms) : formatPlaytime(ms);
    }

    /** Counted down: number 5 comes in first, number 1 last. */
    public songDelay(i: number): number {
        return 0.5 + (this.recap.songs.length - 1 - i) * 0.75 + (i === 0 ? 0.5 : 0);
    }
}
