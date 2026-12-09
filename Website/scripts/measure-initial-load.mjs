// Local production-build measurement with Chromium's DevTools protocol.
// Usage: node scripts/measure-initial-load.mjs http://127.0.0.1:4173 work/after.json
// No external requests are allowed, including analytics and production APIs.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base = 'http://127.0.0.1:4173', output = 'work/initial-load.json', ...selectedRoutes] = process.argv.slice(2);
const routes = selectedRoutes.length ? selectedRoutes : ['/', '/internships/2027/', '/app/', '/login/', '/resume/'];
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) {
  throw new Error('Measurements must target a local server.');
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const profile = await mkdtemp(join(tmpdir(), 'buganle-perf-'));
const browser = spawn(process.env.CHROMIUM || 'chromium', [
  '--headless', '--no-sandbox', '--disable-dev-shm-usage',
  '--disable-background-networking', '--no-first-run',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

class CDP {
  id = 0;
  pending = new Map();
  handlers = new Map();
  constructor(socket) {
    this.socket = socket;
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(JSON.stringify(message.error)));
        else pending.resolve(message.result);
      } else this.handlers.get(message.method)?.(message.params);
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
}

try {
  let port;
  for (let i = 0; i < 100; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); break; }
    catch { await pause(100); }
  }
  if (!port) throw new Error('Chromium did not start.');
  const runs = [];
  for (const route of routes) {
    for (let sample = 1; sample <= 3; sample++) {
      const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
      const socket = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
      const cdp = new CDP(socket);
      const blocked = new Set();
      const errors = [];
      const requests = new Map();
      cdp.handlers.set('Fetch.requestPaused', ({ requestId, request }) => {
        const allowed = new URL(request.url).origin === new URL(base).origin;
        if (!allowed) blocked.add(request.url);
        void cdp.send(allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest',
          allowed ? { requestId } : { requestId, errorReason: 'BlockedByClient' });
      });
      cdp.handlers.set('Runtime.exceptionThrown', ({ exceptionDetails }) => errors.push(exceptionDetails.text));
      cdp.handlers.set('Network.responseReceived', ({ requestId, type, response }) => {
        if (new URL(response.url).origin === new URL(base).origin)
          requests.set(requestId, { url: new URL(response.url).pathname, type, status: response.status });
      });
      cdp.handlers.set('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
        if (requests.has(requestId)) requests.get(requestId).wireBytes = encodedDataLength;
      });
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.clearBrowserCache');
      await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      await cdp.send('Runtime.enable');
      await cdp.send('Page.enable');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1365, height: 900, deviceScaleFactor: 1, mobile: false });
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.__lcp = null;
        new PerformanceObserver(list => {
          const entry = list.getEntries().at(-1);
          window.__lcp = {ms: entry.startTime, tag: entry.element?.tagName, id: entry.element?.id, url: entry.url};
        }).observe({type: 'largest-contentful-paint', buffered: true});
      ` });
      let timeout;
      const loaded = new Promise((resolve, reject) => {
        cdp.handlers.set('Page.loadEventFired', resolve);
        timeout = setTimeout(() => reject(new Error(`Load timed out: ${route}`)), 30_000);
      });
      await cdp.send('Page.navigate', { url: new URL(route, base).href });
      try { await loaded; } finally { clearTimeout(timeout); }
      await cdp.send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
      await pause(1500);
      const { result } = await cdp.send('Runtime.evaluate', { returnByValue: true, expression: `({
        lcp: window.__lcp,
        paints: performance.getEntriesByType('paint').map(e => ({name:e.name, ms:e.startTime})),
        loadMs: performance.getEntriesByType('navigation')[0].loadEventEnd,
        resources: performance.getEntriesByType('resource').filter(e=>new URL(e.name).origin===location.origin)
          .map(e=>({url:new URL(e.name).pathname, initiator:e.initiatorType, bytes:e.decodedBodySize, transferBytes:e.transferSize, durationMs:e.duration})),
        fontFamily: getComputedStyle(document.body).fontFamily,
        heading: document.querySelector('h1')?.textContent,
      })` });
      const data = result.value;
      const local = [...requests.values()];
      const fonts = data.resources.filter((r) => /\.(ttf|woff2?)$/.test(r.url));
      const scripts = data.resources.filter((r) => /\.js$/.test(r.url));
      const run = { route, sample, ...data, requestCount: local.length,
        fontRequestCount: fonts.length, fontBytes: fonts.reduce((sum, r) => sum + r.bytes, 0),
        jsRequestCount: scripts.length, jsBytes: scripts.reduce((sum, r) => sum + r.bytes, 0),
        requests: local, blocked: [...blocked], errors };
      runs.push(run);
      console.log(JSON.stringify({route, sample, requests:run.requestCount, fontBytes:run.fontBytes, jsBytes:run.jsBytes, lcp:run.lcp}));
      socket.close();
      await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
    }
  }
  await writeFile(output, JSON.stringify({ base, userAgent: (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).Browser,
    conditions: 'Cold browser cache; 1365x900 desktop; no throttling; local server; external requests blocked; no scrolling; 1.5s after fonts ready; 3 samples per route', runs }, null, 2) + '\n');
} finally {
  browser.kill();
  await new Promise((resolve) => browser.once('exit', resolve));
  await rm(profile, { recursive: true, force: true });
}
