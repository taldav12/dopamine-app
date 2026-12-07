import { Injectable } from '@angular/core';
import { Subject, Observable } from 'rxjs';
import { DatabaseFactory } from '../../data/database-factory';
import { TrackModel } from '../track/track-model';
import {
    buildStatsReport,
    ListenRow,
    periodEnd,
    periodStart,
    SKIP_MIN_LISTEN_MS,
    SongTotalsRow,
    StatsPeriod,
    StatsReport,
} from './play-stats';

export interface ListenInfo {
    startedAt: number;
    listenedMs: number;
    durationMs: number;
    /** Where in the song it stopped, or -1 when not known. */
    endPositionMs: number;
    completed: boolean;
}

/**
 * Every counted play with its timestamp, and every listen (how long, whether it finished), and
 * the stats built from them.
 */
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
            // One row each time a song stops: it ended, or you moved on. Gives listening time and
            // skip ratios. Older plays (from before this log existed) only have the PlayHistory row.
            database.exec(`CREATE TABLE IF NOT EXISTS ListenLog (
                               ListenLogID     INTEGER PRIMARY KEY AUTOINCREMENT,
                               TrackPath       TEXT,
                               TrackTitle      TEXT,
                               FileName        TEXT,
                               AlbumTitle      TEXT,
                               AlbumArtists    TEXT,
                               TrackArtists    TEXT,
                               Genres          TEXT,
                               StartedAt       INTEGER,
                               ListenedMs      INTEGER,
                               DurationMs      INTEGER,
                               EndPositionMs   INTEGER,
                               Completed       INTEGER);`);
            database.exec('CREATE INDEX IF NOT EXISTS ListenLogStartedAt ON ListenLog(StartedAt);');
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

    /** Logs one listen of a song: from when it started until it ended or you moved on. */
    public recordListen(track: TrackModel, listen: ListenInfo): void {
        if (!(listen.listenedMs > 0)) return;
        const raw = track as unknown as {
            track?: { trackTitle?: string; albumTitle?: string; albumArtists?: string; artists?: string; genres?: string };
        };
        this.db()
            .prepare(
                `INSERT INTO ListenLog (TrackPath, TrackTitle, FileName, AlbumTitle, AlbumArtists, TrackArtists, Genres,
                                        StartedAt, ListenedMs, DurationMs, EndPositionMs, Completed)
                 VALUES (@path, @title, @fileName, @album, @albumArtists, @artists, @genres,
                         @startedAt, @listenedMs, @durationMs, @endPositionMs, @completed);`,
            )
            .run({
                path: track.path,
                title: raw.track?.trackTitle ?? track.rawTitle ?? '',
                fileName: track.fileName,
                album: raw.track?.albumTitle ?? '',
                albumArtists: raw.track?.albumArtists ?? '',
                artists: raw.track?.artists ?? '',
                genres: raw.track?.genres ?? '',
                startedAt: Math.round(listen.startedAt),
                listenedMs: Math.round(listen.listenedMs),
                durationMs: Math.round(listen.durationMs),
                endPositionMs: Math.round(listen.endPositionMs),
                completed: listen.completed ? 1 : 0,
            });
        this.changed.next();
    }

    /** When the listen log starts (undefined: nothing logged yet). Older plays get an estimated listening time. */
    public getListenLogStart(): number | undefined {
        const row = this.db().prepare('SELECT MIN(StartedAt) AS t FROM ListenLog;').get() as { t: number | null } | undefined;
        return row?.t ?? undefined;
    }

    /**
     * Per-song totals for the period: counted plays from PlayHistory, listening time from the
     * listen log. Plays from before the log existed count as one full song length each.
     */
    private songTotals(from: number, to: number): SongTotalsRow[] {
        const logStart = this.getListenLogStart() ?? Number.MAX_SAFE_INTEGER;
        // Prefer the library's current tags (they may have been filled in since), falling back
        // to what was saved at the time for songs no longer in the library.
        const plays = this.db()
            .prepare(
                `SELECT h.TrackPath AS path,
                        COALESCE(NULLIF(t.TrackTitle, ''), MAX(h.TrackTitle)) AS title,
                        COALESCE(t.FileName, MAX(h.FileName)) AS fileName,
                        COALESCE(NULLIF(t.AlbumTitle, ''), MAX(h.AlbumTitle)) AS album,
                        COALESCE(NULLIF(t.AlbumArtists, ''), MAX(h.AlbumArtists)) AS albumArtists,
                        COALESCE(NULLIF(t.Artists, ''), MAX(h.TrackArtists)) AS artists,
                        COALESCE(t.Genres, '') AS genres,
                        COUNT(*) AS plays,
                        SUM(CASE WHEN h.DatePlayed < @logStart THEN COALESCE(t.Duration, 0) ELSE 0 END) AS playtimeMs,
                        MAX(h.DatePlayed) AS lastPlayed
                 FROM PlayHistory h
                 LEFT JOIN Track t ON t.Path = h.TrackPath
                 WHERE h.DatePlayed >= @from AND h.DatePlayed < @to
                 GROUP BY h.TrackPath;`,
            )
            .all({ from, to, logStart }) as SongTotalsRow[];
        const listened = this.db()
            .prepare(
                `SELECT l.TrackPath AS path,
                        COALESCE(NULLIF(t.TrackTitle, ''), MAX(l.TrackTitle)) AS title,
                        COALESCE(t.FileName, MAX(l.FileName)) AS fileName,
                        COALESCE(NULLIF(t.AlbumTitle, ''), MAX(l.AlbumTitle)) AS album,
                        COALESCE(NULLIF(t.AlbumArtists, ''), MAX(l.AlbumArtists)) AS albumArtists,
                        COALESCE(NULLIF(t.Artists, ''), MAX(l.TrackArtists)) AS artists,
                        COALESCE(NULLIF(t.Genres, ''), MAX(l.Genres), '') AS genres,
                        0 AS plays,
                        SUM(l.ListenedMs) AS playtimeMs,
                        MAX(l.StartedAt) AS lastPlayed
                 FROM ListenLog l
                 LEFT JOIN Track t ON t.Path = l.TrackPath
                 WHERE l.StartedAt >= @from AND l.StartedAt < @to
                 GROUP BY l.TrackPath;`,
            )
            .all({ from, to }) as SongTotalsRow[];

        const byPath = new Map<string, SongTotalsRow>(plays.map((r) => [r.path, { ...r }]));
        for (const l of listened) {
            const r = byPath.get(l.path);
            if (r == undefined) {
                byPath.set(l.path, { ...l });
            } else {
                r.playtimeMs += l.playtimeMs;
                r.lastPlayed = Math.max(r.lastPlayed, l.lastPlayed);
                if (!r.genres) r.genres = l.genres;
            }
        }
        return [...byPath.values()];
    }

    private listens(from: number, to: number): ListenRow[] {
        return this.db()
            .prepare(
                `SELECT TrackPath AS path, ListenedMs AS listenedMs, DurationMs AS durationMs,
                        EndPositionMs AS endPositionMs, Completed AS completed
                 FROM ListenLog
                 WHERE StartedAt >= @from AND StartedAt < @to AND ListenedMs >= @min;`,
            )
            .all({ from, to, min: SKIP_MIN_LISTEN_MS }) as ListenRow[];
    }

    /** Top songs, albums, artists and genres, listening time and skip ratios for a period. */
    public getReport(period: StatsPeriod, now: number = Date.now()): StatsReport {
        const from = periodStart(period, now);
        const to = periodEnd(period, now);
        return buildStatsReport(this.songTotals(from, to), this.listens(from, to));
    }

    /** Calendar years that have at least one play, newest first (in the phone's time zone). */
    public getYearsWithPlays(): number[] {
        const rows = this.db()
            .prepare('SELECT DatePlayed AS d FROM PlayHistory UNION ALL SELECT StartedAt AS d FROM ListenLog;')
            .all() as Array<{ d: number }>;
        return [...new Set(rows.map((r) => new Date(r.d).getFullYear()))].sort((a, b) => b - a);
    }
}
