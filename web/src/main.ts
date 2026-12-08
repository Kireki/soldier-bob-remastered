import Phaser from 'phaser';
import baseline from './generated/baseline.json';
import { Simulation, FixedClock, STEP, TUNING } from './simulation.ts';
import type { Actor, GameEvent, WorldConfig } from './simulation.ts';
import './style.css';

type Frame = { name: string; rect: { x: number; y: number; width: number; height: number }; width: number; height: number; centerX: number; centerY: number };
type Key = { time: number; texture: string; frame: number };
type Clip = { duration: number; keys: Key[] };
type Manifest = {
  textures: Record<string, { url: string; width: number; height: number; sprites: Record<string, Frame> }>;
  media: Record<string, string>; clips: Record<string, Clip>; config: WorldConfig;
  staticSprites: { name: string; texture: string; frame: number; x: number; y: number; scaleX: number; scaleY: number; depth: number; tint: number }[];
  camera: { x: number; y: number; halfHeight: number };
};
const manifest = baseline as unknown as Manifest;
const WIDTH = 1280, HEIGHT = 720, PPU = HEIGHT / (manifest.camera.halfHeight * 2);
const x = (n: number) => WIDTH / 2 + (n - manifest.camera.x) * PPU;
const y = (n: number) => HEIGHT / 2 - (n - manifest.camera.y) * PPU;
const dom = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const PLAYER = 'Visual/character/character.png';
const ENEMY = 'Visual/enemies/gumbo/enemy.png';
const PLANE = 'Visual/enemies/plane/plane.png';
const ROCKET = 'Visual/environment/rocket.png';
const SOUND = { jump: 'jump.wav', stomp: 'squash.wav', deflect: 'metal.wav', hit: 'explosion.mp3', explosion: 'explosion.mp3', shot: 'metal.wav', 'plane-destroyed': 'explosion.mp3' };

type DebugSnapshot = ReturnType<Field['snapshot']>;
declare global {
  interface Window { __soldierBob?: { snapshot: () => DebugSnapshot; advance: (seconds: number, move?: number, jump?: boolean) => DebugSnapshot; scenario: (name: string) => DebugSnapshot; live: () => void } }
}

class Field extends Phaser.Scene {
  world = new Simulation(manifest.config);
  private started = false;
  private paused = false;
  private manual = false;
  private clock = new FixedClock();
  private held = new Set<string>();
  private jumpQueued = false;
  private images = new Map<number, Phaser.GameObjects.Image>();
  private turrets: { image: Phaser.GameObjects.Image; source: Manifest['staticSprites'][number] }[] = [];
  private playerImage!: Phaser.GameObjects.Image;
  private debug!: Phaser.GameObjects.Graphics;
  private debugVisible = false;
  private effects: { sprite: Phaser.GameObjects.Image; clip: string; age: number; duration: number; x: number; y: number; scale: number }[] = [];
  private flashes: { circle: Phaser.GameObjects.Arc; text?: Phaser.GameObjects.Text; age: number; life: number }[] = [];
  private music?: Phaser.Sound.BaseSound;
  private messageUntil = 0;
  constructor() { super('Field'); }
  preload() {
    for (const [key, texture] of Object.entries(manifest.textures)) this.load.image(key, texture.url);
    for (const file of ['bgm.mp3', 'jump.wav', 'squash.wav', 'metal.wav', 'explosion.mp3', 'pause.mp3']) this.load.audio(file, manifest.media['Music & Audio/' + file]);
    this.load.on('loaderror', () => { dom('status-text').textContent = 'An asset failed to load. Reload the page to try again.'; });
  }
  create() {
    for (const [key, texture] of Object.entries(manifest.textures)) {
      for (const [id, frame] of Object.entries(texture.sprites)) {
        const r = frame.rect;
        this.textures.get(key).add(id, 0, r.x, r.y, r.width, r.height);
      }
    }
    for (const sprite of manifest.staticSprites) {
      const image = this.paint(undefined, sprite.texture, sprite.frame, sprite.x, sprite.y, sprite.scaleX, sprite.scaleY)
        .setDepth(sprite.depth).setTint(sprite.tint);
      if (sprite.name === 'icon') this.turrets.push({ image, source: sprite });
    }
    this.playerImage = this.paint(undefined, PLAYER, 21300000, this.world.player.x, this.world.player.y, 0.627926, 0.627926).setDepth(20);
    this.debug = this.add.graphics().setDepth(100);
    if (this.cache.audio.exists('bgm.mp3')) this.music = this.sound.add('bgm.mp3', { loop: true, volume: 0.22 });
    dom<HTMLButtonElement>('start-button').disabled = false;
    dom('start-button').textContent = 'Start';
    const begin = () => this.begin();
    const resume = () => this.setPaused(false);
    const restart = () => this.restart();
    const pause = () => { if (this.started) this.setPaused(!this.paused); };
    const sound = () => {
      this.sound.mute = !this.sound.mute;
      dom('sound-button').textContent = this.sound.mute ? 'Sound off' : 'Sound on';
      dom('sound-button').setAttribute('aria-pressed', String(this.sound.mute));
      this.game.canvas.focus();
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.code === 'Enter' && !this.started) { event.preventDefault(); this.begin(); return; }
      if (!this.started) return;
      if (event.target instanceof HTMLButtonElement && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'KeyW'].includes(event.code)) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
      if (event.repeat) return;
      if (event.code === 'Escape') { this.setPaused(!this.paused); return; }
      if (event.code === 'Enter' && this.paused) { this.setPaused(false); return; }
      if (event.code === 'KeyR') { this.restart(); return; }
      if (event.code === 'F2' && import.meta.env.DEV) { event.preventDefault(); this.debugVisible = !this.debugVisible; return; }
      if (this.paused) return;
      this.held.add(event.code);
      if (['Space', 'KeyW', 'ArrowUp'].includes(event.code)) this.jumpQueued = true;
    };
    const keyup = (event: KeyboardEvent) => this.held.delete(event.code);
    const blur = () => { this.held.clear(); this.jumpQueued = false; if (this.started) this.setPaused(true); };
    const visibility = () => { if (document.hidden) blur(); };
    dom('start-button').addEventListener('click', begin);
    dom('resume-button').addEventListener('click', resume);
    dom('restart-button').addEventListener('click', restart);
    dom('pause-button').addEventListener('click', pause);
    dom('sound-button').addEventListener('click', sound);
    window.addEventListener('keydown', keydown); window.addEventListener('keyup', keyup);
    window.addEventListener('blur', blur); document.addEventListener('visibilitychange', visibility);
    this.game.canvas.tabIndex = 0;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const [id, handler] of [['start-button', begin], ['resume-button', resume], ['restart-button', restart], ['pause-button', pause], ['sound-button', sound]] as const) dom(id).removeEventListener('click', handler);
      window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', visibility);
      this.music?.destroy(); delete window.__soldierBob;
    });
    if (import.meta.env.DEV) window.__soldierBob = {
      snapshot: () => this.snapshot(),
      advance: (seconds, move = 0, jump = false) => {
        for (let i = 0; i < Math.round(seconds / STEP); i++) this.world.step(STEP, { move, jump: jump && i === 0 });
        this.world.drainEvents(); this.renderWorld(0); return this.snapshot();
      },
      scenario: name => this.scenario(name),
      live: () => { this.manual = false; this.clock.reset(); },
    };
    this.renderWorld(0);
  }
  private begin() {
    if (this.started) return;
    this.started = true; this.clock.reset();
    dom('start-screen').hidden = true;
    this.sound.unlock(); this.music?.play(); this.game.canvas.focus();
    this.message('Your helmet is your best weapon.', 3);
  }
  private setPaused(paused: boolean) {
    if (this.paused !== paused && this.cache.audio.exists('pause.mp3')) this.sound.play('pause.mp3', { volume: 0.22 });
    this.paused = paused; this.clock.reset(); this.held.clear(); this.jumpQueued = false;
    dom('pause-screen').hidden = !paused;
    dom('pause-button').textContent = paused ? 'Resume' : 'Pause';
    if (paused) { this.music?.pause(); dom('resume-button').focus(); }
    else { this.music?.resume(); this.game.canvas.focus(); }
  }
  private restart() {
    this.world.reset(); this.clock.reset(); this.held.clear(); this.jumpQueued = false;
    for (const image of this.images.values()) image.destroy(); this.images.clear();
    for (const effect of this.effects) effect.sprite.destroy(); this.effects = [];
    for (const flash of this.flashes) { flash.circle.destroy(); flash.text?.destroy(); } this.flashes = [];
    this.setPaused(false); this.message('Fresh field. Same helmet.', 2);
    this.renderWorld(0);
  }
  private message(text: string, seconds: number) {
    dom('field-message').textContent = text; dom('field-message').classList.add('visible');
    this.messageUntil = this.world.time + seconds;
  }
  private paint(image: Phaser.GameObjects.Image | undefined, texture: string, frameId: number, px: number, py: number, scaleX: number, scaleY: number, flip = false, rotation = 0) {
    const frame = manifest.textures[texture].sprites[String(frameId)];
    image ??= this.add.image(0, 0, texture, String(frameId));
    image.setTexture(texture, String(frameId));
    const cx = frame.centerX * scaleX * (flip ? -1 : 1), cy = frame.centerY * scaleY;
    image.setPosition(x(px + cx), y(py + cy));
    image.setDisplaySize(frame.width * Math.abs(scaleX) * PPU, frame.height * Math.abs(scaleY) * PPU);
    image.setFlipX((scaleX < 0) !== flip).setFlipY(scaleY < 0).setRotation(rotation);
    return image;
  }
  private sample(clipName: string, age: number, speed = 1): Key {
    const clip = manifest.clips[clipName], time = (age * speed) % clip.duration;
    let key = clip.keys[0];
    for (const candidate of clip.keys) if (candidate.time <= time) key = candidate;
    return key;
  }
  private actorImage(actor: Actor, texture: string, frame: number, scale: number, flip: boolean, rotation = 0, depth = 20) {
    const image = this.paint(this.images.get(actor.id), texture, frame, actor.x, actor.y, scale, scale, flip, rotation).setDepth(depth);
    this.images.set(actor.id, image); return image;
  }
  private processEvents(events: GameEvent[]) {
    for (const event of events) {
      if (event.type === 'hit') { this.message('Back on your feet.', 1.8); continue; }
      if (this.cache.audio.exists(SOUND[event.type])) this.sound.play(SOUND[event.type], { volume: event.type === 'deflect' ? 0.34 : 0.24 });
      if (event.type === 'jump') continue;
      if (event.type === 'deflect' || event.type === 'shot') {
        const circle = this.add.circle(x(event.x), y(event.y), event.type === 'deflect' ? 16 : 9, 0xfff1b3, 0.8).setDepth(60);
        const text = event.type === 'deflect' ? this.add.text(x(event.x), y(event.y) - 25, '+100', { fontFamily: 'monospace', fontSize: '19px', color: '#fff2bd', stroke: '#172326', strokeThickness: 4 }).setOrigin(0.5).setDepth(61) : undefined;
        this.flashes.push({ circle, text, age: 0, life: 0.45 });
      } else {
        const clip = event.type === 'stomp' ? 'enemySquashed' : 'Explosion';
        const key = this.sample(clip, 0);
        const scale = event.type === 'plane-destroyed' ? 2 : event.type === 'stomp' ? 0.5 : 0.6;
        const sprite = this.paint(undefined, key.texture, key.frame, event.x, event.y, scale, scale).setDepth(55);
        this.effects.push({ sprite, clip, age: 0, duration: event.type === 'stomp' ? 0.8 : 0.9, x: event.x, y: event.y, scale });
      }
    }
  }
  update(_time: number, delta: number) {
    if (this.started && !this.paused && !this.manual) {
      this.clock.advance(delta / 1000, () => {
        const move = Number(this.held.has('KeyD') || this.held.has('ArrowRight')) - Number(this.held.has('KeyA') || this.held.has('ArrowLeft'));
        this.world.step(STEP, { move, jump: this.jumpQueued });
        this.jumpQueued = false;
        this.processEvents(this.world.drainEvents());
      });
    }
    this.renderWorld(this.started && !this.paused && !this.manual ? Math.min(delta / 1000, 0.05) : 0);
  }
  private renderWorld(dt: number) {
    if (!this.playerImage) return;
    const p = this.world.player;
    const playerKey = this.sample(!p.grounded ? 'jumping' : Math.abs(p.vx) > 0.3 ? 'character_run' : 'idle', this.world.time, Math.abs(p.vx) > 0.3 ? 2 : 1);
    this.paint(this.playerImage, playerKey.texture, playerKey.frame, p.x, p.y, 0.627926, 0.627926, p.facing < 0);
    this.playerImage.setVisible(!p.respawnAt).setAlpha(this.world.time < p.protectedUntil && Math.floor(this.world.time * 12) % 2 ? 0.3 : 1);
    for (const turret of this.turrets) {
      const key = this.sample('turret', this.world.time);
      const source = turret.source;
      this.paint(turret.image, key.texture, key.frame, source.x, source.y, source.scaleX, source.scaleY);
    }
    const active = new Set<number>();
    for (const enemy of this.world.enemies) {
      const key = this.sample('enemyMove', enemy.age, 0.43);
      this.actorImage(enemy, key.texture, key.frame, 0.5, enemy.facing > 0, 0, 15); active.add(enemy.id);
    }
    for (const plane of this.world.planes) {
      const key = this.sample('plane', plane.age, 3.3);
      this.actorImage(plane, PLANE, key.frame, 3.90064, plane.facing > 0, 0, 10); active.add(plane.id);
    }
    for (const rocket of this.world.rockets) {
      const key = this.sample('rocket', rocket.age, 2.63);
      this.actorImage(rocket, ROCKET, key.frame, 0.65, false, Math.atan2(-rocket.vy, rocket.vx) + Math.PI, 30)
        .setTint(rocket.returned ? 0xe7ffd4 : 0xffffff); active.add(rocket.id);
    }
    for (const shot of this.world.artillery) {
      this.actorImage(shot, ROCKET, 21300000, 0.18, false, Math.PI / 2, 30); active.add(shot.id);
    }
    for (const [id, image] of this.images) if (!active.has(id)) { image.destroy(); this.images.delete(id); }
    for (const effect of this.effects) {
      effect.age += dt; const key = this.sample(effect.clip, effect.age);
      this.paint(effect.sprite, key.texture, key.frame, effect.x, effect.y, effect.scale, effect.scale);
      if (effect.age > effect.duration) effect.sprite.destroy();
    }
    this.effects = this.effects.filter(effect => effect.age <= effect.duration);
    for (const flash of this.flashes) {
      flash.age += dt; flash.circle.setAlpha(Math.max(0, 1 - flash.age / flash.life));
      flash.text?.setY(flash.circle.y - 25 - flash.age * 35).setAlpha(Math.max(0, 1 - flash.age / flash.life));
      if (flash.age > flash.life) { flash.circle.destroy(); flash.text?.destroy(); }
    }
    this.flashes = this.flashes.filter(flash => flash.age <= flash.life);
    dom('score').textContent = String(this.world.score).padStart(6, '0');
    dom('returns').textContent = String(this.world.returns);
    if (this.world.time > this.messageUntil) dom('field-message').classList.remove('visible');
    this.drawDebug();
  }
  private drawDebug() {
    this.debug.clear(); if (!this.debugVisible) return;
    this.debug.lineStyle(1, 0x35f5ff, 0.85);
    for (const polygon of manifest.config.terrain) this.debug.strokePoints(polygon.points.map(p => new Phaser.Math.Vector2(x(p.x), y(p.y))), true);
    const body = this.world.playerBox(); this.debug.strokeRect(x(body.x - body.halfX), y(body.y + body.halfY), body.halfX * 2 * PPU, body.halfY * 2 * PPU);
    const helmet = this.world.helmet(); this.debug.lineStyle(1, 0xffed96); this.debug.strokeCircle(x(helmet.x), y(helmet.y), TUNING.helmetRadius * PPU);
    for (const rocket of this.world.rockets) {
      const speed = Math.hypot(rocket.vx, rocket.vy) || 1;
      this.debug.strokeCircle(x(rocket.x + rocket.vx / speed * TUNING.rocketTipOffset), y(rocket.y + rocket.vy / speed * TUNING.rocketTipOffset), TUNING.rocketRadius * PPU);
    }
  }
  snapshot() {
    return { started: this.started, paused: this.paused, time: this.world.time, score: this.world.score,
      returns: this.world.returns, stomps: this.world.stomps, hits: this.world.hits, destroyedPlanes: this.world.destroyedPlanes,
      player: { ...this.world.player }, enemies: this.world.enemies.map(e => ({ ...e })),
      planes: this.world.planes.map(p => ({ ...p })), rockets: this.world.rockets.map(r => ({ ...r })),
      artillery: this.world.artillery.length, images: this.images.size };
  }
  private scenario(name: string) {
    this.begin(); this.restart(); this.manual = true; this.world.spawning = false;
    this.world.enemies = []; this.world.planes = []; this.world.rockets = [];
    if (name === 'deflect') {
      this.world.addPlane(this.world.player.x, 8, 0);
      this.world.addRocket(this.world.player.x, 1, 0, -18);
    } else if (name === 'stomp') {
      this.world.player.y = -2; this.world.player.vy = -12;
      this.world.addEnemy(this.world.player.x - 0.1, -6.75);
    } else if (name === 'body') this.world.addRocket(this.world.player.x - 3, this.world.player.y - 0.4, 18, 0);
    this.renderWorld(0); return this.snapshot();
  }
}

new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: WIDTH, height: HEIGHT,
  backgroundColor: '#ffb77a', pixelArt: true, roundPixels: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  audio: { disableWebAudio: false }, scene: Field,
});
