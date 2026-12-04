# AGENTS.md

Guidelines and conventions for AI agents and contributors working on **Silly Little Xbox Games**.

## Project Goal

Build a modular collection of small, fun browser games that run full-screen in **Microsoft Edge on Xbox** and can be tested seamlessly on **PC**. The app deploys as a static web bundle (e.g., GitHub Pages or a personal site) with a controller-friendly launcher showing selectable game cards with preview images.

## Non-Negotiable Requirements

1. **Dual Input Support (Gamepad + Keyboard/Mouse)**
   - Every UI screen and every game **must** support:
     - **Xbox Gamepad** via the standard Web Gamepad API (`mapping === "standard"`).
     - **Keyboard & Mouse** for PC testing and desktop play.
   - Always route input through the shared input abstraction (`src/shared/input.ts`) using **game-agnostic controller-semantic actions** (`up`, `down`, `left`, `right`, `confirm`, `cancel`, `pause`, `actionPrimary`, `actionSecondary`, `triggerLeft`, `triggerRight`, `moveX`, `moveY`, `aimX`, `aimY`) rather than raw keycodes, button indices, or game-specific verbs.
   - Handle gamepad deadzones (typically `~0.15–0.2`) and edge-triggered button presses (`justPressed` vs `held`) cleanly.

2. **Xbox Edge & 10-Foot UI Compatibility**
   - Design layouts for 16:9 displays and full-screen Edge on Xbox.
   - Keep text, focus indicators, and HUD elements large and legible from couch distance.
   - Always show clear visual focus states when navigating with a gamepad or keyboard.
   - Provide a reliable way to pause and return to the launcher from any game.

3. **Static Distribution**
   - The production build must output purely static assets (`dist/`) with no required backend server.
   - Use relative asset paths (`base: "./"`) so deployments to subpaths like GitHub Pages work without broken assets.

## Architecture & Modularity

- **Unified Excalibur.js Engine (`src/main.ts`)**: Both the launcher and all 2D games run inside a single `excalibur` `Engine` (16:9 `1280×720` with `DisplayMode.FitScreen`), sharing rendering, input, and scene lifecycle.
- **Launcher (`src/launcher/`)**: Excalibur scenes (`SplashScene`, `LauncherScene`) that unlock audio and render the game registry (`src/games/registry.ts`) as selectable cards. Handles gamepad/keyboard/mouse navigation and switches scenes via `engine.goToScene(game.id)`.
- **Shared Core (`src/shared/`)**: Reusable, game-agnostic modules (enforced by ESLint `no-restricted-imports`):
  - `input.ts`: `ExcaliburInput` wrapping Excalibur's Gamepad + Keyboard + Mouse state into controller-semantic actions.
  - `types.ts`: Shared `GameModule` / `GameContext` contracts.
  - `ui.ts`: Shared 10-foot UI helpers (`createUiFont`, `createUiLabel`, `createUiButton` with centered labels and matched `pointerdown` → `pointerup`).
  - `xboxIcons.ts`: Shared Xbox controller button glyphs and inline hint renderer.
  - `audio.ts`: Lightweight `UiSoundPlayer` with idempotent audio unlocking.
  - `debug.ts` & `debugPanel.ts`: `DebugRegistry`, `GameDebugHandle`, and PC-only `~` `DebugPanel` (active in dev, when `VITE_ENABLE_DEBUG=true`, or with `?debug=1`; gated off in production builds).
- **Game Modules (`src/games/<game-id>/`)**:
  - Each game lives in its own isolated directory with its own Excalibur `Scene`(s), pure simulation logic, preview image, assets, and colocated unit tests (`*.test.ts`).
  - Games cannot import internals from other games or `src/launcher/` (enforced by ESLint `no-restricted-imports`).
  - Each game exports a standard `GameModule` interface (`id`, `title`, `description`, `previewImage`, `createScene(context)` returning `Scene | Promise<Scene>` for lazy code-splitting via dynamic `import()`).
  - Properly clean up custom listeners/timers, unregister debug handles, and reset state in Excalibur's `onDeactivate` lifecycle hook.

## Adding a New Game Checklist

1. Create `src/games/<game-id>/` with `index.ts` (exporting `GameModule`), `preview.svg` (or image asset), scene/simulation modules, and colocated `*.test.ts` unit tests.
2. Register the `GameModule` in `src/games/registry.ts`.
3. Register a `GameDebugHandle` via `context.debug?.register(...)` in `onActivate()` and unregister it via `context.debug?.unregister("<game-id>")` in `onDeactivate()`.
4. Use `src/shared/ui.ts` (`createUiButton`, `createUiLabel`) for overlays/buttons so text centering and matched `pointerdown` → `pointerup` are guaranteed.
5. Add unit tests covering core simulation/ECS systems and an E2E visual regression spec in `e2e/`, then run `yarn verify:all`.

## Coding Standards

- **Package Manager**: Use **Yarn 1 (Classic)** (`yarn install`, `yarn add`, `yarn dev`, `yarn test`, `yarn lint`, `yarn build`)—do not use `npm` or Yarn Berry (v2+/v4).
- **Toolchain (`mise`)**: Node and Yarn 1 versions are pinned in `.mise.toml`. In non-interactive shells where `mise` is not on `PATH`, run commands via `mise exec -- yarn <command>` (or `~/bin/mise exec -- yarn <command>`).
- **Formatting (Prettier)**: Format with `yarn format` and verify with `yarn format:check` (`.prettierrc.json`, `.editorconfig`, and `.gitattributes` enforce consistent style and LF line endings).
- **TypeScript**: Use strict TypeScript (`strict: true`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`). Avoid `any`; prefer explicit types and discriminated unions.
- **Modern Conventions**: Use ES modules, `const` by default, pure functions for game state/logic where practical, and clear separation between pure logic and Canvas/DOM rendering.
- **ESLint**: Keep ESLint (flat config with `strictTypeChecked` and module-boundary rules) clean with zero warnings or errors (`--max-warnings 0`).

## Excalibur.js, Lifecycle & Gameplay Guardrails

- **Label Centering & Buttons**: Excalibur `Label` defaults to `BaseAlign.Top`. Prefer `createUiButton()` / `createUiLabel()` from `src/shared/ui.ts`; when creating raw `Label`s inside buttons or overlays, always set `baseAlign: BaseAlign.Middle`, `textAlign: TextAlign.Center`, and `pos: vec(0, 0)`.
- **Rotated Multi-Part Graphics (`GraphicsGroup`)**: `GraphicsGroup` positions members by their **top-left corner** and defaults to `useAnchor: true`. For rotated entities, use `useAnchor: false` and offset members relative to `(0, 0)` (e.g., `-width / 2, -height / 2`) so the rotation pivot remains centered.
- **Custom `onPostDraw` Overlays**: Always assign explicit `graphics.localBounds` so Excalibur's `OffscreenSystem` does not cull custom-drawn overlays, and precompute constant `Color` values at module scope to avoid per-frame allocations. Because Excalibur's WebGL context queues `ctx.drawLine`/`ctx.drawCircle` `Vector` arguments by reference until end-of-frame `flush()`, never reuse a single mutable scratch `Vector` across multiple draw calls in the same frame—use distinct per-entity pre-allocated vertex pools instead.
- **Zero Per-Frame HUD Churn**: Hoist `Color` constants to module scope and cache previous HUD values so `.text`, `.width`, `.color`, and visibility are only mutated when underlying values actually change.
- **Input Coexistence & Scene Transitions**:
  - Keep runtime input polling and unit-tested mapping functions unified in a single code path so gamepad/keyboard mappings cannot drift.
  - Preserve the last gamepad aim direction when the right stick returns to neutral; only switch back to mouse aiming when the pointer actually moves.
  - Match `pointerdown` → `pointerup` on the same target (built into `createUiButton()`) to prevent cross-scene click bleed, and guard gameplay actions for one frame after unpausing or restarting so confirm/cancel keys never trigger stray actions.
- **Resource & Lifecycle Cleanup**:
  - In `onDeactivate()` / `dispose()`, unsubscribe Excalibur `Subscription`s (`sub.close()`), remove `window` listeners, stop/dispose `AudioContext`s, unregister debug handles, clear scene actors and camera strategies, reset system state, and restore `canvas.style.cursor`.
  - Keep audio unlocking idempotent (do not spawn nodes on every input event once running) and attach `.catch(() => {})` to `AudioContext.resume()` and `close()`.
- **ECS Simulation Safety**:
  - Guard against double-processing killed entities (`entity.isKilled`) and check boolean/numeric return values from damage, heal, and inventory mutations before awarding score, spawning drops, or consuming pickups.
  - Clamp moving entities within arena bounds and cap transient visual entities (e.g., particles, debris).

## Testing & Verification Gate (Mandatory)

- **Unit Tests Required for All Changes**: Vitest discovers tests in both `tests/**/*.test.ts` (shared/shell tests) and `src/**/*.test.ts` (game-colocated tests). Every new feature, bug fix, or behavioral change **must** include or update unit tests covering:
  - Shared input mapping, runtime polling, deadzone handling, and button edge detection.
  - Core game logic, ECS systems, state transitions, collision/scoring math, and edge cases (test ECS systems directly, not only isolated helper functions).
  - Launcher navigation, UI/audio helpers, debug bridge, and game registry validation.
  - Use `tests/helpers/canvasMock.ts` for headless Excalibur ECS tests, and `yarn test:coverage` to inspect coverage gaps.
- **Visual Regression E2E Tests (Mandatory After Unit Tests)**: Playwright visual regression tests in `e2e/` run locally on macOS against a fresh debug-enabled build (`VITE_ENABLE_DEBUG=true vite build` + `vite preview`) at `1280×720`, asserting zero console/page/HTTP errors, interactive flows, and screenshot parity against golden baselines in `e2e/__screenshots__/`.
  - **Visual regression E2E tests (`yarn test:e2e`) must always pass after unit tests pass** (and are included in `yarn verify:all`; `yarn verify` excludes E2E so GitHub Actions CI/deploy stays fast and headless).
  - Use `window.__GAME_DEBUG__` (including `getScene()`, `getActive()`, `invoke()`, and game actions) in `e2e/` specs for deterministic waits and reproducible snapshots—avoid `waitForTimeout` sleeps and hardcoded multi-card layout coordinates.
  - When adding a new game or making intentional UI/visual changes, add or update the corresponding `e2e/` spec, regenerate golden baselines with `yarn test:e2e:update`, and visually inspect the updated screenshots for alignment, text centering, rotation/aiming, and overlay/cursor behavior.
- **Zero-Error Verification Loop**: Before finishing any change, **always** run formatting, strict TypeScript compilation, linting, unit tests, the production build, and visual regression E2E tests (`yarn verify:all`, or `yarn verify` followed by `yarn test:e2e`).
  - Prettier formatting (`yarn format:check`) **must** pass.
  - Strict TypeScript compilation (`tsc --noEmit` with `strict: true`) **must** succeed with zero errors.
  - ESLint (`yarn lint`) **must** pass with zero errors and zero warnings (`--max-warnings 0`).
  - Unused export/file/dependency detection (`yarn lint:unused` via Knip) **must** pass cleanly.
  - All unit tests and coverage thresholds (`yarn test:coverage`) **must** pass.
  - The production build (`vite build`) **must** succeed.
  - All Playwright visual regression E2E tests (`yarn test:e2e`) **must** pass after unit tests and build succeed.
  - If any check fails, **iterate and fix the issues** until the entire verification gate passes cleanly—never finish a task with formatting drift, compilation errors, failing tests, lint errors, or visual regressions.
