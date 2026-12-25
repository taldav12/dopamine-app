// A small synchronous file system for the Android build.
//
// Dopamine's code calls Node's fs synchronously. In the WebView we keep two read sources:
//  - App files (database, settings, artwork cache, playlists, logs) live in memory and are
//    persisted to IndexedDB in the background. They sit under APP_ROOT.
//  - Music files come from Android's MediaStore scan (see media-index). They are read-only:
//    we only know their path, size, dates and tags, which is all the indexer needs.

const APP_ROOT = '/dopamine';
const DB_NAME = 'dopamine-vfs';
const STORE = 'files';

const files = new Map(); // path -> { data: Uint8Array, mtime: number, ctime: number }
const dirs = new Set(['/', APP_ROOT]);
const media = new Map(); // path -> { size, mtime, ctime }
const mediaDirs = new Set();

let idb;
const pendingWrites = new Map();
let flushTimer;

function norm(p) {
    if (p == undefined) return '';
    p = String(p).replace(/\\/g, '/');
    if (p.startsWith('file:///')) p = p.substring(7);
    const parts = [];
    for (const seg of p.split('/')) {
        if (seg === '' || seg === '.') continue;
        if (seg === '..') parts.pop();
        else parts.push(seg);
    }
    return '/' + parts.join('/');
}

function parentOf(p) {
    const i = p.lastIndexOf('/');
    return i <= 0 ? '/' : p.substring(0, i);
}

function addDirChain(set, d) {
    while (d && !set.has(d)) {
        set.add(d);
        if (d === '/') break;
        d = parentOf(d);
    }
}

function enoent(p) {
    const e = new Error(`ENOENT: no such file or directory, '${p}'`);
    e.code = 'ENOENT';
    return e;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBytes(data, encoding) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (encoding === 'base64') return Uint8Array.from(atob(String(data)), (c) => c.charCodeAt(0));
    return encoder.encode(String(data));
}

function bufferFrom(bytes) {
    const B = globalThis.Buffer;
    return B ? B.from(bytes) : bytes;
}

function schedulePersist(p, entry) {
    pendingWrites.set(p, entry);
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 400);
}

// How long to wait before trying again to store files that couldn't be stored.
const RETRY_MS = 30_000;

// Nothing of the batch was stored (the phone is full, say). It goes along with the next one, so
// files that belong together are never stored in part. A file written again since then keeps its
// newer contents.
function putBack(batch) {
    for (const [p, entry] of batch) if (!pendingWrites.has(p)) pendingWrites.set(p, entry);
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, RETRY_MS);
}

async function flush() {
    clearTimeout(flushTimer);
    if (!idb || pendingWrites.size === 0) return;
    const batch = [...pendingWrites.entries()];
    pendingWrites.clear();
    try {
        await storeAsync(batch);
    } catch (e) {
        console.warn('Storing the app files failed, trying again later', e);
        putBack(batch);
        // The browser closed the connection: the next try needs a new one.
        if (e && e.name === 'InvalidStateError') idb = await openAsync().catch(() => idb);
    }
}

function storeAsync(batch) {
    return new Promise((resolve, reject) => {
        const tx = idb.transaction(STORE, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        const store = tx.objectStore(STORE);
        try {
            for (const [p, entry] of batch) {
                if (entry) store.put({ path: p, data: entry.data, mtime: entry.mtime, ctime: entry.ctime });
                else store.delete(p);
            }
        } catch (e) {
            tx.abort();
            reject(e);
        }
    });
}

function openAsync() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'path' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function requestAsync(req) {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function readAllAsync() {
    const read = () => idb.transaction(STORE, 'readonly').objectStore(STORE);
    try {
        return await requestAsync(read().getAll());
    } catch (e) {
        // Too much to hand over at once, perhaps: one file at a time.
        console.warn('Reading the app files at once failed, reading them one by one', e);
        const records = [];
        for (const key of await requestAsync(read().getAllKeys())) records.push(await requestAsync(read().get(key)));
        return records;
    }
}

// Fails when the stored files can't be read. Starting without them would show an empty app, and
// its new, empty database would then be stored over the real one.
async function initAsync() {
    idb = await openAsync();
    for (const r of await readAllAsync()) {
        files.set(r.path, { data: r.data, mtime: r.mtime, ctime: r.ctime });
        addDirChain(dirs, parentOf(r.path));
    }
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void flush();
    });
}

function setMediaFiles(list) {
    media.clear();
    mediaDirs.clear();
    for (const m of list) {
        const p = norm(m.path);
        media.set(p, { size: m.size || 0, mtime: m.dateModified || 0, ctime: m.dateAdded || m.dateModified || 0 });
        addDirChain(mediaDirs, parentOf(p));
    }
}

function isDir(p) {
    return dirs.has(p) || mediaDirs.has(p);
}

function stat(p) {
    p = norm(p);
    const f = files.get(p);
    const m = media.get(p);
    if (!f && !m && !isDir(p)) throw enoent(p);
    const dir = !f && !m;
    const mtime = f ? f.mtime : m ? m.mtime : Date.now();
    const ctime = f ? f.ctime : m ? m.ctime : mtime;
    return {
        size: f ? f.data.byteLength : m ? m.size : 0,
        mtime: new Date(mtime),
        mtimeMs: mtime,
        ctime: new Date(ctime),
        ctimeMs: ctime,
        birthtime: new Date(ctime),
        birthtimeMs: ctime,
        isFile: () => !dir,
        isDirectory: () => dir,
        isSymbolicLink: () => false,
    };
}

function readdir(p, opts) {
    p = norm(p);
    if (!isDir(p)) throw enoent(p);
    const prefix = p === '/' ? '/' : p + '/';
    const names = new Map();
    const scan = (keys, isDirectory) => {
        for (const k of keys) {
            if (k.startsWith(prefix) && k !== p) {
                const rest = k.substring(prefix.length);
                if (rest && !rest.includes('/')) names.set(rest, isDirectory);
            }
        }
    };
    scan(files.keys(), false);
    scan(media.keys(), false);
    scan(dirs, true);
    scan(mediaDirs, true);
    const sorted = [...names.keys()].sort();
    if (opts && opts.withFileTypes) {
        return sorted.map((n) => ({ name: n, isFile: () => !names.get(n), isDirectory: () => names.get(n), isSymbolicLink: () => false }));
    }
    return sorted;
}

function readFile(p, opts) {
    p = norm(p);
    const f = files.get(p);
    if (!f) throw enoent(p);
    const enc = typeof opts === 'string' ? opts : opts && opts.encoding;
    return enc ? decoder.decode(f.data) : bufferFrom(f.data);
}

function writeFile(p, data, opts) {
    p = norm(p);
    const enc = typeof opts === 'string' ? opts : opts && opts.encoding;
    const now = Date.now();
    const prev = files.get(p);
    const entry = { data: toBytes(data, enc), mtime: now, ctime: prev ? prev.ctime : now };
    files.set(p, entry);
    addDirChain(dirs, parentOf(p));
    schedulePersist(p, entry);
}

function appendFile(p, data) {
    p = norm(p);
    const prev = files.get(p);
    const add = toBytes(data);
    if (!prev) return writeFile(p, add);
    const merged = new Uint8Array(prev.data.byteLength + add.byteLength);
    merged.set(prev.data, 0);
    merged.set(add, prev.data.byteLength);
    writeFile(p, merged);
}

function unlink(p) {
    p = norm(p);
    if (files.delete(p)) schedulePersist(p, null);
}

function rmrf(p) {
    p = norm(p);
    const prefix = p + '/';
    for (const k of [...files.keys()]) if (k === p || k.startsWith(prefix)) unlink(k);
    for (const d of [...dirs]) if (d === p || d.startsWith(prefix)) dirs.delete(d);
}

function rename(a, b) {
    a = norm(a);
    b = norm(b);
    if (files.has(a)) {
        writeFile(b, files.get(a).data);
        unlink(a);
        return;
    }
    const prefix = a + '/';
    for (const k of [...files.keys()]) if (k.startsWith(prefix)) rename(k, b + k.substring(a.length));
    for (const d of [...dirs]) if (d === a || d.startsWith(prefix)) {
        dirs.delete(d);
        addDirChain(dirs, b + d.substring(a.length));
    }
}

function mkdir(p) {
    addDirChain(dirs, norm(p));
}

function exists(p) {
    p = norm(p);
    return files.has(p) || media.has(p) || isDir(p);
}

function getFileBytes(p) {
    const f = files.get(norm(p));
    return f ? f.data : undefined;
}

module.exports = {
    APP_ROOT,
    norm,
    initAsync,
    flush,
    setMediaFiles,
    stat,
    readdir,
    readFile,
    writeFile,
    appendFile,
    unlink,
    rmrf,
    rename,
    mkdir,
    exists,
    getFileBytes,
    isMediaFile: (p) => media.has(norm(p)),
};
