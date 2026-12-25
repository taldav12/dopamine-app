// Measures a tap on the heart inside the real app, through the WebView's debugging port.
const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const WebSocket = require('/tmp/perf/node_modules/ws');
const sh = (c) => execSync(c, { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
    const pid = sh('adb shell pidof io.github.taldav12.dopamine').split(' ')[0];
    sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
    const pages = JSON.parse(sh('curl -s http://localhost:9222/json'));
    console.log(pages.map((p) => p.type + ' ' + p.url).join('\n'));
    const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 1e9, headers: {} });
    await new Promise((r, j) => (ws.on('open', r), ws.on('error', j)));
    let id = 0; const wait = new Map(); const events = []; let traceDone;
    ws.on('message', (m) => { const d = JSON.parse(m); if (d.id) { wait.get(d.id)?.(d); return; } if (d.method === 'Tracing.dataCollected') events.push(...d.params.value); if (d.method === 'Tracing.tracingComplete') traceDone?.(); });
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, (d) => { if (d.error) console.log(method, d.error.message); r(d.result); }); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async (f, ...a) => { const r = await send('Runtime.evaluate', { expression: `(${f})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) console.log('JS', r.exceptionDetails.exception?.description?.slice(0, 300)); return r.result?.value; };
    const click = (sel, n = 0) => ev((s, i) => { const e = document.querySelectorAll(s)[i]; if (!e) return 'missing ' + s; e.click(); return 'ok'; }, sel, n);
    console.log(await ev(() => navigator.userAgent + ' ' + innerWidth + 'x' + innerHeight + ' dpr ' + devicePixelRatio));
    console.log('library', await click('.m-nav button', 1)); await sleep(2500);
    console.log('songs tab', await ev(() => { const all = [...document.querySelectorAll('.m-tabs *')]; const b = all.find((x) => x.children.length === 0 && x.textContent.trim().toLowerCase() === 'songs') ?? all.find((x) => x.textContent.trim().toLowerCase() === 'songs'); b?.click(); return b ? b.outerHTML.slice(0, 120) : all.map((x) => x.textContent.trim()).join('|').slice(0, 300); })); await sleep(3000);
    console.log('play', await click('.m-layer.is-on .m-track', 2)); await sleep(5000);
    console.log('home', await click('.m-nav button', 0)); await sleep(4000);
    console.log('open', await click('.m-mini__song:not([aria-hidden])')); await sleep(6000);
    await ev(() => {
        window.LOG = []; window.T0 = 0;
        for (const t of ['touchstart', 'pointerup', 'click']) addEventListener(t, (e) => { if (t === 'touchstart') T0 = e.timeStamp; LOG.push(`${t} made ${Math.round(e.timeStamp - T0)} seen ${Math.round(performance.now() - T0)}`); }, true);
        const h = document.querySelector('.m-np__info button');
        new MutationObserver(() => { LOG.push('HEART changed ' + Math.round(performance.now() - T0)); requestAnimationFrame(() => LOG.push('frame ' + Math.round(performance.now() - T0))); }).observe(h, { subtree: true, attributes: true, attributeFilter: ['d'] });
        new PerformanceObserver((l) => l.getEntries().forEach((e) => LOG.push(`long task ${Math.round(e.duration)} at ${Math.round(e.startTime - T0)}`))).observe({ entryTypes: ['longtask'] });
        new PerformanceObserver((l) => l.getEntries().forEach((e) => /^(click|pointerdown|pointerup|touchstart|touchend)$/.test(e.name) && LOG.push(`EVENT ${e.name} start ${Math.round(e.startTime - T0)} waited ${Math.round(e.processingStart - e.startTime)} ran ${Math.round(e.processingEnd - e.processingStart)} on screen after ${e.duration}`))).observe({ type: 'event', durationThreshold: 16 });
    });
    const spot = async (sel) => { const r = await ev((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [(b.x + b.width / 2) * devicePixelRatio, (b.y + b.height / 2) * devicePixelRatio].map(Math.round); }, sel); return r.join(' '); };
    const heart = await spot('.m-np__info button'), shuffle = await spot('.m-np__controls button[aria-label=Shuffle]');
    console.log('heart at', heart, 'shuffle at', shuffle);
    const round = async (name, at, times, gap) => {
        await ev(() => (LOG.length = 0));
        for (let i = 0; i < times; i++) { await ev((n) => LOG.push('--- ' + n), name + ' ' + (i + 1)); spawnSync('adb', ['shell', 'input', 'tap', ...at.split(' ')]); await sleep(gap); }
        const l = await ev(() => LOG); console.log(l.join('\n'));
    };
    await round('heart, slowly', heart, 2, 7000);
    const spam = async (n) => { await ev(() => (LOG.length = 0)); await ev(() => LOG.push('--- heart, spammed in the page')); await ev(async (n) => { const b = document.querySelector('.m-np__info button'); for (let i = 0; i < n; i++) { const t = performance.now(); T0 = t; b.click(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); LOG.push(`tap ${i + 1}: shown after ${Math.round(performance.now() - t)}`); await new Promise((r) => setTimeout(r, 150)); } }, n); await sleep(6000); console.log((await ev(() => LOG)).join('\n')); };
    await spam(16);
    await round('shuffle', shuffle, 4, 3000);
    await send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'toplevel', 'cc', 'viz', 'gpu', 'input', 'latencyInfo', 'android_webview', 'blink.user_timing', 'benchmark', 'disabled-by-default-devtools.timeline', 'disabled-by-default-v8.cpu_profiler'] } });
    await ev(() => (LOG.length = 0)); execSync(`adb shell "${Array(10).fill('input tap ' + heart).join('; ')}"`); await sleep(3000); console.log('--- heart, 10 fast taps\n' + (await ev(() => LOG)).join('\n'));
    const done = new Promise((r) => (traceDone = r)); await send('Tracing.end'); await done;
    fs.writeFileSync('out/heart-trace.json', JSON.stringify({ traceEvents: events })); execSync('gzip -f out/heart-trace.json');
    console.log('trace events', events.length);
    process.exit(0);
})().catch((e) => { console.log('FAILED', e); process.exit(1); });
