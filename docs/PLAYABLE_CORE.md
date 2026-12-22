# Stage 2 playable core

The practice core was first verified on 2026-12-08. The movement revision on 2026-12-22 restores Bob's saved Unity forces, input smoothing, gravity and drag. The baseline capture was committed as `47520f6` before this work.

## Play and review

Run `npm ci` and `npm run dev` from the repository root, then open Vite's Local URL. Press **Start** and choose Modern for three refilling Grit badges or Classic for three expendable lives. Choosing a difficulty starts the run. Press **Esc** to pause, change settings, restart or exit to the main menu. Choose **Classic** graphics to play with the original sprites.

![Playfield with score and three Grit badges](visual-upgrade/reference/remaster.png)

This is a screenshot of the running browser core, captured in Chrome at 1280×720. The static baseline geometry diagram remains separately labeled in the baseline reference.

Review movement and stopping, the jump across the gap, stomping from above, and returning a rocket with the helmet. The field retains the saved fixed camera, original shore proportions, spawn points, background, terrain, and character/aircraft scale. Arrow keys or A/D move; Space/W/Up jump; Escape pauses; R restarts. Jump into the underside of a turret to fire upward.

## Implemented

- Phaser 4.2.1 rendering/audio with TypeScript and Vite, all versions pinned in the lockfile.
- Original source-PNG slicing and sprite mesh bounds, including the distinction between source and downscaled imported texture rectangles.
- A self-contained manifest with 19 original textures and 14 terrain polygons. Browser filenames are normalized to avoid encoded ampersand routing problems.
- The original +y-up world, composed source geometry, and a fitted 16:9 review viewport centered on the captured fixed camera.
- Fixed-step movement, convex terrain separation, ground-normal checks, keyboard jump buffering, and a short edge allowance.
- Initial and dropped ground enemies, passing aircraft, per-aircraft rocket and enemy schedules, and launch-time rocket aiming.
- Swept rocket-nose contact, an upper helmet dome proxy, explicit helmet/body resolution, downward stomps, and once-only scoring/destruction.
- Artillery activation once per upward helmet strike, actual-hit aircraft targeting, three-hit plane health, and direct rocket-blast plane destruction.
- Original running/idle/jump, enemy, aircraft, missile, turret, squash, and explosion sprite animation, plus basic hit/return feedback and original audio.
- Start, pause/resume, sound toggle, restart, focus-loss/hidden-tab pausing, safe respawn, temporary protection, and bounded entity/effect cleanup.

The first successful return on a rocket awards 100; stomps award 50; aircraft destruction awards 800. Artillery activation awards 10 and a shot hit awards 100. Terminal state prevents repeats; dead planes stop spawning immediately.

## Reconstruction choices and provisional tuning

Bob's movement uses the [saved scene and input settings](BASELINE_SPEC.md#input-and-bobs-movement-v) and the forces in [characterMovement.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/characterMovement.js). The original Unity runtime was unavailable. The measurements below come from the browser simulation.

| Area | Current rule |
| --- | --- |
| Simulation | 120 fixed steps/second; render-frame catch-up capped at 50 ms; pause resets the accumulator. |
| Movement | Horizontal axis rises and falls at 3/s and snaps through zero on reversal. Speed setting 5 gives 500 force at full input on mass 10, or 50 units/s² before drag on ground and in air. |
| Drag | Linear drag 2 on both axes. With sustained input Bob approaches 24 units/s. Releasing a key lets him coast as the input axis returns to zero. |
| Jump | Force 12,000 over 0.02 s adds 24 units/s before drag and gravity (9.81 × 3). The 100 ms edge allowance and 120 ms jump buffer remain. |
| Ground contact | Convex source polygons; only normals with upward component above 0.6 establish grounded state. |
| Player terrain/body proxy | Axis-aligned half-width 0.6, half-height 0.8. |
| Helmet | Upper half of a radius-0.94 dome centered 0.13 units above Bob's root. |
| Rocket | Aircraft aim once at a point 2 units below Bob. The original launch force gives each velocity component its corresponding displacement × (6.97 × 5 × 0.02 / 0.9). Free flight to the original aim point takes about 1.29 s. The swept nose can hit sooner. |
| Troop | Troops walk at 2 units/s. The original script resets vertical velocity each physics tick, giving a constant fall speed of 9.81 × 60 × 0.02 = 11.772 units/s until contact. |
| Patrol | Troops turn on flat ground with their leading foot about 0.15 units back from each curve. They can walk off either side of a turret. Bob still uses solid turret collisions. |
| Return | Reflect against the contact normal without speed gain; one return bonus per rocket. The outgoing missile follows its updated direction visually. |
| Stomp | Landing on the enemy top cancels the fall, then the original 4,000 force over 0.02 s launches Bob upward at 8 units/s. |
| Modern Grit | A hit costs one of three badges. One badge refills every 10 seconds of simulation time. Further hits preserve the current timer. A refill due on the same tick as a hit resolves first. Pausing freezes recovery. |
| Classic lives | When a life is missing, one 1UP can spawn at a random flat spot across the pit from Bob. It waits 8–14 seconds at two lives or 3–6 at one. Another hit can shorten the pending wait. Collecting a 1UP restores one life and starts another wait if needed. Pickup randomness is independent of aircraft spawns. |
| Rocket contact | Classic retains the original browser collision and two-unit blast radius. Modern checks a radius of 0.1 units inside the red nose. A direct body hit still hurts Bob, while explosions affect only enemies and aircraft. |
| Respawn | With a badge left, Bob returns after 0.4 seconds at the safe start with zero velocity and two seconds of protection. Zero ends the run. Retry clears the score, timers and pickups, restores all three badges and preserves difficulty. |
| Spawns | The first aircraft arrives after 2 seconds. Classic launches one every 5 seconds. Modern waits at least 5 seconds and until the previous aircraft is gone. Each fires its first rocket after 2 s and repeats every 3 s. |
| Troop drops | Starting at age 1 s, each aircraft looks for a clear drop over each bank. Troops drift with the flight direction. The projected fall must clear the turret and land on flat ground. Each bank holds up to four troops, including those in the air. |
| Artillery | Jump into the underside with the crown of the helmet beneath the mount. Each strike fires one shot upward at 25 units/s. The shot damages the struck plane once. Side contacts, landings and corner grazes give no shot or points. |

The movement model assumes each 50 Hz Unity tick retains 96% of velocity after forces. Fractional steps reproduce that decay at 120 Hz, with keyboard input sampled each step. A standing jump rises 4.65 units, peaks after 0.475 s and lands after 1.18 s on level ground. After a half-second run from rest, Bob reaches 11.71 units/s. On a long flat surface he coasts another 8.16 units in the first second after release. Contact friction, sleeping and slider joints are not simulated. Artillery sites use fixed collision surfaces.

The core corrects several documented original quirks: Down/S do not jump; walls do not grant jumps; the same impact cannot both return a missile and damage Bob; artillery targets what it strikes; repeated callbacks cannot multiply plane-destruction points. The three portraits show remaining Grit or lives.

## Code and reproducible checks

- [Simulation](../web/src/simulation.ts): engine-independent rules, geometry queries, fixed clock, actors, timers, damage, scoring, and cleanup.
- [Renderer and browser lifecycle](../web/src/main.ts): source sprites, animation, audio, controls, pause/focus, feedback, and development-only inspection.
- [Game manifest](../web/src/game-data.json) and [media checks](../web/src/game-data.test.mjs) for the assets shipped with the game.
- [Simulation checks](../web/src/simulation.test.mjs): Node's test runner with no additional test framework.
- [Chrome smoke checks](../tools/browser_smoke.mjs): the installed browser, actual keyboard/mouse events, and controlled development scenarios; temporary browser profiles are removed.

Commands:

```sh
npm test
npm run build
# With npm run dev serving in another terminal:
npm run test:browser
```

Results for this delivery:

| Check | Result |
| --- | --- |
| TypeScript and production build | Pass |
| Simulation tests | 42 pass, including Classic pickups, Modern rocket contact, blast immunity, the aircraft limit, Grit loss and recovery, game over, movement, gap traversal, contacts, scoring, spawn schedules, distance-based rockets, both flight directions, turret exits, pit turnarounds, troop limits and two-minute runs in both difficulties. |
| Render-rate independence | Equal simulated outcomes at 30 and 120 rendering frames/s. |
| Long-frame protection | A 10-second frame gap advances at most six fixed steps, with pause resetting carry. |
| Development browser | Chrome 159.0.8154.113 passed keyboard movement and jump, pause and settings, focus loss, restart, natural spawning, game over, retry and both exits to the menu. |
| Core browser outcomes | Return + plane destruction = 900, one stomp = 50 without a body hit, side impact = one hit and no return. |
| Production browser | Built bundle starts, original media decode/load, no console errors/uncaught exceptions/failed requests in the smoke pass; development scenario globals are absent. |
| Original archive and capture | The stage 1 capture remains in the docs. The Unity project is archived in Git history. |

[Fully loaded start screen](visual-upgrade/reference/menu.png) and the gameplay screenshot are captured from this build. The snapshots are review evidence, not pixel-golden tests.

## Review budgets and remaining limits

The provisional desktop review viewport is 1280×720, with a target of 60 rendered frames/s and a fixed 120 Hz model. This pass verifies logical behavior at differing frame rates; it does not claim a native-hardware rendering benchmark. Current uncompressed static build size is about 3.36 MiB, within a provisional 5 MiB review budget. Phaser's separate runtime chunk is about 1.37 MB uncompressed / 357 kB gzip and triggers Vite's default 500 kB chunk warning; the build succeeds. Further payload/performance work belongs to release hardening.

Firefox and Safari, real-hardware performance, and extended human feel testing remain for later validation. Mobile browsers use landscape touch controls with simultaneous movement and jumping. Saving settings and personal best scores between sessions remains future work. No site has been published.

The next review should settle whether movement, return angles, and collision forgiveness feel right at the captured arena scale. Those decisions precede the stage 3 visual slice.
