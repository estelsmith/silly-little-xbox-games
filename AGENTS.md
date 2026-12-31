# AGENTS.md

Guidelines and conventions for AI agents and contributors working on **Silly Little Xbox Games**.

## Project Goal

Build a modular collection of small, fun browser games for **Xbox (via the UWP WebView2 host `xbox-uwp/`)** and desktop/console browsers for seamless **PC** testing. The app deploys as a static bundle (e.g., GitHub Pages) with a controller-friendly launcher showing selectable game cards and previews.

## Non-Negotiable Requirements

1. **Dual Input Support (Gamepad + Keyboard/Mouse)**
   - Every UI screen and game **must** support **Xbox Gamepad** (Web Gamepad API `mapping === "standard"` + UWP native `Windows.Gaming.Input` bridge `src/shared/hostBridge.ts`, up to 4 controllers with dual-motor `rumble()`) and **Keyboard & Mouse**.
   - Route all input through `src/shared/input.ts` using **game-agnostic controller-semantic actions** (`up`, `down`, `left`, `right`, `dpadUp`, `dpadDown`, `dpadLeft`, `dpadRight`, `confirm`, `cancel`, `pause`, `actionPrimary`, `actionSecondary`, `actionTertiary`, `bumperLeft`, `bumperRight`, `triggerLeft`, `triggerRight`, `stickLeft`, `moveX`, `moveY`, `aimX`, `aimY`)—no raw keycodes, button indices, or game-specific verbs. Direct `navigator.getGamepads`, `input.keyboard`, and `input.gamepads` usage in `src/games/` and `src/launcher/` is blocked by ESLint `no-restricted-properties`.
   - Handle deadzones (`~0.15–0.2`) and edge presses (`justPressed` vs `held`); use per-device channels (`getChannelSnapshot`, `getConnectedGamepadIndices`, `getLastActiveBinding`) for local co-op.

2. **Xbox TV & 10-Foot UI Compatibility**
   - Design for 16:9 HD/4K TVs (logical `1280×720`, dynamic HiDPI up to `2×`) and full-screen play via UWP WebView2 or browser.
   - Keep text, focus indicators, procedural art, and HUD couch-legible, always show clear gamepad/keyboard focus states, and provide a reliable way to pause and return to the launcher from any game.

3. **Static Distribution**
   - Emit purely static assets (`dist/`) with no backend server and relative paths (`base: "./"`) for subpath hosting (e.g., GitHub Pages).

## Architecture & Modularity

- **Multi-Runtime Shell (`src/main.ts`, `src/shared/runtimeShell.ts`)**: Launcher (`SplashScene`/`LauncherScene`) and all 2D games share one `excalibur` `Engine` (`1280×720`, `DisplayMode.FitScreen`, dynamic HiDPI `pixelRatio` via `computeRenderPixelRatio()` updated on `resize`, `physics: false`, `garbageCollection.textureCollectInterval`), preloaded with `XboxLoader`. 3D games run on **Babylon.js (`@babylonjs/core`)** via `GameRuntimeShell` + `src/shared/babylonHost.ts`: mounting suspends Excalibur's clock/input, hides its canvas, and mounts a 16:9 WebGL2 `<canvas>` in `#custom-game-host`; `returnToLauncher()` disposes the Babylon scene/engine/WebGL context before resuming Excalibur.
- **Launcher (`src/launcher/`)**: `XboxLoader`, `SplashScene`, `LauncherScene` (`brandArt.ts`, `navigation.ts`) unlock audio, render `src/games/registry.ts` cards, show web/UWP build stamps, handle gamepad/keyboard/mouse navigation, and lazily launch 2D/3D games via `GameRuntimeShell`.
- **Shared Core (`src/shared/`)** — game-agnostic modules (enforced by ESLint `no-restricted-imports`):
  - `input.ts`: Engine-agnostic `SharedInput` combining `window` keyboard/mouse, Web Gamepad API, and UWP native bridge into zero-alloc double-buffered semantic actions, 4 per-device channels, and `rumble()` across 2D and 3D.
  - `runtimeShell.ts`: `GameRuntimeShell` (lazy 2D/3D launches, 3D loading backdrop during async mount, Excalibur suspend/resume, stale async mount protection, `returnToLauncher()`).
  - `babylonHost.ts`: Tree-shakeable Babylon host (`mountBabylonGame`, `computeFittedViewport`): fitted 16:9 HiDPI canvas, per-frame `SharedInput` polling, clamped dt, `resize`, injectable `NullEngine` for headless Vitest, strict scene/engine/`WEBGL_lose_context` disposal. Import only from 3D games so `@babylonjs/core` stays code-split out of the launcher.
  - `babylonLoading.ts`: Progressive 3D startup & shader warmup (`createBabylonStartupSession`, `BabylonLoadingOverlay`, `runConcurrentQueue`, `runWideFovShaderWarmup`, `muteSceneForLoading`, `createFrameYielder`) for bounded cold-load times (`<= 5,000 ms`) and zero post-load shader-compile freezes.
  - `hostBridge.ts`: UWP WebView2 (`chrome.webview`) bridge for native `Windows.Gaming.Input`, rumble, `host-ready` handshake, and `HostBuildInfo`.
  - `types.ts`: `GameModule` (`ExcaliburGameModule | CustomGameModule`), `GameRuntimeHandle`, `GameContext`, `CustomGameContext` (`pollInput`).
  - `ui.ts`: `createCrispCanvas`, `computeRenderPixelRatio`, `traceRoundedRect`, `bindPointerClick` (primary-button filter + `dispose()`), `getCachedUiFont`/`clearCachedUiFonts`, `createUiLabel`, `createUiButton` (centered labels + matched `pointerdown`→`pointerup`).
  - `pauseGuide.ts`: `516×388` `@2x` Pause guide cards (`createPauseControlsCardCanvas`, `createPauseTipsCardCanvas`) for 2D games.
  - `pauseOverlay.ts`: Reusable 10-foot TV Pause / Game-Over DOM overlay (`PauseGameOverOverlay`, `handlePauseOverlayInput`, `handleGameOverOverlayInput`) with dual KBM + Xbox glyph focus handling.
  - `particleBatch.ts`: Fixed-capacity 2D Excalibur `CircleParticleBatch` for zero-GC pooled circle particles.
  - `poolable.ts` & `vecPool.ts`: `PoolableComponent`, `isLiveActor`, `isLiveLabel`, `releaseEntity`, `freezeActors`, `unfreezeActors`, `detachNonLabelGraphics`, `flushSceneQueries`, `optimizeStaticActor`, `findOldestLivePoolActor`, and growable `VecPool` for deferred WebGL `onPostDraw` flush safety.
  - `storage.ts`: Safe `localStorage` JSON helpers (`StorageLike`, `getSafeStorage`, `readStorageJson`, `writeStorageJson`, `sanitizeMinInt`).
  - `spriteAssets.ts`: `ManagedSpriteSheet` & `CompiledSpriteAsset` (`ImageFiltering.Blended`, HiDPI logical scaling, deterministic animation frames) for `yarn assets:build`.
  - `modelAssets.ts`: `ManagedModelAsset` & `CompiledModelAsset` (`@babylonjs/loaders/glTF/2.0/glTFLoader`, `KHR_texture_basisu` with self-hosted `public/ktx2/` WASM transcoders, cached `AssetContainer` instancing, `optimizeTexturelessPbr` default `true`, constructor-level `maxSimultaneousLights` capping—set on `ManagedModelAsset` options rather than per-instance `instantiate()`, disposal) for `yarn assets3d:build` `.glb` models. Import only from 3D games to keep `@babylonjs/loaders` out of the launcher.
  - `xboxIcons.ts` & `assets/xbox-icons/`: Flat Xbox button SVGs (`src/shared/assets/xbox-icons/*.svg`) + DOM (`createXboxGlyphElement`, `appendInlineHintElements`) and Canvas 2D (`drawXboxGlyph`, `drawInlineHintLine`) renderers.
  - `audio.ts`: `UiSoundPlayer` (idempotent unlock, `getAudioContext()`) + Web Audio helpers (`acquireAudioContext`, `disconnectOnEnded`, `subscribeVisibilityChange`).
  - `soundAssets.ts`: `SoundBank` & `CompiledAudioAsset` (parallel preload with `priorityIds`/`onlyIds`/`evict`, `variation: "shuffle"` default round-robin groups, ceiling `limiter` default on, cooldowns/voice caps, deterministic pitch jitter, stereo pan, subtle reverb send, `setBusVolumes`, `setMasterLowpassHz`, music crossfade/`resumeMusic`/ducking, continuous pitch/filter loops, zero-leak `detachContext()`/`dispose()`) for `yarn audio:build` `.mp3` assets.
  - `buildInfo.ts`: Web + optional UWP build hash/timestamp stamps from Vite `define` globals.
  - `debug.ts` & `debugPanel.ts`: `DebugRegistry`, `GameDebugHandle`, PC-only `~` `DebugPanel` (enabled in dev, `VITE_ENABLE_DEBUG=true`, or `?debug=1`; off in prod by default).
- **Game Modules (`src/games/<game-id>/`)**: Isolated directory (scene/setup, pure sim logic, preview image, assets, colocated `*.test.ts`). Cannot import other games, `src/launcher/`, or `src/games/registry.ts` (`no-restricted-imports`).
  - **2D Excalibur**: `index.ts` exports `create<Game>Scene(context: GameContext): Scene`; registry uses lazy `async createScene(context)`.
  - **3D Babylon.js**: `index.ts` exports `mount<Game>(container: HTMLElement, context: CustomGameContext): GameRuntimeHandle` (via `mountBabylonGame` + tree-shakeable `@babylonjs/core/...` subpaths); registry uses `runtime: "babylon"` + lazy `async mount(container, context)`.
- **Xbox UWP Host (`xbox-uwp/`)**: C# UWP (WinUI 2 + WebView2) wrapper around GitHub Pages with edge-to-edge TV bounds, native `Windows.Gaming.Input` + rumble (`NativeGamepadBridge.cs`), and Private Audience `.msixupload` packaging via `.github/workflows/build-xbox-uwp.yml` (ESLint-excluded).

## Adding a New Game Checklist

1. Create `src/games/<game-id>/` with `index.ts`, `README.md`, `preview.svg` (or image), scene/simulation modules, and colocated `*.test.ts`.
2. Register the `GameModule` in `src/games/registry.ts` (metadata, `previewImage`, lazy `import()`) and add it to the root `README.md` Games list.
3. Register `GameDebugHandle` via `context.debug?.register(...)` on activate/mount and unregister via `context.debug?.unregister("<game-id>")` on deactivate/dispose.
4. **2D**: use `src/shared/ui.ts` helpers. **3D**: use `@babylonjs/core/...` subpath imports, disable default Babylon camera inputs (route all input through `src/shared/input.ts`), and test headlessly with `@babylonjs/core/Engines/nullEngine`.
5. If adding a Web Worker, register its entry path in `knip.json` (`src/**/*.worker.ts` is auto-excluded from Vitest coverage).
6. Add unit tests (core sim/ECS) and a Playwright visual regression spec in `e2e/`, then run `yarn verify:all`.

## Coding Standards

- **Package Manager**: **Yarn 1 (Classic)** (`yarn install/add/dev/test/lint/build`)—never `npm` or Yarn Berry (v2+/v4).
- **Toolchain (`mise`)**: Node and Yarn 1 are pinned in `.mise.toml`. In non-interactive shells without `mise` on `PATH`, run `mise exec -- yarn <command>` (or `~/bin/mise exec -- yarn <command>`).
- **Formatting**: Prettier (`yarn format` / `yarn format:check`); `.prettierrc.json`, `.editorconfig`, and `.gitattributes` enforce style and LF line endings.
- **TypeScript**: Strict TS (`strict: true`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedSideEffectImports`, `allowImportingTsExtensions`), explicit `.ts` extensions on relative TS imports, no `any` (use explicit types and discriminated unions).
- **Conventions**: ES modules, `const` by default, pure game-logic functions separated from Canvas/DOM rendering.
- **ESLint**: `eslint.config.js` flat config (`strictTypeChecked`, module-boundary `no-restricted-imports`, `no-restricted-properties` for input routing and E2E waits), zero errors/warnings (`--max-warnings 0`).

## Engine, Lifecycle & Gameplay Guardrails

- **Label Centering & Buttons**: Excalibur `Label` defaults to `BaseAlign.Top`. Prefer `createUiButton()`/`createUiLabel()`; raw `Label`s in buttons/overlays must set `baseAlign: BaseAlign.Middle`, `textAlign: TextAlign.Center`, `pos: vec(0, 0)`.
- **2D Raster Assets & Sprite Sheets (Skill Required)**:
  - Whenever generating, editing, importing, packing, or animating 2D raster sprites, sprite sheets, backgrounds, or raster card previews, **read and follow `.agents/skills/2d-game-assets/SKILL.md`**.
  - Put raw frames + `manifest.json` in `assets-src/<game-id>/`, compile via `yarn assets:build` to `src/games/<game-id>/assets/` (+ `assets.generated.ts`), inspect `.preview/<id>.contact.png`, and load via `src/shared/spriteAssets.ts`. Never commit untracked raster images in `src/games/<game-id>/assets/` (`yarn assets:check` enforces manifest backing and sync).
- **3D Models & Headless Blender Pipeline (Skill Required)**:
  - Whenever creating, editing, importing, optimizing, or previewing 3D `.glb` models, **read and follow `.agents/skills/3d-game-assets/SKILL.md`**.
  - Put Blender Python generators (`.py`), `.blend`, or raw `.glb`/`.gltf` + `models.json` in `assets-src/<game-id>/`, compile via `yarn assets3d:build` (or preview via `yarn assets3d:render`) to `src/games/<game-id>/assets/` (+ `models.generated.ts`), inspect 4-angle `.preview/<id>.model.contact.png`, and load via `src/shared/modelAssets.ts`. Never commit untracked `.glb`/`.gltf` in `src/games/<game-id>/assets/` (`yarn assets3d:check`, pure Node / CI-safe without Blender, validates `.glb` structure, triangle/material/byte/animation budgets, and `models.generated.ts` source-hash freshness).
- **Game Audio Assets & Web Audio Sample Pipeline (Skill Required)**:
  - Whenever generating, editing, mastering, importing, or integrating SFX, loops, ambience, impulse responses, or music tracks, **read and follow `.agents/skills/game-audio-assets/SKILL.md`**.
  - Declare clips in `assets-src/<game-id>/audio.json` (generated locally via `yarn audio:generate` using TangoFlux + ACE-Step 1.5 MLX, or CC0 dry foley / hand-authored `.wav`/`.flac`), master and compile via `yarn audio:build` to `src/games/<game-id>/assets/audio/<id>.mp3` (+ `audio.generated.ts`), capture runtime audio via `yarn audio:record` when verifying live mixes, audition clips with your file-reading tool, and play via `SoundBank` in `src/shared/soundAssets.ts`. Never commit untracked audio files in `src/games/<game-id>/assets/` (`yarn audio:check`, pure Node / CI-safe without `ffmpeg` or Python, validates MP3 frames, budgets, and `audio.generated.ts` source-hash freshness).
- **HiDPI & Crisp Procedural Graphics**: Use `createCrispCanvas()` (`quality: 2` + `ImageFiltering.Blended`) for procedural `Canvas` UI/sprites and `ImageFiltering.Blended` for `ImageSource` assets (sharp across 1080p, 1440p, Retina, and 4K).
- **Rotated Multi-Part Graphics (`GraphicsGroup`)**: Positions members by **top-left** and defaults `useAnchor: true`. For rotated entities, set `useAnchor: false` and offset members from `(0, 0)` (e.g., `-width / 2, -height / 2`) so rotation stays centered.
- **Custom `onPostDraw` Overlays**: Set explicit `graphics.localBounds` (prevents `OffscreenSystem` culling), hoist `ctx.save()`/`ctx.restore()` outside per-slot loops (`save()` clones `Color` + `AffineMatrix`), and hoist constant `Color`s to module scope. Excalibur WebGL queues `ctx.drawLine`/`ctx.drawCircle` `Vector` refs until `flush()`—never reuse one mutable scratch `Vector` across draw calls in a frame; use per-entity pre-allocated vertex pools (`VecPool`).
- **GC Stuttering, Object Pooling & Particle Batching**: Use pre-warmed pools (`entityPools.ts` + `PoolableComponent`, parking inactive actors offscreen with `graphics.isVisible = false`) and fixed-capacity `ParticleBatch` entities for high-frequency entities (projectiles, enemies, hazards, VFX, floating text) instead of `new Actor()`/`.kill()` churn. Cache active graphic names and only call `actor.graphics.use(...)` on state changes (unconditional calls trigger `recalculateBounds()` and `GraphicsGroup.localBounds` allocations).
- **Zero Per-Frame HUD Churn**: Hoist `Color` constants and cache primitive HUD values so `.text`/`.color`/visibility only mutate on change. Never continuously mutate Excalibur `Rectangle.width` (resizes backing `<canvas>` + WebGL `texImage2D`) or `.color` (`Raster.set color` dirties and allocates a `Proxy`)—keep fill bars at fixed full width, scale their left-anchored `Actor` (`scale.setTo(ratio, 1)`), and guard `.color` behind cached color-tier indices.
- **Input Coexistence, Multi-Controller & Scene Transitions**:
  - Unify runtime input polling and unit-tested mapping functions in one code path so mappings cannot drift.
  - In Xbox UWP WebView2, `hostBridge` native gamepads take exclusive precedence over `navigator.getGamepads()` so Chromium XInput and WinRT `Windows.Gaming.Input` indices never cross-wire.
  - Preserve last gamepad aim direction when the right stick returns to neutral; switch to mouse aim only on actual pointer movement.
  - Match `pointerdown`→`pointerup` on the same target (in `createUiButton()`/`bindPointerClick()`) to prevent cross-scene click bleed, ignore non-primary mouse buttons for UI clicks, and guard gameplay actions for one frame after unpause/restart so confirm/cancel keys never misfire.
- **3D Babylon.js Guardrails**:
  - Size canvases to native viewport resolution (`dpr` clamped by `maxPixelRatio`, via `mountBabylonGame()`); never multiply fitted CSS dimensions by Excalibur's `computeRenderPixelRatio()` `fitScale`. `preserveDrawingBuffer` defaults `false` in prod (auto-enabled in dev / `VITE_ENABLE_DEBUG=true` for screenshots).
  - Respect `StandardMaterial.maxSimultaneousLights` (default `4` per material—not a hard 4-light scene cap; enabled lights with `intensity = 0` still consume slots/shader work, so `.setEnabled(false)` unused lights, set `maxSimultaneousLights` explicitly, use `light.includedOnlyMeshes` or Babylon 9's `ClusteredLightContainer` when a scene needs more dynamic lights, set `disableLighting = true` on pure emissive materials, and cap distant static props to minimal lights).
  - Target **Xbox Series X|S** UWP Game Mode WebView2 (ANGLE/D3D11 WebGL 2.0, `1920×1080` max backing buffer via `mountBabylonGame()`): use `src/shared/babylonLoading.ts` (`createBabylonStartupSession`, `runConcurrentQueue`, `runWideFovShaderWarmup`, `muteSceneForLoading`, `createFrameYielder`) for `coldLoadMs <= 5,000 ms` and zero first-5s shader-compile freezes, wrap biome/atmosphere swaps in `blockMaterialDirtyMechanism`, use `ThinInstance` or prototype `createInstance()` for repeated meshes, unindexed frozen static meshes (`isUnIndexed = true`, `updatable = false`, `freezeWorldMatrix()`) for flat-shaded procedural terrain chunks, and a monotonic `worldRevision` counter to flush cached dynamic meshes/debris across reset/save-load. Lightweight post-processing (ACES/AgX tone mapping, half-res bloom, `.env` IBL, PCF/CSM shadows) is viable when measured within frame-time budgets via `yarn perf:gate` (`scripts/perf/measureGate.ts`); avoid CSS `backdrop-filter: blur(...)` on always-visible HUD panels over live 60 FPS WebGL2 canvases.
  - First-person pointer-lock: latch click actions on the lock-acquiring click until release (`!input.held.triggerRight`) rather than a fixed frame counter, handle `document` `pointerlockchange` (cleaned on dispose) so `Esc` unlock pauses cleanly, and use `input.setMouseRightAsTriggerLeft(false)` (restored on dispose) if right-mouse drag drives camera look.
- **Resource & Lifecycle Cleanup**:
  - In `onDeactivate()` / `onDispose` / `dispose()`: close Excalibur `Subscription`s (`sub.close()`/`handle.dispose()`), remove `window`/`document` listeners, stop audio loops/timers, terminate idle Web Workers, unregister debug handles, call `this.clear(false)` (sync removal) when clearing a scene—or detach cached procedural graphics (`actor.graphics.remove("default")` on non-`Label` actors only, since `Label` stores its internal `Text` under `"default"`) and Pause guide cards (`releasePauseCards()`) before clearing module canvas caches—clear ECS scratch arrays/pools (`clearScratch()`), clear camera strategies, reset system state (preserving `isDebugPanelPaused` across Debug Panel "Reset Run" and clearing on `onDeactivate()`), and restore `canvas.style.cursor`.
  - Audio: reuse shared unlocked `AudioContext` from `context.getAudioContext?.()`—never `.close()` a shared `AudioContext` (only close a game-owned fallback; disconnect idle game master buses on `onDeactivate()` so shared-context DSP graphs don't idle on the audio thread). Disconnect transient nodes via `disconnectOnEnded()`, pause loops via `subscribeVisibilityChange()`, anchor `linearRampToValueAtTime()` with `cancelScheduledValues(now)` + `setValueAtTime(param.value, now)`, gate **all** one-shot SFX, continuous `AudioParam` updates, and repeating timer ticks on `ctx.state === "running"`, keep unlock idempotent, and attach `.catch(() => {})` to `AudioContext.resume()` and `close()`.
- **ECS Simulation Safety**:
  - Guard against double-processing killed or inactive pooled entities (`entity.isKilled`, `!poolable.active`) and check boolean/numeric returns from damage/heal/inventory mutations before awarding score, spawning drops, or consuming pickups.
  - Clamp moving entities to arena bounds and cap transient visual entities (particles, debris, VFX).

## Testing & Verification Gate (Mandatory)

- **Unit Tests (Required for All Changes)**: Vitest runs `tests/**/*.test.ts` (shared/shell) and `src/**/*.test.ts` (game-colocated; single game: `yarn test src/games/<game-id>/`). Every feature, fix, or behavior change **must** add/update tests covering:
  - Shared input mapping, runtime polling, multi-controller channels, deadzones, rumble/host bridge, and edge detection.
  - Core game logic, ECS systems (test systems directly, not only isolated helpers), object pools, state transitions, collision/scoring math, and edge cases.
  - Launcher navigation, UI/audio/build-info helpers, debug bridge, and game registry validation.
  - Use `tests/helpers/canvasMock.ts` for headless Excalibur ECS tests; `yarn test:coverage` enforces `lines`/`statements`/`functions` ≥ 85%, `branches` ≥ 75%.
  - Name long simulation tests (thousands of simulated steps, over ~10s with coverage) `*.sim.test.ts`. Coverage makes them ~3× slower, so `yarn test:coverage` and CI run them in a separate pass without it; keep faster tests of the same code so its coverage holds.
- **Visual Regression E2E Tests (Mandatory After Unit Tests)**: Playwright specs in `e2e/` run locally on macOS at `1280×720` against a deterministic debug build in `dist-e2e/` (`VITE_ENABLE_DEBUG=true VITE_BUILD_HASH=e2e0000 VITE_BUILD_TIME=2026-01-01T12:00:00Z vite build --outDir dist-e2e` + `vite preview --outDir dist-e2e`, keeping `dist/` untouched; set `PLAYWRIGHT_PORT`, `PLAYWRIGHT_OUT_DIR`, `PLAYWRIGHT_OUTPUT_DIR`, and `PLAYWRIGHT_REPORT_DIR` to isolate concurrent E2E runs), asserting zero console/page/HTTP errors, interactive flows, and screenshot parity vs `e2e/__screenshots__/`.
  - Included in `yarn verify:all` (excluded from `yarn verify` so GitHub Actions CI/deploy stays fast and headless). Use `yarn verify:ci` for fast change-scoped verification during intermediate iterations, and `yarn perf:gate` (`scripts/perf/measureGate.ts`) for hardware-accelerated performance gate measurements.
  - Use `window.__GAME_DEBUG__` (`getScene()`, `getActive()`, `invoke()`, game actions) for deterministic waits/snapshots—never `waitForTimeout` (blocked by ESLint in `e2e/`) or hardcoded multi-card layout coordinates.
  - For new games or intentional visual changes, add/update the `e2e/` spec, regenerate golden baselines via `yarn test:e2e:update`, and visually inspect updated screenshots (alignment, text centering, rotation/aiming, overlay/cursor behavior).
- **Zero-Error Verification Loop**: Before finishing any change, **always** run `yarn verify:all` (or `yarn verify` then `yarn test:e2e`) and iterate until every gate passes cleanly—never finish with formatting drift, compile/lint errors, failing tests, or visual regressions:
  - Asset checks (`yarn assets:check`, `yarn assets3d:check`, `yarn audio:check`), Prettier (`yarn format:check`), strict TypeScript (`tsc --noEmit`), ESLint (`yarn lint`, `--max-warnings 0`), Knip unused checks (`yarn lint:unused`), unit tests + coverage (`yarn test:coverage`), production build (`vite build`), and Playwright visual regression E2E (`yarn test:e2e`, after unit tests and build succeed).
