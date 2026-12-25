import { Injectable } from '@angular/core';
import { QueuedTrackRepositoryBase } from '../../data/repositories/queued-track-repository.base';
import { Queue } from './queue';
import { Logger } from '../../common/logger';
import { QueuedTrack } from '../../data/entities/queued-track';
import { TrackModel } from '../track/track-model';
import { QueueRestoreInfo } from './queue-restore-info';
import { TrackModelFactory } from '../track/track-model-factory';
import { SettingsBase } from '../../common/settings/settings.base';
import { Track } from '../../data/entities/track';
import { TrackRepositoryBase } from '../../data/repositories/track-repository.base';
import { Timer } from '../../common/scheduling/timer';

@Injectable({ providedIn: 'root' })
export class QueuePersister {
    public constructor(
        private queuedTrackRepository: QueuedTrackRepositoryBase,
        private trackRepository: TrackRepositoryBase,
        private trackModelFactory: TrackModelFactory,
        private settings: SettingsBase,
        private logger: Logger,
    ) {}

    public save(queue: Queue, playingTrack: TrackModel | undefined, progressSeconds: number): void {
        this.logger.info(`Saving queue`, 'QueuePersister', 'save');

        const queuedTracks: QueuedTrack[] = [];

        try {
            const playbackOrderIndexes: number[] = queue.getPlaybackOrderIndexes();
            // The same song can be in the queue twice: only the one that's playing is marked.
            let playingIndex: number = playingTrack ? queue.tracks.indexOf(playingTrack) : -1;
            if (playingTrack && playingIndex < 0) {
                playingIndex = queue.tracks.findIndex((x) => x.path === playingTrack.path);
            }

            queue.tracks.forEach((track: TrackModel, index: number) => {
                const queuedTrack: QueuedTrack = new QueuedTrack(track.path);
                queuedTrack.isPlaying = index === playingIndex ? 1 : 0;
                queuedTrack.progressSeconds = index === playingIndex ? progressSeconds : 0;
                queuedTrack.orderId = playbackOrderIndexes[index];
                queuedTracks.push(queuedTrack);
            });

            this.queuedTrackRepository.saveQueuedTracks(queuedTracks);

            this.logger.info(`Saved queue of ${queuedTracks.length} tracks`, 'QueuePersister', 'save');
        } catch (e: unknown) {
            if (e instanceof Error) {
                this.logger.error(e, 'Failed to save queue', 'QueuePersister', 'save');
            }
        }

        return;
    }

    public restore(): QueueRestoreInfo {
        this.logger.info(`Restoring queue`, 'QueuePersister', 'restore');

        try {
            const savedQueuedTracks: QueuedTrack[] | undefined = this.queuedTrackRepository.getSavedQueuedTracks();

            if (!savedQueuedTracks || savedQueuedTracks.length === 0) {
                this.logger.info(`No saved queued tracks found`, 'QueuePersister', 'restore');
                return new QueueRestoreInfo([], [], undefined, 0);
            }

            const tracksModels: TrackModel[] = [];
            const savedOrder: { orderId: number; trackIndex: number }[] = [];
            let playingTrack: TrackModel | undefined = undefined;
            let progressSeconds: number = 0;

            const tracks: Track[] | undefined = this.trackRepository.getTracksForPaths(savedQueuedTracks.map((x) => x.path));

            if (!tracks || tracks.length === 0) {
                this.logger.info(`No tracks found for saved queued tracks.`, 'QueuePersister', 'restore');
                return new QueueRestoreInfo([], [], undefined, 0);
            }

            const timer = new Timer();
            timer.start();

            const albumKeyIndex = this.settings.albumKeyIndex;

            const tracksByPath: Map<string, Track> = new Map(tracks.map((track: Track): [string, Track] => [track.path, track]));

            for (const savedQueuedTrack of savedQueuedTracks) {
                const track: Track | undefined = tracksByPath.get(savedQueuedTrack.path);

                // The song is no longer in the library.
                if (track == undefined) {
                    continue;
                }

                const trackModel: TrackModel = this.trackModelFactory.createFromTrack({ ...track }, albumKeyIndex);

                tracksModels.push(trackModel);
                savedOrder.push({ orderId: savedQueuedTrack.orderId, trackIndex: tracksModels.length - 1 });

                if (savedQueuedTrack.isPlaying === 1 && playingTrack == undefined) {
                    playingTrack = trackModel;
                    progressSeconds = savedQueuedTrack.progressSeconds;
                }
            }

            const playbackOrder: number[] = savedOrder.sort((a, b) => a.orderId - b.orderId).map((x) => x.trackIndex);

            timer.stop();

            this.logger.info(
                `Restored queue of ${tracksModels.length} tracks. Time required: ${timer.elapsedMilliseconds} ms`,
                'QueuePersister',
                'restore',
            );

            return new QueueRestoreInfo(tracksModels, playbackOrder, playingTrack, progressSeconds);
        } catch (e: unknown) {
            if (e instanceof Error) {
                this.logger.error(e, 'Failed to restore queue', 'QueuePersister', 'restore');
            }
        }

        return new QueueRestoreInfo([], [], undefined, 0);
    }
}
