import Phaser from 'phaser';
import baseline from './generated/baseline.json';
import { Simulation, FixedClock, STEP, TUNING } from './simulation.ts';
import type { Actor, GameEvent, Rocket, WorldConfig } from './simulation.ts';
import { actorSheets, ANIMATION_SPEED, combine, cycleFrame, sampleAnimation, scenery, terrain, TROOP_HEIGHT_SCALE, turretFrame, water } from './art.ts';
import { burstFrame, impactBurst, PixelFeedback, planeBursts, type PlaneBurst } from './feedback.ts';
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
const TURRET = 'Visual/environment/turret.png';
const EXPLOSION = 'Visual/environment/explosion.png';
const REMASTERED_JUMP_FRAME = 21300014;
const GUIDE_CLIPS = { bob: 'idle', jump: 'jumping', troop: 'enemyMove', plane: 'plane', rocket: 'rocket', turret: 'turret' };
const RETURN_SPIN = 2.5 * 2 * Math.PI; // radians per second
const rocketHeading = (rocket: Rocket) => Math.atan2(-rocket.vy, rocket.vx) + Math.PI;
const SOUND = { jump: 'jump.wav', stomp: 'squash.wav', deflect: 'metal.wav', hit: 'explosion.mp3', explosion: 'explosion.mp3', shot: 'metal.wav', 'plane-destroyed': 'explosion.mp3' };

type Effect = { sprite: Phaser.GameObjects.Image; start: number } & (
  { clip: 'plane' } |
  { clip: 'enemySquashed'; x: number; y: number } |
  { clip: 'Explosion'; x: number; y: number; burst: PlaneBurst; kind: 'impact' | 'aircraft' | 'secondary' }
);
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
  private rocketMotion = new WeakMap<Rocket, { launchAngle: number; spin?: { start: number; rate: number } }>();
  private upgraded = true;
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private artKeys = new Set<string>();
  private originalEnvironment: Phaser.GameObjects.Image[] = [];
  private upgradedEnvironment: Phaser.GameObjects.Image[] = [];
  private waterImage!: Phaser.GameObjects.Image;
  private feedback!: PixelFeedback;
  private grounded = false;
  private landingUntil = 0;
  private helmetUntil = 0;
  private shield!: Phaser.GameObjects.Graphics;
  private turrets: { image: Phaser.GameObjects.Image; source: Manifest['staticSprites'][number]; firedAt: number }[] = [];
  private playerImage!: Phaser.GameObjects.Image;
  private debug!: Phaser.GameObjects.Graphics;
  private debugVisible = false;
  private effects: Effect[] = [];
  private flashes: { circle: Phaser.GameObjects.Rectangle; text?: Phaser.GameObjects.Text; age: number; life: number }[] = [];
  private music?: Phaser.Sound.BaseSound;
  private messageUntil = 0;
  constructor() { super('Field'); }
  preload() {
    const splash = dom('splash'), bar = dom('load-bar'), label = dom('load-label'), percent = dom('load-percent');
    const showProgress = (progress: number) => {
      const value = Math.round(progress * 100);
      splash.style.setProperty('--loaded', value + '%');
      bar.setAttribute('aria-valuenow', String(value));
      label.textContent = value === 100 ? 'Preparing field' : 'Loading assets';
      percent.textContent = value + '%';
    };
    const showError = (file: Phaser.Loader.File) => {
      if (file.type === 'image') splash.classList.add('failed');
      else dom('status-text').textContent = 'Some sounds couldn’t load. You can still play.';
    };
    this.load.on('progress', showProgress);
    this.load.on('loaderror', showError);
    this.load.once('complete', () => {
      this.load.off('progress', showProgress);
      this.load.off('loaderror', showError);
    });
    for (const [key, texture] of Object.entries(manifest.textures)) this.load.image(key, texture.url);
    for (const file of ['bgm.mp3', 'jump.wav', 'squash.wav', 'metal.wav', 'explosion.mp3', 'pause.mp3']) this.load.audio(file, manifest.media['Music & Audio/' + file]);
  }
  create() {
    if (Object.keys(manifest.textures).some(key => !this.textures.exists(key))) {
      dom('splash').classList.add('failed');
      return;
    }
    for (const [key, texture] of Object.entries(manifest.textures)) {
      for (const [id, frame] of Object.entries(texture.sprites)) {
        const r = frame.rect;
        this.textures.get(key).add(id, 0, r.x, r.y, r.width, r.height);
      }
    }
    for (const sheet of actorSheets()) {
      const key = 'upgrade:' + sheet.source;
      const texture = this.textures.addCanvas(key, combine(sheet.frames))!;
      const { width, height } = sheet.frames[0];
      sheet.frames.forEach((_, i) => texture.add(String(21300000 + i * 2), 0, i * width, 0, width, height));
      this.artKeys.add(sheet.source);
    }
    this.textures.addCanvas('upgrade:scenery', scenery());
    this.textures.addCanvas('upgrade:terrain', terrain(manifest.config.terrain, x, y));
    for (let i = 0; i < 8; i++) this.textures.addCanvas('upgrade:water' + i, water(i));
    const layer = (key: string, depth: number) => this.add.image(0, 0, key).setOrigin(0).setDisplaySize(WIDTH, HEIGHT).setDepth(depth);
    this.upgradedEnvironment.push(layer('upgrade:scenery', -103), layer('upgrade:terrain', 0));
    this.waterImage = layer('upgrade:water0', -1); this.upgradedEnvironment.push(this.waterImage);
    for (const sprite of manifest.staticSprites) {
      const image = this.paint(undefined, sprite.texture, sprite.frame, sprite.x, sprite.y, sprite.scaleX, sprite.scaleY)
        .setDepth(sprite.depth).setTint(sprite.tint);
      if (sprite.name === 'icon') this.turrets.push({ image, source: sprite, firedAt: -Infinity });
      else { this.originalEnvironment.push(image); image.setVisible(false); }
    }
    this.playerImage = this.paint(undefined, PLAYER, 21300000, this.world.player.x, this.world.player.y, 0.627926, 0.627926).setDepth(20);
    this.debug = this.add.graphics().setDepth(100);
    this.feedback = new PixelFeedback(this);
    this.shield = this.add.graphics().setDepth(21);
    if (this.cache.audio.exists('bgm.mp3')) this.music = this.sound.add('bgm.mp3', { loop: true, volume: 0.22 });
    const start = dom<HTMLButtonElement>('start-button');
    const how = dom('how-button'), instructions = dom<HTMLDialogElement>('how-to-play');
    const classic = dom<HTMLInputElement>('graphics-classic'), remastered = dom<HTMLInputElement>('graphics-remastered');
    const idle = manifest.clips.idle.keys[0];
    dom<HTMLImageElement>('preview-classic').src = this.textures.getBase64(idle.texture, String(idle.frame));
    dom<HTMLImageElement>('preview-remastered').src = this.textures.getBase64('upgrade:' + idle.texture, String(idle.frame));
    remastered.checked = this.upgraded;
    this.game.events.once(Phaser.Core.Events.POST_RENDER, () => {
      dom('loading').hidden = true;
      dom('start-screen').hidden = false;
      start.disabled = false;
    });
    const resume = () => this.setPaused(false);
    const restart = () => this.restart();
    const pause = () => { if (this.started) this.setPaused(!this.paused); };
    const sound = () => {
      this.sound.mute = !this.sound.mute;
      dom('sound-button').textContent = this.sound.mute ? 'Sound off' : 'Sound on';
      dom('sound-button').setAttribute('aria-pressed', String(this.sound.mute));
      this.game.canvas.focus();
    };
    const setArtwork = (upgraded: boolean) => {
      this.upgraded = upgraded;
      (upgraded ? remastered : classic).checked = true;
      dom('art-button').textContent = this.upgraded ? 'Art: Remaster' : 'Art: Original';
      dom('art-button').setAttribute('aria-pressed', String(!this.upgraded));
      for (const image of this.originalEnvironment) image.setVisible(!this.upgraded);
      for (const image of this.upgradedEnvironment) image.setVisible(this.upgraded);
      this.feedback.clear(); this.renderWorld(0);
      if (this.started) this.game.canvas.focus();
    };
    const effects = () => {
      this.reduced = !this.reduced;
      dom('effects-button').textContent = this.reduced ? 'Effects: Reduced' : 'Effects: Full';
      dom('effects-button').setAttribute('aria-pressed', String(this.reduced));
      this.feedback.clear(); this.game.canvas.focus();
    };
    dom('effects-button').textContent = this.reduced ? 'Effects: Reduced' : 'Effects: Full';
    dom('effects-button').setAttribute('aria-pressed', String(this.reduced));
    const keydown = (event: KeyboardEvent) => {
      if (!this.started) {
        // Let focused menu controls and the modal handle their own activation keys.
        if (event.code === 'Enter' && !event.repeat && !instructions.open && event.target === document.body) {
          event.preventDefault();
          start.click();
        }
        return;
      }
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
    const controls = new AbortController();
    const options = { signal: controls.signal };
    start.addEventListener('click', () => this.begin(), options);
    let guideUpgraded: boolean | undefined;
    how.addEventListener('click', () => {
      if (guideUpgraded !== this.upgraded) {
        this.setGuideArtwork(instructions);
        guideUpgraded = this.upgraded;
      }
      instructions.showModal();
    }, options);
    dom('back-button').addEventListener('click', () => instructions.close(), options);
    instructions.addEventListener('close', () => how.focus(), options);
    classic.addEventListener('change', () => setArtwork(false), options);
    remastered.addEventListener('change', () => setArtwork(true), options);
    dom('resume-button').addEventListener('click', resume, options);
    dom('restart-button').addEventListener('click', restart, options);
    dom('pause-button').addEventListener('click', pause, options);
    dom('sound-button').addEventListener('click', sound, options);
    dom('art-button').addEventListener('click', () => setArtwork(!this.upgraded), options);
    dom('effects-button').addEventListener('click', effects, options);
    window.addEventListener('keydown', keydown, options); window.addEventListener('keyup', keyup, options);
    window.addEventListener('blur', blur, options); document.addEventListener('visibilitychange', visibility, options);
    this.game.canvas.tabIndex = 0;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      controls.abort();
      this.music?.destroy(); delete window.__soldierBob;
    });
    if (import.meta.env.DEV) window.__soldierBob = {
      snapshot: () => this.snapshot(),
      advance: (seconds, move = 0, jump = false) => {
        for (let i = 0; i < Math.round(seconds / STEP); i++) {
          this.world.step(STEP, { move, jump: jump && i === 0 });
          this.processEvents(this.world.drainEvents()); this.renderWorld(STEP);
        }
        return this.snapshot();
      },
      scenario: name => this.scenario(name),
      live: () => { this.manual = false; this.clock.reset(); },
    };
    this.renderWorld(0);
  }
  private setGuideArtwork(guide: HTMLDialogElement) {
    // Share a single pose across every occurrence of an actor in the diagram.
    for (const [actor, clip] of Object.entries(GUIDE_CLIPS)) {
      const images = guide.querySelectorAll(`image[data-actor="${actor}"]`);
      if (!images.length) continue;
      const { texture, frame } = manifest.clips[clip].keys[0];
      const pose = this.upgraded && actor === 'jump' ? REMASTERED_JUMP_FRAME : frame;
      const src = actor === 'bob'
        ? dom<HTMLImageElement>(this.upgraded ? 'preview-remastered' : 'preview-classic').src
        : this.textures.getBase64(this.upgraded ? 'upgrade:' + texture : texture, String(pose));
      images.forEach(image => image.setAttribute('href', src));
    }
  }
  private begin() {
    if (this.started) return;
    this.started = true; this.clock.reset();
    dom('start-screen').hidden = true;
    dom('splash').hidden = true;
    dom('field').inert = false;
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
    for (const turret of this.turrets) turret.firedAt = -Infinity;
    for (const image of this.images.values()) image.destroy(); this.images.clear();
    for (const effect of this.effects) effect.sprite.destroy(); this.effects = [];
    for (const flash of this.flashes) { flash.circle.destroy(); flash.text?.destroy(); } this.flashes = [];
    this.feedback.clear(); this.shield.clear(); this.grounded = false; this.landingUntil = this.helmetUntil = 0;
    this.setPaused(false); this.message('Fresh field. Same helmet.', 2);
    this.renderWorld(0);
  }
  private message(text: string, seconds: number) {
    dom('field-message').textContent = text; dom('field-message').classList.add('visible');
    this.messageUntil = this.world.time + seconds;
  }
  private paint(image: Phaser.GameObjects.Image | undefined, texture: string, frameId: number, px: number, py: number, scaleX: number, scaleY: number, flip = false, rotation = 0) {
    // Extra remaster frames share the original first pose's display bounds.
    const fixedSize = this.upgraded && (texture === PLANE || texture === ENEMY || texture === TURRET);
    const frame = manifest.textures[texture].sprites[String(fixedSize ? 21300000 : frameId)];
    const key = this.upgraded && this.artKeys.has(texture) ? 'upgrade:' + texture : texture;
    image ??= this.add.image(0, 0, key, String(frameId));
    image.setTexture(key, String(frameId));
    const cx = frame.centerX * scaleX * (flip ? -1 : 1), cy = frame.centerY * scaleY;
    image.setPosition(x(px + cx), y(py + cy));
    image.setDisplaySize(frame.width * Math.abs(scaleX) * PPU, frame.height * Math.abs(scaleY) * PPU);
    image.setFlipX((scaleX < 0) !== flip).setFlipY(scaleY < 0).setRotation(rotation);
    return image;
  }
  private sample(clipName: string, age: number, speed = 1, reverse = false): Key {
    return sampleAnimation(manifest.clips[clipName], age, speed, reverse);
  }
  private animationFrame(name: 'enemyMove' | 'plane' | 'rocket', age: number) {
    if (this.upgraded) return 21300000 + 2 * cycleFrame(name, age);
    return this.sample(name, age, ANIMATION_SPEED[name]).frame;
  }
  private actorImage(actor: Actor, texture: string, frame: number, scale: number, flip: boolean, rotation = 0, depth = 20) {
    const image = this.paint(this.images.get(actor.id), texture, frame, actor.x, actor.y, scale, scale, flip, rotation).setDepth(depth);
    this.images.set(actor.id, image); return image;
  }
  private processEvents(events: GameEvent[]) {
    // Sample on fixed steps so contact between renders starts the tumble at
    // the same instant. Weak keys let each record expire with its projectile.
    for (const rocket of this.world.rockets) {
      let motion = this.rocketMotion.get(rocket);
      if (!motion) {
        motion = { launchAngle: rocketHeading(rocket) };
        this.rocketMotion.set(rocket, motion);
      }
      if (rocket.returned) motion.spin ??= { start: rocket.age, rate: rocket.vx < 0 ? -RETURN_SPIN : RETURN_SPIN };
    }
    for (const [index, event] of events.entries()) {
      if (this.upgraded && !this.reduced) this.feedback.burst(x(event.x), y(event.y - (event.type === 'jump' ? TUNING.playerHalfY : 0)),
        event.type === 'deflect' || event.type === 'shot' ? 'spark' : event.type === 'hit' || event.type === 'plane-destroyed' || event.type === 'explosion' ? 'hit' : event.type === 'stomp' ? 'stomp' : 'dust');
      // The hit and the destruction arrive on the same step. Play one
      // lower-pitched detonation instead of stacking identical audio.
      const aircraftHit = event.type === 'explosion' && events[index + 1]?.type === 'plane-destroyed';
      if (!aircraftHit && this.cache.audio.exists(SOUND[event.type])) {
        const sound = event.type === 'plane-destroyed' ? { volume: 0.32, rate: 0.8 }
          : { volume: event.type === 'deflect' ? 0.34 : event.type === 'jump' ? 0.16 : 0.24,
              rate: event.type === 'stomp' ? 0.85 : event.type === 'deflect' ? 1.15 : 1 };
        this.sound.play(SOUND[event.type], sound);
      }
      if (event.type === 'hit') { this.message('Back on your feet.', 1.8); continue; }
      if (event.type === 'deflect') this.helmetUntil = this.world.time + 0.16;
      if (event.type === 'shot' && this.turrets.length) {
        // The muzzle marker is slightly offset from the matching icon.
        const mount = this.turrets.reduce((a, b) =>
          Math.abs(a.source.x - event.x) < Math.abs(b.source.x - event.x) ? a : b);
        mount.firedAt = this.world.time;
        if (this.upgraded) continue;
      }
      if (event.type === 'jump') continue;
      if (event.type === 'deflect' || event.type === 'shot') {
        const circle = this.add.rectangle(x(event.x), y(event.y), this.reduced ? 4 : 10, this.reduced ? 4 : 10, 0xfff1b3, 0.8).setDepth(60);
        const text = event.type === 'deflect' ? this.add.text(x(event.x), y(event.y) - 25, 'RETURN +100', { fontFamily: 'BobPixel, monospace', fontSize: '12px', color: '#fff2bd', stroke: '#172326', strokeThickness: 4 }).setOrigin(0.5).setDepth(61) : undefined;
        this.flashes.push({ circle, text, age: 0, life: 0.45 });
      } else if (event.type === 'stomp') {
        const key = this.sample('enemySquashed', 0);
        const sprite = this.add.image(0, 0, key.texture, String(key.frame)).setDepth(55).setOrigin(0.5, 1);
        this.effects.push({ sprite, clip: 'enemySquashed', start: this.world.time, x: event.x, y: event.y - 0.45 });
      } else {
        if (event.type === 'plane-destroyed' && this.upgraded && !this.reduced) {
          // Hand the last rendered pose to the effect until the fire covers it.
          const hull = this.images.get(event.id);
          if (hull) {
            this.images.delete(event.id);
            hull.setTint(0xffc37b);
            this.effects.push({ clip: 'plane', sprite: hull, start: this.world.time });
          }
        }
        const bursts = event.type === 'plane-destroyed' ? planeBursts(event.facing) : [impactBurst];
        for (const [i, burst] of bursts.entries()) {
          if (i && (this.reduced || !this.upgraded)) break;
          const kind = i ? 'secondary' : event.type === 'plane-destroyed' ? 'aircraft' : 'impact';
          // Keep the aerial fire behind live rockets and the player.
          const sprite = this.add.image(0, 0, EXPLOSION, '21300000').setDepth(kind === 'impact' ? 55 : 12).setVisible(false);
          this.effects.push({ sprite, clip: 'Explosion', start: this.world.time, x: event.x, y: event.y, burst, kind });
        }
      }
    }
  }
  private renderEffect(effect: Effect) {
    const age = this.world.time - effect.start;
    const { sprite, clip } = effect;
    if (clip === 'plane') {
      if (age >= 0.16 || this.reduced || !this.upgraded) return false;
      sprite.setAlpha(0.9 * (1 - age / 0.16));
      return true;
    }
    if (clip === 'enemySquashed') {
      if (age >= (this.reduced ? 0.15 : 0.3)) return false;
      const key = this.sample(clip, age * (this.upgraded ? 2.8 : 1));
      this.paint(sprite, key.texture, key.frame, effect.x, effect.y, 0.5, 0.5);
      return true;
    }
    const { burst, kind } = effect;
    if (kind === 'secondary' && (!this.upgraded || this.reduced)) return false;
    if (age >= (this.reduced ? 0.15 : this.upgraded ? burst.delay + burst.duration : 0.45)) return false;
    if (age < burst.delay) return true;
    sprite.setVisible(true).setAlpha(1);
    if (!this.upgraded) {
      const scale = kind === 'aircraft' ? 2 : 0.6;
      this.paint(sprite, EXPLOSION, this.sample(clip, age).frame, effect.x, effect.y, scale, scale);
    } else {
      // Reduced motion gets one cooling fireball without the white flash.
      const frame = this.reduced ? 5 : burstFrame(burst, age);
      if (this.reduced) sprite.setAlpha(1 - age / 0.15);
      const width = 192 * burst.scale;
      sprite.setTexture('upgrade:' + EXPLOSION, String(21300000 + 2 * frame))
        .setPosition(x(effect.x) + burst.dx, y(effect.y) + burst.dy)
        .setDisplaySize(width, width / 2);
    }
    return true;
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
    const marching = p.grounded && Math.abs(p.vx) > 0.3;
    const playerKey = { ...this.sample(!p.grounded ? 'jumping' : marching ? 'character_run' : 'idle', this.world.time, marching ? ANIMATION_SPEED.run : 1, this.upgraded && marching) };
    if (this.upgraded && !p.grounded) playerKey.frame = REMASTERED_JUMP_FRAME;
    // Keep eyes open except for a brief blink, rather than holding the closed
    // pose for a full second as the original two-key idle clip does.
    if (this.upgraded && p.grounded && Math.abs(p.vx) <= 0.3) playerKey.frame = this.world.time % 3.2 > 3.08 ? 21300002 : 21300000;
    this.paint(this.playerImage, playerKey.texture, playerKey.frame, p.x, p.y, 0.627926, 0.627926, p.facing < 0);
    if (dt && p.grounded && !this.grounded && !p.respawnAt && this.world.time > 0.1) {
      this.landingUntil = this.world.time + 0.1;
      if (this.upgraded && !this.reduced) this.feedback.burst(x(p.x), y(p.y - TUNING.playerHalfY), 'dust');
      if (this.upgraded && this.cache.audio.exists('squash.wav')) this.sound.play('squash.wav', { volume: 0.055, rate: 0.7 });
    }
    this.grounded = p.grounded;
    if (this.upgraded && !this.reduced && this.world.time < this.landingUntil) {
      const h = this.playerImage.displayHeight;
      this.playerImage.setDisplaySize(this.playerImage.displayWidth * 1.08, h * 0.9).setY(this.playerImage.y + h * 0.05);
    }
    this.playerImage.setVisible(!p.respawnAt).setAlpha(!this.reduced && this.world.time < p.protectedUntil && Math.floor(this.world.time * 8) % 2 ? 0.5 : 1);
    this.playerImage.setTint(this.upgraded && this.world.time < this.helmetUntil ? 0xfff0bd : 0xffffff);
    this.shield.clear();
    if (!p.respawnAt && this.world.time < p.protectedUntil) {
      this.shield.lineStyle(2, 0xa8d7ce, 0.8);
      this.shield.strokeRect(Math.round(x(p.x) - 23), Math.round(y(p.y) - 25), 46, 49);
    }
    this.waterImage.setTexture('upgrade:water' + (this.reduced ? 0 : Math.floor(this.world.time * 6) % 8));
    this.feedback.update(dt);
    for (const { image, source, firedAt } of this.turrets) {
      const frame = this.upgraded
        ? 21300000 + 2 * (this.reduced ? 0 : turretFrame(this.world.time, this.world.time - firedAt))
        : this.sample('turret', this.world.time).frame;
      this.paint(image, TURRET, frame, source.x, source.y, source.scaleX, source.scaleY);
      if (this.upgraded && !this.reduced) {
        this.feedback.muzzleFlash(image.x, image.y - image.displayHeight / 2 + 5, this.world.time - firedAt);
      }
    }
    const active = new Set<number>();
    for (const enemy of this.world.enemies) {
      const sprite = this.actorImage(enemy, ENEMY, this.animationFrame('enemyMove', enemy.age), 0.5, enemy.facing > 0, 0, 15);
      // The original frame is shorter than the collision box. Grow either
      // sprite up from the actual soles so every roll pose touches the bank.
      const box = this.world.enemyBox(enemy);
      if (this.upgraded) sprite.displayHeight *= TROOP_HEIGHT_SCALE;
      sprite.setOrigin(0.5, 1).setY(y(box.y - box.halfY));
      active.add(enemy.id);
    }
    for (const plane of this.world.planes) {
      this.actorImage(plane, PLANE, this.animationFrame('plane', plane.age), 3.90064, plane.facing > 0, 0, 10); active.add(plane.id);
    }
    for (const rocket of this.world.rockets) {
      const motion = this.rocketMotion.get(rocket);
      const angle = !this.reduced && motion?.spin
        ? motion.launchAngle + (rocket.age - motion.spin.start) * motion.spin.rate
        : rocketHeading(rocket);
      this.actorImage(rocket, ROCKET, this.animationFrame('rocket', rocket.age), 0.65, false, angle, 30)
        .setTint(rocket.returned ? 0xe7ffd4 : 0xffffff); active.add(rocket.id);
    }
    for (const shot of this.world.artillery) {
      this.actorImage(shot, ROCKET, 21300000, 0.18, false, Math.PI / 2, 30); active.add(shot.id);
    }
    for (const [id, image] of this.images) if (!active.has(id)) { image.destroy(); this.images.delete(id); }
    this.effects = this.effects.filter(effect => {
      if (this.renderEffect(effect)) return true;
      effect.sprite.destroy();
      return false;
    });
    for (const flash of this.flashes) {
      flash.age += dt; flash.circle.setAlpha(Math.max(0, 1 - flash.age / flash.life));
      flash.text?.setY(flash.circle.y - 25 - (this.reduced ? 0 : flash.age * 35)).setAlpha(Math.max(0, 1 - flash.age / flash.life));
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
    const frameOf = (actor: Actor) => (Number(this.images.get(actor.id)!.frame.name) - 21300000) / 2;
    return { started: this.started, paused: this.paused, time: this.world.time, score: this.world.score,
      returns: this.world.returns, stomps: this.world.stomps, hits: this.world.hits, destroyedPlanes: this.world.destroyedPlanes,
      player: { ...this.world.player }, enemies: this.world.enemies.map(e => ({ ...e })),
      planes: this.world.planes.map(p => ({ ...p })), rockets: this.world.rockets.map(r => ({ ...r })),
      artillery: this.world.artillery.length, images: this.images.size,
      presentation: { upgraded: this.upgraded, reduced: this.reduced, particles: this.feedback.count, effects: this.effects.length, flashes: this.flashes.length,
        water: this.waterImage.texture.key, playerTexture: this.playerImage.texture.key,
        rocketAngles: this.world.rockets.map(r => this.images.get(r.id)!.rotation),
        turrets: this.turrets.map(({ image }) => ({
          x: image.x, y: image.y, width: image.displayWidth, height: image.displayHeight,
          frame: (Number(image.frame.name) - 21300000) / 2, texture: image.texture.key,
        })),
        blasts: this.effects.flatMap(effect => effect.clip === 'Explosion' ? [{
          kind: effect.kind, visible: effect.sprite.visible, width: effect.sprite.displayWidth,
          frame: (Number(effect.sprite.frame.name) - 21300000) / 2,
        }] : []),
        frames: { troops: this.world.enemies.map(frameOf), planes: this.world.planes.map(frameOf), rockets: this.world.rockets.map(frameOf) },
        squashFeet: this.effects.filter(effect => effect.clip === 'enemySquashed').map(({ sprite }) => ({
          bottom: sprite.getBottomCenter().y, frame: (Number(sprite.frame.name) - 21300000) / 2,
        })),
        enemyFeet: this.world.enemies.map(enemy => {
          const box = this.world.enemyBox(enemy);
          return { bottom: this.images.get(enemy.id)!.getBottomCenter().y, foot: y(box.y - box.halfY) };
        }),
        playerBounds: { width: this.playerImage.displayWidth, height: this.playerImage.displayHeight } } };
  }
  private scenario(name: string) {
    this.begin(); this.restart(); this.manual = true; this.world.spawning = false;
    this.world.enemies = []; this.world.planes = []; this.world.rockets = [];
    if (name === 'deflect') {
      this.world.addPlane(this.world.player.x, 8, 0);
      this.world.addRocket(this.world.player.x, 1, 0, -18);
    } else if (name === 'turret') {
      this.world.player.x = this.world.config.turrets[0].x;
    } else if (name === 'stomp') {
      this.world.player.y = -2; this.world.player.vy = -12;
      this.world.addEnemy(this.world.player.x - 0.1, -6.75);
    } else if (name === 'body') this.world.addRocket(this.world.player.x - 3, this.world.player.y - 0.4, 18, 0);
    else if (name === 'visual') {
      // Settle Bob and both troops on the real banks before taking the capture.
      this.world.addEnemy(7.6, -6.5); this.world.addEnemy(30, -6.5);
      for (let i = 0; i < 60; i++) this.world.step(STEP, { move: 0, jump: false });
      this.world.drainEvents(); this.messageUntil = -Infinity;
      this.world.player.protectedUntil = 0;
      this.world.addPlane(17, 7, 0);
      this.world.addRocket(12, -1.5, -12, -8);
      this.world.addRocket(24, 2.5, -16, -5);
    }
    this.renderWorld(0); return this.snapshot();
  }
}

new Phaser.Game({
  // Phaser 4.2 compares interpolated texture IDs for exact equality. With
  // multiple samplers, rotated rockets lose fragments on some WebGL drivers.
  maxTextures: 1,
  type: Phaser.AUTO, parent: 'game', width: WIDTH, height: HEIGHT,
  backgroundColor: '#ffb77a', pixelArt: true, roundPixels: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  audio: { disableWebAudio: false }, scene: Field,
});
