# Night of the Shape

A single-player 3D atmospheric stealth-slasher built with **Babylon.js (`@babylonjs/core`)** and headless **Blender** 3D assets. Creep through a foggy October 31st suburban neighborhood as a pale-masked slasher in dark mechanic coveralls, stalk unsuspecting townspeople going about their evening routines behind privet hedges and parked station wagons, and pick them off one by one with your kitchen knife.

## Gameplay Loop

- **Stalk the Neighborhood & Enterable Houses**: Explore **Hollowbrook**, a moonlit suburban block with colonial & craftsman houses, two **enterable houses** (wide walk-in front & back doorways, see-through peeking windows, warm lit living rooms), sodium-amber streetlamps, carved porch jack-o'-lanterns, autumn oaks, parked 1970s station wagons, privet hedges, and a quiet neighborhood park.
- **Townspeople Routines & AI**: Eight townspeople walk along sidewalks, pause on park benches, and enter living rooms inside the open houses. They react to sightlines, footsteps, and nearby screams—moving between `routine_walk`, `routine_idle`, `suspicious` (`?`), and `fleeing` (`!`).
- **Evil Within (Stalk Meter — Tiers I–III)**: Hold **Stalk** (`LT` / `LB` / `Shift` / `E`) while watching townspeople (including through open house windows) to climb from **Tier I** (Undetectable, shrunk detection radius) → **Tier II** (faster walk & longer lunge) → **Tier III (Exposed!)** where even fleeing townspeople go down in **1 hit** for 28 seconds.
- **Silent & Environmental Kill Cams**:
  - **Unaware Target**: Creeping up silently and slashing triggers an instant **Silent Ambush** takedown with a cinematic 3rd-person **Kill Cam** cycling across _Rib Lift_, _Head-Tilt Slash_, and _Back Lunge_—or context-sensitive **Environmental Kills** (_Sedan Hood Slam_ near parked station wagons, _Wall Pin_ near exterior or interior house walls).
  - **Spotted / Fleeing Target**: Alerted townspeople sprint away in panic and take **2 slashes** to eliminate (or **1 slash** while Evil Within III is active).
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
- `modelCatalog.ts`: Managed Babylon.js glTF `.glb` asset loader (`src/shared/modelAssets.ts`) for all 15 Blender-compiled models with synchronous `NullEngine` fallbacks for headless testing.
- `worldRenderer.ts`: Babylon.js foggy moonlit scene, articulated limb animation for The Shape and townspeople, dynamic nearest-4 streetlamp light pool, crimson slash VFX, and first-person knife viewmodel.
- `hud.ts`: 10-foot 1280×720 DOM HUD with target pips, night clock, proximity compass, stalk/chase edge vignette, Xbox flat-icon control hints, and Main / Pause / Victory menus.
- `sound.ts`: Procedural Web Audio horror soundscape (eerie 5/4 synth-piano ostinato, dynamic proximity heartbeat, metallic knife slash, elimination sting, and footsteps).
- `index.ts`: `mountNightOfTheShape()` runtime entrypoint wiring `mountBabylonGame`, pointer lock, rumble, and `GameDebugHandle`.
