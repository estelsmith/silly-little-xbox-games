# Paint the Bar Red

A single-player 3D first-person voxel melee bar-brawler built with **Babylon.js (`@babylonjs/core`)** and headless **Blender** 3D assets, inspired by _Paint the Town Red_'s iconic **Biker Bar** scenario.

## Gameplay Loop

- **Calm Before the Storm**: Drop into the two-story **Red Devil Biker Bar** packed with **22 patrons** (road bikers, heavy bruisers, house band members, bartender, barflies, and Backroom Boss **Big Red**). Scout the island bar, emerald pool tables, band stage, L-shaped mezzanine balcony, and backroom kitchen—or grab a loose bottle or bat off a table before starting the fight.
- **Ignite the Bar Brawl**: Throw the first punch, kick a patron, hurl a weapon, step into Big Red's backroom, or yank the gleaming **Moose Machete** straight out of the mounted moose head on the East wall to erupt the entire roadhouse into a chaotic free-for-all brawl where patrons battle you _and_ nearby rivals!
- **Improvised Weapons & Destruction**: Fight with chunky voxel **Fists** or grab **Beer Bottles** (which shatter on impact into razor-sharp **Broken Bottles**), **Pool Cues**, **Bar Stools**, **Wooden Chairs**, **Baseball Bats**, **Kitchen Cleavers**, the **Moose Machete**, and **Big Red's Boss Katana**.
- **Timed Parries, Bowling Kicks & 2-Bar Rage Powers**:
  - **Block & Timed Parry**: Hold guard to reduce damage by 75%, or tap guard right before a telegraphed swing lands to **Parry** for 0 damage, stun the attacker, restore stamina, and earn `+18` Rage.
  - **Front Kick**: Launch enemies backward with bowling knockback—slamming flying patrons into crowds deals bonus damage and staggers everyone they collide with!
  - **Rage Powers**: Spend **1 Bar (50 Rage)** for a 360° **Crimson Shockwave**, or **2 Bars (100 Rage)** to unleash **Berserk** (enemy slow-mo, unlimited stamina, and `2.4×` glowing super-fists!).
- **Voxel Gore & Persistence**: Every strike erupts into flying 3D crimson voxel cubes and stamps persistent floor and wall blood splatters across the slate concrete bar floor. Clear all 22 patrons to earn an **S / A / B / C** Brawler Rank and persist your best score, fastest time, and max combo via `localStorage`.

## Controls

| Action                           | Xbox Gamepad                 | Keyboard / Mouse                        |
| :------------------------------- | :--------------------------- | :-------------------------------------- |
| Move / Strafe                    | Left Stick (`LS`)            | `WASD` / Arrow Keys                     |
| Look / Aim                       | Right Stick (`RS`)           | Click Canvas for Pointer Lock (`Mouse`) |
| Light / Hold Heavy Strike        | `RT` (Tap / Hold)            | `LMB` (Tap / Hold)                      |
| Block & Timed Parry              | `LT`                         | `RMB` / `E`                             |
| Front Kick (Bowl Enemies)        | `LB`                         | `Shift`                                 |
| Pick Up / Swap Weapon            | `RB`                         | `F`                                     |
| Throw Held Weapon                | `Y`                          | `Q`                                     |
| Rage Power (Shockwave / Berserk) | `X` (`D-Pad Up` = Shockwave) | `R` / `X` (`1` = Shockwave)             |
| Jump / Vault Tables              | `A`                          | `Space`                                 |
| Pause / Controls Guide           | `Menu` / `View`              | `Escape`                                |

## Architecture

- `config.ts`: Bar dimensions, weapon roster (9 holdable weapons + Fists), patron archetypes, 22 curated spawn placements, and world weapon spawns.
- `barLayout.ts`: Pure 3D spatial queries (`getFloorHeightAt` for tables/stage/stairs/mezzanine, `resolveMovement`, `raycastWallHit` for wall splatters, `getZoneAt`).
- `simulation.ts`: Pure headless `BrawlSimulation` state machine (`menu | playing | paused | victory | defeat`), melee/heavy/parry/kick/throw/rage combat, 22-patron free-for-all AI, Boss Big Red activation, `SimEvent[]` queue, and records persistence.
- `modelCatalog.ts`: Managed Babylon.js glTF `.glb` loader (`src/shared/modelAssets.ts`) for all 12 Blender-compiled models with synchronous `NullEngine` fallbacks.
- `voxelFighter.ts`: Articulated chunky voxel humanoid rigs with `DynamicTexture` face expressions (`calm | angry | wince | ko`), progressive blood staining, and KO tumble poses.
- `worldRenderer.ts`: Two-story Biker Bar architecture (exposed timber trusses with steel gussets, island bar lantern canopy, emerald pool tables, band stage, mezzanine balcony, backroom kitchen), strict 4-light rig, first-person voxel fists/weapons/kick viewmodel, and `ThinInstance` pools (280 flying blood/splinter voxels + 420 persistent floor/wall blood splatters).
- `hud.ts`: 1280×720 10-foot dark-crimson DOM HUD, kill feed, boss health bar, Title/Pause/Victory/Defeat overlays, and dynamic Xbox/Keyboard control cards (`src/shared/xboxIcons.ts`).
- `sound.ts`: Procedural Web Audio combat SFX and dynamic roadhouse blues-rock -> intense brawl groove sequencer (`src/shared/audio.ts`).
- `index.ts`: `mountPaintTheBarRed()` runtime entrypoint wiring `mountBabylonGame`, pointer lock with click-latch & unlock-pause, dual-motor rumble, and `GameDebugHandle`.

## Testing

```bash
# Run unit tests for Paint the Bar Red
yarn test src/games/paint-the-bar-red/

# Run Playwright visual regression E2E spec
yarn test:e2e e2e/paint-the-bar-red.spec.ts
```
