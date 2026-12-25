import { Injectable } from '@angular/core';
import { Logger } from '../../common/logger';
import { Shuffler } from '../../common/shuffler';
import { TrackModel } from '../track/track-model';

@Injectable({ providedIn: 'root' })
export class Queue {
    private _tracks: TrackModel[] = [];
    private playbackOrder: number[] = [];
    // The songs in playback order, until the queue changes: the player's screen asks for them all the time.
    private inPlaybackOrder?: readonly TrackModel[];

    public constructor(
        private shuffler: Shuffler,
        private logger: Logger,
    ) {}

    public get tracks(): TrackModel[] {
        return this._tracks;
    }

    public get tracksInPlaybackOrder(): readonly TrackModel[] {
        this.inPlaybackOrder ??= this.playbackOrder.map((trackIndex: number) => this._tracks[trackIndex]);

        return this.inPlaybackOrder;
    }

    public get numberOfTracks(): number {
        return this._tracks.length;
    }

    public setTracks(tracksToSet: TrackModel[], shuffle: boolean): TrackModel[] {
        this.inPlaybackOrder = undefined;
        this._tracks = tracksToSet.map((x) => x.clone());

        if (shuffle) {
            this.shuffle();
        } else {
            this.unShuffle();
        }

        this.logger.info(`Set '${tracksToSet?.length}' tracks. Shuffle=${shuffle}`, 'Queue', 'setTracks');

        return this._tracks;
    }

    public addTracks(tracksToAdd: TrackModel[]): void {
        this.inPlaybackOrder = undefined;
        for (const trackToAdd of tracksToAdd) {
            this._tracks.push(trackToAdd.clone());
            this.playbackOrder.push(this._tracks.length - 1);
        }

        this.logger.info(`Added '${tracksToAdd?.length}' tracks`, 'Queue', 'addTracks');
    }

    /**
     * "Play next": puts the songs right after `currentTrack` in playback order (at the start
     * when nothing in the queue is playing), keeping their own order.
     */
    public insertTracksAfter(currentTrack: TrackModel | undefined, tracksToInsert: TrackModel[]): void {
        this.inPlaybackOrder = undefined;
        const currentIndex: number = currentTrack == undefined ? -1 : this.getPlaybackOrderIndex(currentTrack);
        const newIndexes: number[] = [];
        for (const trackToInsert of tracksToInsert) {
            this._tracks.push(trackToInsert.clone());
            newIndexes.push(this._tracks.length - 1);
        }
        this.playbackOrder.splice(currentIndex + 1, 0, ...newIndexes);

        this.logger.info(`Inserted '${tracksToInsert?.length}' tracks to play next`, 'Queue', 'insertTracksAfter');
    }

    public restoreTracks(tracks: TrackModel[], playbackOrder: number[]): void {
        this.inPlaybackOrder = undefined;
        this._tracks = tracks;
        this.playbackOrder = playbackOrder;

        this.logger.info(`Restored '${tracks?.length}' tracks`, 'Queue', 'restoreTracks');
    }

    public removeTracks(tracksToRemove: TrackModel[] | undefined): void {
        this.inPlaybackOrder = undefined;
        if (tracksToRemove == undefined) {
            return;
        }

        if (tracksToRemove.length === 0) {
            return;
        }

        for (const trackToRemove of [...tracksToRemove]) {
            const trackIndex: number = this._tracks.indexOf(trackToRemove);

            if (trackIndex !== -1) {
                this.removeFromTracks(trackIndex);
                this.removeFromPlaybackOrder(trackIndex);
            }
        }
    }

    /** Where a song sits, both in the queue's own order and in playback order (-1 when it isn't in the queue). */
    public getPlaceOf(track: TrackModel): { trackIndex: number; playbackOrderIndex: number } {
        return { trackIndex: this._tracks.indexOf(track), playbackOrderIndex: this.getPlaybackOrderIndex(track) };
    }

    /** Puts a removed song back where it was (its place from getPlaceOf, taken before it was removed). */
    public putBack(track: TrackModel, place: { trackIndex: number; playbackOrderIndex: number }): void {
        this.inPlaybackOrder = undefined;
        if (place.trackIndex < 0 || place.playbackOrderIndex < 0 || this._tracks.includes(track)) {
            return;
        }

        // The queue may have become shorter in the meantime.
        const trackIndex: number = Math.min(place.trackIndex, this._tracks.length);
        this._tracks.splice(trackIndex, 0, track);
        this.playbackOrder = this.playbackOrder.map((index: number) => (index >= trackIndex ? index + 1 : index));
        this.playbackOrder.splice(Math.min(place.playbackOrderIndex, this.playbackOrder.length), 0, trackIndex);
    }

    public moveTrackInPlaybackOrder(fromPlaybackOrderIndex: number, toPlaybackOrderIndex: number): void {
        this.inPlaybackOrder = undefined;
        if (fromPlaybackOrderIndex === toPlaybackOrderIndex) {
            return;
        }

        if (fromPlaybackOrderIndex < 0 || fromPlaybackOrderIndex >= this.playbackOrder.length) {
            return;
        }

        if (toPlaybackOrderIndex < 0 || toPlaybackOrderIndex >= this.playbackOrder.length) {
            return;
        }

        const [movedTrackIndex]: number[] = this.playbackOrder.splice(fromPlaybackOrderIndex, 1);
        this.playbackOrder.splice(toPlaybackOrderIndex, 0, movedTrackIndex);
    }

    public shuffle(): void {
        this.inPlaybackOrder = undefined;
        this.populatePlayBackOrder();
        this.shufflePlaybackOrder();
    }

    public unShuffle(): void {
        this.inPlaybackOrder = undefined;
        this.populatePlayBackOrder();
    }

    public getFirstTrack(): TrackModel | undefined {
        if (this.playbackOrder == undefined) {
            return undefined;
        }

        if (this.playbackOrder.length === 0) {
            return undefined;
        }

        return this._tracks[this.playbackOrder[0]];
    }

    public getPreviousTrack(currentTrack: TrackModel | undefined, allowWrapAround: boolean): TrackModel | undefined {
        if (this._tracks.length === 0) {
            return undefined;
        }

        const minimumIndex: number = 0;
        const maximumIndex: number = this.playbackOrder.length - 1;

        if (currentTrack == undefined) {
            return this._tracks[this.playbackOrder[minimumIndex]];
        }

        if (!this._tracks.includes(currentTrack)) {
            return this._tracks[this.playbackOrder[minimumIndex]];
        }

        const currentIndex: number = this.getPlaybackOrderIndex(currentTrack);

        if (currentIndex > minimumIndex) {
            return this._tracks[this.playbackOrder[currentIndex - 1]];
        }

        if (allowWrapAround) {
            return this._tracks[this.playbackOrder[maximumIndex]];
        }

        return undefined;
    }

    public getNextTrack(currentTrack: TrackModel | undefined, allowWrapAround: boolean): TrackModel | undefined {
        if (this._tracks.length === 0) {
            return undefined;
        }

        const minimumIndex: number = 0;
        const maximumIndex: number = this.playbackOrder.length - 1;

        if (currentTrack == undefined) {
            return this._tracks[this.playbackOrder[minimumIndex]];
        }

        if (!this._tracks.includes(currentTrack)) {
            return this._tracks[this.playbackOrder[minimumIndex]];
        }

        const currentIndex: number = this.getPlaybackOrderIndex(currentTrack);

        if (currentIndex < maximumIndex) {
            return this._tracks[this.playbackOrder[currentIndex + 1]];
        }

        if (allowWrapAround) {
            return this._tracks[this.playbackOrder[minimumIndex]];
        }

        return undefined;
    }

    private populatePlayBackOrder(): void {
        this.playbackOrder = [];

        for (let i: number = 0; i < this._tracks.length; i++) {
            this.playbackOrder.push(i);
        }
    }

    private shufflePlaybackOrder(): void {
        this.playbackOrder = this.shuffler.shuffle<number>(this.playbackOrder);
    }

    /** The songs after `track` in playback order, up to `max` (not past the end of the queue). */
    public getTracksAfter(track: TrackModel | undefined, max: number): TrackModel[] {
        if (track == undefined || max <= 0) {
            return [];
        }

        const playbackOrderIndex: number = this.getPlaybackOrderIndex(track);
        if (playbackOrderIndex < 0) {
            return [];
        }

        return this.playbackOrder.slice(playbackOrderIndex + 1, playbackOrderIndex + 1 + max).map((i: number) => this._tracks[i]);
    }

    /** The queue's songs in a new random order, without changing the queue. */
    public getShuffledTracks(): TrackModel[] {
        return this.shuffler.shuffle<TrackModel>([...this._tracks]);
    }

    /**
     * Puts the queue in the given order. `tracks` must be the queue's own songs (a reordering of
     * tracksInPlaybackOrder); otherwise nothing changes.
     */
    public setPlaybackOrder(tracks: TrackModel[]): boolean {
        this.inPlaybackOrder = undefined;
        if (tracks.length !== this._tracks.length) {
            return false;
        }

        const indexOf: Map<TrackModel, number> = new Map(this._tracks.map((t: TrackModel, i: number): [TrackModel, number] => [t, i]));
        const order: number[] = [];
        for (const track of tracks) {
            const index: number | undefined = indexOf.get(track);
            if (index == undefined) {
                return false;
            }
            order.push(index);
        }

        if (new Set(order).size !== order.length) {
            return false;
        }

        this.playbackOrder = order;

        return true;
    }

    public getPlaybackOrderIndex(track: TrackModel): number {
        const queuedTracksIndex: number = this._tracks.indexOf(track);

        return this.playbackOrder.indexOf(queuedTracksIndex);
    }

    /** For each song in `tracks`, its place in playback order. */
    public getPlaybackOrderIndexes(): number[] {
        const indexes: number[] = new Array<number>(this._tracks.length).fill(-1);
        this.playbackOrder.forEach((trackIndex: number, playbackOrderIndex: number) => (indexes[trackIndex] = playbackOrderIndex));

        return indexes;
    }

    private removeFromTracks(trackIndex: number): void {
        this._tracks.splice(trackIndex, 1);
    }

    private removeFromPlaybackOrder(trackIndex: number): void {
        const playbackOrderIndex: number = this.playbackOrder.indexOf(trackIndex);

        if (playbackOrderIndex !== -1) {
            this.playbackOrder.splice(playbackOrderIndex, 1);

            for (let index = 0; index < this.playbackOrder.length; index++) {
                if (this.playbackOrder[index] > trackIndex) {
                    this.playbackOrder[index] -= 1;
                }
            }
        }
    }
}
