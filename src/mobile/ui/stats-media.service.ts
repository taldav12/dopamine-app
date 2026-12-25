import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { Constants } from '../../app/common/application/constants';
import { toFileUrl } from '../../app/common/utils/file-url';
import { MetadataService } from '../../app/services/metadata/metadata.service';
import { TrackModel } from '../../app/services/track/track-model';
import { ArtistPhotoService } from './artist-photo.service';
import { MobileLibraryService } from './mobile-library.service';

/** Songs, covers and artist photos for the Stats screen. Lives as long as the screen does. */
@Injectable()
export class StatsMediaService {
    /** Artist photos found so far, by artist key. */
    public readonly photos: Map<string, string> = new Map();
    /** The color each genre got in the genre bar. */
    public readonly genreColors: Map<string, string> = new Map();
    private photoFound: Subject<void> = new Subject();
    public readonly photoFound$: Observable<void> = this.photoFound.asObservable();

    private tracksByPath: Map<string, TrackModel> = new Map();
    private tracksVersion: number = -1;
    /** Artists whose photo was asked for already (found or not). */
    private photoRequests = new Map<string, Promise<string>>();

    public constructor(
        private library: MobileLibraryService,
        private artistPhotos: ArtistPhotoService,
        private metadata: MetadataService,
    ) {}

    public trackFor(path: string | undefined): TrackModel | undefined {
        if (!path) return undefined;
        if (this.tracksVersion !== this.library.version) {
            this.tracksByPath = new Map(this.library.tracks.map((t) => [t.path, t]));
            this.tracksVersion = this.library.version;
        }
        return this.tracksByPath.get(path);
    }

    /** The artist's photo, or '' when there is none. Each artist is asked for once. */
    public requestPhoto(key: string, artist: string): Promise<string> {
        let request = this.photoRequests.get(key);
        if (!request) {
            request = this.artistPhotos.getPhotoUrlAsync(artist).then((url) => {
                if (url) {
                    this.photos.set(key, url);
                    this.photoFound.next();
                }
                return url;
            });
            this.photoRequests.set(key, request);
        }
        return request;
    }

    /** Where the album cover of a song in the library is, or '' if it has none. */
    public async coverUrlAsync(path: string | undefined, size: number): Promise<string> {
        const track = this.trackFor(path);
        if (!track) return '';
        try {
            const cached = this.metadata.getAlbumArtworkPath(track.albumKey);
            const url = cached ? toFileUrl(cached) : await this.metadata.createAlbumImageUrlAsync(track, size);
            return url === Constants.emptyImage ? '' : url;
        } catch {
            return '';
        }
    }
}
