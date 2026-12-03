// Audio files found by Android's MediaStore, keyed by path. Filled by the native scan before
// indexing runs; the indexer and the file system shim read from it.
const v = require('dopamine-vfs');
const byPath = new Map();
module.exports = {
    set(list) {
        byPath.clear();
        for (const m of list) byPath.set(v.norm(m.path), m);
        v.setMediaFiles(list);
    },
    get: (p) => byPath.get(v.norm(p)),
    all: () => [...byPath.values()],
    size: () => byPath.size,
};
