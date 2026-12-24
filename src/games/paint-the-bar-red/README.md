# Paint the Bar Red

A single-player 3D first-person voxel melee brawler built with **Babylon.js (`@babylonjs/core`)** and headless **Blender** 3D assets, inspired by _Paint the Town Red_'s classic trio of scenarios: **Biker Bar**, **The Disco**, and **The Prison**.

## Selectable Scenarios

Switch scenarios live on the Main Menu with **LB / RB** or **D-Pad ← / →** (gamepad), **A / D** or **← / →** (keyboard), or by clicking any scenario card to preview each 3D venue immediately:

1. **Biker Bar (`Red Devil Biker Bar • 1970s`)**:
   - **22 Patrons** across the two-story timber roadhouse (island bar, emerald pool tables, band stage, L-shaped mezzanine balcony, and backroom kitchen).
   - **Boss**: **Big Red** wielding a **Boss Katana**.
   - **Signature Twist**: Yank the gleaming **Moose Machete** straight out of the mounted moose head on the East wall to erupt the roadhouse into an all-out free-for-all brawl.
2. **The Disco (`Studio '78 Disco • June 1978`)**:
   - **22 Patrons** packed around an animated 120 BPM **LED Dance Floor**, spinning **Mirror Disco Ball**, elevated **DJ Booth**, West neon cocktail bar, East **VIP Balcony**, and North VIP Office.
   - **Mini-Boss & Boss**: **The Pimp** (wielding a **Gold Pimp Cane**) and North Office Boss **The Black Dragon** (wielding a **Boss Katana**).
   - **Signature Weapons**: **Gold Pimp Cane**, twin **Nunchucks**, cocktail bottles, bar stools, and VIP trophy machete.
3. **The Prison (`Cellblock 94 Prison • October 1994`)**:
   - **24 Patrons** (14 orange-jumpsuit inmates, 3 muscle weight-room inmates, 5 blue-uniform **Prison Guards**, Prison Cook, and Solitary Boss **Iron Jaw**).
   - **Guard Faction AI**: Blue-uniform Guards coordinate as a unified faction—they never fight each other and focus on suppressing rioting inmates and the player with tactical **Nightsticks**.
   - **Yellow Line Riot Trigger**: Stay behind the painted yellow restricted boundary during Chow Time—crossing into the East restricted zone, guard approach, or upper steel **Guard Catwalk** sounds the lockdown klaxon and triggers a full **Prison Riot**!
   - **Signature Weapons**: **Cafeteria Trays**, cast-iron **Dumbbells**, **Nightsticks**, kitchen cleavers, and Boss Iron Jaw's **Machete**.

## Gameplay Loop

- **Calm Before the Storm**: Scout each venue before the violence begins, inspect escape routes, and grab an improvised weapon off a counter or table.
- **Improvised Weapons & Destruction**: Fight with chunky voxel **Fists** or grab **14 holdable weapons**—**Beer Bottles** (shattering into sharp **Broken Bottles**), **Pool Cues**, **Bar Stools**, **Wooden Chairs**, **Baseball Bats**, **Kitchen Cleavers**, **Machetes**, **Boss Katanas**, **Gold Pimp Canes**, **Nunchucks**, **Nightsticks**, **Cafeteria Trays**, and **Iron Dumbbells**.
- **Timed Parries, Bowling Kicks & 2-Bar Rage Powers**:
  - **Block & Timed Parry**: Hold guard to reduce damage by 75%, or tap guard right before a telegraphed swing lands to **Parry** for 0 damage, stun the attacker, restore stamina, and earn `+18` Rage.
  - **Front Kick**: Launch enemies backward with bowling knockback—slamming flying foes into crowds or off balconies deals bonus damage and staggers everyone they collide with!
  - **Rage Powers**: Spend **1 Bar (50 Rage)** for a 360° **Crimson Shockwave**, or **2 Bars (100 Rage)** to unleash **Berserk** (enemy slow-mo, unlimited stamina, and `2.4×` glowing super-fists!).
- **Voxel Gore & Per-Scenario Records**: Every strike erupts into flying 3D crimson voxel cubes and stamps persistent floor and wall blood splatters. Clear all foes in each scenario to earn an **S / A / B / C** Brawler Rank and persist per-level best score, fastest time, max combo, and wins via `localStorage`.

## Controls

| Action                           | Xbox Gamepad                 | Keyboard / Mouse                        |
| :------------------------------- | :--------------------------- | :-------------------------------------- |
| Switch Scenario (Main Menu)      | `LB` / `RB` or `D-Pad ←/→`   | `A` / `D` or `←` / `→` / Click Card     |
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

- `config.ts`: `LevelId`, `LevelMusicTheme`, `PatronFaction`, weapon roster (14 holdable weapons + Fists), patron archetypes (including `guard`), and per-level storage keys.
- `levels.ts`: Complete data-driven `LevelDefinition` specs for **Biker Bar**, **The Disco**, and **The Prison** (surfaces, colliders, stairs, AI stair waypoints, restricted triggers, 4-light presets, patrons, and world weapons).
- `barLayout.ts`: Parameterized pure 3D spatial queries (`getFloorHeightAt`, `resolveMovement`, `raycastWallHit`, `isOnStairs`, `isInBackroom`, `getZoneAt`).
- `simulation.ts`: Pure headless `BrawlSimulation` state machine (`menu | playing | paused | victory | defeat`), multi-level switching, Guard faction AI, Prison restricted-line trigger, melee/heavy/parry/kick/throw/rage combat, `SimEvent[]` queue, and per-level `v2` records persistence (with automatic `v1` migration).
- `modelCatalog.ts`: Managed Babylon.js glTF `.glb` loader (`src/shared/modelAssets.ts`) for all **20** Blender-compiled models with synchronous `NullEngine` fallbacks.
- `voxelFighter.ts`: Articulated chunky voxel humanoid rigs with `DynamicTexture` face expressions (`calm | angry | wince | ko`), afros, guard caps & badges, checkered disco suits, dance idles, progressive blood staining, and KO tumble poses.
- `levelEnvironments.ts` & `worldRenderer.ts`: Modular zero-leak level environment builders (`buildBikerBarEnvironment`, `buildDiscoEnvironment`, `buildPrisonEnvironment`), strict 4-light rig, animated Disco LED dance floor & spinning mirror ball, first-person weapon/kick viewmodel, and `ThinInstance` blood/decal pools.
- `hud.ts`: 1280×720 10-foot dark-crimson DOM HUD, Main Menu 3-card Scenario Selector with per-level best records, kill feed, boss health bar, dynamic scenario headers/victory titles, and Xbox/Keyboard control cards (`src/shared/xboxIcons.ts`).
- `sound.ts`: Procedural Web Audio combat SFX (metal clangs, wood cracks, glass shatters, prison lockdown klaxon) and 3 dynamic Calm -> Brawl music themes (`roadhouse`, `disco`, `prison`) via `src/shared/audio.ts`.
- `index.ts`: `mountPaintTheBarRed()` runtime entrypoint wiring `mountBabylonGame`, scenario selection, pointer lock with click-latch & unlock-pause, dual-motor rumble, and `GameDebugHandle`.

## Testing

```bash
# Run unit tests for Paint the Bar Red
yarn test src/games/paint-the-bar-red/

# Run Playwright visual regression E2E spec
yarn test:e2e e2e/paint-the-bar-red.spec.ts
```
