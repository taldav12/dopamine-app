import { Injectable } from '@angular/core';
import { Subject, Observable } from 'rxjs';
import { DatabaseFactory } from '../../data/database-factory';
import { TrackModel } from '../track/track-model';
import {
    buildStatsReport,
    countNew,
    HourOfWeek,
    HourRow,
    hoursOfWeek,
    hourTotals,
    periodEnd,
    periodStart,
    PlayedSong,
    DayOfYear,
    dayOfYear,
    ratedListenSql,
    skippedListenSql,
    SongTotalsRow,
    StatsExtras,
    StatsPeriod,
    StatsReport,
    weekdayCounts,
    weekdayTotals,
} from './play-stats';

export interface ListenInfo {
    startedAt: number;
    listenedMs: number;
    durationMs: number;
    /** Where in the song it stopped, or -1 when not known. */
    endPositionMs: number;
    completed: boolean;
    /** Whether this listen counted as a play (a minute of listening, or start to end for short songs). */
    counted: boolean;
}

/** Listens and plays older than this move to the archive, and are added up per calendar year. */
export const DETAIL_KEPT_MS = 365 * 24 * 60 * 60 * 1000;
/** They move about a month's worth at a time, because each move writes a whole archive file. */
const ROLL_UP_BATCH_MS = 30 * 24 * 60 * 60 * 1000;
const ROLL_UP_EVERY_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type SongTags = { title: string; fileName: string; album: string; albumArtists: string; artists: string; genres: string };

/**
 * The listening history behind the stats, kept small:
 *  - StatSong: each song once (path and tags), so history rows are just numbers;
 *  - Listen: each time a song stopped (it ended, or you moved on): listening time, whether it
 *    was skipped, whether it counted as a play;
 *  - OldPlay: plays from the first version, which kept only the time of each play;
 *  - YearTotal: anything older than 12 months, added up per song and calendar year
 *    (listening time, plays, skips, listens that count toward the skip ratio);
 *  - HourTotal: the same listening, added up per calendar year, weekday and hour of the day.
 * Week, month and past 12 months come from the detailed rows; a calendar year or all time
 * also add the yearly totals.
 * The listens older than 12 months are all kept too, in one archive database per calendar year.
 * No screen reads those, so they don't slow anything down.
 */
@Injectable({ providedIn: 'root' })
export class PlayHistoryService {
    private ready: boolean = false;
    private changed: Subject<void> = new Subject();
    private songIds: Map<string, number> = new Map();
    private lastRollUp: number = 0;

    public constructor(private databaseFactory: DatabaseFactory) {}

    public changed$: Observable<void> = this.changed.asObservable();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private db(): any {
        const database = this.databaseFactory.create();
        if (!this.ready) {
            this.ready = true;
            database.exec(`CREATE TABLE IF NOT EXISTS StatSong (
                               SongID        INTEGER PRIMARY KEY AUTOINCREMENT,
                               Path          TEXT UNIQUE,
                               Title         TEXT,
                               FileName      TEXT,
                               Album         TEXT,
                               AlbumArtists  TEXT,
                               Artists       TEXT,
                               Genres        TEXT);`);
            database.exec(`CREATE TABLE IF NOT EXISTS Listen (
                               SongID         INTEGER,
                               StartedAt      INTEGER,
                               ListenedMs     INTEGER,
                               DurationMs     INTEGER,
                               EndPositionMs  INTEGER,
                               Completed      INTEGER,
                               Counted        INTEGER);`);
            database.exec('CREATE INDEX IF NOT EXISTS ListenStartedAt ON Listen(StartedAt);');
            // EstimatedMs: their listening time wasn't kept, so it's the song's length.
            database.exec(`CREATE TABLE IF NOT EXISTS OldPlay (
                               SongID       INTEGER,
                               PlayedAt     INTEGER,
                               EstimatedMs  INTEGER);`);
            database.exec('CREATE INDEX IF NOT EXISTS OldPlayPlayedAt ON OldPlay(PlayedAt);');
            database.exec(`CREATE TABLE IF NOT EXISTS YearTotal (
                               SongID      INTEGER,
                               Year        INTEGER,
                               PlaytimeMs  INTEGER,
                               Plays       INTEGER,
                               Skips       INTEGER,
                               Rated       INTEGER,
                               LastPlayed  INTEGER,
                               PRIMARY KEY (SongID, Year));`);
            // Weekday: Monday is 0. Hour: midnight is 0.
            database.exec(`CREATE TABLE IF NOT EXISTS HourTotal (
                               Year        INTEGER,
                               Weekday     INTEGER,
                               Hour        INTEGER,
                               PlaytimeMs  INTEGER,
                               PRIMARY KEY (Year, Weekday, Hour));`);
            database.exec('CREATE TABLE IF NOT EXISTS StatsInfo (Key TEXT PRIMARY KEY, Value INTEGER);');
            this.convertOldHistory(database);
            this.addNewerColumns(database);
        }
        return database;
    }

    /** The first version kept every play as a row of text. Moves those plays into the new tables, once. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private convertOldHistory(database: any): void {
        const old = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'PlayHistory';").get();
        if (!old) return;
        database.transaction(() => {
            database.exec(`INSERT OR IGNORE INTO StatSong (Path, Title, FileName, Album, AlbumArtists, Artists, Genres)
                           SELECT TrackPath, MAX(TrackTitle), MAX(FileName), MAX(AlbumTitle), MAX(AlbumArtists), MAX(TrackArtists), ''
                           FROM PlayHistory GROUP BY TrackPath;`);
            // Listening time wasn't kept then: each play counts as the song's full length.
            database.exec(`INSERT INTO OldPlay (SongID, PlayedAt, EstimatedMs)
                           SELECT s.SongID, h.DatePlayed, COALESCE((SELECT t.Duration FROM Track t WHERE t.Path = h.TrackPath LIMIT 1), 0)
                           FROM PlayHistory h JOIN StatSong s ON s.Path = h.TrackPath;`);
            database.exec('DROP TABLE PlayHistory;');
            // From here on listening time and skips are logged; the stats screen mentions it.
            database.prepare("INSERT OR IGNORE INTO StatsInfo (Key, Value) VALUES ('ListensSince', ?);").run(Date.now());
        })();
    }

    /** Columns that came after the first release of these tables. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private addNewerColumns(database: any): void {
        const has = (table: string, column: string): boolean =>
            (database.prepare(`PRAGMA table_info(${table});`).all() as Array<{ name: string }>).some((c) => c.name === column);
        // Minutes ahead of UTC where the listen happened (empty for listens from before this column).
        if (!has('Listen', 'OffsetMin')) database.exec('ALTER TABLE Listen ADD COLUMN OffsetMin INTEGER;');
        if (!has('StatSong', 'FirstPlayed')) database.exec('ALTER TABLE StatSong ADD COLUMN FirstPlayed INTEGER;');
        // Songs without a first play come from before this column, or from an older version of the app
        // installed over a newer one. Yearly totals only know a song's last play, which is in the
        // right year at least.
        if (!database.prepare('SELECT 1 AS yes FROM StatSong WHERE FirstPlayed IS NULL LIMIT 1;').get()) return;
        database.exec(`UPDATE StatSong SET FirstPlayed = x.t FROM (
                           SELECT SongID, MIN(t) AS t FROM (
                               SELECT SongID, StartedAt AS t FROM Listen
                               UNION ALL SELECT SongID, PlayedAt FROM OldPlay
                               UNION ALL SELECT SongID, LastPlayed FROM YearTotal
                           ) GROUP BY SongID
                       ) x WHERE x.SongID = StatSong.SongID AND StatSong.FirstPlayed IS NULL;`);
    }

    private tagsOf(track: TrackModel): SongTags {
        const raw = track as unknown as {
            track?: { trackTitle?: string; albumTitle?: string; albumArtists?: string; artists?: string; genres?: string };
        };
        return {
            title: raw.track?.trackTitle ?? track.rawTitle ?? '',
            fileName: track.fileName,
            album: raw.track?.albumTitle ?? '',
            albumArtists: raw.track?.albumArtists ?? '',
            artists: raw.track?.artists ?? '',
            genres: raw.track?.genres ?? '',
        };
    }

    /** The song's id in StatSong, adding it (or refreshing its tags) as needed. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private songId(database: any, track: TrackModel): number {
        const tags = this.tagsOf(track);
        database
            .prepare(
                `INSERT INTO StatSong (Path, Title, FileName, Album, AlbumArtists, Artists, Genres)
                 VALUES (@path, @title, @fileName, @album, @albumArtists, @artists, @genres)
                 ON CONFLICT(Path) DO UPDATE SET Title = excluded.Title, FileName = excluded.FileName, Album = excluded.Album,
                     AlbumArtists = excluded.AlbumArtists, Artists = excluded.Artists, Genres = excluded.Genres;`,
            )
            .run({ path: track.path, ...tags });
        let id = this.songIds.get(track.path);
        if (id == undefined) {
            id = (database.prepare('SELECT SongID AS id FROM StatSong WHERE Path = ?;').get(track.path) as { id: number }).id;
            this.songIds.set(track.path, id);
        }
        return id;
    }

    /** Logs one listen of a song: from when it started until it ended or you moved on. */
    public recordListen(track: TrackModel, listen: ListenInfo): void {
        if (!(listen.listenedMs > 0)) return;
        const database = this.db();
        const id = this.songId(database, track);
        const startedAt = Math.round(listen.startedAt);
        database
            .prepare(
                `INSERT INTO Listen (SongID, StartedAt, ListenedMs, DurationMs, EndPositionMs, Completed, Counted, OffsetMin)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
            )
            .run(
                id,
                startedAt,
                Math.round(listen.listenedMs),
                Math.round(listen.durationMs),
                Math.round(listen.endPositionMs),
                listen.completed ? 1 : 0,
                listen.counted ? 1 : 0,
                -new Date(startedAt).getTimezoneOffset(),
            );
        database
            .prepare(
                'UPDATE StatSong SET FirstPlayed = @startedAt WHERE SongID = @id AND (FirstPlayed IS NULL OR FirstPlayed > @startedAt);',
            )
            .run({ id, startedAt });
        this.changed.next();
    }

    /**
     * Copies listens and plays older than 12 months to the archive, adds them up per song and
     * per hour of the week for their calendar year, and removes the detailed rows. Looks at most
     * once an hour, and has something to do about once a month.
     */
    public rollUp(now: number = Date.now()): void {
        if (now - this.lastRollUp < ROLL_UP_EVERY_MS) return;
        this.lastRollUp = now;
        const database = this.db();
        const cutoff = now - DETAIL_KEPT_MS;
        const oldest = database
            .prepare('SELECT MIN(t) AS t FROM (SELECT MIN(StartedAt) AS t FROM Listen UNION ALL SELECT MIN(PlayedAt) FROM OldPlay);')
            .get() as { t: number | null };
        if (oldest?.t == undefined || oldest.t >= cutoff - ROLL_UP_BATCH_MS) return;

        const insert = database.prepare(
            `INSERT INTO YearTotal (SongID, Year, PlaytimeMs, Plays, Skips, Rated, LastPlayed)
             SELECT * FROM (
                 SELECT SongID, @year, SUM(pt), SUM(pl), SUM(sk), SUM(rt), MAX(lp) FROM (
                     SELECT l.SongID, l.ListenedMs AS pt, l.Counted AS pl, ${skippedListenSql('l')} AS sk, ${ratedListenSql('l')} AS rt, l.StartedAt AS lp
                     FROM Listen l WHERE l.StartedAt >= @from AND l.StartedAt < @to
                     UNION ALL
                     SELECT p.SongID, p.EstimatedMs, 1, 0, 0, p.PlayedAt FROM OldPlay p WHERE p.PlayedAt >= @from AND p.PlayedAt < @to
                 ) GROUP BY SongID
             ) WHERE true
             ON CONFLICT(SongID, Year) DO UPDATE SET
                 PlaytimeMs = PlaytimeMs + excluded.PlaytimeMs, Plays = Plays + excluded.Plays, Skips = Skips + excluded.Skips,
                 Rated = Rated + excluded.Rated, LastPlayed = MAX(LastPlayed, excluded.LastPlayed);`,
        );
        const insertHour = database.prepare(
            `INSERT INTO HourTotal (Year, Weekday, Hour, PlaytimeMs) VALUES (@year, @weekday, @hour, @ms)
             ON CONFLICT(Year, Weekday, Hour) DO UPDATE SET PlaytimeMs = PlaytimeMs + excluded.PlaytimeMs;`,
        );
        const years: Array<{ year: number; from: number; to: number }> = [];
        const lastYear = new Date(cutoff).getFullYear();
        for (let year = new Date(oldest.t).getFullYear(); year <= lastYear; year++) {
            const from = new Date(year, 0, 1).getTime();
            const to = Math.min(new Date(year + 1, 0, 1).getTime(), cutoff);
            years.push({ year, from, to });
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const archives: any[] = [];
        try {
            // The archive comes first: if anything goes wrong there, the listens stay where they are.
            for (const { year, from, to } of years) this.archive(database, year, from, to, archives);
            database.transaction(() => {
                for (const { year, from, to } of years) {
                    insert.run({ year, from, to });
                    for (const h of hoursOfWeek(this.hourRows(database, from, to))) insertHour.run({ year, ...h });
                }
                // The first day the hour totals cover (years added up before they existed have none).
                database.prepare("INSERT OR IGNORE INTO StatsInfo (Key, Value) VALUES ('HoursSince', ?);").run(oldest.t);
                database.prepare('DELETE FROM Listen WHERE StartedAt < ?;').run(cutoff);
                database.prepare('DELETE FROM OldPlay WHERE PlayedAt < ?;').run(cutoff);
            })();
        } finally {
            for (const archive of archives) archive.close();
        }
        // On the phone a database is written out a little after it changes. Written right after the
        // archive, both reach storage in one go, so a listen is never missing from both.
        database.save?.();
    }

    /** Copies the listens and plays in [from, to) to the year's archive. Ones already there are left alone. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private archive(database: any, year: number, from: number, to: number, opened: any[]): void {
        const row = database
            .prepare(
                `SELECT COUNT(*) AS n, json_group_array(json_array(StartedAt, SongID, Estimated, ListenedMs, DurationMs, EndPositionMs, Completed, Counted, OffsetMin)) AS list
                 FROM (
                     SELECT StartedAt, SongID, 0 AS Estimated, ListenedMs, DurationMs, EndPositionMs, Completed, Counted, OffsetMin
                     FROM Listen WHERE StartedAt >= @from AND StartedAt < @to
                     UNION ALL
                     SELECT PlayedAt, SongID, 1, EstimatedMs, NULL, NULL, NULL, 1, NULL FROM OldPlay WHERE PlayedAt >= @from AND PlayedAt < @to
                 );`,
            )
            .get({ from, to }) as { n: number; list: string };
        if (row.n === 0) return;
        const archive = this.databaseFactory.createListenArchive(year);
        opened.push(archive);
        // SongID is StatSong's in the main database. Estimated: from OldPlay, see there.
        archive.exec(`CREATE TABLE IF NOT EXISTS Listen (
                          StartedAt      INTEGER,
                          SongID         INTEGER,
                          Estimated      INTEGER,
                          ListenedMs     INTEGER,
                          DurationMs     INTEGER,
                          EndPositionMs  INTEGER,
                          Completed      INTEGER,
                          Counted        INTEGER,
                          OffsetMin      INTEGER,
                          PRIMARY KEY (StartedAt, SongID, Estimated)) WITHOUT ROWID;`);
        archive
            .prepare(
                `INSERT OR IGNORE INTO Listen (StartedAt, SongID, Estimated, ListenedMs, DurationMs, EndPositionMs, Completed, Counted, OffsetMin)
                 SELECT ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `json_extract(value, '$[${i}]')`).join(', ')} FROM json_each(?);`,
            )
            .run(row.list);
    }

    /** Listening time per hour, for the listens and plays in [from, to) that are kept in detail. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private hourRows(database: any, from: number, to: number): HourRow[] {
        return database
            .prepare(
                `SELECT h, local, SUM(ms) AS ms FROM (
                     SELECT (StartedAt + COALESCE(OffsetMin, 0) * 60000) / 3600000 AS h, OffsetMin IS NOT NULL AS local, ListenedMs AS ms
                     FROM Listen WHERE StartedAt >= @from AND StartedAt < @to
                     UNION ALL
                     SELECT PlayedAt / 3600000, 0, EstimatedMs FROM OldPlay WHERE PlayedAt >= @from AND PlayedAt < @to
                 ) GROUP BY h, local;`,
            )
            .all({ from, to }) as HourRow[];
    }

    /**
     * When the old play history was converted (undefined: there was none). Plays from before then
     * count as the song's full length, and have no skips.
     */
    public getListenLogStart(): number | undefined {
        const row = this.db().prepare("SELECT Value AS t FROM StatsInfo WHERE Key = 'ListensSince';").get() as { t: number } | undefined;
        return row?.t;
    }

    /** Per-song totals for the period, with the library's current tags where the song is still there. */
    private songTotals(period: StatsPeriod, now: number): SongTotalsRow[] {
        const from = periodStart(period, now);
        const to = periodEnd(period, now);
        // Yearly totals only cover whole calendar years older than 12 months, so they belong to
        // "all time" and to the year they're for, never to the rolling windows.
        const yearFrom = period === 'all' ? -1 : typeof period === 'number' ? period : 1;
        const yearTo = period === 'all' ? 1_000_000 : typeof period === 'number' ? period : 0;
        return this.totalsBetween(from, to, yearFrom, yearTo);
    }

    /** Per-song totals of the listens in [from, to) plus the yearly totals of years yearFrom..yearTo. */
    private totalsBetween(from: number, to: number, yearFrom: number, yearTo: number): SongTotalsRow[] {
        return this.db()
            .prepare(
                `WITH parts AS (
                     SELECT l.SongID, l.ListenedMs AS pt, l.Counted AS pl, ${skippedListenSql('l')} AS sk, ${ratedListenSql('l')} AS rt, l.StartedAt AS lp
                     FROM Listen l WHERE l.StartedAt >= @from AND l.StartedAt < @to
                     UNION ALL
                     SELECT p.SongID, p.EstimatedMs, 1, 0, 0, p.PlayedAt FROM OldPlay p WHERE p.PlayedAt >= @from AND p.PlayedAt < @to
                     UNION ALL
                     SELECT y.SongID, y.PlaytimeMs, y.Plays, y.Skips, y.Rated, y.LastPlayed FROM YearTotal y WHERE y.Year >= @yearFrom AND y.Year <= @yearTo
                 ),
                 totals AS (
                     SELECT SongID, SUM(pt) AS pt, SUM(pl) AS pl, SUM(sk) AS sk, SUM(rt) AS rt, MAX(lp) AS lp FROM parts GROUP BY SongID
                 )
                 SELECT s.Path AS path,
                        COALESCE(NULLIF(t.TrackTitle, ''), s.Title) AS title,
                        COALESCE(t.FileName, s.FileName) AS fileName,
                        COALESCE(NULLIF(t.AlbumTitle, ''), s.Album) AS album,
                        COALESCE(NULLIF(t.AlbumArtists, ''), s.AlbumArtists) AS albumArtists,
                        COALESCE(NULLIF(t.Artists, ''), s.Artists) AS artists,
                        COALESCE(NULLIF(t.Genres, ''), s.Genres, '') AS genres,
                        x.pl AS plays, x.pt AS playtimeMs, x.sk AS skips, x.rt AS rated, x.lp AS lastPlayed
                 FROM totals x
                 JOIN StatSong s ON s.SongID = x.SongID
                 LEFT JOIN Track t ON t.Path = s.Path;`,
            )
            .all({ from, to, yearFrom, yearTo }) as SongTotalsRow[];
    }

    /** The songs you listened to last, newest first (a song may come up more than once). */
    public getRecentPaths(limit: number = 300): string[] {
        try {
            const rows = this.db()
                .prepare('SELECT s.Path AS path FROM Listen l JOIN StatSong s ON s.SongID = l.SongID ORDER BY l.StartedAt DESC LIMIT ?;')
                .all(limit) as Array<{ path: string }>;
            return rows.map((r) => r.path);
        } catch {
            return [];
        }
    }

    /** Top songs, albums, artists and genres, listening time and skip ratio for a period. */
    public getReport(period: StatsPeriod, now: number = Date.now()): StatsReport {
        this.rollUp(now);
        return buildStatsReport(this.songTotals(period, now));
    }

    /**
     * For the summary: listening per day of the week and hour of the day, the stretch just before (past 7 and 30
     * days), and how many songs and artists are new in the period.
     */
    public getExtras(period: StatsPeriod, report: StatsReport, now: number = Date.now()): StatsExtras {
        this.rollUp(now);
        const database = this.db();
        const from = periodStart(period, now);
        const to = periodEnd(period, now);
        const hours = hoursOfWeek(this.hourRows(database, from, to));
        let hoursSince: number | undefined;
        if (period === 'all' || typeof period === 'number') {
            hours.push(
                ...(database
                    .prepare(
                        'SELECT Weekday AS weekday, Hour AS hour, PlaytimeMs AS ms FROM HourTotal WHERE @year IS NULL OR Year = @year;',
                    )
                    .all({ year: period === 'all' ? null : period }) as HourOfWeek[]),
            );
            hoursSince = (database.prepare("SELECT Value AS t FROM StatsInfo WHERE Key = 'HoursSince';").get() as { t: number } | undefined)
                ?.t;
        }
        // The days the listening covers: from the period's start (or the first listen with a known
        // hour, if later) to today.
        const first = database
            .prepare('SELECT MIN(t) AS t FROM (SELECT MIN(StartedAt) AS t FROM Listen UNION ALL SELECT MIN(PlayedAt) FROM OldPlay);')
            .get() as { t: number | null };
        const coveredFrom = Math.max(from, hoursSince ?? first?.t ?? now);
        const coveredTo = Math.min(to - 1, now);
        const extras: StatsExtras = {
            weekdayMs: weekdayTotals(hours),
            weekdayCount: weekdayCounts(coveredFrom, coveredTo),
            hourMs: hourTotals(hours),
        };

        if (period === 'week' || period === 'month') {
            const length = to - from - DAY_MS;
            const row = database
                .prepare(
                    `SELECT COALESCE(SUM(ms), 0) AS ms FROM (
                         SELECT ListenedMs AS ms FROM Listen WHERE StartedAt >= @start AND StartedAt < @from
                         UNION ALL
                         SELECT EstimatedMs FROM OldPlay WHERE PlayedAt >= @start AND PlayedAt < @from
                     );`,
                )
                .get({ start: from - length, from }) as { ms: number };
            extras.previousMs = row.ms;
        }

        if (period !== 'all') {
            const before = database
                .prepare(
                    `SELECT s.Path AS path,
                            COALESCE(NULLIF(t.AlbumArtists, ''), s.AlbumArtists) AS albumArtists,
                            COALESCE(NULLIF(t.Artists, ''), s.Artists) AS artists
                     FROM StatSong s LEFT JOIN Track t ON t.Path = s.Path
                     WHERE s.FirstPlayed < ?;`,
                )
                .all(from) as PlayedSong[];
            if (before.length > 0) {
                const counts = countNew(report, before);
                extras.newSongs = counts.songs;
                extras.newArtists = counts.artists;
            }
        }
        return extras;
    }

    /** Listening time and the first listen ever, to know whether there's enough for a year's recap. */
    public getYearSize(year: number): { playtimeMs: number; songs: number; first?: number } {
        const database = this.db();
        const totals = database
            .prepare(
                `SELECT COALESCE(SUM(ms), 0) AS ms, COUNT(DISTINCT SongID) AS songs FROM (
                     SELECT SongID, ListenedMs AS ms FROM Listen WHERE StartedAt >= @from AND StartedAt < @to
                     UNION ALL
                     SELECT SongID, EstimatedMs FROM OldPlay WHERE PlayedAt >= @from AND PlayedAt < @to
                     UNION ALL
                     SELECT SongID, PlaytimeMs FROM YearTotal WHERE Year = @year
                 );`,
            )
            .get({ year, from: periodStart(year, 0), to: periodEnd(year, 0) }) as { ms: number; songs: number };
        const first = database.prepare('SELECT MIN(FirstPlayed) AS t FROM StatSong;').get() as { t: number | null };
        return { playtimeMs: totals.ms, songs: totals.songs, first: first.t ?? undefined };
    }

    /**
     * Listening time per song and day of a calendar year (0 is 1 January). Listens that moved to
     * the archive are read from there; what was only ever kept as a yearly total isn't in here.
     */
    public getYearDays(year: number): DayOfYear[] {
        const database = this.db();
        const from = periodStart(year, 0);
        const to = periodEnd(year, 0);
        const rows = database
            .prepare(
                `SELECT SongID AS id, StartedAt AS t, OffsetMin AS off, ListenedMs AS ms FROM Listen WHERE StartedAt >= @from AND StartedAt < @to
                 UNION ALL
                 SELECT SongID, PlayedAt, NULL, EstimatedMs FROM OldPlay WHERE PlayedAt >= @from AND PlayedAt < @to;`,
            )
            .all({ from, to }) as Array<{ id: number; t: number; off: number | null; ms: number }>;
        // Only a year with totals has an archive; opening one would make it.
        if (database.prepare('SELECT 1 AS yes FROM YearTotal WHERE Year = ? LIMIT 1;').get(year)) {
            const archive = this.databaseFactory.createListenArchive(year);
            try {
                rows.push(...archive.prepare('SELECT SongID AS id, StartedAt AS t, OffsetMin AS off, ListenedMs AS ms FROM Listen;').all());
            } catch {
                // Added up before there were archives.
            } finally {
                archive.close();
            }
        }
        const paths = new Map(
            (database.prepare('SELECT SongID AS id, Path AS path FROM StatSong;').all() as Array<{ id: number; path: string }>).map((s) => [
                s.id,
                s.path,
            ]),
        );
        const days = new Map<string, DayOfYear>();
        for (const { id, t, off, ms } of rows) {
            const path = paths.get(id);
            if (path == undefined) continue;
            const day = dayOfYear(year, t, off ?? undefined);
            const key = `${id}|${day}`;
            const seen = days.get(key);
            if (seen) seen.ms += ms;
            else days.set(key, { path, day, ms });
        }
        return [...days.values()];
    }

    /** Calendar years that have at least one play or listen, newest first (in the phone's time zone). */
    public getYearsWithPlays(now: number = Date.now()): number[] {
        this.rollUp(now);
        const database = this.db();
        const years = new Set(
            (database.prepare('SELECT DISTINCT Year AS y FROM YearTotal;').all() as Array<{ y: number }>).map((r) => r.y),
        );
        // The detailed rows go back 13 months at most, which can reach into the year before last.
        const has = database.prepare(
            'SELECT EXISTS (SELECT 1 FROM Listen WHERE StartedAt >= @from AND StartedAt < @to) OR EXISTS (SELECT 1 FROM OldPlay WHERE PlayedAt >= @from AND PlayedAt < @to) AS yes;',
        );
        const thisYear = new Date(now).getFullYear();
        for (const year of [thisYear - 2, thisYear - 1, thisYear]) {
            const r = has.get({ from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime() }) as { yes: number };
            if (r.yes) years.add(year);
        }
        return [...years].sort((a, b) => b - a);
    }
}
