import type Phaser from 'phaser';
import { EXPLOSION_FRAMES } from './art.ts';

// Screen-pixel offsets from the aircraft center, seconds, and scale relative
// to a 192 × 96 burst. The first entry also works as a standalone explosion.
export type PlaneBurst = { dx: number; dy: number; delay: number; scale: number; duration: number };
export const impactBurst: PlaneBurst = { dx: 0, dy: 0, delay: 0, scale: 0.625, duration: 0.45 };

// One-shot animation. Never wrap the last embers back to the initial flash.
export function burstFrame(burst: PlaneBurst, age: number) {
  const progress = (age - burst.delay) / burst.duration;
  return Math.min(EXPLOSION_FRAMES - 1, Math.floor(progress * EXPLOSION_FRAMES + 1e-7));
}

export function planeBursts(facing: number): PlaneBurst[] {
  // The unflipped sprite faces left, including stationary review aircraft.
  const nose = facing > 0 ? 1 : -1;
  return [
    { dx: 0, dy: 0, delay: 0, scale: 1.75, duration: 0.62 },
    { dx: -40 * nose, dy: -56, delay: 0.05, scale: 0.875, duration: 0.40 },
    { dx: 158 * nose, dy: 4, delay: 0.09, scale: 1.125, duration: 0.46 },
    { dx: -36 * nose, dy: 66, delay: 0.13, scale: 1.25, duration: 0.50 },
    { dx: -174 * nose, dy: -16, delay: 0.18, scale: 1, duration: 0.42 },
    // A final flare at the skull panel breaks through the first puff of smoke.
    { dx: -88 * nose, dy: -4, delay: 0.24, scale: 1.375, duration: 0.50 },
  ];
}

type Particle = { x: number; y: number; vx: number; vy: number; size: number; age: number; life: number; color: number };

// One pooled drawing surface, capped at 120 particles; no timers or physics bodies.
export class PixelFeedback {
  private particles: Particle[] = [];
  private graphics: Phaser.GameObjects.Graphics;
  constructor(scene: Phaser.Scene) { this.graphics = scene.add.graphics().setDepth(59); }
  get count() { return this.particles.length; }
  // Called after update clears the shared surface. The flash contracts
  // toward the muzzle before the barrel starts to return.
  muzzleFlash(x: number, y: number, age: number) {
    if (age < 0 || age >= 0.08) return;
    const height = age < 0.045 ? 22 : 12;
    const cx = Math.round(x), bottom = Math.round(y);
    this.graphics.fillStyle(0xdf7750).fillRect(cx - 8, bottom - 6, 16, 6);
    this.graphics.fillStyle(0xedb75b).fillRect(cx - 6, bottom - height + 6, 12, height - 6);
    this.graphics.fillRect(cx - 2, bottom - height, 4, height);
    this.graphics.fillRect(cx - 10, bottom - 10, 4, 4).fillRect(cx + 6, bottom - 10, 4, 4);
    this.graphics.fillStyle(0xfff0bd).fillRect(cx - 4, bottom - height + 8, 8, height - 8);
    this.graphics.fillRect(cx - 1, bottom - height + 3, 2, height - 3);
  }
  burst(x: number, y: number, kind: 'dust' | 'spark' | 'hit' | 'stomp') {
    const count = kind === 'spark' ? 16 : kind === 'hit' ? 12 : 8;
    const colors = kind === 'spark' ? [0xfff0bd, 0xedb75b, 0xa5b75f] : kind === 'hit' ? [0xdf7750, 0xedb75b, 0x829190] : [0xbc8050, 0xd8a268, 0xffe0b0];
    for (let i = 0; i < count; i++) {
      const a = kind === 'spark' || kind === 'hit' ? i * Math.PI * 2 / count : Math.PI + Math.PI * i / (count - 1);
      const speed = 26 + i * 17 % 85;
      this.particles.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 10,
        size: i % 3 === 0 ? 4 : 2, age: 0, life: kind === 'spark' ? 0.26 : 0.36, color: colors[i % 3] });
    }
    this.particles = this.particles.slice(-120);
  }
  update(dt: number) {
    this.graphics.clear();
    for (const p of this.particles) {
      p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 180 * dt;
      if (p.age >= p.life) continue;
      this.graphics.fillStyle(p.color, Math.min(1, (p.life - p.age) * 9));
      this.graphics.fillRect(Math.round(p.x / 2) * 2, Math.round(p.y / 2) * 2, p.size, p.size);
    }
    this.particles = this.particles.filter(p => p.age < p.life);
  }
  clear() { this.particles = []; this.graphics.clear(); }
}
