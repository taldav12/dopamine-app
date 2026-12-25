import { Injectable } from '@angular/core';
import { CapacitorHttp } from '@capacitor/core';
import { Observable, Subject } from 'rxjs';
import { FileFormats } from '../../app/common/application/file-formats';
import { FileAccessBase } from '../../app/common/io/file-access.base';
import { OnlinePolicy } from '../../app/common/io/online-policy';
import { uniquePlaylistName, safeFileName } from '../../app/services/playlist/playlist-transfer';
import { PlaylistServiceBase } from '../../app/services/playlist/playlist.service.base';
import { TrackModel } from '../../app/services/track/track-model';
import {
    foundKeys,
    matchSpotifyTracks,
    parseSpotifyEmbed,
    playlistPaths,
    SPOTIFY_LINK_LIMIT,
    spotifyEmbedUrl,
    SpotifyMatch,
    SpotifyPlaylist,
    spotifyPlaylistId,
    spotifyShortLink,
    SpotifySyncResult,
    SpotifyTrack,
    syncPlaylist,
} from './spotify-playlist';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');

const FILE = '/dopamine/spotify-playlists.json';

/** The same file always gives the same key, however its path was put together. */
function key(path: string): string {
    return (path ?? '').replace(/\\/g, '/').replace(/\/{2,}/g, '/');
}
const DAY_MS = 24 * 60 * 60 * 1000;
const USER_AGENT = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

/** A Dopamine playlist that came from Spotify, and what the last import or sync saw. */
export interface SpotifyLink {
    id: string;
    name: string;
    owner: string;
    linkedAt: number;
    syncedAt: number;
    autoSync: boolean;
    /** Spotify's songs at the last import or sync. */
    tracks: SpotifyTrack[];
    /** Which of them were on the phone (see foundKeys). */
    found: string[];
    /** The songs the last import or sync wrote to the file. */
    lastPaths: string[];
    /** Spotify gave exactly 100 songs, so the playlist may be longer. */
    limited: boolean;
}

interface Saved {
    /** By playlist file path. */
    links: Record<string, SpotifyLink>;
    /** Answers from "Is this the same song?": track URI → path, '' for "leave it out". */
    chosen: Record<string, string>;
}

export interface SpotifySyncOutcome extends SpotifySyncResult {
    limited: boolean;
}

/** Spotify playlists rebuilt from the phone's own songs, kept linked so they can be synced. */
@Injectable({ providedIn: 'root' })
export class SpotifyPlaylistsService {
    private saved: Saved = { links: {}, chosen: {} };
    private changedSubject = new Subject<void>();
    private syncing = new Set<string>();

    public constructor(
        private playlistService: PlaylistServiceBase,
        private fileAccess: FileAccessBase,
    ) {
        try {
            if (vfs.exists(FILE)) {
                const read = JSON.parse(vfs.readFile(FILE, 'utf-8')) ?? {};
                this.saved = { links: read.links ?? {}, chosen: read.chosen ?? {} };
            }
        } catch {
            // A broken file starts over; the playlists themselves are untouched.
        }
    }

    public get changed$(): Observable<void> {
        return this.changedSubject.asObservable();
    }

    public isLinked(playlistPath: string): boolean {
        return this.saved.links[key(playlistPath)] != undefined;
    }

    public linkFor(playlistPath: string): SpotifyLink | undefined {
        return this.saved.links[key(playlistPath)];
    }

    public isSyncing(playlistPath: string): boolean {
        return this.syncing.has(playlistPath);
    }

    /** Reads a playlist from a share link. Throws an Error with a message for the person. */
    public async fetchAsync(text: string): Promise<SpotifyPlaylist> {
        let id = spotifyPlaylistId(text);
        const short = id == undefined ? spotifyShortLink(text) : undefined;
        if (short != undefined) {
            const r = await this.getAsync(short);
            id = spotifyPlaylistId(`${r?.url ?? ''} ${r?.text ?? ''}`);
        }
        if (id == undefined) {
            throw new Error(short != undefined ? "Couldn't open that link." : "That isn't a Spotify playlist link.");
        }
        const page = await this.getAsync(spotifyEmbedUrl(id));
        if (page == undefined) throw new Error("Couldn't reach Spotify. Check your connection.");
        if (page.status === 404) throw new Error("Spotify can't find that playlist. Is it public?");
        if (page.status < 200 || page.status >= 300) throw new Error("Couldn't reach Spotify. Try again in a bit.");
        const playlist = parseSpotifyEmbed(page.text, id);
        if (playlist.tracks.length === 0) throw new Error('That playlist has no songs.');
        return playlist;
    }

    public match(playlist: SpotifyPlaylist, library: TrackModel[]): SpotifyMatch<TrackModel>[] {
        return matchSpotifyTracks(playlist.tracks, library, this.saved.chosen);
    }

    /** "Remember this match next time": path, or '' to leave the song out. */
    public remember(uri: string, path: string): void {
        if (!uri) return;
        this.saved.chosen[uri] = path;
        this.save();
    }

    /** Saves the playlist (under a free name) and links it to Spotify. Returns the name used. */
    public async importAsync(playlist: SpotifyPlaylist, matches: SpotifyMatch<TrackModel>[], name: string): Promise<string> {
        const folder = this.playlistService.playlistsParentFolderPath;
        this.fileAccess.createFullDirectoryPathIfDoesNotExist(folder);
        const taken = this.playlistNamesIn(folder);
        const finalName = uniquePlaylistName(safeFileName(name), taken);
        const path = this.fileAccess.combinePath([folder, `${finalName}${FileFormats.m3u}`]);
        const paths = playlistPaths(matches);
        if (paths.length > 0) await this.fileAccess.replaceMultiLineTextInFileAsync(path, paths);
        else this.fileAccess.createFile(path);

        if (playlist.id) {
            const now = Date.now();
            this.saved.links[key(path)] = {
                id: playlist.id,
                name: playlist.name,
                owner: playlist.owner,
                linkedAt: now,
                syncedAt: now,
                autoSync: false,
                ...syncedState(playlist, matches),
            };
            this.save();
        }
        this.playlistService.notifyPlaylistsChanged();
        this.playlistService.notifyPlaylistTracksChanged();
        return finalName;
    }

    /** Reads the playlist from Spotify again and brings the Dopamine copy up to date. */
    public async syncAsync(playlistPath: string, library: TrackModel[]): Promise<SpotifySyncOutcome> {
        const link = this.saved.links[key(playlistPath)];
        if (link == undefined) throw new Error("This playlist isn't linked to Spotify.");
        if (this.syncing.has(playlistPath)) throw new Error('Already syncing.');
        this.syncing.add(playlistPath);
        this.changedSubject.next();
        try {
            const playlist = await this.fetchAsync(`spotify:playlist:${link.id}`);
            const matches = this.match(playlist, library);
            const current = await this.currentPathsAsync(playlistPath);
            const result = syncPlaylist(link.tracks, link.found, matches, current, link.lastPaths);
            if (result.changed) {
                await this.fileAccess.replaceMultiLineTextInFileAsync(playlistPath, result.paths);
                this.playlistService.notifyPlaylistTracksChanged();
            }
            this.saved.links[key(playlistPath)] = {
                ...link,
                name: playlist.name,
                owner: playlist.owner,
                syncedAt: Date.now(),
                ...syncedState(playlist, matches),
            };
            this.save();
            return { ...result, limited: isLimited(playlist) };
        } finally {
            this.syncing.delete(playlistPath);
            this.changedSubject.next();
        }
    }

    public setAutoSync(playlistPath: string, on: boolean): void {
        const link = this.saved.links[key(playlistPath)];
        if (link == undefined || link.autoSync === on) return;
        link.autoSync = on;
        this.save();
    }

    /** Playlists set to sync by themselves: once a day, when online lookups are allowed. */
    public async autoSyncDueAsync(library: TrackModel[]): Promise<number> {
        const due = Object.entries(this.saved.links).filter(([, l]) => l.autoSync && Date.now() - l.syncedAt > DAY_MS);
        if (due.length === 0 || library.length === 0 || !(await OnlinePolicy.isAllowedAsync())) return 0;
        let changed = 0;
        for (const [path] of due) {
            if (!this.fileAccess.pathExists(path)) continue;
            try {
                if ((await this.syncAsync(path, library)).changed) changed++;
            } catch {
                // Tried again tomorrow.
            }
        }
        return changed;
    }

    /** Keeps the link when a playlist is renamed, and drops it when the playlist is gone. */
    public tidy(playlistPaths: string[]): void {
        playlistPaths = playlistPaths.map(key);
        const now = new Set(playlistPaths);
        const gone = Object.keys(this.saved.links).filter((p) => !now.has(p));
        if (gone.length === 0) return;
        const known = new Set(Object.keys(this.saved.links));
        const appeared = playlistPaths.filter((p) => !known.has(p));
        for (const old of gone) {
            const link = this.saved.links[old];
            delete this.saved.links[old];
            // A rename: one link lost its file while one new file holds the same songs.
            const renamed = gone.length === 1 && appeared.length >= 1 ? appeared.find((p) => this.sameSongs(p, link.lastPaths)) : undefined;
            if (renamed != undefined) this.saved.links[renamed] = link;
        }
        this.save();
        this.changedSubject.next();
    }

    private sameSongs(path: string, songs: string[]): boolean {
        try {
            const lines = this.readPaths(path);
            if (songs.length === 0) return lines.length === 0;
            const set = new Set(lines);
            return songs.filter((s) => set.has(s)).length >= Math.ceil(songs.length * 0.8);
        } catch {
            return false;
        }
    }

    private readPaths(path: string): string[] {
        return this.fileAccess
            .getFileContentAsString(path)
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith('#'));
    }

    private async currentPathsAsync(playlistPath: string): Promise<string[]> {
        try {
            return this.readPaths(playlistPath);
        } catch {
            return [];
        }
    }

    private playlistNamesIn(folder: string): string[] {
        if (!folder || !this.fileAccess.pathExists(folder)) return [];
        try {
            return this.fileAccess
                .getFilesInDirectory(folder, true)
                .filter((p) => FileFormats.supportedPlaylistExtensions.includes(this.fileAccess.getFileExtension(p).toLowerCase()))
                .map((p) => this.fileAccess.getFileNameWithoutExtension(p));
        } catch {
            return [];
        }
    }

    private async getAsync(url: string): Promise<{ status: number; text: string; url: string } | undefined> {
        try {
            // Through the phone, so the site's cross-site rules don't apply.
            const r = await CapacitorHttp.get({
                url,
                responseType: 'text',
                headers: { 'User-Agent': USER_AGENT },
                connectTimeout: 15000,
                readTimeout: 20000,
            });
            return { status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? ''), url: r.url ?? url };
        } catch {
            return undefined;
        }
    }

    private save(): void {
        try {
            vfs.writeFile(FILE, JSON.stringify(this.saved));
        } catch {
            // Kept until the app closes.
        }
    }
}

/** A Spotify link only shows the first songs of a long playlist. */
function isLimited(playlist: SpotifyPlaylist): boolean {
    return playlist.tracks.length >= SPOTIFY_LINK_LIMIT;
}

/** What an import or sync leaves behind for the next sync to compare with. */
function syncedState(playlist: SpotifyPlaylist, matches: SpotifyMatch<TrackModel>[]): Pick<SpotifyLink, 'tracks' | 'found' | 'lastPaths' | 'limited'> {
    return { tracks: playlist.tracks, found: foundKeys(matches), lastPaths: playlistPaths(matches), limited: isLimited(playlist) };
}
