# Primal Survival (`primal-survival`)

3D prehistoric island survival & dinosaur taming adventure on **Primeval Isle**, built with **Babylon.js (`@babylonjs/core`)** for Xbox TV (`1280×720` 10-foot UI) and desktop browsers.

## Core Loop

1. **Awaken, Gather & Dive on South Beach**: Inspect your glowing cyan **Wrist Codex**, punch palm trees, pick beach stones, forage berry bushes for **Sweetberries** and **Drowsyberries**, stay hydrated via fresh water, rain, or a refillable **Waterskin**, and dive below the coastal shelf (`Oxygen` vital) to harvest seabed **Silica Pearls** while evading patrolling **Megalodons**.
2. **Unlock 28 Blueprints, Modular Snap Bases & Metal Tier**: Open your holographic hex-grid **Wrist Codex** to spend **Stat Points** across 5 attributes (`Health`, `Stamina`, `Oxygen`, `Weight`, `Melee`), learn 28 Blueprints (`Stone Pick` through `Metal Pick`, `Metal Hatchet`, `Metal Pike`, `Crossbow`, and `Flak Armor`), snap **Foundations**, **Walls**, **Doorframes** (interactive swinging doors), and **Roofs** across `Thatch` / `Wood` / `Stone` tiers for the enclosed **Home** shelter buff, and manage real fuel-burning **Campfires**, **Mortar & Pestles**, **Refining Forges**, **Smithies**, and **Storage Boxes** via the 3-column **Container Transfer** UI.
3. **Asymmetric Harvesting, Tool Durability & Spoilage**: Slain wild dinosaurs drop harvestable carcasses—Picks favor Flint, Metal Ore, Thatch & Raw Meat while Hatchets favor Wood, Stone & Hide. Track hotbar **durability/fuel strips**, live **Raw & Cooked Meat spoilage timers**, retrieve stuck thrown spears, repair worn tools directly in the Codex, and turn spoiled meat + Drowsyberries into **Sedatives** and **Flintpowder** at a Mortar & Pestle.
4. **Passive & High-Efficiency Knockout Taming Across 11 Species**: Hand-feed docile **Dodos** passively with **Sweetberries**, or **Bola**-snare and knock out **Parasaurs**, **Dilophosaurs**, **Triceratops**, **Raptors**, **T-Rexes**, **Pteranodons** (3D stamina flight + Barrel Roll), **Stegosauruses** (3 swappable plate modes), **Ankylosauruses** (`-75%` metal carry weight), **Carnotauruses** (bleed headbutt), and ocean **Megalodons**—then open a tame's Inventory (`X`/`R`) to transfer gear & select exact per-species Dino Stat upgrades (`HP`/`Stam`/`Weight`/`Melee`) in the 3-column Container center column.
5. **7-Sector Tactical Whistle Wheel, Field Journals & Artifact Cave**: Hold the 7-sector holographic **Whistle Radial Wheel** (`Follow All`, `Stop All`, `Attack Target`, `Move To`, `Passive`, `Neutral`, `Aggressive`), discover **5 Field Journals** across Primeval Isle for stacking `2× XP` boosts & Lore Codex entries, and brave the northwest Highland **Artifact Cave** gauntlet.
6. **Survive Weather, Defeat the Obelisk Guardian & Ascend**: Brave dynamic **Clear / Rain / Fog** weather with lightning, night chill, overheating, dehydration, Torpor, and timed **Death Caches**; gather **3 Island Artifacts**, summon and defeat the **Alpha Rex Obelisk Guardian** at the North Green Obelisk, and Ascend (with Endless Sandbox continuation).

## Controls

All input routes strictly through `src/shared/input.ts` (`SharedInput`).

| Action                                          | Xbox Gamepad                                       | Keyboard & Mouse                                           |
| :---------------------------------------------- | :------------------------------------------------- | :--------------------------------------------------------- |
| Move / Steer Mount / Swim                       | Left Stick (`LS`)                                  | `WASD` / Arrows                                            |
| Look / Orbit Camera                             | Right Stick (`RS`)                                 | Mouse (Click Canvas for Pointer Lock)                      |
| Primary Attack / Harvest / Shoot / Place        | `RT`                                               | `Left Click`                                               |
| Aim (Draw Charge) / Throw Spear / Dino Special  | `LT`                                               | `Right Click` or `E`                                       |
| Jump / Swim Up / Mount Hop / Confirm            | `A`                                                | `Space` / `Enter`                                          |
| Sprint (Surface & Land)                         | Hold `LB` or `LS`                                  | Hold `Shift`                                               |
| Crouch (Stealth — Decoupled from Interact)      | `LB + Y`                                           | `Shift + Q`                                                |
| Dive Underwater / Pteranodon Descend            | Hold `B`                                           | Hold `B`                                                   |
| Interact / Container / Mount Inv / Passive Feed | `X`                                                | `R` or `X`                                                 |
| Ride Mount / Dismount / Feed Sedative           | `Y`                                                | `Q`                                                        |
| Demolish Structure (50% Refund)                 | Hold `Y`                                           | Hold `Q`                                                   |
| Cycle 7-Slot Hotbar (incl. Bola) / Rotate Build | `RB` / `D-Pad ← →`                                 | `F` / Mouse Wheel / `2` & `4` (`Q`/`E` rotate)             |
| Codex Menu / Cycle Modular Build Tier           | `B` or `D-Pad ↑` (`D-Pad ↑` while build)           | `B` / `1` (`1` cycles Thatch/Wood/Stone tier)              |
| Codex Tool Repair / Drop Heavy Item (-5)        | `RT` (Repair) / `X` (Drop Heavy)                   | Click Repair / `R` or `X` (Drop Heavy)                     |
| 3-Column Container Navigation                   | `D-Pad ←→` Col · `↑↓` Row · `A` Act · `LB/RB` Tabs | `A`/`D` Col · `W`/`S` Row · `Enter` Act · `Shift`/`F` Tabs |
| Whistle Pack (Tap) / 7-Sector Whistle Wheel     | `D-Pad ↓` (Hold for Wheel)                         | `3` (Hold for Wheel)                                       |
| Toggle 1st / 3rd-Person Camera                  | `LB + D-Pad ↓`                                     | `Shift + 3`                                                |
| Pause / Cancel Placement / Close Overlay        | `Menu` / `View`                                    | `Esc`                                                      |

Starting a new game over an existing save and releasing a tamed dinosaur each need a second press to confirm.

## Architecture

- `types.ts` / `constants.ts`: Immutable snapshot contracts, 7-slot hotbar with durability, 19 resources (`sweetberry`, `drowsyberry`, `sedative`, `flintpowder`, etc.), 28 Blueprints, 35 crafting recipes, 11 dino species, 11 structure kinds, 5 survivor attributes, and 4 dino attributes.
- `worldData.ts`: Deterministic `220m × 220m` Primeval Isle heightfield with deep coastal ocean shelf (`-5.5m`), 4 biomes (`South Beach`, `Emerald Jungle`, `Highland Ridge`, `Obelisk Plateau`), distant Red/Blue horizon Obelisks, Highland `metal-node` & seabed `silica-pearl` nodes, **5 Field Journals**, **Artifact Cave**, and 25-dino ecosystem.
- `storage.ts`: Versioned `localStorage` persistence (`slxg.primal-survival.save.v1`) storing survivor vitals (`oxygen`, `torpor`), `cameraView`, discovered Field Journals, `2× XP` timer, tool durability, modular structures & station inventories/fuel, tamed dino XP/stats/inventories, weather, and boss progress.
- `survivalSystems.ts` & `simulation.ts`: Pure headless survival simulation handling 3D underwater swimming & Oxygen, Player Torpor & Crouch, food spoilage, fuel-burning Campfire/Forge & Mortar/Smithy stations, `3.2m` modular snap-grid bases & `Home` shelter buff, weight-safe Container Transfer, Metal tier & tool durability, Passive & KO taming, Pteranodon flight, Stego plate modes, Anky metal reduction, Carno bleed, Megalodon patrols, tactical whistles, Field Journals, and Artifact Cave.
- `audio.ts`: Compiled Web Audio `SoundBank` engine backed by **89 locally-generated `.mp3` clips** (`assets/audio.generated.ts`: 4 ACE-Step music tracks for the title, combat, obelisk and boss, 10 ambience/weather/underwater/fire/heartbeat loops, 7 stingers incl. Dawn/Dusk/Field Journal, and 68 dino vocals/foley/UI SFX; exploration has no music, only the biome ambience) with dynamic underwater low-pass muffle, stereo panning, ducking, reverb send, and Pause mute toggle.
- `modelCatalog.ts`: Two-tier sliding-window loader for all **41 compiled Blender `.glb` assets** (`assets/models.generated.ts`: all 11 dinosaurs with articulated glTF animations, 3 landmarks incl. Field Journal ruins, 7 structures/stations, 4 biome props, sculpted voxel-remeshed survivor hands & 3P survivor body, and held tools, weapons & foods) with strict `4`/`2` light caps, Tier-1 critical vista/spawn prefetching overlapped with terrain setup, and non-blocking Tier-2 background streaming with on-demand `prioritize()`.
- `worldBuilder.ts`: Procedural IBL `environmentTexture`, player-centered `1024×1024` PCF directional `ShadowGenerator`, strict `<= 4` active lights with balanced burnt-amber firelight, underwater teal-cobalt fog/caustics/bubbles, rainstorm lightning, modular snap bases & swinging doors, Artifact Cave, Field Journal ruins, and grounded Death Cache backpack.
- `entities3d.ts`: Unfrozen PBR-tinted dinosaurs with glTF animation playback (`Roar`, `FrillFlare`, `WingFlap`, `Stride`, `Charge`), soft radial-alpha contact shadows, ADS bow/crossbow pullback & string tension, stuck retrievable thrown spears, 3rd-person equipped tools, and pooled directional VFX.
- `hudStyles.ts` / `hudMap.ts` / `hudCodex.ts` / `hud.ts`: Modular `1280×720` holographic hex-grid HUD (`0` `backdrop-filter`, `0` steady-state DOM churn), conditional Oxygen & Player Torpor vitals, live Raw/Cooked Meat spoilage countdown chips, 10 status badges (`Home`, `2× XP`, `Crouch`), 5 screen-edge vignettes, `3px` hotbar durability/fuel strips, crimson `×` hitmarker, ADS tension brackets, 6-slot pooled floating damage/torpor numbers, 3-column focusable Container Transfer UI (Player ↔ Center Recipes/Fuel/Dino Stats ↔ Storage), Codex Repair/Drop Heavy actions & scroll-fold cue, dark-silhouette locked Blueprints, Field Journal Dossier banner & Lore Codex, live 2D SVG Island Tactical Map, and 7-sector Whistle Radial Wheel.
- `sceneController.ts` & `index.ts`: 1st-person & 3rd-person camera controller, spatial audio & weather/underwater loop sync, Whistle Wheel & Container Transfer input routing via `SharedInput`, pointer-lock lifecycle, gamepad rumble, `GameDebugHandle`, and `mountPrimalSurvival`.

## Debug Actions (`window.__GAME_DEBUG__`)

Available in dev mode, `VITE_ENABLE_DEBUG=true`, or `?debug=1`:

- `startGame()`, `freezeSim(enabled?)`, `stepFrame(dt?)`, `resetRun()`, `resetVisualPhase()`, `returnToLauncher()`
- `setPose(x, y, z, yaw?, pitch?)`, `setPlayerPose(...)`, `teleport(presetOrX, z?, yaw?, pitch?)`
- `setTime(minutes)`, `setTimeOfDay(minutes)`, `setWeather(weather)`, `setCameraView(view)`, `toggleAudioMute()`
- `setPaused(paused)`, `setPause(paused)`, `togglePause()`, `setInputMode(mode)`
- `openCodex(tab?)`, `closeCodex()`, `grantStarterKit()`, `clearToast()`, `clearToasts()`
- `spawnDino(species?, x?, z?, knockedOut?, tamed?)`, `knockoutNearest()`, `tameNearest()`, `mountNearest()`, `summonBoss()`
- `setupTameScene(species?)`, `setupMountedScene(species?)`, `setupNightCampScene()`, `setupUnderwaterScene()`, `setupContainerScene()`, `setupWhistleWheelScene()`, `setupFlightScene()`, `discoverFieldJournal(journalId?)`, `triggerAscension()`, `triggerDeath()`
