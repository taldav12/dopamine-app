import { SongFileDetails } from '../native';

export interface DetailRow {
    label: string;
    /** Empty when the file doesn't say. */
    value: string;
}

export interface DetailGroup {
    title: string;
    rows: DetailRow[];
}

const CODECS: Record<string, string> = {
    'audio/mpeg': 'MP3',
    'audio/flac': 'FLAC',
    'audio/mp4a-latm': 'AAC',
    'audio/alac': 'ALAC',
    'audio/opus': 'Opus',
    'audio/vorbis': 'Ogg Vorbis',
    'audio/raw': 'WAV',
};

const CHANNELS: Record<number, string> = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' };

/** The rows of the Song details sheet. Without `d` (still reading, or unreadable) only the path is known. */
export function songDetailGroups(path: string, addedMs: number, d?: SongFileDetails): DetailGroup[] {
    const slash = path.lastIndexOf('/');
    const row = (label: string, value: string | undefined): DetailRow => ({ label, value: value ?? '' });
    const audio = [
        row('Format', d && formatName(path, d)),
        row('Bitrate', d && d.bitrate > 0 ? `${Math.round(d.bitrate / 1000)} kbps` : ''),
        row('Sample rate', d?.sampleRate ? `${+(d.sampleRate / 1000).toFixed(2)} kHz` : ''),
        row('Channels', d?.channels ? (CHANNELS[d.channels] ?? String(d.channels)) : ''),
        row('Length', d && d.durationMs > 0 ? duration(d.durationMs) : ''),
    ];
    // Only lossless files have one.
    if (d && d.bitDepth > 0) audio.splice(3, 0, row('Bit depth', `${d.bitDepth}-bit`));
    return [
        { title: 'Audio', rows: audio },
        {
            title: 'Tags',
            rows: [
                row('Title', d?.title),
                row('Artist', d?.artist),
                row('Album', d?.album),
                row('Album artist', d?.albumArtist),
                row('Genre', d?.genre),
                row('Year', year(d?.year)),
                row('Track', numberOf(d?.track)),
                row('Disc', numberOf(d?.disc)),
                row('Composer', d?.composer),
                row('BPM', d?.bpm),
                row('Lyrics', d?.lyrics ? 'In the file' : ''),
                row('Cover', cover(d)),
                row('Tag type', d?.tagType),
            ],
        },
        {
            title: 'File',
            rows: [
                row('Name', path.slice(slash + 1)),
                row('Folder', path.slice(0, Math.max(0, slash)).replace(/^\/storage\/(emulated\/\d+|[^/]+)\/?/, '')),
                row('Size', d ? fileSize(d.size) : ''),
                row('Added', date(addedMs)),
                row('Changed', date(d?.modified ?? 0)),
            ],
        },
    ];
}

function formatName(path: string, d: SongFileDetails): string {
    const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1].toUpperCase() ?? '';
    return CODECS[d.codec ?? ''] ?? CODECS[d.mimeType] ?? extension;
}

function duration(ms: number): string {
    const s = Math.round(ms / 1000);
    const two = (n: number): string => String(n).padStart(2, '0');
    const minutes = Math.floor(s / 60);
    return minutes < 60 ? `${minutes}:${two(s % 60)}` : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(s % 60)}`;
}

/** "1989-08-21" and "19890821T000000" are both 1989. */
function year(value: string | undefined): string {
    return /\d{4}/.exec(value ?? '')?.[0] ?? '';
}

/** "01/10" → "1 of 10" */
function numberOf(value: string | undefined): string {
    const [, n, total] = /^\s*(\d+)(?:\s*\/\s*(\d+))?/.exec(value ?? '') ?? [];
    if (!Number(n)) return '';
    return Number(total) ? `${Number(n)} of ${Number(total)}` : String(Number(n));
}

function cover(d: SongFileDetails | undefined): string {
    if (!d?.coverWidth || !d.coverHeight) return '';
    const type = (d.coverType ?? '').replace('image/', '').toUpperCase();
    return `${d.coverWidth} × ${d.coverHeight}${type ? `, ${type}` : ''}`;
}

/** The way phones show it: 1 MB is a million bytes. */
function fileSize(bytes: number): string {
    if (bytes <= 0) return '';
    return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function date(ms: number): string {
    return ms > 0 ? new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}
