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

// What a statement can do to the database, to know whether it has to be saved again.
const READS = /^\s*(SELECT|PRAGMA\s+\w+\s*(\(|;|$))/i;
const WRITES_ROWS = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;

// Compiled statements are kept for the next time the same SQL runs: loops over a whole library run
// the same one thousands of times. Very long SQL (lists of paths) is different every time.
const MAX_STATEMENTS = 60;
const MAX_KEPT_SQL = 4000;

class Statement {
    constructor(db, sql) {
        this.db = db;
        this.sql = sql;
    }
    _run(args, mode) {
        // Other statements (new tables, PRAGMA user_version = 3) show in the database's state.
        const other = !READS.test(this.sql) && !WRITES_ROWS.test(this.sql);
        const before = other ? this.db._state() : undefined;
        const stmt = this.db._compile(this.sql);
        try {
            const p = toParams(args);
            if (p !== undefined) stmt.bind(filterParams(stmt, p, this.sql));
            const rows = [];
            while (stmt.step() && mode !== 'run') {
                rows.push(stmt.getAsObject());
                if (mode === 'get') break;
            }
            const changes = this.db._db.getRowsModified();
            if (other ? this.db._state() !== before : WRITES_ROWS.test(this.sql) && changes > 0) this.db._dirty();
            if (mode === 'run') return { changes, lastInsertRowid: this.db._lastInsertRowid() };
            return mode === 'get' ? rows[0] : rows;
        } finally {
            this.db._release(this.sql, stmt);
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
        this._statements = new Map();
        // A new database is written even when nothing is put in it.
        this._unsaved = !bytes;
        this.open = true;
        open.set(path, this);
    }
    // Takes the statement out of the kept ones while it runs (see _release).
    _compile(sql) {
        const kept = this._statements.get(sql);
        if (kept) this._statements.delete(sql);
        return kept ?? this._db.prepare(sql);
    }
    _release(sql, stmt) {
        // Resetting ends the statement's lock on the tables and lets go of its values.
        if (sql.length > MAX_KEPT_SQL || this._statements.has(sql) || !stmt.reset()) {
            stmt.free();
            return;
        }
        this._statements.set(sql, stmt);
        if (this._statements.size > MAX_STATEMENTS) {
            const [oldest, unused] = this._statements.entries().next().value;
            this._statements.delete(oldest);
            unused.free();
        }
    }
    _lastInsertRowid() {
        const sql = 'SELECT last_insert_rowid();';
        const stmt = this._compile(sql);
        try {
            stmt.step();
            return stmt.get()[0];
        } finally {
            this._release(sql, stmt);
        }
    }
    // Changes whenever rows, tables or the version of the database do.
    _state() {
        const sql =
            'SELECT total_changes(), (SELECT schema_version FROM pragma_schema_version), (SELECT user_version FROM pragma_user_version);';
        const stmt = this._compile(sql);
        try {
            stmt.step();
            return stmt.get().join('|');
        } finally {
            this._release(sql, stmt);
        }
    }
    _dirty() {
        if (this._discarded) return;
        this._unsaved = true;
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.save(), 1500);
    }
    save() {
        clearTimeout(this._timer);
        // A database dropped by discardAll (restoring a backup) must never write its old
        // contents over the restored file.
        if (this._discarded || !this._unsaved) return;
        // Exporting frees every statement.
        this._statements.clear();
        v.writeFile(this._path, this._db.export());
        this._unsaved = false;
    }
    prepare(sql) {
        return new Statement(this, sql);
    }
    exec(sql) {
        // Many callers make sure their table exists before every read; that changes nothing.
        const before = this._state();
        this._db.exec(sql);
        if (this._state() !== before) this._dirty();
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
