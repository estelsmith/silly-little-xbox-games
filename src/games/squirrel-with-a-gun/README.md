# Squirrel With a Gun

A bright, sunlit low-poly 3D suburban sandbox action-platformer built on **Babylon.js** for **Silly Little Xbox Games**.

Play as a tiny, nimble squirrel (`0.44 m` tall) wielding comically oversized firearms to **recoil-jetpack** across suburban rooftops, ride floating brown acorn sky-arcs, chomp and disarm towering **Men-in-Black Agents** (`1.85 m` tall) with **cinematic slow-motion takedowns**, detonate backyard propane tanks, bounce off patio umbrellas, and steal all **6 Golden Acorns** across an `84 m × 84 m` cul-de-sac neighborhood.

## Gameplay & Mechanics

- **Opposite-Aim Recoil Propulsion**: Every shot applies opposite-aim recoil impulse (`9mm Pistol`, `Uzi SMG`, `Double-Barrel Shotgun`, `Rocket Launcher`). Aim downward mid-air and fire the **Uzi SMG** to flip inverted and jetpack through floating acorn arcs, or blast the **Shotgun** straight down for massive vertical chimney launches.
- **Golden Reload Circles Economy**: Carry up to `4` Golden Reload Circles. Reloading spends `1` circle. Circles recharge automatically while standing on solid ground (`+0.55/sec`), pause mid-air, and restore immediately from floating brown acorns (`+0.25`) or Takedown Finishers (`+1.5` + full magazine).
- **Bite, Disarm & Slow-Mo Takedowns**: Chomp nearby Agents (`X` / `R`) or land headshots to stagger and disarm them, then trigger a dramatic slow-motion **Takedown Finisher** (`Y` / `Q`) that launches them into tumbling ragdoll flight, showers brown acorns, refills your mag, and heals `+1` heart.
- **The Agency Vault**: Defeat Lead Boss **Agent Vance** patrolling the central Gazebo (or collect `4` other Golden Acorns) to drop the red-gold laser vault shield and claim the final Golden Acorn.

## Controls

| Action                     | Xbox Controller        | Keyboard & Mouse             |
| :------------------------- | :--------------------- | :--------------------------- |
| **Scurry / Air Steer**     | Left Stick             | `W A S D` / Arrow Keys       |
| **Camera Orbit / Aim**     | Right Stick            | Mouse (click canvas to lock) |
| **Jump**                   | `A`                    | `Space` / `Enter`            |
| **Fire / Recoil Boost**    | `RT`                   | Left Click                   |
| **Aim-Down-Sights (ADS)**  | `LT`                   | Right Click / `E`            |
| **Bite / Disarm / Reload** | `X`                    | `R` / `X`                    |
| **Slow-Mo Takedown**       | `Y`                    | `Q`                          |
| **Dodge-Roll Dash**        | `B`                    | `B` / `Backspace`            |
| **Switch Weapons**         | `LB` / `RB` or `D-Pad` | `1–4` / `Shift` / `F`        |
| **Pause / Resume**         | `Menu` / `View`        | `Escape`                     |

## 3D Assets

All 10 low-poly `.glb` models (`squirrel`, `agent`, `weapon-pistol`, `weapon-smg`, `weapon-shotgun`, `weapon-rocket`, `golden-acorn`, `acorn`, `oak-tree`, `trash-bin`) are procedurally generated from `assets-src/squirrel-with-a-gun/` via `yarn assets3d:build --game squirrel-with-a-gun` and validated with `yarn assets3d:check`.
