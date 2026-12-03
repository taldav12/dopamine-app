// Webpack config for the Android (Capacitor) build. Instead of leaving Node and Electron
// modules to be loaded at runtime, point them at browser stand-ins in src/mobile/shims.
const path = require('path');
const webpack = require('webpack');
const shim = (n) => path.resolve(__dirname, 'src/mobile/shims', n);

module.exports = {
    target: 'web',
    module: {
        rules: [{ test: /webp_dec\.wasm$/, type: 'asset/inline' }],
    },
    resolve: {
        alias: {
            electron$: shim('electron.js'),
            '@electron/remote$': shim('electron-remote.js'),
            'electron-log$': shim('electron-log.js'),
            'better-sqlite3$': shim('better-sqlite3.js'),
            'fs-extra$': shim('fs.js'),
            fs$: shim('fs.js'),
            os$: shim('os.js'),
            path$: require.resolve('path-browserify'),
            readline$: shim('readline.js'),
            child_process$: shim('child_process.js'),
            worker_threads$: shim('worker_threads.js'),
            'node-fetch$': shim('node-fetch.js'),
            '@digimezzo/node-taglib-sharp$': shim('empty.js'),
            'discord-rpc$': shim('empty.js'),
            'dopamine-media-index$': shim('media-index.js'),
            'dopamine-vfs$': shim('vfs.js'),
        },
        fallback: {
            events: require.resolve('events/'),
            buffer: require.resolve('buffer/'),
            process: require.resolve('process/browser'),
            crypto: false,
            stream: false,
            util: false,
            assert: false,
            http: false,
            https: false,
            url: false,
            zlib: false,
            net: false,
            tls: false,
            timers: false,
            constants: false,
            querystring: false,
        },
    },
    plugins: [
        new webpack.ProvidePlugin({ Buffer: ['buffer', 'Buffer'], process: 'process/browser' }),
        new webpack.NormalModuleReplacementPlugin(/indexing[\\/]tag-lib-file-metadata(\.js)?$/, shim('media-file-metadata.js')),
    ],
};
