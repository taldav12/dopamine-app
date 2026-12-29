/** How far down each list and page was scrolled, so Back returns to the same place. Kept until the app is closed. */
export class ScrollMemory {
    private tops = new Map<string, number>();

    public get(key: string): number {
        return this.tops.get(key) ?? 0;
    }

    public save(key: string, top: number): void {
        if (top > 0) this.tops.set(key, top);
        else this.tops.delete(key);
    }

    /** A page opened anew starts at its top, and so does everything inside it ("page/…"). */
    public forget(page: string): void {
        for (const key of [...this.tops.keys()]) {
            if (key === page || key.startsWith(`${page}/`)) this.tops.delete(key);
        }
    }
}
