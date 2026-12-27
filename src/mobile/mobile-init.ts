/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires, @typescript-eslint/no-explicit-any */
// Runs before Angular starts on Android. Loads the stored app files, starts SQLite and answers
// the messages the desktop app would normally send to Electron's main process.
import initSqlJs from 'sql.js';
import { DEFAULT_SETTINGS } from '../../main/common/settings/default-settings';
import { DopamineNative, MediaTrack } from './native';
import { MOBILE_APP_DATA } from './mobile-desktop';
import { addMissingGenres, backfillMissingTags, splitJoinedArtists } from './tag-backfill';
import { checkScan, songsInFolders } from './scan-guard';
import { namesWithSeparators, splitArtistTag } from '../app/common/utils/artist-names';
import { OnlinePolicy } from '../app/common/io/online-policy';

const vfs = require('./shims/vfs');
const bus = require('./shims/ipc-bus');
const Database = require('./shims/better-sqlite3');
const mediaIndex = require('./shims/media-index');
const workerState = require('./shims/worker_threads');

(globalThis as any).global = globalThis;

const SETTINGS_FILE = `${MOBILE_APP_DATA}/config.json`;

// Desktop defaults that make no sense on a phone.
const MOBILE_SETTINGS: Record<string, any> = {
    showWelcome: false,
    checkForUpdates: false,
    useSystemTitleBar: false,
    refreshCollectionAutomatically: true,
    showAllFoldersInCollection: true,
    enableDiscordRichPresence: false,
    showIconInNotificationArea: false,
    minimizeToNotificationArea: false,
    closeToNotificationArea: false,
    useCrossfade: false,
    useGaplessPlayback: true,
    fontSize: 14,
};

let settings: Record<string, any> = {};

function loadSettings(): void {
    try {
        if (vfs.exists(SETTINGS_FILE)) settings = JSON.parse(vfs.readFile(SETTINGS_FILE, 'utf-8'));
    } catch {
        settings = {};
    }
    const firstRun = Object.keys(settings).length === 0;
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) if (!(k in settings)) settings[k] = v;
    if (firstRun) Object.assign(settings, MOBILE_SETTINGS);
    for (const k of ['showWelcome', 'checkForUpdates', 'enableDiscordRichPresence', 'useCrossfade']) settings[k] = MOBILE_SETTINGS[k];
    saveSettings();
}

function saveSettings(): void {
    vfs.writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

// The music folders Dopamine indexes are the storage roots that hold music, e.g. the phone's
// internal storage and an SD card. MediaStore already knows every audio file in them.
function storageRoot(path: string): string {
    const m = /^(\/storage\/emulated\/\d+|\/storage\/[^/]+)/.exec(path);
    return m ? m[1] : path.substring(0, path.lastIndexOf('/')) || '/';
}

function wifiOnlySetting(): boolean {
    try {
        const file = `${MOBILE_APP_DATA}/mobile-settings.json`;
        if (!vfs.exists(file)) return true;
        return JSON.parse(vfs.readFile(file, 'utf-8')).onlineWifiOnly !== false;
    } catch {
        return true;
    }
}

// "Wi-Fi only" covers every online lookup: album covers, lyrics and missing song info.
async function onlineAllowedAsync(): Promise<boolean> {
    if (!wifiOnlySetting()) return true;
    const { type } = await DopamineNative.getNetworkType();
    return type === 'wifi';
}

function chosenMusicFolders(): string[] {
    try {
        const file = `${MOBILE_APP_DATA}/mobile-settings.json`;
        if (!vfs.exists(file)) return [];
        const folders = JSON.parse(vfs.readFile(file, 'utf-8')).musicFolders;
        return Array.isArray(folders) ? folders.filter((f: unknown) => typeof f === 'string' && f.length > 0) : [];
    } catch {
        return [];
    }
}

// Tells Dopamine which folders to index: the ones chosen in settings, or else every storage
// area that has music (internal storage, SD card). Songs outside them drop out of the library
// at the next indexing run; play history is kept.
function ensureFolders(tracks: MediaTrack[]): void {
    const db = new Database(`${MOBILE_APP_DATA}/Dopamine.db`);
    const chosen = chosenMusicFolders();
    const wanted = new Set(chosen.length > 0 ? chosen : tracks.map((t) => storageRoot(t.path)));
    if (wanted.size === 0) wanted.add('/storage/emulated/0');
    const existing = db.prepare('SELECT FolderID, Path FROM Folder').all() as Array<{ FolderID: number; Path: string }>;
    for (const f of existing) {
        if (!wanted.has(f.Path)) db.prepare('DELETE FROM Folder WHERE FolderID = ?').run(f.FolderID);
    }
    for (const path of wanted) {
        if (!existing.some((f) => f.Path === path)) {
            db.prepare('INSERT INTO Folder (Path, SafePath, ShowInCollection) VALUES (?, ?, 1)').run(path, path.toLowerCase());
        }
    }
}

let lastScan: MediaTrack[] = [];

/** Songs the library has now, in the folders that get indexed. */
function librarySongs(): string[] {
    const db = new Database(`${MOBILE_APP_DATA}/Dopamine.db`);
    let rows: Array<{ Path: string }> = [];
    try {
        rows = db.prepare('SELECT Path FROM Track').all() as Array<{ Path: string }>;
    } catch {
        // No library yet (first run).
    }
    return songsInFolders(
        rows.map((r) => vfs.norm(r.Path)),
        chosenMusicFolders().map((f) => vfs.norm(f)),
    );
}

export async function scanMediaAsync(): Promise<MediaTrack[]> {
    let { granted } = await DopamineNative.checkAudioPermission();
    if (!granted) ({ granted } = await DopamineNative.requestAudioPermission());
    if (!granted) return [];
    const { tracks } = await DopamineNative.scanAudio();
    // Android reports several artists as one name ("Fort Minor/Styles of Beyond").
    const keepWhole = namesWithSeparators(tracks.map((t) => t.albumArtist));
    for (const t of tracks) t.artists = splitArtistTag(t.artist, keepWhole);
    lastScan = tracks;
    mediaIndex.set(tracks);
    return tracks;
}

export function getLastScan(): MediaTrack[] {
    return lastScan;
}

let indexing: Promise<void> | undefined;

async function runIndexerAsync(arg: any): Promise<void> {
    try {
        const previousScan = lastScan;
        const tracks = await scanMediaAsync();
        // An empty or very short scan would make the indexer drop songs and add them back later
        // without their hearts, ratings and play counts. Wait for a scan that can be trusted.
        const check = checkScan(librarySongs(), new Set(tracks.map((t) => vfs.norm(t.path))));
        if (!check.trust) {
            console.warn(`Indexing skipped: ${check.reason}`);
            if (previousScan.length > 0) {
                lastScan = previousScan;
                mediaIndex.set(previousScan);
            }
            return;
        }
        ensureFolders(tracks);

        Object.assign(workerState.workerData.arg, arg);
        workerState.parentPort.postMessage = (message: any) => bus.emit('indexing-worker-message', message);

        // The same indexing code the desktop app runs in a worker thread.
        const { Ioc } = require('../../main/background-work/ioc/ioc');
        Ioc.registerAll();
        const indexer = Ioc.get('Indexer');
        if (arg.task === 'always') await indexer.indexCollectionAlwaysAsync();
        else if (arg.task === 'replaygain') indexer.reindexReplayGainForExistingTracks();
        else await indexer.indexCollectionIfOutdatedAsync();
        const db = new Database(`${MOBILE_APP_DATA}/Dopamine.db`);
        backfillMissingTags(db, tracks);
        splitJoinedArtists(db, tracks);
        addMissingGenres(db, tracks);
        Database.saveAll();
    } catch (e) {
        console.error('Indexing failed', e);
    } finally {
        bus.emit('indexing-worker-message', 'Done');
        bus.emit('indexing-worker-exit', 'Done');
    }
}

export async function initializeMobileAsync(): Promise<void> {
    await vfs.initAsync();
    const SQL = await initSqlJs({ locateFile: (f: string) => `assets/sqljs/${f}` });
    Database.init(SQL);
    vfs.mkdir(MOBILE_APP_DATA);
    loadSettings();
    OnlinePolicy.use(onlineAllowedAsync);

    bus.handleInvoke('settings:getAll', () => ({ ...settings }));
    bus.handleInvoke('settings:set', (key: string, value: any) => {
        settings[key] = value;
        saveSettings();
    });
    bus.handleSend('indexing-worker', (arg: any) => {
        // Only one indexing run at a time; a second request waits for the first.
        indexing = (indexing ?? Promise.resolve()).then(() => runIndexerAsync(arg));
    });

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            Database.saveAll();
            void vfs.flush();
        }
    });
    document.documentElement.classList.add('is-mobile');
}
