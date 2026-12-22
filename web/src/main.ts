import Phaser from 'phaser';
import gameData from './game-data.json';
import { Simulation, FixedClock, GRIT_RECOVERY_SECONDS, MAX_GRIT, ROCKET_HITBOX, STEP, TUNING } from './simulation.ts';
import type { Actor, Difficulty, GameEvent, Rocket, WorldConfig } from './simulation.ts';
import { actorSheets, ANIMATION_SPEED, combine, cycleFrame, oneUp, sampleAnimation, scenery, terrain, TROOP_HEIGHT_SCALE, turretFrame, water } from './art.ts';
import { burstFrame, impactBurst, PixelFeedback, planeBursts, type PlaneBurst } from './feedback.ts';
import { mixExplosion } from './explosion-mix.ts';
import { isMobile, LandscapePrompt } from './mobile.ts';
import { TouchControls } from './touch-controls.ts';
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
const manifest = gameData as unknown as Manifest;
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
type SoundCue = { file: string; remastered?: string; volume: number; rate?: number };
const SOUND: Partial<Record<GameEvent['type'], SoundCue>> = {
  jump: { file: 'jump-classic-1.wav', remastered: 'jump-remastered-1.wav', volume: 0.13 },
  land: { file: 'landing-classic-1.wav', remastered: 'landing-remastered-3.wav', volume: 0.10 },
  'one-up': { file: '1up-classic-1.wav', remastered: '1up-remastered-1.wav', volume: 0.18 },
  shot: { file: 'turret-classic-1.wav', remastered: 'turret-remastered-2.wav', volume: 0.20 },
  stomp: { file: 'squash.wav', volume: 0.24, rate: 0.85 },
  deflect: { file: 'metal.wav', volume: 0.34, rate: 1.15 },
};
// Match the title and level tracks at about -37 LUFS after gain.
const MUSIC_VOLUME = { 'menu-classic.mp3': 0.09, 'menu.mp3': 0.08, 'remastered.mp3': 0.08, 'bgm.mp3': 0.22 };

type Effect = { sprite: Phaser.GameObjects.Image; start: number } & (
  { clip: 'plane' } |
  { clip: 'enemySquashed'; x: number; y: number } |
  { clip: 'Explosion'; x: number; y: number; burst: PlaneBurst; kind: 'impact' | 'aircraft' | 'secondary' }
);
type Screen = 'menu' | 'playing' | 'paused' | 'game-over';
type DebugSnapshot = ReturnType<Field['snapshot']>;
declare global {
  interface Window { __soldierBob?: { snapshot: () => DebugSnapshot; hit: () => DebugSnapshot; advance: (seconds: number, move?: number, jump?: boolean) => DebugSnapshot; scenario: (name: string) => DebugSnapshot; live: () => void } }
}

class Field extends Phaser.Scene {
  world = new Simulation(manifest.config);
  private screen: Screen = 'menu';
  private manual = false;
  private clock = new FixedClock();
  private held = new Set<string>();
  private jumpQueued = false;
  private touch?: TouchControls;
  private orientation?: LandscapePrompt;
  private images = new Map<number, Phaser.GameObjects.Image>();
  private rocketMotion = new WeakMap<Rocket, { launchAngle: number; spin?: { start: number; rate: number } }>();
  private classicEntry = document.documentElement.classList.contains('classic-loading');
  private upgraded = !this.classicEntry;
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private artKeys = new Set<string>();
  private originalEnvironment: Phaser.GameObjects.Image[] = [];
  private upgradedEnvironment: Phaser.GameObjects.Image[] = [];
  private waterImage!: Phaser.GameObjects.Image;
  private feedback!: PixelFeedback;
  private landingUntil = 0;
  private helmetUntil = 0;
  private shield!: Phaser.GameObjects.Graphics;
  private turrets: { image: Phaser.GameObjects.Image; source: Manifest['staticSprites'][number]; firedAt: number }[] = [];
  private playerImage!: Phaser.GameObjects.Image;
  private oneUpImage!: Phaser.GameObjects.Image;
  private debug!: Phaser.GameObjects.Graphics;
  private debugVisible = false;
  private effects: Effect[] = [];
  private flashes: { circle: Phaser.GameObjects.Rectangle; text?: Phaser.GameObjects.Text; age: number; life: number }[] = [];
  private music?: Phaser.Sound.BaseSound;
  private gritSlots: HTMLElement[] = [];
  private displayedGrit = -1;
  constructor() { super('Field'); }
  preload() {
    const splash = dom('splash'), bar = dom('load-bar'), label = dom('load-label'), percent = dom('load-percent');
    // Count time spent fetching Phaser toward the minimum, and never outrun actual downloads.
    const fillStart = performance.now();
    const splashStart = performance.getEntriesByName('bob-splash')[0]?.startTime ?? fillStart;
    const fillEnd = splashStart + 1200;
    const menuAt = fillEnd + 150;
    let displayed = -1;
    const updateSplash = () => {
      const now = performance.now();
      const limit = this.reduced || now >= fillEnd ? 1 : (now - fillStart) / (fillEnd - fillStart);
      const value = Math.min(Math.round(this.load.progress * 100), Math.floor(limit * 100));
      if (value !== displayed) {
        displayed = value;
        splash.style.setProperty('--loaded', value + '%');
        bar.setAttribute('aria-valuenow', String(value));
        label.textContent = value === 100 ? 'Preparing field' : 'Loading assets';
        percent.textContent = value + '%';
      }
      const failed = splash.classList.contains('failed');
      if (!failed && (!this.sys.isActive() || (!this.reduced && now < menuAt))) return;
      this.game.events.off(Phaser.Core.Events.POST_RENDER, updateSplash);
      if (failed) return;
      dom('loading').hidden = true;
      dom<HTMLButtonElement>('start-button').disabled = false;
      dom('start-screen').hidden = false;
      if (isMobile) this.orientation = new LandscapePrompt(() => this.pauseIfPlaying());
      this.syncMusic();
    };
    const showError = (file: Phaser.Loader.File) => {
      if (file.type === 'image') splash.classList.add('failed');
      else dom('status-text').textContent = 'Some sounds couldn’t load. You can still play.';
    };
    this.game.events.on(Phaser.Core.Events.POST_RENDER, updateSplash);
    this.load.on('loaderror', showError);
    for (const [key, texture] of Object.entries(manifest.textures)) this.load.image(key, texture.url);
    const effects = Object.values(SOUND).flatMap(cue => cue.remastered ? [cue.file, cue.remastered] : [cue.file]);
    // The Classic shortcut skips the difficulty picker, so have its level music ready for Start.
    const music = this.classicEntry ? [this.titleMusic, this.levelMusic] : [this.titleMusic];
    for (const file of [...music, 'explosion.mp3', 'pause.mp3', ...effects]) {
      this.load.audio(file, manifest.media['Music & Audio/' + file]);
    }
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
    this.textures.addCanvas('one-up:classic', oneUp(false));
    this.textures.addCanvas('one-up:remastered', oneUp(true));
    this.oneUpImage = this.add.image(0, 0, 'one-up:classic').setDepth(18).setVisible(false);
    this.debug = this.add.graphics().setDepth(100);
    this.feedback = new PixelFeedback(this);
    this.shield = this.add.graphics().setDepth(21);
    // A background download can finish after a pause, graphics change or exit.
    this.load.on('filecomplete', (key: string) => {
      if (key === this.musicKey) this.syncMusic();
    });
    const start = dom<HTMLButtonElement>('start-button');
    const picker = dom('difficulty-screen');
    const showPicker = (open: boolean) => {
      if (open) this.loadMusic(this.levelMusic);
      picker.hidden = !open;
      dom('start-screen').hidden = open;
      (open ? dom('difficulty-' + this.world.difficulty) : start).focus();
    };
    const how = dom('how-button'), instructions = dom<HTMLDialogElement>('how-to-play');
    const classic = dom<HTMLInputElement>('graphics-classic'), remastered = dom<HTMLInputElement>('graphics-remastered');
    const idle = manifest.clips.idle.keys[0];
    dom<HTMLImageElement>('preview-classic').src = this.textures.getBase64(idle.texture, String(idle.frame));
    dom<HTMLImageElement>('preview-remastered').src = this.textures.getBase64('upgrade:' + idle.texture, String(idle.frame));
    this.gritSlots = Array.from({ length: MAX_GRIT }, () => {
      const slot = document.createElement('span');
      slot.className = 'grit-slot';
      const back = new Image(), front = new Image();
      back.alt = front.alt = '';
      front.className = 'front';
      slot.append(back, front);
      return slot;
    });
    dom('grit').replaceChildren(...this.gritSlots);
    dom('grit-example').replaceChildren(...this.gritSlots.map(slot => slot.cloneNode(true)));
    const setting = (id: string, enabled: boolean, on: string, off: string) => {
      const button = dom(id);
      button.textContent = enabled ? on : off;
      button.setAttribute('aria-pressed', String(enabled));
    };
    // Web Audio can report the previous gain until the next audio render quantum.
    let muted = this.sound.mute;
    const syncSettings = () => {
      (this.upgraded ? remastered : classic).checked = true;
      setting('art-button', this.upgraded, 'Remastered', 'Classic');
      setting('effects-button', this.reduced, 'Reduced', 'Full');
      setting('sound-button', !muted, 'On', 'Off');
    };
    const setArtwork = (upgraded: boolean) => {
      this.upgraded = upgraded;
      if (this.screen === 'paused') this.loadMusic(this.levelMusic);
      this.oneUpImage.setTexture(upgraded ? 'one-up:remastered' : 'one-up:classic').setDisplaySize(48, 40);
      syncSettings();
      const portrait = dom<HTMLImageElement>(upgraded ? 'preview-remastered' : 'preview-classic');
      dom<HTMLImageElement>('modern-icon').src = portrait.src;
      dom<HTMLImageElement>('classic-icon').src = this.textures.getBase64(this.oneUpImage.texture.key);
      document.querySelectorAll<HTMLImageElement>('.grit-slot img').forEach(icon => { icon.src = portrait.src; });
      for (const image of this.originalEnvironment) image.setVisible(!upgraded);
      for (const image of this.upgradedEnvironment) image.setVisible(upgraded);
      this.feedback.clear(); this.renderWorld(0);
    };
    const selectDifficulty = (difficulty: Difficulty) => {
      if (this.screen !== 'menu') return;
      this.resetWorld(difficulty);
      dom('health-label').textContent = difficulty === 'classic' ? 'Lives' : 'Grit';
      this.displayedGrit = -1;
      this.renderGrit();
    };
    selectDifficulty(this.classicEntry ? 'classic' : 'modern');
    setArtwork(this.upgraded);
    const effects = () => {
      this.reduced = !this.reduced;
      syncSettings();
      this.feedback.clear(); this.renderWorld(0);
    };
    const sound = () => {
      muted = !muted;
      this.sound.mute = muted;
      syncSettings();
    };
    const resume = () => this.showScreen('playing');
    const restart = () => this.resetRun('playing');
    const exit = () => this.resetRun('menu');
    const keydown = (event: KeyboardEvent) => {
      if (this.orientation?.blocked) return;
      if (this.screen === 'menu') {
        if (!picker.hidden && event.code === 'Escape') {
          event.preventDefault();
          showPicker(false);
          return;
        }
        if (event.repeat && event.code === 'Enter') event.preventDefault();
        // Let focused menu controls and the modal handle their own activation keys.
        if (event.code === 'Enter' && !event.repeat && picker.hidden && !instructions.open && event.target === document.body) {
          event.preventDefault();
          start.click();
        }
        return;
      }
      if (event.repeat) {
        if (event.code === 'Space' || event.code === 'Enter') event.preventDefault();
        return;
      }
      if (event.code === 'KeyR') { restart(); return; }
      if (this.screen === 'game-over') return;
      if (event.code === 'Escape') {
        event.preventDefault();
        this.showScreen(this.screen === 'paused' ? 'playing' : 'paused');
        return;
      }
      // Preserve native button activation and tab navigation while paused.
      if (this.screen === 'paused') return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
      if (event.code === 'F2' && import.meta.env.DEV) { event.preventDefault(); this.debugVisible = !this.debugVisible; return; }
      this.held.add(event.code);
      if (['Space', 'KeyW', 'ArrowUp'].includes(event.code)) this.jumpQueued = true;
    };
    const keyup = (event: KeyboardEvent) => this.held.delete(event.code);
    const pause = () => this.pauseIfPlaying();
    const visibility = () => { if (document.hidden) pause(); };
    const controls = new AbortController();
    const options = { signal: controls.signal };
    if (isMobile) {
      this.touch = new TouchControls(dom('field'));
      dom('touch-pause').hidden = dom('touch-help').hidden = false;
      dom('keyboard-help').hidden = true;
      dom('resume-button').querySelector('kbd')!.hidden = true;
      dom('game').setAttribute('aria-label', dom('touch-help').textContent!);
      dom('touch-pause').addEventListener('click', pause, options);
    }
    start.addEventListener('click', () => {
      if (this.classicEntry) {
        document.documentElement.classList.remove('classic-loading');
        this.sound.unlock();
        this.showScreen('playing');
      } else {
        showPicker(true);
      }
    }, options);
    dom('difficulty-back').addEventListener('click', () => showPicker(false), options);
    for (const mode of ['modern', 'classic'] as const) {
      dom('difficulty-' + mode).addEventListener('click', () => {
        if (picker.hidden) return;
        selectDifficulty(mode);
        this.sound.unlock();
        this.showScreen('playing');
      }, options);
    }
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
    dom('retry-button').addEventListener('click', restart, options);
    dom('exit-button').addEventListener('click', exit, options);
    dom('game-over-exit-button').addEventListener('click', exit, options);
    dom('sound-button').addEventListener('click', sound, options);
    dom('art-button').addEventListener('click', () => setArtwork(!this.upgraded), options);
    dom('effects-button').addEventListener('click', effects, options);
    window.addEventListener('keydown', keydown, options); window.addEventListener('keyup', keyup, options);
    window.addEventListener('blur', pause, options); document.addEventListener('visibilitychange', visibility, options);
    this.game.canvas.tabIndex = 0;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      controls.abort();
      this.touch?.destroy();
      this.orientation?.destroy();
      this.music?.destroy(); delete window.__soldierBob;
    });
    if (import.meta.env.DEV) window.__soldierBob = {
      snapshot: () => this.snapshot(),
      hit: () => {
        if (this.screen === 'playing' && this.world.hitPlayer()) {
          this.processEvents(this.world.drainEvents()); this.renderWorld(0);
        }
        return this.snapshot();
      },
      advance: (seconds, move = 0, jump = false) => {
        for (let i = 0; this.screen === 'playing' && i < Math.round(seconds / STEP); i++) {
          this.world.step(STEP, { move, jump: jump && i === 0 });
          this.processEvents(this.world.drainEvents()); this.renderWorld(STEP);
        }
        return this.snapshot();
      },
      scenario: name => this.scenario(name),
      live: () => { this.manual = false; this.clock.reset(); },
    };
  }
  private setGuideArtwork(guide: HTMLDialogElement) {
    dom<HTMLImageElement>('one-up-example').src = dom<HTMLImageElement>('classic-icon').src;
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
  private get titleMusic() { return this.classicEntry ? 'menu-classic.mp3' as const : 'menu.mp3' as const; }
  private get levelMusic() { return this.upgraded ? 'remastered.mp3' as const : 'bgm.mp3' as const; }
  private get musicKey() {
    if (this.screen === 'menu') return this.titleMusic;
    if (this.screen === 'playing') return this.levelMusic;
  }
  private loadMusic(key: keyof typeof MUSIC_VOLUME) {
    if (!this.cache.audio.exists(key)) this.load.audio(key, manifest.media['Music & Audio/' + key]).start();
  }
  private syncMusic() {
    if (this.screen === 'paused') {
      this.music?.pause();
      return;
    }
    const key = this.musicKey;
    if (this.music && this.music.key !== key) {
      this.music.destroy();
      this.music = undefined;
    }
    if (!key) return;
    if (!this.cache.audio.exists(key)) {
      this.loadMusic(key);
      return;
    }
    this.music ??= this.sound.add(key, { loop: true, volume: MUSIC_VOLUME[key] });
    if (this.music.isPaused) this.music.resume();
    else if (!this.music.isPlaying) this.music.play();
  }
  private pauseIfPlaying() {
    if (this.screen === 'playing') this.showScreen('paused');
  }
  private showScreen(screen: Screen) {
    const previous = this.screen;
    this.screen = screen;
    this.clock.reset(); this.held.clear(); this.jumpQueued = false;
    this.touch?.setActive(screen === 'playing');
    dom('splash').hidden = dom('start-screen').hidden = screen !== 'menu';
    dom('difficulty-screen').hidden = true;
    dom('field').inert = screen === 'menu';
    dom('game').inert = screen !== 'playing';
    dom('hud').hidden = screen !== 'playing';
    dom('pause-screen').hidden = screen !== 'paused';
    dom('game-over-screen').hidden = screen !== 'game-over';

    if (this.classicEntry && screen === 'menu') {
      this.classicEntry = false;
      document.querySelectorAll<HTMLMetaElement>('meta[data-default]').forEach(tag => {
        tag.content = tag.dataset.default!;
      });
      const url = new URL(location.href);
      url.pathname = new URL('./', url).pathname;
      history.replaceState(history.state, '', url);
    }

    if ((screen === 'paused' || (previous === 'paused' && screen === 'playing')) && this.cache.audio.exists('pause.mp3')) {
      this.sound.play('pause.mp3', { volume: 0.22 });
    }
    switch (screen) {
      case 'playing':
        this.game.canvas.focus();
        break;
      case 'paused':
        dom('pause-screen').classList.toggle('classic-entry', this.classicEntry);
        dom('resume-button').focus();
        break;
      case 'game-over':
        dom('final-score').textContent = dom('score').textContent;
        dom('retry-button').focus();
        break;
      case 'menu':
        this.sound.stopAll();
        dom('start-button').focus();
        break;
    }
    this.syncMusic();
  }
  private resetWorld(difficulty = this.world.difficulty) {
    // Vary only the pickups between runs, preserving the original enemy sequence.
    this.world.reset(difficulty, Math.floor(Math.random() * 0x100000000));
  }
  private resetRun(next: 'playing' | 'menu') {
    this.resetWorld(); this.manual = false;
    for (const turret of this.turrets) turret.firedAt = -Infinity;
    for (const image of this.images.values()) image.destroy(); this.images.clear();
    for (const effect of this.effects) effect.sprite.destroy(); this.effects = [];
    for (const flash of this.flashes) { flash.circle.destroy(); flash.text?.destroy(); } this.flashes = [];
    this.feedback.clear(); this.shield.clear(); this.landingUntil = this.helmetUntil = 0;
    this.showScreen(next);
    this.renderWorld(0);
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
    if (events.length && this.cache.audio.exists('explosion.mp3')) {
      const voices = this.sound.getAll<Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound>('explosion.mp3');
      const blast = mixExplosion(events, voices);
      if (blast) this.sound.play('explosion.mp3', blast);
    }
    for (const event of events) {
      const cue = SOUND[event.type];
      if (cue) {
        const file = this.upgraded && cue.remastered ? cue.remastered : cue.file;
        if (this.cache.audio.exists(file)) this.sound.play(file, { volume: cue.volume, rate: cue.rate ?? 1 });
      }
      if (event.type === 'one-up') continue;
      if (event.type === 'jump' || event.type === 'land') {
        if (event.type === 'land') this.landingUntil = this.world.time + 0.1;
        if (this.upgraded && !this.reduced) this.feedback.burst(x(event.x), y(event.y - TUNING.playerHalfY), 'dust');
        continue;
      }
      if (this.upgraded && !this.reduced) this.feedback.burst(x(event.x), y(event.y),
        event.type === 'deflect' || event.type === 'shot' ? 'spark' : event.type === 'stomp' ? 'stomp' : 'hit');
      if (event.type === 'hit') continue;
      if (event.type === 'deflect') this.helmetUntil = this.world.time + 0.16;
      if (event.type === 'shot' && this.turrets.length) {
        // The muzzle marker is slightly offset from the matching icon.
        const mount = this.turrets.reduce((a, b) =>
          Math.abs(a.source.x - event.x) < Math.abs(b.source.x - event.x) ? a : b);
        mount.firedAt = this.world.time;
        if (this.upgraded) continue;
      }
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
    if (this.screen !== 'playing' || this.manual) return;
    this.clock.advance(delta / 1000, () => {
      const move = Number(this.held.has('KeyD') || this.held.has('ArrowRight')) - Number(this.held.has('KeyA') || this.held.has('ArrowLeft'));
      this.world.step(STEP, { move: this.touch?.move || move, jump: this.touch?.consumeJump() || this.jumpQueued });
      this.jumpQueued = false;
      this.processEvents(this.world.drainEvents());
    });
    this.renderWorld(Math.min(delta / 1000, 0.05));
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
    if (this.upgraded && !this.reduced && p.grounded && this.world.time < this.landingUntil) {
      const h = this.playerImage.displayHeight;
      this.playerImage.setDisplaySize(this.playerImage.displayWidth * 1.08, h * 0.9).setY(this.playerImage.y + h * 0.05);
    }
    this.playerImage.setVisible(!p.respawnAt && !this.world.gameOver).setAlpha(!this.reduced && this.world.time < p.protectedUntil && Math.floor(this.world.time * 8) % 2 ? 0.5 : 1);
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
    const pickup = this.world.oneUp;
    this.oneUpImage.setVisible(!!pickup);
    if (pickup) {
      const bob = this.reduced ? 0 : 2 * Math.sin(pickup.age * 4);
      this.oneUpImage.setPosition(Math.round(x(pickup.x)), Math.round(y(pickup.y) - bob));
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
    const score = String(this.world.score).padStart(6, '0');
    if (dom('score').textContent !== score) dom('score').textContent = score;
    this.renderGrit();
    if (this.world.gameOver && this.screen === 'playing') this.showScreen('game-over');
    this.drawDebug();
  }
  private renderGrit() {
    const { grit, gritReadyAt, time } = this.world;
    if (grit !== this.displayedGrit) {
      this.displayedGrit = grit;
      dom('grit').setAttribute('aria-label', `${dom('health-label').textContent}: ${grit} of ${MAX_GRIT}`);
      this.gritSlots.forEach((slot, i) => {
        slot.classList.toggle('lost', i >= grit);
        slot.style.removeProperty('--fill');
      });
    }
    // The next empty badge shows the same running timer even if Bob takes another hit.
    if (gritReadyAt) {
      const fraction = 1 - (gritReadyAt - time) / GRIT_RECOVERY_SECONDS;
      this.gritSlots[grit].style.setProperty('--fill', (100 * fraction).toFixed(1) + '%');
    }
  }
  private drawDebug() {
    this.debug.clear(); if (!this.debugVisible) return;
    this.debug.lineStyle(1, 0x35f5ff, 0.85);
    for (const polygon of manifest.config.terrain) this.debug.strokePoints(polygon.points.map(p => new Phaser.Math.Vector2(x(p.x), y(p.y))), true);
    const body = this.world.playerBox(); this.debug.strokeRect(x(body.x - body.halfX), y(body.y + body.halfY), body.halfX * 2 * PPU, body.halfY * 2 * PPU);
    const helmet = this.world.helmet(); this.debug.lineStyle(1, 0xffed96); this.debug.strokeCircle(x(helmet.x), y(helmet.y), TUNING.helmetRadius * PPU);
    const { offset, radius } = ROCKET_HITBOX[this.world.difficulty];
    for (const rocket of this.world.rockets) {
      const speed = Math.hypot(rocket.vx, rocket.vy) || 1;
      this.debug.strokeCircle(x(rocket.x + rocket.vx / speed * offset), y(rocket.y + rocket.vy / speed * offset), radius * PPU);
    }
  }
  snapshot() {
    const frameOf = (actor: Actor) => (Number(this.images.get(actor.id)!.frame.name) - 21300000) / 2;
    return { started: this.screen !== 'menu', paused: this.screen === 'paused', muted: this.sound.mute,
      difficulty: this.world.difficulty, oneUp: this.world.oneUp && { ...this.world.oneUp },
      grit: this.world.grit, gritReadyAt: this.world.gritReadyAt, gameOver: this.world.gameOver, time: this.world.time, score: this.world.score,
      returns: this.world.returns, stomps: this.world.stomps, hits: this.world.hits, destroyedPlanes: this.world.destroyedPlanes,
      player: { ...this.world.player }, enemies: this.world.enemies.map(e => ({ ...e })),
      planes: this.world.planes.map(p => ({ ...p })), rockets: this.world.rockets.map(r => ({ ...r })),
      artillery: this.world.artillery.length, images: this.images.size,
      presentation: { upgraded: this.upgraded, reduced: this.reduced, particles: this.feedback.count, effects: this.effects.length, flashes: this.flashes.length,
        music: this.music ? { key: this.music.key, playing: this.music.isPlaying, paused: this.music.isPaused } : null,
        water: this.waterImage.texture.key, playerTexture: this.playerImage.texture.key,
        oneUpTexture: this.oneUpImage.visible ? this.oneUpImage.texture.key : null,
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
    this.resetRun('playing'); this.manual = true; this.world.spawning = false;
    this.world.enemies = []; this.world.planes = []; this.world.rockets = [];
    if (name === 'grit') {
      this.world.score = 150;
      this.world.player.protectedUntil = 0;
    } else if (name === 'deflect') {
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
      this.world.drainEvents();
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
