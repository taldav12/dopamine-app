/**
 * Whether online lookups (album covers, lyrics, song info) may run right now. The desktop app
 * always allows them; the phone app plugs in its "Wi-Fi only" setting.
 */
export class OnlinePolicy {
    private static check: () => Promise<boolean> = () => Promise.resolve(true);

    public static use(check: () => Promise<boolean>): void {
        OnlinePolicy.check = check;
    }

    public static async isAllowedAsync(): Promise<boolean> {
        try {
            return await OnlinePolicy.check();
        } catch {
            return true;
        }
    }
}
