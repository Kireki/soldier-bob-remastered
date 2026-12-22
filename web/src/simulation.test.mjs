import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Simulation, FixedClock, MAX_GRIT, GRIT_RECOVERY_SECONDS, STEP, boxPolygon, reflect } from './simulation.ts';
const config = JSON.parse(readFileSync(new URL('./game-data.json', import.meta.url))).config;
function fresh(difficulty, seed) { const s = new Simulation(config, seed, difficulty); s.spawning = false; s.enemies = []; return s; }
function advance(s, seconds, move = 0, jump = false) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) { s.step(STEP, { move, jump: jump && i === 0 }); s.drainEvents(); }
}
function settled(difficulty) { const s = fresh(difficulty); advance(s, 0.5); assert.equal(s.player.grounded, true); return s; }

test('running and coasting follow the saved Unity force, axis and drag settings', () => {
  const s = settled();
  // Extend the starting bank to measure sustained speed without reaching the gap.
  s.config = { ...config, terrain: [{ id: 1, name: 'track', kind: 'ground', points: [
    { x: -100, y: -10 }, { x: 100, y: -10 }, { x: 100, y: -7.202 }, { x: -100, y: -7.202 },
  ] }] };
  // Independent 50 Hz reference: axis changes by 3 / 50 each tick, force
  // adds axis * 500 / 10 / 50, then drag removes 2 / 50 of the velocity.
  let axis = 0, speed = 0;
  for (let tenth = 1; tenth <= 40; tenth++) {
    const move = tenth <= 30 ? 1 : 0;
    for (let tick = 0; tick < 5; tick++) {
      axis = move ? Math.min(1, axis + 0.06) : Math.max(0, axis - 0.06);
      speed = (speed + axis) * 0.96;
    }
    advance(s, 0.1, move);
    assert.ok(Math.abs(s.player.vx - speed) < 0.3, `at ${tenth / 10}s: expected ~${speed}, got ${s.player.vx}`);
  }
  assert.equal(s.hits, 0);
});
test('reversing snaps the input axis while Bob keeps his momentum', () => {
  const s = settled();
  advance(s, 0.4, 1);
  const before = s.player.vx;
  advance(s, 0.1, -1);
  assert.equal(s.player.facing, -1);
  assert.ok(s.player.vx > 0 && s.player.vx < before * 0.8);
  advance(s, 0.3, -1);
  assert.ok(s.player.vx < 0);
});
test('restart and respawn clear any residual steering', () => {
  const s = settled();
  advance(s, 0.3, 1);
  s.hitPlayer(); advance(s, 0.6);
  assert.equal(s.player.x, config.playerStart.x);
  advance(s, 0.3, -1);
  s.reset(); advance(s, 0.5);
  assert.equal(s.player.x, config.playerStart.x);
});
test('a standing jump matches the damped 50 Hz arc and keeps horizontal air control', () => {
  const s = settled(), running = settled();
  const floor = s.player.y;
  let height = 0, apex = 0, ticks = 0;
  do {
    advance(s, STEP, 0, ticks === 0);
    ticks++;
    if (s.player.y - floor > height) { height = s.player.y - floor; apex = ticks * STEP; }
  } while (!s.player.grounded && ticks * STEP < 2);
  assert.ok(Math.abs(height - 4.65) < 0.05, `jump height ${height}`);
  assert.ok(Math.abs(apex - 0.48) < 0.02);
  assert.ok(Math.abs(ticks * STEP - 1.18) < 0.025);
  advance(s, 0.4, 1, true); advance(running, 0.4, 1);
  assert.equal(s.player.grounded, false);
  assert.equal(s.player.vx, running.player.vx);
});

test('a jump emits one landing, but spawning and respawning are silent', () => {
  const s = fresh();
  function eventsAfter(seconds, jump = false) {
    for (let i = 0; i < Math.round(seconds / STEP); i++) s.step(STEP, { move: 0, jump: jump && i === 0 });
    return s.drainEvents().map(event => event.type);
  }
  assert.deepEqual(eventsAfter(0.5), []);
  assert.deepEqual(eventsAfter(1.5, true), ['jump', 'land']);
  s.hitPlayer();
  assert.deepEqual(eventsAfter(1), ['hit']);
  assert.deepEqual(eventsAfter(1.5, true), ['jump', 'land']);
  s.reset(); s.enemies = []; s.spawning = false;
  assert.deepEqual(eventsAfter(0.5), []);
});

test('original banks support Bob and the gap permits a fall', () => {
  const s = settled(); assert.ok(Math.abs(s.player.y + 6.402) < 0.02);
  s.player.x = 15; advance(s, 0.7); assert.equal(s.hits, 1);
  advance(s, 0.5); assert.ok(s.player.protectedUntil > s.time); assert.ok(Math.abs(s.player.x - config.playerStart.x) < 0.01);
});
test('a running jump from either bank crosses the captured shore gap', () => {
  for (const move of [1, -1]) {
    const s = settled();
    if (move === -1) s.player.x = 27;
    advance(s, 0.5, move);
    assert.ok(s.player.grounded);
    advance(s, 1.25, move, true);
    assert.ok(move === 1 ? s.player.x > 23 : s.player.x < 8);
    assert.equal(s.hits, 0); assert.equal(s.player.grounded, true);
  }
});
test('side-wall contact cannot grant a jump', () => {
  const s = fresh(); Object.assign(s.player, { x: -7.4, y: -2, vx: -14 });
  advance(s, 0.08, -1); assert.equal(s.player.grounded, false);
  advance(s, STEP, -1, true); assert.ok(s.player.vy < 0);
});
test('jump buffer activates after landing', () => {
  const s = fresh(); Object.assign(s.player, { y: -5.3, vy: -10 });
  advance(s, 0.06); advance(s, 0.1, 0, true); assert.ok(s.player.vy > 0);
});
test('edge allowance expires rather than allowing repeated air jumps', () => {
  const s = settled(); s.player.x = 11;
  advance(s, 0.05); advance(s, STEP, 0, true); assert.ok(s.player.vy > 0);
  advance(s, 0.2); const before = s.player.vy;
  advance(s, STEP, 0, true); assert.ok(s.player.vy < before);
  const late = settled(); late.player.x = 11; advance(late, 0.15); advance(late, STEP, 0, true); assert.ok(late.player.vy < 0);
});
test('convex terrain handles reversed winding and bodies inside it', () => {
  const polygon = [{ x: -2, y: -2 }, { x: 2, y: -2 }, { x: 2, y: 0 }, { x: -2, y: 0 }];
  const body = { x: 0, y: 0.4, halfX: 0.5, halfY: 0.5 };
  assert.deepEqual(boxPolygon(body, polygon), boxPolygon(body, [...polygon].reverse()));
  assert.equal(boxPolygon(body, polygon).normal.y, 1);
  assert.ok(boxPolygon({ ...body, y: -0.2 }, polygon).depth >= 0.69);
});
test('helmet return destroys a plane and awards each score once', () => {
  for (const mode of ['classic', 'modern']) {
    const s = settled(mode); s.addPlane(s.player.x, 8, 0); s.addRocket(s.player.x, 1, 0, -18);
    advance(s, 2); assert.equal(s.returns, 1); assert.equal(s.destroyedPlanes, 1); assert.equal(s.score, 900); assert.equal(s.hits, 0);
  }
});
test('the same rocket can only earn its return bonus once', () => {
  const s = settled(); const rocket = s.addRocket(s.player.x, s.player.y + 3.3, 0, -12);
  for (let i = 0; i < 4; i++) {
    Object.assign(rocket, { x: s.player.x, y: s.player.y + 3.3, vx: 0, vy: -12 }); advance(s, 0.075);
    assert.ok(rocket.vy > 0);
  }
  assert.equal(s.score, 100); assert.equal(s.returns, 1); assert.equal(s.hits, 0);
});
test('side body impact damages Bob rather than counting a return', () => {
  const s = settled(); s.addRocket(s.player.x - 3, s.player.y - 0.4, 18, 0);
  advance(s, 0.2); assert.equal(s.hits, 1); assert.equal(s.returns, 0); assert.equal(s.score, 0);
  assert.equal(s.hitPlayer(), false);
});
test('Modern waits for the red nose to touch Bob and ignores the trailing rocket body', () => {
  for (const mode of ['modern', 'classic']) {
    const s = settled(mode);
    s.addRocket(s.player.x - 2.6, s.player.y - 0.4, 18, 0);
    advance(s, STEP);
    assert.equal(s.hits, mode === 'modern' ? 0 : 1);
    advance(s, 0.1);
    assert.equal(s.hits, 1);
  }
  const s = settled('modern');
  s.addRocket(s.player.x, s.player.y - 0.4, 18, 0);
  advance(s, 0.1);
  assert.equal(s.hits, 0);
});
test('a nearby rocket explosion clears troops but hurts Bob only in Classic', () => {
  for (const mode of ['modern', 'classic']) {
    const s = settled(mode);
    const troop = s.addEnemy(s.player.x + 2.5, -6.75);
    s.addRocket(s.player.x + 1.4, s.player.y + 2.5, 0, -12);
    advance(s, 0.3);
    assert.equal(s.rockets.length, 0); assert.equal(troop.alive, false);
    assert.equal(s.hits, mode === 'modern' ? 0 : 1);
  }
});
test('downward stomp takes priority over overlapping enemy body damage', () => {
  const s = fresh(); Object.assign(s.player, { y: -3, vy: -10 }); s.addEnemy(s.player.x + 0.1, -6.75);
  advance(s, 0.4); assert.equal(s.stomps, 1); assert.equal(s.score, 50); assert.equal(s.hits, 0); assert.ok(s.player.vy > 0);
  advance(s, 1); assert.equal(s.score, 50);
});
test('enemy side contact costs one Grit', () => {
  const s = settled(); s.addEnemy(s.player.x + 0.9, -6.75); advance(s, STEP);
  assert.equal(s.stomps, 0); assert.equal(s.hits, 1); assert.equal(s.grit, 2);
});
test('Classic offers one delayed 1UP on the opposite bank at ground level and cannot regenerate passively', () => {
  const s = fresh('classic', 0);
  advance(s, 15);
  assert.equal(s.oneUp, null); assert.equal(s.oneUpReadyAt, 0);
  assert.ok(s.hitPlayer());
  assert.equal(s.gritReadyAt, 0); assert.equal(s.grit, 2);
  assert.ok(s.oneUpReadyAt >= s.time + 8 && s.oneUpReadyAt <= s.time + 14);
  advance(s, 7.9);
  assert.equal(s.oneUp, null);
  advance(s, 6.2);
  const item = s.oneUp;
  assert.ok(item.x > 24 && item.x < 38);
  assert.ok(Math.abs(item.y + 6.302) < 0.01);
  assert.ok(s.hitPlayer());
  advance(s, 20);
  assert.equal(s.grit, 1); assert.equal(s.oneUp, item);
  assert.ok(item.age >= 20); assert.equal(s.oneUpReadyAt, 0);
  s.player.x = item.x;
  s.step(STEP, { move: 0, jump: false });
  assert.deepEqual(s.drainEvents(), [{ type: 'one-up', x: item.x, y: item.y }]);
  s.step(STEP, { move: 0, jump: false });
  assert.deepEqual(s.drainEvents(), []);
  assert.equal(s.grit, 2); assert.equal(s.oneUp, null);
  assert.ok(s.oneUpReadyAt >= s.time + 8 && s.oneUpReadyAt <= s.time + 14);
  advance(s, 14.1);
  assert.ok(s.oneUp.x > -8 && s.oneUp.x < 8);
  assert.ok(Math.abs(s.oneUp.y + 6.302) < 0.01);
  s.player.x = s.oneUp.x;
  advance(s, STEP);
  assert.equal(s.grit, MAX_GRIT); assert.equal(s.oneUp, null);
  advance(s, 15);
  assert.equal(s.oneUp, null); assert.equal(s.oneUpReadyAt, 0);
});
test('a last life shortens the pending delay without postponing an imminent 1UP', () => {
  for (const imminent of [true, false]) {
    const s = fresh('classic');
    s.hitPlayer();
    const original = s.oneUpReadyAt;
    advance(s, imminent ? original - 1 : 2.5);
    assert.ok(s.hitPlayer());
    if (imminent) assert.equal(s.oneUpReadyAt, original);
    else {
      assert.ok(s.oneUpReadyAt >= s.time + 3 && s.oneUpReadyAt <= s.time + 6);
      assert.ok(s.oneUpReadyAt < original);
    }
    advance(s, 6.1);
    assert.ok(s.oneUp); assert.ok(s.hitPlayer());
    assert.ok(s.gameOver); assert.equal(s.oneUp, null); assert.equal(s.oneUpReadyAt, 0);
    s.reset();
    assert.equal(s.difficulty, 'classic'); assert.equal(s.grit, 3);
  }
});
test('difficulty changes clear pending timers and pickups, with Modern as the default', () => {
  const s = fresh();
  assert.equal(s.difficulty, 'modern');
  s.hitPlayer();
  assert.equal(s.oneUpReadyAt, 0); assert.equal(s.gritReadyAt, 10);
  s.reset('classic'); s.spawning = false; s.enemies = [];
  assert.equal(s.gritReadyAt, 0);
  s.hitPlayer(); advance(s, 15);
  assert.ok(s.oneUp);
  s.reset('modern');
  assert.equal(s.oneUp, null); assert.equal(s.oneUpReadyAt, 0);
  assert.equal(s.grit, 3); assert.equal(s.gritReadyAt, 0);
});
test('seeded pickup positions and times vary independently of plane directions', () => {
  function run(pickupSeed) {
    const s = fresh('classic', 12345);
    s.reset('classic', pickupSeed); s.spawning = false; s.enemies = [];
    s.hitPlayer();
    const delay = s.oneUpReadyAt;
    advance(s, 15);
    const x = s.oneUp.x;
    s.spawning = true;
    advance(s, STEP * 3);
    return { delay, x, directions: s.planes.map(p => p.facing) };
  }
  const a = run(12345), b = run(98765);
  assert.deepEqual(a, run(12345));
  assert.notEqual(a.x, b.x); assert.notEqual(a.delay, b.delay);
  assert.equal(a.directions.length, 3); assert.deepEqual(a.directions, b.directions);
});
test('Grit recharges one point at a time without restarting the timer on damage', () => {
  const s = fresh();
  assert.equal(MAX_GRIT, 3); assert.equal(GRIT_RECOVERY_SECONDS, 10);
  assert.equal(s.grit, MAX_GRIT); assert.equal(s.gritReadyAt, 0);
  assert.ok(s.hitPlayer());
  assert.equal(s.gritReadyAt, 10);
  advance(s, 3);
  assert.ok(s.hitPlayer());
  assert.equal(s.gritReadyAt, 10);
  advance(s, 7 - STEP);
  assert.equal(s.grit, 1);
  advance(s, STEP);
  assert.equal(s.grit, 2); assert.equal(s.gritReadyAt, 20);
  advance(s, 10 - STEP);
  assert.equal(s.grit, 2);
  advance(s, STEP);
  assert.equal(s.grit, MAX_GRIT); assert.equal(s.gritReadyAt, 0);
  advance(s, 3);
  assert.ok(s.hitPlayer());
  assert.equal(s.gritReadyAt, s.time + 10, 'full Grit banks no extra recovery time');
  s.reset();
  assert.equal(s.grit, MAX_GRIT); assert.equal(s.gritReadyAt, 0);
});
test('Grit returns before a new hit on the exact recovery tick', () => {
  const s = fresh();
  assert.ok(s.hitPlayer()); advance(s, 3); assert.ok(s.hitPlayer());
  advance(s, 7 - STEP);
  assert.equal(s.grit, 1);
  Object.assign(s.player, { x: 15, y: -11 });
  advance(s, STEP);
  assert.equal(s.hits, 3); assert.equal(s.grit, 1); assert.equal(s.gameOver, false);
  assert.ok(s.player.respawnAt > s.time);
  assert.equal(s.gritReadyAt, 20);
  advance(s, 10);
  assert.equal(s.grit, 2); assert.equal(s.gritReadyAt, 30);
  assert.ok(s.hitPlayer());
  assert.equal(s.hits, 4); assert.equal(s.grit, 1); assert.equal(s.gameOver, false);
  assert.equal(s.gritReadyAt, 30);
});
test('running out of Grit stops recovery and freezes the run until reset', () => {
  const s = settled();
  const firstDue = s.time + GRIT_RECOVERY_SECONDS;
  for (const grit of [2, 1]) {
    assert.ok(s.hitPlayer());
    assert.equal(s.player.respawnAt, s.time + 0.4);
    assert.equal(s.hitPlayer(), false, 'already respawning');
    advance(s, 0.45);
    assert.equal(s.player.respawnAt, 0);
    assert.ok(s.player.protectedUntil > s.time + 1.9);
    assert.equal(s.hitPlayer(), false, 'protected on respawn');
    assert.equal(s.grit, grit);
    assert.equal(s.gritReadyAt, firstDue);
    assert.equal(s.gameOver, false);
    advance(s, 2);
  }
  const plane = s.addPlane(4, 8);
  s.score = 450;
  assert.ok(s.hitPlayer());
  assert.equal(s.grit, 0); assert.equal(s.gameOver, true);
  assert.equal(s.gritReadyAt, 0);
  assert.equal(s.player.respawnAt, 0);
  assert.deepEqual(s.drainEvents().map(event => event.type), ['hit']);
  const finalTime = s.time;
  s.spawning = true;
  assert.equal(s.hitPlayer(), false);
  assert.equal(s.destroyPlane(plane), false);
  advance(s, 10, 1, true);
  assert.equal(s.grit, 0); assert.equal(s.gameOver, true);
  assert.equal(s.time, finalTime); assert.equal(s.score, 450);
  assert.equal(plane.age, 0); assert.equal(s.planes.length, 1);
  assert.equal(s.rockets.length, 0); assert.equal(s.enemies.length, 0);
  assert.equal(s.hits, 3);
  s.reset();
  assert.equal(s.grit, MAX_GRIT); assert.equal(s.gameOver, false);
  assert.equal(s.gritReadyAt, 0); assert.equal(s.hits, 0);
  assert.equal(s.score, 0); assert.equal(s.time, 0);
  assert.equal(s.player.protectedUntil, 0); assert.equal(s.player.respawnAt, 0);
  advance(s, STEP); assert.equal(s.time, STEP);
});
test('the pit, a troop and a rocket can each deplete Grit before a shot scores', () => {
  for (const hazard of ['pit', 'troop', 'rocket']) {
    const s = settled();
    for (let i = 0; i < 2; i++) { assert.ok(s.hitPlayer()); advance(s, 2.5); }
    if (hazard === 'pit') Object.assign(s.player, { x: 15, y: -11 });
    if (hazard === 'troop') s.addEnemy(s.player.x + 0.9, -6.75);
    if (hazard === 'rocket') s.addRocket(s.player.x - 2.2, s.player.y - 0.4, 18, 0);
    const plane = s.addPlane(8, 8, 0);
    const { x, y } = s.planeBox(plane);
    s.artillery.push({ id: 1000, x, y, vx: 0, vy: 25, age: 0, alive: true, facing: 1 });
    s.step(STEP, { move: 0, jump: false });
    assert.ok(s.gameOver, hazard);
    assert.equal(s.grit, 0); assert.equal(s.score, 0);
    assert.equal(plane.health, 3);
    assert.equal(s.drainEvents().filter(e => e.type === 'hit').length, 1);
  }
});
test('destroyed aircraft cannot score or spawn again', () => {
  const s = fresh(); s.spawning = true; const p = s.addPlane(0, 12, 1);
  assert.equal(s.destroyPlane(p), true); assert.equal(s.destroyPlane(p), false);
  assert.deepEqual(s.drainEvents(), [{ type: 'plane-destroyed', id: p.id, x: 0, y: 12, facing: 1 }]);
  advance(s, 1.5); assert.equal(s.score, 800); assert.equal(s.rockets.length, 0); assert.equal(s.enemies.length, 0);
});
test('artillery damages the struck plane, once per shot, through three health', () => {
  const s = settled('classic'); const struck = s.addPlane(8, 8, 0); const other = s.addPlane(0, 14, 0);
  for (let i = 0; i < 3; i++) {
    s.artillery.push({ id: 1000 + i, x: 0, y: 6, vx: 0, vy: 25, age: 0, alive: true, facing: 1 }); advance(s, 0.1);
    assert.equal(other.health, 3);
  }
  assert.equal(struck.health, 0); assert.equal(s.destroyedPlanes, 1); assert.equal(s.score, 1100);
});
test('Modern permits one plane at a time while Classic keeps the five-second schedule', () => {
  for (const mode of ['modern', 'classic']) {
    const s = fresh(mode); s.spawning = true; s.player.respawnAt = Infinity;
    advance(s, 2.1);
    const first = s.planes[0]; first.nextRocket = Infinity;
    advance(s, 4.8);
    assert.equal(s.planes.length, 1);
    advance(s, 0.2);
    assert.equal(s.planes.length, mode === 'modern' ? 1 : 2);
    s.destroyPlane(first);
    advance(s, STEP);
    assert.equal(s.planes.length, 1); assert.notEqual(s.planes[0].id, first.id);
  }
});
test('aircraft wait for a safe drop while keeping the rocket schedule', () => {
  const s = fresh(); s.spawning = true;
  advance(s, 1.9); assert.equal(s.planes.length, 0);
  advance(s, 0.12); assert.equal(s.planes.length, 1);
  advance(s, 1); assert.equal(s.enemies.length, 0, 'First drop would be over the outer wall');
  advance(s, 0.95); assert.equal(s.rockets.length, 0);
  advance(s, 0.05); assert.equal(s.rockets.length, 1);
});
test('each complete pass releases a troop onto each bank without clipping a turret', () => {
  for (const facing of [-1, 1]) {
    const s = fresh(), spawn = facing > 0 ? config.leftSpawn : config.rightSpawn;
    s.spawning = true; s.player.respawnAt = Infinity;
    const plane = s.addPlane(spawn.x, spawn.y, facing);
    plane.nextRocket = Infinity;
    const drops = [], landed = new Set();
    const turrets = config.terrain.filter(p => p.kind === 'turret');
    for (let tick = 0; tick < 16 / STEP; tick++) {
      // Isolate this flight from subsequent planes and player combat.
      s.planes = s.planes.filter(p => p === plane);
      advance(s, STEP);
      for (const e of s.enemies) {
        if (e.age === 0) {
          assert.ok(Math.abs(e.x - plane.x - facing * 2.8377) < 1e-6);
          drops.push(e.x < 15 ? 'left' : 'right');
        } else if (!landed.has(e.id)) {
          const box = { ...e, halfX: 0.55, halfY: 0.45 };
          for (const part of turrets) assert.equal(boxPolygon(box, part.points), null);
          if (e.vy === 0) {
            assert.ok(Math.abs(e.y + 6.752) < 0.001, 'First support is flat ground');
            landed.add(e.id);
          }
        }
      }
    }
    assert.deepEqual(drops, facing > 0 ? ['left', 'right'] : ['right', 'left']);
    assert.equal(landed.size, 2);
    assert.equal(s.enemies.length, 2);
  }
});
test('troops can walk off both lips of either turret without a single reversal', () => {
  for (const turret of config.turrets) for (const facing of [-1, 1]) {
    const s = fresh(); s.player.respawnAt = Infinity;
    const e = s.addEnemy(turret.x, 1);
    e.facing = facing;
    let stoodOnTop = false;
    for (let tick = 0; tick < 1.8 / STEP; tick++) {
      advance(s, STEP);
      if (e.vy === 0 && e.y > -1) stoodOnTop = true;
      assert.equal(e.facing, facing);
      assert.equal(e.vx, facing * 2);
    }
    assert.ok(stoodOnTop);
    assert.ok(Math.abs(e.y + 6.752) < 0.001);
    assert.equal(s.score, 0);
  }
});
test('full banks skip reinforcements independently and refill after a troop is lost', () => {
  const s = fresh('classic'); s.spawning = true; s.player.respawnAt = Infinity;
  const run = seconds => {
    for (let tick = 0; tick < seconds / STEP; tick++) {
      advance(s, STEP);
      s.rockets = []; // Let every plane complete its flight.
      assert.ok(s.enemies.length <= 8);
    }
  };
  const counts = () => [s.enemies.filter(e => e.x < 15).length, s.enemies.filter(e => e.x > 15).length];
  run(35);
  assert.deepEqual(counts(), [4, 4]);
  s.enemies.find(e => e.x < 15).alive = false;
  run(15);
  assert.deepEqual(counts(), [4, 4]);
});
test('troops turn before both curved shores and keep patrolling between the pit and walls', () => {
  const s = fresh(); s.player.respawnAt = Infinity;
  const left = s.addEnemy(7, -6.75), right = s.addEnemy(24, -6.75);
  left.facing = 1;
  const turns = [[], []];
  for (let tick = 0; tick < 18 / STEP; tick++) {
    const previous = [left.facing, right.facing];
    advance(s, STEP);
    for (const [i, e] of [left, right].entries()) {
      if (previous[i] !== e.facing) turns[i].push(e.x);
      assert.ok(Math.abs(e.y + 6.752) < 0.001);
    }
  }
  assert.equal(s.enemies.length, 2);
  assert.equal(turns[0].length, 3); assert.equal(turns[1].length, 3);
  for (const i of [0, 2]) {
    assert.ok(turns[0][i] > 8.2 && turns[0][i] < 8.5);
    assert.ok(turns[1][i] > 23.2 && turns[1][i] < 23.5);
  }
});
test('aircraft rockets scale velocity with launch distance and never retarget', () => {
  for (const [x, facing] of [[-2, 1], [38, -1]]) {
    const s = settled();
    s.spawning = true;
    const plane = s.addPlane(x, config.leftSpawn.y, facing);
    plane.nextRocket = STEP;
    advance(s, STEP);
    const rocket = s.rockets[0];
    const dx = s.player.x - (plane.x + facing * 2.8377);
    const dy = s.player.y - 2 - (plane.y - 2.2107);
    // seekPlayer.js applies force once, over the original 20 ms physics tick.
    const scale = 6.97 * 5 * 0.02 / 0.9;
    assert.ok(Math.abs(rocket.vx - dx * scale) < 1e-8);
    assert.ok(Math.abs(rocket.vy - dy * scale) < 1e-8);
    const { vx, vy } = rocket;
    advance(s, 0.3, 1, true);
    assert.ok(rocket.alive);
    assert.deepEqual([rocket.vx, rocket.vy], [vx, vy]);
  }
});
test('dropped troops fall at the Unity step speed and keep walking on landing', () => {
  const s = settled();
  s.spawning = true;
  const plane = s.addPlane(31, config.rightSpawn.y, -1);
  plane.nextEnemy = STEP;
  advance(s, STEP);
  const troop = s.enemies[0], start = troop.y;
  advance(s, STEP);
  assert.ok(Math.abs(troop.vy + 11.772) < 1e-8);
  advance(s, 1 - STEP);
  assert.ok(Math.abs(troop.y - (start - 11.772)) < 1e-8);
  advance(s, 0.5);
  assert.equal(troop.vy, 0);
  assert.ok(Math.abs(troop.y + 6.752) < 0.001);
  const landedX = troop.x;
  advance(s, 0.1);
  assert.ok(Math.abs(troop.x - (landedX - 0.2)) < 1e-8);
});
test('fixed clock produces identical simulation at 30 and 120 rendering fps', () => {
  const run = fps => {
    const s = fresh(); const clock = new FixedClock(); let step = 0;
    for (let frame = 0; frame < fps * 2; frame++) clock.advance(1 / fps, () => { s.step(STEP, { move: 1, jump: step++ === 30 }); s.drainEvents(); });
    return { player: s.player, score: s.score, time: s.time };
  };
  assert.deepEqual(run(30), run(120));
});
test('a hidden-tab-sized gap cannot cause a simulation backlog', () => {
  const clock = new FixedClock(); let steps = 0;
  assert.equal(clock.advance(10, () => steps++), 6); clock.reset();
  assert.equal(clock.advance(STEP, () => steps++), 1); assert.equal(steps, 7);
});
test('reflection preserves speed and responds to the contact normal', () => {
  const v = reflect({ x: 7, y: -12 }, { x: 0, y: 1 }); assert.deepEqual(v, { x: 7, y: 12 });
  const slant = reflect({ x: 0, y: -12 }, { x: -0.6, y: 0.8 });
  assert.ok(slant.x < 0); assert.ok(slant.y > 0); assert.ok(Math.abs(Math.hypot(slant.x, slant.y) - 12) < 1e-10);
});


test('each turret fires once per jump into its underside', () => {
  for (const turret of config.turrets) {
    const s = settled(); s.player.x = turret.x;
    for (let jump = 1; jump <= 2; jump++) {
      advance(s, 0.55, 0, true);
      assert.equal(s.artillery.length, 1);
      assert.equal(s.artillery[0].x, turret.x);
      advance(s, 0.8);
      assert.equal(s.score, jump * 10);
      assert.equal(s.hits, 0);
    }
  }
});
test('landing on a turret, hitting its sides or clipping a corner cannot fire it', () => {
  for (const turret of config.turrets) {
    const landing = fresh();
    Object.assign(landing.player, { x: turret.x, y: 0.2, vy: -10 });
    advance(landing, 0.1);
    assert.ok(landing.player.grounded);
    assert.equal(landing.score, 0);
    assert.equal(landing.artillery.length, 0);
    for (const side of [-1, 1]) {
      const flank = fresh(), corner = fresh();
      Object.assign(flank.player, { x: turret.x + side * 1.5, y: -1.3, vx: -side * 8, vy: 2 });
      advance(flank, 0.05);
      assert.equal(flank.player.vx, 0, 'side still blocks movement');
      Object.assign(corner.player, { x: turret.x + side * 1.2, y: -2.67, vy: 10 });
      advance(corner, STEP);
      assert.equal(corner.player.vy, 0, 'the edge of the collider touched the underside');
      for (const s of [flank, corner]) {
        assert.equal(s.score, 0);
        assert.equal(s.artillery.length, 0);
      }
    }
  }
});
for (const mode of ['classic', 'modern']) test(`a two-minute ${mode} run keeps entities bounded and state finite`, () => {
  // Keep the unattended player in play for the entire stress test.
  const s = fresh(mode); s.spawning = true; s.player.protectedUntil = 121;
  advance(s, 120);
  assert.ok(Math.abs(s.time - 120) < 1e-6);
  assert.ok(s.planes.length <= (mode === 'modern' ? 1 : 5)); assert.ok(s.enemies.length <= 8); assert.ok(s.rockets.length <= 24);
  for (const number of [s.player.x, s.player.y, s.player.vx, s.player.vy, s.score]) assert.ok(Number.isFinite(number));
  assert.ok(s.returns > 0);
});
