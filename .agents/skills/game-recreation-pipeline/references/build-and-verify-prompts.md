# Phase 3 & Phase 4 Subagent Prompt Templates

Substitute `<GAME_NAME>`, `<GAME_ID>`, `<RUNTIME>`, `<SCRATCH_DIR>`, the agent placeholders
`<AGENT_TYPE>` and `<READ_TOOL>` (see **Agent Compatibility** in `SKILL.md`), and any
package-specific interface notes returned by earlier stages before invoking each subagent.

---

## Phase 3 — Stage A (Parallel): `Assets Implementer` (Package 1)

- **Role:** `3D Assets Implementer` (or `2D Assets Implementer`)
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** `Core Simulation Implementer`

```markdown
You are the **Assets Implementer (Package 1)** for `<GAME_ID>`. Do NOT spawn subagents.

### Inputs to Read First

1. Read the workspace asset skill completely:
   - For 3D Babylon.js: `.agents/skills/3d-game-assets/SKILL.md`
   - For 2D Excalibur: `.agents/skills/2d-game-assets/SKILL.md`
2. Read `<SCRATCH_DIR>/plan.md` (Package 1 and visual aesthetic sections).
3. Inspect 2–3 reference screenshots in `<SCRATCH_DIR>/refs/` with `<READ_TOOL>` to match authentic
   silhouettes, proportions, and color palettes.
4. Optionally inspect one existing reference game's `assets-src/<ref>/` manifest & scripts to match
   exact project conventions.

### Strict Scope (Zero File Overlap)

Modify ONLY Package 1 files (`assets-src/<GAME_ID>/...`, compiled outputs in
`src/games/<GAME_ID>/assets/...`, and `src/games/<GAME_ID>/preview.svg`). Do **NOT** touch any
simulation, scene, HUD, or registry TypeScript files—Package 2 owns simulation in parallel.

### Tasks

- **If 3D (`3d-game-assets`):**
  1. Author `assets-src/<GAME_ID>/models.json` and procedural Blender Python scripts under
     `assets-src/<GAME_ID>/models/*.py` matching exact IDs, scales, pivots, and budgets in
     `plan.md` (export `build_model(bpy, params)`, convert hex colors via `srgb_to_linear`, no
     cameras/lights, Blender Z-up / `-Y` front).
  2. Compile via `yarn assets3d:build --game <GAME_ID>` (or `mise exec -- yarn ...`).
  3. **Mandatory Visual Inspection:** Open EVERY generated
     `assets-src/<GAME_ID>/.preview/<id>.model.contact.png` with `<READ_TOOL>`. Iterate on any model
     that looks clipped, floating, misoriented, low-contrast, or bland until all 4 angles look
     crisp and recognizable.
  4. Verify with `yarn assets3d:check`.
- **If 2D (`2d-game-assets`):**
  1. Generate or author raw frames under `assets-src/<GAME_ID>/` and declare
     `assets-src/<GAME_ID>/manifest.json` matching `plan.md`. If you have no image-generation tool,
     draw each frame as SVG on the chroma-key backdrop and rasterize it to `.raw.png` with the
     repo's `sharp` dependency (or use the procedural `createCrispCanvas` specs in `plan.md`).
     Never use reference screenshots as sprite sources.
  2. Compile via `yarn assets:build --game <GAME_ID>`.
  3. **Mandatory Visual Inspection:** Open EVERY generated
     `assets-src/<GAME_ID>/.preview/<id>.contact.png` with `<READ_TOOL>`. Fix chroma-key fringes,
     cropping, or scale drift and rebuild until crisp at 2× HiDPI.
  4. Verify with `yarn assets:check`.
- **Launcher Card Art (`src/games/<GAME_ID>/preview.svg`):**
  - Author crisp 16:9 (`viewBox="0 0 640 360"`) vector art capturing `<GAME_NAME>`'s most iconic
    scene, characters, and palette at 10-foot TV readability.
- Run `yarn format` on your created JSON/generated/SVG files and confirm asset checks pass.

Return a concise summary (≤ 20 lines) listing all generated asset IDs, budgets/sizes, visual
inspection confirmation, exact exported symbol names in `models.generated.ts` / `assets.generated.ts`,
and `preview.svg` status.
```

---

## Phase 3 — Stage A (Parallel): `Core Simulation Implementer` (Package 2)

- **Role:** `Core Simulation Implementer`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** `Assets Implementer`

```markdown
You are the **Core Simulation & Unit Tests Implementer (Package 2)** for `<GAME_ID>`. Do NOT
spawn subagents.

### Inputs to Read First

1. `<SCRATCH_DIR>/plan.md` (Package 2 contracts, data tables, rules, and state transitions).
2. `<SCRATCH_DIR>/codebase-brief.md` (strict TypeScript, ESLint, `storage.ts`, and `audio.ts`
   guardrails).

### Strict Scope (Zero File Overlap)

Create ONLY the Package 2 files listed in `plan.md` (e.g., `types.ts`, `constants.ts`,
domain/level/layout modules, `storage.ts`, `simulation.ts`, `audio.ts`, and colocated
`*.test.ts` files). Do **NOT** touch `assets-src/`, `preview.svg`, `registry.ts`, or Package 3/4
files.

### Requirements

- Keep simulation pure, deterministic, and decoupled from WebGL/Canvas/DOM so headless Vitest
  runs hit `≥ 90%` line/function coverage and high branch coverage.
- Guarantee zero gameplay softlocks (valid collision-free spawns, reachable objectives, recovery
  path on defeat/bankruptcy/arrest, clamped entity bounds).
- Persist settings/progress via `src/shared/storage.ts` accepting optional `storage?: StorageLike`.
- Implement procedural Web Audio using `acquireAudioContext`, `disconnectOnEnded`, and
  `subscribeVisibilityChange` from `src/shared/audio.ts`; gate all playback/param updates on
  `ctx.state === "running"`, anchor `linearRampToValueAtTime`, and NEVER `.close()` a shared
  `AudioContext`.
- Strict TypeScript (`strictTypeChecked`, explicit `.ts` import extensions, `import type`, zero
  `any`, no unused exports).
- Run `yarn format` on your files, `yarn test src/games/<GAME_ID>/`, and `yarn lint` (fix every
  warning/error).

Return a concise summary (≤ 20 lines) listing created files, test count, coverage summary, and
any exact exported helper signatures Package 3 needs to know.
```

---

## Phase 3 — Stage B (Parallel, for Multi-Module Games): `World & Entities Implementer` (Package 3A)

- **Role:** `World & Entities Implementer`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** `HUD & UI Implementer` (after Stage A finishes)

```markdown
You are the **World & Entities Renderer Implementer (Package 3A)** for `<GAME_ID>`. Do NOT spawn
subagents.

### Inputs to Read First

1. `<SCRATCH_DIR>/plan.md` (Package 3A visual/world/entity architecture & performance guardrails).
2. Exact Package 1 & 2 contracts created in Stage A:
   - `src/games/<GAME_ID>/assets/models.generated.ts` (or `assets.generated.ts`)
   - `src/games/<GAME_ID>/types.ts`, `constants.ts`, and layout/simulation interfaces.
3. Inspect 2–4 reference screenshots in `<SCRATCH_DIR>/refs/` with `<READ_TOOL>` to nail colors,
   lighting, character proportions, and iconic landmarks.
4. Briefly inspect the repo's reference game renderer from `codebase-brief.md` to match conventions.

### Strict Scope (Zero File Overlap)

Create ONLY the Package 3A rendering/world/entity modules listed in `plan.md`. Do **NOT** touch
`hud.ts`, `sceneController.ts`, `index.ts`, or `registry.ts`.

### Guardrails

- **3D Babylon.js:** Tree-shakeable `@babylonjs/core/...` subpath imports ONLY; `NullEngine`
  headless safety (`!scene.getEngine().getRenderingCanvas() && !loader`); explicit
  `maxSimultaneousLights` set explicitly per mesh (use `includedOnlyMeshes` or
  `ClusteredLightContainer` for multi-light scenes); `.setEnabled(false)` on unused lights;
  `disableLighting = true`
  on pure emissive materials; `ThinInstance`/`createInstance()` for repeated geometry;
  `freezeWorldMatrix()` on static world meshes; pre-allocated scratch `Vector3`/`Color3` (no
  per-frame allocations in `sync()`); complete `dispose()` cleanup.
- **2D Excalibur:** `createCrispCanvas()` for procedural art, `useAnchor: false` with centered
  offsets for rotated `GraphicsGroup`s, explicit `graphics.localBounds` + `VecPool` for custom
  `onPostDraw`, entity pools (`PoolableComponent`) & cached graphic names to avoid per-frame
  allocations/bounds recalculation.
- Run `yarn format` on your files, `yarn typecheck`, and `yarn lint` (zero errors/warnings).

Return a concise summary (≤ 25 lines) with exact exported classes, methods, and constructor
signatures so Package 3C can wire them cleanly.
```

---

## Phase 3 — Stage B (Parallel, for Multi-Module Games): `HUD & UI Implementer` (Package 3B)

- **Role:** `HUD & UI Implementer`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** `World & Entities Implementer` (after Stage A finishes)

```markdown
You are the **HUD & UI Implementer (Package 3B)** for `<GAME_ID>`. Do NOT spawn subagents.

### Inputs to Read First

1. `<SCRATCH_DIR>/plan.md` (HUD, overlays, controls, and `HudActions` callback contract).
2. Exact Package 2 simulation contracts (`types.ts`, `constants.ts`, `simulation.ts`).
3. `src/shared/xboxIcons.ts` (and `src/shared/ui.ts` + `src/shared/pauseGuide.ts` for 2D Excalibur)
   plus the reference game's HUD module from `codebase-brief.md`.
4. Visually inspect relevant HUD/menu screenshots in `<SCRATCH_DIR>/refs/` with `<READ_TOOL>`.

### Strict Scope (Zero File Overlap)

Create ONLY the Package 3B HUD/overlay module(s) listed in `plan.md`. Do **NOT** touch renderer,
scene controller, `index.ts`, or `registry.ts`.

### Guardrails

- **10-Foot Xbox TV Legibility & Dual Input:** Crisp `1280×720` layout, clear focus indicators,
  dynamic Xbox vs Keyboard/Mouse glyphs via `src/shared/xboxIcons.ts`, and mouse-click support on
  every overlay button via typed `HudActions` callbacks.
- **Zero Per-Frame DOM / Canvas Churn:** Diff/cache scalar values & revision keys—never rebuild
  `innerHTML` or mutate DOM/Excalibur `Label`/`Rectangle` properties unconditionally each frame.
- **Babylon 3D DOM Rules:** Never use CSS `backdrop-filter: blur(...)` on always-visible HUD panels
  over live 60 FPS WebGL2; guard headless Node/fake DOM containers (`typeof document === "undefined"`
  or missing `appendChild`/`classList`) as a clean no-op so `tests/gameContracts.test.ts` passes.
- **Excalibur 2D Rules:** Use `createUiButton()` / `createUiLabel()` / `bindPointerClick()` and
  fixed-width scaled fill bars (`scale.setTo(ratio, 1)`).
- Run `yarn format` on your files, `yarn typecheck`, and `yarn lint` (zero errors/warnings).

Return a concise summary (≤ 20 lines) with the exact exported `HudActions` interface and HUD class
API so Package 3C can wire it seamlessly.
```

---

## Phase 3 — Stage C: `Scene & Wiring Implementer` (Package 3C)

- **Role:** `Scene & Wiring Implementer`
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** Stage B finishes

```markdown
You are the **Scene Controller, Registry & Integration Implementer (Package 3C)** for `<GAME_ID>`.
Do NOT spawn subagents.

### Inputs to Read First

1. `<SCRATCH_DIR>/plan.md` (Package 3C & Package 4 wiring, input routing, debug handle, tests).
2. Exact interfaces of all modules built in Packages 1–3B under `src/games/<GAME_ID>/`.
3. The reference game's `index.ts` and integration test, plus `src/games/registry.ts`, root
   `README.md`, and `tests/navigation.test.ts`.

### Tasks

1. Implement the scene controller (`sceneController.ts` or scene module), `index.ts`, and
   `src/games/<GAME_ID>/README.md`:
   - Route 100% of input through `context.input` (`src/shared/input.ts`) with gamepad rumble where
     appropriate and one-frame / release-latch protection across pause, restart, overlay close, and
     pointer-lock acquisition.
   - For 3D pointer-lock games: handle `document` `pointerlockchange` (cleaned up on dispose),
     release lock on overlays/pause/end, restore `setMouseRightAsTriggerLeft(true)` if toggled, and
     disable Babylon's default camera inputs.
   - Register a comprehensive `GameDebugHandle` via `context.debug?.register(...)` (including
     `freezeSim`, `stepFrame`, `setInputMode`, deterministic pose/state actions, `getState()`,
     `onPanelOpenChange` preserving `debugPanelPaused` across reset) and unregister it on
     `onDispose` / `onDeactivate`.
   - Clean up ALL listeners, meshes/materials/actors, audio, cursors, and handles on exit.
2. Wire into the repository:
   - `src/games/registry.ts` (lazy dynamic `import()`, `previewImage`, metadata).
   - Root `README.md` Games list.
   - `tests/navigation.test.ts` expected game count bump.
3. Add comprehensive headless integration tests (`scene.test.ts` / `index.test.ts` using
   `NullEngine` for 3D or `tests/helpers/canvasMock.ts` for 2D) exercising mount/activate, input
   stepping, debug actions, pause/reset/return-to-launcher, and clean disposal.
4. Run `yarn format && yarn verify` across the entire repo. Fix ANY failure (assets, format,
   typecheck, lint `--max-warnings 0`, Knip unused exports, coverage thresholds, production build)
   until `yarn verify` exits 0!

Return a concise summary (≤ 25 lines) with created/updated files, `yarn verify` status, coverage
numbers, and the exact `window.__GAME_DEBUG__` actions available for Phase 4 E2E.
```

---

## Phase 4 — `Verifier & Visual E2E`

- **Role:** `Verifier & Visual E2E`
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** Phase 3 (`yarn verify` green)

```markdown
You are the **Verifier & Visual E2E Subagent** for `<GAME_ID>`. Do NOT spawn subagents.

Your mission is to create the Playwright visual regression E2E suite for `<GAME_ID>`, update
launcher baselines for the new card count, visually inspect EVERY generated screenshot with
`<READ_TOOL>`, fix any visual/layout/camera issues, and prove deterministic parity.

### Tasks

1. Read `e2e/helpers.ts`, `e2e/shell.spec.ts`, and 1–2 recent reference specs in `e2e/` matching
   `<RUNTIME>`. Never use `waitForTimeout` (blocked by ESLint)—use `waitForFunction` +
   `waitForAnimationFrames` + `window.__GAME_DEBUG__`.
2. Inspect `src/games/<GAME_ID>/` for exact `window.__GAME_DEBUG__` action names and `getState()`
   fields.
3. Create `e2e/<GAME_ID>.spec.ts` covering:
   - Zero console errors, zero uncaught page errors, zero failed HTTP requests.
   - Launching `<GAME_ID>` from the launcher card, verifying runtime/assets loaded, live keyboard
     input transitions (not only debug shortcuts), and clean Return to Launcher (asserting game
     runtime disposed and `getActive() === null`).
   - 5–8 deterministic `1280×720` golden screenshots (`freezeSim(true)` + `stepFrame` + cleared
     transient toasts) covering Title, core gameplay, signature mechanics/overlays, Pause (KBM and
     Xbox glyph modes), and End/Summary states as planned in `<SCRATCH_DIR>/plan.md`.
4. Update `e2e/shell.spec.ts` if any assertion depends on the previous launcher card count.
5. Run `yarn test:e2e:update` (via `mise exec -- yarn test:e2e:update` if needed) to generate
   golden baselines.
6. **CRITICAL VISUAL INSPECTION:** Call `<READ_TOOL>` on EVERY new screenshot in
   `e2e/__screenshots__/` for `<GAME_ID>` AND every updated launcher screenshot in
   `e2e/__screenshots__/shell/`! Check closely for:
   - Camera framing & angles (no wall clipping, staring at sky/floor, or occluded subjects).
   - Lighting & 10-foot TV legibility (atmospheric scenes remain clearly readable; crisp contrast).
   - HUD alignment, text centering, zero overlapping elements, correct Xbox vs KBM glyphs.
   - Launcher card (`preview.svg`) visual polish alongside existing game cards.
     If you spot ANY visual defect, fix the root cause cleanly, re-run `yarn test:e2e:update`, and
     re-inspect the affected screenshot(s) until clean!
7. Run `yarn test:e2e` (WITHOUT `:update`) to verify deterministic screenshot parity across a fresh
   run, then run `yarn verify` so formatting, linting, tests, and build stay 100% green.

Return a concise summary (≤ 25 lines) listing E2E specs, inspected screenshot paths, visual defects
caught/fixed, and exact `yarn verify` + `yarn test:e2e` results.
```
