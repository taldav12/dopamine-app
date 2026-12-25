/**
 * Remembers changes that can be tapped on and off quickly, and saves them when `flush` is called:
 * saving while the taps go on held up the next one. Back where it started, there's nothing to save.
 */
export class SaveLater<T, V> {
    private pending = new Map<string, { item: T; was: V }>();

    public constructor(
        private key: (item: T) => string,
        private value: (item: T) => V,
        private save: (item: T) => void,
    ) {}

    public get isWaiting(): boolean {
        return this.pending.size > 0;
    }

    /** Call just before the item changes. */
    public willChange(item: T): void {
        const key = this.key(item);
        this.pending.set(key, { item, was: this.pending.get(key)?.was ?? this.value(item) });
    }

    /** Saves what's waiting. */
    public flush(): void {
        const waiting = [...this.pending.values()];
        this.pending.clear();
        for (const { item, was } of waiting) if (this.value(item) !== was) this.save(item);
    }

    /** The item is being saved another way. */
    public forget(item: T): void {
        this.pending.delete(this.key(item));
    }
}
