// better-sqlite3-compatible wrapper around sql.js (SQLite compiled to WebAssembly).
// The sync API lets Dopamine's repositories run unchanged. All Database objects opened on the
// same path share one in-memory database, which is saved to the VFS shortly after writes.
const v = require('./vfs');
let SQL;
const open = new Map();

function toParams(args) {
    if (args.length === 0) return undefined;
    if (args.length === 1 && args[0] != null && typeof args[0] === 'object' && !Array.isArray(args[0]) && !(args[0] instanceof Uint8Array)) {
        const o = {};
        for (const [k, val] of Object.entries(args[0])) o['@' + k] = fix(val);
        for (const [k, val] of Object.entries(args[0])) o[':' + k] = fix(val);
        for (const [k, val] of Object.entries(args[0])) o['$' + k] = fix(val);
        return o;
    }
    const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
    return flat.map(fix);
}
function fix(val) {
    if (val === undefined) return null;
    if (typeof val === 'boolean') return val ? 1 : 0;
    if (typeof val === 'bigint') return Number(val);
    return val;
}

class Statement {
    constructor(db, sql) {
        this.db = db;
        this.sql = sql;
    }
    _run(args, mode) {
        const stmt = this.db._db.prepare(this.sql);
        try {
            const p = toParams(args);
            if (p !== undefined) stmt.bind(filterParams(stmt, p, this.sql));
            if (mode === 'run') {
                stmt.step();
                const changes = this.db._db.getRowsModified();
                const last = this.db._db.exec('SELECT last_insert_rowid() AS id');
                this.db._dirty();
                return { changes, lastInsertRowid: last.length ? last[0].values[0][0] : 0 };
            }
            const rows = [];
            while (stmt.step()) {
                rows.push(stmt.getAsObject());
                if (mode === 'get') break;
            }
            return mode === 'get' ? rows[0] : rows;
        } finally {
            stmt.free();
        }
    }
    all(...a) {
        return this._run(a, 'all');
    }
    get(...a) {
        return this._run(a, 'get');
    }
    run(...a) {
        return this._run(a, 'run');
    }
    iterate(...a) {
        return this._run(a, 'all')[Symbol.iterator]();
    }
}

// sql.js throws when an object has keys that aren't in the statement, so keep only used ones.
function filterParams(stmt, p, sql) {
    if (Array.isArray(p)) return p;
    const out = {};
    for (const k of Object.keys(p)) if (sql.includes(k)) out[k] = p[k];
    return out;
}

class Database {
    constructor(file) {
        const path = v.norm(file);
        if (open.has(path)) return open.get(path);
        if (!SQL) throw new Error('sql.js not initialized');
        const bytes = v.getFileBytes(path);
        this._db = bytes ? new SQL.Database(bytes) : new SQL.Database();
        this._path = path;
        this._timer = undefined;
        this.open = true;
        open.set(path, this);
    }
    _dirty() {
        if (this._discarded) return;
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.save(), 1500);
    }
    save() {
        clearTimeout(this._timer);
        // A database dropped by discardAll (restoring a backup) must never write its old
        // contents over the restored file.
        if (this._discarded) return;
        v.writeFile(this._path, this._db.export());
    }
    prepare(sql) {
        return new Statement(this, sql);
    }
    exec(sql) {
        this._db.exec(sql);
        this._dirty();
        return this;
    }
    pragma() {
        return [];
    }
    transaction(fn) {
        return (...a) => {
            this._db.exec('BEGIN');
            try {
                const r = fn(...a);
                this._db.exec('COMMIT');
                this._dirty();
                return r;
            } catch (e) {
                this._db.exec('ROLLBACK');
                throw e;
            }
        };
    }
    // Saves the database and lets go of its memory. The next `new Database(path)` reads the file again.
    close() {
        if (this._discarded) return;
        this.save();
        this._discarded = true;
        this.open = false;
        open.delete(this._path);
        this._db.close();
    }
}
Database.init = (sqlModule) => {
    SQL = sqlModule;
};
Database.saveAll = () => open.forEach((d) => d.save());
// Forgets every open database without saving it: the next `new Database(path)` reads the file
// again. Used when a backup is restored, right before the app reloads.
Database.discardAll = () => {
    open.forEach((d) => {
        clearTimeout(d._timer);
        d._discarded = true;
    });
    open.clear();
};
Database.default = Database;
module.exports = Database;
