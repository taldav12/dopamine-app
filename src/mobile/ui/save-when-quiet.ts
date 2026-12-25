/**
 * Saves a change that can be tapped on and off quickly, once the taps have stopped: saving after
 * every tap held up the next one. Back where it started, there's nothing to save.
 */
export class SaveWhenQuiet<T, V> {
    private pending = new Map<string, { item: T; was: V }>();
    private timer?: ReturnType<typeof setTimeout>;

    public constructor(
        private key: (item: T) => string,
        private value: (item: T) => V,
        private save: (item: T) => void,
        private quietMs: number,
    ) {}

    /** Call just before the item changes. */
    public willChange(item: T): void {
        const key = this.key(item);
        this.pending.set(key, { item, was: this.pending.get(key)?.was ?? this.value(item) });
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.flush(), this.quietMs);
    }

    /** Saves what's waiting now (the app is leaving the screen, for example). */
    public flush(): void {
        clearTimeout(this.timer);
        const waiting = [...this.pending.values()];
        this.pending.clear();
        for (const { item, was } of waiting) if (this.value(item) !== was) this.save(item);
    }

    /** The item is being saved another way. */
    public forget(item: T): void {
        this.pending.delete(this.key(item));
    }
}
