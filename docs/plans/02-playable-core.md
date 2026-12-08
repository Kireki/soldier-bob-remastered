# Stage 2: playable browser core

Status: implemented and verified for stage 2 mechanics review. Stage 1 was committed as `47520f6`; the user directed proceeding on 2026-12-08. The static baseline remains the reference, with its runtime limits carried forward.

## Reviewable result

A local desktop browser build using the original sprites, a fixed view of the original two shores and gap, keyboard movement/jumping, stompable ground enemies, passing aircraft and their drops, rockets, and automatic helmet deflection. A repeatable practice session permits testing the core without a full lives/game-over flow.

Keep original assets unchanged. Generate a small browser manifest from the captured source rectangles, animation keys, world geometry, and sprite mesh bounds; copy media into ignored build inputs. The authoritative baseline JSON remains unmodified.

## Work order

1. Pin Phaser, TypeScript, and Vite; provide development, type-check, test, build, and preview commands.
2. Convert captured terrain and sprite metadata into browser inputs, preserving +y-up simulation coordinates and explicitly converting them in rendering.
3. Implement fixed-step movement and convex terrain contact, with contact normals, jump buffering, and a short edge-jump allowance.
4. Add enemies, aircraft spawning, enemy drops, and rockets, preserving original timings as initial tuning values.
5. Resolve helmet versus body impacts and stomps explicitly; terminal entities cannot damage, spawn, or score again.
6. Render original animation frames and add basic impact audio/effects, score, pause, restart, and focus-loss handling for review.
7. Verify mechanics with focused simulation tests and a real-browser smoke check, then record observations and remaining tuning questions.

## Explicit reconstruction and improvement decisions

- Use the original fixed-camera center and half-height, with a 16:9 review viewport. Resize by fitting the viewport rather than changing the playable world.
- Keep simulation independent from rendering at 120 fixed steps/second. Phaser handles rendering, input integration, and audio. The small platformer simulation owns convex terrain and swept projectile queries so original shore geometry and collision priority can be tested without a browser.
- A/D and Left/Right move. Space, W, and Up jump; Down/S no longer trigger jumps. Use a 100 ms edge allowance and 120 ms jump buffer as provisional tuning values.
- Preserve automatic contact-based helmet deflection and launch-time rocket aiming. Do not introduce a timed-parry action or automatic aircraft targeting.
- Approximate the helmet crown with a documented dome collision proxy. Choose the earliest swept contact; successful helmet contact must not also resolve as body damage in the same step.
- Stomps require downward motion and crossing the enemy's top. A successful stomp wins over overlapping body contact for that encounter.
- Make deaths, explosions, plane destruction, and score awards terminal/once-only. A dead aircraft stops spawning immediately.
- Reset Bob to a safe standing position with zero velocity after a practice hit, with temporary protection. Full life exhaustion and game-over screens remain later work.
- Artillery is connected as an original-mechanic integration check. Use the actual struck plane, one damage event per projectile, and the captured three-hit plane health; preserve direct rocket-blast plane destruction.
- Movement speeds, rocket speed, and jump impulse are provisional browser tuning, not measured Unity equivalence. Preserve arena proportions and test traversal and interception before refining them.

## Acceptance checks

- The original sprites and terrain are visible, with source-PNG slicing and sprite bounds used correctly.
- Bob can move, stop, jump, land on both shores, cross the gap, and respawn after falling.
- Wall/ceiling contact cannot grant a jump. Buffered and edge jumps work within their defined windows.
- Enemies can be stomped from above; side contact damages Bob. One stomp awards 50 once.
- Aircraft appear from both sides; drops and rocket launches follow their per-aircraft schedules.
- Rockets aim once, can be returned by helmet contact, and damage Bob on body impact. First deflection awards 100 once per rocket.
- Plane destruction awards 800 once and prevents further spawning. Repeated physics contacts cannot award duplicates.
- Escape pauses/resumes; R restarts; hidden/focused-away tabs stop gameplay and clear held input. Resuming cannot trigger a backlog of simulation steps.
- The build type-checks, meaningful simulation tests pass, and the production bundle loads in an installed desktop browser without console errors or missing assets.

## Later scope

Upgraded art belongs to stage 3. Full lives, final balance, complete menus/tutorial/settings/persistence, mobile controls, and publication remain in their roadmap milestones. Stage 2 is a reviewable mechanics prototype, not a claim of cross-browser release readiness.

## Delivery record

- [Implementation and review guide](../PLAYABLE_CORE.md), with screenshots, reconstruction decisions, tuning, and verification limits.
- Original-art practice core implemented, including artillery integration. Full lives and final game-over flow remain later work.
- Nineteen simulation tests pass; production build/type check pass; twelve Chrome smoke-check groups pass against development and production.
- Baseline source and captured reference data are unchanged. Stage 2 implementation is ready for mechanics review.
