// The indexer normally runs in a Node worker thread. On Android it runs in the page; mobile code
// sets workerData and the parentPort callback before starting it.
const state = { workerData: { arg: {} }, parentPort: { postMessage() {} } };
module.exports = state;
