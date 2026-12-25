# Teardown (`teardown`)

3D voxel demolition and heist planning sandbox built with **Babylon.js (`@babylonjs/core`)** for Xbox TV & desktop browsers.

## Heist Loop & Missions

1. **Act I — Planning Phase (Unlimited Time):** Survey the compound with the **Tactical Blueprint Map**, smash shortcuts through brick and timber walls, melt steel vault bars with the **Blowtorch**, span canals and balconies with the **Plank Gun**, paint hi-vis yellow route arrows with the **Spray Can**, carry explosive **Propane Tanks** next to concrete barriers, and pre-stage the **Heavy Dump Truck** or **Red Sports Car** along your getaway line.
2. **Automatic Pre-Alarm Prep Snapshot:** The instant the first alarm trips (or manually from the Pause menu), your entire engineered world—carved holes, planks, spray trails, staged vehicles, and ammo—is snapshotted so **Retry From Prep** lets you re-run the 60-second sprint with zero frustration.
3. **Act II — 60s Alarm Escape (`90s` Relaxed Toggle):** Stealing an alarm-wired target (or destroying the wall behind its blinking red Alarm Box) fires the klaxon, shifts the soundtrack into 132 BPM driving heist percussion, and starts the countdown—with a sweeping overhead red security searchlight in the final 15 seconds. Grab every required target and reach the cyan-lit **Escape Van** before `0.0s`.
4. **3 Heist Locations + Sandbox Mode:**
   - **Lee Chemicals** (_The Login Devices_) — Golden-hour misty Nordic brick warehouses & industrial yard (3 Required + 1 Optional).
   - **West Point Marina** (_Dockside Smuggle_) — Overcast coastal canal, broken steel truss bridge, and steel-barred boathouse vault (4 Required + 2 Optional).
   - **Villa Gordon** (_Fine Arts_) — Sunset cantilevered concrete-and-glass two-story estate with courtyard pool and balcony staging container (5 Required + 2 Optional).
   - **Sandbox Toggle** — Infinite ammo/charges and alarms disabled for pure voxel demolition.

## Controls

All gameplay and UI controls route through `src/shared/input.ts` (`SharedInput`), with dynamic Xbox SVG / PC keycap prompts.

| Action                                                 | Xbox Gamepad              | Keyboard & Mouse                    |
| :----------------------------------------------------- | :------------------------ | :---------------------------------- |
| Move / Drive Steer                                     | Left Stick (`LS`)         | `W A S D` / Arrow Keys              |
| Look / Aim                                             | Right Stick (`RS`)        | Pointer-Lock Mouse (`Click` canvas) |
| Use Tool / Vehicle Gas                                 | `RT`                      | `Left Click`                        |
| Grab-Throw Propane / Cancel Plank / Brake-Reverse      | `LT`                      | `Right Click` / `E`                 |
| Jump / Vehicle Handbrake                               | `A`                       | `Space`                             |
| Crouch / Duck                                          | `B`                       | `B` / `Backspace`                   |
| Steal Target / Drive-Exit Vehicle / Escape             | `X`                       | `X` / `R`                           |
| Tactical Blueprint Map                                 | `Y`                       | `Q`                                 |
| Cycle 7 Tools                                          | `LB` / `RB`               | `Shift` / `F`                       |
| Quick-Equip Core 4 (Sledge / Shotgun / Planks / Bombs) | `D-Pad` (`U`/`R`/`D`/`L`) | `1` / `2` / `3` / `4`               |
| Pause / Resume                                         | `Menu` / `View`           | `Esc`                               |

## Architecture

- `constants.ts` / `types.ts`: Shared contracts, `72×20×72` voxel grid (`0.75m` cells, 36 chunks), 7-tool roster, and HUD/simulation types.
- `voxelWorld.ts`: Flat-array `Uint8Array` destructible voxel grid, 3D DDA raycast, spherical demolition carving, dirty-chunk tracking, and lossless prep snapshots.
- `levels.ts`: Procedural architecture builders for **Lee Chemicals**, **West Point Marina**, and **Villa Gordon**.
- `simulation.ts`: Pure headless `TeardownSimulation` driving movement, `0.82m` auto-step, diagonal plank collision, 7 demolition/engineering tools, vehicle ramming physics, propane chain detonations, fire propagation, and 1–3★ scoring.
- `storage.ts`: Versioned `localStorage` persistence (`silly-little-xbox-games:teardown:v1`).
- `audio.ts`: Material-matched procedural Web Audio demolition SFX, continuous blowtorch/foam/engine loops, and two-phase heist music.
- `modelCatalog.ts`: Managed loader for all 12 compiled Blender `.glb` assets (`assets/models.generated.ts`).
- `voxelMeshBuilder.ts` & `worldRenderer.ts`: Face-culled flat-shaded unindexed chunk meshing with baked vertex AO, translucent glass pass, 4-light budget, horizon silhouettes, escape van beacon, and sweeping final-15s searchlight.
- `entities3d.ts`: First-person camera viewmodel rig, drivable vehicles, heist targets & alarm wires, pooled planks, and `ThinInstance` spray arrows / tumbling voxel debris / explosion FX.
- `blueprintMap.ts` & `hud.ts`: Scaled `1280×720` live HUD, 7-slot tool hotbar, top-down live architectural blueprint map, and controller-navigable Title / Pause / Victory / Failed overlays.
- `sceneController.ts` & `index.ts`: `UniversalCamera` (1st-person + 3rd-person vehicle chase cam), pointer lock & mouse look guardrails, gamepad rumble/camera shake, `GameDebugHandle`, and `mountTeardown`.

## Debug Actions (`window.__GAME_DEBUG__`)

Available in dev mode, `VITE_ENABLE_DEBUG=true`, or `?debug=1`:

- `freezeSim(enabled?)`, `stepFrame(dt?)`, `resetVisualPhase()`, `clearToast()`
- `startMission(missionId?, sandbox?)` / `startGame(...)`, `selectTitleMission(missionId)`, `selectMission(missionId)`
- `toggleSandbox(enabled?)`, `toggleRelaxedTimer(enabled?)`
- `selectTool(toolId)` / `equipTool(toolId)`, `setPose(x, y, z, yaw?, pitch?)`
- `triggerExplosion(x, y, z, radius?, strength?)` / `detonateAt(...)`
- `placePlank(ax, ay, az, bx, by, bz)`, `addSprayArrow(x, y, z, yaw?, isArrow?)` / `addSpray(...)`
- `triggerAlarm(reason?)`, `setAlarmTime(seconds)`, `collectTarget(idOrIndex?)`
- `enterVehicle(vehicleId?)`, `exitVehicle()`, `savePrepSnapshot()`, `retryFromPrep()`
- `setPaused(paused)` / `togglePause()`, `setMapOpen(open)` / `toggleMap()`, `setInputMode(mode)`
- `completeMission()`, `triggerFail(reason?)`, `resetRun()`, `returnToLauncher()`
