# Deliverable 1 plan: baseline specification

Status: static capture completed on 2026-12-08; specification and references are ready for owner review.

Scope confirmed on 2026-12-08: document the baseline first. Plan the playable browser core after reviewing this specification.

## Purpose

Produce an evidence-backed description of how the original Soldier Bob is assembled and behaves. The specification must be detailed enough to plan the browser implementation without repeatedly rediscovering legacy Unity settings.

Capture original behavior, known quirks, and uncertainty separately. The agreed remaster direction remains faithful gameplay, recognizable upgraded pixel art, and desktop keyboard support first; this deliverable records the reference rather than implementing that direction.

## Planned outputs

| Output | Contents |
| --- | --- |
| `docs/BASELINE_SPEC.md` | Main reference: gameplay loop, controls, arena, camera, entity behavior, interaction rules, spawning, scoring, lives, scene flow, audio, and uncertainty register. |
| `docs/baseline/scene.json` | Extracted scene and prefab data, including object identifiers, hierarchy, active/enabled flags, local/world transforms, colliders, physics settings, camera, and script overrides. |
| `docs/baseline/assets.json` | Asset inventory: original paths, dimensions, sprite frame rectangles, animation timing, entity/scene usage, fonts, and audio metadata. Unknown mappings are explicit. |
| `docs/baseline/reference/` | An annotated arena layout and reference images linked from the specification. Original tutorial captures and any reconstructed views are labeled by origin. |

A small read-only inspection script may accompany the outputs to make binary extraction reproducible. It must leave `baseline/` unchanged. The temporary inspection code used during planning is exploratory and has not yet been adopted or validated as a repository tool.

## Evidence and confidence

Use the current saved gameplay scene, prefabs, project settings, scripts, and animation/import data together. Script defaults alone do not establish the saved game configuration.

Record each important rule with its source path, relevant object identifier or field where applicable, and one of these evidence labels:

- **Verified from project data:** directly present in saved scene, prefab, settings, or script data.
- **Verified in a running build:** reproduced in a compatible original build, with the build identified.
- **Inferred:** reconstructed from assets, tutorial imagery, or multiple indirect sources.
- **Unresolved:** insufficient or contradictory evidence, with the remaining question recorded.

Treat the APK and archived build as additional evidence. Check their correspondence to the current source before using their behavior to settle a discrepancy. If no compatible runtime is available, document that limit and complete the static specification with explicit uncertainty.

## Work packages

### 1. Establish the project and asset map

- Inventory gameplay scenes, prefabs, scripts, materials, animations, sprite sheets, fonts, audio, and packaged builds.
- Record per-file Unity serialization versions and identify import metadata needed to recover sprite slicing and references.
- Map scene and prefab references to their source assets where recoverable.
- Identify active gameplay components and distinguish unused scripts and mobile standard assets from actual game behavior.

Completion: the specification describes what the saved game uses, with unused or unresolved material clearly identified.

### 2. Capture the arena and camera

- Extract parent hierarchy, active/enabled state, local transforms, and world transforms, including rotation and mirrored scale.
- Record terrain, shore edges, water, boundary walls, spawn points, Bob's starting position, artillery locations, and camera framing.
- Extract collider shapes and offsets separately from visible sprite bounds.
- Record the original coordinate system and units without prematurely choosing browser pixel conversions.
- Produce an annotated layout showing traversable surfaces, hazards, boundaries, and spawn positions.

Completion: every active gameplay object can be located in the original arena, and its visible and collision geometry can be distinguished.

### 3. Specify movement and every entity

- Describe horizontal movement, jumping, grounded detection, facing, animation states, and keyboard/touch input behavior as implemented.
- Record relevant mass, drag, gravity, timestep, force, speed, and timing values from the actual saved configuration.
- Specify Bob, ground enemies, planes, rockets, ammo boxes, and artillery projectiles through their spawn, active, impact/death, and removal states.
- Document rocket targeting at launch, helmet response, enemy stomping, aircraft drops, offscreen removal, and environmental interactions.
- Keep measured runtime behavior distinct from theoretical motion derived from settings.

Completion: each entity has explicit inputs, state transitions, collision behavior, timing, and cleanup rules.

### 4. Specify interactions and the run lifecycle

- Create a collision/interaction matrix covering helmet, body, enemy top/side, plane, projectile, terrain, water/pit, and ammo-box contacts.
- Record damage routes, explosion radius, invulnerability, scoring triggers, and whether events can fire more than once in the original implementation.
- Document the timing of plane spawns, rocket launches, and enemy drops, including initial delays, repeated intervals, and randomness.
- Capture life-counter changes, respawn position and delay, game-over transition, retry, pause/resume, music settings, and saved-score behavior.
- Record original defects and conflicting evidence without silently choosing browser fixes.

Completion: all original scoring and damage outcomes are traceable, and scene transitions and stored values are documented.

### 5. Capture animation, sound, and visual identity

- Recover sprite-sheet frame rectangles, animation sequences, frame timing, loop settings, and state transitions where metadata permits.
- Map sound effects and music to the events that use them; record durations and playback/mute behavior.
- Record defining silhouettes, palette roles, relative character/aircraft scale, HUD layout, and menu/tutorial treatment.
- Identify visual features the later art upgrade must preserve and any asset mappings that remain uncertain.

Completion: the original presentation can be reconstructed from the inventory, or the exact missing information is stated.

### 6. Cross-check and review

- Validate binary extraction boundaries, object counts, references, enabled states, and transform composition.
- Cross-check extracted values against script logic, tutorial images, and prefab overrides.
- Use a compatible original build for targeted verification if available; record build/source differences.
- Review the unresolved items for those that would change future gameplay scope or implementation choices.
- Present the specification, arena layout, verified facts, known quirks, and remaining questions for review.

Completion: material unknowns are visible and bounded, and the next planning step can use a stable baseline reference.

## Findings already established during planning

These findings guide the capture work; they do not replace the completed, cross-referenced specification:

- The saved gameplay scene uses a fixed orthographic camera with size 14. The presence of `followPlayer.js` in the project does not establish an active following camera.
- The arena contains two shores, a central water gap, boundary walls, and two artillery/ammo-box assemblies.
- The plane prefab includes ground-enemy spawning as well as rocket spawning.
- The saved plane health is 3, overriding the value of 8 declared in `spawnRocket.js`.
- Rockets aim at Bob when launched and have no continuous homing update. The saved rocket gravity scale is 0.
- Helmet deflection is automatic on collision; there is no timed-parry input in the baseline.
- The original fixed physics timestep is approximately 0.02 seconds, with world gravity approximately -9.81 and a player gravity scale of 3.
- Saved player health is 3, but the death routine checks for zero before decrementing. The specification must describe the resulting life-counter quirk explicitly.

## Definition of done

- Every gameplay mechanic and scene transition has a documented rule and an evidence source.
- The arena, camera, spawn locations, collision shapes, and important prefab overrides are captured.
- The inventory covers every active asset; unresolved slicing, animation, or reference mappings are explicitly listed.
- Intended tutorial behavior, actual implementation, defects, and uncertainty are distinguishable.
- Runtime verification is described accurately; no reconstructed view is presented as a screenshot of a running original build.
- All generated reference material is inspectable and consistent with the source data.
- `baseline/` is unchanged.
- The specification is reviewed before planning the browser core.

## Boundary of this deliverable

This work produces documentation, extracted reference data, and supporting inspection material. The browser project, gameplay implementation, redesigned controls, new art, balance changes, and deployment belong to later deliverables.

Questions for the owner should be raised only when available evidence cannot resolve a material ambiguity. Existing decisions about gameplay fidelity, sprite recognition, and desktop-first delivery remain settled.

## Delivery record

- Main reference: [baseline specification](../BASELINE_SPEC.md).
- Extracted data: [scene and settings](../baseline/scene.json), [asset inventory and animation data](../baseline/assets.json).
- References: [arena geometry](../baseline/reference/arena-layout.svg), [original sprite sheets](../baseline/reference/original-sprites.svg).
- Reproduction and limitations: [capture instructions](../baseline/README.md).
- Read-only extraction and seven integrity checks pass; all 358 original-file hashes remain unchanged.
- Original executable behavior remains unverified. Owner review is pending; browser-core planning follows that review.
