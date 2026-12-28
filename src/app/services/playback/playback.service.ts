import { PlayCounter } from './play-counter';
import { AppConfig } from '../../../environments/environment';
import { PlayHistoryService } from '../play-history/play-history.service';
import { Injectable } from '@angular/core';
import { Observable, Subject, Subscription } from 'rxjs';
import { Logger } from '../../common/logger';
import { MathExtensions } from '../../common/math-extensions';
import { AlbumModel } from '../album/album-model';
import { ArtistModel } from '../artist/artist-model';
import { ArtistType } from '../artist/artist-type';
import { GenreModel } from '../genre/genre-model';
import { PlaylistModel } from '../playlist/playlist-model';
import { TrackModel } from '../track/track-model';
import { TrackModels } from '../track/track-models';
import { LoopMode } from './loop-mode';
import { PlaybackProgress } from './playback-progress';
import { PlaybackStarted } from './playback-started';
import { Queue } from './queue';
import { TrackServiceBase } from '../track/track.service.base';
import { PlaylistServiceBase } from '../playlist/playlist.service.base';
import { SettingsBase } from '../../common/settings/settings.base';
import { NotificationServiceBase } from '../notification/notification.service.base';
import { TrackSorter } from '../../common/sorting/track-sorter';
import { QueuePersister } from './queue-persister';
import { QueueRestoreInfo } from './queue-restore-info';
import { AudioPlayerFactory } from './audio-player/audio-player.factory';
import { IAudioPlayer, TransitionReason } from './audio-player/i-audio-player';
import { MediaSessionService } from '../media-session/media-session.service';
import { Track } from '../../data/entities/track';
import { FileFormats } from '../../common/application/file-formats';
import { Constants } from '../../common/application/constants';
import { DialogServiceBase } from '../dialog/dialog.service.base';
import { FileAccessBase } from '../../common/io/file-access.base';

@Injectable({ providedIn: 'root' })
export class PlaybackService {
    private progressChanged: Subject<PlaybackProgress> = new Subject();
    private playbackStarted: Subject<PlaybackStarted> = new Subject();
    private playbackPaused: Subject<void> = new Subject();
    private playbackResumed: Subject<void> = new Subject();
    private playbackStopped: Subject<void> = new Subject();
    private playbackSkipped: Subject<void> = new Subject();
    private trackSkipped: Subject<TrackModel> = new Subject();
    private _progress: PlaybackProgress = new PlaybackProgress(0, 0);
    private _volume: number = 0;
    private _loopMode: LoopMode = LoopMode.None;
    private _isShuffled: boolean = false;
    private _isPlaying: boolean = false;
    private _canPause: boolean = false;
    private _canResume: boolean = true;
    private _volumeBeforeMute: number = 0;
    private _playbackSpeed: number = 1;
    private _progressInterval: number = 0;
    private subscription: Subscription = new Subscription();
    private _audioPlayer: IAudioPlayer;
    private _preloadTimeoutId: NodeJS.Timeout | number | undefined;
    private _queueSaveTimeoutId: NodeJS.Timeout | number | undefined;
    // Phone app: the next pass through the queue, planned ahead so the native player can carry on
    // into it by itself while the app sleeps. `basis` is the queue order it was planned after.
    // Phone app: the pass through the queue before this one, once the queue has started over, so
    // "previous" on its first song goes back to the song that played before it.
    private _lastRound?: { queue: TrackModel[]; isShuffled: boolean; order: readonly TrackModel[] };
    private _nextRound?: { basis: TrackModel[]; isShuffled: boolean; tracks: TrackModel[] };
    /** Phone app: how many songs ahead the native player gets. Enough to skip on practically forever. */
    private static readonly nativeUpcomingCount: number = 1000;
    private static readonly nativePreviousCount: number = 30;
    /** Phone app: after this many unplayable songs in a row the music stops (the memory card is out, say). */
    private static readonly maxUnplayableInARow: number = 10;
    /** A song that broke off before this wasn't really heard, so it leaves no trace in the stats. */
    private static readonly heardMilliseconds: number = 5000;
    private _unplayableInARow: number = 0;

    public constructor(
        private audioPlayerFactory: AudioPlayerFactory,
        private trackService: TrackServiceBase,
        private playlistService: PlaylistServiceBase,
        private notificationService: NotificationServiceBase,
        private dialogService: DialogServiceBase,
        private mediaSessionService: MediaSessionService,
        private queuePersister: QueuePersister,
        private fileAccess: FileAccessBase,
        private trackSorter: TrackSorter,
        private queue: Queue,
        private mathExtensions: MathExtensions,
        private settings: SettingsBase,
        private logger: Logger,
        private playHistory: PlayHistoryService,
    ) {
        this._audioPlayer = this.audioPlayerFactory.create();
        this.initializeSubscriptions();
        this.applyVolumeFromSettings();
        this._audioPlayer.setPlaybackRate(this._playbackSpeed);
        if (AppConfig.mobile) {
            this.followVisibility();
        }
    }

    public get playbackQueue(): TrackModels {
        const trackModels: TrackModels = new TrackModels();

        if (this.queue.tracks != undefined) {
            // Add tracks to playback queue in playback order so that the user can see what is coming next in the queue
            for (const track of this.queue.tracksInPlaybackOrder) {
                trackModels.addTrack(track);
            }
        }

        return trackModels;
    }

    /** The queue in playback order. The same list until the queue changes. */
    public get queuedTracks(): readonly TrackModel[] {
        return this.queue.tracksInPlaybackOrder;
    }

    public get audioPlayer(): IAudioPlayer {
        return this._audioPlayer;
    }

    public get volume(): number {
        return this._volume;
    }

    public set volume(v: number) {
        this.applyVolume(v);
    }

    public get playbackSpeed(): number {
        return this._playbackSpeed;
    }

    public set playbackSpeed(v: number) {
        const clampedSpeed: number = Math.min(3, Math.max(0.5, v));
        const playbackSpeed: number = Math.round((clampedSpeed - 0.5) / 0.05) * 0.05 + 0.5;
        this._playbackSpeed = Math.round(playbackSpeed * 100) / 100;
        this._audioPlayer.setPlaybackRate(this._playbackSpeed);
        this.updateMediaSessionPlaybackState();
    }

    public get progress(): PlaybackProgress {
        return this._progress;
    }

    public get loopMode(): LoopMode {
        return this._loopMode;
    }

    public get isPlaying(): boolean {
        return this._isPlaying;
    }

    public get isShuffled(): boolean {
        return this._isShuffled;
    }

    public get canPause(): boolean {
        return this._canPause;
    }

    public get canResume(): boolean {
        return this._canResume;
    }

    public currentTrack: TrackModel | undefined;
    private playCounter: PlayCounter = new PlayCounter();

    public progressChanged$: Observable<PlaybackProgress> = this.progressChanged.asObservable();
    public playbackStarted$: Observable<PlaybackStarted> = this.playbackStarted.asObservable();
    public playbackPaused$: Observable<void> = this.playbackPaused.asObservable();
    public playbackResumed$: Observable<void> = this.playbackResumed.asObservable();
    public playbackStopped$: Observable<void> = this.playbackStopped.asObservable();
    public playbackSkipped$: Observable<void> = this.playbackSkipped.asObservable();
    /** Phone app: a song that can't be played (its file is broken or gone) was passed over. */
    public trackSkipped$: Observable<TrackModel> = this.trackSkipped.asObservable();

    public async enqueueAndPlayTracksAsync(tracksToEnqueue: TrackModel[]): Promise<void> {
        if (tracksToEnqueue.length === 0) {
            return;
        }

        this.queue.setTracks(tracksToEnqueue, this.isShuffled);
        this.scheduleQueueSave();

        // Play first track in queue (will be a random track if queue is shuffled)
        const firstTrack: TrackModel | undefined = this.queue.getFirstTrack();

        if (firstTrack != undefined) {
            await this.stopAndPlayAsync(firstTrack, false);
        }
    }

    public async enqueueAndPlayTracksStartingFromGivenTrackAsync(tracksToEnqueue: TrackModel[], trackToPlay: TrackModel): Promise<void> {
        if (tracksToEnqueue.length === 0) {
            return;
        }

        if (trackToPlay == undefined) {
            return;
        }

        const enqueuedTracks: TrackModel[] = this.queue.setTracks(tracksToEnqueue, this.isShuffled);
        this.scheduleQueueSave();
        const enqueuedTrackToPlay: TrackModel = enqueuedTracks.filter((x) => x.path === trackToPlay.path)[0];
        await this.stopAndPlayAsync(enqueuedTrackToPlay, false);
    }

    public async enqueueAndPlayArtistAsync(artistToPlay: ArtistModel, artistType: ArtistType): Promise<void> {
        const tracksForArtists: TrackModels = this.trackService.getTracksForArtists([artistToPlay], artistType);
        const orderedTracks: TrackModel[] = this.trackSorter.sortByAlbum(tracksForArtists.tracks);
        await this.enqueueAndPlayTracksAsync(orderedTracks);
    }

    public async enqueueAndPlayGenreAsync(genreToPlay: GenreModel): Promise<void> {
        const tracksForGenre: TrackModels = this.trackService.getTracksForGenres([genreToPlay.name]);
        const orderedTracks: TrackModel[] = this.trackSorter.sortByAlbum(tracksForGenre.tracks);
        await this.enqueueAndPlayTracksAsync(orderedTracks);
    }

    public async enqueueAndPlayAlbumAsync(albumToPlay: AlbumModel): Promise<void> {
        const tracksForAlbum: TrackModels = this.trackService.getTracksForAlbums([albumToPlay.albumKey]);
        const orderedTracks: TrackModel[] = this.trackSorter.sortByAlbum(tracksForAlbum.tracks);
        await this.enqueueAndPlayTracksAsync(orderedTracks);
    }

    public async enqueueAndPlayPlaylistAsync(playlistToPlay: PlaylistModel): Promise<void> {
        const tracksForPlaylist: TrackModels = await this.playlistService.getTracksAsync([playlistToPlay]);
        await this.enqueueAndPlayTracksAsync(tracksForPlaylist.tracks);
    }

    public async addTracksToQueueAsync(tracksToAdd: TrackModel[]): Promise<void> {
        if (tracksToAdd.length === 0) {
            return;
        }

        this.queue.addTracks(tracksToAdd);
        this.scheduleQueueSave();
        this.refreshUpcomingOnMobile();
        await this.notifyOfTracksAddedToPlaybackQueueAsync(tracksToAdd.length);
    }

    /** "Play next": the songs play right after the current one, then the queue carries on. */
    public async playTracksNextAsync(tracksToAdd: TrackModel[]): Promise<void> {
        if (tracksToAdd.length === 0) {
            return;
        }
        if (this.currentTrack == undefined) {
            await this.enqueueAndPlayTracksAsync(tracksToAdd);
            return;
        }

        this.queue.insertTracksAfter(this.currentTrack, tracksToAdd);
        this.scheduleQueueSave();
        this.refreshUpcomingOnMobile();
    }

    public async addArtistToQueueAsync(artistToAdd: ArtistModel, artistType: ArtistType): Promise<void> {
        const tracksForArtists: TrackModels = this.trackService.getTracksForArtists([artistToAdd], artistType);
        const orderedTracks: TrackModel[] = this.trackSorter.sortByAlbum(tracksForArtists.tracks);
        await this.addTracksToQueueAsync(orderedTracks);
    }

    public async addGenreToQueueAsync(genreToAdd: GenreModel): Promise<void> {
        if (genreToAdd == undefined) {
            return;
        }

        const tracksForGenre: TrackModels = this.trackService.getTracksForGenres([genreToAdd.name]);
        const orderedTracks: TrackModel[] = this.trackSorter.sortByAlbum(tracksForGenre.tracks);
        await this.addTracksToQueueAsync(orderedTracks);
    }

    public async addAlbumToQueueAsync(albumToAdd: AlbumModel): Promise<void> {
        const tracksForAlbum: TrackModels = this.trackService.getTracksForAlbums([albumToAdd.albumKey]);
        const orderedTracks: TrackModel[] = this.trackSorter.sortByAlbum(tracksForAlbum.tracks);
        await this.addTracksToQueueAsync(orderedTracks);
    }

    public async addPlaylistToQueueAsync(playlistToAdd: PlaylistModel): Promise<void> {
        if (playlistToAdd == undefined) {
            return;
        }

        const tracksForPlaylist: TrackModels = await this.playlistService.getTracksAsync([playlistToAdd]);
        await this.addTracksToQueueAsync(tracksForPlaylist.tracks);
    }

    public removeFromQueue(tracksToRemove: TrackModel[]): void {
        if (tracksToRemove.length === 0) {
            return;
        }

        this.queue.removeTracks(tracksToRemove);
        this.scheduleQueueSave();
        this.refreshUpcomingOnMobile();
    }

    /** Removes one song from the queue. Call the result to put it back where it was. */
    public removeFromQueueWithUndo(trackToRemove: TrackModel): () => void {
        const tracks: TrackModel[] = this.queue.tracks;
        const place = this.queue.getPlaceOf(trackToRemove);
        this.removeFromQueue([trackToRemove]);

        return () => {
            // Something else was played since: the song has no place in the new queue.
            if (this.queue.tracks !== tracks) {
                return;
            }

            this.queue.putBack(trackToRemove, place);
            this.scheduleQueueSave();
            this.refreshUpcomingOnMobile();
        };
    }

    public clearQueue(): void {
        this.queue.removeTracks(this.queue.tracks);
        this.scheduleQueueSave();
        this.refreshUpcomingOnMobile();
    }

    public reorderQueue(previousIndex: number, currentIndex: number): void {
        this.queue.moveTrackInPlaybackOrder(previousIndex, currentIndex);
        this.scheduleQueueSave();
        this.refreshUpcomingOnMobile();
    }

    public async playQueuedTrackAsync(trackToPlay: TrackModel): Promise<void> {
        await this.stopAndPlayAsync(trackToPlay, false);
    }

    public toggleLoopMode(): void {
        const oldLoopMode: LoopMode = this._loopMode;

        if (this._loopMode === LoopMode.None) {
            this._loopMode = LoopMode.All;
            this.settings.playbackControlsLoop = 2;
        } else if (this._loopMode === LoopMode.All) {
            this._loopMode = LoopMode.One;
            this.settings.playbackControlsLoop = 1;
        } else {
            this._loopMode = LoopMode.None;
            this.settings.playbackControlsLoop = 0;
        }

        this.refreshUpcomingOnMobile();
        this.logger.info(`Toggled loopMode from ${oldLoopMode} to ${this._loopMode}`, 'PlaybackService', 'toggleLoopMode');
    }

    public toggleIsShuffled(): void {
        this._isShuffled = !this._isShuffled;
        this._lastRound = undefined;

        if (this._isShuffled) {
            this.queue.shuffle();
            this.settings.playbackControlsShuffle = 1;
        } else {
            this.queue.unShuffle();
            this.settings.playbackControlsShuffle = 0;
        }

        this.scheduleQueueSave();
        this.refreshUpcomingOnMobile();

        this.logger.info(`Toggled isShuffled from ${!this._isShuffled} to ${this._isShuffled}`, 'PlaybackService', 'toggleIsShuffled');
    }

    public forceShuffled(): void {
        this._isShuffled = true;
        this._lastRound = undefined;
        this.queue.shuffle();
        this.scheduleQueueSave();
        this.refreshUpcomingOnMobile();

        this.logger.info(`Forced isShuffled`, 'PlaybackService', 'forceShuffled');
    }

    public pause(): void {
        this.audioPlayer.pause();
        this.postPause();
    }

    private postPause() {
        // Counts the song now if it was due since the last tick.
        this.tickPlayCounter();
        this.playCounter.setPlaying(false);
        this._canPause = false;
        this._canResume = true;
        this.pauseUpdatingProgress();
        this.updateMediaSessionPlaybackState();
        this.playbackPaused.next();

        if (this.currentTrack != undefined) {
            this.logger.info(`Pausing '${this.currentTrack.path}'`, 'PlaybackService', 'pause');
        }
    }

    public async resumeAsync(): Promise<void> {
        if (!this.isPlaying) {
            const trackToResume: TrackModel | undefined = this.currentTrack ?? this.queue.getFirstTrack();

            if (trackToResume != undefined) {
                await this.stopAndPlayAsync(trackToResume, false);
                return;
            }

            return;
        }

        await this.audioPlayer.resumeAsync();
        // The player may already have reported that it's playing (see nativePlayingChanged).
        if (this._canResume) {
            this.postResume();
        }
    }

    private postResume(at?: number): void {
        this.playCounter.setPlaying(true, at);

        this._canPause = true;
        this._canResume = false;
        this.startUpdatingProgress();
        this.playbackResumed.next();

        if (this.currentTrack != undefined) {
            this.logger.info(`Resuming '${this.currentTrack.path}'`, 'PlaybackService', 'resume');
        }
    }

    /**
     * Phone: the native player started or stopped by itself or from outside the app (notification,
     * lock screen, widget, headphones, a call, another app playing). Listening time follows the
     * player exactly, using the time the player reported (the app may have been asleep), and the
     * app shows paused or playing to match.
     */
    private nativePlayingChanged(e: { isPlaying: boolean; playWhenReady: boolean; at: number }): void {
        if (this.currentTrack == undefined || !this._isPlaying) {
            return;
        }

        this.playCounter.setPlaying(e.isPlaying, e.at);

        if (!e.playWhenReady && this._canPause) {
            this.postPause();
        } else if (e.playWhenReady && e.isPlaying && this._canResume) {
            this.postResume(e.at);
        }
    }

    public async playPreviousAsync(): Promise<void> {
        let trackToPlay: TrackModel | undefined;

        if (this.currentTrack != undefined && this.audioPlayer.progressSeconds > 3) {
            trackToPlay = this.currentTrack;
        } else {
            trackToPlay = this.goToTrackBefore();
        }

        // At the start of the queue there's no song before this one: play it again from the
        // beginning, rather than stopping and leaving an empty Now playing screen.
        trackToPlay ??= this.currentTrack;

        if (trackToPlay != undefined) {
            await this.stopAndPlayAsync(trackToPlay, true);

            return;
        }

        this.stop();
    }

    /** The song before the current one, without restarting the current song first (the mini player's swipe). */
    public get trackBeforeCurrent(): TrackModel | undefined {
        if (this.currentTrack == undefined) {
            return undefined;
        }

        return this.findTrackBefore();
    }

    private findTrackBefore(): TrackModel | undefined {
        const lastRound: readonly TrackModel[] = this.lastRoundIfAtStart();
        if (lastRound.length > 0) {
            return lastRound[lastRound.length - 1];
        }

        return this.queue.getPreviousTrack(this.currentTrack, this.loopMode === LoopMode.All);
    }

    /** The song before the current one, with the queue back in the order it had when that song played. */
    private goToTrackBefore(): TrackModel | undefined {
        const previous: TrackModel | undefined = this.findTrackBefore();
        this.returnToLastRoundIfAtStart();

        return previous;
    }

    /** The previous pass through the queue, when the current song is the first of this one. */
    private lastRoundIfAtStart(): readonly TrackModel[] {
        if (this.currentTrack == undefined || this.queue.getPlaybackOrderIndex(this.currentTrack) !== 0) {
            return [];
        }

        return this.lastRoundOrder();
    }

    /** The previous pass through the queue; empty when the queue hasn't started over, or is a new one. */
    private lastRoundOrder(): readonly TrackModel[] {
        if (this._lastRound == undefined || this._lastRound.queue !== this.queue.tracks) {
            return [];
        }
        if (!this._lastRound.isShuffled) {
            return this.queue.tracksInPlaybackOrder;
        }

        // Without the songs removed from the queue since.
        const inQueue: Set<TrackModel> = new Set(this.queue.tracks);

        return this._lastRound.order.filter((t: TrackModel): boolean => inQueue.has(t));
    }

    private returnToLastRoundIfAtStart(): void {
        const lastRound: readonly TrackModel[] = this.lastRoundIfAtStart();
        if (lastRound.length === 0) {
            return;
        }

        const thisRound: TrackModel[] = [...this.queue.tracksInPlaybackOrder];
        const wasShuffled: boolean = this._lastRound!.isShuffled;
        this._lastRound = undefined;
        // Songs added since aren't in the old order: then the queue keeps the order it has now.
        if (wasShuffled && this.queue.setPlaybackOrder([...lastRound])) {
            // Playing on from here comes to the same songs again.
            this._nextRound = { basis: [...lastRound], isShuffled: true, tracks: thisRound };
        }
        this.scheduleQueueSave();
    }

    /** The song "next" would play, looked up without changing the queue (the mini player's swipe). */
    public get trackAfterCurrent(): TrackModel | undefined {
        if (this.currentTrack == undefined) {
            return undefined;
        }

        if (!AppConfig.mobile) {
            return this.queue.getNextTrack(this.currentTrack, this.loopMode === LoopMode.All);
        }

        const next: TrackModel | undefined = this.queue.getNextTrack(this.currentTrack, false);
        if (next != undefined || this.queue.numberOfTracks === 0) {
            return next;
        }

        const round: TrackModel[] = this.plannedNextRound();
        if (this._isShuffled && round.length > 1 && round[0] === this.currentTrack) {
            return round[1];
        }

        return round[0];
    }

    /** Plays the song before the current one, even when the current one has played for a while. */
    public async playTrackBeforeCurrentAsync(): Promise<void> {
        const previous: TrackModel | undefined = this.currentTrack != undefined ? this.goToTrackBefore() : undefined;
        if (previous != undefined) {
            await this.stopAndPlayAsync(previous, true);
        }
    }

    /**
     * The song after the current one. On the phone app the queue never runs dry: after the last
     * song it starts over from the top, reshuffled first when shuffle is on (loop "all" included,
     * so every pass through the queue gets a fresh order). Desktop keeps Dopamine's behaviour.
     */
    private getTrackAfterCurrent(): TrackModel | undefined {
        const allowWrapAround: boolean = this.loopMode === LoopMode.All;
        if (!AppConfig.mobile) {
            return this.queue.getNextTrack(this.currentTrack, allowWrapAround);
        }

        const next: TrackModel | undefined = this.queue.getNextTrack(this.currentTrack, false);
        if (next != undefined || this.queue.numberOfTracks === 0) {
            return next;
        }

        this.startNextRound();

        return this.queue.getFirstTrack();
    }

    /**
     * Phone app: the queue reached its end and starts over. With shuffle on it gets the order
     * planned earlier (the one the native player was already given), so the app and the player agree.
     */
    private startNextRound(): void {
        this._lastRound = { queue: this.queue.tracks, isShuffled: this._isShuffled, order: this.queue.tracksInPlaybackOrder };
        if (this._isShuffled) {
            const planned: TrackModel[] = this.plannedNextRound();
            this._nextRound = undefined;
            if (!this.queue.setPlaybackOrder(planned)) {
                this.queue.shuffle();
            }
            // Don't start the new round with the song that just ended.
            if (this.queue.numberOfTracks > 1 && this.queue.getFirstTrack() === this.currentTrack) {
                this.queue.moveTrackInPlaybackOrder(0, this.queue.numberOfTracks - 1);
            }
            this.scheduleQueueSave();
            this.logger.info('Reached the end of the queue: reshuffled and starting over', 'PlaybackService', 'startNextRound');
        } else {
            this.logger.info('Reached the end of the queue: starting over', 'PlaybackService', 'startNextRound');
        }
    }

    /** The order of the next pass through the queue: reshuffled when shuffle is on. */
    private plannedNextRound(): TrackModel[] {
        const order: TrackModel[] = [...this.queue.tracksInPlaybackOrder];
        const planned = this._nextRound;
        if (
            planned != undefined &&
            planned.isShuffled === this._isShuffled &&
            planned.basis.length === order.length &&
            planned.basis.every((t: TrackModel, i: number): boolean => t === order[i])
        ) {
            return planned.tracks;
        }

        let tracks: TrackModel[] = order;
        if (this._isShuffled) {
            tracks = this.queue.getShuffledTracks();
            // Don't start the new round with the song that ends this one.
            if (tracks.length > 1 && tracks[0] === order[order.length - 1]) {
                tracks.push(tracks.shift()!);
            }
        }
        this._nextRound = { basis: order, isShuffled: this._isShuffled, tracks };

        return tracks;
    }

    public async playNextAsync(): Promise<void> {
        this.increaseCountersForCurrentTrackBasedOnProgress();

        const trackToPlay: TrackModel | undefined = this.getTrackAfterCurrent();

        if (trackToPlay != undefined) {
            await this.stopAndPlayAsync(trackToPlay, false);

            return;
        }

        this.stop();
    }

    public async skipByFractionOfTotalSecondsAsync(fractionOfTotalSeconds: number): Promise<void> {
        const seconds: number = fractionOfTotalSeconds * this.audioPlayer.totalSeconds;
        await this.skipToSecondsAsync(seconds);
    }

    private async skipToSecondsAsync(seconds: number): Promise<void> {
        this.playCounter.markSeeked();
        await this.audioPlayer.skipToSecondsAsync(seconds);
        this._progress = this.getCurrentProgress();
        this.updateMediaSessionPlaybackState();
        this.playbackSkipped.next();
    }

    public async togglePlaybackAsync(): Promise<void> {
        if (this.canPause) {
            this.pause();
        } else {
            await this.resumeAsync();
        }
    }

    public async stopIfPlayingAsync(track: TrackModel): Promise<void> {
        if (this.currentTrack != undefined && this.currentTrack.path === track.path) {
            if (this.queue.numberOfTracks === 1) {
                this.stop();
            } else {
                await this.playNextAsync();
            }
        }
    }

    public toggleMute(): void {
        if (this._volume === 0) {
            this.applyVolume(this._volumeBeforeMute > 0 ? this._volumeBeforeMute : 0.5);
        } else {
            this._volumeBeforeMute = this._volume;
            this.applyVolume(0);
        }
    }

    private async stopAndPlayAsync(trackToPlay: TrackModel, isPlayingPreviousTrack: boolean): Promise<void> {
        // Another song was picked: the one playing stops here (if not settled already).
        this.increaseCountersForCurrentTrackBasedOnProgress();
        this.audioPlayer.stop();
        this.logger.info(`Stopping '${this.currentTrack?.path ?? ''}'`, 'PlaybackService', 'stopAndPlay');

        await this.playAsync(trackToPlay, isPlayingPreviousTrack);
    }

    private async playAsync(trackToPlay: TrackModel, isPlayingPreviousTrack: boolean): Promise<void> {
        await this.audioPlayer.playAsync(trackToPlay);
        this.postPlay(trackToPlay, isPlayingPreviousTrack);

        if (this.audioPlayer.isPaused) {
            // pause() was called while the track was starting
            this.postPause();
        }
    }

    private postPlay(trackToPlay: TrackModel, isPlayingPreviousTrack: boolean, startedAt?: number): void {
        this.currentTrack = trackToPlay;
        this._isPlaying = true;
        this._canPause = true;
        this._canResume = false;

        this.applyEffectiveVolumeForCurrentTrack();
        this.logReplayGainAtTrackStart(trackToPlay);

        void this.mediaSessionService.setMetadataAsync(trackToPlay);

        this.playCounter.start(
            trackToPlay.path,
            trackToPlay.durationInMilliseconds,
            this.audioPlayer.progressSeconds * 1000,
            !this.audioPlayer.isPaused,
            startedAt,
        );

        this.startUpdatingProgress();
        this.playbackStarted.next(new PlaybackStarted(trackToPlay, isPlayingPreviousTrack));

        this.logger.info(`Playing '${this.currentTrack.path}'`, 'PlaybackService', 'play');

        if (AppConfig.mobile) {
            // Remember the song, so a restart (Android may close the app) comes back to it.
            this.scheduleQueueSave();
        }

        this.preloadNextTrackAfterDelay();
    }

    /**
     * The songs after the current one in playback order, up to `max`. Past the end of the queue
     * the list goes on with the next pass through it (as the phone app starts over there).
     */
    private upcomingTracks(max: number): TrackModel[] {
        if (this.queue.numberOfTracks === 0) {
            return [];
        }
        const inQueue: boolean = this.currentTrack != undefined && this.queue.getPlaybackOrderIndex(this.currentTrack) >= 0;
        const rest: TrackModel[] = inQueue
            ? this.queue.getTracksAfter(this.currentTrack, max)
            : this.queue.tracksInPlaybackOrder.slice(0, max);
        if (rest.length >= max) {
            return rest;
        }

        return [...rest, ...this.plannedNextRound().slice(0, max - rest.length)];
    }

    /**
     * The songs playPreviousAsync() would go back through, nearest last, up to `max`: none at the
     * start of the queue, unless it has started over or repeats.
     */
    private songsBeforeCurrent(max: number): TrackModel[] {
        const order: readonly TrackModel[] = this.queue.tracksInPlaybackOrder;
        const index: number = this.currentTrack != undefined ? this.queue.getPlaybackOrderIndex(this.currentTrack) : -1;
        if (index < 0) {
            return order.slice(0, 1);
        }

        const before: TrackModel[] = order.slice(Math.max(0, index - max), index);
        if (before.length >= max) {
            return before;
        }

        let earlier: readonly TrackModel[] = this.lastRoundOrder();
        if (earlier.length === 0 && this.loopMode === LoopMode.All) {
            earlier = order.slice(index);
        }

        return [...earlier.slice(before.length - max), ...before];
    }

    /**
     * Phone app: the native player gets the next songs of the queue, so it keeps playing through
     * them by itself even when Android puts the app to sleep in the background. Called whenever
     * the song or the queue changes, so the list always matches the queue.
     */
    private refreshUpcomingOnMobile(): boolean {
        if (!AppConfig.mobile || this._audioPlayer.preloadUpcoming == undefined) {
            return false;
        }
        if (this.currentTrack == undefined) {
            return true;
        }
        if (this._preloadTimeoutId !== undefined && this._preloadTimeoutId !== null) {
            clearTimeout(this._preloadTimeoutId);
        }
        this._audioPlayer.preloadUpcoming(this.loopMode === LoopMode.One ? [] : this.upcomingTracks(PlaybackService.nativeUpcomingCount));
        this._audioPlayer.setSongsBefore?.(this.songsBeforeCurrent(PlaybackService.nativePreviousCount));
        return true;
    }

    private preloadNextTrackAfterDelay(): void {
        if (this.refreshUpcomingOnMobile()) {
            return;
        }

        if (this.loopMode === LoopMode.One) {
            return;
        }

        // On the phone the round after the last song is decided when it ends (it may be reshuffled),
        // so nothing is preloaded past the end of the queue.
        const nextTrack: TrackModel | undefined = this.queue.getNextTrack(
            this.currentTrack,
            this.loopMode === LoopMode.All && !AppConfig.mobile,
        );

        if (nextTrack) {
            if (this._preloadTimeoutId !== undefined && this._preloadTimeoutId !== null) {
                clearTimeout(this._preloadTimeoutId);
            }
            this._preloadTimeoutId = setTimeout(
                () => {
                    if (this.currentTrack === undefined) {
                        return;
                    }
                    this._audioPlayer.preloadNext(nextTrack);
                    this.logger.info(`Preloaded '${nextTrack.path}'`, 'PlaybackService', 'preloadNextTrackAfterDelay');
                },
                this.settings.useCrossfade ? 500 : 2000,
            ); // Preload sooner when using crossfade to ensure crossfade is ready
        }
    }

    private stop(): void {
        this._unplayableInARow = 0;
        this.playCounter.setPlaying(false);
        this.audioPlayer.stop();
        this._isPlaying = false;
        this._canPause = false;
        this._canResume = true;
        this.stopUpdatingProgress();

        if (this.currentTrack != undefined) {
            this.logger.info(`Stopping '${this.currentTrack.path}'`, 'PlaybackService', 'stop');
        }

        this.currentTrack = undefined;
        this.mediaSessionService.clearMetadata();
        this.playbackStopped.next();
    }

    /**
     * Fully stops playback and resets progress to the start, keeping the current track so that a subsequent resumeAsync() restarts it from the beginning.
     */
    public stopPlayback(): void {
        if (this.currentTrack == undefined) {
            return;
        }

        this.audioPlayer.stop();
        this._isPlaying = false;
        this._canPause = false;
        this._canResume = true;
        this.stopUpdatingProgress();
        this.mediaSessionService.clearMetadata();

        this.logger.info(`Stopping playback for '${this.currentTrack.path}'`, 'PlaybackService', 'stopPlayback');

        this.playbackStopped.next();
    }

    private async playbackFinishedHandlerAsync(): Promise<void> {
        if (this.currentTrack != undefined) {
            this.logger.info(`Track finished: '${this.currentTrack.path}'`, 'PlaybackService', 'playbackFinishedHandler');
        }

        this.settleCurrentTrack(true);

        if (this.loopMode === LoopMode.One) {
            if (this.currentTrack != undefined) {
                await this.playAsync(this.currentTrack, false);
            }

            return;
        }

        const trackToPlay: TrackModel | undefined = this.getTrackAfterCurrent();

        if (trackToPlay != undefined) {
            await this.playAsync(trackToPlay, false);

            return;
        }

        this.stop();
    }

    private async playbackFailedHandlerAsync(audioFilePath: string): Promise<void> {
        if (AppConfig.mobile) {
            // The player can fail while the song is still being started: let that finish first.
            await new Promise<void>((resolve) => setTimeout(resolve));
            if (audioFilePath !== this.currentTrack?.path) {
                return; // Another song was picked meanwhile.
            }
            if (!this.audioPlayer.isPaused && (await this.skipUnplayableTrackAsync())) {
                return;
            }
        }

        const extension: string = this.fileAccess.getFileExtension(audioFilePath);

        if (extension === FileFormats.m4a) {
            await this.dialogService.cannotPlayM4aFileAsync();
        } else {
            await this.dialogService.cannotPlayAudioFileAsync();
        }

        this.stop();
    }

    /** Phone app: goes on to the next song. Returns false when there is none to try. */
    private async skipUnplayableTrackAsync(): Promise<boolean> {
        const unplayable: TrackModel | undefined = this.currentTrack;
        this.settleUnplayableTrack();
        if (this._unplayableInARow >= PlaybackService.maxUnplayableInARow) {
            return false;
        }

        const next: TrackModel | undefined = this.getTrackAfterCurrent();
        if (next == undefined || next === unplayable) {
            return false;
        }

        this.reportSkipped(unplayable);
        await this.stopAndPlayAsync(next, false);

        return true;
    }

    private reportSkipped(track: TrackModel | undefined): void {
        if (track != undefined) {
            this.trackSkipped.next(track);
        }
    }

    /** The current song turned out to be unplayable, at its start or partway through. */
    private settleUnplayableTrack(at?: number): void {
        if (this.currentTrack == undefined) {
            return;
        }

        this.logger.warn(`Cannot play '${this.currentTrack.path}'`, 'PlaybackService', 'settleUnplayableTrack');
        if (this.playCounter.listenedMilliseconds < PlaybackService.heardMilliseconds) {
            this.playCounter.finish(false, at);
            this._unplayableInARow++;
        } else {
            this.settleCurrentTrack(false, at);
            this._unplayableInARow = 1;
        }
    }

    private async playingPreloadedTrackHandler(preloadedTrack: TrackModel): Promise<void> {
        // The player reports when the song really changed; after a sleep in the background that
        // can be well before now, and play counts should follow the real times.
        const at: number | undefined = this._audioPlayer.lastTransitionAt;
        // The phone's player also handles next/previous from the widget and lock screen itself;
        // those count as skips, not as songs heard to the end.
        const reason: TransitionReason = this._audioPlayer.lastTransitionReason ?? 'auto';
        if (reason === 'error') {
            this.settleUnplayableTrack(at);
            this.reportSkipped(this.currentTrack);
        } else {
            this.settleCurrentTrack(reason === 'auto', at);
            this._unplayableInARow = 0;
        }

        if (reason === 'auto' && this.loopMode === LoopMode.One && this.currentTrack != undefined) {
            await this.playAsync(this.currentTrack, false);
            return;
        }

        // The native player went back past the start of the queue, into the pass before this one.
        if (reason === 'previous') {
            this.returnToLastRoundIfAtStart();
        }

        // The native player went on past the end of the queue into the next pass (planned earlier).
        if (
            AppConfig.mobile &&
            reason !== 'previous' &&
            this.currentTrack != undefined &&
            this.queue.getPlaybackOrderIndex(this.currentTrack) >= 0 &&
            this.queue.getNextTrack(this.currentTrack, false) == undefined
        ) {
            this.startNextRound();
        }

        this.postPlay(preloadedTrack, reason === 'previous', at);
    }

    private increaseCountersForCurrentTrackBasedOnProgress(): void {
        // The player is still on the song, so where it stopped is known.
        this.settleCurrentTrack(false, undefined, this.audioPlayer.progressSeconds * 1000);
    }

    /**
     * Called when the current song stops: it finished (completed=true) or the user moved on.
     * Counts it as played or skipped, following PlayCounter's rules, and logs the listen for the
     * stats (listening time and skip ratio). `endPositionMs`: where in the song it stopped, if known.
     */
    private settleCurrentTrack(completed: boolean, at?: number, endPositionMs?: number): void {
        if (this.currentTrack == undefined || this.playCounter.currentPath !== this.currentTrack.path) {
            this.logger.info(
                `Nothing to count: current='${this.currentTrack?.path}' counter='${this.playCounter.currentPath}'`,
                'PlaybackService',
                'settleCurrentTrack',
            );
            return;
        }

        const outcome = this.playCounter.finish(completed, at);
        const listened = this.playCounter.listenedMilliseconds;
        this.logger.info(
            `'${this.currentTrack.path}' stopped (completed=${completed}) after ${Math.round(listened / 1000)}s of listening: ${outcome}`,
            'PlaybackService',
            'settleCurrentTrack',
        );

        if (outcome === 'played') {
            this.recordPlayForCurrentTrack();
        } else if (outcome === 'skipped' && !completed) {
            this.increaseSkipCountForCurrentTrack();
        }

        if (outcome !== 'none') {
            try {
                this.playHistory.recordListen(this.currentTrack, {
                    startedAt: this.playCounter.startedAt,
                    listenedMs: listened,
                    durationMs: this.playCounter.durationMilliseconds || this.currentTrack.durationInMilliseconds,
                    endPositionMs: endPositionMs ?? -1,
                    completed,
                    counted: outcome === 'played' || outcome === 'counted-before',
                });
            } catch (e: unknown) {
                this.logger.error(e, 'Could not save listen', 'PlaybackService', 'settleCurrentTrack');
            }
        }
    }

    private recordPlayForCurrentTrack(): void {
        if (this.currentTrack == undefined) {
            return;
        }

        // The stats get the play when the song stops, with the listen (see settleCurrentTrack).
        this.increasePlayCountAndDateLastPlayedForCurrentTrack();
    }

    private tickPlayCounter(): void {
        this.playCounter.updateDuration(this.audioPlayer.totalSeconds * 1000);
        if (this.currentTrack != undefined && this.playCounter.currentPath === this.currentTrack.path && this.playCounter.tick()) {
            this.recordPlayForCurrentTrack();
        }
    }

    private increasePlayCountAndDateLastPlayedForCurrentTrack(): void {
        if (this.currentTrack == undefined) {
            this.logger.warn('CurrentTrack is undefined', 'PlaybackService', 'increasePlayCountAndDateLastPlayedForCurrentTrack');

            return;
        }

        this.currentTrack.increasePlayCountAndDateLastPlayed();
        this.trackService.savePlayCountAndDateLastPlayed(this.currentTrack);
    }

    private increaseSkipCountForCurrentTrack(): void {
        if (this.currentTrack == undefined) {
            this.logger.warn('CurrentTrack is undefined', 'PlaybackService', 'increaseSkipCountForCurrentTrack');

            return;
        }

        this.currentTrack.increaseSkipCount();
        this.trackService.saveSkipCount(this.currentTrack);
    }

    private initializeSubscriptions(): void {
        this.subscription.add(
            this.audioPlayer.playbackFinished$.subscribe(() => {
                void this.playbackFinishedHandlerAsync();
            }),
        );

        this.subscription.add(
            this.audioPlayer.playbackFailed$.subscribe((audioFilePath: string) => {
                void this.playbackFailedHandlerAsync(audioFilePath);
            }),
        );
        this.subscription.add(
            this.audioPlayer.playingPreloadedTrack$.subscribe((preloadedTrack: TrackModel) => {
                void this.playingPreloadedTrackHandler(preloadedTrack);
            }),
        );
        if (this.audioPlayer.playingChanged$ != undefined) {
            this.subscription.add(
                this.audioPlayer.playingChanged$.subscribe((e) => {
                    this.nativePlayingChanged(e);
                }),
            );
        }
        if (this.audioPlayer.unknownTransition$ != undefined) {
            this.subscription.add(
                this.audioPlayer.unknownTransition$.subscribe(() => {
                    void this.syncWithNativePlayerAsync();
                }),
            );
        }
        if (this.audioPlayer.queueReplaced$ != undefined) {
            this.subscription.add(
                this.audioPlayer.queueReplaced$.subscribe(() => {
                    void this.syncWithNativePlayerAsync(true);
                }),
            );
        }

        this.subscription.add(
            this.mediaSessionService.playEvent$.subscribe(() => {
                void this.togglePlaybackAsync();
            }),
        );

        this.subscription.add(
            this.mediaSessionService.pauseEvent$.subscribe(() => {
                void this.togglePlaybackAsync();
            }),
        );

        this.subscription.add(
            this.mediaSessionService.previousTrackEvent$.subscribe(() => {
                void this.playPreviousAsync();
            }),
        );

        this.subscription.add(
            this.mediaSessionService.nextTrackEvent$.subscribe(() => {
                void this.playNextAsync();
            }),
        );
    }

    private applyVolumeFromSettings(): void {
        this._volume = this.settings.volume;
        this.applyEffectiveVolumeForCurrentTrack();
    }

    private applyVolume(volume: number): void {
        const volumeToSet: number = this.mathExtensions.clamp(volume, 0, 1);
        this._volume = volumeToSet;
        this.settings.volume = volumeToSet;
        this.applyEffectiveVolumeForCurrentTrack();
    }

    private applyEffectiveVolumeForCurrentTrack(): void {
        const replayGainComputation = this.computeReplayGain(this.currentTrack);
        this.audioPlayer.setVolume(this._volume, replayGainComputation.multiplier);
    }

    private computeReplayGain(track: TrackModel | undefined): {
        mode: 'track' | 'album';
        gainDb: number;
        peak: number;
        preAmpDb: number;
        clippingEnabled: boolean;
        clippingCap?: number;
        multiplierBeforeClipping: number;
        multiplier: number;
        reason: string;
    } {
        const mode: 'track' | 'album' = this.settings.replayGainMode === 'album' ? 'album' : 'track';

        if (track == undefined) {
            return {
                mode,
                gainDb: 0,
                peak: 0,
                preAmpDb: this.settings.replayGainPreAmp,
                clippingEnabled: this.settings.replayGainPreventClipping,
                multiplierBeforeClipping: 1,
                multiplier: 1,
                reason: 'no-track',
            };
        }

        if (!this.settings.useReplayGainNormalization) {
            return {
                mode,
                gainDb: mode === 'album' ? track.replayGainAlbumGain : track.replayGainTrackGain,
                peak: mode === 'album' ? track.replayGainAlbumPeak : track.replayGainTrackPeak,
                preAmpDb: this.settings.replayGainPreAmp,
                clippingEnabled: this.settings.replayGainPreventClipping,
                multiplierBeforeClipping: 1,
                multiplier: 1,
                reason: 'normalization-disabled',
            };
        }

        // Per RG spec: use the requested mode's tags, but fall back to the other
        // mode if the requested mode has no tags. If neither has tags, use unity gain.
        let gainDb: number;
        let peak: number;
        let reason: string = 'applied';

        const primaryGain: number = mode === 'album' ? track.replayGainAlbumGain : track.replayGainTrackGain;
        const primaryPeak: number = mode === 'album' ? track.replayGainAlbumPeak : track.replayGainTrackPeak;
        const fallbackGain: number = mode === 'album' ? track.replayGainTrackGain : track.replayGainAlbumGain;
        const fallbackPeak: number = mode === 'album' ? track.replayGainTrackPeak : track.replayGainAlbumPeak;

        if (primaryGain !== 0 || primaryPeak !== 0) {
            gainDb = primaryGain;
            peak = primaryPeak;
        } else if (fallbackGain !== 0 || fallbackPeak !== 0) {
            gainDb = fallbackGain;
            peak = fallbackPeak;
            reason = 'applied-fallback';
        } else {
            return {
                mode,
                gainDb: 0,
                peak: 0,
                preAmpDb: this.settings.replayGainPreAmp,
                clippingEnabled: this.settings.replayGainPreventClipping,
                multiplierBeforeClipping: 1,
                multiplier: 1,
                reason: 'no-replaygain-tag',
            };
        }

        // Per RG spec: if peak metadata is unavailable, assume 1.0
        if (peak === 0) {
            peak = 1;
        }

        const preAmpDb: number = this.settings.replayGainPreAmp;
        const multiplierBeforeClipping: number = Math.pow(10, (gainDb + preAmpDb) / 20);
        let multiplier: number = multiplierBeforeClipping;
        let clippingCap: number | undefined;

        // Per RG spec: min(10^((RG + Gpreamp) / 20), 1 / peak)
        if (this.settings.replayGainPreventClipping) {
            clippingCap = 1 / peak;
            multiplier = Math.min(multiplier, clippingCap);
            if (multiplier < multiplierBeforeClipping) {
                reason = reason === 'applied-fallback' ? 'applied-fallback-with-clipping-cap' : 'applied-with-clipping-cap';
            }
        }

        return {
            mode,
            gainDb,
            peak,
            preAmpDb,
            clippingEnabled: this.settings.replayGainPreventClipping,
            clippingCap,
            multiplierBeforeClipping,
            multiplier,
            reason,
        };
    }

    private logReplayGainAtTrackStart(track: TrackModel): void {
        if (!this.settings.logReplayGainAtTrackStart || !this.settings.useReplayGainNormalization) {
            return;
        }

        const replayGainComputation = this.computeReplayGain(track);
        const peakAfterGain: number = replayGainComputation.peak * replayGainComputation.multiplier;

        this.logger.info(
            `ReplayGain start '${track.path}': mode=${replayGainComputation.mode}, gainDb=${replayGainComputation.gainDb}, peak=${replayGainComputation.peak}, peakAfterGain=${peakAfterGain}, preAmpDb=${replayGainComputation.preAmpDb}, preventClipping=${replayGainComputation.clippingEnabled}, multiplierBeforeClipping=${replayGainComputation.multiplierBeforeClipping}, multiplier=${replayGainComputation.multiplier}, clippingCap=${replayGainComputation.clippingCap ?? 'n/a'}, baseVolume=${this._volume}, reason=${replayGainComputation.reason}`,
            'PlaybackService',
            'logReplayGainAtTrackStart',
        );
    }

    private async notifyOfTracksAddedToPlaybackQueueAsync(numberOfAddedTracks: number): Promise<void> {
        // Show the message, but don't wait the few seconds until it goes away again.
        const notified: Promise<void> =
            numberOfAddedTracks === 1
                ? this.notificationService.singleTrackAddedToPlaybackQueueAsync()
                : this.notificationService.multipleTracksAddedToPlaybackQueueAsync(numberOfAddedTracks);
        notified.catch((e: unknown) =>
            this.logger.error(e, 'Could not show notification', 'PlaybackService', 'notifyOfTracksAddedToPlaybackQueue'),
        );
    }

    public async RestoreQueueIfNeededAsync(): Promise<void> {
        if (this.settings.rememberPlaybackStateAfterRestart) {
            if (this.settings.playbackControlsLoop !== 0) {
                this._loopMode = this.settings.playbackControlsLoop === 1 ? LoopMode.One : LoopMode.All;
            }

            if (this.settings.playbackControlsShuffle === 1) {
                this._isShuffled = true;
            }

            await this.restoreQueueAsync();
        }
    }

    public saveQueue(): void {
        if (this._queueSaveTimeoutId !== undefined && this._queueSaveTimeoutId !== null) {
            clearTimeout(this._queueSaveTimeoutId);
            this._queueSaveTimeoutId = undefined;
        }

        if (this.settings.rememberPlaybackStateAfterRestart) {
            this.queuePersister.save(this.queue, this.currentTrack, this.progress.progressSeconds);
        }
    }

    private scheduleQueueSave(): void {
        if (!this.settings.rememberPlaybackStateAfterRestart) {
            return;
        }

        if (this._queueSaveTimeoutId !== undefined && this._queueSaveTimeoutId !== null) {
            clearTimeout(this._queueSaveTimeoutId);
        }

        this._queueSaveTimeoutId = setTimeout(() => {
            this.saveQueue();
        }, Constants.playlistsSaveDelayMilliseconds);
    }

    private async startPausedAsync(track: TrackModel, skipSeconds: number): Promise<void> {
        this.logger.info(`Starting playback paused for track: ${track.path} at ${skipSeconds} seconds`, 'PlaybackService', 'startPaused');
        await this.audioPlayer.startPausedAsync(track, skipSeconds);
        this.postPlay(track, false);
        this.postPause();
        // Shows where the song was left.
        this.reportProgress();
    }

    private async restoreQueueAsync(): Promise<void> {
        // If already playing (e.g. from double-clicking files), do not restore queue.
        if (this.currentTrack) {
            this.logger.info('Playback already in progress, not restoring playback queue', 'PlaybackService', 'restoreQueue');
            return;
        }

        this.logger.info('Restoring playback queue', 'PlaybackService', 'restoreQueue');

        const info: QueueRestoreInfo = this.queuePersister.restore();
        this.queue.restoreTracks(info.tracks, info.playbackOrder);
        this.logger.info(`Restored ${info.tracks.length} tracks to playback queue`, 'PlaybackService', 'restoreQueue');

        // Phone: Android may have closed the app while the music kept going. Then carry on with
        // the song that is actually playing instead of loading the saved one over it.
        if (await this.syncWithNativePlayerAsync()) {
            return;
        }

        if (info.playingTrack) {
            this.logger.info(
                `Restoring playback to track: ${info.playingTrack.path} at ${info.progressSeconds} seconds`,
                'PlaybackService',
                'restoreQueue',
            );
            await this.startPausedAsync(info.playingTrack, info.progressSeconds);
        }
    }

    /**
     * Phone app: if the native player is on a different song than the app thinks (the app was
     * asleep or had been closed by Android), follow it without restarting the music.
     * Returns true when the app now follows a song the player is on. With `takePlayerQueue`
     * (Android Auto gave the player a new list), the app takes the player's songs as its queue.
     */
    public async syncWithNativePlayerAsync(takePlayerQueue: boolean = false): Promise<boolean> {
        if (!AppConfig.mobile || this._audioPlayer.getNativeStateAsync == undefined || this._audioPlayer.adopt == undefined) {
            return false;
        }

        const state = await this._audioPlayer.getNativeStateAsync();
        if (state == undefined || !state.path) {
            return false;
        }

        if (!takePlayerQueue && this.currentTrack?.path === state.path) {
            return true;
        }

        let track: TrackModel | undefined = takePlayerQueue
            ? undefined
            : this.queue.tracks.find((t: TrackModel): boolean => t.path === state.path);
        let tookPlayerQueue: boolean = false;
        if (track == undefined) {
            // A song that isn't in the queue: the player was given other songs (in the car).
            track = await this.takeNativeQueueAsync(state.path);
            tookPlayerQueue = track != undefined;
        }
        if (track == undefined) {
            return false;
        }

        this.logger.info(`Following the song the player is on: '${track.path}'`, 'PlaybackService', 'syncWithNativePlayerAsync');
        this.settleCurrentTrack(false);
        this._audioPlayer.adopt(track, state.positionMs, state.isPlaying);
        this.postPlay(track, false, Date.now() - state.positionMs);
        if (!state.isPlaying) {
            this.postPause();
        }
        if (tookPlayerQueue) {
            this.scheduleQueueSave();
            this.refreshUpcomingOnMobile();
        }

        return true;
    }

    /**
     * Phone app: makes the native player's songs the queue, in its order, and returns the queue's
     * copy of the song at `playingPath`. Songs that are no longer in the library are left out.
     */
    private async takeNativeQueueAsync(playingPath: string): Promise<TrackModel | undefined> {
        const native = await this._audioPlayer.getNativeQueueAsync?.();
        if (native == undefined || native.index < 0 || native.paths[native.index] !== playingPath) {
            return undefined;
        }

        const byPath: Map<string, TrackModel> = new Map(
            this.trackService.getVisibleTracks().tracks.map((t: TrackModel): [string, TrackModel] => [t.path, t]),
        );
        if (!byPath.has(playingPath)) {
            return undefined;
        }

        // Each song once; the playing one keeps its place.
        const seen: Set<string> = new Set([playingPath]);
        const pick = (paths: string[]): TrackModel[] =>
            paths.flatMap((p: string): TrackModel[] => {
                const t: TrackModel | undefined = byPath.get(p);
                if (t == undefined || seen.has(p)) {
                    return [];
                }
                seen.add(p);
                return [t];
            });
        const before: TrackModel[] = pick(native.paths.slice(0, native.index));
        const after: TrackModel[] = pick(native.paths.slice(native.index + 1));
        const tracks: TrackModel[] = [...before, byPath.get(playingPath)!, ...after];

        this.logger.info(`Taking the player's ${tracks.length} songs as the queue`, 'PlaybackService', 'takeNativeQueueAsync');
        this.queue.setTracks(tracks, false);
        this._isShuffled = false;
        this.settings.playbackControlsShuffle = 0;
        this._nextRound = undefined;

        return this.queue.tracks.find((t: TrackModel): boolean => t.path === playingPath);
    }

    public getCurrentProgress(): PlaybackProgress {
        return new PlaybackProgress(this.audioPlayer.progressSeconds, this.audioPlayer.totalSeconds);
    }

    private updateMediaSessionPlaybackState(): void {
        if (this.currentTrack == undefined || !this._isPlaying) {
            return;
        }

        this.mediaSessionService.updatePlaybackState(
            this.audioPlayer.totalSeconds,
            this.audioPlayer.progressSeconds,
            this._playbackSpeed,
            this._canPause,
        );
    }

    private reportProgress(): void {
        this._progress = this.getCurrentProgress();
        this.updateMediaSessionPlaybackState();
        this.progressChanged.next(this._progress);
    }

    private startUpdatingProgress(): void {
        this.reportProgress();

        if (this._progressInterval === 0) {
            // On the phone nobody sees the progress while the app is in the background.
            const milliseconds: number = AppConfig.mobile && document.hidden ? 5000 : 500;
            this._progressInterval = window.setInterval(() => {
                this.tickPlayCounter();
                this.reportProgress();
            }, milliseconds);
        }
    }

    /** Phone app: it went to the background or came back. */
    private followVisibility(): void {
        document.addEventListener('visibilitychange', () => {
            if (this._progressInterval !== 0) {
                this.pauseUpdatingProgress();
                this.startUpdatingProgress();
            }
        });
    }

    public stopUpdatingProgress(): void {
        this.pauseUpdatingProgress();
        this._progress = new PlaybackProgress(0, 0);
        this.progressChanged.next(this._progress);
    }

    public pauseUpdatingProgress(): void {
        window.clearInterval(this._progressInterval);
        this._progressInterval = 0;
    }

    public updateQueueTracks(tracks: Track[]): void {
        const tracksByPath: Map<string, Track> = new Map(tracks.map((t: Track): [string, Track] => [t.path, t]));

        for (const trackInQueue of this.queue.tracks) {
            const trackToSet: Track | undefined = tracksByPath.get(trackInQueue.path);

            if (trackToSet) {
                trackInQueue.setTrack(trackToSet);

                if (this.currentTrack && this.currentTrack.path === trackInQueue.path) {
                    this.currentTrack = trackInQueue;
                    this.applyEffectiveVolumeForCurrentTrack();
                    // this.playbackStarted.next(new PlaybackStarted(trackInQueue, false));
                }
            }
        }
    }
}
