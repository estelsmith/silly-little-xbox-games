# Estel's Silly Little Xbox Games

**Play now:** https://estelsmith.github.io/silly-little-xbox-games

A collection of bite-sized browser games built to run full-screen in Microsoft Edge on Xbox—with full **Xbox Gamepad** support as well as **keyboard and mouse** controls for easy PC testing.

## Overview

Visiting the app opens a splash screen (which unlocks Web Audio and requests fullscreen) followed by a controller-friendly **Game Launcher** displaying selectable game cards with preview images. Pick any game by navigating with a gamepad (press **A** to launch), keyboard (**Arrow keys / WASD** + **Enter**), or by clicking a card with the mouse.

The project compiles to static distributable files (`dist/`) that can be hosted anywhere (GitHub Pages, Netlify, a personal web server, etc.).

## Core Requirements

- **Xbox Edge Full-Screen Ready**: Designed for 16:9 TV displays (`1280×720`), 10-foot UI readability, and full-screen play in Microsoft Edge on Xbox.
- **Gamepad-First Controls**: Native Web Gamepad API support mapped to standard Xbox controller layouts (`A`, `B`, `X`, `Y`, D-Pad, thumbsticks, bumpers/triggers, `Menu`/`View`).
- **PC Keyboard & Mouse Support**: Every game and menu supports keyboard and mouse input for local development and desktop play.
- **Static Bundle Output**: Built with modern TypeScript into self-contained static assets for simple deployment.

## Architecture

```text
.
├── .mise.toml             # Pinned Node LTS & Yarn 1 toolchain versions
├── src/
│   ├── launcher/          # Splash screen, game card grid, preview UI, focus & navigation
│   ├── shared/            # Game-agnostic core (input, UI helpers, audio, debug, fullscreen)
│   ├── games/
│   │   ├── registry.ts    # Central game module registry
│   │   └── <game-id>/     # Isolated game module (scene, logic, assets, preview, colocated tests)
│   └── main.ts            # App bootstrap & Excalibur Engine setup
├── tests/                 # Shared / integration unit tests & test helpers
├── e2e/                   # Playwright visual regression E2E specs & golden screenshots
└── dist/                  # Production static bundle
```

## Tech Stack

- **Toolchain**: `mise` (`.mise.toml`) with Node LTS & **Yarn 1 (Classic)**
- **Game Engine**: Excalibur.js (powers both the launcher scene and all 2D game scenes)
- **Language**: TypeScript (`strict` mode, ES modules)
- **Bundler**: Vite (static production output in `dist/`)
- **Formatting & Linting**: Prettier + ESLint (flat config with `strictTypeChecked` and module-boundary rules)
- **Testing**: Vitest (unit tests + V8 coverage) & Playwright (local visual regression E2E)

## Getting Started

```bash
# Install dependencies
yarn install

# Start local dev server (includes ~ debug panel)
yarn dev

# Format code / check formatting
yarn format
yarn format:check

# Run unit tests & coverage
yarn test
yarn test:coverage

# Type-check, lint & unused-code check
yarn typecheck
yarn lint
yarn lint:unused

# Build static production bundle
yarn build

# Run full CI verification (format, typecheck, lint, knip, unit test coverage, build)
yarn verify

# Run local Playwright visual regression E2E tests (rebuilds with debug enabled)
yarn test:e2e
yarn test:e2e:update

# Run complete local verification gate (verify + E2E)
yarn verify:all
```

## Controls (Launcher)

| Action             | Xbox Gamepad                           | Keyboard / Mouse              |
| :----------------- | :------------------------------------- | :---------------------------- |
| Navigate cards     | D-Pad / Left Stick                     | Arrow Keys / WASD / Hover     |
| Launch game        | **A**                                  | **Enter** / **Space** / Click |
| Return to launcher | **Menu** / **View** (or in-game pause) | **Escape**                    |
| Debug panel (dev)  | —                                      | **`~`** (or `?debug=1`)       |

## Playing on Xbox (Standalone App or Edge)

### Standalone Xbox Dashboard Tile (UWP + WebView2 Private Store App)

If you want a dedicated icon on your retail Xbox Home screen (without Developer Mode or Edge's browser UI), see [`xbox-uwp/README.md`](xbox-uwp/README.md) for the included UWP + WebView2 host wrapper and GitHub Actions `.msixupload` Store build workflow. It points directly at the live GitHub Pages site so pushing new games updates your Xbox app automatically.

### Quick Access via Microsoft Edge on Xbox

Microsoft Edge on Xbox does not allow pinning standalone web shortcuts directly to the Xbox Home dashboard, but you can set up **one-click access** so you never have to retype the URL:

### Option 1: Set as Edge's Startup Page (Fastest — 1 Click from Xbox Home)

1. Pin the **Microsoft Edge** app itself to your Xbox Home screen or a Group (**My games & apps → Apps → highlight Microsoft Edge → press Menu ☰ → Add to Home / Add to group**).
2. Open **Microsoft Edge** and select **`...` (Settings and more)** in the top-right corner → **Settings**.
3. Open **Start, home, and new tabs** (or **On startup**).
4. Choose **Open these pages** → **Add a new page**, enter `https://estelsmith.github.io/silly-little-xbox-games`, and save.
5. Now clicking the **Microsoft Edge** tile on Xbox Home launches directly into the game launcher!

### Option 2: Pin to the Edge Favorites Bar (One-Click Bookmark Icon)

1. In Microsoft Edge on Xbox, navigate to `https://estelsmith.github.io/silly-little-xbox-games`.
2. Select the **Star (`★+`)** icon on the right side of the address bar.
3. Choose **Favorites bar** as the folder and select **Done**.
4. In **`...` → Settings → Appearance**, set **Show favorites bar** to **Always** so the **Estel's Silly Little Xbox Games** icon stays one click away at the top of Edge.

### Xbox Gamepad Mode & Fullscreen Tip

- On Xbox Edge, start on the Splash screen in **Cursor Mode** and click **Start** to enter fullscreen first.
- Once in fullscreen, **press and hold the Menu (☰) button for ~2 seconds** (or open **Menu → Use game controls**) to switch into **Gamepad Mode**. Holding **Menu (☰)** toggles game controls directly without exiting fullscreen.
- Once your Xbox controller is active in Gamepad Mode, the launcher and games will **not** re-trigger fullscreen requests so Edge will never kick you back out to Cursor Mode when launching, pausing, or restarting games.
