const EventEmitter = require('events');
const v = require('./vfs');
module.exports = {
    createInterface({ input }) {
        const rl = new EventEmitter();
        rl.close = () => rl.emit('close');
        setTimeout(() => {
            try {
                const text = v.readFile(input.__vfsPath, 'utf-8');
                for (const line of text.split(/\r?\n/)) rl.emit('line', line);
                if (text.endsWith('\n')) {
                    // Node's readline doesn't emit a trailing empty line
                }
            } catch (e) {
                rl.emit('error', e);
            }
            rl.emit('close');
        }, 0);
        return rl;
    },
};
