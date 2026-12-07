import { Injectable } from '@angular/core';
import { TrackModel } from '../track/track-model';
import { ILyricsGetter } from './i-lyrics-getter';
import { ChartLyricsApi } from '../../common/api/lyrics/chart-lyrics.api';
import { LyricsModel } from './lyrics-model';
import { Lyrics } from '../../common/api/lyrics/lyrics';
import { LyricsSourceType } from '../../common/api/lyrics/lyrics-source-type';
import { Logger } from '../../common/logger';
import { StringUtils } from '../../common/utils/string-utils';
import { AZLyricsApi } from '../../common/api/lyrics/a-z-lyrics.api';
import { songMainArtist, titleForLookup, UNKNOWN_ARTIST } from '../../common/utils/artist-names';

@Injectable()
export class OnlineLyricsGetter implements ILyricsGetter {
    public constructor(
        private chartLyricsApi: ChartLyricsApi,
        private azLyricsApi: AZLyricsApi,
        private logger: Logger,
    ) {}

    public async getLyricsAsync(track: TrackModel): Promise<LyricsModel> {
        let lyrics: Lyrics = Lyrics.empty();

        // Lyrics sites list a song under its main artist and its plain title: "Fort Minor",
        // "Remember The Name", not every artist on it or "(feat. …)".
        const mainArtist: string = songMainArtist(track);
        const artist: string = mainArtist !== UNKNOWN_ARTIST ? mainArtist : track.rawFirstArtist;
        const title: string = titleForLookup(track.rawTitle);

        if (StringUtils.isNullOrWhiteSpace(artist) || StringUtils.isNullOrWhiteSpace(title)) {
            return LyricsModel.empty(track);
        }

        try {
            lyrics = await this.azLyricsApi.getLyricsAsync(artist, title);
        } catch (e) {
            this.logger.error(e, 'Could not get lyrics from AZLyrics', 'OnlineLyricsGetter', 'getLyricsAsync');
        }

        if (StringUtils.isNullOrWhiteSpace(lyrics.text)) {
            try {
                lyrics = await this.chartLyricsApi.getLyricsAsync(artist, title);
            } catch (e) {
                this.logger.error(e, 'Could not get lyrics from ChartLyrics', 'OnlineLyricsGetter', 'getLyricsAsync');
            }
        }

        if (StringUtils.isNullOrWhiteSpace(lyrics.text)) {
            return LyricsModel.empty(track);
        }

        return LyricsModel.plain(track, lyrics.sourceName, LyricsSourceType.online, lyrics.text);
    }
}
