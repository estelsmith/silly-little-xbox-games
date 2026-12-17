# Night of the Shape

A single-player 3D atmospheric stealth-slasher built with **Babylon.js (`@babylonjs/core`)** and headless **Blender** 3D assets. Creep through a foggy October 31st suburban neighborhood as a pale-masked slasher in dark mechanic coveralls, stalk unsuspecting townspeople going about their evening routines behind privet hedges and parked station wagons, and pick them off one by one with your kitchen knife.

## Gameplay Loop

- **Stalk the Neighborhood**: Explore **Hollowbrook**, a moonlit suburban block with colonial & craftsman houses, sodium-amber streetlamps, carved porch jack-o'-lanterns, autumn oaks, parked 1970s station wagons, privet hedges, and a quiet neighborhood park.
- **Townspeople Routines & AI**: Eight townspeople walk along sidewalks, pause on park benches, and visit house porches. They react to sightlines, footsteps, and nearby screams—moving between `routine_walk`, `routine_idle`, `suspicious` (`?`), and `fleeing` (`!`).
- **Silent Ambush vs. Chase**:
  - **Unaware Target**: Creeping up silently and slashing triggers an instant **Silent Ambush** takedown with a cinematic 3rd-person **Kill Cam** cycling across 3 choreographies (_Rib Lift_, _Head-Tilt Slash_, and _Back Lunge_).
  - **Spotted / Fleeing Target**: Alerted townspeople sprint away in panic and take **2 slashes** to eliminate (first hit wounds them, second hit finishes the chase).
- **Stalking Sense**: Hold **Stalk** (`LT` / `LB` / `Shift` / `E`) to silence footsteps, hide your Dead by Daylight-style red stain, tilt your head menacingly, zoom the shoulder camera in, and reveal nearby townspeople's ground auras through the fog.
- **Dual Camera Perspective**: Starts in **First-Person Killer** view with your gleaming kitchen knife held upright; press `Y` / `Q` anytime to toggle **Third-Person Stalker** view.

## Controls

| Action                  | Xbox Gamepad     | Keyboard / Mouse                           |
| :---------------------- | :--------------- | :----------------------------------------- |
| Walk / Creep            | Left Stick       | `WASD` / Arrow Keys                        |
| Look / Orbit Camera     | Right Stick      | Click for Pointer Lock or Right-Click Drag |
| Kitchen Knife Slash     | `RT` / `X`       | Left Click / `R` / `X`                     |
| Stalk (Silent + Sense)  | Hold `LT` / `LB` | Hold `Shift` / `E`                         |
| Toggle 3rd / 1st Person | `Y`              | `Q`                                        |
| Pause / Resume          | `Menu` / `View`  | `Escape`                                   |

## Architecture

- `config.ts`: Town dimensions, movement/combat/AI constants, house & prop placements, patrol waypoints, and the 8 townsperson specs.
- `townMap.ts`: Static AABB/circle collider construction, circle-vs-world movement resolution, sightline raycasting (`hasLineOfSight`), third-person camera wall clamping, and obstacle avoidance steering.
- `simulation.ts`: Pure headless `StalkerSimulation` state machine (`menu | playing | paused | victory`), player movement, slash hit detection, townsperson AI, witness alerts, and proximity heartbeat calculation.
- `modelCatalog.ts`: Managed Babylon.js glTF `.glb` asset loader (`src/shared/modelAssets.ts`) for all 14 Blender-compiled models with synchronous `NullEngine` fallbacks for headless testing.
- `worldRenderer.ts`: Babylon.js foggy moonlit scene, articulated limb animation for The Shape and townspeople, dynamic nearest-4 streetlamp light pool, crimson slash VFX, and first-person knife viewmodel.
- `hud.ts`: 10-foot 1280×720 DOM HUD with target pips, night clock, proximity compass, stalk/chase edge vignette, Xbox flat-icon control hints, and Main / Pause / Victory menus.
- `sound.ts`: Procedural Web Audio horror soundscape (eerie 5/4 synth-piano ostinato, dynamic proximity heartbeat, metallic knife slash, elimination sting, and footsteps).
- `index.ts`: `mountNightOfTheShape()` runtime entrypoint wiring `mountBabylonGame`, pointer lock, rumble, and `GameDebugHandle`.
