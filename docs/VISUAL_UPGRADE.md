# Stage 3 visual slice

Status: updated and verified for art-direction review on 2026-12-22. This is the representative artwork standard, ready for hands-on review before extending it across the remaining assets.

## Play and compare

Run `npm run dev`, then open the printed Local URL. The title screen defaults to **Remastered** graphics. Select **Classic** for the original artwork. Press **Start** to open the [difficulty picker](visual-upgrade/reference/difficulty.png). Choosing either mode begins the run. **Back** or **Esc** returns to the title screen. Press **Esc** and use **Graphics** to switch artwork while the field is paused. Open `/art-review.html` directly for the side-by-side artwork reference.

![Remastered playable slice](visual-upgrade/reference/remaster.png)

[Original artwork at the same simulation state](visual-upgrade/reference/original.png). Both captures use the same fixed 1280 × 720 camera. Both art modes share terrain, collision geometry, movement, spawns and scoring. Bob and aircraft retain their original display bounds; the remastered troop is 30% taller. Both troop sprites now use the bottom of the collision box as their anchor, closing a one-pixel gap above the bank. Both artillery mounts retain their original placement and dimensions in either art mode.

## Loading screen and main menu

The initial HTML includes the splash styles, pixel landscape, title and Bob’s seven-frame march. On fast connections, Bob crosses the bar over 1.2 seconds and the full bar stays visible for another 150 ms. Time spent loading the game counts toward that minimum. The bar never runs ahead of the assets, and the menu waits for the first game frame. Reduced motion keeps Bob still and skips the minimum display time.

On narrow screens the landscape crops from the left to preserve the proportions of the trees and sun. The `classic.html` shortcut loads the original Unity splash. Its progress bar gives way to a single **Start** button that launches Classic graphics and rules. Only that shortcut requests the original splash. Its [compact pause menu](visual-upgrade/reference/classic-pause.png) keeps Sound and the three run actions. Both difficulties retain all pause settings on a normal launch.

[Loading screen](visual-upgrade/reference/loading.png) · [Classic loader](visual-upgrade/reference/classic-loader.png) · [How to play with Remastered graphics](visual-upgrade/reference/how-to-play.png) · [How to play with Classic graphics](visual-upgrade/reference/classic-guide.png)

![Main menu with both graphics options showing Bob’s idle pose](visual-upgrade/reference/menu.png)

The battle plan borrows the circled targets and arrows from the original Unity instructions. It shows the selected artwork for each maneuver. Both difficulties share the same instructions, including Grit recovery and the Classic-only 1UP. The keyboard controls sit above the field and the three diagrams stack on narrow screens.

## Visual standard

The upgraded sprites retain Bob's oversized olive dome and warm helmet band, a square orange blob body, Gumbo's red helmet and round blue body, dark skull aircraft and orange exhaust. Exact original silhouettes are flexible. Bob’s 28-pixel brim overhangs his 24-pixel orange body by two pixels on each side. His eyes peek out under the brim above a straight scowl with short downturned corners. The near fist swings across his side while the smaller far hand slips behind the body. Both hands have a complete outline and a clear margin inside the frame. The dome, shading, band and brim are symmetric about the moving body center. The body and helmet shift one source pixel to either side during the march. The boots keep their existing positions throughout each step. Troops use fuller rounded bodies and soft oval feet while keeping the six-pose rolling motion, with the left foot hidden behind the body during its rearward crossing. Aircraft use a swept, foreshortened far wing hidden at the root by the fuselage, and a larger, brighter near wing drawn over the body. Wing surfaces cover the underslung engine pods, leaving their nozzle lips and exhaust protruding past the trailing edges.

The remastered game art is hand-authored in `web/src/art.ts`. It creates canvas textures at startup without overwriting the original PNGs. Gameplay and the reference page use these same drawing functions. Animation frames have stable origins, nearest-neighbor sampling and deliberately stepped outlines.

| Asset | New source frame | Treatment |
| --- | --- | --- |
| Bob | 32 × 32 | Square orange body, symmetric olive helmet, overlapping near fist and widely spaced boots. Seven poses in a roughly half-second march cycle. The near boot crosses in front of the darker boot. Arms swing opposite the legs while the helmet stays level. Idle blink lasts 120 ms every 3.2 s. |
| Gumbo | 32 × 26 | A continuous dark outline separates the red helmet, round body and boots from the background. The helmet and body stay fixed across all six poses. The eyes travel across the face as the boots cross. A darker boot passes behind the body while the near boot swings across it. The taller artwork grows upward from the collision box’s lower edge. |
| Skull aircraft | 232 × 128 | Eight poses at 10 fps. The wings bank around fixed roots, carrying their pods and rivets with them. A reflection moves across the cockpit. The two engines pulse out of phase while the hull and skull stay fixed. |
| Rocket | 80 × 32 | Four poses at 12.5 fps. The olive fins rock around a steady red nose and steel body. The flame flares and narrows, shedding sparks. Returned rockets turn green and tumble end over end in both art modes. |
| Artillery turret | 48 × 33 | Four hover poses at 8 fps keep the casing level while the jets pulse out of phase. The firing mount flashes for 80 ms, then the barrel returns over the next 80 ms. Reduced effects keep the mount still. |
| Explosion | 96 × 48 | Ten frames take a white flash through an expanding fireball, falling sparks and rising smoke curls. |
| Squash | 32 × 20 | Two flattened troop poses keep their bottom edge on the bank. |
| Scenery and terrain | 640 × 360 | Two screen pixels per environment texel at the review viewport; terrain surfaces come from the captured collision polygons. |

![Bob activates the turret with a jump, shown at 2× gameplay size](visual-upgrade/reference/turret.gif)

![Banking aircraft, pulsing rocket and rolling troop](visual-upgrade/reference/air-and-ground.gif)

![Bob’s seven-frame march at 6×](visual-upgrade/reference/bob-march.gif) ![Gumbo’s six-pose spin at 6×](visual-upgrade/reference/troop-spin.gif)

![Bob at 6×, standing, marching and jumping](visual-upgrade/reference/bob-poses.png)

Small characters use finer accents to remain readable at their roughly 41-pixel and 33-pixel gameplay widths. The troop frame stays about 33 × 27 pixels throughout the spin. All poses use the same display width, independent of the variable widths of the original crops. Aircraft details resolve at roughly two screen pixels per texel, replacing the original coarse blocks. These sprite-specific densities are deliberate; future artwork should follow its matching actor class instead of scaling tiny characters to aircraft texel sizes.

| Role | Colors |
| --- | --- |
| Outlines / aircraft | `#202c30`, `#344348`, `#53666a`, `#829190` |
| Helmet / equipment | `#3e503a`, `#687a43`, `#a5b75f` |
| Band / uniform / highlights | `#764a3b`, `#b67a50`, `#c87631`, `#edb75b`, `#fff0bd` |
| Enemy | `#a74b3d`, `#df7750`, `#698cbe`, `#a2c3dd` |
| Earth / water | `#815137`, `#bc8050`, `#337e9a`, `#a8d7ce` |

The peach sky is banded, with a pale sun and block clouds. Two low-contrast mountain layers, distant trees and a small outpost establish depth behind the action. These layers stay fixed with the original fixed camera. Warm soil strata, small stones, roots and the highlighted landing line clarify the two shores. Blue water animates through eight frames at six frames/second, below the traversable surfaces.

The HUD shows three portraits on the left and the score on the right. Each portrait matches the selected graphics. Classic uses expendable lives and a [1UP helmet on the opposite bank](visual-upgrade/reference/one-up.png). In Modern, [the next empty Grit badge fills from the bottom up](visual-upgrade/reference/grit.png) over 10 seconds. Taking another hit preserves the current progress. Pausing freezes the fill.

The [pause menu](visual-upgrade/reference/pause.png) groups graphics, effects and sound settings alongside Resume, Restart and Exit to menu. The [game-over screen](visual-upgrade/reference/game-over.png) shows the final score when Bob runs out of Grit or lives. Retry starts a fresh run and both exits return directly to the main menu.

## Motion, sound and impact feedback

- Jumping emits short takeoff dust. Landing emits dust, a 100 ms compression/recovery and a quiet, lower-pitched original squash sound.
- Helmet contact emits a 260 ms cream/gold/olive spark burst, a short helmet tint and `RETURN +100`. The original metal sound plays slightly faster and louder than ordinary contact. With full effects the rocket tumbles at 2.5 turns per second until impact or despawn. The original Unity prefab allowed rotation without specifying a spin rate, so this is a visual approximation. The reflected velocity, collision path and scoring stay unchanged.
- Stomps flatten Gumbo at the position of his soles, with dust and the lower-pitched original squash sound. Both flattened poses reach the bottom of their texture. Body damage emits warm fragments and plays the original impact sound.
- A rocket impact lasts 0.45 seconds. Aircraft destruction adds six bursts of different sizes across the hull, engines, nose and tail. The last flight pose fades under the fire over 0.16 seconds. The bursts mirror with the aircraft and clear within 0.74 seconds. They add no collisions or points.
- A fatal aircraft hit plays the original explosion sample once at a lower pitch. Open **Art reference**, scroll to **Explosions** and choose **Replay both** to compare the two effects at gameplay scale.
- Protection has a visible pale outline; full effects additionally fade Bob at a slower cadence than the previous core. This is presentation only and does not change invulnerability timing.

**Effects: Reduced** keeps returning rockets pointed along their flight path, removes particles, landing compression and protection flicker, freezes the water, keeps score labels stationary and shortens explosion/squash visibility. The initial setting reads `prefers-reduced-motion`. No camera shake is introduced. Essential score and protection cues remain visible. These review settings are session-local; persistence remains stage 5 work.

Feedback uses one graphics surface capped at 120 particles, with short lifetimes and no per-particle game objects, physics bodies or timers. Pausing freezes all presentation clocks. Restart destroys transient effect sprites and labels and clears particles.

![A reflected rocket tumbles into an aircraft and sets off six staggered bursts](visual-upgrade/reference/rocket-return.gif)

![Helmet return with contact sparks](visual-upgrade/reference/helmet-return.png)

## Side-by-side reference

The reference page shows all five actors at gameplay size, Bob on the effective original and new 32 × 32 source grids at native and 4× scale, the shared palette and both environments. The strips show all seven march poses, six troop poses, four rocket poses and six turret poses at 3×, plus eight aircraft poses at native size. Animation is opt-in and shares gameplay timing. Bob keeps his reversed march. The troop plays in reverse at 7.5 fps. Each new troop, plane and rocket pose receives an equal share of its cycle. The original comparison uses the captured forward clips. The original sprite PNG crops are normalized to their effective pixel grid without smoothing; the remaster uses the actual runtime textures.

![Original and remastered artwork reference](visual-upgrade/reference/art-reference.png)

## Verification

| Check | Result |
| --- | --- |
| Simulation regressions | All 42 tests pass, including frame-rate independence, collision priorities, scoring, gap traversal and the two-minute bounded-state run. |
| TypeScript / production build | Pass. Game and reference are separate entry pages sharing the artwork module. The existing Phaser chunk-size advisory remains. |
| Loading screen | The production browser check holds back scripts to verify the initial splash, then delays audio to check progress and Start availability. A separate failure check verified that a missing texture offers a retry and missing audio still allows play. |
| Chrome | 159.0.8154.113: keyboard movement/jump, pause/resume, focus loss, held-input clearing, restart and natural spawns pass. |
| Run lifecycle | Chrome checked mode selection, Classic pickups, direct launch, sequential Grit recovery, uninterrupted progress on damage, game over at zero, the final score, Retry, Restart, both exits, the pause settings and their explanations. |
| Core outcomes | Helmet return plus plane destruction = 900; stomp = 50; body impact = one hit and no return. |
| Artwork switch | Exact simulation state and Bob's display bounds match across original → remaster switching; inspected the paired captures for actor alignment. |
| March and turning | The march shifts one pixel each way through the center. Idle and jump frames stay centered. All ten poses keep the helmet level and symmetric, side margins clear and the body inset by two pixels. Every grounded pose has a planted sole. |
| Troop outlines | The browser checks all six poses for exposed fill or highlight pixels. Every pixel that touches transparency above, below, left or right uses the same dark outline as Bob. |
| Troop grounding | The six spin poses share identical helmet pixels and body width. Both flattened frames and every walking pose reach the last row of their texture. Both banks and both artwork modes place the sprite bottom at the collision foot position, rounding to screen row 610. |
| Animation cycles | Chrome shows six troop frames, eight aircraft frames and four rocket frames in both the game and reference page. A screenshot check verifies that the diagonal rocket retains its bright exhaust core. |
| Turret firing | Chrome verified all four hover frames, recoil and recovery on the active mount, unchanged display bounds across art modes, one projectile and 10 points. Simulation tests cover both turrets, including side contacts, landings, corner grazes and repeated jumps from below. |
| Rocket spin | A reflected rocket turns 90° in 100 ms while its velocity stays constant. Switching art preserves the angle. Reduced effects keep the nose aligned with the return path. |
| Explosions | Chrome verified the ten impact frames in order, staggered starts, six aircraft burst sizes, hull fade and cleanup. Reduced effects show a fading fireball for each contact and omit the secondary bursts. |
| Feedback lifecycle | Helmet sparks appear and expire; restart clears effects and labels; pause freezes presentation. |
| Reduced effects | Returns still work, particles remain absent and water stays fixed. Production initialization respects the system reduced-motion preference. |
| Production reference | All five actor comparisons, native-scale canvases, all five pose strips and environment previews load without console exceptions or failed assets. Opt-in animation moves the troop’s face and feet and keeps Bob’s enlarged and gameplay previews in sync. |
| Baseline | The original project remains in Git history. The browser build uses its own copy of the required assets. |

Commands: `npm test`, `npm run build`, then `npm run test:browser` with the development server running. The browser check captures the live game, paired artwork states, helmet sparks and full reference page into its temporary QA directory. The stills come from that verified run. The march GIF rounds the captured clip timing to the nearest hundredth of a second. The aircraft, rocket and troop GIF samples the game textures together at 25 fps.

Phaser uses one texture per WebGL batch. The previous multi-texture shader dropped parts of rotated rockets in Chrome with SwiftShader. Single-texture batches kept the complete rocket visible across the sampled flight path. This can increase draw calls when the scene switches textures.

The slice has been visually inspected in Chrome. Human judgment of the final art direction, movement feel and dense combat readability is still needed. Firefox, Safari, hardware performance, remaining artwork, persistent settings, final balance and mobile hardware testing remain in their roadmap stages. No site has been published.
