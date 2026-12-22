# Soldier Bob baseline specification

Status: complete for static review, 2026-12-08. Owner review is pending. No original executable was run during this capture.

This describes the [archived Unity project](https://github.com/Kireki/soldier-bob-remastered/tree/5c79bf19d2c2c48df356208af0be1d013a431925/baseline), including its quirks. Paths beginning with `baseline/` refer to that revision. It is the reference for later browser-core planning. It does not silently substitute proposed fixes, upgraded controls, or new artwork for original behavior.

## Evidence and reproduction

**V — Verified from project data:** decoded scene/prefab/settings/import records or directly inspected scripts. **I — Inferred:** a conclusion or illustration derived from that evidence. **U — Unresolved:** requires runtime observation or an owner decision. No finding in this specification is labeled runtime-verified.

The capture covers **47 serialized source files / 509 objects, 139 source assets, 53 imported sprite frames, and 358 original-file hashes**. Every extracted source object consumed its declared byte span. Local pointers, resolvable external object pointers, sprite-source dimensions, transform hierarchies, and source-frame bounds are checked. Unity texture/audio/mesh payloads and unrelated cache metadata are deliberately skipped; the asset files themselves are preserved and hashed.

- [scene.json](baseline/scene.json): raw fields, object identifiers, script references, original hierarchy, derived world matrices/collider outlines, project settings, build evidence, and the complete original-file hash manifest.
- [assets.json](baseline/assets.json): source paths and hashes, reference usage, cache provenance, source-PNG and imported-texture rectangles, animation clips/controllers, fonts, and audio metadata.
- [Arena layout](baseline/reference/arena-layout.svg): measured collision geometry and annotated reference points. **A static reconstruction, not a gameplay screenshot.**
- [Original sprite reference](baseline/reference/original-sprites.svg): unmodified original PNG sheets embedded at display scale.
- [Capture instructions](baseline/README.md): regeneration, validation, supported format, and limitations.

Primary sources are the saved gameplay scene [1level.unity](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/1level.unity), the [prefabs](https://github.com/Kireki/soldier-bob-remastered/tree/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Prefabs), [project settings](https://github.com/Kireki/soldier-bob-remastered/tree/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/ProjectSettings), scripts linked below, and [cached imports](https://github.com/Kireki/soldier-bob-remastered/tree/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Library/metadata). All binary object IDs below are scoped to their source file. Missing `.meta` files are compensated for by `Library/guidmapper` and the cached importer records; these caches should remain with the reference archive.

## Project and scene flow [V]

The saved scenes use Unity 4.3.1f1; some earlier prefabs, animations, and materials identify 4.3.0f4. The scripts use UnityScript and Unity's legacy 2D physics, Animator, GUIText/GUITexture, TextMesh, audio, and PlayerPrefs APIs.

| Build index | Saved scene | Entry and exit behavior |
| --- | --- | --- |
| 0 | MainMenu | Start loads 1; Options loads 3; Exit calls `Application.Quit`. Mouse-over button text turns yellow. |
| 1 | 1level | Survival play; player death routine loads 2 when its counter is already zero. Escape toggles pause. |
| 2 | GameOver | Displays temporary saved score; Play again loads 1; Exit returns to 0. |
| 3 | Options | Music toggle persists `muted`; tutorial opens 4; Return opens 0. |
| 4 | howTo | Shows tutorial images 1, 2, and 3 sequentially; the final click returns to Options (3). |

Evidence: [menuText.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/menuText.js), [gameOverText.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/gameOverText.js), [optionsText.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/optionsText.js), [changeTutorPic.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/changeTutorPic.js), and `EditorBuildSettings.asset` object 1.

There is one gameplay arena and no scripted win condition, timed end, level progression, upgrades, or increasing spawn rate. The loop is movement/jumping -> avoiding hazards and exploiting enemies/artillery -> accumulating score -> death/respawn -> game over -> retry. Survival time itself gives no points: `IncreasePoints` is commented out.

**Build correspondence:** both `bob.apk` and the Windows archive `built.rar` contain `level0`–`level3`, versus five enabled scenes in the saved project. Their UnityScript assembly hashes differ from one another and from the cached editor assembly. Counts do not establish which exact scene/version is missing. Treat packaged behavior as separate-version evidence until compared, not as proof of the current source behavior. The Windows build is `bob.exe`; the other package is Android. No compatible Unity editor, Android emulator, or Wine runtime was found in the capture environment, so package contents were inspected without launching them. Full hashes are in `scene.json`.

## Arena, geometry, and camera [V unless marked]

Coordinates are original Unity units: +x right, +y up. Do not equate Unity units to browser pixels yet. Derived world matrices compose full parent translation, quaternion rotation, and scale, including the mirrored right shore. Raw local data is retained. Prefab positions describe authoring coordinates; instantiated objects use the position/rotation passed by their scripts.

| Object / role | Scene GameObject ID | World x | World y |
| --- | ---: | ---: | ---: |
| Character | 245825777 | 4.670 | -6.033 |
| enemy | 2116307496 | 36.291 | -6.790 |
| Shore | 1051783463 | 9.205 | -9.968 |
| Shore | 2122747192 | 22.491 | -9.969 |
| leftWall | 774855860 | -8.549 | -20.790 |
| rightWall | 1802352570 | 38.684 | -20.790 |
| spawnPointLeft | 2093528500 | -18.863 | 12.424 |
| spawnPointRight | 102142795 | 46.490 | 12.424 |
| shuter | 444147760 | -0.864 | 0.168 |
| shuter | 766877042 | 32.135 | 0.168 |
| icon | 154860329 | 32.089 | -1.152 |
| icon | 2133826301 | -0.910 | -1.152 |

The main ground top is approximately y = -7.202. The shore polygons curve down toward the gap; the gap is not a single rectangular collider. Water objects have renderers but no damage script or water collision volume. Falling kills Bob through the player's `y < -10` check. The walls extend from approximately y = -46.920 to 5.340, below the plane flight line.

The fixed orthographic camera is scene object 1336974863, centered at (15.322, 2.532, -10), half-height 14. `followPlayer.js` exists but is not attached in this scene. The scripts attached to the two aircraft spawn points are `spawnFollowBehaviour.js`, both **disabled**. The frame height is 28 units; visible width depends on aspect ratio. At illustrative 16:9, horizontal bounds are approximately -9.567 to 40.211. The project saves desktop defaults 1024×768 and old web defaults 960×600, with native/fullscreen settings also present. These do not establish a single runtime aspect ratio. The diagram explicitly assumes 16:9 [I].

Bob's main body box is 2×1.71 local units centered at (0,-0.39), with a second 2.5600002×0.0346875 foot box centered near (0,-1.202). His scene root scale is about 0.627926 in x/y. The child `helm` has a seven-vertex polygon and tag `helmet`; its own translation and nonuniform scale are included in the exported outline. The root tag is `Player`. Terrain and the artillery top surfaces use `arenaBot`. All remaining shapes, body settings, triggers, and offsets are in `scene.json`.

## Input and Bob's movement [V]

Evidence: [characterMovement.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/characterMovement.js), scene script object 245825783/body 245825782, and `InputManager.asset` object 1.

| Input | Actual original behavior |
| --- | --- |
| Left/right or A/D | Smoothed `Horizontal` axis applies horizontal force each fixed step; negative/positive input flips Bob's x scale and facing. |
| Up/down or W/S | Any nonzero `Vertical` axis attempts a jump when the grounded flag is true. Both signs can jump. |
| Space | A `Jump` input mapping exists, but this player script never reads it. Space is not an implemented jump input here. |
| Touch left/right quarter | Forces the movement axis to -1/+1. Multiple touches are iterated; later values can overwrite earlier ones. |
| Touch middle half | Attempts a jump when grounded; unlike keyboard jumping, this branch does not play the jump sound. |
| Escape | Pauses/resumes via `pauseGame.js`. |

`Horizontal` and `Vertical` keyboard axes have gravity 3, sensitivity 3, dead zone approximately 0.001, and snap enabled. Joystick axis mappings also exist, but no dedicated gamepad flow is implemented.

Saved player settings are speed 5, jumpForce 120, mass 10, linear drag 2, angular drag 0.05, gravity scale 3, and fixed rotation. Global 2D gravity is (0,-9.81); fixed timestep is approximately 0.02 seconds. The code applies `(axis × speed × 100, 0)` force every fixed step and `(0, jumpForce × 100)` once per allowed jump. These are forces, not directly transferable browser velocities; no explicit horizontal speed cap or jump-height cut is implemented. No runtime jump height, stopping distance, or rocket-return trajectory was measured [U].

The flag named `olegSmelov` starts true, becomes false when jumping, and resets when any collision/trigger callback sees `arenaBot`. There is no contact-normal or downward-motion check. Held vertical input can jump again after landing, and the initial true flag permits an airborne initial jump. The running animation boolean is set only when moving and not marked jumping.

## Entities and their lifecycle [V]

### Ground enemy

Evidence: [enemyMovement.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/enemyMovement.js), [enemyHelmetReaction.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/enemyHelmetReaction.js), scene enemy object 2116307496, and `enemy.prefab`.

One enemy is already placed in the scene. The saved enemy speed is **2**, overriding the script default 1; it initially faces left. Each fixed step while active, the script assigns velocity `(±2, 0)`, repeatedly resetting vertical velocity. Its body has mass 10, no linear drag, gravity scale **60**, and fixed rotation. Grounded/falling behavior should not be inferred from gravity alone because the script writes vertical velocity every step.

Side trigger strips turn the enemy around when their callbacks see `wall` or `enemy` tags. The layer matrix disables enemy–enemy contact, so that branch alone does not establish enemies bouncing off one another. The top child `hat` is a polygon with the stomp script. On Player contact it sets `squashed`, gives Bob upward force 4000, sets the animation boolean, awards 50 once using a guard, and disables that script. Squashing zeroes enemy velocity, destroys one BoxCollider2D selected by `GetComponent`, and schedules destruction after one second; other colliders are not explicitly all removed.

A Player collision received by the enemy's body script plays an explosion, sets `exploded`, schedules destruction at +1 second, and sends `Die` to all colliders in a radius of 2. There is no shared stomp/body priority guard. Calling enemy `Die` destroys it only if its explosion timer is still zero. It is also removed by `OnBecameInvisible`.

### Aircraft

Evidence: [planeCreate.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/planeCreate.js), [planeFly.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/planeFly.js), [spawnRocket.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/spawnRocket.js), [spawnEnemy.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/spawnEnemy.js), and `plein.prefab` script objects 11400000/11400002/11400004.

Aircraft spawn from either fixed side with roughly equal random probability. The left-spawned plane sets `facingRight=true`; right-spawned planes retain false. Movement adds ±0.1 to world x each fixed step: approximately **5 units/second at the saved 50 Hz timestep** [I, arithmetic]. The aircraft body has mass 1 and zero gravity; its root BoxCollider2D is a trigger. Its root scale is approximately 3.90064; the 464×256 source frame makes it much larger than Bob.

The plane prefab carries both rocket and ground-enemy spawners. Both instantiate from its first child transform. Its saved health is **3**, overriding `spawnRocket.js`'s declared 8. `TakeDamage` subtracts one and calls `Die` at zero or below. `Die` plays an explosion, sets `exploded`, zeroes Rigidbody2D velocity, schedules destruction after one second, and adds **800**. It does not set a death guard or disable movement/spawner scripts or colliders. Transform-based flight can therefore continue during the death interval. Leaving visibility also destroys the plane.

A rocket blast sends `Die` directly, bypassing aircraft health. Artillery uses `TakeDamage` and normally requires three registered calls at the saved health. Repeated callbacks can change that result; neither aircraft death nor artillery hit scoring is guarded.

### Rockets and helmet response

Evidence: [seekPlayer.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/seekPlayer.js), [bounceRocket.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/bounceRocket.js), `rocket.prefab` scripts 11400000/11400002 and body 5000000, plus `rocket.physicsMaterial2D` object 6200000.

The rocket body has mass approximately 0.9, zero drag, zero gravity, scale approximately 0.65, and saved targeting factor approximately **6.97**. On spawn it finds Bob and applies force `(Bob.x−rocket.x, Bob.y−rocket.y−2) × speed × 5` once. The force depends on launch distance. Its orientation uses an atan division and quadrant adjustment; there is no continuous steering update.

Helmet contact is automatic. The callback reads a contact normal and the body's current velocity, assigns `(2 × dot(v,n) × n − v) × reflectMultiplier`, plays the metal sound, and awards **100 once per rocket** via `yieldedPoints`. The saved multiplier is 1 and the rocket physics material has bounciness 1 / friction 0. The callback reads velocity in Unity's collision pipeline; do not treat this expression alone as a measured outgoing trajectory or replace it with a different reflection formula in the baseline description [U]. The tutorial explicitly presents returning rockets into planes as the intended scoring maneuver [I, intent supported by tutorial].

Any non-helmet collision, or any trigger callback, stops the rocket, sets `exploded`, plays explosion audio, invokes a radius-2 blast, removes its PolygonCollider2D, and schedules removal at +1 second. A visibility callback can remove it earlier. There is no separate exploding-state guard. Blast queries use `OverlapCircleAll` and `SendMessage("Die", DontRequireReceiver)` on each collider's own GameObject, without deduplicating Rigidbody roots or applying a damage-layer mask. Objects without `Die` ignore the message.

### Ammo-box/artillery assemblies and projectiles

Evidence: [shootAmmo.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/shootAmmo.js), [bulletPropel.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/bulletPropel.js), `ammoBox.prefab`, and `bullet.prefab`.

The two assemblies contain a static/kinematic `wall`, a top surface, a dynamic `icon` using the turret sprites, and a `shuter` tagged `spawnBullet`. The icon is linked to the wall with a vertical SliderJoint2D constrained to translation 0–0.3, without a motor. It is a reusable collision-operated mechanism; the code does not consume an ammo pickup.

When Player collision reaches the icon, it awards **10**, finds the nearest tagged `spawnBullet` point, and instantiates a projectile there. It accepts any such Player collision, with no explicit cooldown or direction filter.

The projectile has a solid PolygonCollider2D, mass 1, no drag/gravity, and saved speed factor 10. Its renderer initially references `rocket_0`. Its hit routine listens to trigger events (for example, entry into an aircraft trigger); solid terrain contact alone has no scripted hit handler. On start it applies upward force `speed × 100` and sets a three-second lifetime. Every trigger callback plays the explosion, sets `exploded`, stops velocity, changes the timer to +1 second, awards **100**, and calls `TakeDamage` on the **nearest plane**, irrespective of which collider was touched. It has no target-tag filter, no already-hit guard, no collider removal on hit, and no null check when no planes exist. It also removes itself on becoming invisible.

## Scheduling, interactions, and score [V]

All timers use scaled `Time.time`; pausing stops their progression. Tests use `>` rather than `>=`; repeated timers advance once per Update callback, not in a while loop. Timing below is relative to each spawner's Start, not a guarantee of exact wall-clock callback execution.

| Event | Initial delay | Repeat interval | Source |
| --- | --- | --- | --- |
| Plane from random side | 2 s from Bob's Start | 5 s | `planeCreate.js` |
| Rocket from each plane | 2 s from plane Start | 3 s | `spawnRocket.js` |
| Ground enemy from each plane | 1 s from plane Start | 9 s | `spawnEnemy.js` |

The `spawnTime` values serialized in prefabs are overwritten in Start; they are not the effective initial delay.

| Contact/event | Original response | Score |
| --- | --- | --- |
| Player with enemy top callback | Squash enemy and bounce Bob | +50, guarded once per top script |
| Player with enemy body callback | Enemy radius-2 explosion; eligible `Die` receivers affected | No direct bonus |
| Rocket with helmet | Automatic response and metal sound | +100 once per rocket |
| Rocket with another allowed collider/trigger | Radius-2 blast and explosion lifecycle | Any plane `Die` calls add +800 each |
| Player with artillery icon | Spawn upward artillery projectile | +10 per collision callback |
| Artillery trigger callback | Explosion; nearest plane receives `TakeDamage` | +100 per callback |
| Plane `Die` | Explosion; delayed removal | +800 per call, unguarded |
| Player below y=-10 | Invoke player `Die` | No bonus |
| Water sprite overlap | No explicit water contact logic | None |
| Player with aircraft trigger | No explicit aircraft-contact damage handler | None |
| Artillery with solid terrain | Physical contact; no OnCollision hit routine | None |

The counter is GUIText `points` initialized to `000`, updated through string parsing. No per-second survival bonus or permanent best score is implemented. Death stores string `Score`; `getScore.js` displays it on GameOver and deletes that key.

### Layer filtering

The saved layer matrix is part of behavior, not just tags. Bob/helmet/terrain are layer 0; rockets **and artillery projectiles** are 8 (`rockets`), enemies/hat 9 (`gumbas`), boundaries 10 (`walls`), aircraft 11 (`planes`), and the artillery assemblies 12 (`turret`). For the relevant layers:

| Layer | 0 Default | 8 Projectiles | 9 Enemies | 10 Walls | 11 Planes | 12 Turret |
| --- | --- | --- | --- | --- | --- | --- |
| 0 Default | Y | Y | Y | Y | Y | Y |
| 8 Projectiles | Y | N | N | Y | Y | Y |
| 9 Enemies | Y | N | N | Y | N | N |
| 10 Walls | Y | Y | Y | Y | N | Y |
| 11 Planes | Y | Y | N | N | N | Y |
| 12 Turret | Y | Y | N | Y | Y | Y |

Y means the layer pair is enabled; N means filtered out. Colliders still need appropriate trigger/solid configuration for a callback. Radius damage does not inherit these contact restrictions: the scripts query all overlapping colliders. In particular, projectiles on layer 8 do not contact one another or layer-9 enemies, but can contact aircraft. The complete matrix is retained in `Physics2DSettings.asset`'s extracted record.

## Lives, respawn, pause, and storage [V]

Evidence: [characterMovement.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/characterMovement.js), [pauseGame.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/pauseGame.js), [pauseMenu.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/pauseMenu.js), [getScore.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/getScore.js), [muteMusic.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/muteMusic.js), and [checkAndMute.js](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Scripts/checkAndMute.js).

Player health starts at 3. `Die` returns immediately if `dead` is already true; otherwise it sets `dead`, starts a two-second reset coroutine, and checks whether health is already zero. For nonterminal deaths it hides Bob's renderer for 0.4 seconds, removes the corresponding life icon, shows the renderer, subtracts one health, and teleports to **(-1,-8,0)**. Rigidbody velocity is not explicitly reset, and colliders/movement/spawning remain active.

The source checks health **before** subtracting, so three counted deaths leave health zero with all three icons gone; the next eligible death loads GameOver. This is the implementation's four-death consequence, not a new design rule. The two-second `dead` flag suppresses further player `Die` effects; it is not an explicit physics-disabled state or a full-duration flashing effect. Coroutine scheduling and simultaneous contacts remain runtime-dependent [U].

Escape sets `Time.timeScale` to 0/1, toggles the pause-menu component and cursor, plays the pause sound, and calls music Pause/Play. The menu offers Resume and Quit-to-main-menu; quitting restores time scale to 1. The source uses Play on resume, not UnPause; audible restart/position behavior has not been measured [U].

`muted` is persisted as 0/1. Options controls the camera audio source; `checkAndMute` initializes the music source in the main menu/gameplay. It does not globally mute every effect source. `Score` is a temporary final-score transfer, not a best-score record. There are no explicit focus-loss, resize, or hidden-tab handlers in these scripts.

## Original art, animation, and audio

The [tutorial gameplay capture](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/menus/1.png) shows the intended peach sky, white block clouds, dark brown platforms, saturated blue water, olive-helmeted Bob, tiny red-hatted ground enemies, and oversized dark skull aircraft. [Tutorial controls](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/menus/2.png) illustrates three touch regions. [The final tutorial panel](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/menus/3.png) establishes the comic military tone. These are original annotated images, not newly executed screenshots.

Defining continuity features for later upgrade review are Bob's helmet/body silhouette and band, the ground enemy's low rounded shape and red hat, the aircraft silhouette/skull, the large aircraft-to-player size contrast, the warm sky versus blue-water palette, and the terrain's heavy dark outlines. This visual description is an interpretation of the original images [I], while paths, colors, rects, scales, and timings below are extracted data [V]. The red handwriting belongs to tutorial annotations, not the normal playfield.

### Sprite source rectangles [V]

| Source sheet | PNG size | Imported sprites | Source frame size |
| --- | ---: | ---: | --- |
| character/character.png | 1024×512 | 8 | 256×256 |
| character/characterIdle.png | 512×256 | 2 | 256×256 |
| enemies/gumbo/enemy.png | 1536×256 | 6 | 226×162, 227×162, 242×162, 243×162, 257×162 |
| enemies/gumbo/enemySquash 1.png | 512×170 | 2 | 256×170 |
| enemies/plane/plane.png | 928×256 | 2 | 464×256 |
| environment/Shore.png | 128×512 | 1 | 128×512 |
| environment/cloud1.png | 128×128 | 1 | 128×128 |
| environment/cloud2.png | 256×256 | 1 | 256×256 |
| environment/cloud3.png | 256×256 | 1 | 256×256 |
| environment/explosion.png | 3072×256 | 6 | 512×256 |
| environment/ground.png | 1791×256 | 1 | 1791×256 |
| environment/rocket.png | 2560×256 | 4 | 640×256 |
| environment/rocketExplosion.png | 1536×256 | 6 | 256×256 |
| environment/skies.png | 256×256 | 1 | 256×256 |
| environment/turret.png | 512×176 | 2 | 256×176 |
| environment/water.png | 1024×256 | 1 | 1024×256 |

`assets.json` separates **source PNG rectangles** from **imported Sprite rectangles**. Unity downsizes some sheets to a maximum texture width of 1024, producing fractional runtime rectangles: the 3072×256 explosion source has six 512×256 source frames but imported frames approximately 170.667×85.333. The 2560×256 rocket source has four **640×256** source frames, not ten frames inferred from 256-pixel spacing. Original TextureImporter slicing is the authoritative source-coordinate record. Single-sprite images use the full source image. Both top-left and bottom-left conventions are provided.

All source sheets are retained at their original resolution. Imported Sprite records, pixel-to-unit values, offsets, meshes, and importer filtering settings are also retained for reconstruction. The original sprite imports generally use point filtering; verify each actual importer instead of applying a blanket visual conversion.

### Animation clips and controllers [V]

| Clip | Sprite key count | Saved duration (s) |
| --- | ---: | ---: |
| [turret](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Prefabs/turret.anim) | 3 | 0.516667 |
| [character_run](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/character/character_run.anim) | 7 | 0.516667 |
| [idle](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/character/idle.anim) | 3 | 2.016667 |
| [jumping](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/character/jumping.anim) | 1 | 0.016667 |
| [enemyMove](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/enemies/gumbo/enemyMove.anim) | 6 | 0.600000 |
| [enemySquashed](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/enemies/gumbo/enemySquashed.anim) | 3 | 1.016667 |
| [plane](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/enemies/plane/plane.anim) | 3 | 0.500000 |
| [Explosion](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/environment/Explosion.anim) | 6 | 1.300000 |
| [bulletdefault](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/environment/bulletdefault.anim) | 0 | 1.000000 |
| [rocket](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/environment/rocket.anim) | 4 | 0.916667 |
| [rocketExplosion](https://github.com/Kireki/soldier-bob-remastered/blob/5c79bf19d2c2c48df356208af0be1d013a431925/baseline/Assets/Visual/environment/rocketExplosion.anim) | 7 | 0.516667 |

Clip duration is the saved stop time minus start time. All eleven saved clips have loop enabled. Nominal sample rate is 60, but sprite changes occur at their explicit key times. Controller state multipliers further change playback speed: Bob run 2×; enemy move 0.43×; aircraft flight 3.3×; rocket flight 2.63×; rocket explosion 2.01×. Consequently Bob's run clip lasts about 0.2583 seconds at its state speed, and the plane flight clip about 0.1515 seconds [I, duration arithmetic]. Exact keyframes, float curves, controller transitions, exit conditions, and default states are retained in `assets.json`.

Bob's controller uses `running`/`jumping` booleans and idle/run/jump states. The enemy controller branches from movement to exploded or squashed. Aircraft and rockets transition to explosion on `exploded`. The artillery icon loops `turret.anim`. Some explosion clips are longer than their one-second scripted destruction timer and may be cut short; controller transition timing also affects what is seen [U, runtime presentation].

### HUD, menus, fonts, and sounds [V]

The gameplay score is `GUIText` object 1814662264, font `5x5_pixel.ttf`, size 28, at normalized position approximately (0.5,0.93). Three GUITexture life icons use `characterSingle.png`, at normalized x≈0.04088 and y≈0.9002/0.8102/0.7002, with saved pixel insets and scale retained in `scene.json`. Menu labels use TextMesh, pixel fonts, white/yellow mouse feedback, and a dark background. `Kemco Pixel Bold.ttf` is the second bundled font; exact scene font references and pause-skin styling are in the data.

| File | Duration (s) | Codec / sampling |
| --- | ---: | --- |
| bgm.mp3 | 69.120 | mp3, 44100 Hz, 2 channel(s) |
| explosion.mp3 | 1.320 | mp3, 44100 Hz, 2 channel(s) |
| jump.wav | 0.480 | pcm_s16le, 44100 Hz, 2 channel(s) |
| metal.wav | 0.480 | pcm_s16le, 44100 Hz, 2 channel(s) |
| pause.mp3 | 0.480 | mp3, 44100 Hz, 2 channel(s) |
| squash.wav | 0.480 | pcm_s16le, 44100 Hz, 2 channel(s) |

Jump is used by keyboard jumping, metal by helmet response, squash by stomping, pause by pause/resume, and explosion by enemy/plane/rocket/artillery events. The background music sources loop; their saved volumes and per-event AudioClip references are retained. The capture records audio metadata and wiring, not a subjective music genre or loudness assessment.

### Referenced and unused material

The asset inventory includes mobile standard assets as well as gameplay assets. `reachable_from_build_scene_references` is **saved-reference graph reachability**, including disabled components and prefab-parent links; it is not proof of execution. References from ProjectSettings are listed independently, so an app icon can be used by settings without being reachable from scenes.

`followPlayer.js` has no saved scene/prefab attachment; `spawnFollowBehaviour.js` is present on the aircraft spawn points but disabled. `qBox.prefab`, `ammoBox.controller`, `ammoBox.png`, `bg.png`, `gen 1.png`, and `groundEdge2.png` are outside the enabled-build-scene reference graph. The named `ammoBox.prefab` actually uses turret artwork through its icon. Mobile Standard Assets control setups are not the gameplay controls; the player script implements its own touch zones.

## Quirks and uncertainty register

| ID | Finding | Evidence/status | Consequence for later planning |
| --- | --- | --- | --- |
| Q1 | Health checked before decrement; game over on fourth eligible death despite three icons | V: player death routine and saved health | Preserve in reference; explicitly decide the corrected life rule later. |
| Q2 | Space mapping unused; either Vertical sign jumps; ground flag has no contact-normal test | V: input settings/player script | Original controls and upgraded browser controls must be distinguished. |
| Q3 | Plane health 3, enemy speed 2, and Start timer resets override apparent source defaults | V: saved records plus scripts | Use effective configuration, not declarations alone. |
| Q4 | Artillery damages nearest plane, has no target filter/null guard or hit guard | V: projectile callback | Hits and scoring can differ from what the touched object implies. |
| Q5 | Aircraft death can award repeatedly and leave movement/spawners active during removal delay | V: unguarded methods | Do not describe a clean, terminal death state as original behavior. |
| Q6 | Stomp/body/helmet callbacks can compete; blasts address collider GameObjects without root deduplication | V code; exact simultaneous outcome U | Runtime collision order needs a controlled observation before claiming fidelity. |
| Q7 | Helmet response combines bouncy material and collision-callback velocity math | V settings/code; resulting trajectory U | No measured reflection angle, timing window, or ease of aiming is claimed. |
| Q8 | Saved spawn and respawn coordinates differ; death does not reset velocity | V | Initial entry and subsequent respawns may feel different. |
| Q9 | Imported textures are downscaled and use different rect coordinates from source PNGs | V import metadata | Browser slicing must use source rectangles, preserving recorded world sizing separately. |
| Q10 | Packaged builds differ in scene count and assembly bytes from saved reference | V package inventory/hashes | Any future playthrough must identify which version it verifies. |
| Q11 | Runtime movement, animation/collision ordering, audio resume, aspect/framing, and visibility cleanup not observed | U: no compatible runtime available | These limits remain review inputs; they do not erase the captured static rules. |

No new design decision is needed to finish this static capture. Owner review should confirm the reference's identity and flag any remembered behavior that conflicts with the evidence. Browser-core planning follows that review, using these quirks as explicit decisions rather than silently inherited behavior.

## Validation and handoff

The read-only extractor validates metadata boundaries, object spans, source/reference IDs, hierarchy cycles, quaternion/mirrored transform composition, source sprite bounds, importer/source dimensions, deterministic outputs, and original-file hashes. Seven focused tests cover malformed/truncated data, unsupported format, saved overrides, transformed geometry/inherited inactive state, cyclic hierarchy rejection, and downscaled-versus-source sprite coordinates. All pass.

The arena and sprite diagrams were rendered and visually inspected. Their origins are labeled. `baseline/` is unchanged. Generated JSON/SVG references pass regeneration checks; runtime verification remains explicitly unperformed. This specification and its data are ready for owner review before planning the playable core.
