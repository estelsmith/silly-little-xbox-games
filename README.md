![Estel's Silly Little Xbox Games](docs/banner.svg)

# Estel's Silly Little Xbox Games

[Play now on the web](https://estelsmith.github.io/silly-little-xbox-games/)

A collection of bite-sized web games built to run on Xbox via UWP—with full **Xbox Gamepad** support as well as **keyboard and mouse** controls for easy PC testing.

## Overview

Visiting the app opens a splash screen (which unlocks Web Audio) followed by a controller-friendly **Game Launcher** displaying selectable game cards with preview images. Pick any game by navigating with a gamepad (press **A** to launch), keyboard (**Arrow keys / WASD** + **Enter**), or by clicking a card with the mouse.

The project compiles to static distributable files (`dist/`) that can be hosted anywhere (GitHub Pages, Netlify, a personal web server, etc.).

## Games

- **Riff & Reload** — Heavy metal twin-stick arena with active reloads, dash, amp blasts, bosses, and 1–2P local co-op.
- **Highway Interceptor** — Spy-action coastal pursuit: ram rivals, dodge traffic, and dock the Weapons Van.
- **Hopper's Crossing** — Dodge busy traffic, ride logs & diving turtles, and fill 5 lily-pad bays.
- **I'm Diggin' Your Hole** — 3D backyard excavation (Babylon.js): carve deep voxel holes, sell buried loot, and upgrade gear.
- **Night of the Shape** — 3D Halloween stealth slasher (Babylon.js): creep through a foggy suburban town and pick off unsuspecting townspeople one by one.
- **Paint the Bar Red** — 3D first-person voxel melee brawler (Babylon.js): ignite chaotic free-for-alls across **Biker Bar**, **The Disco**, and **The Prison** with 14 improvised weapons, Guard faction riots, timed parries, front kicks, and rage powers.
- **Squirrel With a Gun** — 3D suburban sandbox action-platformer (Babylon.js): recoil-jetpack across colorful rooftops with oversized firearms, disarm Men-in-Black Agents with slow-mo takedowns, and steal 6 Golden Acorns.
- **Schedule I** — 3D first-person Hyland Point street-empire sim (Babylon.js): grow botanicals under purple LEDs, mix absurd custom strains with comedic 3D NPC mutations, deal via smartphone, cruise on a skateboard, and dodge curfew cops.
- **Meccha Chameleon** — 3D camouflage hide-and-seek comedy (Babylon.js): paint your marshmallow body with real-time swatches, patterns, roughness gloss & 3D eyedropper, strike 8 silhouette-breaking poses or stick to walls to hide—or wield the Painted Shotgun as the Seeker.
- **Sludge Squad** — 3D 80s horror FPS & off-road horde shooter (Babylon.js): pick from 4 squad classes, blast glowing-eyed zombie hordes with firearms & the `"WONDERBOY"` bat, drive the armored Maverick 4x4 with a steel winch & EMP, and slay the Slob Abomination.
- **Primal Survival** — 3D prehistoric island survival & dinosaur taming (Babylon.js): punch palms, unlock Blueprints, build campfires & thatch shelters, knock out & ride Dodos, Parasaurs, Trikes, Raptors & a T-Rex, loot Supply Beacons, and ascend the Ancient Obelisk.
- **Caliber Keep** — Bullet-hell dungeon-crawler roguelike: choose from 4 Raiders, dodge-roll through luminous bullet curtains, flip wooden tables for cover, trigger Blanks, browse the Armory Codex, loot chests & Bram's Armory, and defeat 8 Chamber Bosses (King Cartridge, The Barrel Bros, Minigun Gull, The Oculus, Viper Medusa, Iron Juggernaut, Doom Pillars, and Iron Wyrm) across 5 procedural Chambers.
- **Teardown** — 3D voxel demolition heist sandbox (Babylon.js): plan your getaway across **Lee Chemicals**, **West Point Marina**, and **Villa Gordon** with 7 tools (Sledgehammer, Spray Can, Shotgun, Blowtorch, Plank Gun, Pipe Bomb, Extinguisher), smash walls in Heavy Dump Trucks, and beat the 60s alarm to the Escape Van.
- **Tidewrack Rascals** — Print-shop storybook raft voyage: bolt a raft together from barrels, doors, and bathtubs, whistle a daft animal crew to the guns, buckets, or bunks, lob fruit at rival rafts, board them with a ladle, dig up tidal islands, and stop a very tidy heron from pulling the plug on the sea.
- **Hellbreaker** — 3D dark-medieval first-person siege shooter (Babylon.js): stand your ground in the Sentinel Courtyard with the serrated Shield Saw, parry glowing Green Hell Surges, throw and embed your blade into Armored Hell Knights, blast hordes with the Combat Shotgun, and smash demons with the 3-charge Power Gauntlet.

## Core Requirements

- **Xbox TV Ready**: Designed for 16:9 HD/4K TV displays (logical `1280×720` with dynamic HiDPI scaling up to `2×`), 10-foot UI readability, and full-screen play on Xbox via UWP.
- **Gamepad-First Controls**: Web Gamepad API plus the Xbox UWP native `Windows.Gaming.Input` bridge (up to 4 controllers with dual-motor rumble) mapped to standard Xbox controller layouts (`A`, `B`, `X`, `Y`, D-Pad, thumbsticks, bumpers/triggers, `Menu`/`View`).
- **PC Keyboard & Mouse Support**: Every game and menu supports keyboard and mouse input for local development and desktop play.
- **Static Bundle Output**: Built with modern TypeScript into self-contained static assets for simple deployment.

## Architecture

```text
.
├── .mise.toml             # Pinned Node LTS & Yarn 1 toolchain versions
├── scripts/
│   ├── assets/            # Deterministic 2D raster sprite-sheet build & validation pipeline
│   └── assets3d/          # Headless Blender 3D .glb build, turntable render & pure-Node validation pipeline
├── src/
│   ├── launcher/          # Splash screen, game card grid, preview UI, focus & navigation
│   ├── shared/            # Game-agnostic core (input, runtime shell, Babylon host, host bridge, UI, pause guide, pooling, storage, sprite & model assets, model catalog, pointer lock, audio, build info, debug, Xbox icons)
│   ├── games/
│   │   ├── registry.ts    # Central lazy-loaded game module registry
│   │   └── <game-id>/     # Isolated game module (2D Excalibur scene or 3D Babylon module, logic, assets, preview, colocated tests)
│   └── main.ts            # App bootstrap, Excalibur Engine & multi-runtime shell setup
├── tests/                 # Shared / integration unit tests & test helpers
├── e2e/                   # Playwright visual regression E2E specs & golden screenshots
├── xbox-uwp/              # C# UWP (WinUI 2 + WebView2) Xbox host wrapper & native gamepad bridge
└── dist/                  # Production static bundle
```

## Tech Stack

- **Toolchain**: `mise` (`.mise.toml`) with Node 22 LTS & **Yarn 1 (Classic)**
- **Game Engines**: Excalibur.js (launcher + 2D games) and Babylon.js (`@babylonjs/core`, lazily code-split for 3D games)
- **Language**: TypeScript (`strict` mode, ES modules)
- **Bundler**: Vite (static production output in `dist/`)
- **Asset Pipelines**: `sharp` via `scripts/assets/` (2D sprite sheets) and headless Blender + pure-Node glTF validator via `scripts/assets3d/` (3D `.glb` models)
- **Formatting & Linting**: Prettier + ESLint (flat config with `strictTypeChecked` and module-boundary rules) + Knip
- **Testing**: Vitest (unit tests + V8 coverage) & Playwright (local visual regression E2E)
- **Xbox Host**: C# UWP (WinUI 2 + WebView2) with native `Windows.Gaming.Input` bridge

## Getting Started

```bash
# Install dependencies
yarn install

# Start local dev server (includes ~ debug panel)
yarn dev

# Build / verify 2D raster sprite assets
yarn assets:build
yarn assets:check

# Build / verify / prototype 3D Blender .glb models
yarn assets3d:build
yarn assets3d:check
yarn assets3d:render path/to/model.py --out /tmp/preview --hero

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

# Run full CI verification (assets, format, typecheck, lint, knip, unit test coverage, build)
yarn verify

# Run local Playwright visual regression E2E tests (builds debug bundle into dist-e2e/ without overwriting dist/)
yarn test:e2e
yarn test:e2e:update

# Run complete local verification gate (verify + E2E)
yarn verify:all
```

## Controls (Launcher)

| Action                     | Xbox Gamepad                | Keyboard / Mouse                               |
| :------------------------- | :-------------------------- | :--------------------------------------------- |
| Navigate cards             | D-Pad / Left Stick          | Arrow Keys / WASD / Hover                      |
| Launch game                | **A**                       | **Enter** / **Space** / Click                  |
| Pause / Return to launcher | **Menu** / **View** (pause) | **Escape** (pause)                             |
| Debug panel                | —                           | **`` ` ``** / **`~`** (dev, or add `?debug=1`) |

## Playing on Xbox

The repo includes a UWP + WebView2 host wrapper and GitHub Actions `.msixupload` Store build workflow so the game collection runs as a dedicated tile on your Xbox Home screen. See [`xbox-uwp/README.md`](xbox-uwp/README.md) for setup details. It points directly at the live GitHub Pages site so pushing new games updates your Xbox app automatically.
