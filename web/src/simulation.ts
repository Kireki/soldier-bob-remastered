import { TROOP, clearsTurrets, patrolLimits, troopTurretContact, turnAtPit } from './troop-terrain.ts';

export type Vec = { x: number; y: number };
export type Difficulty = 'classic' | 'modern';
export type Polygon = { id: number; name: string; kind: string; points: Vec[] };
export type WorldConfig = {
  terrain: Polygon[]; playerStart: Vec; enemyStart: Vec; leftSpawn: Vec; rightSpawn: Vec;
  turrets: (Vec & { id: number })[];
  planeBody: { halfX: number; halfY: number; offsetX: number; offsetY: number };
};
export type Input = { move: number; jump: boolean };
export type Body = Vec & { vx: number; vy: number };
export type Actor = Body & { id: number; age: number; alive: boolean; facing: number };
export type Enemy = Actor;
export type Plane = Actor & { health: number; nextRocket: number; nextEnemy: number };
export type Rocket = Actor & { returned: boolean; ignorePlayerUntil: number };
export type Artillery = Actor;
type ContactEvent = Vec & { type: 'jump' | 'land' | 'one-up' | 'stomp' | 'deflect' | 'hit' | 'explosion' | 'shot' };
export type GameEvent = ContactEvent | (Vec & { type: 'plane-destroyed'; id: number; facing: number });
export type Box = Vec & { halfX: number; halfY: number };
export type Contact = { depth: number; normal: Vec };
export const STEP = 1 / 120;
export const MAX_GRIT = 3;
export const GRIT_RECOVERY_SECONDS = 10;
const PLANE_SPEED = 5;
// The original forces act for one Unity tick, independent of STEP.
const UNITY = {
  step: 0.02, mass: 10, linearDrag: 2, gravity: 9.81, gravityScale: 3,
  speed: 5, jumpForce: 120, stompForce: 4000,
  rocketSpeedFactor: 6.97, rocketMass: 0.9,
} as const;
export const TUNING = {
  axisSensitivity: 3, axisGravity: 3, axisDead: 0.001,
  acceleration: UNITY.speed * 100 / UNITY.mass,
  gravity: UNITY.gravity * UNITY.gravityScale,
  jumpSpeed: UNITY.jumpForce * 100 * UNITY.step / UNITY.mass,
  stompSpeed: UNITY.stompForce * UNITY.step / UNITY.mass,
  enemyFallSpeed: TROOP.fallSpeed, troopsPerBank: 4,
  coyote: 0.1, jumpBuffer: 0.12,
  playerHalfX: 0.6, playerHalfY: 0.8, helmetRadius: 0.94, helmetOffsetY: 0.13,
  // seekPlayer.js applies force proportional to displacement for one Unity tick.
  rocketLaunchScale: UNITY.rocketSpeedFactor * 5 * UNITY.step / UNITY.rocketMass,
  rocketRadius: 0.18, rocketTipOffset: 2, explosionRadius: 2,
} as const;
export const ROCKET_HITBOX = {
  classic: { offset: TUNING.rocketTipOffset, radius: TUNING.rocketRadius },
  // Both sheets display at 4.16 units wide. A circle centered at pixel 13
  // of 80 stays inside the red nose even on the thinner original artwork.
  modern: { offset: (40 - 13) * 4.16 / 80, radius: 0.1 },
} as const;
function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const EPS = 1e-8;
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
const subtract = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const length = (v: Vec) => Math.hypot(v.x, v.y);
const unit = (v: Vec): Vec => { const n = length(v) || 1; return { x: v.x / n, y: v.y / n }; };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const approach = (a: number, b: number, amount: number) => a < b ? Math.min(a + amount, b) : Math.max(a - amount, b);

// Model the 50 Hz update v' = retention * (v + a * step), x' = x + v' * step.
// Fractional powers preserve its velocity decay on the 120 Hz clock. Summing
// the same update gives displacement = (a * dt - change in v) * responseTime.
const retention = 1 - UNITY.linearDrag * UNITY.step;
const responseTime = retention / UNITY.linearDrag;
function moveWithDrag(body: Body, ax: number, ay: number, dt: number) {
  const blend = 1 - retention ** (dt / UNITY.step);
  const dvx = (ax * responseTime - body.vx) * blend;
  const dvy = (ay * responseTime - body.vy) * blend;
  body.x += (ax * dt - dvx) * responseTime;
  body.y += (ay * dt - dvy) * responseTime;
  body.vx += dvx;
  body.vy += dvy;
}

export function reflect(velocity: Vec, normal: Vec): Vec {
  const n = unit(normal); const projection = 2 * dot(velocity, n);
  return { x: velocity.x - projection * n.x, y: velocity.y - projection * n.y };
}

/** Minimum separation for an axis-aligned body against a convex source polygon. */
export function boxPolygon(box: Box, polygon: Vec[]): Contact | null {
  const axes: Vec[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }];
  for (let i = 0; i < polygon.length; i++) {
    const edge = subtract(polygon[(i + 1) % polygon.length], polygon[i]);
    if (length(edge) > EPS) axes.push(unit({ x: -edge.y, y: edge.x }));
  }
  let best: Contact = { depth: Infinity, normal: { x: 0, y: 0 } };
  for (const axis of axes) {
    const values = polygon.map(v => dot(v, axis));
    const bMin = Math.min(...values), bMax = Math.max(...values);
    const center = dot(box, axis), radius = Math.abs(axis.x) * box.halfX + Math.abs(axis.y) * box.halfY;
    const negative = center + radius - bMin, positive = bMax - (center - radius);
    if (negative <= EPS || positive <= EPS) return null;
    const depth = Math.min(negative, positive);
    if (depth < best.depth) best = { depth, normal: { x: axis.x * (negative < positive ? -1 : 1), y: axis.y * (negative < positive ? -1 : 1) } };
  }
  return best;
}
export function segmentBox(from: Vec, to: Vec, box: Box): number | null {
  let entry = 0, exit = 1;
  for (const axis of ['x', 'y'] as const) {
    const delta = to[axis] - from[axis], half = axis === 'x' ? box.halfX : box.halfY;
    if (Math.abs(delta) < EPS) { if (Math.abs(from[axis] - box[axis]) > half) return null; continue; }
    let a = (box[axis] - half - from[axis]) / delta, b = (box[axis] + half - from[axis]) / delta;
    if (a > b) [a, b] = [b, a];
    entry = Math.max(entry, a); exit = Math.min(exit, b);
    if (entry > exit) return null;
  }
  return entry >= 0 && entry <= 1 ? entry : null;
}
export function segmentCircle(from: Vec, to: Vec, center: Vec, radius: number): number | null {
  const d = subtract(to, from), f = subtract(from, center);
  const a = dot(d, d), b = 2 * dot(f, d), c = dot(f, f) - radius * radius;
  if (a < EPS) return c <= 0 ? 0 : null;
  const determinant = b * b - 4 * a * c;
  if (determinant < 0) return null;
  const roots = [(-b - Math.sqrt(determinant)) / (2 * a), (-b + Math.sqrt(determinant)) / (2 * a)];
  return roots.find(t => t >= 0 && t <= 1) ?? null;
}
function segmentPolygon(from: Vec, to: Vec, polygon: Vec[]): number | null {
  const d = subtract(to, from); let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], edge = subtract(polygon[(i + 1) % polygon.length], a);
    const cross = d.x * edge.y - d.y * edge.x;
    if (Math.abs(cross) < EPS) continue;
    const p = subtract(a, from);
    const t = (p.x * edge.y - p.y * edge.x) / cross;
    const u = (p.x * d.y - p.y * d.x) / cross;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return Number.isFinite(best) ? best : null;
}
function overlaps(a: Box, b: Box): boolean {
  return Math.abs(a.x - b.x) < a.halfX + b.halfX && Math.abs(a.y - b.y) < a.halfY + b.halfY;
}
function nearBox(center: Vec, box: Box, radius: number): boolean {
  return Math.hypot(center.x - clamp(center.x, box.x - box.halfX, box.x + box.halfX), center.y - clamp(center.y, box.y - box.halfY, box.y + box.halfY)) <= radius;
}

export class FixedClock {
  private carry = 0;
  reset() { this.carry = 0; }
  advance(seconds: number, tick: () => void): number {
    this.carry += Math.max(0, Math.min(seconds, 0.05));
    let steps = 0;
    while (this.carry + 1e-10 >= STEP) { tick(); this.carry -= STEP; steps++; }
    return steps;
  }
}

export class Simulation {
  config: WorldConfig;
  difficulty: Difficulty;
  time = 0; score = 0; returns = 0; stomps = 0; hits = 0; destroyedPlanes = 0;
  grit = MAX_GRIT;
  gritReadyAt = 0;
  oneUp: (Vec & { age: number }) | null = null;
  oneUpReadyAt = 0;
  get gameOver() { return this.grit === 0; }
  spawning = true;
  player: Body & { grounded: boolean; facing: number; protectedUntil: number; respawnAt: number };
  enemies: Enemy[] = []; planes: Plane[] = []; rockets: Rocket[] = []; artillery: Artillery[] = [];
  events: GameEvent[] = [];
  private nextId = 1;
  private nextPlane = 2;
  private lastGround = -Infinity;
  private awaitingSpawnLanding = true;
  private bufferedJump = -Infinity;
  private horizontalAxis = 0;
  private random: () => number;
  private pickupRandom: () => number;
  private seed: number;
  private readonly banks: ReturnType<typeof patrolLimits>;
  constructor(config: WorldConfig, seed = 1937, difficulty: Difficulty = 'modern') {
    this.banks = patrolLimits(config.terrain);
    this.config = config; this.seed = seed; this.difficulty = difficulty;
    this.random = seededRandom(seed); this.pickupRandom = seededRandom(~seed);
    this.player = { ...config.playerStart, vx: 0, vy: 0, grounded: false, facing: 1, protectedUntil: 0, respawnAt: 0 };
    this.addEnemy(config.enemyStart.x, config.enemyStart.y);
  }
  reset(difficulty = this.difficulty, pickupSeed = this.seed) {
    this.difficulty = difficulty;
    this.time = this.score = this.returns = this.stomps = this.hits = this.destroyedPlanes = 0;
    this.grit = MAX_GRIT; this.gritReadyAt = 0;
    this.oneUp = null; this.oneUpReadyAt = 0;
    this.nextId = 1; this.nextPlane = 2; this.lastGround = this.bufferedJump = -Infinity;
    this.awaitingSpawnLanding = true;
    this.horizontalAxis = 0;
    this.random = seededRandom(this.seed); this.pickupRandom = seededRandom(~pickupSeed);
    this.spawning = true;
    Object.assign(this.player, this.config.playerStart, { vx: 0, vy: 0, grounded: false, facing: 1, protectedUntil: 0, respawnAt: 0 });
    this.enemies = []; this.planes = []; this.rockets = []; this.artillery = []; this.events = [];
    this.addEnemy(this.config.enemyStart.x, this.config.enemyStart.y);
  }
  private scheduleOneUp() {
    if (this.oneUp || this.grit === MAX_GRIT) return;
    const delay = this.grit === 1 ? 3 + this.pickupRandom() * 3 : 8 + this.pickupRandom() * 6;
    // Losing another life can only bring an outstanding pickup closer.
    this.oneUpReadyAt = Math.min(this.oneUpReadyAt || Infinity, this.time + delay);
  }
  private updateOneUp(dt: number) {
    if (this.oneUp) {
      this.oneUp.age += dt;
      if (!this.player.respawnAt && nearBox(this.oneUp, this.playerBox(), 0.75)) {
        this.emit('one-up', this.oneUp);
        this.oneUp = null; this.grit++;
        this.scheduleOneUp();
      }
    } else if (this.oneUpReadyAt && this.time + EPS >= this.oneUpReadyAt && !this.player.respawnAt && this.banks.length === 2) {
      const [left, right] = this.banks;
      const bank = this.player.x < (left.maxX + right.minX) / 2 ? right : left;
      const x = bank.minX + 1 + this.pickupRandom() * (bank.maxX - bank.minX - 2);
      const y = bank.y + 0.9;
      // Retry next tick if a patrolling troop would obscure the pickup.
      if (this.enemies.some(e => e.alive && nearBox({ x, y }, this.enemyBox(e), 1))) return;
      this.oneUp = { x, y, age: 0 };
      this.oneUpReadyAt = 0;
    }
  }
  private actor(x: number, y: number, facing = -1): Actor {
    return { id: this.nextId++, x, y, vx: 0, vy: 0, facing, age: 0, alive: true };
  }
  addEnemy(x: number, y: number): Enemy {
    const enemy = this.actor(x, y); this.enemies.push(enemy); return enemy;
  }
  addPlane(x: number, y: number, facing = -1): Plane {
    const plane = { ...this.actor(x, y, facing), health: 3, nextRocket: 2, nextEnemy: 1 };
    this.planes.push(plane); return plane;
  }
  addRocket(x: number, y: number, vx: number, vy: number): Rocket {
    const rocket = { ...this.actor(x, y), vx, vy, returned: false, ignorePlayerUntil: 0 };
    this.rockets.push(rocket); return rocket;
  }
  playerBox(): Box { return { ...this.player, halfX: TUNING.playerHalfX, halfY: TUNING.playerHalfY }; }
  enemyBox(enemy: Enemy): Box { return { x: enemy.x, y: enemy.y - 0.05, halfX: TROOP.halfX, halfY: 0.4 }; }
  planeBox(plane: Plane): Box {
    const b = this.config.planeBody;
    return { x: plane.x + b.offsetX * -plane.facing, y: plane.y + b.offsetY, halfX: b.halfX, halfY: b.halfY };
  }
  helmet(): Vec { return { x: this.player.x, y: this.player.y + TUNING.helmetOffsetY }; }
  private emit(type: ContactEvent['type'], position: Vec) { this.events.push({ type, x: position.x, y: position.y }); }
  drainEvents(): GameEvent[] { const events = this.events; this.events = []; return events; }
  destroyPlane(plane: Plane): boolean {
    if (this.gameOver || !plane.alive) return false;
    plane.alive = false; this.score += 800; this.destroyedPlanes++;
    this.events.push({ type: 'plane-destroyed', id: plane.id, x: plane.x, y: plane.y, facing: plane.facing });
    return true;
  }
  hitPlayer(): boolean {
    const player = this.player;
    if (this.gameOver || player.respawnAt || this.time < player.protectedUntil) return false;
    this.hits++; this.grit--;
    if (this.gameOver) {
      this.gritReadyAt = this.oneUpReadyAt = 0; this.oneUp = null;
    } else if (this.difficulty === 'classic') this.scheduleOneUp();
    // A second hit leaves the current refill in progress.
    else if (!this.gritReadyAt) this.gritReadyAt = this.time + GRIT_RECOVERY_SECONDS;
    player.respawnAt = this.gameOver ? 0 : this.time + 0.4;
    player.vx = player.vy = 0;
    this.emit('hit', player); return true;
  }
  private explode(position: Vec, directHit = false) {
    this.emit('explosion', position);
    if (directHit || (this.difficulty === 'classic' && nearBox(position, this.playerBox(), TUNING.explosionRadius))) this.hitPlayer();
    if (this.gameOver) return;
    for (const enemy of this.enemies) if (enemy.alive && nearBox(position, this.enemyBox(enemy), 2)) enemy.alive = false;
    for (const plane of this.planes) if (plane.alive && nearBox(position, this.planeBox(plane), 2)) this.destroyPlane(plane);
  }
  private terrainContact(body: Body, halfX: number, halfY: number, previousTroopFoot?: number): { terrain: Polygon; normal: Vec }[] {
    const contacts: { terrain: Polygon; normal: Vec }[] = [];
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (const terrain of this.config.terrain) {
        const contact = previousTroopFoot !== undefined && terrain.kind === 'turret'
          ? troopTurretContact(terrain, body, previousTroopFoot)
          : boxPolygon({ ...body, halfX, halfY }, terrain.points);
        if (!contact) continue;
        body.x += contact.normal.x * (contact.depth + 1e-7);
        body.y += contact.normal.y * (contact.depth + 1e-7);
        const velocity = body.vx * contact.normal.x + body.vy * contact.normal.y;
        if (velocity < 0) { body.vx -= velocity * contact.normal.x; body.vy -= velocity * contact.normal.y; }
        contacts.push({ terrain, normal: contact.normal }); changed = true;
      }
      if (!changed) break;
    }
    return contacts;
  }
  private movePlayer(dt: number, input: Input) {
    const p = this.player;
    if (p.respawnAt) {
      if (this.time < p.respawnAt) return;
      Object.assign(p, this.config.playerStart, { vx: 0, vy: 0, grounded: false, protectedUntil: this.time + 2, respawnAt: 0 });
      this.awaitingSpawnLanding = true;
      this.lastGround = -Infinity; this.bufferedJump = -Infinity;
      this.horizontalAxis = 0;
    }
    if (input.jump) this.bufferedJump = this.time;
    if (p.grounded) this.lastGround = this.time;
    if (this.time - this.bufferedJump <= TUNING.jumpBuffer && this.time - this.lastGround <= TUNING.coyote) {
      p.vy += TUNING.jumpSpeed; p.grounded = false;
      this.bufferedJump = this.lastGround = -Infinity; this.emit('jump', p);
    }
    const move = clamp(input.move, -1, 1);
    // InputManager's Horizontal axis snaps through zero on a direction change.
    if (move * this.horizontalAxis < 0) this.horizontalAxis = 0;
    const rate = move ? TUNING.axisSensitivity : TUNING.axisGravity;
    this.horizontalAxis = approach(this.horizontalAxis, move, rate * dt);
    if (Math.abs(this.horizontalAxis) < TUNING.axisDead) this.horizontalAxis = 0;
    if (this.horizontalAxis) p.facing = Math.sign(this.horizontalAxis);
    moveWithDrag(p, this.horizontalAxis * TUNING.acceleration, -TUNING.gravity, dt);
    const rising = p.vy > 0;
    const contacts = this.terrainContact(p, TUNING.playerHalfX, TUNING.playerHalfY);
    p.grounded = contacts.some(c => c.normal.y > 0.6);
    // Resolution stops the ascent. Only the crown under the mount can fire it,
    // even if the corner of Bob's rectangular collider also hits the underside.
    for (const { terrain, normal } of contacts) {
      if (!rising || terrain.kind !== 'turret' || normal.y >= -0.6) continue;
      const xs = terrain.points.map(point => point.x);
      if (p.x <= Math.min(...xs) || p.x >= Math.max(...xs)) continue;
      const turret = [...this.config.turrets].sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
      if (!turret) continue;
      const shot = { ...this.actor(turret.x, turret.y), vy: 25 };
      this.artillery.push(shot); this.score += 10; this.emit('shot', turret);
      break;
    }
    if (p.y < -10) this.hitPlayer();
  }
  private moveEnemies(dt: number, previousFoot: number) {
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      enemy.age += dt; enemy.vx = enemy.facing * TROOP.speed; enemy.vy = -TUNING.enemyFallSpeed;
      const previousTroopFoot = enemy.y - TROOP.halfY;
      enemy.x += enemy.vx * dt; enemy.y += enemy.vy * dt;
      const contacts = this.terrainContact(enemy, TROOP.halfX, TROOP.halfY, previousTroopFoot);
      if (contacts.some(c => Math.abs(c.normal.x) > 0.7)) enemy.facing *= -1;
      if (contacts.some(c => c.terrain.kind === 'ground' && c.normal.y > 0.6)) turnAtPit(enemy, this.banks);
      if (enemy.y < -15 || enemy.x < -24 || enemy.x > 54) { enemy.alive = false; continue; }
      if (this.player.respawnAt) continue;
      const top = enemy.y + TROOP.halfY, foot = this.player.y - TUNING.playerHalfY;
      const horizontal = Math.abs(this.player.x - enemy.x) < TUNING.playerHalfX + TROOP.halfX;
      if (horizontal && this.player.vy < 0 && previousFoot >= top - 0.12 && foot <= top && foot > top - 0.65) {
        // The top contact cancels downward motion before the stomp impulse.
        enemy.alive = false; this.player.y = top + TUNING.playerHalfY + 0.01; this.player.vy = TUNING.stompSpeed;
        this.player.grounded = false; this.lastGround = -Infinity;
        this.score += 50; this.stomps++; this.emit('stomp', enemy);
      } else if (overlaps(this.playerBox(), this.enemyBox(enemy))) {
        enemy.alive = false; this.explode(enemy, true);
        if (this.gameOver) return;
      }
    }
  }
  private tryDropTroop(plane: Plane, drop: Vec) {
    const bank = this.banks.find(b => drop.x >= b.minX && drop.x <= b.maxX);
    if (!bank || !plane.facing) return;
    const rightward = plane.facing > 0;
    const entry = rightward ? bank.minX : bank.maxX;
    const exit = rightward ? bank.maxX : bank.minX;
    // Stagger successive landings without consuming the plane direction RNG.
    // There is more room to vary the release on the approach from the pit.
    const fromPit = bank === (rightward ? this.banks[1] : this.banks[0]);
    const inset = (0.5 + (plane.id % 5) * 0.125) * (fromPit ? 3 : 1);
    if (Math.abs(drop.x - entry) < inset) return;
    const fallTime = (drop.y - TROOP.halfY - bank.y) / TROOP.fallSpeed;
    const landingX = drop.x + plane.facing * TROOP.speed * fallTime;
    if (landingX < bank.minX || landingX > bank.maxX) return;
    if (!clearsTurrets(this.config.terrain, drop.x, drop.y, plane.facing)) return;
    // Patrolling troops can survive indefinitely on an unattended bank.
    // Count falling troops too and skip this bank for the rest of the pass.
    plane.nextEnemy = plane.age + Math.abs(exit - drop.x) / PLANE_SPEED;
    const midpoint = (this.banks[0].maxX + this.banks[1].minX) / 2;
    const sameBank = this.enemies.filter(e => e.alive && (e.x < midpoint) === (drop.x < midpoint));
    if (sameBank.length < TUNING.troopsPerBank) this.addEnemy(drop.x, drop.y).facing = plane.facing;
  }
  private movePlanes(dt: number) {
    if (this.spawning && this.time >= this.nextPlane && (this.difficulty === 'classic' || !this.planes.some(p => p.alive))) {
      const facing = this.random() < 0.5 ? 1 : -1;
      const spawn = facing > 0 ? this.config.leftSpawn : this.config.rightSpawn;
      this.addPlane(spawn.x, spawn.y, facing);
      this.nextPlane = (this.difficulty === 'classic' ? this.nextPlane : this.time) + 5;
    }
    for (const plane of this.planes) {
      if (!plane.alive) continue;
      plane.age += dt; plane.x += plane.facing * PLANE_SPEED * dt;
      if (plane.x < -30 || plane.x > 60) { plane.alive = false; continue; }
      if (!this.spawning) continue;
      const drop = { x: plane.x + plane.facing * 2.8377, y: plane.y - 2.2107 };
      if (plane.age >= plane.nextEnemy) this.tryDropTroop(plane, drop);
      if (plane.age >= plane.nextRocket) {
        const dx = this.player.x - drop.x, dy = this.player.y - 2 - drop.y;
        this.addRocket(drop.x, drop.y, dx * TUNING.rocketLaunchScale, dy * TUNING.rocketLaunchScale);
        plane.nextRocket += 3;
      }
    }
  }
  private rocketContact(rocket: Rocket, from: Vec, to: Vec): { t: number; type: string; normal?: Vec } | null {
    const candidates: { t: number; type: string; normal?: Vec }[] = [];
    if (!this.player.respawnAt) {
      const { radius } = ROCKET_HITBOX[this.difficulty];
      const helmet = this.helmet();
      const t = segmentCircle(from, to, helmet, TUNING.helmetRadius + radius);
      if (t !== null) {
        const contact = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
        const normal = unit(subtract(contact, helmet));
        if (contact.y >= helmet.y && dot({ x: rocket.vx, y: rocket.vy }, normal) < -EPS) candidates.push({ t, type: 'helmet', normal });
      }
      if (this.time >= this.player.protectedUntil && this.time >= rocket.ignorePlayerUntil) {
        const box = this.playerBox(); box.halfX += radius; box.halfY += radius;
        const bodyT = segmentBox(from, to, box);
        if (bodyT !== null) candidates.push({ t: bodyT, type: 'body' });
      }
    }
    for (const plane of this.planes) if (plane.alive) {
      const t = segmentBox(from, to, this.planeBox(plane));
      if (t !== null) candidates.push({ t, type: 'plane' });
    }
    for (const terrain of this.config.terrain) {
      const t = segmentPolygon(from, to, terrain.points);
      if (t !== null) candidates.push({ t, type: 'terrain' });
    }
    candidates.sort((a, b) => Math.abs(a.t - b.t) < 1e-6 ? (a.type === 'helmet' ? -1 : 1) : a.t - b.t);
    return candidates[0] ?? null;
  }
  private moveProjectiles(dt: number) {
    const { offset } = ROCKET_HITBOX[this.difficulty];
    for (const rocket of this.rockets) {
      if (!rocket.alive) continue;
      rocket.age += dt;
      const from = { x: rocket.x, y: rocket.y }, to = { x: rocket.x + rocket.vx * dt, y: rocket.y + rocket.vy * dt };
      const direction = unit({ x: rocket.vx, y: rocket.vy });
      const tipFrom = { x: from.x + direction.x * offset, y: from.y + direction.y * offset };
      const tipTo = { x: to.x + direction.x * offset, y: to.y + direction.y * offset };
      const contact = this.rocketContact(rocket, tipFrom, tipTo);
      if (contact) {
        rocket.x = from.x + (to.x - from.x) * contact.t; rocket.y = from.y + (to.y - from.y) * contact.t;
        if (contact.type === 'helmet' && contact.normal) {
          const velocity = reflect({ x: rocket.vx, y: rocket.vy }, contact.normal);
          rocket.vx = velocity.x; rocket.vy = velocity.y;
          rocket.x += contact.normal.x * 0.03; rocket.y += contact.normal.y * 0.03;
          rocket.ignorePlayerUntil = this.time + 0.12;
          if (!rocket.returned) { this.score += 100; this.returns++; rocket.returned = true; }
          this.emit('deflect', { x: tipFrom.x + (tipTo.x - tipFrom.x) * contact.t, y: tipFrom.y + (tipTo.y - tipFrom.y) * contact.t });
        } else {
          rocket.alive = false;
          this.explode({ x: tipFrom.x + (tipTo.x - tipFrom.x) * contact.t, y: tipFrom.y + (tipTo.y - tipFrom.y) * contact.t }, contact.type === 'body');
          if (this.gameOver) return;
        }
      } else { rocket.x = to.x; rocket.y = to.y; }
      if (rocket.age > 12 || rocket.x < -35 || rocket.x > 65 || rocket.y < -16 || rocket.y > 24) rocket.alive = false;
    }
    for (const shot of this.artillery) {
      if (!shot.alive) continue;
      shot.age += dt;
      const from = { x: shot.x, y: shot.y }, to = { x: shot.x, y: shot.y + shot.vy * dt };
      const hits = this.planes.filter(p => p.alive).map(plane => ({ plane, t: segmentBox(from, to, this.planeBox(plane)) }))
        .filter((hit): hit is { plane: Plane; t: number } => hit.t !== null).sort((a, b) => a.t - b.t);
      if (hits.length) {
        const { plane, t } = hits[0]; shot.y = from.y + (to.y - from.y) * t; shot.alive = false;
        this.score += 100; plane.health--; this.emit('explosion', shot);
        if (plane.health <= 0) this.destroyPlane(plane);
      } else shot.y = to.y;
      if (shot.age >= 3 || shot.y > 24) shot.alive = false;
    }
  }
  step(dt: number, input: Input) {
    if (!(dt > 0 && dt <= 1 / 30)) throw new Error('Simulation requires small fixed steps');
    if (this.gameOver) return;
    this.time += dt;
    // Refill before resolving this tick's hazards. Only one point charges at a time.
    if (this.gritReadyAt && this.gritReadyAt <= this.time + EPS) {
      this.grit++;
      this.gritReadyAt = this.grit < MAX_GRIT ? this.gritReadyAt + GRIT_RECOVERY_SECONDS : 0;
    }
    const previousFoot = this.player.y - TUNING.playerHalfY;
    const wasGrounded = this.player.grounded;
    // A fatal contact ends the tick before later actors can spawn or score.
    this.movePlayer(dt, input);
    if (!this.gameOver) this.moveEnemies(dt, previousFoot);
    if (!this.gameOver) { this.movePlanes(dt); this.moveProjectiles(dt); }
    // Bob spawns just above the bank. Ignore that short drop and any contact interrupted by a hit or stomp.
    if (!wasGrounded && this.player.grounded && !this.player.respawnAt && !this.gameOver) {
      if (!this.awaitingSpawnLanding) this.emit('land', this.player);
      this.awaitingSpawnLanding = false;
    }
    if (!this.gameOver && this.difficulty === 'classic') this.updateOneUp(dt);
    this.enemies = this.enemies.filter(e => e.alive); this.planes = this.planes.filter(p => p.alive);
    this.rockets = this.rockets.filter(r => r.alive); this.artillery = this.artillery.filter(s => s.alive);
  }
}
