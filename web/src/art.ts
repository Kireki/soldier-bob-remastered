// Hand-authored, code-native pixel artwork. Coordinates are source texels;
// Phaser and the reference sheet consume the same canvases without smoothing.
export const PALETTE = {
  ink: '#202c30', dark: '#344348', steel: '#53666a', edge: '#829190',
  oliveDark: '#3e503a', olive: '#687a43', oliveLight: '#a5b75f',
  band: '#764a3b', bandLight: '#b67a50', orange: '#c87631', gold: '#edb75b',
  cream: '#fff0bd', skin: '#e5b16a', blue: '#698cbe', blueLight: '#a2c3dd',
  red: '#a74b3d', redLight: '#df7750', soil: '#815137', soilLight: '#bc8050',
  water: '#337e9a', foam: '#a8d7ce', peach: '#f3b681', haze: '#cb967a',
};
type Point = [number, number];
type Painter = ReturnType<typeof painter>;
function painter(width: number, height: number) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const c = canvas.getContext('2d')!; c.imageSmoothingEnabled = false;
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    c.fillStyle = color; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const poly = (points: Point[], color: string) => {
    // Scanline fill keeps diagonal outlines on the same integer texel grid.
    const lo = Math.min(...points.map(p => p[1])), hi = Math.max(...points.map(p => p[1]));
    for (let y = Math.floor(lo); y < hi; y++) {
      const crossings: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        if ((a[1] <= y + 0.5 && b[1] > y + 0.5) || (b[1] <= y + 0.5 && a[1] > y + 0.5))
          crossings.push(a[0] + (y + 0.5 - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
      crossings.sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) rect(Math.ceil(crossings[i]), y, Math.ceil(crossings[i + 1]) - Math.ceil(crossings[i]), 1, color);
    }
  };
  const oval = (x: number, y: number, w: number, h: number, color: string) => {
    for (let row = 0; row < h; row++) {
      const span = Math.sqrt(1 - ((row + 0.5 - h / 2) / (h / 2)) ** 2) * w / 2;
      const left = Math.ceil(x + w / 2 - span - 0.5), right = Math.ceil(x + w / 2 + span - 0.5);
      rect(left, y + row, right - left, 1, color);
    }
  };
  return { canvas, c, rect, poly, oval };
}
const P = PALETTE;
export const ANIMATION_SPEED = { run: 1, enemyMove: 0.43, plane: 3.3, rocket: 2.63 };
export const TROOP_HEIGHT_SCALE = 26 / 20;

// Some original clips hold their last key for less than a display frame.
// Give the new poses equal time and share playback order with the art sheet.
export const CYCLES = {
  enemyMove: { fps: 7.5, order: [5, 4, 3, 2, 1, 0] },
  plane: { fps: 10, order: [0, 1, 2, 3, 4, 5, 6, 7] },
  rocket: { fps: 12.5, order: [0, 1, 2, 3] },
  turret: { fps: 8, order: [0, 1, 2, 3] },
} as const;

export function cycleFrame(name: keyof typeof CYCLES, age: number) {
  const { fps, order } = CYCLES[name];
  return order[Math.floor(Math.max(0, age) * fps + 1e-7) % order.length];
}

export function sampleAnimation<T extends { time: number }>(clip: { duration: number; keys: readonly T[] }, age: number, speed = 1, reverse = false): T {
  const phase = (age * speed) % clip.duration;
  const time = reverse ? clip.duration - phase - 1e-7 : phase;
  let key = clip.keys[0];
  for (const candidate of clip.keys) if (candidate.time <= time) key = candidate;
  return key;
}

// Coordinates are in the original sheet's frame order. Playback runs 0, 6…1.
// Each planted boot travels back as the opposite fist swings forward.
type BobPose = { fist: Point; farHand: Point; boot: Point; farBoot: Point };
const bobIdle: BobPose = { fist: [1, 20], farHand: [27, 18], boot: [5, 28], farBoot: [20, 28] };
const bobJump: BobPose = { fist: [2, 16], farHand: [27, 16], boot: [3, 26], farBoot: [24, 27] };
const march: BobPose[] = [
  { fist: [8, 18], farHand: [26, 21], boot: [4, 28], farBoot: [21, 27] },
  { fist: [6, 20], farHand: [27, 20], boot: [8, 28], farBoot: [17, 27] },
  { fist: [2, 21], farHand: [27, 17], boot: [13, 28], farBoot: [10, 27] },
  { fist: [1, 18], farHand: [27, 16], boot: [18, 28], farBoot: [8, 28] },
  { fist: [3, 21], farHand: [27, 18], boot: [11, 26], farBoot: [13, 28] },
  { fist: [7, 19], farHand: [26, 21], boot: [5, 26], farBoot: [18, 28] },
  { fist: [9, 17], farHand: [24, 21], boot: [2, 28], farBoot: [23, 28] },
];

export function bob(frame = 0, pose: 'run' | 'idle' | 'air' = 'run') {
  const d = painter(32, 32), { rect: r } = d;
  const { fist, farHand, boot, farBoot } = pose === 'air' ? bobJump : pose === 'idle' ? bobIdle : march[frame % march.length];
  // Shift over the supporting boot, centering on each double-contact pose.
  const sway = pose === 'run' ? [0, -1, -1, 0, 1, 1, 0][frame % march.length] : 0;
  // Follow the sway without pushing the far fist into the frame margin.
  const fx = Math.min(27, farHand[0] + sway), fy = farHand[1];
  r(fx, fy, 4, 5, P.ink); r(fx + 1, fy + 1, 2, 3, P.gold);
  const drawBoot = ([x, y]: Point, near: boolean) => {
    // A flat sole for contact and a stepped toe for the swing through.
    r(x, y, 5, 4, P.ink); r(x + 4, y + 1, 2, 3, P.ink);
    r(x + 1, y + 1, 3, 2, near ? P.bandLight : P.band);
    r(x + 4, y + 2, 1, 1, near ? P.gold : P.bandLight);
  };
  drawBoot(farBoot, false);
  d.c.translate(sway, 0);
  // The face and body form one block, inset two texels from the brim.
  r(4, 15, 24, 14, P.ink); r(5, 15, 22, 13, P.orange);
  r(5, 15, 4, 12, P.bandLight); r(5, 15, 1, 12, P.band);
  r(25, 15, 2, 10, P.gold); r(9, 26, 18, 2, '#ad642e');

  // Keep both boots on their original tracks as the body moves above them.
  drawBoot([boot[0] - sway, boot[1]], true);

  // Show the forearm only when the fist swings across the body.
  const [nearX, nearY] = fist;
  if (nearX > 5) {
    r(5, 20, nearX - 4, 4, P.ink);
    r(6, 21, nearX - 5, 2, P.bandLight);
  }
  r(nearX, nearY, 7, 6, P.ink); r(nearX + 1, nearY + 1, 5, 4, P.orange);
  r(nearX + 1, nearY + 1, 5, 1, P.gold); r(nearX + 1, nearY + 4, 5, 1, P.bandLight);
  const blink = pose === 'idle' && frame % 2;
  for (const x of [17, 23]) r(x, blink ? 18 : 15, 3, blink ? 1 : 5, P.ink);
  // A level line with a short downturn at each corner.
  r(16, 23, 9, 1, P.ink); r(15, 24, 2, 1, P.ink); r(24, 24, 2, 1, P.ink);
  // The dome, shading, band and rim mirror about the moving body center.
  const domeWidths = [8, 14, 18, 20, 22, 24, 24, 26];
  domeWidths.forEach((width, row) => {
    const left = (32 - width) / 2, y = row + 2;
    r(left, y, width, 1, P.ink);
    if (row > 0) {
      r(left + 1, y, width - 2, 1, P.oliveDark);
      r(left + 3, y, width - 6, 1, P.olive);
      if (row === 1 || row === 2) r(left + 4, y, width - 8, 1, P.oliveLight);
    }
  });
  r(3, 10, 26, 2, P.ink); r(4, 10, 24, 2, P.band); r(6, 10, 20, 1, P.bandLight);
  r(2, 12, 28, 3, P.ink); r(3, 12, 26, 1, P.oliveDark); r(4, 13, 24, 1, P.olive);
  return d.canvas;
}

// Both eyes use the same stepped pupil and outline. Slide them behind the
// round cheek so the outer ink stays intact as the face turns away.
const gumboEye = [
  ' ###WWWWW#',
  ' ###WWWWW#',
  ' ##WWWWW# ',
  ' #WWWWWW# ',
  '#WWWWWW#  ',
  ' ######   ',
];

type GumboFoot = [x: number, y: number, width: number, height: number];
type GumboPose = { eyeShift: number; left: GumboFoot; right: GumboFoot };
// Playback runs 5…0. Each planted sole travels back as the other foot swings
// forward. Poses 3 and 0 take the weight, flattening the leading boot.
const gumboPoses: GumboPose[] = [
  { eyeShift:  0, left: [1, 21, 13, 5], right: [20, 20, 11, 6] },
  { eyeShift: -3, left: [1, 17, 10, 7], right: [14, 20, 11, 6] },
  { eyeShift: -6, left: [12, 18, 10, 6], right: [7, 21, 12, 5] },
  { eyeShift: -9, left: [20, 20, 11, 6], right: [1, 21, 13, 5] },
  { eyeShift: -6, left: [14, 20, 11, 6], right: [8, 17, 10, 7] },
  { eyeShift: -3, left: [7, 21, 12, 5], right: [19, 17, 10, 7] },
];

export function gumbo(frame = 0) {
  const d = painter(32, 26), { rect: r } = d;
  const phase = frame % gumboPoses.length;
  const { eyeShift, left, right } = gumboPoses[phase];
  const foot = ([x, y, w, h]: GumboFoot, far = false) => {
    // Widen the toe on contact. Keep the highlight inside the row above it.
    const inset = h === 5 ? [2, 1, 0, 1, 2] : h === 6 ? [2, 1, 0, 0, 1, 2] : [3, 1, 0, 0, 0, 1, 3];
    inset.forEach((edge, row) => {
      r(x + edge, y + row, w - edge * 2, 1, P.ink);
      if (row === 0 || row === h - 1) return;
      const fill = Math.max(edge + 1, inset[row - 1], inset[row + 1]);
      r(x + fill, y + row, w - fill * 2, 1, far ? P.band : P.red);
      if (row === 1) r(x + fill, y + row, w - fill * 2 - 1, 1, far ? P.red : P.redLight);
    });
  };
  const leftBehind = phase >= 1 && phase <= 3;
  if (leftBehind) foot(left, true);

  // The eyes and boots carry the spin around a fixed body and helmet.
  const center = d.canvas.width / 2;
  // Limit each colored row to the ink on the following row as it curves in.
  const belly = [26, 26, 26, 26, 26, 26, 26, 24, 22, 20, 16, 10];
  for (let row = 0; row < belly.length; row++) {
    const y = 12 + row, width = belly[row], x = center - width / 2;
    r(x, y, width, 1, P.ink);
    if (row === belly.length - 1) break;
    const fill = Math.min(width - 2, belly[row + 1]);
    const start = center - fill / 2;
    r(start, y, fill, 1, P.blue);
    r(start, y, y < 21 ? 4 : 2, 1, '#427486');
    const eye = gumboEye[row];
    if (eye) {
      // Hide the far eye completely at the turn instead of leaving a sliver.
      for (const origin of phase === 3 ? [17] : [5, 17]) {
        for (let col = 0; col < eye.length; col++) {
          const px = origin + eyeShift + col;
          if (px < start || px >= start + fill || eye[col] === ' ') continue;
          r(px, y, 1, 1, eye[col] === '#' ? P.ink : P.cream);
        }
      }
    } else if (y < 22) {
      r(start + 5, y, fill - 8, 1, P.blueLight);
    }
  }

  // Mirror the dome around the body center and keep the rim unbroken.
  const dome = [8, 14, 18, 20, 22, 24, 24, 26, 26];
  dome.forEach((width, row) => {
    r(center - width / 2, row, width, 1, P.ink);
    if (row === 0) return;
    const fill = Math.min(width - 2, dome[row - 1]);
    r(center - fill / 2, row, fill, 1, P.red);
    r(center - fill / 2, row, Math.floor(fill / 4), 1, P.band);
    if (row === 2) r(center - 2, row, 6, 1, P.redLight);
  });
  r(center - 14, 9, 28, 3, P.ink);
  r(center - 13, 9, 26, 1, P.band);
  r(center - 13, 10, 26, 1, P.redLight);

  if (!leftBehind) foot(left);
  foot(right);
  return d.canvas;
}

function planeJet(d: Painter, frame: number, x: number, cy: number, far = false) {
  const { rect: r, poly } = d, nozzle = x + (far ? 24 : 28);
  // Stagger the engines. A hot pulse travels down each plume twice per bank.
  const phase = (frame + (far ? 3 : 0)) % 8;
  const length = [55, 59, 52, 45, 49, 56, 50, 44][phase] - (far ? 9 : 0);
  const wave = [0, -1, -2, -1, 0, 1, 2, 1][phase];
  const pulse = 7 + (phase % 4) * 7;
  const flame = (points: Point[], color: string) =>
    poly(points.map(([u, v]) => [nozzle + u, cy + v]), color);
  flame([[0, -4], [8, -6], [16, -4], [25, -5], [length - 12, wave - 2],
    [length, wave], [length - 10, wave + 2], [25, 5], [16, 4], [8, 6], [0, 4]], P.redLight);
  flame([[0, -3], [pulse - 5, -2], [pulse, -4], [length - 6, wave],
    [pulse, 4], [pulse - 5, 2], [0, 3]], P.gold);
  flame([[0, -2], [10, -2], [length - 22, 0], [10, 2], [0, 2]], P.cream);
  flame([[pulse - 5, 0], [pulse, -2], [pulse + 6, 0], [pulse, 2]], P.cream);
  r(nozzle + length - 8, cy + wave - 1, 4, 2, P.gold);
  r(x, cy - 5, nozzle - x, 10, P.ink); r(x + 2, cy - 4, nozzle - x - 5, 8, P.dark);
  r(x + 3, cy - 4, nozzle - x - 6, 2, far ? '#46595c' : P.edge);
  r(x + 5, cy - 1, 10, 2, P.olive);
  r(nozzle - 4, cy - 3, 3, 6, P.edge); r(nozzle - 1, cy - 2, 2, 4, P.cream);
}

export function plane(frame = 0) {
  const d = painter(232, 128), { rect: r, poly } = d;
  // Bank about the wing roots. The outboard panels and their pods travel
  // together while the fuselage, nose and weapon origin stay fixed.
  const bank = [0, 2, 2, 0, -3, -5, -6, -3][frame % 8];
  const nearY = (y: number) => y + Math.round(bank * Math.max(0, y - 73) / 51);
  const farY = (y: number) => y - Math.round(bank * Math.max(0, 49 - y) / 39);
  const wing = (project: (y: number) => number) => (points: Point[], color: string) =>
    poly(points.map(([x, y]) => [x, project(y)]), color);
  const farWing = wing(farY), nearWing = wing(nearY);
  // Underslung engines render first; the wing hides most of each pod while
  // its nozzle lip and exhaust protrude beyond the trailing edge.
  planeJet(d, frame, 125, farY(34), true);
  // Far wing and its mid-span engine go behind the fuselage. Foreshortening
  // exposes a smaller, darker upper wing; its root is hidden by the body.
  farWing([[77, 57], [106, 34], [127, 12], [139, 10], [153, 15], [149, 28], [129, 55], [113, 63]], P.ink);
  farWing([[85, 55], [110, 36], [130, 15], [139, 13], [149, 17], [146, 27], [126, 54], [112, 59]], '#35494c');
  farWing([[108, 36], [129, 15], [136, 14], [118, 38], [104, 50], [97, 51]], '#53666a');
  farWing([[132, 22], [143, 18], [144, 24], [125, 47], [120, 46]], '#2b3d42');
  // Long rounded nose, deep fuselage and raised tail remain comic military.
  poly([[2, 62], [16, 52], [30, 47], [185, 47], [202, 42], [218, 24], [229, 21], [230, 79], [220, 84], [18, 82], [2, 77]], P.ink);
  poly([[7, 63], [19, 55], [31, 51], [187, 51], [205, 45], [220, 28], [227, 26], [227, 76], [219, 80], [19, 78], [7, 74]], P.dark);
  poly([[27, 51], [109, 51], [104, 57], [20, 57]], P.steel);
  poly([[18, 55], [32, 50], [46, 50], [46, 64], [10, 64]], '#31515a');
  r(30, 52, 11, 2, P.blueLight); r(46, 52, 2, 12, P.ink);
  const glint = 32 + bank;
  poly([[glint, 54], [glint + 4, 54], [glint - 3, 62], [glint - 7, 62]], '#507887');
  r(10, 76, 208, 3, '#26373b'); r(50, 62, 45, 1, P.edge);
  r(54, 65, 36, 2, '#405256'); r(59, 70, 27, 1, '#405256');
  for (const q of [54, 78, 172, 197, 213]) {
    r(q, 53, 1, 21, '#293b40'); r(q + 3, 54, 1, 1, P.edge); r(q + 3, 73, 1, 1, P.edge);
  }
  r(208, 49, 17, 2, P.steel); r(217, 57, 8, 3, P.red); r(217, 63, 8, 3, P.cream);
  // Skull badge on the fuselage, above the near wing's root.
  r(151, 51, 27, 21, P.ink); r(153, 53, 23, 16, P.cream);
  r(157, 57, 5, 5, P.ink); r(168, 57, 5, 5, P.ink); r(164, 63, 2, 2, P.band);
  r(156, 69, 17, 6, P.ink); for (let i = 0; i < 3; i++) r(158 + i * 5, 69, 3, 4, P.cream);
  // Near wing overlaps the lower hull, with a broader illuminated planform.
  planeJet(d, frame, 120, nearY(100));
  nearWing([[82, 68], [130, 73], [149, 112], [143, 124], [121, 124], [109, 112]], P.ink);
  nearWing([[88, 72], [127, 77], [145, 112], [140, 120], [123, 120], [112, 109]], P.steel);
  nearWing([[93, 77], [123, 81], [140, 112], [136, 118], [124, 117], [115, 107]], '#40575a');
  nearWing([[87, 72], [92, 73], [116, 109], [125, 119], [122, 119], [111, 110]], P.edge);
  nearWing([[99, 77], [104, 78], [127, 112], [126, 115]], '#2b4146');
  r(105, nearY(85), 2, 2, P.edge); r(128, nearY(115), 2, 1, P.edge);
  return d.canvas;
}

export function rocket(frame = 0) {
  const d = painter(80, 32), { rect: r, poly } = d;
  const phase = frame % 4;
  // The tail rolls a little around the fixed nose and thrust axis.
  const roll = [0, -2, 0, 2][phase], inset = Math.abs(roll);
  poly([[1, 16], [11, 8], [46, 8], [52, 4 + inset], [58, 4 + inset], [56, 13], [59, 16], [56, 19], [58, 28 - inset], [52, 28 - inset], [46, 24], [11, 24]], P.ink);
  poly([[4, 16], [13, 10], [46, 10], [52, 14], [52, 19], [45, 22], [13, 22]], P.steel);
  poly([[4, 16], [14, 10], [18, 10], [18, 22], [14, 22]], P.red);
  r(19, 11, 26, 3, P.edge); r(19, 15, 26, 2, '#b7c8b7'); r(19, 20, 28, 2, P.dark);
  r(28, 10, 3, 12, P.olive); r(29, 11, 1, 4, P.gold);
  poly([[48, 10], [53, 6 + inset], [55, 6 + inset], [53, 13]], P.olive);
  poly([[48, 22], [53, 19], [55, 26 - inset], [52, 26 - inset]], P.oliveDark);
  poly([[40, 16 + roll], [49, 14 + roll], [55, 14 + roll], [55, 18 + roll], [49, 18 + roll]], P.ink);
  r(47, 15 + roll, 7, 2, P.olive); r(50, 15 + roll, 4, 1, P.oliveLight);
  r(54, 12, 5, 8, P.dark); r(56, 13, 3, 6, P.orange);

  // Compress and flare, then stretch into a narrow jet. Offset the two
  // outer tongues so the flame whips around the white-hot center.
  const tip = [79, 74, 70, 75][phase], cy = 16 + roll, flare = [0, 1, 2, 1][phase];
  const upper = [68, 70, 65, 64][phase], lower = [66, 64, 67, 71][phase];
  poly([[59, 13], [upper, 10 + roll - flare], [65, 14], [tip, cy - 1], [tip, cy + 1],
    [65, 18], [lower, 22 + roll + flare], [59, 19]], P.red);
  poly([[59, 13], [64, 12 - flare], [tip - 2, cy], [64, 20 + flare], [59, 19]], P.gold);
  poly([[58, 14], [63, 14], [tip - 5, cy], [63, 18], [58, 18]], P.cream);
  for (const side of [-1, 1]) {
    const age = (phase + (side > 0 ? 2 : 0)) % 4;
    r(63 + 4 * age, 15 + side * (6 + age), age < 3 ? 3 : 2, 2, age < 2 ? P.gold : P.orange);
  }
  return d.canvas;
}

export function turretFrame(age: number, sinceShot = Infinity) {
  if (sinceShot >= 0 && sinceShot < 0.16) return sinceShot < 0.08 ? 4 : 5;
  return cycleFrame('turret', age);
}

export function turret(frame = 0) {
  const d = painter(48, 33), { rect: r } = d;
  const recoil = frame === 4 ? 4 : frame === 5 ? 2 : 0;
  // The barrel telescopes into the fixed breech. Keep the muzzle centered.
  r(18, recoil + 2, 12, 9 - recoil, P.ink);
  r(19, recoil + 3, 10, 7 - recoil, P.dark);
  r(21, recoil + 4, 6, 6 - recoil, P.steel);
  r(21, recoil + 4, 2, 6 - recoil, P.edge);
  r(16, recoil + 1, 16, 4, P.ink); r(17, recoil, 14, 4, P.ink);
  r(17, recoil + 1, 14, 3, P.steel); r(18, recoil + 1, 12, 1, P.edge);
  r(20, recoil + 1, 8, 1, recoil ? P.cream : P.ink);
  r(18, recoil + 2, 3, 2, P.edge); r(28, recoil + 2, 3, 2, P.dark);

  // Twin lift jets have offset pulses and briefly flare to brace the shot.
  for (const [side, x] of [4, 36].entries()) {
    const phase = (frame + side * 2) % 4;
    const length = recoil ? 8 : [8, 6, 5, 7][phase];
    const tip = x + (side ? 4 : 3);
    r(x + 1, 24, 6, 3, P.red); r(x + 2, 26, 4, length - 3, P.redLight);
    r(x + 3, 23 + length, 2, 1, P.orange); r(tip, 24 + length, 1, 1, P.orange);
    r(x + 2, 24, 4, length - 3, P.gold); r(x + 3, 24, 2, length - 1, P.gold);
    r(x + 3, 24, 2, length - 3, P.cream);
    if (phase === 1 || phase === 2) r(tip + (side ? 2 : -2), 26 + length, 1, 1, P.redLight);
    r(x + 1, 13, 6, 12, P.ink); r(x, 15, 8, 8, P.ink);
    r(x + 1, 15, 6, 7, P.steel); r(x + 2, 14, 4, 1, P.edge);
    r(x + 1, 16, 1, 5, P.edge); r(x + 5, 15, 2, 7, P.dark);
    r(x + 2, 17, 4, 1, P.ink); r(x + 2, 19, 4, 1, P.ink);
    r(x + 2, 23, 4, 1, P.orange);
  }

  // Bevelled olive housing, with a bright pressure plate on its underside.
  r(13, 9, 22, 21, P.ink); r(14, 8, 20, 1, P.ink);
  r(11, 10, 26, 18, P.ink); r(10, 11, 28, 15, P.ink);
  r(14, 9, 20, 20, P.oliveDark); r(12, 11, 24, 16, P.oliveDark);
  r(11, 12, 26, 13, P.oliveDark); r(13, 10, 22, 16, P.olive);
  r(12, 12, 23, 12, P.olive); r(14, 10, 20, 1, P.oliveLight);
  r(13, 11, 3, 1, P.oliveLight); r(12, 12, 1, 9, P.oliveLight);
  for (const x of [13, 34]) for (const y of [13, 23]) {
    r(x, y, 1, 2, P.ink); r(x, y, 1, 1, P.edge);
  }
  r(16, 11, 16, 15, P.ink); r(17, 12, 14, 13, P.dark);
  // A slanted three-round ammunition badge echoes the original turret.
  for (const i of [0, 3, 6]) {
    const x = 18 + i, y = 12 + i;
    r(x + 4, y, 3, 3, P.red); r(x + 4, y, 2, 2, P.redLight);
    r(x + 3, y + 1, 2, 1, P.redLight);
    for (let j = 0; j < 3; j++) {
      r(x + 2 - j, y + 2 + j, 3, 1, P.cream);
      r(x + 4 - j, y + 2 + j, 1, 1, P.edge);
    }
    r(x, y + 5, 2, 1, P.gold); r(x + 1, y + 6, 1, 1, P.orange);
  }
  r(16, 27, 16, 4, P.ink); r(17, 28, 14, 2, P.red);
  r(18, 28, 12, 1, recoil ? P.cream : P.gold);
  return d.canvas;
}

// A field medic's helmet and a chamfered nameplate, drawn at half display size.
export function oneUp(upgraded: boolean) {
  const { canvas, rect: r } = painter(24, 20);
  const ink = upgraded ? P.ink : '#000000';
  const olive = upgraded ? P.olive : '#566f35';
  const shadow = upgraded ? P.oliveDark : '#2c412b';
  const trim = upgraded ? P.gold : '#ffcc33';
  const widths = upgraded ? [8, 14, 16, 18, 18, 20, 20] : [8, 14, 16, 18, 18, 18, 18];
  widths.forEach((width, y) => {
    const x = (24 - width) / 2;
    r(x, y, width, 1, ink);
    if (!y) return;
    r(x + 1, y, width - 2, 1, shadow);
    const edge = upgraded ? x + 3 : y + 6;
    r(edge, y, 23 - x - edge, 1, olive);
  });
  if (upgraded) {
    r(7, 1, 3, 1, P.oliveLight); r(6, 2, 2, 1, P.oliveLight);
  }
  const cross = upgraded ? P.cream : '#ffffff';
  r(11, 1, 2, 6, cross); r(9, 3, 6, 2, cross);
  r(1, 7, 22, 3, ink); r(2, 8, 20, 1, trim);
  r(0, 10, 24, 9, ink); r(1, 19, 22, 1, ink);
  if (upgraded) {
    r(3, 8, 4, 1, P.cream); r(18, 8, 3, 1, P.bandLight);
    r(1, 10, 1, 8, P.steel); r(22, 10, 1, 8, P.dark);
  }

  // Keep the text legible even when the game font hasn't loaded.
  const lettering = [
    '  ##   ##  ## ##### ',
    ' ###   ##  ## ##  ##',
    '####   ##  ## ##  ##',
    '  ##   ##  ## ##### ',
    '  ##   ##  ## ##    ',
    '  ##   ##  ## ##    ',
    '######  ####  ##    ',
  ];
  lettering.forEach((line, y) => {
    for (let x = 0; x < line.length; x++) {
      if (line[x] === '#') r(x + 2, y + 11, 1, 1, upgraded && x > 5 ? P.cream : trim);
    }
  });
  return canvas;
}

export const EXPLOSION_FRAMES = 10;

export function explosion(frame = 0) {
  const d = painter(96, 48), { rect, oval, poly } = d;
  const puff = (x: number, y: number, radius: number, color: string) => {
    if (radius > 0) oval(x - radius, y - radius, 2 * radius, 2 * radius, color);
  };
  // The shock front outruns the fireball. The flash contracts into the
  // center as individual knots of smoke roll outwards and rise.
  const flash = (size: number, color: string) => {
    const rays: Point[] = [[-45, -2], [-13, -5], [-28, -19], [-6, -8], [-3, -23], [4, -9],
      [24, -21], [13, -4], [46, -3], [15, 4], [32, 17], [6, 8], [0, 22], [-5, 9], [-23, 19], [-14, 4]];
    poly(rays.map(([x, y]) => [48 + Math.round(x * size), 24 + Math.round(y * size)]), color);
  };
  if (frame < 4) {
    const reach = [0.48, 0.84, 1, 0.83][frame];
    flash(reach, P.red);
    flash(reach * 0.88, P.gold);
    flash(reach * 0.7, P.cream);
  }
  const spread = [0, 0.3, 0.63, 0.88, 1, 1.12, 1.21, 1.27, 1.31, 1.34][frame];
  const scale = [0, 0.44, 0.84, 1.08, 1, 0.87, 0.66, 0.48, 0.27, 0.1][frame];
  const lift = Math.max(0, frame - 4);
  const clouds = [
    [-22, 1, 9], [-12, -6, 11], [1, -9, 11], [15, -5, 12],
    [23, 4, 8], [8, 8, 11], [-8, 8, 10],
  ].map(([dx, dy, size], i) => ({
    x: 48 + Math.round(dx * spread) + (i % 2 ? lift : -lift),
    y: 24 + Math.round(dy * spread) - lift * (dy < 0 ? 1 : 2),
    radius: Math.round(size * scale) - (lift > 1 && i % 2 ? 1 : 0),
  }));
  // Small trailing curls break up the ring as the hot center burns out.
  const curls = frame < 4 ? [] : clouds.map(({ x, y, radius }, i) => ({
    x: x + (x < 48 ? 1 : -1) * radius,
    y: y + (i % 2 ? -1 : 1) * Math.round(radius / 2),
    radius: Math.round(radius * (i % 3 ? 0.63 : 0.42)),
  }));
  // Draw each color across the entire silhouette so the lobes share a rim.
  const billows = [...clouds, ...curls];
  for (const { x, y, radius } of billows) puff(x, y, radius, frame < 4 ? P.red : frame < 7 ? P.ink : P.steel);
  for (const { x, y, radius } of billows) {
    puff(x, y, radius - 1, frame < 4 ? P.redLight : P.dark);
    if (frame >= 4) {
      puff(x - 1, y - 1, radius - 2, P.steel);
      puff(x - 2, y - 2, radius - 4, P.edge);
      puff(x + 1, y + 1, radius - 3, P.steel);
    }
  }
  if (frame <= 6) {
    const heat = [0, 0.35, 0.59, 0.72, 0.76, 0.48, 0.2][frame];
    for (const { x, y, radius } of clouds) {
      const hot = Math.round(radius * heat);
      const cx = Math.round(48 + (x - 48) * 0.8), cy = Math.round(24 + (y - 24) * 0.8);
      puff(cx, cy, hot + 1, frame < 4 ? P.gold : P.red);
      puff(cx, cy, hot - 1, frame < 4 ? P.cream : P.orange);
      if (frame >= 4) puff(cx, cy, hot - 2, P.gold);
    }
    puff(48, 24, [6, 9, 13, 12, 11, 6, 0][frame], frame < 4 ? P.cream : P.gold);
    if (frame < 6) flash([0.3, 0.55, 0.59, 0.47, 0.39, 0.2][frame], frame < 3 ? '#fffdf0' : P.cream);
  }
  // Fragments travel in arcs and cool independently of the rising smoke.
  const sparks = [[-44, -7], [-32, -19], [-9, -21], [18, -21], [39, -14], [44, 6], [30, 17], [11, 20], [-24, 18], [-39, 12]];
  const travel = [0, 0.55, 0.75, 0.88, 0.94, 0.98, 1, 1, 1, 1][frame];
  sparks.forEach(([dx, dy], i) => {
    if (frame === 0 || frame > 7 + i % 3) return;
    const x = 48 + Math.round(dx * travel), y = 24 + Math.round(dy * travel + frame * (frame - 5) * 0.32);
    if (y > 43) return;
    const size = frame < 6 ? 3 : 2, tail = Math.sign(dx);
    rect(x - 1, y - 1, size, size, frame < 5 ? P.red : P.dark);
    if (frame < 7) rect(x - tail, y - 1, 2, 2, frame < 5 ? P.cream : P.gold);
    if (frame < 4) rect(x - tail * 3, y - Math.sign(dy), 2, 1, P.gold);
  });
  return d.canvas;
}

export type ArtSheet = { source: string; frames: HTMLCanvasElement[] };
export function actorSheets(): ArtSheet[] {
  return [
    { source: 'Visual/character/character.png', frames: Array.from({ length: 8 }, (_, i) => bob(i, i === 7 ? 'air' : 'run')) },
    { source: 'Visual/character/characterIdle.png', frames: [bob(0, 'idle'), bob(1, 'idle')] },
    { source: 'Visual/enemies/gumbo/enemy.png', frames: CYCLES.enemyMove.order.map((_, i) => gumbo(i)) },
    { source: 'Visual/enemies/plane/plane.png', frames: CYCLES.plane.order.map((_, i) => plane(i)) },
    { source: 'Visual/environment/rocket.png', frames: CYCLES.rocket.order.map((_, i) => rocket(i)) },
    { source: 'Visual/environment/turret.png', frames: [0, 1, 2, 3, 4, 5].map(turret) },
    { source: 'Visual/environment/explosion.png', frames: Array.from({ length: EXPLOSION_FRAMES }, (_, i) => explosion(i)) },
    { source: 'Visual/enemies/gumbo/enemySquash 1.png', frames: [0, 1].map(i => {
      const d = painter(32, 20);
      const height = 7;
      d.c.drawImage(gumbo(i), 0, d.canvas.height - height, d.canvas.width, height);
      return d.canvas;
    }) },
  ];
}
export function combine(frames: HTMLCanvasElement[]) {
  const d = painter(frames[0].width * frames.length, frames[0].height);
  frames.forEach((f, i) => d.c.drawImage(f, f.width * i, 0)); return d.canvas;
}

function cloud(d: Painter, cx: number, cy: number, size = 1) {
  const pts: Point[] = [[0, 12], [8, 12], [8, 5], [22, 5], [22, 0], [42, 0], [42, 5], [55, 5], [55, 11], [66, 11], [66, 18], [0, 18]];
  d.poly(pts.map(([a, b]) => [cx + a * size, cy + b * size]), '#dd9f7d');
  d.poly(pts.map(([a, b]) => [cx + a * size, cy + b * size - 3]), '#ffdab0');
  d.rect(cx + 22 * size, cy + 2 * size, 20 * size, 2 * size, '#ffe6bd');
}
export function scenery() {
  const d = painter(640, 360), { rect: r, poly } = d;
  for (let i = 0; i < 12; i++) {
    const colors = ['#e7a580', '#eaaa82', '#edaf85', '#f0b588', '#f2bb8d', '#f5c295', '#f5c79b', '#f4cba3', '#f1cba5', '#ecc6a3', '#e8bfa0', '#e1b599'];
    r(0, i * 30, 640, 30, colors[i]);
  }
  // A quiet sky leaves enough contrast around aircraft and falling rockets.
  poly([[110, 85], [115, 73], [127, 68], [140, 68], [151, 74], [156, 85], [153, 99], [142, 106], [125, 106], [114, 98]], '#ffdfac');
  r(109, 88, 49, 3, '#f2bb8d'); r(116, 100, 34, 3, '#f2bb8d');
  cloud(d, 18, 80, 1.15); cloud(d, 270, 42, 0.8); cloud(d, 489, 106, 1.4); cloud(d, 337, 160, 0.65);
  poly([[0, 270], [0, 245], [32, 232], [59, 239], [93, 218], [128, 229], [161, 206], [189, 221], [233, 233], [276, 214], [305, 227], [346, 218], [385, 235], [417, 207], [449, 220], [480, 214], [521, 234], [554, 224], [598, 237], [640, 219], [640, 280]], '#c99f8b');
  poly([[0, 290], [0, 261], [58, 247], [82, 254], [143, 239], [179, 253], [240, 244], [281, 266], [336, 249], [376, 258], [421, 239], [469, 255], [531, 244], [582, 259], [640, 246], [640, 299]], '#af9783');
  // Silhouettes: background only, no false playable ledges.
  for (let i = 0; i < 49; i++) {
    const px = i * 14, h = 7 + (i * 13 % 16), base = 282 + i * 7 % 4;
    r(px, base - h, 2, h + 12, '#89907c');
    poly([[px - 6, base], [px + 1, base - h], [px + 8, base]], '#92977f');
  }
  r(0, 294, 640, 66, '#8e957e');
  r(280, 284, 28, 10, '#9b9b84'); r(290, 279, 9, 5, '#9b9b84');
  r(346, 281, 1, 13, '#8e957e'); r(346, 282, 8, 3, '#a99d83');
  return d.canvas;
}

export function water(frame = 0) {
  const d = painter(640, 360), { rect: r } = d;
  r(0, 327, 640, 33, P.water); r(0, 327, 640, 2, '#619fba');
  r(0, 342, 640, 18, '#2d6e8c');
  for (let i = 0; i < 48; i++) {
    const px = (i * 47 + frame * (i % 2 ? 2 : -2) + 640) % 640, py = 330 + i * 7 % 29;
    r(px, py, 4 + i % 6, 1, i % 3 ? '#528fa8' : P.foam);
  }
  return d.canvas;
}

export function terrain(polygons: { name: string; points: { x: number; y: number }[] }[], screenX: (x: number) => number, screenY: (y: number) => number) {
  const d = painter(640, 360), { rect: r } = d;
  const shapes = polygons.filter(p => ['ground', 'Shore'].includes(p.name)).map(p => ({ name: p.name, pts: p.points.map(v => [screenX(v.x) / 2, screenY(v.y) / 2] as Point) }));
  // A single clipped soil pass avoids seams between original collision polygons.
  const mask = new Path2D();
  for (const { pts } of shapes) {
    mask.moveTo(...pts[0]); for (const pt of pts.slice(1)) mask.lineTo(...pt); mask.closePath();
  }
  d.c.save(); d.c.clip(mask);
  r(0, 0, 640, 360, P.soil);
  for (let yy = 312; yy < 360; yy += 9) r(0, yy, 640, 3, yy % 2 ? '#744a35' : '#96603e');
  for (let i = 0; i < 450; i++) {
    const px = i * 137 % 640, py = 310 + i * 53 % 50;
    r(px, py, i % 3 + 1, 1, i % 3 ? '#b77a4b' : '#503e32');
    if (i % 7 === 0) { r(px, py + 1, 3, 1, '#553e32'); r(px, py, 2, 1, '#c78e5b'); }
  }
  // Highlight exactly the exposed ground tops; preserve the curved shore lip.
  const top = Math.min(...shapes.flatMap(s => s.pts.map(p => p[1])));
  r(0, top, 640, 2, P.ink); r(0, top + 2, 640, 2, '#d8a268'); r(0, top + 4, 640, 2, '#a67548');
  for (const { name, pts } of shapes.filter(s => s.name === 'Shore')) {
    void name;
    const edge = pts.slice(2).concat([pts[0]]);
    d.c.strokeStyle = P.ink; d.c.lineWidth = 2;
    d.c.beginPath(); d.c.moveTo(...edge[0]); edge.slice(1).forEach(p => d.c.lineTo(...p)); d.c.stroke();
  }
  // Small roots and stones never extend above the landing line.
  for (let i = 0; i < 40; i++) {
    const px = i * 31 + 6;
    r(px, top + 6, 1, 4 + i % 4, '#584435'); r(px, top + 9, 4, 1, '#584435');
  }
  d.c.restore(); return d.canvas;
}

export const ART_LABELS = ['Bob', 'Gumbo', 'Skull aircraft', 'Rocket', 'Artillery turret'];
