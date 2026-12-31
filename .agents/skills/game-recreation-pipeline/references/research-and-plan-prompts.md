# Phase 1 & Phase 2 Subagent Prompt Templates

Substitute `<GAME_NAME>`, `<GAME_ID>`, `<RUNTIME>` (`3D Babylon.js` or `2D Excalibur`),
`<REPO_ROOT>`, `<SKILL_DIR>` (absolute path to `.agents/skills/game-recreation-pipeline`), and
`<SCRATCH_DIR>`, plus the agent placeholders `<AGENT_TYPE>`, `<READ_TOOL>`, and `<SEARCH_TOOL>`
from the **Agent Compatibility** table in `SKILL.md`, before invoking each subagent.

---

## Phase 1A — `Game Researcher`

- **Role:** `Game Researcher`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** `Codebase Researcher`

````markdown
You are the **Game Researcher** subagent. Do NOT spawn subagents.

Your mission is to thoroughly research **<GAME_NAME>** so our team can faithfully recreate a
playable, joyful, authentic version of it in _Silly Little Xbox Games_ (`1280×720` 16:9 Xbox TV +
PC Keyboard/Mouse, `<RUNTIME>`).

### Tasks

1. **Research Core Gameplay & Design (`<SEARCH_TOOL>`):**
   - Visual identity & aesthetics: camera perspective, art style, color palette, lighting/time-of-day
     mood, environments/biomes/landmarks, character/enemy silhouettes, UI/HUD layout, menus/overlays,
     and iconic visual hooks.
   - Core gameplay loop & mechanics in concrete detail:
     - Moment-to-moment controls, movement, combat/interaction/crafting/economy mechanics.
     - Progression, upgrades, unlocks, win/loss/retry conditions, and scoring or rank systems.
     - Signature quirks, humor, physics, enemy behaviors, or procedural variety that make the game
       instantly recognizable and fun.
   - Audio, SFX, music mood, and game-feel / juice notes (OST instrumentation/tempo, weapon/action/
     footstep/impact/creature/UI SFX taxonomy, environmental ambience loops, and iconic stingers
     ready for `game-audio-assets` / `SoundBank` + CC0 dry foley for realistic firearms & footsteps).

2. **Gather & Visually Inspect 4–8 Reference Screenshots:**
   - Save 4–8 representative high-resolution screenshots into `<SCRATCH_DIR>/refs/` using the
     multi-source helper `<SKILL_DIR>/scripts/fetch_refs.py` (supports Xbox/Microsoft Store, Steam,
     auto-lookup, and generic public image URLs with automatic PNG/JPEG/WebP header & dimension
     validation):
     - **Auto-lookup (Steam + Xbox Store):**
       ```bash
       python3 "<SKILL_DIR>/scripts/fetch_refs.py" --auto "<GAME_NAME>" --out "<SCRATCH_DIR>/refs" --limit 8
       ```
       (Pass `--prefer xbox` for Xbox/console-first titles, or use `--xbox-search "<GAME_NAME>"` /
       `--xbox-id <PRODUCT_ID>` directly for Xbox / Microsoft Store titles, or
       `--steam-appid <APP_ID>` / `--steam-search "<GAME_NAME>"` for Steam titles.)
     - **Console-exclusive / retro / Nintendo / PlayStation / indie / mobile games (not on Steam or
       Xbox Store):** Find 4–8 direct public screenshot URLs via `<SEARCH_TOOL>` (official press kits,
       publisher pages, Xbox Wire, Nintendo/PlayStation media galleries, itch.io, Wikimedia
       Commons, wiki.gg, or MobyGames) and validate/save them with:
       ```bash
       python3 "<SKILL_DIR>/scripts/fetch_refs.py" --urls "<URL_1>" "<URL_2>" ... --slug "<GAME_ID>" --out "<SCRATCH_DIR>/refs" --limit 8
       ```
     - Never attempt to bypass CAPTCHAs, Cloudflare challenges, or bot gates—if a host blocks
       download, pick another public URL.
   - Verify every downloaded file is a real image (valid dimensions & non-HTML) and **visually
     inspect at least 4–8 of them using `<READ_TOOL>`** so your breakdown captures real hex colors,
     exact HUD/hotbar/menu placement, character proportions, and lighting!

3. **Write Research Report (`<SCRATCH_DIR>/research.md`):**
   Include:
   - **Executive Overview:** What makes `<GAME_NAME>` click and feel special.
   - **Downloaded Visual Reference Gallery:** Markdown table with exact file paths in
     `<SCRATCH_DIR>/refs/` and detailed visual takeaways for each screenshot (exact hex palette,
     HUD structure, lighting, silhouettes, landmarks).
   - **Art Direction, Palette & World/Level Structure:** Concrete visual pillars, lighting/biomes,
     and compact playable scope suited to a tight browser/Xbox session.
   - **Core Gameplay Loop & Mechanics Matrix:** Detailed mechanics prioritized into:
     - **MVP Core Loop (Must-Have):** Authentic, complete, immediately playable loop with zero
       softlocks.
     - **Signature Polish & Depth:** High-impact iconic mechanics that make players grin.
     - **Out of Scope / Simplified:** Heavyweight features intentionally scoped down cleanly.
   - **Controls & 10-Foot TV Adaptation Notes:** How mechanics map naturally to both Xbox Gamepad
     and PC Keyboard/Mouse.
   - **Audio & Game-Feel Notes.**

Return a concise summary (≤ 25 lines) to the coordinator listing the report path, downloaded
screenshot count & paths, and key visual/gameplay highlights.
````

---

## Phase 1B — `Codebase Researcher`

- **Role:** `Codebase Researcher`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** `Game Researcher`

```markdown
You are the **Codebase Researcher** subagent. Do NOT spawn subagents.

Your mission is to survey `<REPO_ROOT>` and produce a concise, actionable architectural brief for
building a new `<RUNTIME>` game (`<GAME_ID>`) so our Planner and Implementers follow every single
convention, pattern, and guardrail of this repository.

### Tasks

1. **Inspect Core Repository Files:**
   - `package.json` (scripts, dependencies, verification pipeline) and `AGENTS.md`.
   - `src/games/registry.ts` and `src/games/` directory structure—identify the **1–2 newest,
     highest-quality reference games** matching `<RUNTIME>` (`3D Babylon.js` or `2D Excalibur`) and
     inspect how they structure `index.ts`, simulation, rendering, HUD/UI, audio, storage, unit
     tests, and `e2e/<id>.spec.ts`.
   - Shared runtime modules relevant to `<RUNTIME>`:
     - Always: `src/shared/input.ts`, `src/shared/types.ts`, `src/shared/debug.ts`,
       `src/shared/xboxIcons.ts`, `src/shared/storage.ts`, `src/shared/audio.ts`,
       `src/shared/soundAssets.ts`, `src/shared/pauseOverlay.ts`,
       `.agents/skills/game-audio-assets/SKILL.md`.
     - If 3D Babylon.js: `src/shared/babylonHost.ts`, `src/shared/babylonLoading.ts`,
       `src/shared/modelAssets.ts`, `.agents/skills/3d-game-assets/SKILL.md`.
     - If 2D Excalibur: `src/shared/ui.ts`, `src/shared/pauseGuide.ts`, `src/shared/particleBatch.ts`,
       `src/shared/spriteAssets.ts`, `src/shared/poolable.ts`, `src/shared/vecPool.ts`,
       `.agents/skills/2d-game-assets/SKILL.md`, `tests/helpers/canvasMock.ts`.
   - Cross-cutting registration & test touchpoints:
     - `tests/navigation.test.ts` (note exact asserted game count!).
     - `tests/gameContracts.test.ts` (note headless fake-container contract!).
     - `e2e/helpers.ts`, `e2e/shell.spec.ts`, `playwright.config.ts`, `vitest.config.ts`.
   - Local asset & audio toolchain availability:
     - Check `yarn` / `mise` PATH availability.
     - If 3D: check `blender --version` (or `/Applications/Blender.app/Contents/MacOS/Blender`).
     - If 2D: check `yarn assets:check` / `scripts/` sprite compiler availability.
     - Audio: check `ffmpeg`, TangoFlux (`.cache/audio-tools/tangoflux`), and ACE-Step 1.5 MLX
       (`.cache/audio-tools/acestep`) for `game-audio-assets` (`yarn audio:generate` / `audio:build`
       / `audio:check` / `audio:record`).

2. **Write Architectural Brief (`<SCRATCH_DIR>/codebase-brief.md`):**
   Cover:
   - Tech stack, toolchain (`mise`/`yarn`), and local asset tool availability (Blender / 2D tools).
   - Best reference game(s) in `src/games/` and standard module file layout for `<RUNTIME>`.
   - Exact cross-cutting updates required when adding a game (`registry.ts`, root `README.md`,
     `tests/navigation.test.ts` exact count bump, `e2e/shell.spec.ts` card baselines,
     `tests/gameContracts.test.ts` headless safety).
   - Shared `input.ts` action list, `xboxIcons.ts`, `audio.ts`, `storage.ts`, and runtime host
     contracts (pointer lock rules if 1st/3rd person 3D; pooling/HUD/canvas rules if 2D).
   - Asset pipeline contract (`3d-game-assets` or `2d-game-assets`) and `preview.svg` convention.
   - `GameDebugHandle` & Playwright E2E conventions (zero `waitForTimeout`, `freezeSim` /
     `stepFrame`, deterministic poses).
   - Verification commands (`yarn verify:ci` for fast intermediate checks, `yarn verify`,
     `yarn test:e2e`, `yarn verify:all`, `yarn perf:gate`, `yarn audio:record`), coverage
     thresholds, strict TS/ESLint/Knip pitfalls.

Return a concise summary (≤ 25 lines) with the brief path, best reference game(s), current
registry game count, local asset tooling status, and top constraints.
```

---

## Phase 2 — `Game Planner`

- **Role:** `Game Planner`
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** Phase 1 completes

```markdown
You are the **Game Planner** subagent. Do NOT spawn subagents.

Your mission is to architect a complete, faithful, fun, controller-first `<RUNTIME>` recreation of
**<GAME_NAME>** (`<GAME_ID>`) for _Silly Little Xbox Games_, following every convention and
guardrail in this repository.

### Inputs to Read First

1. `<SCRATCH_DIR>/research.md`
2. `<SCRATCH_DIR>/codebase-brief.md`
3. Visually inspect 2–4 representative screenshots in `<SCRATCH_DIR>/refs/` with `<READ_TOOL>` so
   your visual direction, lighting, proportions, and HUD layout nail the reference game's vibe.
4. Briefly inspect the primary reference game named in `codebase-brief.md` (`index.ts`, asset
   manifest, and `e2e/<ref>.spec.ts`).
5. Read `.agents/skills/game-reference-bible/references/visual-and-performance-gates.md` and
   `.agents/skills/game-reference-bible/references/audio-quality-gate.md`, and write
   `<SCRATCH_DIR>/visual-target.md` (performance budget + matched shots) and
   `<SCRATCH_DIR>/audio-target.md` (matched audio blueprint) alongside `<SCRATCH_DIR>/plan.md`.

### Architecture & Planning Requirements

1. **Faithful Visual & Gameplay Pillars:**
   - Capture the target game's signature aesthetic, lighting/mood, compact playable world/stages,
     core gameplay loop, comedic/tactile hooks, progression, and anti-softlock recovery paths.
   - Design for `1280×720` logical 16:9 Xbox TV + PC desktop readability (bold silhouettes, crisp
     10-foot typography, clear gamepad focus indicators).
2. **Dual-Input Control Table (100% via `src/shared/input.ts`):**
   - Map every gameplay and overlay action to exact `SharedInput` controller-semantic actions
     (Xbox Gamepad + Keyboard/Mouse) with dynamic glyphs via `src/shared/xboxIcons.ts`.
   - Specify pointer-lock / focus / pause-unpause action-latch safety rules where applicable.
3. **Performance, Memory & Headless Testability:**
   - Decouple pure simulation, data/config, layout/levels, and persistence from rendering/DOM so
     unit tests easily exceed `≥ 85%` lines/functions and `≥ 75%` branches without WebGL.
   - Specify `GameDebugHandle` (`getState` including `mode` and live skeletal/sub-part animation
     telemetry for 3D animated models, controls, and deterministic actions like `startGame`,
     `freezeSim`, `stepFrame`, `setInputMode`, teleport/state triggers, `resetRun`) for Playwright
     visual E2E screenshots and `yarn perf:gate`.
   - Include all runtime-specific guardrails (`src/shared/babylonLoading.ts` progressive startup &
     shader warmup for `coldLoadMs <= 5,000 ms` and `0` first-5s shader freezes,
     `blockMaterialDirtyMechanism` around biome/atmosphere swaps, `"textureCompression": "auto"`
     KTX2 in `models.json`, `maxSimultaneousLights` set on `ManagedModelAsset` constructor options,
     `antialias: false` with HDR `DefaultRenderingPipeline`, instancing, frozen static meshes, zero
     `backdrop-filter: blur(...)`, `NullEngine` safety for 3D; pooling, `CircleParticleBatch`,
     `VecPool`, `createCrispCanvas`, `localBounds`, zero per-frame HUD churn for 2D).
   - Plan **Live-Motion & Real-Input Playtest** coverage: real KBM + simulated standard gamepad
     (checking sprint/modifier chord collisions), save/load round-trips (empty/zero-count items,
     airborne reload, count caps), 3D wall-occlusion/verticality combat, and live skeletal/sub-part
     articulation for animated 3D models.
4. **Exact Non-Overlapping Implementation Packages:**
   Write the complete blueprint to `<SCRATCH_DIR>/plan.md` structured into **strictly
   non-overlapping file-ownership packages** so Implementers can execute in parallel with zero
   conflicts or interface drift:
   - **Package 1 (Assets, Audio Bank & Preview Art):**
     - For 3D: Exact list of 6–12 Blender `.py` models under `assets-src/<GAME_ID>/models/`, exact
       `models.json` manifest entries (`id`, `kind`, `pivot`, scale, tri/byte/material budgets, and
       `"textureCompression": "auto"` whenever models embed textures), exact exported symbol names
       in `src/games/<GAME_ID>/assets/models.generated.ts`, and `src/games/<GAME_ID>/preview.svg`
       (`viewBox="0 0 640 360"`).
     - For 2D: Exact list of sprite assets/animations in `assets-src/<GAME_ID>/manifest.json`
       (cell sizes, `hiDpiScale: 2`, chroma-key colors, anchors, exported symbol names in
       `assets.generated.ts`) or procedural `createCrispCanvas` specs, plus
       `src/games/<GAME_ID>/preview.svg` (`viewBox="0 0 640 360"`).
     - **Audio Assets (`game-audio-assets`):** Exact `assets-src/<GAME_ID>/audio.json` clip
       manifest (ACE-Step 1.5 MLX music loops, verified CC0 dry foley for realistic firearms &
       footsteps—never single-take TangoFlux gun clones—and TangoFlux/layered DSP for ambiences,
       creatures, and non-gun SFX/stingers) compiling to `src/games/<GAME_ID>/assets/audio.generated.ts`
       via `yarn audio:build && yarn audio:check` (falling back to procedural Web Audio only if
       local `ffmpeg`/audio binaries are unavailable).
   - **Package 2 (Pure Simulation, Data, Persistence, SoundBank Audio & Unit Tests):**
     - Exact file paths (`types.ts`, `constants.ts`, domain/layout modules, `storage.ts`,
       `simulation.ts`, `audio.ts` wrapping `SoundBank` from `src/shared/soundAssets.ts` with
       `priorityIds`, `limiter`, and `audio.generated.ts` exports) with exact exported TypeScript
       interfaces, event unions, and colocated `*.test.ts` test files.
   - **Package 3 (Rendering, HUD/UI, Controller, Entry & Repo Wiring):**
     Split cleanly into parallel sub-packages when the game is non-trivial:
     - **Package 3A (World / Entities / Renderer):** e.g., `modelCatalog.ts`, `worldBuilder.ts`,
       `entities3d.ts` (or 2D actors/renderers/pools).
     - **Package 3B (HUD & Overlays):** `hud.ts` (or 2D HUD/overlay modules) + exact `HudActions`
       callback contract.
     - **Package 3C (Scene Controller, Entry, Registry & Integration Tests):** `sceneController.ts`,
       `index.ts`, `README.md`, `src/games/registry.ts`, root `README.md`,
       `tests/navigation.test.ts` count bump, and headless `scene.test.ts`.
   - **Package 4 (Playwright Visual E2E & Golden Baselines):**
     - Exact list of 5–8 deterministic golden screenshots in `e2e/<GAME_ID>.spec.ts` (covering
       title, core gameplay, iconic mechanics/overlays, pause KBM/Xbox, end state, and launcher
       return) plus `e2e/shell.spec.ts` card baseline updates.

Be explicit about EVERY shared TypeScript type, enum, asset ID, and callback signature so
Packages 1 & 2 (and later 3A & 3B) run in parallel without mismatches!

Return a concise executive summary (≤ 25 lines) listing the plan path, asset list, module
structure, and recommended parallel execution stages.
```
