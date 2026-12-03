const make = require('./noop');
const bus = require('./ipc-bus');
module.exports = new Proxy(
    { ipcRenderer: bus.ipcRenderer },
    { get: (t, p) => (p in t ? t[p] : p === '__esModule' ? false : make('electron.' + String(p))) },
);
