import { Injectable, NgZone } from '@angular/core';
import { App } from '@capacitor/app';
import { Subscription } from 'rxjs';
import { PlaybackService } from '../../app/services/playback/playback.service';
import { MetadataService } from '../../app/services/metadata/metadata.service';
import { TrackModel } from '../../app/services/track/track-model';
import { DopamineNative, MediaButton } from '../native';
import { songMainArtist } from '../../app/common/utils/artist-names';
import { MobileSettingsStore } from './mobile-settings.store';
import { SongVolumeService } from './song-volume.service';
import { MobileLibraryService } from './mobile-library.service';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');

/**
 * Connects Dopamine's playback to the Android side: buttons pressed in the notification, on
 * the lock screen or on a widget, and keeping the home screen widgets up to date.
 */
@Injectable({ providedIn: 'root' })
export class MobileBridgeService {
    private started: boolean = false;
    private subscriptions: Subscription = new Subscription();
    private artworkFor: string = '';
    private artworkBase64: string | undefined;
    private backHandlers: Array<() => boolean> = [];

    public constructor(
        private playback: PlaybackService,
        private metadata: MetadataService,
        private zone: NgZone,
        private mobileSettings: MobileSettingsStore,
        private songVolumes: SongVolumeService,
        private library: MobileLibraryService,
    ) {}

    public async startAsync(): Promise<void> {
        if (this.started) return;
        this.started = true;

        // The player needs every song's own volume before it plays anything.
        await this.songVolumes.sendToPlayerAsync();
        await DopamineNative.addListener('mediaButton', (e) => this.zone.run(() => void this.handleButtonAsync(e.button)));

        this.subscriptions.add(this.playback.playbackStarted$.subscribe(() => void this.updateWidgetsAsync()));
        this.subscriptions.add(this.playback.playbackPaused$.subscribe(() => void this.updateWidgetsAsync()));
        this.subscriptions.add(this.playback.playbackResumed$.subscribe(() => void this.updateWidgetsAsync()));
        this.subscriptions.add(this.playback.playbackStopped$.subscribe(() => void this.updateWidgetsAsync()));
        this.subscriptions.add(this.playback.playbackSkipped$.subscribe(() => void this.updateWidgetsAsync()));
        this.subscriptions.add(this.metadata.loveSaved$.subscribe(() => void this.updateWidgetsAsync()));

        try {
            await App.addListener('backButton', () => this.zone.run(() => this.handleBack()));
            await App.addListener('resume', () => this.zone.run(() => void this.onResumeAsync()));
        } catch {
            // Not running on Android (browser preview)
        }

        // Also when the page itself becomes visible again (and in the browser preview).
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') this.zone.run(() => void this.playback.syncWithNativePlayerAsync());
            this.logResumeTiming();
        });

        await this.runPendingLaunchActionAsync();
        await this.applyCarLovesAsync();
        await this.updateWidgetsAsync();
    }

    private hiddenAt: number = 0;

    /**
     * For finding the black screens on return: how long the app was away, and how long after
     * this page woke up it drew its first frame (adb logcat | findstr DopamineResume).
     */
    private logResumeTiming(): void {
        if (document.visibilityState !== 'visible') {
            this.hiddenAt = Date.now();
            return;
        }
        const awaySeconds = this.hiddenAt > 0 ? Math.round((Date.now() - this.hiddenAt) / 1000) : -1;
        const wokeAt = performance.now();
        requestAnimationFrame(() =>
            requestAnimationFrame(() =>
                console.info(`[DopamineResume] away ${awaySeconds}s, first frame ${Math.round(performance.now() - wokeAt)} ms after waking`),
            ),
        );
    }

    /** Screens register a handler; the latest one that returns true consumes the back press. */
    public pushBackHandler(handler: () => boolean): () => void {
        this.backHandlers.push(handler);
        return () => (this.backHandlers = this.backHandlers.filter((h) => h !== handler));
    }

    private handleBack(): void {
        for (let i = this.backHandlers.length - 1; i >= 0; i--) {
            if (this.backHandlers[i]()) return;
        }
        void App.minimizeApp();
    }

    /**
     * Back on screen: the music may have moved on while Android had the app asleep (widget,
     * lock screen, songs ending). Catch up with the player first, then do what was tapped.
     */
    private async onResumeAsync(): Promise<void> {
        await this.playback.syncWithNativePlayerAsync();
        await this.applyCarLovesAsync();
        await this.updateWidgetsAsync();
        await this.runPendingLaunchActionAsync();
    }

    /** Hearts tapped in the car (or on the lock screen) while the app wasn't running: save them now. */
    private async applyCarLovesAsync(): Promise<void> {
        let loves: Array<{ path: string; loved: boolean }>;
        try {
            loves = (await DopamineNative.carTakePendingLoves()).loves;
        } catch {
            return;
        }
        if (loves.length === 0) return;
        const byPath = new Map(this.library.tracks.map((t) => [t.path, t]));
        for (const l of loves) {
            const track = byPath.get(l.path);
            const love = l.loved ? 1 : 0;
            if (!track || track.love === love) continue;
            track.love = love;
            this.metadata.saveTrackLove(track);
            // The queue holds its own copy of the playing song.
            const playing = this.playback.currentTrack;
            if (playing && playing !== track && playing.path === l.path) playing.love = love;
        }
    }

    private async runPendingLaunchActionAsync(): Promise<void> {
        const { action } = await DopamineNative.getPendingLaunchAction();
        if (action) await this.handleButtonAsync(action as MediaButton);
    }

    public async handleButtonAsync(button: MediaButton | string): Promise<void> {
        switch (button) {
            case 'next':
                await this.playback.playNextAsync();
                break;
            case 'previous':
                await this.playback.playPreviousAsync();
                break;
            case 'playPause':
                await this.playback.togglePlaybackAsync();
                break;
            case 'toggleShuffle':
                this.playback.toggleIsShuffled();
                await this.updateWidgetsAsync();
                break;
            case 'toggleLove':
                this.toggleLove(this.playback.currentTrack);
                break;
            default:
                // Widget progress bar: "seek0" to "seek9" jump to that tenth of the song.
                if (/^seek\d$/.test(button) && this.playback.currentTrack) {
                    await this.playback.skipByFractionOfTotalSecondsAsync((Number(button.substring(4)) + 0.5) / 10);
                }
        }
    }

    public toggleLove(track: TrackModel | undefined): void {
        if (track == undefined) return;
        track.love = track.love === 1 ? 0 : 1;
        this.metadata.saveTrackLove(track);
    }

    public async updateWidgetsAsync(): Promise<void> {
        const track = this.playback.currentTrack;
        try {
            if (track && this.artworkFor !== track.path) {
                this.artworkFor = track.path;
                this.artworkBase64 = await this.artworkBase64Async(track);
            }
            await DopamineNative.updateWidgets({
                path: track?.path ?? '',
                title: track?.title ?? '',
                artist: track ? songMainArtist(track) : '',
                album: track?.albumTitle ?? '',
                artworkBase64: track ? this.artworkBase64 : undefined,
                isPlaying: this.playback.isPlaying && this.playback.canPause,
                isLoved: track?.love === 1,
                isShuffle: this.playback.isShuffled,
                positionMs: Math.round(this.playback.audioPlayer.progressSeconds * 1000),
                durationMs: track?.durationInMilliseconds ?? 0,
                backgroundOpacity: this.mobileSettings.widgetOpacity,
            });
        } catch {
            // Widgets are best effort
        }
    }

    // The Android side reads covers embedded in the file by itself. This sends the cover the
    // app has stored for the album (for example one downloaded from Last.fm), for files without one.
    private async artworkBase64Async(track: TrackModel): Promise<string | undefined> {
        const cached = this.metadata.getAlbumArtworkPath(track.albumKey);
        const bytes: Uint8Array | undefined = cached ? vfs.getFileBytes(cached) : undefined;
        return bytes ? this.bytesToBase64(bytes) : undefined;
    }

    private bytesToBase64(bytes: Uint8Array): string {
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        return btoa(binary);
    }
}
