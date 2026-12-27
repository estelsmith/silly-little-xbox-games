# Hellbreaker (`hellbreaker`)

3D dark-medieval first-person siege shooter built with **Babylon.js (`@babylonjs/core`)** for Xbox TV & desktop browsers, inspired by _DOOM: The Dark Ages_.

## Stand & Fight Combat Triangle

1. **Shield Saw — Block & Green Hell Surge Parry:** Raise the serrated **Shield Saw** (`LT` / `RMB` / `E`) to cancel weapon recovery (`50 ms`) and absorb incoming attacks within a `110°` frontal arc (`150` Shield HP, regenerates after `1.4s`; shattering causes a `2.5s` Guard Break). Time your block inside the `260 ms` **Green Hell Surge Parry** window against bright emerald projectiles or melee windups to take zero damage, reflect projectiles at `2.5×` damage (or stagger Armored Hell Knights), refill `+1` Power Gauntlet charge, and trigger punchy hitstop + micro-slow-mo.
2. **Shield Saw — Throw & Embed:** Hurl the spinning Shield Saw (`LB` / `Shift`) up to `28m` to cleave straight through lines of Imp Stalkers (`90` dmg) or embed into **Armored Hell Knights**, locking them in a `2.5s` saw-grind stun before recalling to your hand.
3. **Combat Shotgun & Power Gauntlet Economy:** Blast demons with the 8-pellet **Combat Shotgun** (`RT` / `LMB`); burning kills drop **Armor** shards. Chain the 3-charge **Power Gauntlet** (`RB` / `F`) 3-hit escalating combo (`34 / 42 / 68` dmg, 3rd hit guarantees falter) to drop guaranteed **Universal Shotgun Shells** on every hit—paired with passive `8s` charge regeneration and low-HP health drop bias to prevent softlocks.
4. **3-Wave Sentinel Courtyard Siege:** Hold the wet basalt courtyard against escalating waves of **Imp Stalkers** (alternating parryable Green Hell Surge and Red Hell Fire salvos) and **Armored Hell Knights** (relentless armored rushers with parryable Green Surge slams).

## Controls

All gameplay and menu input routes through `src/shared/input.ts` (`SharedInput`) with dynamic Xbox glyph / KBM prompt switching.

| Action                      | Xbox Gamepad         | Keyboard & Mouse                    |
| :-------------------------- | :------------------- | :---------------------------------- |
| Move / Forward Auto-Sprint  | Left Stick (`LS`)    | `W A S D` / Arrow Keys              |
| Look / Aim                  | Right Stick (`RS`)   | Pointer-Lock Mouse (`Click` canvas) |
| Fire Combat Shotgun         | `RT`                 | `Left Click`                        |
| Shield Block / Green Parry  | `LT`                 | `Right Click` / `E`                 |
| Shield Saw Throw / Recall   | `LB`                 | `Shift`                             |
| Power Gauntlet Melee Combo  | `RB`                 | `F`                                 |
| Jump (Heavy Landing Impact) | `A`                  | `Space`                             |
| Pause / Controls Guide      | `Menu` / `View`      | `Esc`                               |
| Menu Navigate / Confirm     | `D-Pad` / `LS` + `A` | Arrows / `W S` + `Enter` / `Click`  |

## Architecture

- `types.ts` & `constants.ts`: Frozen simulation/renderer/HUD contracts, Sentinel Courtyard layout (`ARENA_OBSTACLES`, `BRAZIER_PLACEMENTS`), 3-wave roster (`WAVE_SPAWNS`), combat tuning, and dark-medieval `PALETTE` tokens.
- `storage.ts`: Safe `localStorage` persistence (`silly-xbox-games:hellbreaker:records:v1`) tracking best score, best wave, cumulative parries, and fastest victory clear time.
- `simulation.ts`: Pure deterministic headless `HellbreakerSimulation` driving grounded auto-sprint, heavy landing shockwaves, Shield Saw block/parry/throw/embed, Combat Shotgun raycasts, 3-hit Power Gauntlet combo, and wave AI.
- `worldRenderer.ts`: Tree-shakeable Babylon.js renderer within a strict `≤ 4` active light budget, frozen unindexed gothic masonry, instanced flaming braziers, dual-hand FP Shield Saw & Shotgun/Gauntlet viewmodels, and `worldRevision`-flushed VFX pools.
- `hud.ts` & `audio.ts`: 10-foot Xbox TV `1280×720` HUD (bottom-center live Slayer portrait, Armor/Health chevrons, retractable-tooth Shield Saw dial, dynamic crosshair, sword-bar menus with zero `backdrop-filter`) and Web Audio dark-medieval synthesizer.
- `sceneController.ts` & `index.ts`: `UniversalCamera`, pointer-lock fire latch & `Esc` pause lifecycle, dual-motor Xbox rumble, `GameDebugHandle`, and `mountHellbreaker`.

## Debug Actions (`window.__GAME_DEBUG__`)

Available in dev mode, `VITE_ENABLE_DEBUG=true`, or `?debug=1`:

- **Controls (`invoke`):** `freezeSim`, `stepFrame`, `resetRun`, `godMode`
- **Actions:** `startRun()`, `setMode(mode)`, `setInputMode(mode)`, `setPlayerPose(x, y, z, yaw, pitch)`, `setPlayerVitals(hp, armor?, shells?, shieldHp?)`, `spawnEnemy(kind, x, z, aiState?)`, `spawnProjectile(kind, x, y, z, vx, vy, vz)`, `clearEnemiesAndProjectiles()`, `triggerParryShowcase()`, `forceWave(wave)`, `forceOutcome(outcome)`, `setControlsGuideOpen(open)`, `resetVisualPhase()`
