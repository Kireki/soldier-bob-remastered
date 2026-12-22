import type { Contact, Enemy, Polygon, Vec } from './simulation.ts';

export const TROOP = {
  speed: 2, halfX: 0.55, halfY: 0.45,
  // enemyMovement.js resets vertical velocity each Unity tick.
  fallSpeed: 9.81 * 60 * 0.02,
} as const;

// Keep the leading foot a few pixels back from the first sloping segment.
const EDGE_INSET = TROOP.halfX + 0.15;
const SURFACE_TOLERANCE = 0.01; // The saved shore and flat ground differ by ~0.001.

export function patrolLimits(terrain: Polygon[]) {
  const left = terrain.find(p => p.name === 'leftWall');
  const right = terrain.find(p => p.name === 'rightWall');
  const ground = terrain.filter(p => p.name === 'ground').flatMap(p => p.points);
  if (!left || !right || !ground.length) return [];

  const y = Math.max(...ground.map(p => p.y));
  const tops = terrain.filter(p => p.name === 'Shore')
    .map(p => p.points.filter(v => Math.abs(v.y - y) < SURFACE_TOLERANCE).map(v => v.x))
    .filter(xs => xs.length).sort((a, b) => a[0] - b[0]);
  if (tops.length !== 2) return [];
  return [
    { minX: Math.max(...left.points.map(p => p.x)) + TROOP.halfX, maxX: Math.max(...tops[0]) - EDGE_INSET, y },
    { minX: Math.min(...tops[1]) + EDGE_INSET, maxX: Math.min(...right.points.map(p => p.x)) - TROOP.halfX, y },
  ];
}

export function turnAtPit(enemy: Enemy, limits: ReturnType<typeof patrolLimits>) {
  if (enemy.vy !== 0 || !limits.length) return;
  // Only rightward troops on the left bank and leftward troops on the
  // right bank can approach the pit. Outer walls use normal collisions.
  const bank = enemy.facing > 0 ? limits[0] : limits[1];
  if (Math.abs(enemy.y - TROOP.halfY - bank.y) > SURFACE_TOLERANCE) return;
  const past = enemy.facing > 0 ? enemy.x - bank.maxX : bank.minX - enemy.x;
  if (past < 0 || past > EDGE_INSET + TROOP.halfX) return;
  enemy.facing *= -1;
  enemy.vx = enemy.facing * TROOP.speed;
}

// Each turret has two rectangular colliders, a narrow cap and a wider casing.
function bounds(part: Polygon) {
  const xs = part.points.map(p => p.x), ys = part.points.map(p => p.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.max(...ys), bottom: Math.min(...ys) };
}

export function clearsTurrets(terrain: Polygon[], x: number, y: number, facing: number): boolean {
  const drift = facing * TROOP.speed / TROOP.fallSpeed;
  for (const part of terrain) {
    if (part.kind !== 'turret') continue;
    const { left, right, top, bottom } = bounds(part);
    if (y + TROOP.halfY < bottom) continue;
    // Sweep the entire troop as it passes the turret, including sideways travel.
    const entryX = x + drift * Math.max(0, y - TROOP.halfY - top);
    const exitX = x + drift * (y + TROOP.halfY - bottom);
    const clearance = TROOP.halfX + 0.15; // Leave room for the helmet overhang.
    if (Math.max(entryX, exitX) + clearance >= left && Math.min(entryX, exitX) - clearance <= right) return false;
  }
  return true;
}

// Support a troop from above without pushing it sideways or flipping it as
// the trailing foot leaves either lip. Bob still uses solid turret colliders.
export function troopTurretContact(part: Polygon, troop: Vec, previousFoot: number): Contact | null {
  const { left, right, top } = bounds(part);
  if (previousFoot < top - 1e-7 || troop.x + TROOP.halfX <= left || troop.x - TROOP.halfX >= right) return null;
  const depth = top - (troop.y - TROOP.halfY);
  return depth > 0 ? { depth, normal: { x: 0, y: 1 } } : null;
}
