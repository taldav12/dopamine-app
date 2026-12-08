import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { DatabaseFactory } from '../../app/data/database-factory';
import { DopamineNative } from '../native';

export const SONG_VOLUME_MIN = 50;
export const SONG_VOLUME_MAX = 200;
export const SONG_VOLUME_STEP = 5;

/** A level the slider can show: 50 to 200, in steps of 5. */
export function clampSongVolume(percent: number): number {
    if (!Number.isFinite(percent)) return 100;
    const stepped = Math.round(percent / SONG_VOLUME_STEP) * SONG_VOLUME_STEP;
    return Math.max(SONG_VOLUME_MIN, Math.min(SONG_VOLUME_MAX, stepped));
}

/**
 * Song volume: a level per song (100% = as recorded), kept in the app's database. The levels go
 * to the phone's player, which applies each one the moment its song starts.
 */
@Injectable({ providedIn: 'root' })
export class SongVolumeService {
    private volumes?: Map<string, number>;
    private changed: Subject<void> = new Subject();
    public changed$: Observable<void> = this.changed.asObservable();
    /** Changes whenever a level changes; lists use it to redraw their badges. */
    public version: number = 0;

    public constructor(private databaseFactory: DatabaseFactory) {}

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private db(): any {
        const db = this.databaseFactory.create();
        db.exec('CREATE TABLE IF NOT EXISTS SongVolume (Path TEXT PRIMARY KEY, Percent INTEGER);');
        return db;
    }

    private all(): Map<string, number> {
        if (this.volumes == undefined) {
            try {
                const rows = this.db().prepare('SELECT Path AS path, Percent AS percent FROM SongVolume;').all() as Array<{
                    path: string;
                    percent: number;
                }>;
                this.volumes = new Map(rows.map((r) => [r.path, clampSongVolume(r.percent)]));
            } catch {
                this.volumes = new Map();
            }
        }
        return this.volumes;
    }

    /** The song's level in percent; 100 when it was never changed. */
    public get(path: string | undefined): number {
        return (path && this.all().get(path)) || 100;
    }

    public isAdjusted(path: string | undefined): boolean {
        return this.get(path) !== 100;
    }

    /** Sets a song's level; the player applies it at once if the song is playing. */
    public set(path: string, percent: number): void {
        const value = clampSongVolume(percent);
        const volumes = this.all();
        if ((volumes.get(path) ?? 100) === value) return;
        if (value === 100) volumes.delete(path);
        else volumes.set(path, value);
        try {
            if (value === 100) this.db().prepare('DELETE FROM SongVolume WHERE Path = ?;').run(path);
            else this.db().prepare('INSERT OR REPLACE INTO SongVolume (Path, Percent) VALUES (?, ?);').run(path, value);
        } catch {
            // Applies for now; not remembered after a restart.
        }
        this.version++;
        this.changed.next();
        void this.sendToPlayerAsync();
    }

    /** Hands the player every level that isn't 100% (at start, and after each change). */
    public async sendToPlayerAsync(): Promise<void> {
        try {
            await DopamineNative.playerSetSongVolumes({ volumes: Object.fromEntries(this.all()) });
        } catch {
            // The player isn't available (browser preview); nothing to adjust.
        }
    }
}
