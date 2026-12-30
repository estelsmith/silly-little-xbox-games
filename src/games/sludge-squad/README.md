# Sludge Squad

3D 80s horror-action FPS & off-road horde shooter built on **Babylon.js** for Xbox Gamepad and PC Keyboard/Mouse.

## Highlights

- **Playable Outpost Hub (Leon's Ridge Terrace — Sunset Lighting):** Drop straight into live first-person control at the lived-in Outpost Camp overlooking the 3D valley. Explore 4 interactive stations alongside **Leon Dorsey** and your parked vehicle bay:
  1. **Live Firing Range** — 6 hinged steel knockdown targets (with headshot pings & 3s auto-popup) plus a 5s respawning explosive test barrel.
  2. **Unlimited Range Ammo Bench** — instant refill for all firearms, throwables, and class skills.
  3. **Armory Class Locker** — live-swap between all 4 Commando classes with instant tactical skill cooldown reset.
  4. **5-Tab Barracks // OPS War Room** (`PLAY | CLASS | LOADOUT | ARMORY | PERSONALIZATION`) — pick your **Operation**, **Vehicle** (`Auto / Maverick 4x4 / Thunder / Ambulance #274`), **Outpost Jukebox** track, **Class Skill Morphs** (persistent Level 1–40 XP & `Lvl 1/5/10/15` skill track), **Custom Loadout**, and **Sludgite 5-Tier Weapon Rarity** upgrades (`Common` → `Legendary ♦♦♦♦`).
- **3 Multi-Biome Operations:**
  - **OP 01: SLUDGE VALLEY** (_Standard_) — Cold PNW twilight storm swamp (`3 Nests → Slob Boss → 35s Extraction`, `Maverick 4x4`, `1.0x` score, `1` Spare Part).
  - **OP 02: CHURCH OF THE DAMNED** (_Hardcore_) — Bright Daylight PNW Highway, Containment Dam `A-11`, and St. Godard's Gothic Church **3-wave Siege** with **Gallagher Shockwave** & **Thunder** flamethrower pickup (`+40%` swarm, `+20%` HP, `+15%` speed, `1.5x` score).
  - **OP 03: NEON MOTEL CATACLYSM** (_Boss Rush_) — Bioluminescent Blue Sunrise Neon `MOTEL` retrieval under the **Sludge God Eye** transitioning into a **Crimson Cataclysm Storm**, with **Ambulance `#274`**, `4` Spare Parts, immediate **Mutated Slob Boss**, and a `25s` fortified extraction (`1.25x` score).
- **3-Vehicle Fleet, 1P Cab Camera & Field Logistics:**
  - **Maverick 4x4** — Spiked bullbar, roof twin `.50` HMG turret, Steel Winch, **EMP Blast**, and tailgate ammo box.
  - **Thunder Pyro Pickup** — Lifted lime flamethrower pickup with rear-bed **Flamethrower** (18 m reach), **Flame Ring** surge, and bullbar winch.
  - **Ambulance `#274`** — Armored medical box truck with roof auto-SMG, emergency strobes, pulsing **Heal Aura**, and rear medkit bay.
  - Toggle between **3P Chase** and **1P Cab / Lean-Out** driving cameras (`D-Pad ↓` / `3`), execute **Mechanic Skill-Check** repairs to restore armor faster, clear hull-clinging zombies (up to 4 clingers), and haul **Carryable Fuel Jerrycans** across each biome to refuel on the move.
- **Expanded Arsenal (7 Firearms, 3 Melees, 3 Throwables) & Crouch/Dodge:**
  - **Primary:** `M4-Tactical AR`, `Trench Holo Shotgun`, `Keris V10 SMG`, `MK110 Scoped Sniper` (3-enemy pierce + `24°` circular glass scope & live digital rangefinder).
  - **Secondary / Heavy:** `Casull 6 Revolver`, `Sludge-Melter Flamethrower` (15 m reach), `Thumper Break-Action GL`.
  - **Melee:** `Wonderboy Bat`, `Tachibana Katana` (fast wide cleave + dismember bonus), `Heavy Fire Axe` (armor-breaking heavy chop).
  - **Throwables:** `Frag Grenade`, `Molotov Cocktail` (lingering ground fire pools), `Bait Grenade` (24m horde lure). They leave the hand 0.12 s after the press; being downed or boarding a vehicle first gives the throwable back.
  - **Cover:** boulders and cliff rocks stop bullets and thrown projectiles; wrecked cars and sandbags stop bullets but can be fired over. Pine trunks and rocks block walking and driving, but shots pass through pines.
- **Full Special Infected Roster, 3 AI Bot Squadmates & 6 Selectable Fortifications:**
  - Fight **Roamers**, **Sprinters**, **Nukers**, **Spitters**, armored **Goons**, toxic **Skunks** (pop their glowing dorsal `SkunkTank` to strip their 7.5m buff aura), vine-rooting **Snares**, laser-sighted **Stalkers**, and the **Slob Abomination Boss** alongside 3 AI Commandos (**Walter**, **Ruby**, **Astrid**, **Cato**).
  - Cycle and deploy **6 destructible fortification types** at Helipad pads (`Auto-Turret` w/ ammo & heat, `Shock Coil`, `Floodlight Generator`, `Saw Trap`, `Mortar`, `Barbed Wire`) with progressive bent-frame wear and breached wreckage states.
- **Sampled Audio & Full Pause Settings:** Multi-biome ambient beds, 3-gear V8 engine loops, ground fire & generator loops, church bell & special tells, interactive Hub Jukebox, and live Pause Menu controls for **Audio Mute**, **Look Sensitivity**, **Invert Y**, **SFX / Music / Voice Volumes**, and **Subtitles**.

## Controls

### On-Foot FPS & Outpost Hub

| Action                                                                      | Xbox Gamepad         | PC Keyboard / Mouse                       |
| :-------------------------------------------------------------------------- | :------------------- | :---------------------------------------- |
| Move / Strafe (Crawl while Downed)                                          | **LS**               | **W A S D**                               |
| Aim / Look                                                                  | **RS**               | **Mouse** (click canvas for pointer lock) |
| Fire / ADS (Sniper `24°` Glass Scope)                                       | **RT** / **LT**      | **LMB** / **RMB** or **E**                |
| Jump / Sprint / Sludge Seed Self-Revive (when Downed)                       | **A** / **LS Click** | **Space** / **Shift**                     |
| Combat Dodge (moving) / Crouch Toggle (stationary)                          | **D-Pad ↓**          | Hold **RMB** or **E**, then **Space**     |
| Quick Melee (`Bat` / `Katana` / `Fire Axe`)                                 | **B**                | **B** / **Backspace**                     |
| Reload / Hold-Interact (Hub, Revive, Fuel Can, Fortify/Repair, Vehicle)     | **X**                | **R** / **X**                             |
| Mechanic Repair Skill-Check Tap (while repairing vehicle)                   | **A** / **RT**       | **Space** / **LMB**                       |
| Cycle Weapon / Cycle Fortification Type (at unbuilt pad) / Direct Slots 1–3 | **Y**                | **Q** / **1 2 3**                         |
| Tactical Ping (Focus Target / Order Bot to Build Fort)                      | **D-Pad ↑**          | Hold **RMB** or **E**, then **Q**         |
| Use Medkit (`+85 HP` / Overheal up to `150 HP`)                             | **D-Pad →**          | Hold **RMB** or **E**, then **G**         |
| Throw Active Throwable (`Frag` / `Molotov` / `Bait`)                        | **LB**               | **G** / **4**                             |
| Class Tactical Skill (Base or Lv 5/10 Skill Morph)                          | **RB**               | **F**                                     |
| Switch Barracks Tabs (`PLAY` through `PERSONALIZATION`)                     | **LB** / **RB**      | **Shift** / **F** or Click                |
| Pause & Settings (Mute, Sensitivity, Invert Y, SFX/Music/Voice, Subtitles)  | **Menu**             | **Esc**                                   |

### Vehicle Driving (`Maverick 4x4` / `Thunder` / `Ambulance #274`)

| Action                                                      | Xbox Gamepad                       | PC Keyboard / Mouse              |
| :---------------------------------------------------------- | :--------------------------------- | :------------------------------- |
| Drive / Reverse / Steer                                     | **LS**                             | **W A S D**                      |
| Aim & Fire Roof Turret / Bed Flamer                         | **RS** + **RT**                    | **Mouse** + **LMB**              |
| Steel Winch (Mud / Blast Gate)                              | Hold **LT** / **LB**               | Hold **RMB** / **Shift** / **E** |
| Vehicle Special (`EMP Blast` / `Flame Ring` / `Heal Pulse`) | **RB** / **A**                     | **F** / **Space**                |
| Toggle 1P Cab / 3P Chase Camera                             | **D-Pad ↓**                        | **3**                            |
| Vehicle Horn (Alerts Nearby Horde)                          | **B** / **LS Click**               | **B**                            |
| Tactical Ping / Use Medkit                                  | **D-Pad ↑** or **Y** / **D-Pad →** | **Q** / **G** or **4**           |
| Exit Vehicle                                                | **X**                              | **R** / **X**                    |
| Pause & Settings                                            | **Menu**                           | **Esc**                          |
