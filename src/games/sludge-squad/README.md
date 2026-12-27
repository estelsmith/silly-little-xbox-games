# Sludge Squad

3D 80s horror-action FPS & off-road horde shooter built on **Babylon.js** for Xbox Gamepad and PC Keyboard/Mouse.

## Highlights

- **Playable Outpost Hub (Leon's Ridge Terrace):** Drop straight into live first-person control at Outpost Camp overlooking the misty 3D Sludge Valley. Explore 4 interactive stations alongside **Leon Dorsey** at the War Room bay and the parked Maverick 4x4:
  1. **Live Firing Range** — 6 hinged steel knockdown targets (with headshot pings & 3s auto-popup) plus a 5s respawning explosive test barrel.
  2. **Unlimited Range Ammo Bench** — instant refill for all firearms, grenades, and class skills.
  3. **Armory Class Locker** — live-swap between all 4 Commando classes with instant tactical skill cooldown reset.
  4. **Barracks // OPS War Room** — talk beside Leon Dorsey and open the Mission Terminal to pick your Commando Class and one of **3 Operations** before deploying.
- **3 AI Bot Squadmates & Tactical Ping:** Deploy as a full 4-commando fireteam — the 3 unpicked commandos (**Walter**, **Ruby**, **Astrid**, **Cato**) fight alongside you on foot and aboard the Maverick, cast class abilities, rush in to revive downed teammates, and respond to **Tactical Pings** by focusing pinged elites/bosses or spending their own **Spare Parts** to construct pinged Helipad fortifications.
- **Downed Bleedout, 4-Heart Limit, Medkits & Valley Sludge Seed:** There is no passive HP regeneration below max HP. Taking lethal damage consumes 1 of your **4 Hearts** and drops you into a **20s downed bleedout** crawl while your nearest squadmate sprints over to revive you (and you can hold-revive downed bots). Carry up to **2 Medkits** (`+85 HP`, overhealing up to `150 HP` before smoothly decaying back to max HP), and recover the hidden valley **Sludge Seed** for either a `+500` extraction bonus or an emergency self-revive while downed.
- **3 Operations (Barracks Mission Terminal):**
  - **OP 01: SLUDGE VALLEY** (_Standard_) — Cold twilight blue-slate mist across the full 4-zone campaign (`3 Nests -> Slob Boss -> 35s Extraction`, `1.0x` score, `1` Spare Part).
  - **OP 02: RED TIDE NIGHTMARE** (_Hardcore_) — Rust-amber storm haze with `+40%` swarm density, `+20%` enemy HP, `+15%` speed, and `1.5x` score multiplier.
  - **OP 03: SLOB BLITZ** (_Boss Rush_) — Stormy midnight floodlights dropping directly at the Drill Site with `4` Spare Parts, a `15s` mega-wave, immediate **Mutated Slob Boss**, and a frantic `25s` fortified extraction (`1.25x` score).
- **True 3D Undulating Terrain, Armored Goons & Destructible Helipad Fortifications:** Drive the 4-wheel suspended Maverick (complete with spiked bullbar, roof HMG turret, Steel Winch, EMP Shockwave, and dual-tone Vehicle Horn) down the banked Outpost ramp into reflective Black Sludge Marsh basins, through the Blast Gate and Drill Site ridges (guarded by armored crystal-crowned **Goons**), up to the elevated Extraction Helipad (`+0.85m`). Spend **Spare Parts** at the 4 choke-point hologram pads to deploy and repair **Barbed Wire**, **Shock Coils**, **Floodlight Generators** (amplifying damage & crits inside their beam), and **Auto-Turrets**.
- **80s Horror Adaptive Darksynth Audio & Pause Settings:** Bar-synced `116 BPM` D-minor synth transitioning across 4 intensity states (`hub` -> `explore` -> `horde` -> `boss`), full radio squelch comms, Nuker fuse shrieks, low-HP heartbeat, and live Pause Menu controls for **Audio Mute**, **Look Sensitivity (`Low / Medium / High`)**, and **Invert Y-Axis**.

## Gameplay Loop

1. **Gear Up at the Outpost Hub:** Test firearms on the Firing Range, live-swap classes at the Armory Locker, or head into the **Barracks // OPS** terminal beside Leon Dorsey to select your Commando Class and Operation:
   - **Walter (`Strike`)** — _Kinetic Fireball_ (`+15%` firearm damage)
   - **Ruby (`Operator`)** — _Combat/Repair Drone_ (`+30%` Maverick armor & winch speed)
   - **Astrid (`Medic`)** — _Field Heal Pulse_ (`+25` max HP & `+25%` reload speed)
   - **Cato (`Defender`)** — _Shock Barricade_ (`+35%` `"WONDERBOY"` melee power)
2. **Purge 3 Sludge Tendril Nests** across the Outpost Ramp, sunken Black Sludge Marsh, Ruined Drill Site, and Sludge Crater — and grab the glowing blue **Sludge Seed** along the marsh overlook.
   - Hop into the **Maverick 4x4** with your squad to plow through zombies with the spiked bullbar, sound the **Vehicle Horn** to draw horde aggro, fire the roof HMG turret, unleash the **EMP Shockwave**, and fire the **Steel Winch** to pull free from deep black mud or rip open the **Reinforced Steel Blast Gate**.
3. **Slay Armored Goons & the Slob Abomination Boss** — aim down sights at glowing crimson crystal crowns and shoulder pustules for heavy critical multipliers, ping priority targets for your squad, and evade telegraphed **Ground Slam**, **Artillery**, and **Bull Rush Charge** attacks.
4. **Fortify & Hold the Extraction Helipad** — spend (or ping squadmates to spend) **Spare Parts** at the 4 choke-point pads, repair breached defenses, and hold the Helipad against the final horde to earn your mission score and `S / A / B / C` rank.

## Controls

### On-Foot FPS & Outpost Hub

| Action                                                                           | Xbox Gamepad                                  | PC Keyboard / Mouse                       |
| :------------------------------------------------------------------------------- | :-------------------------------------------- | :---------------------------------------- |
| Move / Strafe (Crawl while Downed)                                               | **LS**                                        | **W A S D**                               |
| Aim / Look                                                                       | **RS**                                        | **Mouse** (click canvas for pointer lock) |
| Fire / ADS                                                                       | **RT** / **LT**                               | **LMB** / **RMB** or **E**                |
| Jump / Sprint / Sludge Seed Self-Revive (when Downed)                            | **A** / **LS Click** (persists until stopped) | **Space** / **Shift**                     |
| `"WONDERBOY"` Quick Melee                                                        | **B**                                         | **B** / **Backspace**                     |
| Reload / Hold-Interact (Hub, Revive Bot, Sludge Seed, Fortify/Repair, Truck/Box) | **X**                                         | **R** / **X**                             |
| Cycle / Select Weapon                                                            | **Y** (no D-Pad)                              | **Q** / **1 2 3**                         |
| Tactical Ping (Focus Target / Order Bot to Build Fort)                           | **D-Pad ↑**                                   | **RMB / E + Q**                           |
| Use Medkit (+85 HP / Overheal up to 150 HP)                                      | **D-Pad →**                                   | **RMB / E + G / 4**                       |
| Throw Frag Grenade                                                               | **LB**                                        | **G** / **4**                             |
| Class Tactical Skill                                                             | **RB**                                        | **F**                                     |
| Pause & Settings (Mute, Sensitivity, Invert Y)                                   | **Menu**                                      | **Esc**                                   |

- **Shotgun Reload**: Loads one shell at a time and can be interrupted immediately by firing whenever at least 1 shell is in the tube.
- **Maverick 4x4 Boarding**: Stand beside and face either cabin side door to enter the truck; standing behind the rear tailgate stays dedicated to the tailgate ammo box so reloading nearby never accidentally boards the vehicle.

### Maverick 4x4 Driving

| Action                                         | Xbox Gamepad                       | PC Keyboard / Mouse              |
| :--------------------------------------------- | :--------------------------------- | :------------------------------- |
| Drive / Reverse / Steer                        | **LS**                             | **W A S D**                      |
| Aim & Fire Roof HMG Turret                     | **RS** + **RT**                    | **Mouse** + **LMB**              |
| Steel Winch (Mud / Blast Gate)                 | Hold **LT** / **LB**               | Hold **RMB** / **Shift** / **E** |
| EMP Shockwave Blast                            | **RB** / **A**                     | **F** / **Space**                |
| Vehicle Horn (Alerts Nearby Horde)             | **B** / **LS Click**               | **B**                            |
| Tactical Ping / Use Medkit                     | **D-Pad ↑** or **Y** / **D-Pad →** | **Q** / **G** or **4**           |
| Exit Maverick                                  | **X**                              | **R** / **X**                    |
| Pause & Settings (Mute, Sensitivity, Invert Y) | **Menu**                           | **Esc**                          |
