import { Injectable, NgZone } from '@angular/core';
import { OnlinePolicy } from '../../app/common/io/online-policy';
import { songMainArtist, titleForLookup, UNKNOWN_ARTIST } from '../../app/common/utils/artist-names';
import { Logger } from '../../app/common/logger';
import { TrackModel } from '../../app/services/track/track-model';
import { DopamineNative } from '../native';
import { LyricMatch } from './lyrics-search';
import { LyricsCollector, LyricsSong } from './lyrics-collector';
import { PhoneLyricsStorage } from './lyrics-storage';
import { MobileLibraryService } from './mobile-library.service';
import { MobileSettingsStore } from './mobile-settings.store';

export interface LyricsProgress {
    total: number;
    /** Songs whose lyrics are saved. */
    withLyrics: number;
    checked: number;
}

/** How often the screen follows the collecting. */
const SHOW_EVERY_MS = 1000;
/** The app's start and first screen go first. */
const START_AFTER_MS = 8000;
const ANSWER_WITHIN_MS = 20_000;

/** The saved lyrics of the library: collected in the background, for searching and for now playing. */
@Injectable({ providedIn: 'root' })
export class LyricsLibraryService {
    private shownAt: number = 0;
    private showTimer?: ReturnType<typeof setTimeout>;
    private startTimer?: ReturnType<typeof setTimeout>;
    private last?: { key: string; hits: Array<{ song: TrackModel; match: LyricMatch }> };
    private counted?: { key: string; progress: LyricsProgress };
    /** Goes up as songs are checked, also when they turn out to have no lyrics. */
    private steps: number = 0;

    private collector: LyricsCollector = new LyricsCollector({
        storage: new PhoneLyricsStorage(),
        readAsync: async (paths) => (await DopamineNative.readLyricsOfSongs({ paths })).songs,
        getJsonAsync: (url) => this.getJsonAsync(url),
        mayLookUpAsync: () => this.mayLookUpAsync(),
        waitAsync: (ms) => new Promise((r) => setTimeout(r, ms)),
        now: () => Date.now(),
        changed: () => this.show(),
    });

    public constructor(
        private library: MobileLibraryService,
        private settings: MobileSettingsStore,
        private zone: NgZone,
        private logger: Logger,
    ) {}

    public get isCollecting(): boolean {
        return this.collector.isRunning && this.progress.checked < this.progress.total;
    }

    public get progress(): LyricsProgress {
        const online = this.settings.findLyricsOnline;
        const key = `${this.library.version}|${this.steps}|${online}`;
        if (this.counted?.key !== key) this.counted = { key, progress: this.collector.counts(this.library.tracks, online) };
        return this.counted.progress;
    }

    /** Collects missing lyrics once the app has started; asked again, the last time counts. */
    public collectSoon(afterMs: number = START_AFTER_MS): void {
        // Outside Angular: every song would redraw the screen otherwise.
        this.zone.runOutsideAngular(() => {
            clearTimeout(this.startTimer);
            this.startTimer = setTimeout(() => void this.collectAsync(), afterMs);
        });
    }

    private async collectAsync(): Promise<void> {
        try {
            await this.collector.runAsync(this.library.tracks.map((t) => this.songOf(t)));
        } catch (e: unknown) {
            this.logger.warn(`Could not collect lyrics: ${String(e)}`, 'LyricsLibraryService', 'collectAsync');
        }
    }

    /** The app may read lyrics files in another folder now. */
    public async foldersChangedAsync(): Promise<void> {
        await this.collector.readAllAgainAsync();
        this.collectSoon(0);
    }

    private show(): void {
        this.steps++;
        if (this.showTimer !== undefined) return;
        const wait = Math.max(0, this.shownAt + SHOW_EVERY_MS - Date.now());
        this.showTimer = setTimeout(() => {
            this.showTimer = undefined;
            this.shownAt = Date.now();
            // Entering Angular is what redraws the screen.
            this.zone.run(() => undefined);
        }, wait);
    }

    /** Reads the saved lyrics, so the first search has them. */
    public async loadAsync(): Promise<void> {
        await this.collector.loadAsync();
        this.show();
    }

    /** Songs with these words in their lyrics, best first. */
    public search(query: string): Array<{ song: TrackModel; match: LyricMatch }> {
        const key = `${this.library.version}|${this.collector.version}|${query}`;
        if (this.last?.key !== key) this.last = { key, hits: this.collector.search(this.library.tracks, query) };
        return this.last.hits;
    }

    // ---- For now playing ----

    /** Lyrics found online before. */
    public async savedAsync(track: TrackModel): Promise<string> {
        await this.collector.loadAsync();
        return this.collector.get(track.path)?.text ?? '';
    }

    /** Looks the song up online, if that may be done now. */
    public async lookUpAsync(track: TrackModel): Promise<string> {
        if (!(await this.mayLookUpAsync())) return '';
        try {
            return await this.collector.lookUpAsync(this.songOf(track));
        } catch {
            return '';
        }
    }

    public async keepAsync(track: TrackModel, text: string, source: 'file' | 'tags' | 'online'): Promise<void> {
        if (text.trim() === '') return;
        await this.collector.keepAsync(this.songOf(track), text.trim(), source);
        this.show();
    }

    private songOf(track: TrackModel): LyricsSong {
        const main = songMainArtist(track);
        const raw = track as unknown as { track: { dateFileModified?: number } };
        return {
            path: track.path,
            title: titleForLookup(track.rawTitle),
            artist: main !== UNKNOWN_ARTIST ? main : (track.rawFirstArtist ?? ''),
            seconds: Math.round(track.durationInMilliseconds / 1000),
            fileDate: raw.track.dateFileModified ?? 0,
        };
    }

    private async mayLookUpAsync(): Promise<boolean> {
        return this.settings.findLyricsOnline && (await OnlinePolicy.isAllowedAsync());
    }

    private async getJsonAsync(url: string): Promise<unknown> {
        const response = await Promise.race([
            fetch(url, { headers: { Accept: 'application/json', 'Lrclib-Client': 'Dopamine for Android' } }),
            // An answer that never comes would hold up all the songs after it.
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('LRCLIB timed out')), ANSWER_WITHIN_MS)),
        ]);
        // 404: not known. 400: a name LRCLIB can't use.
        if (response.status === 404 || response.status === 400) return undefined;
        if (!response.ok) throw new Error(`LRCLIB ${response.status}`);
        return response.json();
    }
}
