import { SongFileDetails } from '../native';
import { songDetailGroups } from './song-details';

const FILE: SongFileDetails = {
    title: 'Pump Up the Jam',
    artist: 'Technotronic',
    album: 'Pump Up the Jam',
    albumArtist: '',
    genre: 'Hip House; Dance',
    year: '1989-08-21',
    track: '01/10',
    disc: '1',
    composer: '',
    bpm: '125',
    lyrics: true,
    tagType: 'ID3v2.3',
    coverWidth: 600,
    coverHeight: 600,
    coverType: 'image/jpeg',
    mimeType: 'audio/mpeg',
    codec: 'audio/mpeg',
    bitrate: 320000,
    sampleRate: 44100,
    bitDepth: 0,
    channels: 2,
    durationMs: 320400,
    size: 12_900_000,
    modified: 0,
};
const PATH = '/storage/emulated/0/Music/Technotronic/01 Pump Up the Jam.mp3';

function values(path: string, d?: SongFileDetails): Record<string, string> {
    return Object.fromEntries(songDetailGroups(path, 0, d).flatMap((g) => g.rows.map((r) => [r.label, r.value])));
}

describe('songDetailGroups', () => {
    it('writes the values the way people read them', () => {
        expect(values(PATH, FILE)).toMatchObject({
            Format: 'MP3',
            Bitrate: '320 kbps',
            'Sample rate': '44.1 kHz',
            Channels: 'Stereo',
            Length: '5:20',
            Year: '1989',
            Track: '1 of 10',
            Disc: '1',
            Lyrics: 'In the file',
            Cover: '600 × 600, JPEG',
            Name: '01 Pump Up the Jam.mp3',
            Folder: 'Music/Technotronic',
            Size: '12.9 MB',
        });
    });

    it('keeps the genre as it is in the file', () => {
        expect(values(PATH, FILE)['Genre']).toBe('Hip House; Dance');
    });

    it('leaves what the file does not say empty', () => {
        const v = values(PATH, { ...FILE, track: '0', lyrics: false, coverWidth: undefined, bitrate: 0 });
        expect([v['Album artist'], v['Composer'], v['Track'], v['Lyrics'], v['Cover'], v['Bitrate']]).toEqual(['', '', '', '', '', '']);
    });

    it('shows the bit depth only when there is one', () => {
        expect(values(PATH, FILE)).not.toHaveProperty('Bit depth');
        expect(values('/storage/1A2B-3C4D/Music/a.flac', { ...FILE, codec: 'audio/flac', bitDepth: 24, sampleRate: 96000 })).toMatchObject({
            Format: 'FLAC',
            'Bit depth': '24-bit',
            'Sample rate': '96 kHz',
            Folder: 'Music',
        });
    });

    it('names an unknown format after the file, and long songs get hours', () => {
        expect(values('/storage/emulated/0/a.wma', { ...FILE, codec: undefined, mimeType: '', durationMs: 3_725_000 })).toMatchObject({
            Format: 'WMA',
            Length: '1:02:05',
            Folder: '',
        });
    });

    it('knows the name and folder before the file is read', () => {
        expect(values(PATH)).toMatchObject({ Name: '01 Pump Up the Jam.mp3', Folder: 'Music/Technotronic', Title: '' });
    });
});
