# Enter the Gungeon

A bullet-hell dungeon-crawler roguelike built on Excalibur (`1280×720` HiDPI 2D) with full **Xbox Gamepad** and authentic **PC Keyboard & Mouse** support.

## Gameplay

Walk around the torchlit **Breach** courtyard to meet all 4 Gungeoneers, browse the **Ammonomicon** lectern, spend persistent **Hegemony Credits** at **Ox & Cadence's** unlock stand, and step through the north archway to descend all **5 Chambers** of the Gungeon:

- **The Marine** — 3 Hearts, 1 Armor, Marine Sidearm, **Supply Drop** active item, _Military Training_ (faster reload & tighter spread).
- **The Hunter** — 3 Hearts, Rusty Sidearm + Crossbow, **Junior II Corgi** companion (digs up bonus drops and barks specifically at Chest Mimics and Secret Walls).
- **The Convict** — 3 Hearts, Budget Revolver + Sawed-Off, **Molotov** active item, _Enraging Photo_ (2× rage damage & instant reload on hit).
- **The Pilot** — 3 Hearts, Rogue Special, **Trusty Lockpicks** active item (50/50 free chest unlock or jam), _Disarming Personality_ (15% Bello shop discount, +10% ammo & 2 active item slots).

### 5 Chambers & 8 Boss Encounters

1. **Chamber I — Keep of the Lead Lord** · Seeded Boss Pool: **Bullet King** (+ Chancellor), **Trigger Twins (Smiley & Shades)**, or **Gatling Gull** (airborne leap & rockets)
2. **Chamber II — Gungeon Proper** · Seeded Boss Pool: **Beholster** (sweeping eye-laser + Beadies) or **Gorgun** (petrifying gaze + poison dive)
3. **Chamber III — Black Powder Mine** · Boss: **Cannonbalrog** (rolling wall-slam + shadow darkness teleport)
4. **Chamber IV — The Hollow** · Boss: **Kill Pillars** (4-statue Death Carousel + Kaliber slam)
5. **Chamber V — The Forge** · Final Boss: **High Dragun** (2-phase flame curtains, wall knives, RPG → Phase-2 safe-pocket dodge curtain & exposed Heart)

### Arsenal, Gundead & Dungeon Systems

- **24 Guns** (4 starters + 20 loot guns): classic projectile firearms (`Magnum`, `Thompson`, `Sniper Rifle`, `Shock Rifle`, `AK-47`, `Hexagun`, `Scrambler`, `RPG Launcher`, etc.), **4 Continuous Beam Guns** (`Demon Head`, `Proton Backpack`, `Flamethrower`, `Mega Douser`), **3 Charge Guns** (`Megahand`, `Railgun`, `Casey`), **2 Melee-Deflect Weapons** (`Blasphemy`, `Casey`), plus **empty-gun throws**, Quick-Swap, Slow-Mo Gun Wheel (`18%` timescale), and Drop Gear.
- **22 Gundead**, **10 Active Items**, **21 Passives**, and **12 Synergies** (including `Triple Gun Tech`, `Ghost Busters`, `Cryo Forge`, `Storm Surge`, `Deadeye Six`, `Big Iron Bat`, `Mob Boss`, `Double Tap Rail`).
- **Procedural Multi-Shape Floors**: Non-rectangular room cutouts (`rect`, `chamfered`, `L`, `T`, `bridge-arena`), bullet-chipped pillars, **enterable Secret Rooms** (cracked by finite-ammo shots and blasted open with Blanks/bombs), **Chest Mimics** & dousable **Chest Fuses**, **3 Shrines** (`Dice`, `Angel`, `Cleanse`), **2 NPCs** (`Sell Creep`, `Cursula`), **Curse & Jammed enemies**, flammable **Oil Goop**, **Water+Electric conduction**, Hollow low-friction ice patches, overhead **Burn Gauge** (extinguished by Dodge Rolling or Water), **Heart Dispensers**, and **Bello's 3-strike Shop retaliation**.
- **Interactive Pause Ammonomicon**: 5 color-coded tabs (`Equipment`, `Guns`, `Items`, `Enemies`, `Bosses`), persistent discovery tracking, synergy breakdowns, and direct Drop Gun / Active / Passive controls.

## Controls

| Action                                              | Xbox Gamepad                          | Keyboard & Mouse                     |
| :-------------------------------------------------- | :------------------------------------ | :----------------------------------- |
| Move                                                | Left Stick                            | `W A S D` / Arrow Keys               |
| Aim                                                 | Right Stick                           | Mouse Cursor                         |
| Fire Gun / Charge / Beam                            | **RT**                                | Left Mouse Button                    |
| Dodge Roll (i-frames & extinguish fire)             | **LT** or **B**                       | `Space` or Right Mouse Button        |
| Interact / Flip Table / Open Chest / Buy / Elevator | **A**                                 | `E`                                  |
| Reload                                              | **X**                                 | `R` / `X`                            |
| Trigger Blank                                       | **Y**                                 | `Q`                                  |
| Use Active Item                                     | **D-Pad Left** / **L3 Click**         | `G` / `4`                            |
| Quick-Swap / Slow-Mo Gun Wheel                      | Tap **LB** / Hold **LB** (`≥ 0.20s`)  | Tap `Shift` / Hold `Shift` or `Ctrl` |
| Cycle Weapons                                       | **RB** / **D-Pad Right**              | Mouse Scroll Wheel / `F` / `2`       |
| Cycle Secondary Active / Drop Gun                   | Tap / Hold **D-Pad Down** (`≥ 0.55s`) | Tap / Hold `3` (`≥ 0.55s`) / Book    |
| Full Dungeon Map & Teleporter Warp                  | **D-Pad Up**                          | `Tab` / `1`                          |
| Pause, Guide & Ammonomicon Book                     | **Menu**                              | `Esc`                                |

## Architecture

- `types.ts`, `constants.ts`, `catalog.ts`, `storage.ts`: Core domain definitions, 5 Chambers, 4 Gungeoneers, 24 Guns, 21 Passives, 10 Active Items, 12 Synergies, 22 Gundead, 8 Boss Encounters (9 boss actors), 3 Shrines, 2 NPCs, and persistent Hegemony Credit / Ammonomicon storage.
- `dungeonGen.ts`, `pathfinding.ts`, `breach.ts`: Seeded Mulberry32 5-Chamber generator with non-rectangular room cutouts, enterable Secret Rooms, Shrine/NPC rooms, zero-alloc BFS `RoomFlowField`, LOS raycasting, and Walkable Breach simulation.
- `simulation.ts`, `enemyAi.ts`, `bossAi.ts`: Pure deterministic simulation covering continuous beams, charge/melee deflection, empty-gun throws, 50/50 dodge-roll i-frames, burn meter, pitfall animation, goop chemistry (Fire/Water/Poison/Oil/Electric-Water), Chest Mimics & Fuses, Shrines, NPCs, Curse/Jammed scaling, tumbling `× _ ×` corpses, and all 8 Boss Encounters.
- `art.ts`, `biomeArt.ts`, `worldRenderer.ts`, `entityRenderer.ts`, `pixelVfx.ts`, `fxOverlay.ts` & `assets/`: 9 compiled 2× HiDPI pixel-art sprite sheets (`yarn assets:build --game enter-the-gungeon`), 5-Chamber biome architecture, 6-way multi-frame Gungeoneers, persistent corpses, pooled pixel-art explosions/fireballs/beams/goop/mags, and dynamic torch/muzzle floor lighting.
- `hud.ts`, `gunWheel.ts`, `ammonomicon.ts`, `overlays.ts`: Zero-churn 16:9 HUD with tall gun-typed vertical clip/beam gauge, blue-arrow Synergy badges, sprite pickup banners, Slow-Mo Gun Wheel (`18%` timescale), interactive 5-tab Pause Ammonomicon book, `~11°` tilted comic Boss Intro cards, translucent silhouette Full Map, and authentic `YOU DIED` / Victory ledgers.
- `audio.ts` & `assets/audio/`: Bounded-RAM `SoundBank` Web Audio controller with **124 compiled MP3 clips** (`yarn audio:build --game enter-the-gungeon`) including 10 Doseone-authentic stereo music loops, synced combat percussion layering, slow-mo lowpass filter, 3 continuous beam loops, fire crackle, per-class firearm & reload foley, enemy/boss vocals, and EtG UI foley.
- `scene.ts`, `debugHandle.ts`, `index.ts`: Excalibur `Scene` controller with tight action follow camera (`1.55×` standard / `1.32×` boss / `1.22×` Breach), aim-lead (`±52px`), recoil kick, dual-channel PC KBM + Xbox Gamepad routing, rumble, full lifecycle cleanup, and deterministic `GameDebugHandle` + telemetry.
