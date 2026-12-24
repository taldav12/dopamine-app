import { Component, ElementRef, EventEmitter, NgZone, OnDestroy, OnInit, Output } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { Subscription } from 'rxjs';
import { PlaybackService } from '../../app/services/playback/playback.service';
import { PlaybackProgress } from '../../app/services/playback/playback-progress';
import { LoopMode } from '../../app/services/playback/loop-mode';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileLyricsService } from './mobile-lyrics.service';
import { LyricLine, lineIndexAt } from './lrc';
import { MobileAlbumArtComponent } from './album-art.component';
import { MobileBridgeService } from './mobile-bridge.service';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';
import { SongVolumeService } from './song-volume.service';
import { SleepTimerService } from './sleep-timer.service';
import { MetadataService } from '../../app/services/metadata/metadata.service';
import { Constants } from '../../app/common/application/constants';
import { toFileUrl } from '../../app/common/utils/file-url';
import { prefersLessMotion, tween } from './tween';
import { ArtPalette, artPalette, isLightColor, mainColor } from './art-colors';

type Panel = 'cover' | 'lyrics' | 'queue';

/** Full-screen player: cover, progress, controls, lyrics and the queue. */
@Component({
    selector: 'app-mobile-now-playing',
    standalone: true,
    imports: [MobileAlbumArtComponent, CdkDropList, CdkDrag, CdkDragHandle],
    template: `
        <div class="m-np" [class.m-np--art]="!!art" [style]="artStyle">
            <div class="m-np__top">
                <button class="m-iconbtn" aria-label="Close" (click)="slideClosed()"><i class="las la-angle-down"></i></button>
                <div class="m-np__heading">
                    @if (panel === 'cover') {
                        <span class="m-np__label">Now playing</span>
                        <span class="m-np__from">{{ track?.albumTitle }}</span>
                    } @else {
                        <span class="m-np__from">{{ panel === 'lyrics' ? 'Lyrics' : 'Queue' }}</span>
                    }
                    @if (sleep.isOn) {
                        <button class="m-np__sleep" (click)="sleepTimer.emit()"><i class="las la-moon"></i>{{ sleep.statusText }}</button>
                    }
                </div>
                <button class="m-iconbtn" aria-label="Add to playlist" (click)="track && addToPlaylist.emit(track)"><i class="las la-plus"></i></button>
            </div>

            @if (track; as t) {
                <div class="m-np__body">
                    <app-mobile-album-art class="m-np__art" [class.is-covered]="panelSettled" [track]="t" [size]="800"></app-mobile-album-art>
                    @if (shownPanel !== 'cover') {
                        <div class="m-np__panel">
                            @if (shownPanel === 'lyrics') {
                                <div
                                    class="m-np__lyrics"
                                    [class.is-synced]="lyricsSynced"
                                    (touchstart)="lyricsTouched()"
                                    (wheel)="lyricsTouched()"
                                    (pointerdown)="lyricsTouched()"
                                >
                                    @if (lyricsNeedAccess && !mobileLyrics.promptDismissed) {
                                        <div class="m-lyrics__access">
                                            <i class="las la-folder-open"></i>
                                            <div>
                                                <div>Synced lyrics from the .lrc files beside your songs need access to your Music folder.</div>
                                                <div class="m-lyrics__access-buttons">
                                                    <button class="m-lyrics__allow" (click)="allowLyricsFolderAsync()">Allow access</button>
                                                    <button (click)="mobileLyrics.promptDismissed = true">Not now</button>
                                                </div>
                                            </div>
                                        </div>
                                    }
                                    @if (lyricsLoading) {
                                        <div class="m-empty">Looking for lyrics…</div>
                                    } @else if (lyricLines.length > 0) {
                                        @if (lyricsSynced) {
                                            <div class="m-lyrics">
                                                @for (l of lyricLines; track $index) {
                                                    <p
                                                        class="m-lyrics__line"
                                                        [class.is-now]="$index === lyricIndex"
                                                        [class.is-past]="$index < lyricIndex"
                                                        [class.is-gap]="!l.text"
                                                        (click)="seekToLyricAsync($index)"
                                                    >
                                                        {{ l.text || '♪' }}
                                                    </p>
                                                }
                                            </div>
                                        } @else {
                                            <pre>{{ lyrics }}</pre>
                                        }
                                    } @else {
                                        @if (lyricsWaitingForWifi) {
                                            <div class="m-empty">No lyrics in this song's file. Online lyrics load on Wi-Fi (see Settings).</div>
                                        } @else {
                                            <div class="m-empty">No lyrics found for this song.</div>
                                        }
                                    }
                                </div>
                            } @else {
                                <div
                                    class="m-np__queue"
                                    cdkDropList
                                    cdkDropListLockAxis="y"
                                    [class.is-dragging]="dragging"
                                    (cdkDropListDropped)="moveInQueue($event)"
                                >
                                    @for (q of playback.playbackQueue.tracks; track q.path + $index; let i = $index) {
                                        <div
                                            class="m-track"
                                            cdkDrag
                                            cdkDragPreviewContainer="parent"
                                            cdkDragBoundary=".m-np__queue"
                                            (cdkDragStarted)="dragging = true"
                                            [class.m-track--playing]="q.path === t.path"
                                            (click)="playQueued(q)"
                                        >
                                            <div class="m-track__lead">{{ i + 1 }}</div>
                                            <div class="m-track__text">
                                                <div class="m-track__title">{{ q.title }}</div>
                                                <div class="m-track__sub">
                                                    @if (volumeBadge(q); as b) {
                                                        <span class="m-volbadge"><i class="las la-volume-up"></i>{{ b }}</span>
                                                    }
                                                    {{ library.performerOf(q) }}
                                                </div>
                                            </div>
                                            <button class="m-iconbtn" aria-label="Remove from queue" (click)="$event.stopPropagation(); playback.removeFromQueue([q])">
                                                <i class="las la-times"></i>
                                            </button>
                                            <div class="m-np__grip" cdkDragHandle aria-label="Drag to move" (click)="$event.stopPropagation()">
                                                <i class="las la-grip-lines"></i>
                                            </div>
                                        </div>
                                    }
                                </div>
                            }
                        </div>
                    }
                </div>

                <div class="m-np__info">
                    <div class="m-np__text">
                        <div class="m-np__title">{{ t.title }}</div>
                        <div class="m-np__sub">{{ library.performerOf(t) }}</div>
                    </div>
                    <button class="m-iconbtn m-iconbtn--accent" [attr.aria-label]="t.love === 1 ? 'Remove from favorites' : 'Add to favorites'" (click)="bridge.toggleLove(t)">
                        <i class="la-heart" [class.las]="t.love === 1" [class.lar]="t.love !== 1"></i>
                    </button>
                </div>

                <div class="m-np__progress">
                    <input
                        type="range"
                        min="0"
                        max="1000"
                        [value]="seeking ?? pendingSeek ?? sliderValue"
                        (input)="seeking = +$any($event.target).value"
                        (change)="seekAsync(+$any($event.target).value)"
                        aria-label="Position"
                    />
                    <div class="m-np__times">
                        <span>{{ elapsedLabel }}</span>
                        <span>{{ time(progress.totalSeconds) }}</span>
                    </div>
                </div>

                <div class="m-np__controls">
                    <button class="m-iconbtn" [class.is-on]="playback.isShuffled" aria-label="Shuffle" (click)="playback.toggleIsShuffled()"><i class="las la-random"></i></button>
                    <button class="m-iconbtn m-iconbtn--big" aria-label="Previous" (click)="playback.playPreviousAsync()"><i class="las la-step-backward"></i></button>
                    <button class="m-play" [attr.aria-label]="playback.canPause ? 'Pause' : 'Play'" (click)="playback.togglePlaybackAsync()">
                        <i class="las" [class.la-pause]="playback.canPause" [class.la-play]="!playback.canPause"></i>
                    </button>
                    <button class="m-iconbtn m-iconbtn--big" aria-label="Next" (click)="playback.playNextAsync()"><i class="las la-step-forward"></i></button>
                    <button class="m-iconbtn" [class.is-on]="playback.loopMode !== loopNone" aria-label="Repeat" (click)="playback.toggleLoopMode()">
                        <i class="las la-redo-alt"></i>@if (playback.loopMode === loopOne) {<sup>1</sup>}
                    </button>
                </div>

                <div class="m-np__panels">
                    <button
                        class="m-np__sleepbtn"
                        [class.is-on]="sleep.isOn"
                        [attr.aria-label]="sleep.isOn ? 'Sleep timer, ' + sleep.statusText : 'Sleep timer'"
                        (click)="sleepTimer.emit()"
                    >
                        <i class="las la-moon"></i>
                    </button>
                    <div class="m-header__spacer"></div>
                    <button [class.is-on]="panel === 'lyrics'" aria-label="Lyrics" (click)="togglePanel('lyrics')"><i class="las la-microphone-alt"></i></button>
                    <button [class.is-on]="songVolumes.isAdjusted(t.path)" aria-label="Song volume" (click)="songVolume.emit(t)"><i class="las la-volume-up"></i></button>
                    <button [class.is-on]="panel === 'queue'" aria-label="Queue" (click)="togglePanel('queue')"><i class="las la-stream"></i></button>
                </div>
            }
        </div>
    `,
})
export class MobileNowPlayingComponent implements OnInit, OnDestroy {
    @Output() public close: EventEmitter<void> = new EventEmitter();
    @Output() public addToPlaylist: EventEmitter<TrackModel> = new EventEmitter();
    /** Open the song volume sheet for this song. */
    @Output() public songVolume: EventEmitter<TrackModel> = new EventEmitter();
    /** Open the sleep timer sheet. */
    @Output() public sleepTimer: EventEmitter<void> = new EventEmitter();

    public panel: Panel = 'cover';
    /** The panel on screen: behind `panel` while the old one is still sliding down. */
    public shownPanel: Panel = 'cover';
    /** Lyrics or queue are all the way up, so the cover behind them is hidden. */
    public panelSettled: boolean = false;
    /** How far the panel is up, from 0 to 1. */
    private panelUp: number = 0;
    private stopPanelSlide?: () => void;
    private stopClosing?: () => void;
    public progress: PlaybackProgress = new PlaybackProgress(0, 0);
    public seeking?: number;
    // Where the slider was let go, held until playback reports the new position.
    public pendingSeek?: number;
    private pendingTarget: number = 0;
    private pendingUntil: number = 0;
    public lyrics: string = '';
    public lyricsLoading: boolean = false;
    // No lyrics because online lookups are limited to Wi-Fi and the phone is on mobile data.
    public lyricsWaitingForWifi: boolean = false;
    /** The lines, with their times when the lyrics are synced. */
    public lyricLines: LyricLine[] = [];
    public lyricsSynced: boolean = false;
    /** The synced line being sung (-1 before the first). */
    public lyricIndex: number = -1;
    /** The app may not look for a .lrc file beside this song yet. */
    public lyricsNeedAccess: boolean = false;
    private lyricsClock?: number;
    private lyricsGlide?: number;
    /** How far the lyrics are slid down part way through a glide, in px. */
    private lyricsSlide: number = 0;
    private userScrolledAt: number = 0;
    /** A queue song is being dragged; taps that end a drag don't play anything. */
    public dragging: boolean = false;
    public readonly loopNone = LoopMode.None;
    public readonly loopOne = LoopMode.One;
    private lyricsFor: string = '';
    private subscriptions: Subscription = new Subscription();
    private removeBack?: () => void;

    public constructor(
        public playback: PlaybackService,
        public library: MobileLibraryService,
        public bridge: MobileBridgeService,
        public mobileLyrics: MobileLyricsService,
        private zone: NgZone,
        private host: ElementRef<HTMLElement>,
        public songVolumes: SongVolumeService,
        private mobileSettings: MobileSettingsStore,
        public sleep: SleepTimerService,
        private metadata: MetadataService,
    ) {}

    /** Colors taken from the cover (undefined: the theme's own). */
    public art?: ArtPalette;
    private artFor: string = '';
    private artCache: Map<string, ArtPalette | null> = new Map();

    public get artStyle(): Record<string, string> {
        return this.art ? { '--np-bg': this.art.background, '--np-tone': this.art.tone, '--np-on-tone': this.art.onTone } : {};
    }

    private async updateArtColorsAsync(): Promise<void> {
        const t = this.track;
        if (!t || !this.mobileSettings.artColors) {
            this.artFor = '';
            this.art = undefined;
            return;
        }
        const key = t.albumKey || t.path;
        if (key === this.artFor) return;
        this.artFor = key;
        let palette = this.artCache.get(key);
        if (palette === undefined) {
            palette = (await this.readArtPaletteAsync(t)) ?? null;
            this.artCache.set(key, palette);
        }
        if (this.artFor === key) this.art = palette ?? undefined;
    }

    /** The cover's colors: it's drawn small on a canvas and its main color picked. */
    private async readArtPaletteAsync(t: TrackModel): Promise<ArtPalette | undefined> {
        try {
            const cached = this.metadata.getAlbumArtworkPath(t.albumKey);
            let url = cached ? toFileUrl(cached) : '';
            if (!url) url = await this.metadata.createAlbumImageUrlAsync(t, 64);
            if (!url || url === Constants.emptyImage) return undefined;
            const img = new Image();
            img.src = url;
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 32;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return undefined;
            ctx.drawImage(img, 0, 0, 32, 32);
            const color = mainColor(ctx.getImageData(0, 0, 32, 32).data);
            if (!color) return undefined;
            const np = this.host.nativeElement.querySelector<HTMLElement>('.m-np');
            const light = np ? isLightColor(getComputedStyle(np).backgroundColor) : false;
            return artPalette(color, light);
        } catch {
            // No cover, or one that can't be read: the theme's colors.
            return undefined;
        }
    }

    /** "140%" next to songs whose own volume was changed, if the badges are switched on. */
    public volumeBadge(t: TrackModel): string {
        return this.mobileSettings.songVolumeBadges && this.songVolumes.isAdjusted(t.path) ? `${this.songVolumes.get(t.path)}%` : '';
    }

    public get track(): TrackModel | undefined {
        return this.playback.currentTrack;
    }

    public get elapsedLabel(): string {
        const held = this.seeking ?? this.pendingSeek;
        return this.time(held !== undefined ? (held / 1000) * this.progress.totalSeconds : this.progress.progressSeconds);
    }

    public get sliderValue(): number {
        return this.progress.totalSeconds > 0 ? Math.round((1000 * this.progress.progressSeconds) / this.progress.totalSeconds) : 0;
    }

    public ngOnInit(): void {
        this.progress = this.playback.progress ?? this.progress;
        this.subscriptions.add(
            this.playback.progressChanged$.subscribe((p) => {
                this.progress = p;
                if (this.pendingSeek !== undefined && (Math.abs(p.progressSeconds - this.pendingTarget) < 2 || Date.now() > this.pendingUntil)) {
                    this.pendingSeek = undefined;
                }
            }),
        );
        this.subscriptions.add(
            this.playback.playbackStarted$.subscribe(() => {
                void this.updateArtColorsAsync();
                if (this.panel === 'lyrics') void this.loadLyricsAsync();
                if (this.panel === 'queue') this.scrollQueueToCurrent(true);
            }),
        );
        void this.updateArtColorsAsync();
        this.removeBack = this.bridge.pushBackHandler(() => {
            if (this.panel !== 'cover') {
                this.showPanel('cover');
                return true;
            }
            return false;
        });
    }

    public ngOnDestroy(): void {
        this.subscriptions.unsubscribe();
        this.removeBack?.();
        this.stopLyricsClock();
        this.stopPanelSlide?.();
        this.stopClosing?.();
    }

    /** Slides the whole screen down, then closes it. */
    public slideClosed(): void {
        if (this.stopClosing) return;
        const el = this.host.nativeElement.querySelector<HTMLElement>('.m-np');
        if (!el) {
            this.close.emit();
            return;
        }
        const fade = prefersLessMotion();
        el.style.animation = 'none';
        el.style.willChange = 'transform, opacity';
        this.zone.runOutsideAngular(() => {
            this.stopClosing = tween(
                fade ? 180 : 340,
                (p) => {
                    if (fade) el.style.opacity = `${1 - p}`;
                    else el.style.transform = `translate3d(0, ${100 * p}%, 0)`;
                },
                () => this.zone.run(() => this.close.emit()),
            );
        });
    }

    public playQueued(q: TrackModel): void {
        if (this.dragging) return;
        void this.playback.playQueuedTrackAsync(q);
    }

    /** A song was dragged to a new place in the queue. */
    public moveInQueue(e: CdkDragDrop<unknown>): void {
        this.playback.reorderQueue(e.previousIndex, e.currentIndex);
        // The click that follows letting go must not play the song.
        setTimeout(() => (this.dragging = false), 50);
    }

    public togglePanel(p: 'lyrics' | 'queue'): void {
        this.showPanel(this.panel === p ? 'cover' : p);
    }

    /** Slides lyrics or the queue up over the cover, or back down. One makes way before the other comes up. */
    private showPanel(p: Panel): void {
        this.panel = p;
        this.stopLyricsClock();
        this.panelSettled = false;
        if (p === 'lyrics') void this.loadLyricsAsync();
        if (p === 'cover' || (this.shownPanel !== 'cover' && this.shownPanel !== p)) {
            this.slidePanel(0, () => {
                this.shownPanel = p;
                if (p !== 'cover') this.raisePanel();
            });
        } else {
            this.shownPanel = p;
            this.raisePanel();
        }
    }

    private raisePanel(): void {
        if (this.shownPanel === 'queue') this.scrollQueueToCurrent(false);
        // Wait for Angular to render the lines.
        if (this.shownPanel === 'lyrics') setTimeout(() => this.followLyrics());
        this.slidePanel(1, () => (this.panelSettled = true));
    }

    /** Moves the panel from wherever it is now, so a quick second tap turns it around mid-way. */
    private slidePanel(to: 0 | 1, done: () => void): void {
        this.stopPanelSlide?.();
        const from = this.panelUp;
        const fade = prefersLessMotion();
        this.zone.runOutsideAngular(() => {
            this.stopPanelSlide = tween(
                to === 1 ? 360 : 240,
                (p) => {
                    this.panelUp = from + (to - from) * p;
                    this.placePanel(fade);
                },
                () => {
                    this.zone.run(done);
                    // A panel that just took over starts at the bottom, not in full view for a frame.
                    this.placePanel(fade);
                },
            );
        });
    }

    private placePanel(fade: boolean): void {
        const up = this.panelUp;
        const panel = this.host.nativeElement.querySelector<HTMLElement>('.m-np__panel')?.firstElementChild as HTMLElement | null | undefined;
        if (panel) {
            // Nothing left behind once it's up: a transform would get in the way of dragging songs.
            panel.style.transform = up < 1 && !fade ? `translate3d(0, ${100 * (1 - up)}%, 0)` : '';
            panel.style.opacity = up < 1 ? `${fade ? up : Math.min(1, up * 2)}` : '';
        }
        const cover = this.host.nativeElement.querySelector<HTMLElement>('.m-np__art');
        if (cover) {
            // The cover is gone before the panel's text reaches most of it.
            cover.style.opacity = up > 0 ? `${Math.max(0, 1 - up * 1.6)}` : '';
            cover.style.transform = up > 0 && !fade ? `scale(${1 - 0.08 * up})` : '';
        }
    }

    /**
     * Puts the playing song at the top of the queue list. Near the end of the queue the list
     * can't scroll that far, so it simply stops at the bottom with the song further down.
     */
    private scrollQueueToCurrent(smooth: boolean): void {
        // Wait for Angular to render the list (and the new playing highlight).
        setTimeout(() => {
            const list = this.host.nativeElement.querySelector<HTMLElement>('.m-np__queue');
            const row = list?.querySelector<HTMLElement>('.m-track--playing');
            if (!list || !row) return;
            const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
            list.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
        });
    }

    private async loadLyricsAsync(): Promise<void> {
        const t = this.track;
        if (!t || this.lyricsFor === t.path) return;
        this.lyricsFor = t.path;
        this.lyricsLoading = true;
        this.lyrics = '';
        this.lyricLines = [];
        this.lyricsSynced = false;
        this.lyricIndex = -1;
        this.lyricsWaitingForWifi = false;
        this.stopLyricsClock();
        try {
            const result = await this.mobileLyrics.getAsync(t);
            if (this.lyricsFor !== t.path) return;
            this.lyricLines = result.lines;
            this.lyricsSynced = result.synced;
            this.lyrics = result.lines.map((l) => l.text).join('\n');
            this.lyricsNeedAccess = result.needsAccess;
            if (result.waitingForWifi) {
                this.lyricsWaitingForWifi = true;
                this.lyricsFor = ''; // look again next time, maybe on Wi-Fi by then
            }
        } catch {
            this.lyrics = '';
            this.lyricLines = [];
        } finally {
            this.lyricsLoading = false;
        }
        this.followLyrics();
    }

    /** Starts following the song, once the synced lyrics are both loaded and on screen. */
    private followLyrics(): void {
        if (!this.lyricsSynced || this.panel !== 'lyrics' || this.shownPanel !== 'lyrics' || this.lyricsFor !== this.track?.path) return;
        this.userScrolledAt = 0;
        this.startLyricsClock(true);
    }

    /**
     * Synced lyrics follow the song: every frame the line being sung is looked up (the position is
     * worked out from the clock, so this is cheap), and the moment it changes it's highlighted and
     * glided to (unless the list was just scrolled by hand).
     */
    private startLyricsClock(jump: boolean): void {
        this.stopLyricsClock();
        let first = jump;
        this.zone.runOutsideAngular(() => {
            const update = (): void => {
                // A little early: a line lights up as it starts rather than just after.
                const index = lineIndexAt(this.lyricLines, this.playback.audioPlayer.progressSeconds + 0.2);
                if (index !== this.lyricIndex || first) {
                    this.zone.run(() => (this.lyricIndex = index));
                    this.scrollToLyric(first);
                    first = false;
                }
                this.lyricsClock = requestAnimationFrame(update);
            };
            update();
        });
    }

    private stopLyricsClock(): void {
        if (this.lyricsClock !== undefined) cancelAnimationFrame(this.lyricsClock);
        this.lyricsClock = undefined;
        this.stopLyricsGlide();
    }

    public lyricsTouched(): void {
        this.userScrolledAt = Date.now();
        // A finger on the list takes over from the glide straight away.
        this.stopLyricsGlide();
    }

    /**
     * Ends a glide where it is: the list is scrolled to the spot the eye currently sees and the
     * slide is dropped, so nothing jumps.
     */
    private stopLyricsGlide(): void {
        if (this.lyricsGlide !== undefined) cancelAnimationFrame(this.lyricsGlide);
        this.lyricsGlide = undefined;
        const list = this.host.nativeElement.querySelector<HTMLElement>('.m-np__lyrics');
        const content = list?.querySelector<HTMLElement>('.m-lyrics');
        if (list && content && this.lyricsSlide !== 0) {
            const seen = list.scrollTop - this.lyricsSlide;
            content.style.transform = '';
            list.scrollTop = seen;
        }
        this.lyricsSlide = 0;
    }

    private scrollToLyric(instant: boolean): void {
        if (!instant && Date.now() - this.userScrolledAt < 4000) return;
        const list = this.host.nativeElement.querySelector<HTMLElement>('.m-np__lyrics');
        const content = list?.querySelector<HTMLElement>('.m-lyrics');
        const lines = list?.querySelectorAll<HTMLElement>('.m-lyrics__line');
        if (!list || !content || !lines || lines.length === 0) return;
        // Already moving: carry on without easing in again, so quick lines don't stop and start.
        const moving = this.lyricsGlide !== undefined;
        if (this.lyricsGlide !== undefined) cancelAnimationFrame(this.lyricsGlide);
        this.lyricsGlide = undefined;
        // Where the eye sees the list now, counting a glide that's still going.
        const seen = list.scrollTop - this.lyricsSlide;
        const line = lines[Math.max(0, this.lyricIndex)];
        // The line's place in the scrolled list, leaving out the slide.
        const lineTop = line.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - this.lyricsSlide;
        const to = Math.max(0, Math.min(lineTop - list.clientHeight * 0.35, list.scrollHeight - list.clientHeight));
        const distance = to - seen;
        if (instant || Math.abs(distance) < 1) {
            this.lyricsSlide = 0;
            content.style.transform = '';
            list.scrollTop = to;
            return;
        }
        // The list jumps to the new line at once and the lyrics are slid back to where they were
        // with a transform, then the slide is eased to nothing frame by frame. A transform moves in
        // fractions of a pixel (scrolling moves in whole pixels, which stuttered at the slow start),
        // and it's driven from here rather than by a CSS transition so it runs on every phone.
        // A new line mid-glide starts from wherever the lyrics are on screen at that moment.
        list.scrollTop = to;
        // The phone rounds the scroll to its pixels, so slide by where it really landed.
        const slide = list.scrollTop - seen;
        const duration = Math.min(1100, 650 + Math.abs(slide) * 1.5);
        this.lyricsSlide = slide;
        content.style.transform = `translate3d(0, ${slide}px, 0)`;
        // A fresh glide starts its clock on the first frame drawn, so a busy moment can't skip its gentle start.
        let start: number | undefined = moving ? performance.now() : undefined;
        this.zone.runOutsideAngular(() => {
            const step = (now: number): void => {
                start ??= now;
                const t = Math.min(1, (now - start) / duration);
                // Ease in-out (cubic): starts gently, settles gently. Ease out only when already moving.
                const eased = moving ? 1 - Math.pow(1 - t, 3) : t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
                this.lyricsSlide = slide * (1 - eased);
                content.style.transform = t < 1 ? `translate3d(0, ${this.lyricsSlide}px, 0)` : '';
                this.lyricsGlide = t < 1 ? requestAnimationFrame(step) : undefined;
            };
            this.lyricsGlide = requestAnimationFrame(step);
        });
    }

    /** Tap a line to play from there. */
    public async seekToLyricAsync(index: number): Promise<void> {
        const line = this.lyricLines[index];
        const total = this.playback.audioPlayer.totalSeconds || this.progress.totalSeconds;
        if (!line || !(total > 0)) return;
        this.userScrolledAt = 0;
        this.lyricIndex = index;
        this.scrollToLyric(false);
        await this.playback.skipByFractionOfTotalSecondsAsync(Math.min(line.time / total, 0.999));
        this.progress = this.playback.getCurrentProgress();
    }

    public async allowLyricsFolderAsync(): Promise<void> {
        if (await this.mobileLyrics.pickFolderAsync()) {
            this.lyricsNeedAccess = false;
            this.lyricsFor = '';
            await this.loadLyricsAsync();
        }
    }

    public async seekAsync(value: number): Promise<void> {
        this.pendingSeek = value;
        this.pendingTarget = (value / 1000) * this.progress.totalSeconds;
        this.pendingUntil = Date.now() + 2500;
        this.seeking = undefined;
        await this.playback.skipByFractionOfTotalSecondsAsync(value / 1000);
        // Show the new position straight away rather than at the next progress update.
        this.progress = this.playback.getCurrentProgress();
    }

    public time(seconds: number): string {
        const s = Math.max(0, Math.floor(seconds || 0));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
}
