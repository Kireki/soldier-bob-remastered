// Real-browser checks using the installed Chrome and its DevTools protocol.
// Requires an existing dev preview (npm run dev) and a completed production build.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const devURL = process.env.BOB_DEV_URL || 'http://127.0.0.1:5173/';
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
await access(chromePath);
await access(path.join(root, 'dist/index.html'));
assert.equal((await fetch(devURL)).status, 200, 'Start npm run dev before browser checks');
const output = process.env.BOB_QA_DIR || path.join(tmpdir(), 'soldier-bob-core-qa');
await mkdir(output, { recursive: true });
const profile = await mkdtemp(path.join(tmpdir(), 'soldier-bob-smoke-'));
const chrome = spawn(chromePath, [
  '--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let socket; let production;
try {
  const endpoint = await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error('Chrome startup timed out: ' + log.slice(-1500))), 15000);
    chrome.stderr.on('data', chunk => {
      log += chunk.toString(); const match = log.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    chrome.once('exit', code => { clearTimeout(timer); reject(new Error('Chrome exited: ' + code + '\n' + log)); });
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map(); const errors = []; const failedRequests = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const p = pending.get(message.id); if (!p) return;
      clearTimeout(p.timer); pending.delete(message.id);
      if (message.error) p.reject(new Error(JSON.stringify(message.error))); else p.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args);
    if (message.method === 'Network.loadingFailed') failedRequests.push(message.params);
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') errors.push(message.params.entry);
  };
  const request = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 10000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const browserVersion = await request('Browser.getVersion');
  const { targetId } = await request('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await request('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => request(method, params, sessionId);
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const evaluate = async expression => {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  };
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const wait = async expression => {
    for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await sleep(100); }
    throw new Error('Browser condition timed out: ' + expression + '\n' + JSON.stringify(errors));
  };
  const click = async id => {
    const p = await evaluate(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', clickCount: 1 });
  };
  const key = (code, down) => send('Input.dispatchKeyEvent', {
    type: down ? 'keyDown' : 'keyUp', code,
    key: { Space: ' ', Escape: 'Escape', KeyD: 'd', KeyR: 'r' }[code] || code,
    windowsVirtualKeyCode: { Space: 32, Escape: 27, KeyD: 68, KeyR: 82 }[code] || 0,
  });
  const screenshot = async name => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(output, name + '.png'), Buffer.from(data, 'base64'));
  };
  const api = expression => evaluate(`window.__soldierBob.${expression}`);
  await send('Page.navigate', { url: devURL }); await send('Page.bringToFront');
  await wait('Boolean(window.__soldierBob) && !document.getElementById("start-button").disabled');
  await evaluate('document.fonts.ready');
  await screenshot('start'); await click('start-button');
  await wait('window.__soldierBob.snapshot().started');
  const start = await api('snapshot()');
  await key('KeyD', true); await sleep(300); await key('KeyD', false);
  const moved = await api('snapshot()'); assert.ok(moved.player.x > start.player.x + 0.5, 'Keyboard movement');
  await key('Space', true); await sleep(90); await key('Space', false);
  assert.ok((await api('snapshot()')).player.vy > 0, 'Keyboard jumping');
  await key('Escape', true); await key('Escape', false); assert.equal((await api('snapshot()')).paused, true);
  const pausedTime = (await api('snapshot()')).time; await sleep(150);
  assert.equal((await api('snapshot()')).time, pausedTime, 'Pause freezes simulation');
  await click('resume-button'); assert.equal((await api('snapshot()')).paused, false);
  await api('scenario("movement")'); await api('advance(0.5)'); await api('live()');
  await key('KeyD', true); await sleep(150); await evaluate('window.dispatchEvent(new Event("blur"))');
  assert.equal((await api('snapshot()')).paused, true, 'Blur pauses');
  await click('resume-button'); await sleep(220);
  assert.ok(Math.abs((await api('snapshot()')).player.vx) < 1, 'Held movement cleared by blur');
  await key('KeyD', false);

  await api('scenario("deflect")'); const returned = await api('advance(2)');
  assert.equal(returned.returns, 1); assert.equal(returned.destroyedPlanes, 1); assert.equal(returned.score, 900); assert.equal(returned.hits, 0);
  await api('scenario("stomp")'); const stomped = await api('advance(0.6)');
  assert.equal(stomped.stomps, 1); assert.equal(stomped.score, 50); assert.equal(stomped.hits, 0);
  await api('scenario("body")'); const hit = await api('advance(0.25)');
  assert.equal(hit.hits, 1); assert.equal(hit.returns, 0);
  await key('KeyR', true); await key('KeyR', false);
  const reset = await api('snapshot()'); assert.equal(reset.score, 0); assert.equal(reset.hits, 0); assert.equal(reset.rockets.length, 0);
  await api('live()'); await sleep(4300); await screenshot('gameplay');
  assert.ok((await api('snapshot()')).planes.length >= 1, 'Natural aircraft spawning');
  assert.deepEqual(errors, [], 'No development browser exceptions');
  assert.deepEqual(failedRequests, [], 'No failed asset requests');

  const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
  production = createServer(async (req, res) => {
    try {
      const file = path.resolve(root, 'dist', '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
      const base = path.join(root, 'dist');
      if (file !== base && !file.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
      const full = file === base ? path.join(base, 'index.html') : file;
      const data = await readFile(full); res.writeHead(200, { 'Content-Type': mime[path.extname(full)] || 'application/octet-stream' }); res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => production.listen(0, '127.0.0.1', resolve));
  const productionURL = `http://127.0.0.1:${production.address().port}/`;
  await send('Page.navigate', { url: productionURL }); await send('Page.bringToFront');
  await wait('document.getElementById("start-button") && !document.getElementById("start-button").disabled');
  assert.equal(await evaluate('typeof window.__soldierBob'), 'undefined', 'Development scenario controls excluded from production');
  await click('start-button'); await sleep(300);
  assert.equal(await evaluate('document.getElementById("start-screen").hidden'), true);
  await screenshot('production');
  assert.deepEqual(errors, [], 'No production browser exceptions');
  assert.deepEqual(failedRequests, [], 'No failed production asset requests');
  console.log(JSON.stringify({ result: 'pass', browser: browserVersion.product, checks: ['load', 'keyboard movement', 'jump', 'pause', 'blur and held-input reset', 'deflection and plane destruction', 'stomp', 'body damage', 'restart', 'natural spawning', 'production load', 'production debug exclusion'], snapshots: { returned, stomped, hit }, screenshots: output }, null, 2));
  await request('Browser.close').catch(() => {});
} finally {
  socket?.close();
  if (production) await new Promise(resolve => production.close(resolve));
  if (chrome.exitCode === null) { const exited = new Promise(resolve => chrome.once('exit', resolve)); chrome.kill('SIGTERM'); await exited; }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
