---
name: 2d-game-assets
description: >-
  Reproducible 2D raster game asset and sprite-sheet pipeline for Silly Little Xbox Games.
  Use this skill whenever generating, editing, importing, packing, or animating 2D raster
  sprites, sprite sheets, backgrounds, or card previews for any game in src/games/.
---

# 2D Game Assets & Sprite-Sheet Pipeline

This workspace enforces a two-stage 2D raster asset workflow so AI-generated or hand-drawn
art stays consistent, crisp at 1080p/4K HiDPI, and 100% deterministic in CI (`yarn assets:check`):

1. **Authoring (local):** Save raw frames into `assets-src/<game-id>/` and declare processing
   rules in `assets-src/<game-id>/manifest.json`.
2. **Compilation & Verification (deterministic, enforced in `yarn verify`):** Run
   `yarn assets:build` to strip chroma-key backgrounds, despill edges, normalize scale/anchors,
   pack uniform sprite sheets into `src/games/<game-id>/assets/`, emit typed
   `assets.generated.ts`, and verify everything with `yarn assets:check`.

Never commit raw uncompiled PNG/WebP/JPG files directly inside `src/games/<game-id>/assets/`—
`yarn assets:check` blocks any raster file not declared in a manifest.

## Step-by-Step Workflow

### 1. Plan the Asset & Chroma-Key Color

- Pick a flat chroma-key color **completely absent** from the subject:
  - Green/yellow subjects (e.g., frogs, foliage) → pure magenta `#ff00ff`
  - Pink/red/purple subjects → pure lime green `#00ff00` or pure cyan `#00ffff`
- Target `2×` HiDPI cell sizes for logical `1280×720` gameplay (e.g., a `56×56` logical sprite
  uses `cellSize: [112, 112]` with `hiDpiScale: 2`).
- Prefer **hero sprite first, then reference-edited keyframes** (2–4 frames) or **modular parts**
  animated procedurally in Excalibur over large single-shot sprite grids.

### 2. Generate or Place Raw Frames in `assets-src/<game-id>/`

- **Procedural / Scripted Sprite Generators:** If you author sprites or pixel art via a procedural
  generator script (e.g., Node/`sharp`, Python/Pillow, or SVG rasterizer), commit the generator
  script inside `assets-src/<game-id>/` alongside its raw frames and `manifest.json`—never leave
  generator scripts stranded in gitignored `.cache/`.

**If you have no image-generation tool (e.g., Claude Code):** use raw frames the user supplies, or draw
each pose as SVG on the chroma-key backdrop and rasterize it to `<id>-<pose>.raw.png` with the repo's
`sharp` dependency (keeping the script inside `assets-src/<game-id>/`). If the art needs a painterly look SVG cannot deliver, ask the user to supply
frames instead of settling for weak art. The backdrop, margin, camera, and outline rules below still
apply.

When using `image-generator` (or exporting 1K frames from Google Flow / an image editor):

- Generate **Frame 0 (Hero Sprite)** first. Note that `image-generator` saves outputs to the
  conversation artifact directory (often as `.jpg`), so copy the returned file into
  `assets-src/<game-id>/<id>-<pose>.raw.jpg` (or `.raw.png`). Both `.png` and `.jpg` raw inputs
  are supported, and hue-aware edge despill removes JPEG chroma-subsampling fringes automatically.
- Specify in every prompt:
  - Exact camera angle & facing (e.g., strict 90° top-down facing UP so Excalibur rotation works).
  - Bold readable outlines and arcade color palette legible from 10-foot TV distance.
  - **Flat, uniform solid chroma-key backdrop** (`#FF00FF` or `#00FF00`) with **zero** drop
    shadow, **zero** floor/gradient/vignette, and **zero** bounce light on the subject's edges.
  - Generous margin (~15–20% empty background on all 4 sides) so limbs never clip.
- Inspect Frame 0 visually with your file-reading tool (`read_file` / `Read`). Once approved, generate additional animation poses
  (e.g., `crouch`, `leap`) by referencing Frame 0 for strict character/style consistency.

### 3. Declare the Asset in `assets-src/<game-id>/manifest.json`

Create or update `assets-src/<game-id>/manifest.json` (see
[manifest-schema.md](./references/manifest-schema.md) for all fields and defaults):

- Record `frames` in animation order, including optional `name` and `prompt` provenance.
- Use `scaleMode: "match-base"` for multi-frame sprite sheets so character proportions stay
  locked across tucked and stretched poses.
- Use `anchor: "center"` for top-down entities and `anchor: "bottom-center"` for grounded sprites.
- Define named `animations` (`frames`, `fps`, `loop`) so game code uses typed definitions.

### 4. Compile & Visually Inspect

Run the deterministic asset compiler:

```bash
yarn assets:build
```

(Or scope to one game during iteration: `yarn assets:build --game <game-id>`.)

The build outputs:

- Packed raster asset: `src/games/<game-id>/assets/<id>.png` (or `.webp`)
- Typed metadata module: `src/games/<game-id>/assets/assets.generated.ts`
- Local checkerboard inspection sheet (gitignored): `assets-src/<game-id>/.preview/<id>.contact.png`

**Always open and visually inspect `assets-src/<game-id>/.preview/<id>.contact.png` with your
file-reading tool (`read_file` / `Read`)** to verify:

- Clean background removal with zero colored fringe halos.
- Consistent character scale and anchor alignment (red crosshair) across frames.
- No clipped edges against the cyan cell borders.

If alignment, scale, or fringe cleanup needs tuning, adjust `chromaKey.tolerance`,
`chromaKey.feather`, `chromaKey.despill`, `padding`, `scaleOverride`, or `offset` in
`manifest.json` and re-run `yarn assets:build`—no AI regeneration required.

### 5. Wire Into Excalibur via `src/shared/spriteAssets.ts`

Import the generated descriptor from `./assets/assets.generated.ts` and wrap it with
`createManagedSpriteSheet(...)` from `src/shared/spriteAssets.ts`:

- `ensureLoaded()` starts idempotent `ImageFiltering.Blended` loading (safe in headless Vitest).
- `onLoaded(cb)` triggers an immediate graphic refresh once decoded in the browser.
- `getFrameSprite(index)`, `getFrameSpriteByName(name)`, and `getAnimationSprite(name, elapsedSec)`
  return HiDPI-scaled `Sprite` instances (`logicalWidth × logicalHeight`).
- Call `dispose()` when tearing down caches or leaving the scene.

### 6. Verify Before Finishing

Run the full verification gate:

```bash
yarn verify:all
```

`yarn assets:check` (included in `yarn verify`) enforces manifest validity, decoded-RGBA pixel
determinism (`±1` per-channel tolerance in `scripts/assets/compiler.ts` to allow lossless encoder
variance while catching any visual drift), alpha sanity, edge-clipping checks, sheet dimension and
VRAM/byte budgets, and zero untracked raster files.
If visual appearance changed intentionally, update Playwright baselines with
`yarn playwright test e2e/<game>.spec.ts --update-snapshots=all` (using `=all` ensures small
sprite changes below `maxDiffPixelRatio` still overwrite the golden PNG) and visually inspect
the updated screenshots.
