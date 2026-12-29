import { Injectable } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { LyricsServiceBase } from '../../app/services/lyrics/lyrics.service.base';
import { OnlinePolicy } from '../../app/common/io/online-policy';
import { Logger } from '../../app/common/logger';
import { DopamineNative } from '../native';
import { ParsedLyrics, parseLrc } from './lrc';
import { LyricsLibraryService } from './lyrics-library.service';
import { MobileSettingsStore } from './mobile-settings.store';

export interface SongLyrics extends ParsedLyrics {
    /** The lyrics came from the song's .lrc file. */
    fromFile: boolean;
    /** Android won't let the app look for a .lrc file beside this song until its folder is allowed. */
    needsAccess: boolean;
    /** Nothing found, and online lookups wait for Wi-Fi. */
    waitingForWifi: boolean;
}

/**
 * Lyrics for the now playing screen: the .lrc file next to the song first (synced), then the ones
 * in the song's tags, then the ones saved earlier, then online. Lyrics with times in them are
 * synced wherever they came from. What's found is saved, for searching.
 */
@Injectable({ providedIn: 'root' })
export class MobileLyricsService {
    private folders?: string[];
    /** "Not now" on the Music folder prompt: not asked again until the app restarts. */
    public promptDismissed: boolean = false;

    public constructor(
        private lyricsService: LyricsServiceBase,
        private saved: LyricsLibraryService,
        private settings: MobileSettingsStore,
        private logger: Logger,
    ) {}

    public async getAsync(track: TrackModel): Promise<SongLyrics> {
        let needsAccess = false;
        try {
            const file = await DopamineNative.readLyricsFile({ path: track.path });
            needsAccess = !!file.needsAccess;
            const parsed = parseLrc(file.text ?? '');
            if (parsed.lines.length > 0) {
                void this.saved.keepAsync(track, file.text ?? '', file.fromTags ? 'tags' : 'file');
                return { ...parsed, fromFile: !file.fromTags, needsAccess, waitingForWifi: false };
            }
        } catch (e: unknown) {
            this.logger.warn(`Could not read the lyrics file: ${String(e)}`, 'MobileLyricsService', 'getAsync');
        }

        const online = this.settings.findLyricsOnline;
        let text = await this.saved.savedAsync(track);
        if (!text && online) text = await this.saved.lookUpAsync(track);
        if (!text && online) {
            const other = await this.lyricsService.getLyricsAsync(track);
            text = other?.plainText || (other?.textLines ?? []).join('\n');
            void this.saved.keepAsync(track, text, 'online');
        }
        const parsed = parseLrc(text);
        const waitingForWifi = parsed.lines.length === 0 && online && !(await OnlinePolicy.isAllowedAsync());
        return { ...parsed, fromFile: false, needsAccess, waitingForWifi };
    }

    /** The folders the app may read lyrics files from (cached). */
    public async foldersAsync(): Promise<string[]> {
        if (this.folders === undefined) {
            try {
                this.folders = (await DopamineNative.getLyricsFolders()).folders;
            } catch {
                this.folders = [];
            }
        }
        return this.folders;
    }

    /** Opens Android's folder picker; true once a folder was allowed. */
    public async pickFolderAsync(): Promise<boolean> {
        const r = await DopamineNative.pickLyricsFolder();
        if (r.granted) {
            this.folders = r.folders ?? undefined;
            void this.saved.foldersChangedAsync();
        }
        return r.granted;
    }

    public async forgetFoldersAsync(): Promise<void> {
        await DopamineNative.forgetLyricsFolders();
        this.folders = [];
    }
}
