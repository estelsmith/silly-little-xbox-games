# ARK: Survival Evolved (`ark-survival`)

3D prehistoric island survival & dinosaur taming adventure built with **Babylon.js (`@babylonjs/core`)** for Xbox TV (`1280×720` 10-foot UI) and desktop browsers.

## Core Loop

1. **Awaken & Gather on South Beach**: Punch palm trees, pick beach stones, forage berry bushes, and wade into fresh water to stay hydrated.
2. **Unlock Engrams & Craft**: Open your holographic cyan **Implant Menu** to learn Engrams (`Stone Pick`, `Stone Hatchet`, `Torch`, `Campfire`, `Wooden Spear`, `Wooden Club`, `Thatch Hut`, `Hide Armor`, `Slingshot`, `Parasaur Saddle`, `Tranq Bow`, `Apex Saddle`) and place Campfires & sheltered Thatch Hut respawn beds.
3. **Knock Out & Tame Dinosaurs**: Build Torpor on wild **Dodos**, **Parasaurs**, **Dilophosaurs**, **Triceratops**, **Raptors**, and the Highland **T-Rex** using the Club, Slingshot, or Tranq Bow; feed Mejoberries or Meat (plus Narcotics to keep them asleep) until tamed.
4. **Ride Mounts & Command Your Pack**: Equip saddles to ride Parasaurs, Trikes, Raptors, and T-Rexes with a smooth 3rd-person chase camera and species specials (**Predator Ping**, **Horned Charge**, **Leap Pounce**, **Apex Roar**), and whistle your tribe pack between **Follow** and **Stay**.
5. **Survive Night & Ascend the Obelisk**: Stay warm by Campfires or held Torches through freezing moonlit nights, claim descending **Supply Beacons** (or defeat the Apex T-Rex) for **3 Island Artifacts**, and activate the northern **Alien Obelisk** for Ascension (with Endless Sandbox continuation).

## Controls

All input routes strictly through `src/shared/input.ts` (`SharedInput`).

| Action                                          | Xbox Gamepad       | Keyboard & Mouse                      |
| :---------------------------------------------- | :----------------- | :------------------------------------ |
| Move / Steer Mount                              | Left Stick (`LS`)  | `WASD` / Arrows                       |
| Look / Orbit Camera                             | Right Stick (`RS`) | Mouse (Click Canvas for Pointer Lock) |
| Primary Attack / Harvest / Shoot / Place        | `RT`               | `Left Click`                          |
| Aim / Throw Spear / Dino Special                | `LT`               | `Right Click` or `E`                  |
| Jump / Mount Hop / Confirm                      | `A`                | `Space` / `Enter`                     |
| Sprint (Hold)                                   | Hold `LB`          | Hold `Shift`                          |
| Interact / Forage / Drink / Feed / Cook / Loot  | `X`                | `R` or `X`                            |
| Mount / Dismount Dino / Feed Narcotic           | `Y`                | `Q`                                   |
| Cycle 6-Slot Hotbar                             | `RB` / `D-Pad ← →` | `F` / Mouse Wheel / `4` & `2`         |
| Implant Menu (Craft / Engrams / Dinos / Island) | `B` or `D-Pad ↑`   | `B` / `1`                             |
| Whistle Tamed Pack (Follow / Stay)              | `D-Pad ↓`          | `3`                                   |
| Pause / Cancel Placement / Close Overlay        | `Menu` / `View`    | `Esc`                                 |

## Architecture

- `types.ts` / `constants.ts`: Immutable snapshot contracts, resource/engram/recipe/species catalogs, and 24-hour clock helpers.
- `worldData.ts`: Deterministic `220m × 220m` island heightfield, 4 biomes (`South Beach`, `Emerald Jungle`, `Highland Ridge`, `Obelisk Plateau`), shallow turquoise river, resource nodes, and 16-dino ecosystem.
- `storage.ts`: Versioned `localStorage` persistence (`slxg.ark-survival.save.v1`).
- `simulation.ts`: Pure headless `ArkSimulation` handling vitals, temperature, gathering, crafting, placement, dinosaur AI, taming, riding, beacons, death recovery, and Obelisk ascension.
- `audio.ts`: Adaptive Web Audio synthesizer (`explore`, `night`, `combat`, `obelisk` music modes + species vocalizations & crafting/harvest SFX).
- `modelCatalog.ts`: Managed loader for all 12 compiled Blender `.glb` assets (`assets/models.generated.ts`) with strict 4/2 light caps.
- `worldBuilder.ts`: Flat-shaded unindexed terrain, 4-light 24-hour atmosphere, Alien Obelisk sky beam & rings, instanced resource nodes, structures, beacons, and placement ghost.
- `entities3d.ts`: Articulated low-poly dinosaurs with 4 ARK color-region variants, saddles & rider silhouette, knockout sleep stars, roar shockwaves, 1st-person wrist-implant + tool viewmodel, projectiles, and pooled particles.
- `hud.ts`: Scaled `1280×720` holographic cyan Implant HUD, 5-icon vitals stack, dino scan bracket, mount vitals, 6-slot hotbar, compass, and overlays (dual KBM/Xbox prompt switching).
- `sceneController.ts` & `index.ts`: First-person & 3rd-person mounted chase camera, pointer-lock lifecycle, gamepad rumble, `GameDebugHandle`, and `mountArkSurvival`.

## Debug Actions (`window.__GAME_DEBUG__`)

Available in dev mode, `VITE_ENABLE_DEBUG=true`, or `?debug=1`:

- `startGame()`, `freezeSim(enabled?)`, `stepFrame(dt?)`, `resetRun()`, `resetVisualPhase()`, `returnToLauncher()`
- `setPose(x, y, z, yaw?, pitch?)`, `setPlayerPose(...)`, `teleport(presetOrX, z?, yaw?, pitch?)`
- `setTime(minutes)`, `setTimeOfDay(minutes)`, `setPaused(paused)`, `setPause(paused)`, `togglePause()`, `setInputMode(mode)`
- `openImplant(tab?)`, `closeImplant()`, `grantStarterKit()`, `clearToast()`, `clearToasts()`
- `spawnDino(species?, x?, z?, knockedOut?, tamed?)`, `knockoutNearest()`, `tameNearest()`, `mountNearest()`
- `setupTameScene(species?)`, `setupMountedScene(species?)`, `setupNightCampScene()`, `triggerAscension()`, `triggerDeath()`
