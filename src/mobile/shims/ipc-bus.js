// Stand-in for Electron's ipcRenderer. Mobile code registers handlers for invoke()/send()
// and emits events with emit(). Anything unhandled resolves to undefined.
const listeners = new Map();
const invokeHandlers = new Map();
const sendHandlers = new Map();
const ipcRenderer = {
    on(channel, fn) {
        if (!listeners.has(channel)) listeners.set(channel, new Set());
        listeners.get(channel).add(fn);
        return ipcRenderer;
    },
    removeListener(channel, fn) {
        listeners.get(channel)?.delete(fn);
        return ipcRenderer;
    },
    removeAllListeners(channel) {
        listeners.delete(channel);
        return ipcRenderer;
    },
    async invoke(channel, ...args) {
        const h = invokeHandlers.get(channel);
        return h ? h(...args) : undefined;
    },
    send(channel, ...args) {
        const h = sendHandlers.get(channel);
        if (h) h(...args);
    },
    sendSync() {
        return undefined;
    },
};
module.exports = {
    ipcRenderer,
    handleInvoke: (c, h) => invokeHandlers.set(c, h),
    handleSend: (c, h) => sendHandlers.set(c, h),
    emit: (c, ...args) => listeners.get(c)?.forEach((fn) => fn({}, ...args)),
};
