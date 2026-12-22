import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Simulation, FixedClock, STEP, boxPolygon, reflect } from './simulation.ts';
const config = JSON.parse(readFileSync(new URL('./generated/baseline.json', import.meta.url))).config;
function fresh() { const s = new Simulation(config); s.spawning = false; s.enemies = []; return s; }
function advance(s, seconds, move = 0, jump = false) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) { s.step(STEP, { move, jump: jump && i === 0 }); s.drainEvents(); }
}
function settled() { const s = fresh(); advance(s, 0.5); assert.equal(s.player.grounded, true); return s; }

test('original banks support Bob and the gap permits a fall', () => {
  const s = settled(); assert.ok(Math.abs(s.player.y + 6.402) < 0.02);
  s.player.x = 15; advance(s, 0.7); assert.equal(s.hits, 1);
  advance(s, 0.5); assert.ok(s.player.protectedUntil > s.time); assert.ok(Math.abs(s.player.x - config.playerStart.x) < 0.01);
});
test('jump carries Bob across the captured shore gap', () => {
  const s = settled(); s.player.x = 7; s.player.vx = 14;
  advance(s, 1.5, 1, true);
  assert.ok(s.player.x > 23); assert.equal(s.hits, 0); assert.equal(s.player.grounded, true);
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
  const s = settled(); s.addPlane(s.player.x, 8, 0); s.addRocket(s.player.x, 1, 0, -18);
  advance(s, 2); assert.equal(s.returns, 1); assert.equal(s.destroyedPlanes, 1); assert.equal(s.score, 900); assert.equal(s.hits, 0);
});
test('the same rocket can only earn its return bonus once', () => {
  const s = settled(); const rocket = s.addRocket(s.player.x, s.player.y + 3.3, 0, -12);
  for (let i = 0; i < 4; i++) {
    Object.assign(rocket, { x: s.player.x, y: s.player.y + 3.3, vx: 0, vy: -12 }); advance(s, 0.05);
  }
  assert.equal(s.score, 100); assert.equal(s.returns, 1); assert.equal(s.hits, 0);
});
test('side body impact damages Bob rather than counting a return', () => {
  const s = settled(); s.addRocket(s.player.x - 3, s.player.y - 0.4, 18, 0);
  advance(s, 0.2); assert.equal(s.hits, 1); assert.equal(s.returns, 0); assert.equal(s.score, 0);
  assert.equal(s.hitPlayer(), false);
});
test('downward stomp takes priority over overlapping enemy body damage', () => {
  const s = fresh(); Object.assign(s.player, { y: -3, vy: -10 }); s.addEnemy(s.player.x + 0.1, -6.75);
  advance(s, 0.4); assert.equal(s.stomps, 1); assert.equal(s.score, 50); assert.equal(s.hits, 0); assert.ok(s.player.vy > 0);
  advance(s, 1); assert.equal(s.score, 50);
});
test('enemy side contact triggers one practice hit', () => {
  const s = settled(); s.addEnemy(s.player.x + 0.9, -6.75); advance(s, STEP);
  assert.equal(s.stomps, 0); assert.equal(s.hits, 1);
});
test('destroyed aircraft cannot score or spawn again', () => {
  const s = fresh(); s.spawning = true; const p = s.addPlane(0, 12, 1);
  assert.equal(s.destroyPlane(p), true); assert.equal(s.destroyPlane(p), false);
  assert.deepEqual(s.drainEvents(), [{ type: 'plane-destroyed', id: p.id, x: 0, y: 12, facing: 1 }]);
  advance(s, 1.5); assert.equal(s.score, 800); assert.equal(s.rockets.length, 0); assert.equal(s.enemies.length, 0);
});
test('artillery damages the struck plane, once per shot, through three health', () => {
  const s = settled(); const struck = s.addPlane(8, 8, 0); const other = s.addPlane(0, 14, 0);
  for (let i = 0; i < 3; i++) {
    s.artillery.push({ id: 1000 + i, x: 0, y: 6, vx: 0, vy: 25, age: 0, alive: true, facing: 1 }); advance(s, 0.1);
    assert.equal(other.health, 3);
  }
  assert.equal(struck.health, 0); assert.equal(s.destroyedPlanes, 1); assert.equal(s.score, 1100);
});
test('aircraft schedules start with enemy drops then rocket launches', () => {
  const s = fresh(); s.spawning = true;
  advance(s, 1.9); assert.equal(s.planes.length, 0);
  advance(s, 0.12); assert.equal(s.planes.length, 1);
  advance(s, 1); assert.equal(s.enemies.length, 1); assert.equal(s.rockets.length, 0);
  advance(s, 1); assert.ok(s.rockets.length >= 1);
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


test('bumping an original artillery assembly fires once per contact', () => {
  const s = settled(); s.player.x = -0.91;
  advance(s, 0.55, 0, true); assert.equal(s.score, 10); assert.equal(s.hits, 0);
  advance(s, 0.8); assert.equal(s.score, 10);
});
test('a two-minute practice run keeps entities bounded and state finite', () => {
  const s = fresh(); s.spawning = true;
  advance(s, 120);
  assert.ok(s.planes.length <= 5); assert.ok(s.enemies.length <= 24); assert.ok(s.rockets.length <= 24);
  for (const number of [s.player.x, s.player.y, s.player.vx, s.player.vy, s.score]) assert.ok(Number.isFinite(number));
  assert.ok(s.hits > 0 || s.returns > 0);
});
