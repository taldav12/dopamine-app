import { Injectable } from '@angular/core';
import { RatingBackupService } from '../../app/services/rating-backup/rating-backup.service';
import { TrackRepositoryBase } from '../../app/data/repositories/track-repository.base';

/**
 * Every heart is also written to a hearts file next to the library. When songs drop out of the
 * library and come back (a short music scan, a moved folder), this puts their hearts back.
 */
@Injectable({ providedIn: 'root' })
export class FavoritesKeeperService {
    public constructor(
        private ratingBackup: RatingBackupService,
        private trackRepository: TrackRepositoryBase,
    ) {}

    /** After each library scan: songs at the same place as before get their hearts back. */
    public refillSamePath(): number {
        return this.ratingBackup.restoreMissingLoves(this.trackRepository.getVisibleTracks() ?? [], false);
    }

    /** From Settings: also matches songs that moved, by title and artist. */
    public bringBack(): number {
        return this.ratingBackup.restoreMissingLoves(this.trackRepository.getVisibleTracks() ?? [], true);
    }
}
