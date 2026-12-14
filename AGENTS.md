# AGENTS.md

Guidelines and conventions for AI agents and contributors working on **Silly Little Xbox Games**.

## Project Goal

Build a modular collection of small, fun browser games that run on **Xbox via the UWP WebView2 host app (`xbox-uwp/`)** as well as desktop/console browsers for seamless **PC** testing. The web app deploys as a static bundle (e.g., GitHub Pages or a personal site) with a controller-friendly launcher showing selectable game cards with preview images.

## Non-Negotiable Requirements

1. **Dual Input Support (Gamepad + Keyboard/Mouse)**
   - Every UI screen and every game **must** support:
     - **Xbox Gamepad** via the standard Web Gamepad API (`mapping === "standard"`) and the Xbox UWP native `Windows.Gaming.Input` bridge (`src/shared/hostBridge.ts`, up to 4 controllers with dual-motor `rumble()`).
     - **Keyboard & Mouse** for PC testing and desktop play.
   - Always route input through the shared input abstraction (`src/shared/input.ts`) using **game-agnostic controller-semantic actions** (`up`, `down`, `left`, `right`, `dpadUp`, `dpadDown`, `dpadLeft`, `dpadRight`, `confirm`, `cancel`, `pause`, `actionPrimary`, `actionSecondary`, `actionTertiary`, `bumperLeft`, `bumperRight`, `triggerLeft`, `triggerRight`, `moveX`, `moveY`, `aimX`, `aimY`) rather than raw keycodes, button indices, or game-specific verbs. Direct `navigator.getGamepads`, `input.keyboard`, and `input.gamepads` usage inside `src/games/` and `src/launcher/` is blocked by ESLint `no-restricted-properties`.
   - Handle gamepad deadzones (typically `~0.15–0.2`) and edge-triggered button presses (`justPressed` vs `held`) cleanly, and use per-device channels (`getChannelSnapshot`, `getConnectedGamepadIndices`, `getLastActiveBinding`) when supporting local co-op.

2. **Xbox TV & 10-Foot UI Compatibility**
   - Design layouts for 16:9 HD/4K TV displays (logical `1280×720` with dynamic HiDPI scaling up to `2×`) and full-screen play on Xbox via UWP WebView2 or browser.
   - Keep text, focus indicators, procedural graphics, and HUD elements large and legible from couch distance.
   - Always show clear visual focus states when navigating with a gamepad or keyboard.
   - Provide a reliable way to pause and return to the launcher from any game.

3. **Static Distribution**
   - The production build must output purely static assets (`dist/`) with no required backend server.
   - Use relative asset paths (`base: "./"`) so deployments to subpaths like GitHub Pages work without broken assets.

## Architecture & Modularity

- **Multi-Runtime Shell (`src/main.ts`, `src/shared/runtimeShell.ts`)**: The launcher (`SplashScene` / `LauncherScene`) and all 2D games run inside a single `excalibur` `Engine` (logical 16:9 `1280×720` with `DisplayMode.FitScreen`, dynamic HiDPI `pixelRatio` via `computeRenderPixelRatio()` updated on `resize`, `physics: false`, and `garbageCollection.textureCollectInterval`), preloaded with `XboxLoader`. 3D games run on **Babylon.js (`@babylonjs/core`)** via `GameRuntimeShell` + `src/shared/babylonHost.ts`: launching a 3D game suspends Excalibur's clock/input and hides its canvas while mounting a dedicated 16:9 WebGL2 `<canvas>` inside `#custom-game-host`, and `returnToLauncher()` disposes the Babylon scene/engine/WebGL context before cleanly resuming Excalibur.
- **Launcher (`src/launcher/`)**: Custom `XboxLoader`, `SplashScene`, and `LauncherScene` (plus `brandArt.ts` and `navigation.ts`) that unlock audio, render the game registry (`src/games/registry.ts`) as selectable cards, display web/UWP build stamps, handle gamepad/keyboard/mouse navigation, and lazily load & launch either 2D Excalibur scenes or 3D Babylon.js modules via `GameRuntimeShell`.
- **Shared Core (`src/shared/`)**: Reusable, game-agnostic modules (enforced by ESLint `no-restricted-imports`):
  - `input.ts`: Engine-agnostic `SharedInput` combining `window` keyboard/mouse listeners, standard Web Gamepad API (`navigator.getGamepads()`), and the Xbox UWP native gamepad bridge into zero-allocation double-buffered controller-semantic actions, per-device channels (up to 4 gamepads), and dual-motor `rumble()`. Shared seamlessly by both Excalibur 2D and Babylon.js 3D runtimes.
  - `runtimeShell.ts`: `GameRuntimeShell` coordinating lazy 2D Excalibur scene launches and 3D Babylon.js runtime mounts/teardowns (Excalibur suspension/resumption, stale async mount protection, and `returnToLauncher()`).
  - `babylonHost.ts`: Tree-shakeable Babylon.js 3D lifecycle host (`mountBabylonGame`, `computeFittedViewport`) providing fitted 16:9 HiDPI canvas sizing, `SharedInput` polling per render frame, clamped delta time, `resize` handling, injectable `NullEngine` for headless Vitest testing, and strict scene/engine/`WEBGL_lose_context` disposal. Only imported by 3D games so `@babylonjs/core` stays code-split out of the launcher bundle.
  - `hostBridge.ts`: Xbox UWP WebView2 (`chrome.webview`) bridge for native `Windows.Gaming.Input` gamepad state, rumble forwarding, `host-ready` handshake, and `HostBuildInfo`.
  - `types.ts`: Shared `GameModule` discriminated union (`ExcaliburGameModule | CustomGameModule`), `GameRuntimeHandle`, `GameContext`, and `CustomGameContext` (`pollInput`) contracts.
  - `ui.ts`: Shared 10-foot UI & HiDPI helpers (`createCrispCanvas`, `computeRenderPixelRatio`, `traceRoundedRect`, `bindPointerClick` with primary-button filtering and `dispose()`, `getCachedUiFont`/`clearCachedUiFonts`, `createUiLabel`, `createUiButton` with centered labels and matched `pointerdown` → `pointerup`).
  - `pauseGuide.ts`: Shared data-driven `516×388` `@2x` Pause guide card renderers (`createPauseControlsCardCanvas`, `createPauseTipsCardCanvas`) for 2D games.
  - `poolable.ts` & `vecPool.ts`: Shared Excalibur entity pooling guards & motion freeze helpers (`PoolableComponent`, `isLiveActor`, `isLiveLabel`, `releaseEntity`, `freezeActors`, `unfreezeActors`) and growable `VecPool` for deferred WebGL `onPostDraw` flush safety.
  - `storage.ts`: Safe `localStorage` JSON persistence helpers (`StorageLike`, `getSafeStorage`, `readStorageJson`, `writeStorageJson`, `sanitizeMinInt`).
  - `spriteAssets.ts`: Shared `ManagedSpriteSheet` & `CompiledSpriteAsset` runtime loader (`ImageFiltering.Blended`, HiDPI logical scaling, deterministic animation frame selection) for assets compiled by `yarn assets:build`.
  - `modelAssets.ts`: Shared `ManagedModelAsset` & `CompiledModelAsset` runtime loader (`@babylonjs/loaders/glTF/2.0/glTFLoader`, cached `AssetContainer` instancing, `maxSimultaneousLights` capping, clean disposal) for 3D `.glb` models compiled by `yarn assets3d:build`. Only imported by 3D games so `@babylonjs/loaders` stays code-split out of the launcher bundle.
  - `xboxIcons.ts` & `assets/xbox-icons/`: Shared flat Xbox controller button SVG assets (`src/shared/assets/xbox-icons/*.svg`) plus unified DOM (`createXboxGlyphElement`, `appendInlineHintElements`) and Canvas 2D (`drawXboxGlyph`, `drawInlineHintLine`) renderers for consistent flat icons across all 2D, 3D, and launcher screens.
  - `audio.ts`: Lightweight `UiSoundPlayer` with idempotent audio unlocking and shared `getAudioContext()` accessor, plus composable Web Audio helpers (`acquireAudioContext`, `disconnectOnEnded`, `subscribeVisibilityChange`).
  - `buildInfo.ts`: Web and optional UWP host build hash/timestamp stamp formatting backed by Vite `define` globals.
  - `debug.ts` & `debugPanel.ts`: `DebugRegistry`, `GameDebugHandle`, and PC-only `~` `DebugPanel` (active in dev, when `VITE_ENABLE_DEBUG=true`, or with `?debug=1`; gated off by default in production builds unless `?debug=1` is passed).
- **Game Modules (`src/games/<game-id>/`)**:
  - Each game lives in its own isolated directory with its own Excalibur `Scene`(s) or Babylon.js 3D setup, pure simulation logic, preview image, assets, and colocated unit tests (`*.test.ts`).
  - Games cannot import internals from other games, `src/launcher/`, or `src/games/registry.ts` (enforced by ESLint `no-restricted-imports`).
  - For **2D Excalibur games**, `index.ts` exports `create<Game>Scene(context: GameContext): Scene` and `src/games/registry.ts` uses lazy `async createScene(context)`. For **3D Babylon.js games**, `index.ts` exports `mount<Game>(container: HTMLElement, context: CustomGameContext): GameRuntimeHandle` (using `mountBabylonGame` from `src/shared/babylonHost.ts` and tree-shakeable `@babylonjs/core/...` subpath imports), and `src/games/registry.ts` registers `runtime: "babylon"` with lazy `async mount(container, context)`.
  - Properly clean up custom listeners/timers, unregister debug handles, and reset state in Excalibur's `onDeactivate` or Babylon's `onDispose` lifecycle hook.
- **Xbox UWP Host (`xbox-uwp/`)**: Lightweight C# UWP (WinUI 2 + WebView2) wrapper around the live GitHub Pages deployment, handling edge-to-edge TV bounds, native `Windows.Gaming.Input` + rumble (`NativeGamepadBridge.cs`), and Private Audience `.msixupload` packaging via `.github/workflows/build-xbox-uwp.yml` (excluded from ESLint).

## Adding a New Game Checklist

1. Create `src/games/<game-id>/` with `index.ts` (exporting `create<Game>Scene(context)` for 2D Excalibur games, or `mount<Game>(container, context)` via `mountBabylonGame` for 3D Babylon.js games), `README.md`, `preview.svg` (or image asset), scene/simulation modules, and colocated `*.test.ts` unit tests.
2. Register the `GameModule` entry in `src/games/registry.ts` with metadata, `previewImage`, and lazy dynamic `import()` (`createScene` for 2D or `runtime: "babylon"` + `mount` for 3D), and add the game to the root `README.md` Games list.
3. Register a `GameDebugHandle` via `context.debug?.register(...)` on activation/mount and unregister it via `context.debug?.unregister("<game-id>")` on deactivation/dispose.
4. For 2D games, use `src/shared/ui.ts` (`createUiButton`, `createUiLabel`, `bindPointerClick`, `createCrispCanvas`) for overlays, buttons, and procedural graphics. For 3D Babylon.js games, use tree-shakeable `@babylonjs/core/...` subpath imports, disable Babylon's default camera inputs so all input flows through `src/shared/input.ts`, and test scenes headlessly with `@babylonjs/core/Engines/nullEngine`.
5. If the game adds a Web Worker, register its entry path in `knip.json` (workers matching `src/**/*.worker.ts` are automatically excluded from Vitest coverage).
6. Add unit tests covering core simulation/ECS systems and an E2E visual regression spec in `e2e/`, then run `yarn verify:all`.

## Coding Standards

- **Package Manager**: Use **Yarn 1 (Classic)** (`yarn install`, `yarn add`, `yarn dev`, `yarn test`, `yarn lint`, `yarn build`)—do not use `npm` or Yarn Berry (v2+/v4).
- **Toolchain (`mise`)**: Node and Yarn 1 versions are pinned in `.mise.toml`. In non-interactive shells where `mise` is not on `PATH`, run commands via `mise exec -- yarn <command>` (or `~/bin/mise exec -- yarn <command>`).
- **Formatting (Prettier)**: Format with `yarn format` and verify with `yarn format:check` (`.prettierrc.json`, `.editorconfig`, and `.gitattributes` enforce consistent style and LF line endings).
- **TypeScript**: Use strict TypeScript (`strict: true`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedSideEffectImports`, `allowImportingTsExtensions`). Use explicit `.ts` extensions on relative TypeScript imports. Avoid `any`; prefer explicit types and discriminated unions.
- **Modern Conventions**: Use ES modules, `const` by default, pure functions for game state/logic where practical, and clear separation between pure logic and Canvas/DOM rendering.
- **ESLint**: Keep ESLint (`eslint.config.js` flat config with `strictTypeChecked`, module-boundary `no-restricted-imports`, and `no-restricted-properties` for input routing and E2E waits) clean with zero warnings or errors (`--max-warnings 0`).

## Engine, Lifecycle & Gameplay Guardrails

- **Label Centering & Buttons**: Excalibur `Label` defaults to `BaseAlign.Top`. Prefer `createUiButton()` / `createUiLabel()` from `src/shared/ui.ts`; when creating raw `Label`s inside buttons or overlays, always set `baseAlign: BaseAlign.Middle`, `textAlign: TextAlign.Center`, and `pos: vec(0, 0)`.
- **2D Raster Assets & Sprite Sheets (Workspace Skill Required)**:
  - Whenever generating, editing, importing, packing, or animating 2D raster sprites, sprite sheets, backgrounds, or raster card previews for any game, **always read and follow the `.agents/skills/2d-game-assets/SKILL.md` workspace skill**.
  - Place raw source frames and a declarative `manifest.json` under `assets-src/<game-id>/`, compile them deterministically via `yarn assets:build` into `src/games/<game-id>/assets/` (plus typed `assets.generated.ts`), visually inspect the generated `.preview/<id>.contact.png`, and load them at runtime via `src/shared/spriteAssets.ts`.
  - Never commit untracked raw raster images directly inside `src/games/<game-id>/assets/`—`yarn assets:check` rejects any raster asset not backed by a manifest or out of sync with `assets-src/`.
- **3D Models & Headless Blender Pipeline (Workspace Skill Required)**:
  - Whenever creating, editing, importing, optimizing, or previewing 3D `.glb` models for any Babylon.js game, **always read and follow the `.agents/skills/3d-game-assets/SKILL.md` workspace skill**.
  - Place procedural Blender Python scripts (`.py`), `.blend` files, or raw `.glb`/`.gltf` sources plus a declarative `models.json` under `assets-src/<game-id>/`, compile them via `yarn assets3d:build` into `src/games/<game-id>/assets/` (plus typed `models.generated.ts`), visually inspect the generated 4-angle `.preview/<id>.model.contact.png`, and load them at runtime via `src/shared/modelAssets.ts`.
  - Never commit untracked `.glb`/`.gltf` files directly inside `src/games/<game-id>/assets/`—`yarn assets3d:check` (pure Node, CI-safe without Blender) validates `.glb` structure, triangle/material/byte/animation budgets, and `models.generated.ts` source-hash freshness.
- **HiDPI & Crisp Procedural Graphics**: Use `createCrispCanvas()` (supersampled `quality: 2` + `ImageFiltering.Blended`) for procedural `Canvas` UI/sprites and `ImageFiltering.Blended` for `ImageSource` assets so art and text remain sharp across 1080p, 1440p, Retina, and 4K TV displays.
- **Rotated Multi-Part Graphics (`GraphicsGroup`)**: `GraphicsGroup` positions members by their **top-left corner** and defaults to `useAnchor: true`. For rotated entities, use `useAnchor: false` and offset members relative to `(0, 0)` (e.g., `-width / 2, -height / 2`) so the rotation pivot remains centered.
- **Custom `onPostDraw` Overlays**: Always assign explicit `graphics.localBounds` so Excalibur's `OffscreenSystem` does not cull custom-drawn overlays, hoist `ctx.save()`/`ctx.restore()` outside per-slot particle/overlay loops (each `save()` clones a `Color` and `AffineMatrix`), and precompute constant `Color` values at module scope to avoid per-frame allocations. Because Excalibur's WebGL context queues `ctx.drawLine`/`ctx.drawCircle` `Vector` arguments by reference until end-of-frame `flush()`, never reuse a single mutable scratch `Vector` across multiple draw calls in the same frame—use distinct per-entity pre-allocated vertex pools instead.
- **GC Stuttering, Object Pooling & Particle Batching**: For high-frequency combat/traffic entities (projectiles, enemies, hazards, VFX, floating text), use pre-warmed entity object pools (`entityPools.ts` + `PoolableComponent`, parking inactive actors offscreen with `graphics.isVisible = false`) and fixed-capacity `ParticleBatch` entities instead of steady-state `new Actor()` / `.kill()` churn. Avoid calling `actor.graphics.use(...)` unconditionally every frame (which triggers `recalculateBounds()` and `GraphicsGroup.localBounds` allocations)—cache the active graphic name and only call `.use()` on state transitions.
- **Zero Per-Frame HUD Churn**: Hoist `Color` constants to module scope and cache primitive HUD values so `.text`, `.color`, and visibility are only mutated when underlying values actually change. Never mutate Excalibur `Rectangle.width` or `.color` continuously (assigning `.width` resizes the backing `<canvas>` and forces a WebGL `texImage2D` upload; `Raster.set color` unconditionally dirties and allocates a `Proxy`)—keep solid fill bars at fixed full width and scale their left-anchored `Actor` (`scale.setTo(ratio, 1)`), guarding `.color` updates behind cached color-tier indices.
- **Input Coexistence, Multi-Controller & Scene Transitions**:
  - Keep runtime input polling and unit-tested mapping functions unified in a single code path so gamepad/keyboard mappings cannot drift.
  - When hosted inside the Xbox UWP WebView2 app, `hostBridge` native gamepads take exclusive precedence over the standard Web Gamepad API (`navigator.getGamepads()`) so Chromium XInput and WinRT `Windows.Gaming.Input` indices never cross-wire.
  - Preserve the last gamepad aim direction when the right stick returns to neutral; only switch back to mouse aiming when the pointer actually moves.
  - Match `pointerdown` → `pointerup` on the same target (built into `createUiButton()` and `bindPointerClick()`) to prevent cross-scene click bleed, ignore non-primary mouse buttons for UI clicks, and guard gameplay actions for one frame after unpausing or restarting so confirm/cancel keys never trigger stray actions.
- **3D Babylon.js Guardrails**:
  - Size Babylon canvases to native viewport resolution (`dpr` clamped by `maxPixelRatio`, handled by `mountBabylonGame()`); never multiply already-fitted CSS dimensions by Excalibur's `computeRenderPixelRatio()` `fitScale`. `preserveDrawingBuffer` defaults to `false` in production (enabled automatically in dev / `VITE_ENABLE_DEBUG=true` for screenshots).
  - Respect Babylon `StandardMaterial.maxSimultaneousLights` (defaults to `4`; enabled lights with `intensity = 0` still consume slots and fragment-shader work—set `maxSimultaneousLights` explicitly, toggle `.setEnabled(false)` for unused lights, set `disableLighting = true` on pure emissive materials, and cap distant static props to minimal lights).
  - Use `ThinInstance` or prototype `createInstance()` for repeated 3D meshes, unindexed frozen static meshes (`isUnIndexed = true`, `updatable = false`, `freezeWorldMatrix()`) for flat-shaded procedural terrain chunks, and a monotonic `worldRevision` counter to flush cached dynamic meshes/debris across reset and save-load. Avoid CSS `backdrop-filter: blur(...)` on always-visible HUD panels over live 60 FPS WebGL2 canvases.
  - For first-person pointer-lock games, latch mouse-click gameplay actions on the click that acquires pointer lock until button release (`!input.held.triggerRight`) rather than a fixed frame counter, handle `document` `pointerlockchange` (cleaned up on dispose) so `Esc` unlock pauses cleanly, and use `input.setMouseRightAsTriggerLeft(false)` (restored on dispose) if right-mouse drag drives camera look.
- **Resource & Lifecycle Cleanup**:
  - In `onDeactivate()` / `dispose()`, unsubscribe Excalibur `Subscription`s (`sub.close()` / `handle.dispose()`), remove `window`/`document` listeners, stop audio loops/timers and terminate idle Web Workers, unregister debug handles, call `this.clear(false)` (synchronous removal) when clearing a scene—or detach cached procedural graphics (`actor.graphics.remove("default")` on non-`Label` actors only, since `Label` stores its internal `Text` graphic under `"default"`) and Pause guide cards (`releasePauseCards()`) before clearing module canvas caches—clear ECS system scratch arrays/pools (`clearScratch()`), clear camera strategies, reset system state (preserving `isDebugPanelPaused` across Debug Panel "Reset Run" and clearing it on `onDeactivate()`), and restore `canvas.style.cursor`.
  - Reuse the shared unlocked `AudioContext` from `context.getAudioContext?.()` when available—never `.close()` a shared `AudioContext` (only close a fallback context owned by the game; disconnect idle game master buses on `onDeactivate()` so shared-context DSP graphs don't idle on the audio thread). Disconnect transient Web Audio nodes via `disconnectOnEnded()`, pause looping audio via `subscribeVisibilityChange()`, anchor `linearRampToValueAtTime()` calls with `cancelScheduledValues(now)` + `setValueAtTime(param.value, now)`, gate **all** one-shot SFX, continuous `AudioParam` updates, and repeating timer ticks on `ctx.state === "running"`, keep audio unlocking idempotent, and attach `.catch(() => {})` to `AudioContext.resume()` and `close()`.
- **ECS Simulation Safety**:
  - Guard against double-processing killed or inactive pooled entities (`entity.isKilled` and `!poolable.active`) and check boolean/numeric return values from damage, heal, and inventory mutations before awarding score, spawning drops, or consuming pickups.
  - Clamp moving entities within arena bounds and cap transient visual entities (e.g., particles, debris, VFX).

## Testing & Verification Gate (Mandatory)

- **Unit Tests Required for All Changes**: Vitest discovers tests in both `tests/**/*.test.ts` (shared/shell tests) and `src/**/*.test.ts` (game-colocated tests). Individual game suites can be run independently with `yarn test src/games/<game-id>/`. Every new feature, bug fix, or behavioral change **must** include or update unit tests covering:
  - Shared input mapping, runtime polling, multi-controller channels, deadzone handling, rumble/host bridge, and button edge detection.
  - Core game logic, ECS systems, object pools, state transitions, collision/scoring math, and edge cases (test ECS systems directly, not only isolated helper functions).
  - Launcher navigation, UI/audio/build-info helpers, debug bridge, and game registry validation.
  - Use `tests/helpers/canvasMock.ts` for headless Excalibur ECS tests, and `yarn test:coverage` to verify thresholds (`lines`/`statements`/`functions` ≥ 85%, `branches` ≥ 75%) and inspect coverage gaps.
- **Visual Regression E2E Tests (Mandatory After Unit Tests)**: Playwright visual regression tests in `e2e/` run locally on macOS against a fresh deterministic debug-enabled build in `dist-e2e/` (`VITE_ENABLE_DEBUG=true VITE_BUILD_HASH=e2e0000 VITE_BUILD_TIME=2026-01-01T12:00:00Z vite build --outDir dist-e2e` + `vite preview --outDir dist-e2e`, with optional `PLAYWRIGHT_PORT`, keeping production `dist/` untouched) at `1280×720`, asserting zero console/page/HTTP errors, interactive flows, and screenshot parity against golden baselines in `e2e/__screenshots__/`.
  - **Visual regression E2E tests (`yarn test:e2e`) must always pass after unit tests pass** (and are included in `yarn verify:all`; `yarn verify` excludes E2E so GitHub Actions CI/deploy stays fast and headless).
  - Use `window.__GAME_DEBUG__` (including `getScene()`, `getActive()`, `invoke()`, and game actions) in `e2e/` specs for deterministic waits and reproducible snapshots—avoid `waitForTimeout` sleeps (blocked by ESLint in `e2e/`) and hardcoded multi-card layout coordinates.
  - When adding a new game or making intentional UI/visual changes, add or update the corresponding `e2e/` spec, regenerate golden baselines with `yarn test:e2e:update`, and visually inspect the updated screenshots for alignment, text centering, rotation/aiming, and overlay/cursor behavior.
- **Zero-Error Verification Loop**: Before finishing any change, **always** run asset pipeline checks, formatting, strict TypeScript compilation, linting, unit tests, the production build, and visual regression E2E tests (`yarn verify:all`, or `yarn verify` followed by `yarn test:e2e`).
  - Asset pipeline verification (`yarn assets:check` and `yarn assets3d:check`) **must** pass (all `assets-src/*/manifest.json` and `models.json` entries valid, compiled outputs in sync, quality/poly/byte budgets clean, and zero untracked raster or `.glb`/`.gltf` files in `src/games/*/assets/`).
  - Prettier formatting (`yarn format:check`) **must** pass.
  - Strict TypeScript compilation (`tsc --noEmit` with `strict: true`) **must** succeed with zero errors.
  - ESLint (`yarn lint`) **must** pass with zero errors and zero warnings (`--max-warnings 0`).
  - Unused export/file/dependency detection (`yarn lint:unused` via Knip) **must** pass cleanly.
  - All unit tests and coverage thresholds (`yarn test:coverage`) **must** pass.
  - The production build (`vite build`) **must** succeed.
  - All Playwright visual regression E2E tests (`yarn test:e2e`) **must** pass after unit tests and build succeed.
  - If any check fails, **iterate and fix the issues** until the entire verification gate passes cleanly—never finish a task with formatting drift, compilation errors, failing tests, lint errors, or visual regressions.
