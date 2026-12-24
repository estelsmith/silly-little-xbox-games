# Schedule I (`schedule-one`)

3D first-person Hyland Point street-empire simulation built with **Babylon.js (`@babylonjs/core`)** for Xbox TV & desktop browsers.

## Core Loop

1. **Grow in Motel Room #1**: Pour soil into grow pots under purple LED racks, plant seeds (`OG Kush`, `Sour Diesel`, `Green Crack`, `Granddaddy Purple`), keep plants watered, and harvest mature buds.
2. **Mix & Package**: Combine harvested buds with grocery additives (`Cuke Soda`, `Glazed Donut`, `Ripe Banana`, `Chili Peppers`, `Mega Energy Drink`, `Mint Mouth Wash`, `9V Battery`, `Mega Turbo Pill`) at the **Mixing Station** to invent comedic custom strains (including chain mutations like `Cyclopean` and `Explosive`), then pack Baggies or Glass Jars at the **Packaging Station**.
3. **Smartphone Hustle**: Open your Smartphone to accept or counter-offer customer deal texts, list/reprice strains, order seeds from **Albert Hoover** (delivered to alley Dead Drops), and track customers/cops on the Hyland Point map.
4. **Cruise, Upgrade & Survive Curfew**: Grab the **Street Skateboard ($150)** at Gas-Mart & Hardware, deposit cash safely at the **Taco Ticklers ATM**, unlock **The Sweatshop ($500)** for 4 extra grow pots, and earn **+20% Curfew Bonus** cash on deals after **9:00 PM** while dodging patrolling police officers and the police cruiser.
5. **Sleep to Advance Day**: At `4:00 AM` (Late Night Freeze), sleep in the Motel Bed to view your End-of-Day Report and start the next morning.

## Controls

All input flows through `src/shared/input.ts` (`SharedInput`).

| Action                     | Xbox Gamepad               | Keyboard & Mouse                        |
| :------------------------- | :------------------------- | :-------------------------------------- |
| Move / Strafe              | Left Stick (`LS`)          | `WASD`                                  |
| Look / Aim                 | Right Stick (`RS`)         | Pointer-Lock Mouse (`Click` canvas)     |
| Interact / Hold Action     | `RT` or `X`                | `Left Click` or `R` / `X`               |
| Jump / Skateboard Ollie    | `A`                        | `Space`                                 |
| Sprint / Skateboard Push   | Hold `LT`                  | Hold `E` or `Right Click`               |
| Crouch / Stealth           | `B`                        | `B`                                     |
| Cycle 8-Slot Hotbar        | `LB` / `RB`                | `Shift` / `F` or Mouse Wheel            |
| Open Smartphone            | `Y` or `D-Pad Up`          | `Q` or `1`                              |
| Ride / Dismount Skateboard | `D-Pad Down`               | `3`                                     |
| Pause / Close Overlay      | `Menu`                     | `Esc`                                   |
| Navigate Overlays          | `LS` / `D-Pad` + `A` / `B` | `WASD` / Arrows + `Enter` / Mouse Click |

## Architecture

- `types.ts` / `constants.ts`: Shared contracts, economy/rank/strain/ingredient/customer rosters.
- `strains.ts`: Deterministic strain mixing, chain mutations, comedic naming, and deal acceptance math.
- `townLayout.ts`: Single source of truth for Hyland Point coordinates, AABB collision, line-of-sight, zones, and patrol routes.
- `storage.ts`: Versioned `localStorage` persistence (`slxg.schedule-one.save.v1`).
- `simulation.ts`: Pure headless `ScheduleOneSimulation` driving movement, clock/curfew, grow pots, dead drops, deals, police AI, and controller-driven overlays.
- `audio.ts`: Adaptive procedural Web Audio music (daytime lo-fi Rhodes, nocturnal curfew bass, wanted pulse) & SFX synthesizer.
- `modelCatalog.ts`: Managed loader for all 12 compiled Blender `.glb` assets (`assets/models.generated.ts`).
- `worldBuilder.ts`: Static Hyland Point landmarks, 4-light dynamic day/night atmosphere, and instanced `.glb` town props.
- `entities3d.ts`: Grow pots, stations, articulated egg-headed customers with live 3D mutation VFX, police rigs & cruiser, first-person viewmodels, and pooled particles.
- `hud.ts`: Scaled `1280×720` HUD, hotbar, smartphone apps, station/shop/ATM/dialogue modals, and title/pause/day-summary overlays.
- `sceneController.ts` & `index.ts`: `UniversalCamera`, pointer lock & mouse look, rumble/shake dispatch, `GameDebugHandle`, and `mountScheduleOne` Babylon lifecycle entry.

## Debug Actions (`window.__GAME_DEBUG__`)

Available in dev mode, `VITE_ENABLE_DEBUG=true`, or `?debug=1`:

- `freezeSim(value?)`, `stepFrame(dt?)`, `startGame(newEmpire?)`
- `openPhone(tab?)`, `closePhone()`, `setPhoneTab(tab)`
- `teleportTo(presetOrX, z?, yaw?, pitch?)`, `setPose(x, y, z, yaw?, pitch?)`
- `setTime(minutes)`, `grantCash(cashDelta?, bankDelta?)`, `advanceGrowth(amount?)`
- `spawnDeal(customerId?)`, `triggerMutation(customerId?, effects?)`, `triggerPolice(state?)`
- `openMixing()`, `openShop()`, `openPackaging()`, `openAtm()`, `equipSkateboard(riding?)`
- `triggerDaySummary()`, `togglePause()`, `setPaused(paused, suppressNextToggle?)`
- `setInputMode(mode)`, `setDebugPanelPaused(paused)`, `clearToast()`, `resetRun()`, `returnToLauncher()`
