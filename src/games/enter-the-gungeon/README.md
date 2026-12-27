# Enter the Gungeon

A bullet-hell dungeon-crawler roguelike built on Excalibur (`1280×720` HiDPI 2D) with full **Xbox Gamepad** and **Keyboard & Mouse** support.

## Gameplay

Choose one of 4 Gungeoneers in **The Breach** and descend through 3 handcrafted procedural Chambers to conquer the Gungeon:

- **The Marine** — 3 Hearts, 1 Armor, Marine Sidearm, **Supply Drop** active item, _Military Training_ (faster reload & tighter spread).
- **The Hunter** — 3 Hearts, Rusty Sidearm + Crossbow, **Junior II Corgi** companion (barks and digs up bonus pickups on room clear).
- **The Convict** — 3 Hearts, Budget Revolver + Sawed-Off, **Molotov** active item, _Enraging Photo_ (2× rage damage & instant reload on hit).
- **The Pilot** — 3 Hearts, Rogue Special, **Trusty Lockpicks** active item (50/50 free chest unlock or jam), _Disarming Personality_ (15% Bello shop discount, +10% ammo & 2 active item slots).

### Chambers & Bosses

1. **Chamber I — Keep of the Lead Lord** · Boss: **Bullet King** (_"IN THE LEAD THRONE"_) + **Chancellor**
2. **Chamber II — Gungeon Proper** · Boss: **Trigger Twins — Smiley & Shades** (_"DOUBLE TAP"_)
3. **Chamber III — The Forge** · Boss: **Gatling Gull** (_"RAPID FIRE RAPTOR"_)

Each Chamber generates a connected 9-room floor (`Entry`, `4 Combat`, `2 Chest`, `Bello's Shop`, and `Boss`) with optional exploration loop corridors, a hidden **Secret Wall** (crack with gunfire and blast open with a Blank or explosion), **Heart Dispensers** in the Shop and Boss room to bank excess hearts, **Active Items** recharged by combat damage, **Gun/Passive Synergies**, and **Bello's 3-strike Shop retaliation** (warn → 2× prices → shotgun storm & close). Flip wooden tables for one-way directional cover (with brief i-frames and pushing), dodge-roll through enemy bullet curtains and over pits while keeping reload progress intact, fire room-wide Blanks, and earn **Master Rounds (+1 Max Heart)** for flawless boss clears.

## Controls

| Action                                              | Xbox Gamepad              | Keyboard & Mouse        |
| :-------------------------------------------------- | :------------------------ | :---------------------- |
| Move                                                | Left Stick                | `W A S D` / Arrow Keys  |
| Aim                                                 | Right Stick               | Mouse Cursor            |
| Fire Gun                                            | **RT**                    | Left Mouse Button       |
| Dodge Roll (i-frames)                               | **LT** or **B**           | Right Mouse / `E` / `B` |
| Interact / Flip Table / Open Chest / Buy / Elevator | **A**                     | `Space` / `Enter`       |
| Reload                                              | **X**                     | `R` / `X`               |
| Trigger Blank                                       | **Y**                     | `Q`                     |
| Use Active Item                                     | **D-Pad Left** / **L3**   | `G` / `4`               |
| Cycle Secondary Active (Pilot 2-Slot)               | **D-Pad Down**            | `3`                     |
| Switch Weapons                                      | **LB** / **RB** / D-Pad R | `Shift` / `F` / `2`     |
| Full Dungeon Map & Teleporter Warp                  | **D-Pad Up** (or Down)    | `1` (or `3`)            |
| Pause & Mode-Aware Guide                            | **Menu**                  | `Esc`                   |

## Architecture

- `types.ts`, `constants.ts`, `catalog.ts`: Core domain definitions, 4 Gungeoneers, 12 Guns, 13 Passives, 6 Active Items, 4 Synergies, 10 Enemies (including Chancellor), and 4 Boss actors.
- `dungeonGen.ts`: Seeded Mulberry32 9-room Chamber floor generator with connectivity guarantees, loop shortcuts, 8 combat templates, typed barrels, secret walls, and chamber-scaled Bello shop stock.
- `simulation.ts`: Pure deterministic simulation (movement, 50/50 dodge-roll i-frames with reload persistence & contact damage, pits, one-way flipped tables, room-wide Blanks & armor-break Blanks, Active Items, Junior II companion, weapon knockback/bursts/synergies, summoning sigils, 2-wave combat, enemy telegraphs & AI, boss DPS cap, Heart Dispenser, Secret Walls, and Bello retaliation).
- `art.ts` & `assets/`: 7 compiled 2× HiDPI pixel-art sprite sheets (`yarn assets:build --game enter-the-gungeon`) plus 2.5D Chamber architecture, silhouette-exact hit-flashes, and white selection outlines.
- `worldRenderer.ts`, `entityRenderer.ts`, `fxOverlay.ts`: Static cached room canvas with redraw telemetry, pre-warmed `PoolableComponent` entity pools, `VecPool` world FX overlay (flickering torches, volumetric chest sunbeam, persistent floor decals, summoning sigils, cartoon explosions, Bello speech bubble, dynamic shop prices), and `CircleParticleBatch` particles.
- `hud.ts` & `overlays.ts`: Zero-churn 16:9 Enter the Gungeon HUD (unboxed floating top-left Hearts + inline Armor/Blanks/Key/Casing, chamfered Active Item slot + pixel Passive icons, spotlighted Gun Showcase + stacked tabs + vertical bullet clip pips, blueprint minimap, bottom-center ornate Boss HP bar with gold damage-lag trail), torchlit Breach select, dramatic comic Boss Intro Title Card, Blueprint Map, KBM/Xbox mode-aware Pause Guide, and Ammonomicon Death/Victory scrolls.
- `audio.ts` & `assets/audio/`: Shared `SoundBank` Web Audio controller with 4 stereo ACE-Step 1.5 adaptive soundtrack loops, 3 stingers, 35 TangoFlux SFX clips (`yarn audio:build --game enter-the-gungeon`), camera-relative stereo panning, and headless fallback.
- `scene.ts`, `debugHandle.ts`, `index.ts`: Excalibur `Scene` controller with dynamic camera zoom (`1.08×` standard / `0.96×` boss), dual twin-stick/mouse aim, rumble, lifecycle cleanup, and deterministic `GameDebugHandle` + telemetry.
