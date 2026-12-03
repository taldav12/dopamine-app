// Node fs / fs-extra replacement backed by vfs.js. Promise-returning versions are what fs-extra
// gives when no callback is passed, which is how Dopamine calls them.
const v = require('./vfs');

function cbOrPromise(fn) {
    return function (...args) {
        const cb = typeof args[args.length - 1] === 'function' ? args.pop() : undefined;
        let result, error;
        try {
            result = fn(...args);
        } catch (e) {
            error = e;
        }
        if (cb) {
            setTimeout(() => cb(error || null, result), 0);
            return undefined;
        }
        return error ? Promise.reject(error) : Promise.resolve(result);
    };
}

const sync = {
    existsSync: (p) => v.exists(p),
    statSync: (p) => v.stat(p),
    lstatSync: (p) => v.stat(p),
    readdirSync: (p, o) => v.readdir(p, o),
    readFileSync: (p, o) => v.readFile(p, o),
    writeFileSync: (p, d, o) => {
        if (o && o.flag === 'a') v.appendFile(p, d);
        else v.writeFile(p, d, o);
    },
    appendFileSync: (p, d) => v.appendFile(p, d),
    mkdirSync: (p) => v.mkdir(p),
    mkdirsSync: (p) => v.mkdir(p),
    ensureDirSync: (p) => v.mkdir(p),
    unlinkSync: (p) => v.unlink(p),
    rmdirSync: (p) => v.rmrf(p),
    rmSync: (p) => v.rmrf(p),
    removeSync: (p) => v.rmrf(p),
    renameSync: (a, b) => v.rename(a, b),
    copyFileSync: (a, b) => v.writeFile(b, v.readFile(a)),
    copySync: (a, b) => v.writeFile(b, v.readFile(a)),
    createFileSync: (p) => {
        if (!v.exists(p)) v.writeFile(p, '');
    },
    ensureFileSync: (p) => {
        if (!v.exists(p)) v.writeFile(p, '');
    },
    outputFileSync: (p, d, o) => sync.writeFileSync(p, d, o),
    truncateSync: (p) => v.writeFile(p, ''),
    accessSync: (p) => {
        if (!v.exists(p)) v.stat(p);
    },
};

const fs = { ...sync };
for (const [name, fn] of Object.entries(sync)) {
    fs[name.replace(/Sync$/, '')] = cbOrPromise(fn);
}
fs.pathExists = cbOrPromise((p) => v.exists(p));
fs.pathExistsSync = (p) => v.exists(p);
fs.createReadStream = (p) => ({ __vfsPath: v.norm(p) });
fs.createWriteStream = () => ({ write() {}, end() {}, on() {} });
fs.watch = () => ({ close() {} });
fs.constants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 };
fs.promises = {};
for (const [name, fn] of Object.entries(sync)) fs.promises[name.replace(/Sync$/, '')] = cbOrPromise(fn);
fs.default = fs;
module.exports = fs;
