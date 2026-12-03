const base = (lvl) => (...a) => (console[lvl] || console.log)(...a);
const log = { info: base('info'), warn: base('warn'), error: base('error'), debug: base('debug'), verbose: base('debug'), log: base('log'),
    transports: { file: { level: 'info', getFile: () => ({ path: '' }), resolvePathFn: null, maxSize: 0 }, console: { level: 'info' } },
    create: () => log, initialize: () => {}, errorHandler: { startCatching() {} } };
log.default = log;
module.exports = log;
