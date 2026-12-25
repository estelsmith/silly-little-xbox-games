# Enter the Gungeon

A bullet-hell dungeon-crawler roguelike built on Excalibur (`1280×720` HiDPI 2D) with full **Xbox Gamepad** and **Keyboard & Mouse** support.

## Gameplay

Choose one of 4 Gungeoneers in **The Breach** and descend through 3 handcrafted procedural Chambers to conquer the Gungeon:

- **The Marine** — 3 Hearts, 1 Armor, Marine Sidearm, _Military Training_ (faster reload & tighter spread).
- **The Hunter** — 3 Hearts, Rusty Sidearm + Crossbow, _Dog Sense_ (extra room-clear drops).
- **The Convict** — 3 Hearts, Budget Revolver + Sawed-Off, _Enraging Photo_ (2× rage damage & instant reload on hit).
- **The Pilot** — 3 Hearts, 2 Keys, Rogue Special, _Disarming Personality_ (20% Bello shop discount & +10% ammo).

### Chambers & Bosses

1. **Chamber I — Keep of the Lead Lord** · Boss: **Bullet King** (_"Lord of the Lead"_)
2. **Chamber II — Gungeon Proper** · Boss: **Trigger Twins** (_"Smiley & Shades"_)
3. **Chamber III — The Forge** · Boss: **Gatling Gull** (_"The Avian Arsenal"_)

Each Chamber generates a connected 9-room floor (`Entry`, `4 Combat`, `2 Chest`, `Bello's Shop`, and `Boss`). Flip wooden tables for bullet-proof cover, dodge-roll through enemy bullet curtains and over pits with airborne i-frames, fire Blanks to clear the screen, collect loot guns & passives, and earn **Master Rounds (+1 Max Heart)** for flawless boss clears.

## Controls

| Action                                              | Xbox Gamepad                | Keyboard & Mouse          |
| :-------------------------------------------------- | :-------------------------- | :------------------------ |
| Move                                                | Left Stick                  | `W A S D` / Arrow Keys    |
| Aim                                                 | Right Stick                 | Mouse Cursor              |
| Fire Gun                                            | **RT**                      | Left Mouse Button         |
| Dodge Roll (i-frames)                               | **LT** or **B**             | Right Mouse / `B`         |
| Interact / Flip Table / Open Chest / Buy / Elevator | **A**                       | `Space` / `Enter`         |
| Reload                                              | **X**                       | `R` / `X`                 |
| Trigger Blank                                       | **Y**                       | `Q`                       |
| Switch Weapons                                      | **LB** / **RB** / D-Pad L/R | `Shift` / `F` / `2` / `4` |
| Full Dungeon Map & Teleporter Warp                  | D-Pad Up / Down             | `1` / `3`                 |
| Pause & Guide                                       | **Menu**                    | `Esc`                     |

## Architecture

- `types.ts`, `constants.ts`, `catalog.ts`: Core domain definitions, Gungeoneers, 12 Guns, 13 Passives, 9 Enemies, and 4 Boss actors.
- `dungeonGen.ts`: Seeded Mulberry32 9-room Chamber floor generator with connectivity guarantees.
- `simulation.ts`: Pure deterministic simulation (movement, dodge-roll i-frames, pits, flipped tables, blanks, weapon mechanics, enemy/boss patterns, shop & chests).
- `art.ts` & `assets/`: Compiled 2× HiDPI sprite sheets (`yarn assets:build --game enter-the-gungeon`) plus 3/4 procedural Chamber room & projectile artwork.
- `worldRenderer.ts`, `entityRenderer.ts`, `fxOverlay.ts`: Static cached room canvas, pre-warmed `PoolableComponent` entity pools, `VecPool` world FX overlay, and `CircleParticleBatch` particles.
- `hud.ts` & `overlays.ts`: Zero-churn screen-space Gungeon HUD, Breach selector, Boss intro splash, Full Map fast-travel, and shared Pause/Game Over/Victory overlays.
- `audio.ts`: Shared `AudioContext` Web Audio synth with 3 musical moods (`dungeon`, `boss`, `shop`) and per-event SFX.
- `scene.ts`, `debugHandle.ts`, `index.ts`: Excalibur `Scene` controller, dual twin-stick/mouse aim, rumble, lifecycle cleanup, and deterministic `GameDebugHandle`.
