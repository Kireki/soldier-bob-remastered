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
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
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
    const p = await evaluate(`(() => {
      const control = document.getElementById(${JSON.stringify(id)});
      const r = (control.labels?.[0] ?? control).getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', clickCount: 1 });
  };
  const key = (code, down) => send('Input.dispatchKeyEvent', {
    type: down ? 'keyDown' : 'keyUp', code,
    key: { Space: ' ', Escape: 'Escape', KeyD: 'd', KeyR: 'r' }[code] || code,
    windowsVirtualKeyCode: { Enter: 13, Space: 32, Escape: 27, KeyD: 68, KeyR: 82 }[code] || 0,
    ...(code === 'Enter' && down ? { text: '\r' } : {}),
  });
  const escape = async () => { await key('Escape', true); await key('Escape', false); };
  const toggleSetting = async id => {
    await escape();
    await wait('document.querySelector("#pause-screen").offsetWidth > 0');
    await click(id);
    await escape();
    await wait('document.querySelector("#pause-screen").hidden');
  };
  const checkHud = async (grit, progress) => {
    const slots = await evaluate(`Array.from(document.querySelectorAll('#grit .grit-slot'), slot => ({
      lost: slot.classList.contains('lost'), icon: !!slot.querySelector('img.front')?.src,
      fill: parseFloat(getComputedStyle(slot).getPropertyValue('--fill') || '100%'),
      text: slot.textContent.trim(),
    }))`);
    assert.equal(slots.length, 3, 'HUD has three Grit slots');
    for (const [i, slot] of slots.entries()) {
      assert.ok(slot.icon, 'Every Grit slot has a foreground portrait');
      assert.equal(slot.text, '', 'Recovery is shown by the portrait fill alone');
      assert.equal(slot.lost, i >= grit, 'HUD matches remaining Grit');
      const expected = i < grit ? 100 : i === grit && grit > 0 ? progress : 0;
      if (expected !== undefined) assert.ok(Math.abs(slot.fill - expected) <= 1, 'Grit slot ' + i + ' expected ' + expected + '%, got ' + slot.fill + '%');
    }
  };
  const checkField = async () => {
    assert.ok(await evaluate('document.querySelector("#hud #score").offsetWidth > 0 && document.querySelector("#hud #grit").offsetWidth > 0'));
    assert.equal(await evaluate('Array.from(document.querySelectorAll("#field button, #field a, #field footer")).some(el => el.offsetWidth > 0)'), false, 'Playfield has no visible controls or footer');
  };
  const screenshot = async (name, width = 1280, height = 720) => {
    if (name === 'art-reference') height = await evaluate('document.documentElement.scrollHeight');
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    await writeFile(path.join(output, name + '.png'), Buffer.from(data, 'base64'));
    return data;
  };
  const api = expression => evaluate(`window.__soldierBob.${expression}`);
  const checkMusic = async (key, paused = false) => {
    const music = 'window.__soldierBob.snapshot().presentation.music';
    await wait(`${music}?.key === ${JSON.stringify(key)} && ${music}.${paused ? 'paused' : 'playing'}`);
    assert.deepEqual(await evaluate(music), { key, playing: !paused, paused });
  };
  await send('Page.navigate', { url: devURL }); await send('Page.bringToFront');
  await wait('Boolean(window.__soldierBob) && !document.getElementById("start-button").disabled');
  assert.ok(await evaluate('performance.now() - performance.getEntriesByName("bob-splash")[0].startTime >= 1350'), 'Fast loads leave time to see Bob march');
  assert.equal(await evaluate('document.getElementById("load-bar").getAttribute("aria-valuenow")'), '100');
  await evaluate('document.fonts.ready');
  // Inspect the same canvases Phaser packs into the character sheets.
  const { bobFrames, preview, march, troopSoles, outlineGaps, steadyTroop, squashSoles } = await evaluate(`(async () => {
    const { actorSheets, PALETTE } = await import('/src/art.ts');
    const sheets = actorSheets();
    const frames = sheets.filter(s => s.source.startsWith('Visual/character/')).flatMap(s => s.frames);
    const troops = sheets.find(s => s.source.endsWith('/gumbo/enemy.png')).frames;
    const squashed = sheets.find(s => s.source.includes('enemySquash')).frames;
    const hasSole = c => c.getContext('2d').getImageData(0, c.height - 1, c.width, 1).data.some(Boolean);
    // Compare the entire helmet and the silhouette below it. The eyes
    // may travel, and the feet start crossing the body at row 17.
    const steadyTroop = troops.map(c => {
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, 17).data;
      return Array.from(pixels).filter((_, i) => i < 12 * c.width * 4 || i % 4 === 3);
    });
    // Sample a transparent border too, so the top of the dome and the
    // planted soles are checked even when they reach the texture edge.
    const ink = parseInt(PALETTE.ink.slice(1), 16);
    const outlineGaps = [];
    troops.forEach((canvas, pose) => {
      const { width, height } = canvas, stride = (width + 2) * 4;
      const pixels = canvas.getContext('2d').getImageData(-1, -1, width + 2, height + 2).data;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = (y + 1) * stride + (x + 1) * 4;
        if (!pixels[i + 3]) continue;
        const rgb = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
        if (rgb !== ink && [-stride, stride, -4, 4].some(d => !pixels[i + d + 3])) outlineGaps.push({ pose, x, y });
      }
    });
    const strip = (indices, scale) => {
      const canvas = document.createElement('canvas');
      canvas.width = indices.length * 36 * scale; canvas.height = 36 * scale;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = PALETTE.peach; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      indices.forEach((frame, i) => ctx.drawImage(frames[frame], 2 + i * 36, 1));
      return canvas.toDataURL();
    };
    return {
      outlineGaps,
      preview: strip([8, 6, 7], 6),
      march: strip([0, 6, 5, 4, 3, 2, 1], 4),
      steadyTroop, troopSoles: troops.map(hasSole), squashSoles: squashed.map(hasSole),
      bobFrames: frames.map(frame => Array.from(new Uint32Array(frame.getContext('2d').getImageData(0, 0, 32, 32).data.buffer))),
    };
  })()`);
  await writeFile(path.join(output, 'bob-poses.png'), Buffer.from(preview.split(',')[1], 'base64'));
  await writeFile(path.join(output, 'bob-march.png'), Buffer.from(march.split(',')[1], 'base64'));
  assert.deepEqual(troopSoles, Array(6).fill(true), 'Every roll pose reaches the bottom of its frame');
  for (const pose of steadyTroop) assert.deepEqual(pose, steadyTroop[0], 'Troop helmet and body width stay fixed');
  assert.deepEqual(squashSoles, [true, true], 'Both flattened poses reach the bottom of their frames');
  assert.deepEqual(outlineGaps, [], 'Every exposed troop edge uses the outline color');
  assert.equal(bobFrames.length, 10, 'Seven march frames, jump and two idle poses');
  const sway = [];
  for (const [index, pixels] of bobFrames.entries()) {
    const row = y => pixels.slice(y * 32, y * 32 + 32);
    const span = y => [row(y).findIndex(Boolean), row(y).findLastIndex(Boolean)];
    const shift = span(14)[0] - 2;
    if (index < 7) sway.push(shift);
    assert.ok(Math.abs(shift) <= (index < 7 ? 1 : 0), 'Only the march sways, by at most one pixel');
    for (let y = 0; y < 32; y++) {
      const line = row(y);
      assert.ok(!line[0] && !line[31], 'Bob has clear side margins in frame ' + index);
      if (y < 15) {
        const helmet = line.slice(2 + shift, 30 + shift);
        assert.deepEqual(helmet, helmet.toReversed(), 'Helmet stays symmetric about its moving center');
        assert.deepEqual(helmet, bobFrames[8].slice(y * 32 + 2, y * 32 + 30), 'Helmet stays level');
      }
    }
    assert.deepEqual(span(14), [2 + shift, 29 + shift], 'Full brim');
    assert.deepEqual(span(15), [4 + shift, 27 + shift], 'Two-pixel body inset on each side');
    if (index >= 8) assert.ok(row(30)[8] && row(30)[23] && !row(30)[16], 'Idle boots near the corners');
    assert.equal(row(31).some(Boolean), index !== 7, 'Ground contact except in the jump pose');
  }
  assert.deepEqual(new Set(sway), new Set([-1, 0, 1]), 'March shifts weight to both sides');
  assert.ok(sway.every((x, i) => Math.abs(x - sway[(i + 1) % sway.length]) <= 1), 'Sway passes through center');
  const steps = bobFrames.slice(0, 7);
  const uniquePoses = (top, bottom) => new Set(steps.map(p => p.slice(top * 32, bottom * 32).join())).size;
  assert.ok(uniquePoses(16, 23) >= 6 && uniquePoses(29, 32) >= 6, 'Both arms and boots animate through the stride');
  await screenshot('start');
  const openPicker = async (last = 'modern') => {
    assert.ok(await evaluate('document.getElementById("difficulty-screen").hidden'));
    await click('start-button');
    await wait('document.getElementById("difficulty-screen").offsetWidth > 0');
    assert.ok(await evaluate('document.getElementById("start-screen").hidden && document.getElementById("field").inert'));
    assert.equal(await evaluate('document.activeElement.id'), 'difficulty-' + last);
  };
  for (const [width, height] of [[390, 844], [640, 360], [1280, 720]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    assert.ok(await evaluate(`(() => {
      const horizon = document.querySelector('#splash .horizon');
      const { width, height } = horizon.getBoundingClientRect();
      const view = horizon.viewBox.baseVal;
      const menu = document.getElementById('start-screen').getBoundingClientRect();
      return Math.abs(height - width * view.height / view.width) < 1 &&
        menu.top >= 0 && menu.bottom <= innerHeight && menu.left >= 0 && menu.right <= innerWidth;
    })()`), `Menu fits with an undistorted horizon at ${width} × ${height}`);
    await openPicker();
    assert.ok(await evaluate(`(() => {
      const r = document.getElementById("difficulty-screen").getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
    })()`), 'Difficulty picker fits at ' + width);
    await screenshot('difficulty-' + width, width, height);
    if (width === 640) await click('difficulty-back');
    else await escape();
    assert.equal(await evaluate('document.activeElement.id'), 'start-button');
  }
  assert.ok(await evaluate('document.getElementById("graphics-remastered").checked'), 'Remastered graphics by default');
  assert.equal((await api('snapshot()')).started, false, 'Opening and closing the picker leaves the field idle');
  await click('how-button');
  const helpOpen = 'document.getElementById("how-to-play").open';
  const checkBattlePlan = async () => {
    await wait(helpOpen);
    const { actors, portraits } = await evaluate(`(async () => {
      const sprites = [...document.querySelectorAll('#how-to-play svg image[data-actor]')];
      for (const url of new Set(sprites.map(sprite => sprite.href.baseVal))) {
        if (!url.startsWith('data:image/')) throw new Error('Missing battle plan sprite');
        const image = new Image();
        image.src = url;
        await image.decode();
      }
      return {
        actors: sprites.map(sprite => sprite.dataset.actor),
        portraits: sprites.filter(sprite => sprite.dataset.actor === 'bob').map(sprite => sprite.href.baseVal),
      };
    })()`);
    for (const actor of ['bob', 'jump', 'troop', 'plane', 'rocket', 'turret']) {
      assert.ok(actors.includes(actor), 'Battle plan includes ' + actor);
    }
    return portraits;
  };
  const remasteredPortraits = await checkBattlePlan();
  const instructions = await evaluate('document.querySelector("#how-to-play").innerText');
  assert.match(instructions, /grit refills in modern/i);
  assert.match(instructions, /grit or lives.*game over/i);
  assert.match(instructions, /1UPs \(Classic only\) restore a life/i);
  assert.match(instructions, /Bounce rockets off your helmet toward the planes\./);
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#how-to-play button"), b => b.id)'), ['back-button']);
  await wait('document.getElementById("one-up-example").naturalWidth === 24');
  await evaluate('document.fonts.ready');
  await screenshot('how-to-play');
  await click('back-button');
  await wait('!' + helpOpen);
  assert.equal(await evaluate('document.activeElement.id'), 'how-button', 'Back restores focus to How to play');
  await key('Enter', true); await key('Enter', false);
  await wait(helpOpen);
  await key('Escape', true); await key('Escape', false);
  await wait('!' + helpOpen);
  assert.equal((await api('snapshot()')).started, false, 'Keyboard help navigation leaves the game at the menu');
  await click('graphics-classic');
  assert.ok(await evaluate('document.getElementById("graphics-classic").checked'));
  await checkMusic('menu.mp3');
  await click('how-button');
  const classicPortraits = await checkBattlePlan();
  assert.ok(classicPortraits.every(url => !remasteredPortraits.includes(url)), 'Battle plan updates Bob for Classic graphics');
  await screenshot('how-to-play-classic');
  await click('back-button');
  await wait('!' + helpOpen);
  await openPicker();
  await key('Enter', true); await key('Enter', false);
  await wait('window.__soldierBob.snapshot().started');
  const classic = await api('snapshot()');
  assert.equal(classic.presentation.upgraded, false, 'Classic selection carries into gameplay');
  assert.equal(classic.difficulty, 'modern', 'Classic graphics do not change difficulty');
  await checkMusic('bgm.mp3');
  assert.equal(await evaluate('document.getElementById("health-label").textContent'), 'Grit');
  assert.ok(!classic.presentation.playerTexture.startsWith('upgrade:'));
  await checkField(); await checkHud(3);
  assert.equal(await evaluate('document.querySelector("#pause-screen #art-button").textContent'), 'Classic');
  await toggleSetting('art-button');
  assert.equal(await evaluate('document.getElementById("art-button").textContent'), 'Remastered');
  await checkMusic('remastered.mp3');
  const start = await api('snapshot()');
  assert.ok(start.presentation.upgraded && start.presentation.playerTexture.startsWith('upgrade:'));
  await key('KeyD', true);
  await wait(`window.__soldierBob.snapshot().player.x > ${start.player.x + 0.5}`);
  await key('KeyD', false);
  const moved = await api('snapshot()'); assert.ok(moved.player.x > start.player.x + 0.5, 'Keyboard movement');
  await key('Space', true); await sleep(90); await key('Space', false);
  assert.ok((await api('snapshot()')).player.vy > 0, 'Keyboard jumping');
  await key('Escape', true); await key('Escape', false); assert.equal((await api('snapshot()')).paused, true);
  const pausedTime = (await api('snapshot()')).time; await sleep(150);
  assert.equal((await api('snapshot()')).time, pausedTime, 'Pause freezes simulation');
  await checkMusic('remastered.mp3', true);
  await click('resume-button'); assert.equal((await api('snapshot()')).paused, false);
  await checkMusic('remastered.mp3');
  await api('scenario("movement")'); await api('advance(0.5)'); await api('live()');
  await key('KeyD', true); await wait('window.__soldierBob.snapshot().player.vx > 1');
  await evaluate('window.dispatchEvent(new Event("blur"))');
  assert.equal((await api('snapshot()')).paused, true, 'Blur pauses');
  const blurred = await api('snapshot()');
  // Pair the synthetic blur with focus so Phaser resumes its Web Audio context.
  await evaluate('window.dispatchEvent(new Event("focus"))');
  await click('resume-button');
  // The key clears on blur, but Bob coasts while the axis and velocity decay.
  await wait(`window.__soldierBob.snapshot().time >= ${blurred.time + 0.7}`);
  const coasted = await api('snapshot()');
  assert.ok(coasted.player.vx >= 0 && coasted.player.vx < blurred.player.vx, 'Bob slows after blur without a keyup');
  await key('KeyD', false);

  await api('scenario("deflect")'); const returned = await api('advance(2)');
  assert.equal(returned.returns, 1); assert.equal(returned.destroyedPlanes, 1); assert.equal(returned.score, 900); assert.equal(returned.hits, 0);
  assert.equal(await evaluate('document.querySelector("#hud #score").textContent'), '000900');
  await api('scenario("stomp")');
  const checkSquash = (snapshot, frame) => {
    const feet = snapshot.presentation.squashFeet;
    assert.equal(feet.length, 1);
    assert.equal(feet[0].frame, frame);
    assert.equal(Math.round(feet[0].bottom), 610, 'Flattened troop stays on the bank');
  };
  // Measure the animation from contact, independent of Bob's fall speed.
  const landing = await evaluate(`(() => {
    for (let i = 0; i < 120; i++) {
      const state = window.__soldierBob.advance(1 / 120);
      if (state.stomps) return state;
    }
    throw new Error('Bob did not stomp the troop');
  })()`);
  assert.equal(landing.player.vy, 8, 'Stomp applies the original upward impulse');
  checkSquash(landing, 0);
  await toggleSetting('art-button'); checkSquash(await api('snapshot()'), 0);
  await toggleSetting('art-button'); checkSquash(await api('advance(0.22)'), 1);
  await screenshot('troop-stomp');
  const stomped = await api('advance(0.15)');
  assert.equal(stomped.presentation.squashFeet.length, 0, 'Squash expires');
  assert.equal(stomped.stomps, 1); assert.equal(stomped.score, 50); assert.equal(stomped.hits, 0);
  await api('scenario("body")'); const hit = await api('advance(0.25)');
  assert.equal(hit.hits, 1); assert.equal(hit.returns, 0); assert.equal(hit.grit, 2); await checkHud(2);
  await key('KeyR', true); await key('KeyR', false);
  const reset = await api('snapshot()'); assert.equal(reset.score, 0); assert.equal(reset.hits, 0); assert.equal(reset.rockets.length, 0);
  await checkHud(3);
  await api('live()'); await sleep(4300); await screenshot('gameplay');
  assert.equal((await api('snapshot()')).planes.length, 1, 'One aircraft spawns in Modern');

  // Compare artwork on an identical, frozen simulation; presentation cannot alter mechanics.
  const visual = await api('scenario("visual")');
  const fieldCapture = await screenshot('visual-remaster');
  // Check rendered pixels, since a valid Phaser frame can still lose the tail
  // of a diagonal rocket during WebGL texture lookup.
  const hotPixels = await evaluate(`(async () => {
    const img = new Image(); img.src = 'data:image/png;base64,${fieldCapture}'; await img.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(img, 560, 420, 50, 50, 0, 0, 50, 50);
    const pixels = ctx.getImageData(0, 0, 50, 50).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 245 && pixels[i + 1] > 230 && pixels[i + 2] > 170) count++;
    }
    return count;
  })()`);
  assert.ok(hotPixels > 10, 'Diagonal rocket has a visible exhaust core');
  assert.equal(visual.presentation.upgraded, true);
  assert.ok(visual.presentation.playerTexture.startsWith('upgrade:'));
  await toggleSetting('art-button'); const original = await api('snapshot()');
  for (const { presentation } of [visual, original]) {
    assert.equal(presentation.enemyFeet.length, 2);
    for (const { bottom, foot } of presentation.enemyFeet) {
      assert.ok(Math.abs(bottom - foot) < 1e-6, 'Troop sprite aligned with collision feet');
      assert.equal(Math.round(bottom), 610, 'Troop stands on the bank surface');
    }
  }
  const state = ({ presentation, ...simulation }) => simulation;
  assert.deepEqual(state(original), state(visual), 'Art switch preserves exact simulation state');
  // Phaser computes display size from each sheet's intrinsic size and scale.
  const mounts = snapshot => snapshot.presentation.turrets.map(({ x, y, width, height }) =>
    [x, y, width, height].map(value => value.toFixed(6)));
  assert.equal(visual.presentation.turrets.length, 2);
  assert.deepEqual(mounts(original), mounts(visual), 'Turrets retain original placement and dimensions');
  assert.ok(visual.presentation.turrets.every(t => t.texture === 'upgrade:Visual/environment/turret.png'));
  assert.ok(original.presentation.turrets.every(t => t.texture === 'Visual/environment/turret.png'));
  assert.deepEqual(original.presentation.playerBounds, visual.presentation.playerBounds, 'Original display bounds preserved');
  assert.equal(original.presentation.playerTexture.startsWith('upgrade:'), false);
  await screenshot('visual-original'); await toggleSetting('art-button');
  assert.deepEqual(state(await api('snapshot()')), state(visual), 'Switching back preserves state');
  // Exercise actual Phaser frames, including the six plane poses with no
  // original counterpart, and verify contact throughout the troop spin.
  const seen = { troops: new Set(), planes: new Set(), rockets: new Set() };
  for (let i = 0; i < 20; i++) {
    const { presentation } = i ? await api('advance(1/24)') : visual;
    for (const [kind, indices] of Object.entries(presentation.frames)) {
      for (const index of indices) seen[kind].add(index);
    }
    for (const { bottom, foot } of presentation.enemyFeet) assert.ok(Math.abs(bottom - foot) < 1e-6);
  }
  assert.deepEqual(seen.troops, new Set([0, 1, 2, 3, 4, 5]));
  assert.deepEqual(seen.planes, new Set([0, 1, 2, 3, 4, 5, 6, 7]));
  assert.deepEqual(seen.rockets, new Set([0, 1, 2, 3]));
  await toggleSetting('art-button');
  assert.ok((await api('snapshot()')).presentation.frames.planes[0] < 2, 'Original plane still uses two frames');
  await toggleSetting('art-button');
  await api('scenario("turret")');
  const hover = new Set();
  for (let i = 0; i < 4; i++) {
    const idle = await api('advance(0.125)');
    for (const t of idle.presentation.turrets) hover.add(t.frame);
  }
  assert.deepEqual(hover, new Set([0, 1, 2, 3]));
  const fired = await api('advance(0.29,0,true)');
  assert.deepEqual([fired.score, fired.artillery], [10, 1]);
  const leftFrame = snapshot => snapshot.presentation.turrets.find(t => t.x < 640).frame;
  assert.equal(leftFrame(fired), 4, 'Only the activated turret recoils');
  assert.ok(fired.presentation.turrets.find(t => t.x > 640).frame < 4);
  assert.deepEqual(mounts(fired), mounts(visual));
  await screenshot('turret-fired');
  await toggleSetting('art-button');
  assert.ok(leftFrame(await api('snapshot()')) < 2, 'Original turret uses its own clip');
  await toggleSetting('art-button');
  assert.equal(leftFrame(await api('snapshot()')), 4);
  assert.equal(leftFrame(await api('advance(0.08)')), 5, 'Barrel recovers');
  assert.ok(leftFrame(await api('advance(0.1)')) < 4, 'Hover resumes');
  await api('scenario("deflect")');
  const incoming = await api('advance(0.20)');
  assert.equal(incoming.returns, 0);
  assert.ok(Math.abs(incoming.presentation.rocketAngles[0] + Math.PI / 2) < 1e-6, 'Incoming nose follows velocity');
  const spark = await api('advance(0.15)');
  assert.equal(spark.returns, 1); assert.ok(spark.presentation.particles > 0, 'Return sparks visible');
  await screenshot('helmet-return');
  const spinning = await api('advance(0.1)');
  const turn = spinning.presentation.rocketAngles[0] - spark.presentation.rocketAngles[0];
  assert.ok(Math.abs(Math.cos(turn)) < 1e-6, 'Returned rocket tumbles a quarter turn in 100 ms');
  assert.deepEqual([spinning.rockets[0].vx, spinning.rockets[0].vy], [spark.rockets[0].vx, spark.rockets[0].vy], 'Spin preserves flight');
  await toggleSetting('art-button');
  assert.deepEqual((await api('snapshot()')).presentation.rocketAngles, spinning.presentation.rocketAngles, 'Art swap preserves rotation');
  await toggleSetting('art-button');
  // The collision point depends on difficulty. Sample from the first impact tick.
  const untilImpact = () => evaluate(`(() => {
    for (let i = 0; i < 120; i++) {
      const state = window.__soldierBob.advance(1 / 120);
      if (state.destroyedPlanes) return state;
    }
    throw new Error('Returned rocket missed the plane');
  })()`);
  const ignition = await untilImpact();
  assert.equal(ignition.presentation.blasts.length, 7, 'One rocket impact and six aircraft bursts');
  assert.equal(ignition.presentation.blasts.filter(b => b.visible).length, 2, 'Only the impact and central burst start immediately');
  assert.equal(ignition.presentation.effects, 8, 'The last hull pose persists behind the initial flash');
  const impactFrames = new Set();
  for (let i = 0; i < 14; i++) {
    const state = i ? await api('advance(1/30)') : ignition;
    const impact = state.presentation.blasts.find(b => b.kind === 'impact');
    impactFrames.add(impact.frame);
    if (i === 8) {
      const aircraft = state.presentation.blasts.filter(b => b.kind !== 'impact');
      assert.equal(state.presentation.effects, 7, 'Hull fades out under the fireballs');
      assert.ok(aircraft.every(b => b.visible && b.width > impact.width));
      assert.equal(new Set(aircraft.map(b => b.width)).size, 6, 'Aircraft bursts vary in size');
      assert.ok(new Set(aircraft.map(b => b.frame)).size >= 3, 'Fireballs progress independently');
      await screenshot('plane-explosion');
    }
  }
  assert.deepEqual([...impactFrames], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 'Complete impact sequence plays in order');
  const clear = await api('advance(0.4)');
  assert.deepEqual([clear.score, clear.destroyedPlanes, clear.hits], [900, 1, 0]);
  assert.equal(clear.presentation.effects, 0, 'All explosions expire');
  assert.equal(clear.presentation.particles, 0, 'Particles expire');
  assert.deepEqual(clear.presentation.rocketAngles, [], 'Destroyed rocket is gone');
  await api('scenario("deflect")'); await untilImpact();
  await toggleSetting('art-button');
  assert.equal((await api('snapshot()')).presentation.effects, 2, 'Switching to original art removes hull and delayed bursts');
  await toggleSetting('art-button');
  await toggleSetting('effects-button'); assert.equal((await api('snapshot()')).presentation.reduced, true);
  await api('scenario("deflect")'); const reduced = await api('advance(0.35)');
  assert.equal(reduced.returns, 1); assert.equal(reduced.presentation.particles, 0, 'Reduced effects preserve return without sparks');
  assert.ok(Math.abs(reduced.presentation.rocketAngles[0] - Math.PI / 2) < 1e-6, 'Reduced effects keep the rocket aligned with its return path');
  assert.equal(reduced.presentation.water, 'upgrade:water0', 'Reduced effects freeze water animation');
  const quiet = await untilImpact();
  assert.deepEqual(quiet.presentation.blasts.map(b => b.kind), ['impact', 'aircraft']);
  assert.equal((await api('advance(0.2)')).presentation.effects, 0, 'Reduced blasts end early');
  await toggleSetting('effects-button');
  await api('scenario("deflect")'); await untilImpact();
  await api('scenario("visual")');
  assert.equal((await api('snapshot()')).presentation.effects, 0, 'Restart clears effects');
  assert.equal((await api('snapshot()')).presentation.flashes, 0, 'Restart clears score labels');
  await api('live()'); await sleep(100); await key('Escape', true); await key('Escape', false);
  const frozen = await api('snapshot()'); await sleep(150);
  assert.deepEqual(await api('snapshot()'), frozen, 'Pause freezes all presentation clocks');
  await screenshot('pause');
  for (const id of ['art-button', 'effects-button', 'sound-button']) {
    assert.ok(await evaluate(`(() => {
      const control = document.querySelector('#pause-screen #${id}');
      const hint = document.getElementById(control.getAttribute('aria-describedby'));
      return hint?.offsetWidth > 0 && !!hint.textContent.trim();
    })()`), id + ' has a visible explanation in the pause menu');
  }
  await click('sound-button');
  assert.equal(await evaluate('document.getElementById("sound-button").textContent'), 'Off');
  assert.equal(await evaluate('document.getElementById("sound-button").getAttribute("aria-pressed")'), 'false');
  await wait('window.__soldierBob.snapshot().muted');
  await click('sound-button');
  assert.equal(await evaluate('document.getElementById("sound-button").textContent'), 'On');
  await wait('!window.__soldierBob.snapshot().muted');
  assert.equal((await api('snapshot()')).time, frozen.time, 'Settings leave the field paused');

  const checkMenu = async () => {
    await wait('document.querySelector("#start-button").offsetWidth > 0 && !document.querySelector("#start-button").disabled');
    assert.ok(await evaluate('document.getElementById("field").inert && document.getElementById("loading").hidden'));
    const menu = await api('snapshot()');
    await checkMusic('menu.mp3');
    assert.equal(menu.gritReadyAt, 0, 'Exit clears recovery');
    assert.deepEqual([menu.started, menu.paused, menu.gameOver, menu.grit, menu.score], [false, false, false, 3, 0]);
  };
  const checkFreshRun = async () => {
    await wait('window.__soldierBob.snapshot().time > 0');
    const fresh = await api('snapshot()');
    assert.equal(fresh.gritReadyAt, 0, 'Fresh runs start without a recovery timer');
    assert.deepEqual([fresh.started, fresh.paused, fresh.gameOver, fresh.grit, fresh.score], [true, false, false, 3, 0]);
    await checkHud(3); await checkField();
  };
  await click('exit-button'); await checkMenu();
  await openPicker(); await click('difficulty-modern'); await checkFreshRun();
  // A second hit leaves the first 10-second timer running. Only one portrait fills.
  const baseline = await api('scenario("grit")');
  const firstHit = await api('hit()');
  assert.equal(firstHit.gritReadyAt, firstHit.time + 10);
  await checkHud(2, 0);
  await api('advance(2.5)');
  await checkHud(2, 25);
  const secondHit = await api('hit()');
  assert.equal(secondHit.gritReadyAt, firstHit.gritReadyAt);
  await checkHud(1, 25);
  const recovering = await api('advance(2.5)');
  await checkHud(1, 50);
  await screenshot('grit');
  await escape();
  const held = await api('advance(12)');
  assert.equal(held.time, recovering.time, 'Pausing stops the recovery clock');
  assert.equal(held.gritReadyAt, recovering.gritReadyAt);
  await escape();
  await checkHud(1, 50);
  await api('advance(5 - 1/120)');
  await checkHud(1, 100 - 10 / 120);
  const oneBack = await api('advance(1/120)');
  assert.equal(oneBack.grit, 2);
  assert.ok(Math.abs(oneBack.gritReadyAt - firstHit.gritReadyAt - 10) < 1e-6, 'The next point starts a fresh 10-second timer');
  await checkHud(2, 0);
  await api('advance(5)');
  await checkHud(2, 50);
  const full = await api('advance(5)');
  assert.deepEqual([full.grit, full.hits, full.score, full.gritReadyAt], [3, 2, baseline.score, 0]);
  await checkHud(3);
  const thirdHit = await api('hit()');
  assert.deepEqual([thirdHit.grit, thirdHit.hits, thirdHit.gameOver], [2, 3, false]);
  await escape(); await click('restart-button'); await checkFreshRun();

  // Exercise actual hit/respawn handling on an empty field with a nonzero score.
  const depleteGrit = async () => {
    const initial = await api('scenario("grit")');
    assert.ok(initial.score > 0);
    for (const remaining of [2, 1, 0]) {
      const after = await api('hit()');
      assert.equal(after.grit, remaining);
      assert.equal(after.gameOver, remaining === 0);
      await checkHud(remaining);
      if (remaining > 0) {
        assert.ok(await evaluate('document.getElementById("game-over-screen").hidden'));
        assert.equal((await api('hit()')).grit, remaining, 'Repeated damage cannot consume more Grit while respawning');
        await api('advance(2.5)');
      }
    }
    await wait('document.getElementById("game-over-screen").offsetWidth > 0');
    assert.equal(await evaluate('Number(document.getElementById("final-score").textContent)'), initial.score);
    const over = await api('snapshot()');
    assert.ok(!over.presentation.music?.playing, 'Game over stops level music');
    assert.equal(over.gritReadyAt, 0, 'Zero Grit ends recovery');
    await escape(); await evaluate('window.dispatchEvent(new Event("blur"))');
    await evaluate('window.dispatchEvent(new Event("focus"))');
    const stopped = await api('advance(12)');
    assert.deepEqual([stopped.time, stopped.grit, stopped.score, stopped.gameOver], [over.time, 0, initial.score, true]);
    assert.ok(await evaluate('document.getElementById("pause-screen").hidden && !document.getElementById("game-over-screen").hidden'));
  };
  await depleteGrit(); await screenshot('game-over');
  await click('retry-button'); await checkFreshRun();
  await checkMusic('remastered.mp3');
  await depleteGrit();
  await click('game-over-exit-button'); await checkMenu();
  await openPicker(); await click('difficulty-classic'); await checkFreshRun();
  assert.ok(await evaluate('document.getElementById("graphics-remastered").checked'), 'Difficulty leaves graphics unchanged');
  await checkMusic('remastered.mp3');
  assert.equal(await evaluate('document.getElementById("health-label").textContent'), 'Lives');
  const fullLives = await api('scenario("grit")');
  assert.equal(fullLives.difficulty, 'classic');
  assert.equal(fullLives.oneUp, null);
  const lostLife = await api('hit()');
  assert.deepEqual([lostLife.grit, lostLife.gritReadyAt, lostLife.oneUp], [2, 0, null], 'Classic has no automatic refill or instant pickup');
  const pickup = await api('advance(15)');
  assert.equal(pickup.grit, 2, 'The empty life stays empty past the Modern recharge interval');
  await checkHud(2, 0);
  assert.ok(pickup.player.x < 9 && pickup.oneUp?.x > 23, '1UP appears across the pit from Bob');
  assert.equal(pickup.presentation.oneUpTexture, 'one-up:remastered');
  await screenshot('one-up');
  await escape();
  assert.ok(await evaluate('["art-button", "effects-button"].every(id => document.getElementById(id).offsetWidth > 0)'),
    'Classic difficulty from the normal menu keeps both visual settings');
  assert.equal(await evaluate('document.querySelectorAll("#pause-screen input[name=difficulty]").length'), 0);
  await click('art-button');
  const pausedPickup = await api('snapshot()');
  assert.equal(pausedPickup.difficulty, 'classic');
  assert.deepEqual(pausedPickup.oneUp, pickup.oneUp);
  assert.equal(pausedPickup.presentation.oneUpTexture, 'one-up:classic');
  assert.ok(!pausedPickup.presentation.music?.playing, 'Changing graphics while paused keeps music silent');
  await click('restart-button'); await checkFreshRun();
  await checkMusic('bgm.mp3');
  const restarted = await api('snapshot()');
  assert.deepEqual([restarted.difficulty, restarted.oneUp, restarted.presentation.oneUpTexture], ['classic', null, null]);
  await escape(); await click('exit-button'); await checkMenu();
  await click('how-button'); await checkBattlePlan();
  assert.equal(await evaluate('document.getElementById("how-to-play").innerText'), instructions, 'Both difficulties share the same guide');
  await click('back-button');
  await openPicker('classic'); await click('difficulty-modern'); await checkFreshRun();
  assert.equal((await api('snapshot()')).difficulty, 'modern');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: devURL + 'classic.html?source=test#play' });
  await wait('location.pathname.endsWith("/classic.html") && location.search === "?source=test" && document.getElementById("start-button")?.offsetWidth > 0');
  await checkMusic('menu-classic.mp3');
  await evaluate('document.fonts.ready');
  await screenshot('classic-start-narrow', 390, 844);
  await key('Enter', true); await key('Enter', false);
  await checkMusic('bgm.mp3');
  assert.equal((await api('snapshot()')).difficulty, 'classic');
  assert.equal(await evaluate('location.href'), devURL + 'classic.html?source=test#play');
  await depleteGrit();
  assert.equal(await evaluate('location.href'), devURL + 'classic.html?source=test#play', 'Game over keeps the Classic shortcut');
  await click('retry-button'); await checkFreshRun();
  assert.equal(await evaluate('location.href'), devURL + 'classic.html?source=test#play', 'Retry keeps the Classic shortcut');
  await escape();
  assert.ok(await evaluate('Array.from(document.querySelectorAll("#pause-screen .visual-setting")).every(row => !row.offsetWidth)'),
    'Retry keeps the compact pause menu');
  await escape();
  await depleteGrit();
  assert.equal(await evaluate('performance.getEntriesByType("resource").some(r => r.name.endsWith("/menu.mp3"))'), false,
    'The Classic shortcut skips the remixed title track until returning to the main menu');
  await click('game-over-exit-button');
  assert.equal(await evaluate('location.href'), devURL + '?source=test#play', 'Exit to menu removes only the Classic shortcut');
  await checkMenu();
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await openPicker('classic'); await click('difficulty-classic'); await checkFreshRun();
  await checkMusic('bgm.mp3');
  await escape();
  assert.ok(await evaluate('["art-button", "effects-button"].every(id => document.getElementById(id).offsetWidth > 0)'),
    'A new Classic run from the main menu restores both visual settings');
  await click('exit-button'); await checkMenu();
  assert.deepEqual(errors, [], 'No development browser exceptions');
  assert.deepEqual(failedRequests, [], 'No failed asset requests');

  const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
  // Hold scripts, then audio, so even a fast local load exercises both splash states.
  const scripts = Promise.withResolvers();
  let audio = Promise.withResolvers();
  // Serve only the project path so root-relative requests fail as they would on Pages.
  const projectPath = '/soldier-bob-remastered/';
  production = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (!pathname.startsWith(projectPath)) { res.writeHead(404).end(); return; }
      const base = path.join(root, 'dist');
      const file = path.resolve(base, pathname.slice(projectPath.length));
      if (file !== base && !file.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
      const full = file === base ? path.join(base, 'index.html') : file;
      if (full.endsWith('.js')) await scripts.promise;
      if (full.endsWith('.mp3')) await audio.promise;
      const data = await readFile(full); res.writeHead(200, { 'Content-Type': mime[path.extname(full)] || 'application/octet-stream' }); res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => production.listen(0, '127.0.0.1', resolve));
  const productionURL = `http://127.0.0.1:${production.address().port}${projectPath}`;
  // Read the raw HTML as a social crawler would, without running JavaScript.
  const pagesURL = 'https://kireki.github.io' + projectPath;
  for (const [page, image] of [['', 'share/remastered.png'], ['classic.html', 'assets/Visual/splash.png']]) {
    const html = await (await fetch(productionURL + page)).text();
    assert.ok(html.includes(`property="og:url" content="${pagesURL + page}"`));
    assert.ok(html.includes(`property="og:image" content="${pagesURL + image}"`));
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
    assert.match(html, /rel="icon"[^>]*href="\.\/favicon\.png"/);
    const png = await readFile(path.join(root, 'dist', image));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1280, 720]);
  }
  await send('Page.navigate', { url: productionURL }); await send('Page.bringToFront');
  await wait('document.getElementById("splash") && document.getElementById("field")?.inert');
  assert.equal(await evaluate('getComputedStyle(document.getElementById("field")).visibility'), 'hidden');
  assert.ok(await evaluate('document.getElementById("start-screen").hidden && !document.getElementById("loading").hidden'));
  const titleTop = 'document.querySelector("#splash .title").getBoundingClientRect().top';
  const initialTop = await evaluate(titleTop);
  assert.ok(await evaluate('getComputedStyle(document.querySelector("#splash .runner")).backgroundImage.includes("data:image/png")'));
  await screenshot('splash-initial');
  scripts.resolve();
  const loaded = 'Number(document.getElementById("load-bar")?.getAttribute("aria-valuenow"))';
  await wait(loaded + ' >= 70');
  await sleep(200);
  assert.ok(await evaluate(loaded + ' < 100 && document.getElementById("start-button").disabled'), 'The loader waits for the remaining audio');
  await screenshot('splash');
  audio.resolve();
  await wait('document.getElementById("start-button") && !document.getElementById("start-button").disabled');
  assert.ok(await evaluate('document.getElementById("loading").hidden && document.querySelector("#splash #start-screen").offsetWidth > 0'));
  assert.equal(await evaluate(titleTop), initialTop, 'The title stays put when the menu replaces the loader');
  await wait('["classic", "remastered"].every(mode => document.getElementById("preview-" + mode).naturalWidth > 0)');
  assert.ok(await evaluate('document.getElementById("field").inert && !!document.querySelector("#game canvas")'));
  assert.equal(await evaluate('typeof window.__soldierBob'), 'undefined', 'Development scenario controls excluded from production');
  await click('graphics-classic');
  await click('graphics-remastered');
  await click('how-button');
  await checkBattlePlan();
  await evaluate('document.fonts.ready');
  await screenshot('how-to-play-production');
  await click('back-button');
  await openPicker(); await click('difficulty-modern'); await sleep(300);
  assert.ok(await evaluate('document.getElementById("splash").hidden && !document.getElementById("field").inert'));
  await checkField(); await checkHud(3);
  await screenshot('production');
  await escape();
  assert.equal(await evaluate('document.getElementById("art-button").textContent'), 'Remastered');
  await click('art-button'); assert.equal(await evaluate('document.getElementById("art-button").textContent'), 'Classic');
  await click('effects-button'); assert.equal(await evaluate('document.getElementById("effects-button").getAttribute("aria-pressed")'), 'true');
  await click('exit-button');
  assert.ok(await evaluate('document.getElementById("graphics-classic").checked && document.getElementById("start-button").offsetWidth > 0'), 'Pause graphics selection carries back to the main menu');
  const hasClassicSplash = 'performance.getEntriesByType("resource").some(r => r.name.endsWith("/Visual/splash.png"))';
  assert.equal(await evaluate(hasClassicSplash), false, 'Normal launch does not fetch the original splash');
  // Hold back audio so we can inspect the Classic loader before Start appears.
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  audio = Promise.withResolvers();
  await send('Page.navigate', { url: productionURL + 'classic.html' });
  await wait('location.pathname.endsWith("/classic.html") && document.documentElement.classList.contains("classic-loading") && document.querySelector("#loading")?.offsetWidth > 0');
  await wait(hasClassicSplash + ' && ' + loaded + ' >= 70');
  assert.ok(await evaluate('document.getElementById("start-screen").hidden && document.getElementById("field").inert'));
  await screenshot('classic-loader');
  audio.resolve();
  await wait('document.getElementById("start-button").offsetWidth > 0');
  assert.ok(await evaluate('document.getElementById("loading").hidden && document.getElementById("field").inert'));
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#splash button, #splash input")).filter(el => el.offsetWidth).map(el => el.id)'),
    ['start-button'], 'The Classic splash offers only Start');
  await evaluate('document.fonts.ready');
  await screenshot('classic-start');
  await click('start-button');
  await wait('document.getElementById("splash").hidden && !document.getElementById("field").inert');
  await checkField(); await checkHud(3);
  assert.equal(await evaluate('document.getElementById("health-label").textContent'), 'Lives');
  await escape();
  assert.equal(await evaluate('document.getElementById("art-button").textContent'), 'Classic');
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#pause-screen button")).filter(b => b.offsetWidth).map(b => b.id)'),
    ['resume-button', 'restart-button', 'exit-button', 'sound-button'], 'Direct Classic launch keeps only sound and run actions');
  assert.ok(await evaluate('Array.from(document.querySelectorAll("#pause-screen .visual-setting")).every(row => !row.offsetWidth)'));
  await screenshot('classic-pause');
  assert.equal(await evaluate('location.href'), productionURL + 'classic.html', 'Pausing keeps the Classic shortcut');
  await click('sound-button');
  assert.equal(await evaluate('document.getElementById("sound-button").textContent'), 'Off');
  await click('exit-button');
  await wait('document.getElementById("start-button").offsetWidth > 0 && !document.documentElement.classList.contains("classic-loading")');
  assert.equal(await evaluate('location.href'), productionURL, 'Exiting to the menu clears the Classic shortcut');
  assert.equal(await evaluate(`document.querySelector('meta[property="og:url"]').content`), pagesURL);
  assert.ok(await evaluate('document.getElementById("graphics-classic").checked'));
  await wait('performance.getEntriesByType("resource").some(r => r.name.endsWith("/menu.mp3"))');
  await openPicker('classic'); await click('difficulty-modern'); await escape();
  assert.ok(await evaluate('["art-button", "effects-button"].every(id => document.getElementById(id).offsetWidth > 0)'),
    'Leaving the shortcut via pause restores the full pause menu');
  assert.equal(await evaluate('document.getElementById("sound-button").textContent'), 'Off', 'Leaving the shortcut preserves mute');
  await click('exit-button');
  await send('Network.setCacheDisabled', { cacheDisabled: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Page.navigate', { url: productionURL });
  await wait('document.getElementById("start-button") && !document.getElementById("start-button").disabled');
  assert.equal(await evaluate('document.getElementById("effects-button").getAttribute("aria-pressed")'), 'true', 'System reduced motion initializes effects preference');
  // The reference is part of the production build and uses the runtime artwork.
  await send('Page.navigate', { url: productionURL + 'art-review.html' });
  await wait('document.body.dataset.ready === "true"'); await evaluate('document.fonts.ready');
  assert.equal(await evaluate('document.querySelectorAll("#actors .actor").length'), 5);
  assert.equal(await evaluate('document.querySelectorAll("#native canvas").length'), 4);
  assert.equal(await evaluate('document.querySelectorAll("#bob-cycle canvas").length'), 7);
  for (const [name, count] of [['troop', 6], ['plane', 8], ['rocket', 4], ['turret', 6]]) {
    const unique = await evaluate(`new Set(Array.from(document.querySelectorAll("#${name}-cycle canvas"), c => c.toDataURL())).size`);
    assert.equal(unique, count, 'Distinct poses in ' + name + ' cycle');
  }
  await screenshot('art-reference');
  const blasts = 'Array.from(document.querySelectorAll(".blasts canvas"), c => c.toDataURL())';
  const stills = await evaluate(blasts);
  assert.equal(stills.length, 2);
  await evaluate('document.getElementById("replay-blast").click()');
  await wait(`${blasts}.every((data, i) => data !== ${JSON.stringify(stills)}[i])`);
  const bobCanvas = 'document.querySelector("#actors .actor .cell:last-child canvas")';
  const enlargedBob = 'document.querySelector("#native figure:last-child canvas")';
  const previews = 'Array.from(document.querySelectorAll("#actors .actor .cell:last-child canvas"), c => c.toDataURL())';
  const resting = await evaluate(previews);
  const restingBob = await evaluate(enlargedBob + '.toDataURL()');
  await evaluate('document.getElementById("animate").click()');
  const changed = new Set();
  for (let i = 0; i < 30 && changed.size < 5; i++) {
    await sleep(50);
    (await evaluate(previews)).forEach((data, j) => { if (data !== resting[j]) changed.add(j); });
  }
  assert.equal(changed.size, 5, 'All five actor previews animate');
  await wait(`${enlargedBob}.toDataURL() !== "${restingBob}"`);
  assert.ok(await evaluate(`${enlargedBob}.toDataURL() === ${bobCanvas}.toDataURL()`), 'Enlarged Bob matches gameplay preview');
  assert.deepEqual(errors, [], 'No production browser exceptions');
  assert.deepEqual(failedRequests, [], 'No failed production asset requests');

  // Mobile controls are UA-specific. A narrow desktop window above still uses the keyboard.
  await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36' });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  const rotate = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
  const touch = (type, ...touchPoints) => send('Input.dispatchTouchEvent', { type, touchPoints });
  const promptOpen = 'document.querySelector("#landscape-prompt")?.open';
  await rotate(390, 844);
  await send('Page.navigate', { url: devURL });
  await wait('document.querySelector("#loading")?.offsetWidth > 0');
  assert.ok(!await evaluate(promptOpen), 'The landscape prompt waits for loading');
  await wait(promptOpen);
  assert.ok(await evaluate('document.querySelector("#loading").hidden'));
  await screenshot('mobile-portrait', 390, 844);
  await escape();
  assert.ok(await evaluate(promptOpen), 'Escape cannot dismiss the orientation requirement');
  await rotate(844, 390);
  await wait('!' + promptOpen);
  await click('how-button');
  assert.ok(await evaluate('document.querySelector("#touch-help").offsetWidth && !document.querySelector("#keyboard-help").offsetWidth'));
  await click('back-button');
  await click('start-button'); await click('difficulty-modern');
  await wait('document.querySelector("#touch-controls")?.offsetWidth > 0');
  await api('scenario("movement")'); await api('advance(0.5)'); await api('live()');
  await screenshot('mobile-controls', 844, 390);
  // Hit outside the painted faces, then jump without releasing the direction.
  const rightFinger = { id: 1, x: 690, y: 170 };
  await touch('touchStart', rightFinger);
  await wait('window.__soldierBob.snapshot().player.vx > 1');
  await touch('touchStart', rightFinger, { id: 2, x: 422, y: 302 });
  await wait('window.__soldierBob.snapshot().player.vy > 0');
  await touch('touchCancel');
  assert.equal(await evaluate('document.querySelectorAll("#touch-controls [aria-pressed=true]").length'), 0);
  await touch('touchStart', { id: 3, x: 150, y: 195 });
  await wait('window.__soldierBob.snapshot().player.vx < 0');
  await rotate(390, 844);
  await wait(promptOpen);
  await touch('touchEnd');
  assert.ok((await api('snapshot()')).paused);
  await rotate(844, 390);
  await wait('!' + promptOpen);
  await click('resume-button');
  assert.equal(await evaluate('document.querySelectorAll("#touch-controls [aria-pressed=true]").length'), 0);
  await click('touch-pause');
  assert.ok((await api('snapshot()')).paused);
  assert.deepEqual(errors, [], 'No mobile browser exceptions');
  assert.deepEqual(failedRequests, [], 'No failed mobile asset requests');
  console.log(JSON.stringify({ result: 'pass', browser: browserVersion.product, checks: ['shared favicon and social cards', 'mobile orientation and pause', 'multitouch movement and jump', 'splash and main menu', 'menu music and graphics-based level music', 'battle plan sprites in both graphics modes', 'how to play and keyboard navigation', 'independent difficulty and graphics', 'Classic lives and 1UP artwork', 'classic loader and direct start', 'keyboard movement', 'jump', 'pause settings and exit', 'score and Grit HUD', 'sequential Grit recovery and pause', 'zero Grit, game over, retry and exit', 'blur and held-input reset', 'deflection and plane destruction', 'stomp', 'body damage', 'restart', 'natural spawning', 'art comparison preserves state and bounds', 'return sparks and expiry', 'reduced effects', 'restart effect cleanup', 'presentation pause', 'production load', 'production debug exclusion', 'production reference and animation'], snapshots: { returned, stomped, hit }, screenshots: output }, null, 2));
  await request('Browser.close').catch(() => {});
} finally {
  socket?.close();
  if (production) await new Promise(resolve => production.close(resolve));
  if (chrome.exitCode === null) { const exited = new Promise(resolve => chrome.once('exit', resolve)); chrome.kill('SIGTERM'); await exited; }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
