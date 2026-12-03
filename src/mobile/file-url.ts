// Turns a local file path into something an <img> or <audio> can load.
// On the desktop that's a file:/// URL. On Android, app files live in the in-memory file
// system, so we hand out blob: URLs (cached per file version).
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('./shims/vfs');

const cache = new Map<string, { mtime: number; url: string }>();

export function mobileFileUrl(path: string): string {
    const p: string = vfs.norm(path);
    const bytes: Uint8Array | undefined = vfs.getFileBytes(p);
    if (!bytes) return '';
    const mtime: number = vfs.stat(p).mtimeMs;
    const hit = cache.get(p);
    if (hit && hit.mtime === mtime) return hit.url;
    if (hit) URL.revokeObjectURL(hit.url);
    const type = p.endsWith('.png') ? 'image/png' : p.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
    cache.set(p, { mtime, url });
    return url;
}
