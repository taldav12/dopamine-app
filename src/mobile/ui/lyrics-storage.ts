/** Where a song's saved lyrics came from: a file next to it, its tags, the internet, or none found. */
export type LyricsSource = 'file' | 'tags' | 'online' | 'none';

export interface SavedLyrics {
    path: string;
    text: string;
    source: LyricsSource;
    /** When the song and the file next to it were last read (ms since epoch, 0: never). */
    filesCheckedAt: number;
    /** The song file's own date at that moment: another date means the file was changed. */
    fileDate: number;
    /** When they were last looked for online (0: never). */
    onlineCheckedAt: number;
}

export interface LyricsStorage {
    allAsync(): Promise<SavedLyrics[]>;
    saveAsync(songs: SavedLyrics[]): Promise<void>;
    removeAsync(paths: string[]): Promise<void>;
}

const DB_NAME = 'dopamine-lyrics';
const STORE = 'songs';

/**
 * The lyrics have a database of their own on the phone, one record per song. In Dopamine's own
 * database they'd all be written again with every play count.
 */
export class PhoneLyricsStorage implements LyricsStorage {
    private db?: Promise<IDBDatabase>;

    private open(): Promise<IDBDatabase> {
        this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, 1);
            request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'path' });
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        }).catch((e: unknown) => {
            this.db = undefined;
            throw e;
        });
        return this.db;
    }

    public async allAsync(): Promise<SavedLyrics[]> {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll() as IDBRequest<SavedLyrics[]>;
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    public saveAsync(songs: SavedLyrics[]): Promise<void> {
        return this.write((store) => songs.forEach((s) => store.put(s)));
    }

    public removeAsync(paths: string[]): Promise<void> {
        return this.write((store) => paths.forEach((p) => store.delete(p)));
    }

    private async write(change: (store: IDBObjectStore) => void): Promise<void> {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
            change(tx.objectStore(STORE));
        });
    }
}
