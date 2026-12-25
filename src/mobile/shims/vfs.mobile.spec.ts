// Storing the app's files. The browser's storage is played by a few lines that can be told to fail.

type Rec = { path: string; data: Uint8Array };

class FakeStorage {
    public records = new Map<string, Rec>();
    public failWrites = false;
    public closed = false;
    public failGetAll = false;
    public failReads = false;
    public opened = 0;

    private answer(result: () => unknown, fails: boolean): any {
        const req: any = {};
        setTimeout(() => {
            if (fails) {
                req.error = new Error('cannot read');
                req.onerror?.();
            } else {
                req.result = result();
                req.onsuccess?.();
            }
        });
        return req;
    }

    public open(): any {
        this.opened++;
        this.closed = false;
        return this.answer(() => ({ transaction: () => this.transaction() }), false);
    }

    private transaction(): any {
        if (this.closed) throw Object.assign(new Error('closing'), { name: 'InvalidStateError' });
        const changes: Array<() => void> = [];
        const tx: any = {
            abort: () => undefined,
            objectStore: () => ({
                put: (r: Rec) => changes.push(() => this.records.set(r.path, r)),
                delete: (p: string) => changes.push(() => this.records.delete(p)),
                getAll: () => this.answer(() => [...this.records.values()], this.failGetAll || this.failReads),
                getAllKeys: () => this.answer(() => [...this.records.keys()], this.failReads),
                get: (p: string) => this.answer(() => this.records.get(p), this.failReads),
            }),
        };
        setTimeout(() => {
            if (this.failWrites) {
                tx.error = new Error('full');
                tx.onabort?.();
            } else {
                changes.forEach((c) => c());
                tx.oncomplete?.();
            }
        });
        return tx;
    }
}

describe('the app’s files', () => {
    let storage: FakeStorage;
    let vfs: any;

    const text = (p: string): string | undefined => {
        const r = storage.records.get(p);
        return r && new TextDecoder().decode(r.data);
    };

    beforeEach(() => {
        jest.resetModules();
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        storage = new FakeStorage();
        (globalThis as any).indexedDB = storage;
        (globalThis as any).document = { addEventListener: () => undefined };
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        vfs = require('./vfs');
        storage.records.set('/dopamine/a.txt', { path: '/dopamine/a.txt', data: new TextEncoder().encode('old') });
    });

    afterEach(() => jest.useRealTimers());

    it('reads the stored files and stores changes', async () => {
        await vfs.initAsync();
        expect(vfs.readFile('/dopamine/a.txt', 'utf-8')).toBe('old');
        vfs.writeFile('/dopamine/b.txt', 'new');
        vfs.unlink('/dopamine/a.txt');
        await vfs.flush();
        expect(text('/dopamine/b.txt')).toBe('new');
        expect(text('/dopamine/a.txt')).toBeUndefined();
    });

    it('reads one by one when everything at once is too much', async () => {
        storage.failGetAll = true;
        await vfs.initAsync();
        expect(vfs.readFile('/dopamine/a.txt', 'utf-8')).toBe('old');
    });

    it('does not start without the stored files', async () => {
        storage.failReads = true;
        await expect(vfs.initAsync()).rejects.toThrow('cannot read');
        expect(text('/dopamine/a.txt')).toBe('old');
    });

    it.each(['full', 'closed'])('tries again by itself when storage is %s', async (problem) => {
        await vfs.initAsync();
        jest.useFakeTimers();
        if (problem === 'full') storage.failWrites = true;
        else storage.closed = true;
        vfs.writeFile('/dopamine/a.txt', 'first');
        await jest.advanceTimersByTimeAsync(1000);
        expect(text('/dopamine/a.txt')).toBe('old');

        storage.failWrites = false;
        await jest.advanceTimersByTimeAsync(31_000);
        expect(text('/dopamine/a.txt')).toBe('first');
    });

    it('keeps the newest contents when an older write failed', async () => {
        await vfs.initAsync();
        storage.failWrites = true;
        vfs.writeFile('/dopamine/a.txt', 'first');
        const failing = vfs.flush();
        vfs.writeFile('/dopamine/a.txt', 'second');
        await failing;
        storage.failWrites = false;
        await vfs.flush();
        expect(text('/dopamine/a.txt')).toBe('second');
    });
});
