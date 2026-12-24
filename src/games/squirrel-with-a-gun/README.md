# Squirrel With a Gun

A bright, chaotic low-poly 3D multi-biome sandbox action-platformer built on **Babylon.js** for **Silly Little Xbox Games**.

Play as a tiny, nimble squirrel (`0.44 m` tall) wielding comically oversized firearms to **recoil-jetpack** across **5 selectable stages**, ride floating brown acorn sky-arcs, chomp and disarm towering **Men-in-Black Agents** (`1.85 m` tall) with **cinematic slow-motion takedowns**, blast molten bunker targets, zip down turquoise water slides, launch sky-squad agents into the stratosphere, and dismantle **Father's Armored Tank** in a 3-phase boss showdown!

## 5 Selectable Stages (Title Level Selector)

All 5 stages are unlocked immediately from the live 3D **Title Screen Level Selector** (`LB` / `RB` or `Left` / `Right`), with per-stage `localStorage` tracking for best Golden Acorns (`0/6`), clear status, best rank, and fastest clear time:

1. **Cookout Cul-de-Sac** _(Suburban Sandbox)_ — Classic `84 m × 84 m` sunlit neighborhood with 4 houses, bouncy patio umbrellas, explosive propane tanks, Boss Agent Vance, and the Gazebo Agency Vault.
2. **Secret Bunker** _(Molten Target Facility)_ — Underground steel catwalks suspended above glowing molten lava (`1 HP` + safe catwalk respawn). Shoot all 3 glowing red target panels in the West and East wings to drop their laser vaults.
3. **Splash Zone** _(Water Park Resort)_ — Sun-drenched turquoise pools (buoyant splash bounce!), inflatable bouncy pool rings, striped cabanas, a towering diving board, and 3 Fast-Pass water slide chutes that turn gold when ridden to unlock the Diving Trophy.
4. **Platforms in the Sky** _(Cloud-Top Recoil Course)_ — High-altitude golden islands, bobbing moving platforms, pastel bounce-castle pads, SMG & Shotgun pickups right at spawn, "Rocket Ragdolls" Agent knockback locks, and a soaring Summit Flagpole.
5. **Father's Tank Hangar** _(Armored Boss Showdown)_ — All 4 weapons unlocked immediately with a respawning perimeter acorn refill ring. Destroy all 4 glowing green tread weak-point pods on **Father's Armored Tank** to pop the top cupola hatch, then recoil-jump onto the hull to blast Father through 3 escalating phases!

## Gameplay & Mechanics

- **Opposite-Aim Recoil Propulsion**: Every shot applies opposite-aim recoil impulse (`9mm Pistol`, `Uzi SMG`, `Double-Barrel Shotgun`, `Rocket Launcher`). Aim downward mid-air and fire the **Uzi SMG** to flip inverted and jetpack through floating acorn arcs, or blast the **Shotgun** straight down for massive vertical launches.
- **Golden Reload Circles Economy**: Carry up to `4` Golden Reload Circles. Reloading spends `1` circle. Circles recharge automatically while standing on solid ground (`+0.55/sec`), pause mid-air, and restore immediately from floating brown acorns (`+0.25`) or Takedown Finishers (`+1.5` + full magazine).
- **Bite, Disarm & Slow-Mo Takedowns**: Chomp nearby Agents (`X` / `R`) or land headshots to stagger and disarm them, then trigger a dramatic slow-motion **Takedown Finisher** (`Y` / `Q`) that launches them into tumbling ragdoll flight, showers brown acorns, refills your mag, and heals `+1` heart.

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
| **Switch Weapons / Stage** | `LB` / `RB` or `D-Pad` | `1–4` / `Shift` / `F` / `◀▶` |
| **Pause / Resume**         | `Menu` / `View`        | `Escape`                     |

## 3D Assets

All 11 low-poly `.glb` models (`squirrel`, `agent`, `weapon-pistol`, `weapon-smg`, `weapon-shotgun`, `weapon-rocket`, `golden-acorn`, `acorn`, `oak-tree`, `trash-bin`, `boss-tank`) are procedurally generated from `assets-src/squirrel-with-a-gun/` via `yarn assets3d:build --game squirrel-with-a-gun` and validated with `yarn assets3d:check`.
