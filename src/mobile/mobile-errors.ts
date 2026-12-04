import { Observable, Subject } from 'rxjs';

/** Errors the app recovered from, shown briefly instead of the desktop's error dialog. */
export class MobileErrors {
    private static subject: Subject<string> = new Subject();
    private static last: { text: string; at: number } = { text: '', at: 0 };
    public static readonly log: string[] = [];

    public static errors$: Observable<string> = MobileErrors.subject.asObservable();

    public static report(e: unknown): void {
        const err = (e as { rejection?: unknown })?.rejection ?? e;
        const text = err instanceof Error ? err.message : typeof err === 'string' ? err : JSON.stringify(err);
        MobileErrors.log.push(`${new Date().toISOString()} ${text}`);
        if (MobileErrors.log.length > 50) MobileErrors.log.shift();
        // The same message more than once within 10 seconds is shown once.
        const now = Date.now();
        if (text === MobileErrors.last.text && now - MobileErrors.last.at < 10_000) return;
        MobileErrors.last = { text, at: now };
        MobileErrors.subject.next(text);
    }
}
