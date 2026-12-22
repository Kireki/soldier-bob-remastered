import baseline from './generated/baseline.json';
import { actorSheets, ANIMATION_SPEED, ART_LABELS, CYCLES, cycleFrame, PALETTE, sampleAnimation, scenery, terrain, TROOP_HEIGHT_SCALE, turretFrame, water } from './art.ts';
import './art-review.css';
import { burstFrame, impactBurst, planeBursts } from './feedback.ts';

const palette = document.querySelector('.palette')!;
for (const [name, hex] of Object.entries(PALETTE)) {
  const swatch = document.createElement('span'); swatch.style.background = hex; swatch.title = `${name} ${hex}`;
  swatch.setAttribute('aria-label', `${name} ${hex}`); palette.append(swatch);
}
const actors = actorSheets();
const idleBob = actors.find(s => s.source.includes('characterIdle'))!.frames[0];
const sheets = actors.filter(s => !s.source.includes('Idle') && !s.source.includes('explosion') && !s.source.includes('Squash'));
const sizes = [[41.33, 41.33], [33.04, 20.83], [465.4, 256.77], [106.97, 42.79], [65.83, 45.26]];
const sources = await Promise.all(sheets.map(s => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image(); img.onload = () => resolve(img); img.onerror = reject;
  img.src = baseline.textures[s.source as keyof typeof baseline.textures].url;
})));
const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.imageSmoothingEnabled = false; return c;
};
const drawOriginal = (target: HTMLCanvasElement, sheet: number, index: number) => {
  const source = baseline.textures[sheets[sheet].source as keyof typeof baseline.textures];
  const sprite = source.sprites[String(21300000 + index * 2) as keyof typeof source.sprites] as { rect: { x: number; y: number; width: number; height: number } };
  const r = sprite.rect, c = target.getContext('2d')!;
  c.clearRect(0, 0, target.width, target.height); c.drawImage(sources[sheet], r.x, r.y, r.width, r.height, 0, 0, target.width, target.height);
};
const rows: { original: HTMLCanvasElement; upgraded: HTMLCanvasElement; sheet: number }[] = [];
for (let i = 0; i < sheets.length; i++) {
  const row = document.createElement('article'); row.className = 'actor';
  const label = document.createElement('h3'); label.textContent = ART_LABELS[i]; row.append(label);
  for (let side = 0; side < 2; side++) {
    const cell = document.createElement('div'); cell.className = 'cell';
    const source = side ? sheets[i].frames[0] : sources[i];
    const sourceTexture = baseline.textures[sheets[i].source as keyof typeof baseline.textures];
    const sourceFrame = sourceTexture.sprites['21300000' as keyof typeof sourceTexture.sprites] as { rect: { width: number; height: number } };
    const display = canvas(side ? source.width : Math.round(sourceFrame.rect.width / 8), side ? source.height : Math.round(sourceFrame.rect.height / 8));
    display.style.width = `${sizes[i][0]}px`; display.style.height = `${sizes[i][1] * (side && i === 1 ? TROOP_HEIGHT_SCALE : 1)}px`;
    display.setAttribute('aria-label', `${ART_LABELS[i]}, ${side ? 'remaster' : 'original'}`);
    cell.append(display); row.append(cell);
    if (!side) rows.push({ original: display, upgraded: display, sheet: i });
    else { rows[i].upgraded = display; display.getContext('2d')!.drawImage(i === 0 ? idleBob : sheets[i].frames[0], 0, 0); }
  }
  drawOriginal(rows[i].original, i, 0); document.getElementById('actors')!.append(row);
}
// Native and enlarged references share the exact runtime Bob texture.
const bobViews: { display: HTMLCanvasElement; source: HTMLCanvasElement }[] = [];
for (const scale of [1, 4]) for (const side of [0, 1]) {
  const figure = document.createElement('figure'); const c = canvas(32, 32);
  const source = side ? rows[0].upgraded : rows[0].original;
  bobViews.push({ display: c, source });
  c.getContext('2d')!.drawImage(source, 0, 0);
  c.style.width = `${32 * scale}px`; c.style.height = `${32 * scale}px`;
  const caption = document.createElement('figcaption'); caption.textContent = `${side ? 'Remaster' : 'Original'} / ${scale}×`;
  figure.append(c, caption); document.getElementById('native')!.append(figure);
}
function showCycle(id: string, frames: HTMLCanvasElement[], order: readonly number[], scale = 3, labels?: string[]) {
  for (const [i, index] of order.entries()) {
    const frame = frames[index];
    const figure = document.createElement('figure'); frame.style.width = `${frame.width * scale}px`; frame.style.height = `${frame.height * scale}px`;
    const caption = document.createElement('figcaption'); caption.textContent = labels?.[i] ?? `POSE ${i + 1}`;
    figure.append(frame, caption); document.getElementById(id)!.append(figure);
  }
}
showCycle('bob-cycle', sheets[0].frames, baseline.clips.character_run.keys.map(k => (k.frame - 21300000) / 2).reverse());
showCycle('troop-cycle', sheets[1].frames, CYCLES.enemyMove.order);
showCycle('plane-cycle', sheets[2].frames, CYCLES.plane.order, 1);
showCycle('rocket-cycle', sheets[3].frames, CYCLES.rocket.order);
showCycle('turret-cycle', sheets[4].frames, [...CYCLES.turret.order, 4, 5], 3,
  ['HOVER 1', 'HOVER 2', 'HOVER 3', 'HOVER 4', 'RECOIL', 'RECOVERY']);
const blastFrames = actors.find(s => s.source.includes('explosion'))!.frames;
const previews = Array.from(document.querySelectorAll<HTMLCanvasElement>('.blasts canvas'), (display, i) => {
  const ctx = display.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const bursts = i ? planeBursts(-1) : [impactBurst];
  return (elapsed?: number) => {
    const age = elapsed ?? (i ? 0.275 : 0.1);
    ctx.clearRect(0, 0, display.width, display.height);
    for (const burst of bursts) {
      if (age < burst.delay || age >= burst.delay + burst.duration) continue;
      const width = 192 * burst.scale;
      ctx.drawImage(blastFrames[burstFrame(burst, age)], (display.width - width) / 2 + burst.dx,
        (display.height - width / 2) / 2 + burst.dy, width, width / 2);
    }
  };
});
previews.forEach(draw => draw());
let blastStart: number | undefined;
document.getElementById('replay-blast')!.addEventListener('click', () => { blastStart = performance.now(); });
const scaleX = (v: number) => 640 + (v - baseline.camera.x) * (720 / 28);
const scaleY = (v: number) => 360 - (v - baseline.camera.y) * (720 / 28);
const env = document.getElementById('environment')!;
const originalEnv = canvas(640, 360), oc = originalEnv.getContext('2d')!;
const statics = baseline.staticSprites.filter(s => s.name !== 'icon').sort((a, b) => a.depth - b.depth);
const envSources = new Map<string, HTMLImageElement>();
await Promise.all([...new Set(statics.map(s => s.texture))].map(async key => {
  const img = new Image(); img.src = baseline.textures[key as keyof typeof baseline.textures].url; await img.decode(); envSources.set(key, img);
}));
for (const s of statics) {
  const tex = baseline.textures[s.texture as keyof typeof baseline.textures];
  const f = tex.sprites[String(s.frame) as keyof typeof tex.sprites] as { rect: { x: number; y: number; width: number; height: number }; width: number; height: number; centerX: number; centerY: number };
  const w = f.width * Math.abs(s.scaleX) * (720 / 28) / 2, h = f.height * Math.abs(s.scaleY) * (720 / 28) / 2;
  const px = scaleX(s.x + f.centerX * s.scaleX) / 2, py = scaleY(s.y + f.centerY * s.scaleY) / 2;
  oc.save(); oc.translate(px, py); oc.scale(Math.sign(s.scaleX), Math.sign(s.scaleY));
  oc.drawImage(envSources.get(s.texture)!, f.rect.x, f.rect.y, f.rect.width, f.rect.height, -w / 2, -h / 2, w, h);
  // The baseline sky texture is white, tinted peach in the scene.
  if (s.name === 'skies') { oc.globalCompositeOperation = 'source-atop'; oc.fillStyle = '#ffb77a'; oc.fillRect(-w / 2, -h / 2, w, h); }
  oc.restore();
}
const upgradedEnv = canvas(640, 360), ec = upgradedEnv.getContext('2d')!;
ec.drawImage(scenery(), 0, 0); ec.drawImage(water(), 0, 0); ec.drawImage(terrain(baseline.config.terrain, scaleX, scaleY), 0, 0);
for (const [i, c] of [originalEnv, upgradedEnv].entries()) {
  const fig = document.createElement('figure'); const caption = document.createElement('figcaption'); caption.textContent = i ? 'REMASTER / HALF GAMEPLAY SCALE' : 'ORIGINAL / HALF GAMEPLAY SCALE';
  fig.append(c, caption); env.append(fig);
}
const timings = [
  { clip: baseline.clips.character_run, speed: ANIMATION_SPEED.run, cycle: null },
  { clip: baseline.clips.enemyMove, speed: ANIMATION_SPEED.enemyMove, cycle: 'enemyMove' },
  { clip: baseline.clips.plane, speed: ANIMATION_SPEED.plane, cycle: 'plane' },
  { clip: baseline.clips.rocket, speed: ANIMATION_SPEED.rocket, cycle: 'rocket' },
  { clip: baseline.clips.turret, speed: 1, cycle: 'turret' },
] as const;
let animationStarted = 0;
const lastFrames = rows.map(() => '');
const animationToggle = document.querySelector<HTMLInputElement>('#animate')!;
animationToggle.addEventListener('change', () => { animationStarted = performance.now(); lastFrames.fill(''); });
const animate = (time: number) => {
  if (blastStart !== undefined) {
    const elapsed = Math.max(0, time - blastStart) / 1000;
    if (elapsed >= 1.15) blastStart = undefined;
    previews.forEach(draw => draw(blastStart === undefined ? undefined : elapsed));
  }
  if (animationToggle.checked) {
    for (const row of rows) {
      const { clip, speed, cycle } = timings[row.sheet], age = Math.max(0, time - animationStarted) / 1000;
      const originalIndex = (sampleAnimation(clip, age, speed).frame - 21300000) / 2;
      const upgradedIndex = cycle === 'turret' ? turretFrame(age, (age + 1) % 2)
        : cycle ? cycleFrame(cycle, age) : (sampleAnimation(clip, age, speed, true).frame - 21300000) / 2;
      const stamp = `${originalIndex}:${upgradedIndex}`;
      if (lastFrames[row.sheet] === stamp) continue;
      lastFrames[row.sheet] = stamp;
      drawOriginal(row.original, row.sheet, originalIndex);
      const c = row.upgraded.getContext('2d')!; c.clearRect(0, 0, row.upgraded.width, row.upgraded.height);
      c.drawImage(sheets[row.sheet].frames[upgradedIndex], 0, 0);
      if (row.sheet === 0) for (const view of bobViews) {
        const ctx = view.display.getContext('2d')!;
        ctx.clearRect(0, 0, view.display.width, view.display.height);
        ctx.drawImage(view.source, 0, 0);
      }
    }
  }
  requestAnimationFrame(animate);
};
requestAnimationFrame(animate);
document.body.dataset.ready = 'true';
