import { WebPlugin } from '@capacitor/core';
import { MediaTrack, NowPlayingInfo, WidgetState } from './native';

// Browser stand-in for the Android plugin, used to run and test the app outside a phone.
// It reports a small fake music library and simulates playback with a clock.
const DEMO: Array<[string, string, string, string, string, number, number]> = [
    // title, album, artist, albumArtist, genre, year, seconds
    ["I'm a Believer", 'Shrek', 'Smash Mouth', 'Various Artists', 'Soundtrack', 2001, 185],
    ['All Star', 'Shrek', 'Smash Mouth', 'Various Artists', 'Soundtrack', 2001, 200],
    ['Hallelujah', 'Shrek', 'Rufus Wainwright', 'Various Artists', 'Soundtrack', 2001, 247],
    ['Golden Hour', 'Sundial', 'Ara Okafor', 'Ara Okafor', 'Indie', 2019, 221],
    ['Intro', 'Sundial', 'Ara Okafor', 'Ara Okafor', 'Indie', 2019, 42],
    ['Low Tide', 'Low Tide', 'The Harbors', '', 'Rock', 2004, 224],
    ['Undertow', 'Low Tide', 'The Harbors', '', 'Rock', 2004, 198],
    ["Can't Stop the Feeling!", "Trolls (Original Motion Picture Soundtrack)", 'Justin Timberlake', 'Various Artists', 'Pop', 2016, 236],
    ["Sweet Child O' Mine", 'Appetite for Destruction', "Guns N' Roses", "Guns N' Roses", 'Rock', 1987, 356],
]

export class DopamineNativeWeb extends WebPlugin {
    private current?: NowPlayingInfo;
    private next?: NowPlayingInfo;
    private positionMs = 0;
    private isPlaying = false;
    private lastTick = 0;
    private timer?: ReturnType<typeof setInterval>;
    private rate = 1;
    public lastWidgetState?: WidgetState;

    public async checkAudioPermission(): Promise<{ granted: boolean }> {
        return { granted: true };
    }

    public async requestAudioPermission(): Promise<{ granted: boolean }> {
        return { granted: true };
    }

    public async scanAudio(): Promise<{ tracks: MediaTrack[] }> {
        // ?demo=N adds N generated songs, to try the app with a big library.
        const extra = Number(new URLSearchParams(location.search).get('demo') ?? 0);
        const demo = [...DEMO];
        for (let i = 0; i < extra; i++) {
            const artist = `Artist ${Math.floor(i / 40)}`;
            demo.push([`Song ${i}`, `Album ${Math.floor(i / 10)}`, artist, artist, 'Rock', 2000 + (i % 20), 180 + (i % 90)]);
        }
        const tracks = demo.map((d, i) => {
            const [title, album, artist, albumArtist, genre, year, seconds] = d;
            const folder = albumArtist || artist;
            return {
                id: i + 1,
                path: `/storage/emulated/0/Music/${folder}/${album}/${String(i + 1).padStart(2, '0')} ${title}.mp3`,
                title,
                album,
                artist,
                albumArtist,
                composer: '',
                genre,
                year,
                trackNumber: i + 1,
                discNumber: 1,
                duration: seconds * 1000,
                size: seconds * 40000,
                dateAdded: 1700000000000,
                dateModified: 1700000000000,
                bitrate: 320000,
                sampleRate: 44100,
                mimeType: 'audio/mpeg',
            };
        });
        return { tracks };
    }

    // Test covers: a colored square per album (only for songs with an album artist tag).
    public async getEmbeddedArtwork(o: { path: string }): Promise<{ base64?: string }> {
        if (o.path.includes('/The Harbors/')) return {};
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = o.path.includes('Shrek') ? '#3b7a2a' : '#c0392b';
        ctx.fillRect(0, 0, 64, 64);
        ctx.fillStyle = '#fff';
        ctx.fillRect(16, 16, 32, 32);
        return { base64: canvas.toDataURL('image/png').split(',')[1] };
    }

    private tick(): void {
        const now = Date.now();
        if (this.isPlaying && this.current) {
            this.positionMs += (now - this.lastTick) * this.rate;
            if (this.positionMs >= this.current.durationMs) {
                const ended = this.current;
                if (this.next) {
                    this.current = this.next;
                    this.next = undefined;
                    this.positionMs = 0;
                    this.notifyListeners('playerTransitioned', { path: this.current.path });
                } else {
                    this.isPlaying = false;
                    this.positionMs = 0;
                    this.notifyListeners('playerEnded', { path: ended.path });
                }
            }
        }
        this.lastTick = now;
    }

    private ensureTimer(): void {
        if (!this.timer) {
            this.lastTick = Date.now();
            this.timer = setInterval(() => this.tick(), 50);
        }
    }

    public async playerLoad(o: { track: NowPlayingInfo; positionMs: number; paused: boolean }): Promise<void> {
        this.tick();
        this.current = o.track;
        this.next = undefined;
        this.positionMs = o.positionMs;
        this.isPlaying = !o.paused;
        this.ensureTimer();
    }

    public async playerSetNext(o: { track?: NowPlayingInfo }): Promise<void> {
        this.next = o.track;
    }

    public async playerPlay(): Promise<void> {
        this.tick();
        this.isPlaying = true;
    }

    public async playerPause(): Promise<void> {
        this.tick();
        this.isPlaying = false;
    }

    public async playerStop(): Promise<void> {
        this.tick();
        this.isPlaying = false;
        this.positionMs = 0;
    }

    public async playerSeek(o: { positionMs: number }): Promise<void> {
        this.tick();
        this.positionMs = o.positionMs;
    }

    public async playerSetVolume(): Promise<void> {}

    public async playerSetRate(o: { rate: number }): Promise<void> {
        this.tick();
        this.rate = o.rate;
    }

    public async playerGetState(): Promise<{ positionMs: number; durationMs: number; isPlaying: boolean; path: string }> {
        this.tick();
        return {
            positionMs: this.positionMs,
            durationMs: this.current?.durationMs ?? 0,
            isPlaying: this.isPlaying,
            path: this.current?.path ?? '',
        };
    }

    public async updateWidgets(o: WidgetState): Promise<void> {
        this.lastWidgetState = o;
    }

    public async saveToDownloads(o: { fileName: string; mimeType: string; text: string }): Promise<{ uri: string }> {
        const url = URL.createObjectURL(new Blob([o.text], { type: o.mimeType }));
        const a = document.createElement('a');
        a.href = url;
        a.download = o.fileName;
        a.click();
        return { uri: url };
    }

    public async openUrl(o: { url: string }): Promise<void> {
        window.open(o.url, '_blank');
    }

    public async getPendingLaunchAction(): Promise<{ action?: string }> {
        return {};
    }

    // Test helper: jump the simulated clock forward.
    public advance(ms: number): void {
        this.tick();
        this.lastTick -= ms;
        this.tick();
    }
}
