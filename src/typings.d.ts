/* SystemJS module definition */
declare const nodeModule: NodeModule;
interface NodeModule {
    id: string;
}

interface Window {
    process: unknown;
    require: unknown;
}

declare module '*.wasm' {
    const dataUrl: string;
    export default dataUrl;
}

/* Packages that come without types */
declare module 'better-sqlite3';
declare module 'node-fetch';
declare module 'sql.js';
declare module 'tinycolor2';
