import { WebPlugin } from '@capacitor/core';
import { MediaTrack, NowPlayingInfo, SleepTimerMode, SleepTimerState, SongFileDetails, SoundLevelsBatch, WidgetState } from './native';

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
    private upcoming: NowPlayingInfo[] = [];
    private played: NowPlayingInfo[] = [];
    // Browser tests set window.dopamineHoldEvents = true to act like an app asleep in the
    // background: player events wait until it is set back to false.
    private held: Array<[string, unknown]> = [];
    private positionMs = 0;
    private isPlaying = false;
    private lastTick = 0;
    private timer?: ReturnType<typeof setInterval>;
    private rate = 1;
    public lastWidgetState?: WidgetState;
    // Sleep timer, counted on the same simulated clock as playback (see advance()).
    private sleepMode: SleepTimerMode = 'off';
    private sleepRemainingMs = 0;
    private sleepTotalMs = 0;
    private sleepFade = true;
    private sleepLastPath?: string;
    /** Browser tests: the fade's volume level, 1 down to 0 over the timer's last minute. */
    public sleepVolume = 1;

    public constructor() {
        super();
        // Browser tests reach the stand-in player through this.
        (window as unknown as { dopamineNativeWeb?: DopamineNativeWeb }).dopamineNativeWeb = this;
    }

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
            const genre = ['Rock', 'Jazz', 'Pop', 'Folk'][Math.floor(i / 40) % 4];
            demo.push([`Song ${i}`, `Album ${Math.floor(i / 10)}`, artist, artist, genre, 2000 + (i % 20), 180 + (i % 90)]);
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
    public async getNetworkType(): Promise<{ type: 'wifi' | 'cellular' | 'other' | 'none' }> {
        // Browser tests set window.dopamineNetwork to try mobile data.
        const forced = (window as unknown as { dopamineNetwork?: 'wifi' | 'cellular' | 'other' | 'none' }).dopamineNetwork;
        return { type: forced ?? 'wifi' };
    }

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

    public async getSongDetails(o: { path: string }): Promise<SongFileDetails> {
        const track = (await this.scanAudio()).tracks.find((t) => t.path === o.path);
        if (!track) throw new Error('File not found');
        return {
            title: track.title,
            artist: track.artist,
            album: track.album,
            albumArtist: track.albumArtist,
            genre: track.genre,
            year: String(track.year),
            track: `${track.trackNumber}/12`,
            disc: '',
            composer: '',
            bpm: '125',
            lyrics: false,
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
            durationMs: track.duration,
            size: track.size,
            modified: track.dateModified,
        };
    }

    private tick(): void {
        this.flushHeld();
        const now = Date.now();
        this.tickSleepTimer(now - this.lastTick);
        if (this.isPlaying && this.current && this.isBroken(this.current)) {
            this.skipBroken(this.current);
        } else if (this.isPlaying && this.current) {
            this.brokenInARow = 0;
            this.positionMs += (now - this.lastTick) * this.rate;
            if (this.positionMs >= this.current.durationMs && this.stopsAtSongEnd()) {
                // Like ExoPlayer's "pause at the end of the song": it stays at the end, and
                // playing again moves on to the next song.
                this.positionMs = this.current.durationMs;
                this.isPlaying = false;
                this.emit('playerState', { isPlaying: false, playWhenReady: false, positionMs: this.positionMs, at: Date.now() });
                this.stopSleepTimer(true);
            } else if (this.positionMs >= this.current.durationMs) {
                const ended = this.current;
                const next = this.upcoming.shift();
                if (next) {
                    this.played.push(this.current);
                    this.current = next;
                    this.positionMs = 0;
                    this.emit('playerTransitioned', { path: next.path, at: Date.now() });
                } else {
                    this.isPlaying = false;
                    this.positionMs = 0;
                    this.emit('playerEnded', { path: ended.path });
                }
            }
        }
        this.lastTick = now;
    }

    /** Browser tests: songs (part of their path) that can't be played, in window.dopamineBrokenSongs. */
    private isBroken(track: NowPlayingInfo): boolean {
        const w = window as unknown as { dopamineBrokenSongs?: string[] };
        return (w.dopamineBrokenSongs ?? []).some((s) => track.path.includes(s));
    }

    private brokenInARow: number = 0;

    /** Like PlaybackService.java: on to the next song, or tell the app when there is none or after 10 in a row. */
    private skipBroken(broken: NowPlayingInfo): void {
        const next = this.brokenInARow < 10 ? this.upcoming.shift() : undefined;
        this.brokenInARow = next ? this.brokenInARow + 1 : 0;
        this.positionMs = 0;
        if (next) {
            this.played.push(broken);
            this.current = next;
            this.emit('playerTransitioned', { path: next.path, at: Date.now(), reason: 'error' });
        } else {
            this.isPlaying = false;
            this.emit('playerError', { path: broken.path, message: 'Broken song' });
        }
    }

    /** Browser tests: the widget/lock screen "next" and "previous", handled by the player itself. */
    public pressNext(): void {
        this.tick();
        const next = this.upcoming.shift();
        if (!next || !this.current) return;
        this.played.push(this.current);
        this.current = next;
        this.positionMs = 0;
        this.emit('playerTransitioned', { path: next.path, at: Date.now(), reason: 'next' });
    }

    public pressPrevious(): void {
        this.tick();
        const previous = this.played.pop();
        if (this.positionMs > 3000 || !previous || !this.current) {
            this.positionMs = 0;
            if (previous) this.played.push(previous);
            return;
        }
        this.upcoming.unshift(this.current);
        this.current = previous;
        this.positionMs = 0;
        this.emit('playerTransitioned', { path: previous.path, at: Date.now(), reason: 'previous' });
    }

    /** Browser tests: forget events the app never got (as if Android had closed it). */
    public dropHeldEvents(): void {
        this.held = [];
    }

    private emit(name: string, data: unknown): void {
        const w = window as unknown as { dopamineHoldEvents?: boolean };
        if (w.dopamineHoldEvents) {
            this.held.push([name, data]);
            return;
        }
        this.flushHeld();
        this.notifyListeners(name, data as never);
    }

    private flushHeld(): void {
        const w = window as unknown as { dopamineHoldEvents?: boolean };
        if (w.dopamineHoldEvents) return;
        for (const [n, d] of this.held.splice(0)) this.notifyListeners(n, d as never);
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
        this.upcoming = [];
        this.played = [];
        this.positionMs = o.positionMs;
        this.isPlaying = !o.paused;
        this.ensureTimer();
    }

    public async playerSetNext(o: { track?: NowPlayingInfo; tracks?: NowPlayingInfo[]; afterPath?: string; append?: boolean }): Promise<void> {
        let list = o.tracks ?? (o.track ? [o.track] : []);
        if (o.append) {
            this.upcoming.push(...list);
            return;
        }
        if (o.afterPath && this.current && o.afterPath !== this.current.path) {
            const k = list.findIndex((t) => t.path === this.current!.path);
            if (k < 0) return;
            list = list.slice(k + 1);
        }
        this.upcoming = [...list];
    }

    public async playerSetPrevious(o: { tracks: NowPlayingInfo[]; beforePath: string }): Promise<void> {
        if (this.current?.path !== o.beforePath) throw new Error('The player is on another song');
        this.played = [...o.tracks];
    }

    public async playerSetSongVolumes(): Promise<void> {
        // The browser stand-in plays nothing, so there is nothing to turn up or down.
    }

    public async playerSetMono(): Promise<void> {
        // The browser stand-in plays nothing, so there is nothing to mix down.
    }

    // Nothing sounds here, so the bars get a made-up beat: 30 pictures a second, half a second ahead.
    public async playerSoundLevels(o: { run: number; after: number }): Promise<SoundLevelsBatch> {
        const now = performance.now();
        const last = Math.floor(((now + 500) * 30) / 1000);
        const times: number[] = [];
        let levels = '';
        for (let n = Math.max(o.after, last - 30) + 1; n <= last; n++) {
            const seconds = n / 30;
            const kick = Math.exp(-((seconds * 2) % 1) * 4);
            times.push(seconds * 1000);
            for (let b = 0; b < 32; b++) {
                const tune = 0.45 + 0.2 * Math.sin(seconds * 2.3 + b * 1.7) + 0.15 * Math.sin(seconds * 5.1 - b * 0.9);
                levels += String.fromCharCode(Math.round(255 * Math.min(1, tune + 0.5 * kick * Math.exp(-b / 7))));
            }
        }
        return { now, moving: this.isPlaying, run: 1, last, times, levels: btoa(levels) };
    }

    public async playerSetCrossfade(): Promise<void> {
        // The browser stand-in plays nothing, so there is nothing to blend.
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

    public async saveToDownloads(o: { fileName: string; mimeType: string; text?: string; base64?: string }): Promise<{ uri: string }> {
        const content: BlobPart = o.base64 != undefined ? Uint8Array.from(atob(o.base64), (c) => c.charCodeAt(0)) : (o.text ?? '');
        const url = URL.createObjectURL(new Blob([content], { type: o.mimeType }));
        const a = document.createElement('a');
        a.href = url;
        a.download = o.fileName;
        a.click();
        return { uri: url };
    }

    // The browser has no share sheet: the file is downloaded instead.
    public async shareFile(o: { fileName: string; mimeType: string; base64: string }): Promise<void> {
        await this.saveToDownloads(o);
    }

    /** Browser tests: the last library handed over for Android Auto. */
    public carLibraryJson = '';
    private pendingLoves: Array<{ path: string; loved: boolean }> = [];

    public async carSetLibrary(o: { json: string }): Promise<void> {
        this.carLibraryJson = o.json;
    }

    public async carTakePendingLoves(): Promise<{ loves: Array<{ path: string; loved: boolean }> }> {
        return { loves: this.pendingLoves.splice(0) };
    }

    public async playerGetQueue(): Promise<{ paths: string[]; index: number }> {
        this.tick();
        const paths = [...this.played, ...(this.current ? [this.current] : []), ...this.upcoming].map((t) => t.path);
        return { paths, index: this.current ? this.played.length : -1 };
    }

    /**
     * Browser tests: what Android Auto does when you pick songs in the car: the player gets a new
     * list and starts playing it, without the app asking.
     */
    public carPlay(tracks: NowPlayingInfo[], index: number): void {
        this.tick();
        this.played = tracks.slice(0, index);
        this.current = tracks[index];
        this.upcoming = tracks.slice(index + 1);
        this.positionMs = 0;
        this.isPlaying = true;
        this.ensureTimer();
        this.emit('playerQueueReplaced', { path: this.current.path });
        this.emit('playerState', { isPlaying: true, playWhenReady: true, positionMs: 0, at: Date.now() });
    }

    /** Browser tests: a heart tapped in the car while the app wasn't running. */
    public carLove(path: string, loved: boolean): void {
        this.pendingLoves.push({ path, loved });
    }

    // Lyrics files: Golden Hour has one. Like a phone, the Music folder has to be allowed first
    // (browser tests can set lyricsFolders to skip that).
    public lyricsFolders: string[] = [];
    /** Browser tests: lyrics inside the songs themselves, by file name. */
    public taggedLyrics: Record<string, string> = {};

    public async readLyricsFile(o: { path: string }): Promise<{ text?: string; fromTags?: boolean; needsAccess?: boolean }> {
        const words = this.taggedLyrics[o.path.substring(o.path.lastIndexOf('/') + 1)];
        if (words) return { text: words, fromTags: true, needsAccess: false };
        if (!this.lyricsFolders.some((f) => o.path.startsWith(f + '/'))) return { needsAccess: true };
        if (!o.path.endsWith('Golden Hour.mp3')) return {};
        const lines = [
            'Morning light on the window', 'Coffee going cold', 'You were humming something', "That I'd heard before", '',
            'Golden hour, golden hour', 'Hold the sun a little longer', 'Golden hour, golden hour', "Don't let it go",
            'Streets are getting quiet', 'Shadows getting long', 'Every little moment', 'Sounds just like a song',
        ];
        const lrc = ['[ar:Ara Okafor]', '[ti:Golden Hour]', '[00:00.00]', ...lines.map((l, i) => `[00:${String(4 + i * 4).padStart(2, '0')}.50]${l}`)];
        return { text: lrc.join('\n') };
    }

    public async readLyricsOfSongs(o: { paths: string[] }): Promise<{ songs: Array<{ text?: string; fromTags?: boolean }> }> {
        return { songs: await Promise.all(o.paths.map((path) => this.readLyricsFile({ path }))) };
    }

    public async getLyricsFolders(): Promise<{ folders: string[] }> {
        return { folders: [...this.lyricsFolders] };
    }

    public async pickLyricsFolder(): Promise<{ granted: boolean; folders?: string[] }> {
        this.lyricsFolders = ['/storage/emulated/0/Music'];
        return { granted: true, folders: [...this.lyricsFolders] };
    }

    public async forgetLyricsFolders(): Promise<void> {
        this.lyricsFolders = [];
    }

    public async openUrl(o: { url: string }): Promise<void> {
        window.open(o.url, '_blank');
    }

    public async getPendingLaunchAction(): Promise<{ action?: string }> {
        return {};
    }

    public async getSharedText(): Promise<{ text?: string }> {
        return {};
    }

    public async getClipboardText(): Promise<{ text?: string }> {
        try {
            return { text: await navigator.clipboard.readText() };
        } catch {
            return {};
        }
    }

    public async setClipboardText(o: { text: string }): Promise<void> {
        await navigator.clipboard.writeText(o.text);
    }

    private stopsAtSongEnd(): boolean {
        return this.sleepMode === 'song' || (this.sleepMode === 'queue' && this.current?.path === this.sleepLastPath);
    }

    private tickSleepTimer(elapsedMs: number): void {
        if (this.sleepMode !== 'time') return;
        this.sleepRemainingMs -= elapsedMs;
        if (this.sleepRemainingMs <= 0) {
            if (this.isPlaying) {
                this.isPlaying = false;
                this.emit('playerState', { isPlaying: false, playWhenReady: false, positionMs: this.positionMs, at: Date.now() });
            }
            this.stopSleepTimer(true);
            return;
        }
        this.sleepVolume = this.sleepFade && this.sleepRemainingMs < 60000 ? (this.sleepRemainingMs / 60000) ** 2 : 1;
    }

    private sleepState(finished = false): SleepTimerState {
        const timed = this.sleepMode === 'time';
        return {
            mode: this.sleepMode,
            remainingMs: timed ? Math.max(0, this.sleepRemainingMs) : 0,
            totalMs: timed ? this.sleepTotalMs : 0,
            fade: this.sleepFade,
            finished,
        };
    }

    private stopSleepTimer(finished: boolean): void {
        this.sleepMode = 'off';
        this.sleepRemainingMs = this.sleepTotalMs = 0;
        this.sleepLastPath = undefined;
        this.sleepVolume = 1;
        this.emit('sleepTimer', this.sleepState(finished));
    }

    public async sleepTimerStart(o: { mode: Exclude<SleepTimerMode, 'off'>; minutes?: number; fade?: boolean; lastPath?: string }): Promise<SleepTimerState> {
        this.tick();
        this.sleepMode = o.mode;
        this.sleepFade = o.fade ?? true;
        this.sleepLastPath = o.mode === 'queue' ? o.lastPath : undefined;
        this.sleepTotalMs = this.sleepRemainingMs = o.mode === 'time' ? Math.max(1, Math.round(o.minutes ?? 30)) * 60000 : 0;
        this.sleepVolume = 1;
        this.ensureTimer();
        this.emit('sleepTimer', this.sleepState());
        return this.sleepState();
    }

    public async sleepTimerAdd(o: { minutes: number }): Promise<SleepTimerState> {
        this.tick();
        if (this.sleepMode !== 'time') return this.sleepTimerStart({ mode: 'time', minutes: o.minutes, fade: this.sleepFade });
        this.sleepRemainingMs += o.minutes * 60000;
        this.sleepTotalMs += o.minutes * 60000;
        this.emit('sleepTimer', this.sleepState());
        return this.sleepState();
    }

    public async sleepTimerCancel(): Promise<SleepTimerState> {
        this.tick();
        this.stopSleepTimer(false);
        return this.sleepState();
    }

    public async sleepTimerGet(): Promise<SleepTimerState> {
        this.tick();
        return this.sleepState();
    }

    // Test helper: jump the simulated clock forward.
    public advance(ms: number): void {
        this.tick();
        this.lastTick -= ms;
        this.tick();
    }
}
