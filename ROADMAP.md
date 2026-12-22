# Soldier Bob browser remaster roadmap

Status: baseline and playable browser core implemented; representative visual upgrade slice implemented and ready for art-direction review.

## Goal and agreed scope

Create a browser version of Soldier Bob that preserves the original survival-for-score gameplay while improving controls, balance, feedback, and presentation. Retain the game's character and military imagery while allowing revised proportions, silhouettes and aircraft perspective where they improve personality and readability.

Decisions agreed on 2026-12-08:

- Preserve the core gameplay: running, jumping, stomping enemies, deflecting rockets with Bob's helmet, and triggering artillery through ammo boxes.
- Upgrade the pixel art with room to reinterpret the original shapes. Bob remains a square blob under an olive helmet; troops can become rounder and taller, and aircraft can use revised wing shapes and depth.
- Launch for desktop browsers with keyboard controls first.
- Add mobile touch support as a later milestone.

## Baseline findings

The [original project](https://github.com/Kireki/soldier-bob-remastered/tree/5c79bf19d2c2c48df356208af0be1d013a431925/baseline) is preserved in Git history. It uses Unity 4.3.1 and UnityScript. Its scripts are reference material for a fresh browser implementation.

The main loop is:

Move and jump -> avoid hazards -> stomp enemies, deflect rockets, or trigger artillery -> earn points -> lose lives -> game over -> retry.

There is one gameplay scene, supported by a main menu, options, tutorial, and game-over screen. Source inspection found no scripted level completion, campaign progression, or increasing difficulty. Bob's primary tools are positioning and jumping; enemies and environmental objects provide the weapons.

The visual identity combines chunky pixel art, simple silhouettes, short sprite animations, oversized aircraft, tiny ground characters, and comic military imagery. The palette centers on peach skies, brown terrain, bright blue water, olive helmets, and dark skull-marked aircraft.

These findings come from source, asset, scene metadata, and build-setting inspection. The original build has not been played during this analysis. Exact movement feel, collision behavior, and serialized settings need validation in milestone 1.

## Design requirements

### Gameplay and controls

- Retain the original survival loop, arena identity, scoring opportunities, and quick retries.
- Support arrows/WASD for movement and Space for jumping, with clear control instructions.
- Tune predictable acceleration, responsive stopping, jump buffering, and a small edge-jump allowance.
- Make helmet deflections deliberate, repeatable, and visually distinct from body hits.
- Distinguish helmet contact, body hits, stomps, ground contact, and explosion damage explicitly.
- Resolve damage, plane destruction, and scoring events once per intended action.
- Give lives, death, respawning, and temporary protection consistent, visible rules.
- Tune movement, jump distances, camera framing, spawn pressure, and scoring together through playtesting.

### Visual continuity

- Preserve the key visual cues: Bob's oversized olive helmet, helmet band and square blob body, round helmeted troops with expressive rolling motion, and skull-marked aircraft. Exact original silhouettes are flexible.
- Retain the palette's recognizable peach, brown, blue, olive, and dark aircraft colors.
- Establish consistent pixel density, deliberate outlines, clearer shading, and cohesive environmental detail.
- Add expression through running, takeoff, landing, stomping, helmet impacts, explosions, and respawning.
- Use layered backgrounds and animated water while keeping dangerous objects easy to read.
- Keep impact effects brief and provide controls for screen shake and reduced effects.
- Review upgraded assets beside the originals at native and gameplay scales before extending the treatment to all assets.

## Technical direction

Build the TypeScript application with Phaser 4 and Vite. Keep the web game independent of the Unity archive.

Use lightweight platformer physics with explicit helmet and projectile collision handling. Keep gameplay rules and tuning data separate from presentation, and use a fixed simulation step so movement does not depend on rendering frame rate.

Organize the browser game around loading, title, gameplay, tutorial, pause/settings, and game-over states. Start with static hosting and browser storage for settings and personal best scores. Validate browser lifecycle behavior, keyboard focus, and audio activation explicitly.

Pin dependency versions when the implementation begins. Choose performance and loading budgets against agreed reference desktop hardware during the playable-core milestone.

## Milestones

### 1. Capture the original

Static capture delivered: [baseline specification](docs/BASELINE_SPEC.md). Owner review is pending.

Deliverables:

- Record arena geometry, camera limits, collision shapes, spawn timings, scoring rules, and animation frames.
- Inventory the original sprites, fonts, audio, and scene dependencies.
- Separate intended mechanics from accidental behavior and flag values needing playtesting.
- Use the original build as a feel reference if a compatible runtime is available; document any remaining reconstruction assumptions.

Acceptance: every original mechanic has a clear browser specification, with uncertain physics values and behaviors explicitly identified.

### 2. Build the playable core

Implemented for review: [core guide](docs/PLAYABLE_CORE.md) and [stage 2 plan](docs/plans/02-playable-core.md).

Deliverables:

- Create the browser project and repeatable development/build commands.
- Use original assets to implement movement, jumping, platforms, camera, enemies, planes, rockets, and helmet deflection.
- Establish collision priorities and simulation timing.

Acceptance: all core interactions work; movement is responsive and consistent across frame rates; a player can intentionally deflect rockets, stomp enemies, and cross gaps reliably.

### 3. Establish the visual upgrade

Implemented for review: [visual slice and art direction](docs/VISUAL_UPGRADE.md) and [stage 3 plan](docs/plans/03-visual-upgrade.md). The playable build includes an original/remaster artwork switch and a side-by-side reference sheet.

Deliverables:

- Upgrade Bob, one enemy, one plane, a rocket, and a representative environment section.
- Add animation, sound feedback, and impact effects for the representative interactions.
- Establish the palette, pixel scale, outlines, background layering, and HUD treatment.

Acceptance: side-by-side comparison clearly shows continuity with the originals, and the playable scene remains readable during combat. This slice establishes the standard for the remaining artwork.

### 4. Complete and balance the game

Deliverables:

- Complete the arena and remaining upgraded assets.
- Finish ammo-box artillery, scoring, lives, death, respawning, and spawning.
- Tune jump distances, threat density, scoring opportunities, and protection after respawning together.

Acceptance: a complete run feels fair, rewards skill, and supports repeated attempts. Damage and score events resolve exactly once, and the life counter matches the visible rules.

### 5. Finish the browser experience

Deliverables:

- Add title screen, interactive tutorial, pause, settings, game over, instant retry, and persistent personal best.
- Handle viewport resizing, keyboard focus loss, tab switching, audio activation, and unavailable browser storage gracefully.
- Add screen-shake and reduced-effects controls.

Acceptance: the complete start-to-retry flow works using keyboard controls across Chrome, Firefox, and Safari. Returning from a hidden tab or interrupted input cannot leave movement stuck or advance an unfair burst of gameplay.

### 6. Validate and release

Deliverables:

- Playtest readability, controls, difficulty, and replayability.
- Check loading, performance, long sessions, and repeated restarts against the established budgets.
- Prepare the production build, hosting configuration, and a reviewed release candidate.

Acceptance: stable play on reference desktop hardware, reliable settings and best-score persistence where storage is available, no accumulating objects or duplicate events, and successful smoke checks on the supported browsers.

### 7. Add mobile touch

Deliverables:

- Introduce visible touch controls supporting simultaneous movement and jumping.
- Adapt layouts for safe areas, orientation changes, and mobile viewports.
- Tune rendering and effects for mobile performance.

Acceptance: touch players can perform the same core maneuvers reliably without controls obscuring threats. Orientation changes and interrupted touches do not leave inputs stuck.

## Verification priorities

Use focused automated checks for meaningful gameplay rules: helmet versus body contact, stomp recognition, explosion damage, once-only scoring, life exhaustion, and respawn protection. Pair them with browser smoke checks and hands-on movement and readability playtests.

Validate the complete title-to-gameplay-to-game-over-to-retry flow, pause/resume, resizing, focus loss, tab switching, and saved settings. Repeated restarts and longer sessions should not accumulate timers, listeners, projectiles, or other game objects.

## Review order and scope control

The first reviewable deliverable is the playable core using original assets. Movement and helmet deflection must feel right before final art production expands. The next reviewable deliverable is the polished visual slice.

Waves, combos, new enemy types, additional arenas, campaigns, accounts, and online leaderboards are possible follow-up work. Their inclusion requires a later scope decision informed by playtesting; they are outside the agreed first-release scope.
