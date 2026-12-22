# Stage 3: visual upgrade slice

Status: implemented and verified for art-direction review on 2026-12-08. Stage 2's movement, collision proxies, camera, scoring and spawn rules remain the reference.

## Reviewable result

A playable art pass for Bob, Gumbo, the skull aircraft, rockets and the two shores. Keep the olive helmet and band, square orange blob, round blue troop under a red helmet, large dark aircraft, peach sky, brown soil and blue water. Exact original silhouettes may change: prioritize personality, readable limbs/eyes and convincing wing depth. Include an original-art switch and a side-by-side reference at native and gameplay scales.

## Implementation

1. Author editable pixel sprites in the browser's canvas asset pipeline; share those exact textures with the review sheet.
2. Keep the collision model and foot contact points. Bob and aircraft retain their display bounds; the rounder troop artwork grows upward by 30%. Add idle/run/airborne expression, layered wings and exhaust animation, brief takeoff/landing dust, helmet sparks and readable hit feedback.
3. Use a restrained shared palette, deliberate outlines, layered low-contrast scenery and animated water. Trace the existing terrain surfaces so scenery cannot suggest a different landing edge.
4. Give score, controls and interaction feedback a cohesive field-equipment treatment. Offer reduced effects and respect the system preference.
5. Verify simulation regressions, original/remaster switching, visual review at two scales, pause/restart cleanup and production asset loading in Chrome. Capture the playable slice and reference sheet.

## Scope

This establishes an art standard for review. Remaining assets, full lives, game over, persistent settings, final balance, mobile input and release validation stay in their later milestones. No publication is requested.

## Delivery record

- [Review guide and captured comparisons](../VISUAL_UPGRADE.md).
- Shared hand-authored canvas textures for gameplay and the production reference page; baseline media unchanged.
- Original/remaster switch preserves the exact simulation state. Bob's and aircraft's display bounds match; taller troops retain their foot contact point.
- Nineteen simulation tests pass. Type checking and production build pass. Chrome development/production checks cover gameplay regressions, artwork switching, bounded transient feedback, pause/restart cleanup, reduced effects, the system motion preference and reference-page animation.
- Visual captures inspected at gameplay and enlarged source scales. Human art-direction approval and Firefox/Safari validation remain pending.
