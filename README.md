# Soldier Bob

A desktop browser remake of the original Soldier Bob. The current build adds the stage 3 visual slice to the practice core: upgraded Bob, Gumbo, skull aircraft, rockets, layered scenery, animated water, and impact feedback. Platforming, stomps, automatic helmet returns, aircraft drops, artillery, and the original arena geometry remain the playable foundation.

## Run locally

Use Node.js 24+ and npm from the repository root:

```sh
npm ci
npm run dev
```

Open the Local URL printed by Vite (normally `http://127.0.0.1:5173/`). Asset preparation runs automatically. The original Unity project in `baseline/` is unchanged.

When loading finishes, choose **Classic** or **Remastered** graphics and press **Start**. **How to play** covers the controls, helmet returns, stomps and artillery. Press **Esc** or select **Back** to return to the menu.

| Control | Action |
| --- | --- |
| A / D or Left / Right | Move |
| Space / W / Up | Jump |
| Escape | Pause or resume |
| R | Restart the practice field |
| F2, development build only | Show collision geometry |

Land on enemies from above. Meet incoming rockets with the top of Bob's helmet to send them back. Jump under either turret and strike its base with Bob's helmet to fire straight up. Practice hits respawn Bob; the full lives/game-over flow is a later milestone.

Use **Art: Remaster / Original** to compare the artwork during the same run. **Effects: Full / Reduced** controls sparks, landing motion and animated water; the initial setting respects the system's reduced-motion preference. **Art reference** opens the side-by-side actor, pixel-construction and environment sheet at `/art-review.html`.

## Verify and build

```sh
npm test
npm run build
npm run preview
```

The build includes type checking and creates `dist/`. Tests and checks prepare their required inputs automatically.

With the dev server running and a production build available, run the real-browser checks in a second terminal:

```sh
npm run test:browser
```

This uses installed Google Chrome on macOS, runs development and production checks, and writes screenshots into a temporary `soldier-bob-core-qa` directory. Set `CHROME_PATH` to an installed Chrome executable on another host, `BOB_DEV_URL` to an alternative dev preview URL, or `BOB_QA_DIR` for a different screenshot destination. The smoke check closes its own Chrome and temporary production server; it leaves the separately started dev server alone.

## Project references

- [Roadmap](ROADMAP.md)
- [Baseline specification](docs/BASELINE_SPEC.md)
- [Playable-core implementation and review guide](docs/PLAYABLE_CORE.md)
- [Stage 2 plan](docs/plans/02-playable-core.md)
- [Visual slice and art direction](docs/VISUAL_UPGRADE.md)
- [Stage 3 plan](docs/plans/03-visual-upgrade.md)

`web/src/simulation.ts` owns fixed-step game rules. `web/src/main.ts` connects Phaser rendering, controls, audio and UI. `web/src/art.ts` authors the remaster's pixel textures and scenery, shared with the reference sheet; `web/src/feedback.ts` draws the bounded impact particles. `tools/prepare_web_assets.mjs` derives browser inputs from the baseline capture and verifies original media hashes. Generated `web/public/assets/`, `web/src/generated/`, dependencies, and `dist/` are ignored; do not edit the generated directories.
