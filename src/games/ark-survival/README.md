# ARK: Survival Evolved (`ark-survival`)

3D prehistoric island survival & dinosaur taming adventure built with **Babylon.js (`@babylonjs/core`)** for Xbox TV (`1280×720` 10-foot UI) and desktop browsers.

## Core Loop

1. **Awaken & Gather on South Beach**: Inspect your glowing cyan wrist **Specimen Implant**, punch palm trees, pick beach stones, forage berry bushes, and stay hydrated via fresh water, rain, or a refillable **Waterskin**.
2. **Unlock 16 Engrams, Allocate Stats & Build Base**: Open your holographic hex-grid **Specimen Implant** to spend **Stat Points** (`Health`, `Stamina`, `Weight`, `Melee`), learn 16 Engrams (`Stone Pick`, `Stone Hatchet`, `Torch`, `Waterskin`, `Campfire`, `Wooden Spear`, `Wooden Club`, `Bola`, `Thatch Hut`, `Storage Box`, `Hide Armor`, `Slingshot`, `Parasaur Saddle`, `Wood Shelter`, `Tranq Bow`, `Apex Saddle`), rotate/demolish structures, expand carry capacity with **Storage Boxes**, and establish sheltered **Thatch Hut** or **Wood Shelter** respawn beds.
3. **Carcass Harvesting & Asymmetric Tools**: Slain wild dinosaurs drop harvestable carcasses—the **Stone Pick** favors Flint, Thatch, and Raw Meat while the **Stone Hatchet** favors Wood, Stone, and Hide.
4. **Bola Snare & High-Efficiency Knockout Taming**: Snare agile creatures with the **Bola** (Slot 7), build Torpor with the Club, Slingshot, or Tranq Bow (with automatic Slot-4 ammo fallback), then feed **Raw Meat** (higher Taming Effectiveness than Cooked Meat) or **Mejoberries** plus **Narcotics** to earn bonus tamed levels.
5. **Ride Mounts, Set Stances & Track on the Island Map**: Equip saddles to ride **Parasaurs**, **Triceratops**, **Raptors**, and **T-Rexes** with role-based mounted harvesting and species specials (**Predator Ping**, **Horned Charge**, **Leap Pounce**, **Apex Roar**). Toggle between **1st-person** and **3rd-person** views, assign per-dino **Passive / Neutral / Aggressive** stances, and plot routes on the live **2D Island Tactical Map**.
6. **Survive Weather, Defeat the Obelisk Guardian & Ascend**: Brave dynamic **Clear / Rain / Fog** weather, night chill, overheating, encumbrance, fall damage, and venomous Dilophosaurs; claim continuous **Supply Beacons** for **3 Island Artifacts**, summon and defeat the **Alpha Rex Obelisk Guardian** at the North Obelisk, and Ascend (with Endless Sandbox continuation).

## Controls

All input routes strictly through `src/shared/input.ts` (`SharedInput`).

| Action                                          | Xbox Gamepad       | Keyboard & Mouse                               |
| :---------------------------------------------- | :----------------- | :--------------------------------------------- |
| Move / Steer Mount                              | Left Stick (`LS`)  | `WASD` / Arrows                                |
| Look / Orbit Camera                             | Right Stick (`RS`) | Mouse (Click Canvas for Pointer Lock)          |
| Primary Attack / Harvest / Shoot / Place        | `RT`               | `Left Click`                                   |
| Aim / Throw Spear / Dino Special                | `LT`               | `Right Click` or `E`                           |
| Jump / Mount Hop / Confirm                      | `A`                | `Space` / `Enter`                              |
| Sprint (Hold)                                   | Hold `LB` or `LS`  | Hold `Shift`                                   |
| Interact / Forage / Drink / Feed / Cook / Loot  | `X`                | `R` or `X`                                     |
| Mount / Dismount / Feed Narcotic / Demolish     | `Y`                | `Q`                                            |
| Cycle 7-Slot Hotbar (incl. Bola) / Rotate Build | `RB` / `D-Pad ← →` | `F` / Mouse Wheel / `2` & `4` (`Q`/`E` rotate) |
| Implant Menu (Stats / Craft / Engrams / Map)    | `B` or `D-Pad ↑`   | `B` / `1`                                      |
| Whistle Tamed Pack (Follow / Stay)              | `D-Pad ↓`          | `3`                                            |
| Toggle 1st / 3rd-Person Camera                  | Click `RS`         | `V`                                            |
| Pause / Cancel Placement / Close Overlay        | `Menu` / `View`    | `Esc`                                          |

## Architecture

- `types.ts` / `constants.ts`: Immutable snapshot contracts, 7-slot hotbar, 16 Engrams, 19 crafting recipes, stat/weight tables, and 24-hour clock helpers.
- `worldData.ts`: Deterministic `220m × 220m` island heightfield, exported `sampleCoastRadius` shoreline & `sampleRiverCenterZ` river, 4 biomes (`South Beach`, `Emerald Jungle`, `Highland Ridge`, `Obelisk Plateau`), distant Red/Blue horizon Obelisks, resource nodes, and 16-dino ecosystem.
- `storage.ts`: Backward-compatible versioned `localStorage` persistence (`slxg.ark-survival.save.v1`) storing survivor stats, Waterskin/Bola counts, structures (`thatch-hut`, `wood-shelter`, `storage-box`, `campfire`), tamed dino stances, weather, and boss progress.
- `simulation.ts`: Pure headless `ArkSimulation` handling vitals, weight/encumbrance, overheating/cold, weather, fall damage, injury, carcass harvesting, Bola snares, high-efficiency TE% taming, dino ecology/herds/obstacle steering, stances, Obelisk Guardian boss encounter, and continuous Sandbox beacons.
- `audio.ts`: Compiled Web Audio `SoundBank` engine backed by **49 locally-generated `.mp3` clips** (`assets/audio.generated.ts`: 5 adaptive ACE-Step music tracks, 5 spatial proximity ambience/campfire/obelisk loops, 4 stingers, and 35 TangoFlux dino vocals/foley/UI SFX) with stereo panning, ducking, reverb send, and Pause mute toggle.
- `modelCatalog.ts`: Managed loader for all **23 compiled Blender `.glb` assets** (`assets/models.generated.ts`: 6 dinosaurs, 2 landmarks, 3 structures, 4 biome props, and all 8 held first-person tools) with strict `4`/`2` light caps.
- `worldBuilder.ts`: Procedural IBL `environmentTexture`, tiled terrain micro-detail, strict `<= 4` active lights with warm flickering firelight pools, `ThinInstance` foliage/pebbles/contact shadows, animated rippling ocean + organic coastline foam, distant Red/Blue Obelisks, night starfield, clouds, soaring Pteranodons, and rain/fog VFX.
- `entities3d.ts`: Articulated PBR-tinted dinosaurs with contact shadows, KO lavender motes, slumped carcasses, Bola rope snares, Boss aura, sculpted 1P arms + glowing cyan diamond Specimen Implant wake-up inspect, all 8 compiled `.glb` held tools, articulated 3rd-person survivor/rider, and pooled directional VFX.
- `hud.ts`: Scaled `1280×720` holographic hex-grid Implant HUD (`0` `backdrop-filter`, `0` steady-state DOM churn), 6-icon high-contrast vitals stack (XP/Level-Up `+`, Weight, Water, Food, Stamina, Health), 7 bottom-left status icons, acid-green venom vignette, 7-slot hotbar, pooled left-side harvest feed, compact right-aligned Dino Scan (TE%/Stance/Bola), Alpha Rex Boss HP bar, Survivor Stat Allocation, per-dino Stance controls, live 2D SVG Island Tactical Map, and Pause Audio Mute toggle with dual KBM/Xbox prompts.
- `sceneController.ts` & `index.ts`: 1st-person & 3rd-person camera controller, spatial audio loop sync, pointer-lock lifecycle, gamepad rumble, `GameDebugHandle`, and `mountArkSurvival`.

## Debug Actions (`window.__GAME_DEBUG__`)

Available in dev mode, `VITE_ENABLE_DEBUG=true`, or `?debug=1`:

- `startGame()`, `freezeSim(enabled?)`, `stepFrame(dt?)`, `resetRun()`, `resetVisualPhase()`, `returnToLauncher()`
- `setPose(x, y, z, yaw?, pitch?)`, `setPlayerPose(...)`, `teleport(presetOrX, z?, yaw?, pitch?)`
- `setTime(minutes)`, `setTimeOfDay(minutes)`, `setWeather(weather)`, `setCameraView(view)`, `toggleAudioMute()`
- `setPaused(paused)`, `setPause(paused)`, `togglePause()`, `setInputMode(mode)`
- `openImplant(tab?)`, `closeImplant()`, `grantStarterKit()`, `clearToast()`, `clearToasts()`
- `spawnDino(species?, x?, z?, knockedOut?, tamed?)`, `knockoutNearest()`, `tameNearest()`, `mountNearest()`, `summonBoss()`
- `setupTameScene(species?)`, `setupMountedScene(species?)`, `setupNightCampScene()`, `triggerAscension()`, `triggerDeath()`
