# Baseline reference capture

Start with [the baseline specification](../BASELINE_SPEC.md). `scene.json` preserves decoded source objects, resolved references, derived geometry, settings, build comparisons, and SHA-256 hashes of every original file. `assets.json` preserves the asset inventory, cache provenance, source-PNG slicing, audio metadata, animation keyframes, and controller states/transitions.

## Reproduce

The Unity project and web asset exporter are archived at [`5c79bf1`](https://github.com/Kireki/soldier-bob-remastered/tree/5c79bf19d2c2c48df356208af0be1d013a431925/baseline). The current browser build uses the checked-in [game data](../../web/src/game-data.json) and [media](../../web/public/assets/) directly. For historical extraction, use a separate worktree from a clone with full history.

```sh
git worktree add --detach ../soldier-bob-archive 5c79bf1
cd ../soldier-bob-archive
python3 tools/inspect_baseline.py --check
python3 -B tools/test_inspect_baseline.py
```

Requirements: Python 3.10+, `ffprobe`, and `tar` with RAR-reading support (the macOS libarchive/bsdtar implementation works). No Unity editor, Python packages, network access, or executable game launch is required. `--root /path/to/repository` selects another checkout. `--check` recomputes and compares all four generated JSON/SVG files without writing. The prose specification is a reviewed interpretation and is not generated.

The tool writes only:

- `docs/baseline/scene.json`
- `docs/baseline/assets.json`
- `docs/baseline/reference/arena-layout.svg`
- `docs/baseline/reference/original-sprites.svg`

It hashes the original archive before and after generation and refuses to write within `baseline/`. The captured hash manifest also makes external changes visible to a later `--check` run. Regeneration intentionally fails if saved outputs are missing or stale in check mode.

## Scope and limitations

The binary reader supports the serialized format version 9 embedded type trees found in this particular Unity 4.3 project. It checks full byte consumption for each selected object and rejects unsupported versions, truncated reads, invalid metadata/object boundaries, duplicate IDs, dangling local pointers, and unresolved asset GUIDs. It is not a general Unity importer or game runtime.

`Library/guidmapper` maps GUIDs to paths. Cached importer and Sprite objects recover slicing and import settings. Opaque texture/audio/mesh payloads and unrelated AssetMetaData are skipped deliberately, identified by type and size. Some cache files contain trailing platform-cache bytes, whose size is recorded. Original PNG/audio/font files remain the primary media assets.

Sprite records provide `source_rect_top_left` for browser/image coordinates, `source_rect_bottom_left` for Unity source coordinates, and `imported_rect_bottom_left` for the potentially downscaled cached texture. Their pixels-per-unit values are recorded separately. Do not use an imported-texture rectangle to slice the larger original PNG.

Original Unity raw field names are preserved, including legacy names and typo spellings. Non-finite serialized floats, if present, are encoded as an explicit `non_finite_float` object so the exports remain valid JSON. `world_matrix` is row-major and multiplies column vectors; `world_polygon` / `world_paths` include parent rotation and mirrored scale. Prefab geometry is in saved authoring coordinates; spawn scripts supply runtime positions.

Scene-reference reachability includes disabled components and prefab-parent references. It is a lookup aid, not a runtime liveness analysis. Built-in Unity resource references remain named as built-ins; original project references are resolved and checked against available object tables. ProjectSettings references are listed even when an asset is not scene-reachable.

## Visual references

`reference/arena-layout.svg` is an annotated static geometry reconstruction using original Unity coordinates. The cyan viewport assumes 16:9 for illustration; the original camera's width depends on runtime aspect. Solid outlines show collision shapes and dotted outlines show triggers. It does not claim to reproduce rendered gameplay.

`reference/original-sprites.svg` embeds six original PNG sheets unchanged at display scale. It is an art reference, not new artwork. Original tutorial images are linked directly from the specification instead of duplicated.

The archived APK and Windows build were inspected as archives. They have four scene files and differ in UnityScript assembly hashes from the saved editor cache. No original build was executed. Engine-dependent collision ordering, exact motion, audio behavior, and final framing remain unresolved rather than being presented as tested behavior.
