/** Sleep timer lengths and labels. The timer itself runs in the phone's player (see native.ts). */

/** The lengths offered as buttons, in minutes. */
export const SLEEP_PRESETS: number[] = [15, 30, 45, 60, 90, 120];
export const SLEEP_CUSTOM_MIN = 5;
export const SLEEP_CUSTOM_MAX = 240;
export const SLEEP_CUSTOM_STEP = 5;
/** How long the music takes to fade out at the end of a timed timer. */
export const SLEEP_FADE_MS = 60_000;

/** A custom length the stepper can show: 5 to 240 minutes, in steps of 5. */
export function clampSleepMinutes(minutes: number): number {
    if (!Number.isFinite(minutes)) return 30;
    const stepped = Math.round(minutes / SLEEP_CUSTOM_STEP) * SLEEP_CUSTOM_STEP;
    return Math.max(SLEEP_CUSTOM_MIN, Math.min(SLEEP_CUSTOM_MAX, stepped));
}

/** "15 min", "1 hour", "1.5 hours"; lengths that aren't whole half hours stay in minutes. */
export function formatSleepLength(minutes: number): string {
    if (minutes < 60 || minutes % 30 !== 0) return `${minutes} min`;
    const hours = minutes / 60;
    return hours === 1 ? '1 hour' : `${hours} hours`;
}

/** Time left on the timer: "23:41", or "1:05:09" from an hour up. Rounds up, so it never shows 0:00 early. */
export function formatCountdown(ms: number): string {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** A rough length for "about …": "45 min", "1 h 20 min", "2 h". */
export function formatAbout(ms: number): string {
    const minutes = Math.max(1, Math.round(ms / 60000));
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** The clock time when the music stops, in the phone's own format ("23:41" or "11:41 PM"). */
export function formatStopTime(at: Date, locale?: string): string {
    return at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

export interface QueueSong {
    path: string;
    durationInMilliseconds: number;
}

export interface QueueEnd {
    /** The queue's last song: the player stops when it ends. */
    lastPath: string;
    /** Songs still to come after the playing one. */
    songsAfter: number;
    /** Until the end of the queue: what's left of this song plus the songs after it. */
    msLeft: number;
}

/**
 * Where the queue ends, seen from the playing song. `queue` is in playback order (shuffled if
 * shuffle is on). Undefined when the playing song isn't in the queue.
 */
export function findQueueEnd<T extends QueueSong>(queue: readonly T[], current: T | undefined, msLeftInSong: number): QueueEnd | undefined {
    if (!current || queue.length === 0) return undefined;
    let index = queue.indexOf(current);
    if (index < 0) index = queue.findIndex((t) => t.path === current.path);
    if (index < 0) return undefined;
    const after = queue.slice(index + 1);
    return {
        lastPath: queue[queue.length - 1].path,
        songsAfter: after.length,
        msLeft: Math.max(0, msLeftInSong) + after.reduce((sum, t) => sum + Math.max(0, t.durationInMilliseconds || 0), 0),
    };
}

/** "1 song", "14 songs". */
export function songCount(n: number): string {
    return n === 1 ? '1 song' : `${n} songs`;
}
