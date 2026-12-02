# AGENTS.md

Guidelines and conventions for AI agents and contributors working on **Silly Little Xbox Games**.

## Project Goal

Build a modular collection of small, fun browser games that run full-screen in **Microsoft Edge on Xbox** and can be tested seamlessly on **PC**. The app deploys as a static web bundle (e.g., GitHub Pages or a personal site) with a controller-friendly launcher showing selectable game cards with preview images.

## Non-Negotiable Requirements

1. **Dual Input Support (Gamepad + Keyboard/Mouse)**
   - Every UI screen and every game **must** support:
     - **Xbox Gamepad** via the standard Web Gamepad API (`mapping === "standard"`).
     - **Keyboard & Mouse** for PC testing and desktop play.
   - Always route input through a shared input abstraction so games react to semantic actions (e.g. `confirm`, `cancel`, `moveX`, `moveY`, `actionPrimary`) rather than raw keycodes or button indices.
   - Handle gamepad deadzones (typically `~0.15–0.2`) and edge-triggered button presses (`justPressed` vs `held`) cleanly.

2. **Xbox Edge & 10-Foot UI Compatibility**
   - Design layouts for 16:9 displays and full-screen Edge on Xbox.
   - Keep text, focus indicators, and HUD elements large and legible from couch distance.
   - Always show clear visual focus states when navigating with a gamepad or keyboard.
   - Provide a reliable way to pause and return to the launcher from any game.

3. **Static Distribution**
   - The production build must output purely static assets (`dist/`) with no required backend server.
   - Use relative asset paths (or configurable base path) so deployments to subpaths like GitHub Pages work without broken assets.

## Architecture & Modularity

- **Unified Excalibur.js Engine (`src/main.ts`)**: Both the launcher and all 2D games run inside a single `excalibur` `Engine` (16:9 `1280×720` with `DisplayMode.FitScreen`), sharing rendering, input, and scene lifecycle.
- **Launcher (`src/launcher/`)**: An Excalibur `Scene` (`LauncherScene`) that renders the game registry as selectable cards (title, description, preview image). Handles gamepad/keyboard/mouse navigation and switches to the selected game scene via `engine.goToScene(game.id)`.
- **Shared Core (`src/shared/`)**: Reusable, game-agnostic modules:
  - Input manager (`ExcaliburInput` wrapping Excalibur's Gamepad + Keyboard state into semantic actions)
  - Shared `GameModule` / `GameContext` contracts
  - Lightweight audio / gameplay helpers
- **Game Modules (`src/games/<game-id>/`)**:
  - Each game lives in its own isolated directory with its own Excalibur `Scene`(s), pure simulation logic, preview image, assets, and unit tests.
  - Games should not import internals from other games.
  - Each game exports a standard `GameModule` interface (`id`, `title`, `description`, `previewImage`, `createScene(context)`).
  - Properly clean up custom listeners/timers in Excalibur's `onDeactivate` lifecycle hook.

## Coding Standards

- **Package Manager**: Use **Yarn 1 (Classic)** (`yarn install`, `yarn add`, `yarn dev`, `yarn test`, `yarn lint`, `yarn build`)—do not use `npm` or Yarn Berry (v2+/v4).
- **Local Toolchain (`mise`)**: Node and Yarn are managed via `mise` at `~/bin/mise`. When running commands in non-interactive shells, invoke them via `~/bin/mise exec -- yarn <command>` (e.g., `~/bin/mise exec -- yarn install`, `~/bin/mise exec -- yarn test`).
- **TypeScript**: Use the latest TypeScript with `strict: true` and strict compiler flags (`noUncheckedIndexedAccess`, `noImplicitOverride`, etc.). Avoid `any`; prefer explicit types and discriminated unions.
- **Modern Conventions**: Use ES modules, `const` by default, pure functions for game state/logic where practical, and clear separation between pure logic (easy to unit test) and DOM/Canvas rendering.
- **ESLint**: Keep ESLint (flat config) clean with zero warnings or errors.
- **Formatting**: Use LF line endings (`.gitattributes` enforces `eol=lf`).

## Excalibur.js, Lifecycle & Gameplay Guardrails

- **Label Centering**: Excalibur `Label` defaults to `BaseAlign.Top`. When centering text inside buttons or overlays, always set `baseAlign: BaseAlign.Middle`, `textAlign: TextAlign.Center`, and `pos: vec(0, 0)`.
- **Rotated Multi-Part Graphics (`GraphicsGroup`)**: `GraphicsGroup` positions members by their **top-left corner** and defaults to `useAnchor: true`. For rotated entities (e.g., player/enemy bodies with directional indicators), use `useAnchor: false` and offset members relative to `(0, 0)` (e.g., `-width / 2, -height / 2`) so the rotation pivot remains centered.
- **Custom `onPostDraw` Overlays**: Always assign explicit `graphics.localBounds` (e.g., full arena dimensions) so Excalibur's `OffscreenSystem` does not cull custom-drawn overlays.
- **Zero Per-Frame HUD Churn**: Hoist `Color` constants to module scope and cache previous HUD values so `.text`, `.width`, `.color`, and visibility are only mutated when underlying values actually change.
- **Input Coexistence & Scene Transitions**:
  - Keep runtime input polling and unit-tested mapping functions unified in a single code path so gamepad/keyboard mappings cannot drift.
  - Preserve the last gamepad aim direction when the right stick returns to neutral; only switch back to mouse aiming when the pointer actually moves.
  - Match `pointerdown` → `pointerup` on the same target to prevent cross-scene click bleed, and guard gameplay combat actions for one frame after unpausing or restarting so confirm/cancel keys never trigger stray shots or grenades.
- **Resource & Lifecycle Cleanup**:
  - In `onDeactivate()` / `dispose()`, unsubscribe Excalibur `Subscription`s (`sub.close()`), remove `window` listeners, stop/dispose `AudioContext`s, clear scene actors and camera strategies, and restore `canvas.style.cursor`.
  - Keep audio unlocking idempotent (do not spawn nodes on every input event once running) and attach `.catch(() => {})` to `AudioContext.resume()` and `close()`.
- **ECS Simulation Safety**:
  - Guard against double-processing killed entities (`entity.isKilled`) and check boolean/numeric return values from `applyDamage`, `heal`, and inventory mutations before awarding score, spawning drops, or consuming pickups.
  - Clamp moving entities (including strafing enemies) within arena bounds and cap transient visual entities (shell casings, hit particles).

## Testing & Verification Gate (Mandatory)

- **Unit Tests Required for All Changes**: Every new feature, bug fix, or behavioral change **must** include or update unit tests (Vitest) covering:
  - Shared input mapping, deadzone handling, and button edge detection.
  - Core game logic, ECS systems, state transitions, collision/scoring math, and edge cases (test ECS systems directly, not only isolated helper functions).
  - Launcher navigation, audio/UI helpers, and game registry validation.
- Keep game simulation logic decoupled from DOM/Canvas APIs so it can be tested headlessly and fast.
- **Visual Regression E2E Tests (Mandatory After Unit Tests)**: Playwright visual regression tests in `e2e/` run locally against the built app (`vite preview`) at `1280×720`, asserting zero console/page/HTTP errors, interactive flows, and screenshot parity against golden baselines in `e2e/__screenshots__/`.
  - **Visual regression E2E tests (`~/bin/mise exec -- yarn test:e2e`) must always pass after unit tests pass** (and are included in `yarn verify:all`; `yarn verify` excludes E2E so GitHub Actions deploys stay fast and headless).
  - Use `window.__GAME_DEBUG__` (or the PC-only `~` debug panel) in `e2e/` specs to freeze the simulation without opening Pause, spawn specific enemies, adjust HP/grenades/recoil, or jump waves for deterministic snapshots.
  - When adding a new game or making intentional UI/visual changes, add or update the corresponding `e2e/` spec, regenerate golden baselines with `~/bin/mise exec -- yarn test:e2e:update`, and visually inspect the updated screenshots for alignment, text centering, rotation/aiming, and overlay/cursor behavior.
- **Zero-Error Verification Loop**: Before finishing any change, **always** run strict TypeScript compilation, linting, unit tests, the production build, and visual regression E2E tests (`~/bin/mise exec -- yarn verify:all`, or `yarn verify` followed by `yarn test:e2e`).
  - **Strict TypeScript compilation (`tsc --noEmit` with `strict: true`) must succeed with zero errors** in order for any change to be accepted.
  - All unit tests **must** pass.
  - ESLint **must** pass with zero errors and zero warnings (`--max-warnings 0`).
  - The production build (`vite build`) **must** succeed.
  - All Playwright visual regression E2E tests (`yarn test:e2e`) **must** pass after unit tests and build succeed.
  - If any type-check, test, lint, build, or visual regression check fails, **iterate and fix the issues** until the entire verification gate passes cleanly—never finish a task with compilation errors, failing tests, lint errors, or visual regressions.
