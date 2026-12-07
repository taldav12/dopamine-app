// Replaces TagLibFileMetadata in the indexer: tags come from the MediaStore scan instead of
// parsing the file. Album artwork is fetched separately (see mobile file metadata factory).
const mediaIndex = require('dopamine-media-index');

function split(s) {
    if (!s) return [];
    return [String(s)];
}

class TagLibFileMetadata {
    constructor(path) {
        const m = mediaIndex.get(path) || {};
        this.path = path;
        this.bitRate = Math.round((m.bitrate || 0) / 1000);
        this.sampleRate = m.sampleRate || 0;
        this.durationInMilliseconds = m.duration || 0;
        this.title = m.title || '';
        this.album = m.album || '';
        this.albumArtists = split(m.albumArtist);
        // Split into names after the scan ("Fort Minor/Styles of Beyond" → two artists).
        this.artists = Array.isArray(m.artists) ? m.artists : split(m.artist);
        this.genres = split(m.genre);
        this.comment = '';
        this.grouping = '';
        this.year = m.year || 0;
        this.trackNumber = m.trackNumber || 0;
        this.trackCount = 0;
        this.discNumber = m.discNumber || 0;
        this.discCount = 0;
        this.lyrics = '';
        this.picture = undefined;
        this.rating = 0;
        this.composers = split(m.composer);
        this.conductor = '';
        this.beatsPerMinute = 0;
        this.replayGainTrackGain = 0;
        this.replayGainTrackPeak = 0;
        this.replayGainAlbumGain = 0;
        this.replayGainAlbumPeak = 0;
    }
    save() {}
    async loadAsync() {}
}
exports.TagLibFileMetadata = TagLibFileMetadata;
