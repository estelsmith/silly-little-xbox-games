# Silly Little Xbox Games

**Play now:** https://estelsmith.github.io/silly-little-xbox-games

A collection of bite-sized browser games built to run full-screen in Microsoft Edge on Xbox—with full **Xbox Gamepad** support as well as **keyboard and mouse** controls for easy PC testing.

## Overview

Visiting the app opens a controller-friendly **Game Launcher** displaying selectable game cards with preview images. Pick any game by navigating with a gamepad (press **A** to launch), keyboard (**Arrow keys / WASD** + **Enter**), or by clicking a card with the mouse.

The project compiles to static distributable files that can be hosted anywhere (GitHub Pages, Netlify, a personal web server, etc.).

## Core Requirements

- **Xbox Edge Full-Screen Ready**: Designed for 16:9 TV displays, 10-foot UI readability, and full-screen play in Microsoft Edge on Xbox.
- **Gamepad-First Controls**: Native Web Gamepad API support mapped to standard Xbox controller layouts (`A`, `B`, `X`, `Y`, D-Pad, thumbsticks, bumpers/triggers, `Menu`/`View`).
- **PC Keyboard & Mouse Support**: Every game and menu supports keyboard and mouse input for local development and desktop play.
- **Static Bundle Output**: Built with modern TypeScript into self-contained static assets for simple deployment.

## Planned Architecture

```text
.
├── src/
│   ├── launcher/          # Game card grid, preview UI, focus & navigation
│   ├── shared/            # Core utilities (input manager, game loop, audio, canvas helpers)
│   ├── games/             # Self-contained game modules
│   │   └── <game-id>/     # Game entry, logic, assets, preview image, tests
│   └── main.ts            # App bootstrap & game registry
├── public/                # Static assets
├── dist/                  # Production static bundle
└── tests/                 # Shared / integration tests
```

## Tech Stack

- **Package Manager**: Yarn 1 (Classic)
- **Game Engine**: Excalibur.js (powers both the launcher scene and all 2D game scenes)
- **Language**: Latest TypeScript (`strict` mode, ES modules)
- **Bundler**: Vite (static production output in `dist/`)
- **Linting**: ESLint (flat config) with TypeScript rules
- **Testing**: Vitest for unit tests

## Getting Started

```bash
# Install dependencies
yarn install

# Start local dev server
yarn dev

# Run unit tests
yarn test

# Lint codebase
yarn lint

# Type-check
yarn typecheck

# Build static production bundle
yarn build
```

## Controls (Launcher)

| Action | Xbox Gamepad | Keyboard / Mouse |
| :--- | :--- | :--- |
| Navigate cards | D-Pad / Left Stick | Arrow Keys / WASD / Hover |
| Launch game | **A** | **Enter** / **Space** / Click |
| Return to launcher | **Menu** / **View** (or in-game pause menu) | **Escape** |
