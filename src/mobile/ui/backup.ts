/**
 * Backup and restore of everything the person has made in the app: the database (ratings,
 * favorites, play counts, play history and stats, song volumes, looked-up album info),
 * playlists, settings, and any themes or translations of their own. All of it lives under
 * /dopamine in the app's file store. Caches (album covers, artist pictures) and logs are left
 * out: they are rebuilt on their own, and covers would make the file huge.
 *
 * The backup is one JSON file: { kind, version, createdAt, files: { path: base64 } }.
 */

export const BACKUP_KIND = 'dopamine-android-backup';
export const BACKUP_VERSION = 1;
export const APP_ROOT = '/dopamine';
export const DATABASE_FILE = `${APP_ROOT}/Dopamine.db`;
export const PLAYLISTS_DIR = `${APP_ROOT}/Playlists`;
const COVER_ART_DIR = `${APP_ROOT}/Cache/CoverArt`;

/** Folders under APP_ROOT that are not backed up, and are left alone by a restore. */
const SKIPPED_DIRS = [`${APP_ROOT}/Cache`, `${APP_ROOT}/logs`];

export interface BackupFile {
    kind: string;
    version: number;
    /** When the backup was made, ISO 8601. */
    createdAt: string;
    /** App file path → contents, base64. */
    files: Record<string, string>;
}

/** The part of the app's file store (shims/vfs) that backup needs. */
export interface FileStore {
    readdir(path: string, options: { withFileTypes: true }): Array<{ name: string; isDirectory(): boolean }>;
    getFileBytes(path: string): Uint8Array | undefined;
    writeFile(path: string, data: Uint8Array): void;
    unlink(path: string): void;
    exists(path: string): boolean;
}

/** What a backup holds, for asking before a restore. */
export interface BackupSummary {
    createdAt: Date;
    files: number;
    playlists: number;
    bytes: number;
}

export function isBackedUpPath(path: string): boolean {
    if (!path.startsWith(APP_ROOT + '/')) return false;
    if (path.split('/').some((part) => part === '..' || part === '.')) return false;
    return !SKIPPED_DIRS.some((dir) => path === dir || path.startsWith(dir + '/'));
}

/** Every app file that goes into a backup, sorted. */
export function listBackupPaths(store: FileStore): string[] {
    const out: string[] = [];
    const walk = (dir: string): void => {
        let entries: Array<{ name: string; isDirectory(): boolean }>;
        try {
            entries = store.readdir(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const e of entries) {
            const path = `${dir}/${e.name}`;
            if (SKIPPED_DIRS.includes(path)) continue;
            if (e.isDirectory()) walk(path);
            else if (isBackedUpPath(path)) out.push(path);
        }
    };
    walk(APP_ROOT);
    return out.sort();
}

export function createBackup(store: FileStore, now: Date = new Date()): BackupFile {
    const files: Record<string, string> = {};
    for (const path of listBackupPaths(store)) {
        const bytes = store.getFileBytes(path);
        if (bytes) files[path] = bytesToBase64(bytes);
    }
    return { kind: BACKUP_KIND, version: BACKUP_VERSION, createdAt: now.toISOString(), files };
}

/** Reads a backup file's text. Throws an Error with a message for the person when it isn't one. */
export function parseBackup(text: string): BackupFile {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error("This isn't a Dopamine backup file.");
    }
    const b = data as Partial<BackupFile> | null;
    if (!b || typeof b !== 'object' || b.kind !== BACKUP_KIND || typeof b.files !== 'object' || b.files == null) {
        throw new Error("This isn't a Dopamine backup file.");
    }
    if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) {
        throw new Error('This backup was made by a newer version of Dopamine. Update the app, then try again.');
    }
    const files: Record<string, string> = {};
    for (const [path, content] of Object.entries(b.files)) {
        if (!isBackedUpPath(path) || typeof content !== 'string') throw new Error('This backup file is damaged.');
        files[path] = content;
    }
    const db = files[DATABASE_FILE];
    if (!db || !isSqlite(base64ToBytes(db))) throw new Error('This backup file is damaged: it has no library database.');
    const createdAt = typeof b.createdAt === 'string' && !isNaN(Date.parse(b.createdAt)) ? b.createdAt : new Date(0).toISOString();
    return { kind: BACKUP_KIND, version: b.version, createdAt, files };
}

export function summarizeBackup(backup: BackupFile): BackupSummary {
    const paths = Object.keys(backup.files);
    return {
        createdAt: new Date(backup.createdAt),
        files: paths.length,
        playlists: paths.filter((p) => p.startsWith(PLAYLISTS_DIR + '/') && !/\.(png|jpe?g)$/i.test(p)).length,
        // base64 is 4 characters for every 3 bytes.
        bytes: Object.values(backup.files).reduce((n, b) => n + Math.floor((b.length * 3) / 4), 0),
    };
}

/**
 * Puts the backup's files in place of the app's own. App files that aren't in the backup are
 * removed (a playlist made after the backup, say); caches and logs are left as they are.
 */
export function applyBackup(store: FileStore, backup: BackupFile): void {
    for (const path of listBackupPaths(store)) {
        if (!(path in backup.files)) store.unlink(path);
    }
    for (const [path, content] of Object.entries(backup.files)) {
        if (isBackedUpPath(path)) store.writeFile(path, base64ToBytes(content));
    }
}

/** The SQLite calls dropMissingArtwork makes (a better-sqlite3 style database). */
export interface ArtworkDatabase {
    prepare(sql: string): { all(...args: unknown[]): unknown[]; run(...args: unknown[]): unknown };
}

/**
 * Album covers are kept in the cache, which isn't backed up. On another phone the restored
 * database would point at covers that aren't there, and they'd never come back. So this
 * forgets those covers and marks their songs, and the next library scan finds them again.
 * Returns how many albums need their cover again.
 */
export function dropMissingArtwork(db: ArtworkDatabase, exists: (path: string) => boolean): number {
    let rows: Array<{ id: number; albumKey: string; artworkId: string }>;
    try {
        rows = db
            .prepare('SELECT AlbumArtworkID AS id, AlbumKey AS albumKey, ArtworkID AS artworkId FROM AlbumArtwork;')
            .all() as typeof rows;
    } catch {
        return 0;
    }
    let dropped = 0;
    for (const r of rows) {
        if (r.artworkId && exists(`${COVER_ART_DIR}/${r.artworkId}.jpg`)) continue;
        db.prepare('DELETE FROM AlbumArtwork WHERE AlbumArtworkID = ?;').run(r.id);
        db.prepare('UPDATE Track SET NeedsAlbumArtworkIndexing = 1 WHERE AlbumKey = ?;').run(r.albumKey);
        dropped++;
    }
    return dropped;
}

function isSqlite(bytes: Uint8Array): boolean {
    const magic = 'SQLite format 3\u0000';
    if (bytes.length < magic.length) return false;
    for (let i = 0; i < magic.length; i++) if (bytes[i] !== magic.charCodeAt(i)) return false;
    return true;
}

export function bytesToBase64(bytes: Uint8Array): string {
    // In pieces: String.fromCharCode can't take millions of arguments at once.
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
    let binary: string;
    try {
        binary = atob(base64);
    } catch {
        throw new Error('This backup file is damaged.');
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

/** "2.4 MB" */
export function formatBytes(n: number): string {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
