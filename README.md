# Soldier Bob

A desktop and mobile browser remake of the original Soldier Bob. The current build adds the stage 3 visual slice to the practice core: upgraded Bob, Gumbo, skull aircraft, rockets, layered scenery, animated water, and impact feedback. Platforming, stomps, automatic helmet returns, aircraft drops, artillery, and the original arena geometry remain the playable foundation.

## Run locally

Use Node.js 24+ and npm from the repository root:

```sh
npm ci
npm run dev
```

Open the Local URL printed by Vite (normally `http://127.0.0.1:5173/`). The game data and media are included in the checkout. The [original Unity project](https://github.com/Kireki/soldier-bob-remastered/tree/5c79bf19d2c2c48df356208af0be1d013a431925/baseline) remains available in Git history.

Choose your graphics on the title screen. Press **Start**, then select **Modern** or **Classic** to begin playing. The picker focuses Modern on first launch and the last mode played on later visits. **Back** or **Esc** returns to the title. **How to play** covers both modes in one guide.

The Classic splash plays the original MIDI arrangement. Returning to the main menu switches back to the **Last Light** remix in either graphics mode. If the browser blocks autoplay, click the title artwork to hear the music before starting. During a run, **Remastered** graphics use the new level soundtrack and **Classic** graphics use the original music. Jump, landing, 1UP and turret sounds also follow the graphics setting, independently of difficulty.

Open [`/classic.html`](http://127.0.0.1:5173/classic.html) for the original splash. When loading finishes, press **Start** or **Enter** to play with Classic rules and sprites. The pause menu for this shortcut has Resume, Restart, Exit to menu and Sound. Retries keep `classic.html` and the compact pause menu. **Exit to menu** returns to the main URL and restores the full pause menu for subsequent runs.

On phones and tablets, rotate to landscape after loading. Hold either edge to move and tap the bottom center to jump. You can use both at once. Tap the pause icon at the top center to open the menu. Rotating to portrait during play pauses the run.

| Control | Action |
| --- | --- |
| A / D or Left / Right | Move |
| Space / W / Up | Jump |
| Escape | Pause or resume |
| R | Restart the run |
| F2, development build only | Show collision geometry |

Land on enemies from above. Meet incoming rockets with the top of Bob's helmet to send them back. Jump under either turret and strike its base with Bob's helmet to fire straight up.

A hit or fall costs one of Bob’s three badges. Losing the last badge ends the run. **Retry** resets the score and restores all three.

- **Modern** uses Grit. One badge refills every 10 seconds of play, and taking another hit preserves the timer. Only the red rocket tip makes contact. Blasts leave Bob unharmed, and only one plane flies at a time.
- **Classic** uses lives. Collect a 1UP across the pit to regain a life. Only one can appear at a time, and only while a life is missing. Expect a wait of 8–14 seconds with two lives left or 3–6 seconds with one. Watch for overlapping planes and damaging blasts.

On a normal launch, press **Esc** to pause and change **Graphics**, **Effects** or **Sound**. You can also resume, restart or return to the main menu. Settings carry over between runs until you reload the page. Effects initially follow your system’s reduced-motion preference. The side-by-side artwork reference remains available at `/art-review.html`.

## Verify and build

```sh
npm test
npm run build
npm run preview
```

The build includes type checking and creates `dist/`. Tests verify the game rules and media paths.

With the dev server running and a production build available, run the real-browser checks in a second terminal:

```sh
npm run test:browser
```

This uses installed Google Chrome on macOS, runs development and production checks, and writes screenshots into a temporary `soldier-bob-core-qa` directory. Set `CHROME_PATH` to an installed Chrome executable on another host, `BOB_DEV_URL` to an alternative dev preview URL, or `BOB_QA_DIR` for a different screenshot destination. The smoke check closes its own Chrome and temporary production server; it leaves the separately started dev server alone.

## Publish to GitHub Pages

The [Pages workflow](.github/workflows/pages.yml) runs manually on `main`. It installs locked dependencies with Node.js 24, runs the simulation tests and type checker, builds the game, and uploads only `dist/`. The Unity project and source files stay out of the site. A push alone does not publish a release.

1. Push the workflow and game changes to `main`.
2. In [Settings → Pages](https://github.com/Kireki/soldier-bob-remastered/settings/pages), select **GitHub Actions** as the publishing source. [GitHub requires a qualifying plan for private repositories](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site). The published game and its assets will be public even if the repository stays private.
3. Open [Actions → Publish to GitHub Pages](https://github.com/Kireki/soldier-bob-remastered/actions/workflows/pages.yml), select **Run workflow** on `main`, and follow the deployment URL in the run summary. Repeat this step for each release.

The expected project URL is `https://kireki.github.io/soldier-bob-remastered/`. Share the main URL for the sunset title card or append `classic.html` for the original splash and direct Classic play. Both HTML pages point to the same game bundle. The art reference is at `art-review.html`. The production portion of `npm run test:browser` checks all three under the project path.

## Project references

- [Roadmap](ROADMAP.md)
- [Baseline specification](docs/BASELINE_SPEC.md)
- [Playable-core implementation and review guide](docs/PLAYABLE_CORE.md)
- [Stage 2 plan](docs/plans/02-playable-core.md)
- [Visual slice and art direction](docs/VISUAL_UPGRADE.md)
- [Stage 3 plan](docs/plans/03-visual-upgrade.md)

`web/src/simulation.ts` owns fixed-step game rules. `web/src/main.ts` connects Phaser rendering, controls, audio and UI. `web/src/art.ts` authors the remaster's pixel textures and scenery, shared with the reference sheet; `web/src/feedback.ts` draws the bounded impact particles. The [game manifest](web/src/game-data.json) describes the clips, sprite frames, camera and level geometry. Its media paths resolve against [the web assets](web/public/assets/).
