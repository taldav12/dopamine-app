import { Injectable } from '@angular/core';
import { Subject, Observable } from 'rxjs';
import { DatabaseFactory } from '../../data/database-factory';
import { TrackModel } from '../track/track-model';
import { ArtistStat, buildArtistStats, buildSongStats, periodEnd, periodStart, PlayHistoryRow, SongStat, StatsPeriod } from './play-stats';

/** Every counted play, with its timestamp, and the "most played" tables built from them. */
@Injectable({ providedIn: 'root' })
export class PlayHistoryService {
    private ready: boolean = false;
    private changed: Subject<void> = new Subject();

    public constructor(private databaseFactory: DatabaseFactory) {}

    public changed$: Observable<void> = this.changed.asObservable();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private db(): any {
        const database = this.databaseFactory.create();
        if (!this.ready) {
            database.exec(`CREATE TABLE IF NOT EXISTS PlayHistory (
                               PlayHistoryID   INTEGER PRIMARY KEY AUTOINCREMENT,
                               TrackPath       TEXT,
                               TrackTitle      TEXT,
                               FileName        TEXT,
                               AlbumTitle      TEXT,
                               AlbumArtists    TEXT,
                               TrackArtists    TEXT,
                               DatePlayed      INTEGER);`);
            database.exec('CREATE INDEX IF NOT EXISTS PlayHistoryDatePlayed ON PlayHistory(DatePlayed);');
            this.ready = true;
        }
        return database;
    }

    public recordPlay(track: TrackModel, when: number = Date.now()): void {
        const raw = track as unknown as { track?: { trackTitle?: string; albumTitle?: string; albumArtists?: string; artists?: string } };
        this.db()
            .prepare(
                `INSERT INTO PlayHistory (TrackPath, TrackTitle, FileName, AlbumTitle, AlbumArtists, TrackArtists, DatePlayed)
                 VALUES (@path, @title, @fileName, @album, @albumArtists, @artists, @when);`,
            )
            .run({
                path: track.path,
                title: raw.track?.trackTitle ?? track.rawTitle ?? '',
                fileName: track.fileName,
                album: raw.track?.albumTitle ?? '',
                albumArtists: raw.track?.albumArtists ?? '',
                artists: raw.track?.artists ?? '',
                when,
            });
        this.changed.next();
    }

    private rows(period: StatsPeriod, now: number): PlayHistoryRow[] {
        // Prefer the library's current tags (they may have been filled in since), falling back
        // to what was saved at play time for songs no longer in the library.
        return this.db()
            .prepare(
                `SELECT h.TrackPath AS path,
                        COALESCE(NULLIF(t.TrackTitle, ''), MAX(h.TrackTitle)) AS title,
                        COALESCE(t.FileName, MAX(h.FileName)) AS fileName,
                        COALESCE(NULLIF(t.AlbumTitle, ''), MAX(h.AlbumTitle)) AS album,
                        COALESCE(NULLIF(t.AlbumArtists, ''), MAX(h.AlbumArtists)) AS albumArtists,
                        COALESCE(NULLIF(t.Artists, ''), MAX(h.TrackArtists)) AS artists,
                        COUNT(*) AS plays,
                        MAX(h.DatePlayed) AS lastPlayed
                 FROM PlayHistory h
                 LEFT JOIN Track t ON t.Path = h.TrackPath
                 WHERE h.DatePlayed >= ? AND h.DatePlayed < ?
                 GROUP BY h.TrackPath;`,
            )
            .all(periodStart(period, now), periodEnd(period, now)) as PlayHistoryRow[];
    }

    /** Calendar years that have at least one play, newest first (in the phone's time zone). */
    public getYearsWithPlays(): number[] {
        const rows = this.db().prepare('SELECT DatePlayed AS d FROM PlayHistory;').all() as Array<{ d: number }>;
        return [...new Set(rows.map((r) => new Date(r.d).getFullYear()))].sort((a, b) => b - a);
    }

    public getSongStats(period: StatsPeriod, now: number = Date.now()): SongStat[] {
        return buildSongStats(this.rows(period, now));
    }

    public getArtistStats(period: StatsPeriod, now: number = Date.now()): ArtistStat[] {
        return buildArtistStats(this.rows(period, now));
    }
}
