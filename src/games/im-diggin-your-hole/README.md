# I'm Diggin' Your Hole — Gameplay & Design Document

A 3D first-person backyard excavation game—inspired by **_A Game About Digging a Hole_**—built with **Babylon.js** for full-screen Xbox UWP/Edge couch play and desktop keyboard/mouse testing. Carve a free-form voxel hole straight down through five underground geological strata, unearth buried suburban treasures and unmarked utility pipes, haul loot back to your **Backyard Shed Shop** to upgrade your digging rig and jetpack, and punch all the way to bedrock to crack open the **Ancient 811 Utility Vault**.

---

## Controls

| Action                     | Xbox Gamepad               | Keyboard / Mouse                                |
| :------------------------- | :------------------------- | :---------------------------------------------- |
| **Move**                   | Left Stick (`L`)           | `W` `A` `S` `D` / Arrow Keys                    |
| **Look**                   | Right Stick (`R`)          | Click canvas (Pointer Lock) or Right-Drag       |
| **Dig**                    | `RT` (Right Trigger, hold) | Left Click (hold)                               |
| **Jetpack**                | `LT` (Left Trigger, hold)  | `E` (hold)                                      |
| **Jump**                   | `A`                        | `Space` / `Enter`                               |
| **Open Shed Shop**         | `X` (at the Shed terminal) | `X` / `R` (at the Shed)                         |
| **Toggle Headlamp**        | `Y`                        | `Q`                                             |
| **Surface Winch Rescue**   | `B` (hold 1s)              | `B` / `Backspace` (hold 1s)                     |
| **Place Glow Lamp**        | `LB` (Left Bumper)         | `Shift`                                         |
| **Throw Dynamite**         | `RB` (Right Bumper)        | `F`                                             |
| **Pause / Controls Guide** | `Menu` / `View`            | `Esc`                                           |
| **Menu Navigate**          | `D-Pad` / Left Stick       | `W` / `S` / Arrow Keys / Mouse Hover            |
| **Menu Select / Back**     | `A` / `B`                  | `Enter` / `Space` / Click & `Esc` / `Backspace` |

- **Gamepad Haptics:** Triggers dual-motor rumble feedback when scooping soil, clinking off hard rock, collecting treasure, nicking utility pipes, detonating Dynamite, and unlocking the 811 Vault.

---

## Core Loop & Mechanics

### 1. Free-Form 3D Voxel Excavation & Underground Strata

The diggable backyard (`21.6 m × 21.6 m`) is simulated as a continuous 3D scalar density field meshed in real time via single-pass flat-shaded **Surface Nets** chunks. Holding **`RT` / Left Click** carves spherical scoops wherever your dig ring turns green (inside the backyard chalk zone and within your tool's hardness rating).

| Stratum                |  Depth Range  | Hardness | Energy Cost | Required Tool (or Dynamite) |
| :--------------------- | :-----------: | :------: | :---------: | :-------------------------- |
| **Backyard Topsoil**   |  `0m – 5.5m`  |    1     |   `1.00×`   | Rusty Shovel (Tier 1)       |
| **Dense Clay**         | `5.5m – 12m`  |    1     |   `1.18×`   | Rusty Shovel (Tier 1)       |
| **Gravel & Limestone** |  `12m – 19m`  |    2     |   `1.35×`   | Steel Spade (Tier 2)        |
| **Utility Basalt**     |  `19m – 26m`  |    3     |   `1.55×`   | Pneumatic Drill (Tier 3)    |
| **Deep Cavern Slate**  | `26m – 31.4m` |    4     |   `1.75×`   | Plasma Bore (Tier 4)        |

### 2. Buried Treasure, Proximity Scanner & the 811 Vault

- **184 Buried Finds:** Seeded across all five depth layers—from Vintage Bottlecaps (`$10`), Lost Sprinkler Heads (`$18`), and Buried Garden Gnomes (`$34`) near the surface up to Ruby Clusters (`$210`), 1986 Time Capsules (`$280`), Diamond Cores (`$390`), Meteorite Fragments (`$460`), and the Solid Gold Flamingo (`$540`) in Deep Cavern Slate.
- **Proximity Scanner:** While underground, the top-left HUD automatically pings the distance to the nearest uncollected treasure within `6.5 m`.
- **Grand Finale:** Carve down to **`29.6 m`** at the bottom center of the yard to unearth the **Ancient 811 Utility Vault** (`+$1,000`) and win the run—then choose to keep digging, start a fresh yard, or return to the Main Menu.

### 3. Backyard Shed Shop Upgrades & Consumables

Walk up to the red **Shed Shop** terminal on the West edge of the yard and press **`X`** (or **`R`** on keyboard) to cash out your backpack and upgrade your gear:

| Tier  | Shovel / Dig Rig                         | Battery                                   | Backpack                                 | Jetpack                                      |
| :---: | :--------------------------------------- | :---------------------------------------- | :--------------------------------------- | :------------------------------------------- |
| **1** | **Rusty Shovel** (`$0`, Hardness 1)      | **Lawnmower Cell** (`$0`, 100 Energy)     | **Canvas Tote** (`$0`, 6 items)          | **Leaf-Blower Pack** (`$0`, basic lift)      |
| **2** | **Steel Spade** (`$90`, Hardness 2)      | **Dual Lithium Pack** (`$75`, 170 Energy) | **Tool Satchel** (`$65`, 10 items)       | **Twin Blower Mk II** (`$85`, smoother lift) |
| **3** | **Pneumatic Drill** (`$260`, Hardness 3) | **Contractor Bank** (`$190`, 260 Energy)  | **Hauler Pack** (`$170`, 16 items)       | **Propane Thruster** (`$220`, fast ascent)   |
| **4** | **Plasma Bore** (`$580`, Hardness 4)     | **Suburban Reactor** (`$420`, 380 Energy) | **Bottomless Duffel** (`$360`, 24 items) | **Backyard Rocket** (`$480`, blazing lift)   |

- **LED Headlamp (`$200`, one-time purchase):** Unlocks a hands-free tunnel beam you can toggle on/off anytime with **`Y` / `Q`**, replacing the need to constantly place Glow Lamps in deep shafts.
- **Glow Lamps (`$20`, hold up to 12, max 48 placed):** Press **`LB` / `Shift`** while aiming at a tunnel wall or floor to stick a warm light beacon (`8` closest lamps cast dynamic point lighting around the player).
- **Dynamite (`$45`, hold up to 9):** Press **`RB` / `F`** to toss a lit stick (`1.15s` fuse, `2.75 m` blast radius) that blasts through **any** rock hardness—even layers above your current shovel tier.

### 4. Battery, Solar Charger Pad & Emergency Winch Rescue

- Digging and jetpack thrust draw from your Battery. Hold **`LT`** (or **`E`** on keyboard) to ignite your jetpack and climb back up vertical shafts (capped at `14.5 m` altitude below the clouds).
- Stand on the glowing **Solar Charger Pad** next to the Shed to rapidly recharge your battery (`+52 energy/sec`).
- Need a lift back to the top? Hold **`B`** (or **`B` / `Backspace`** on keyboard) for **1 second** while filling the center progress bar to activate **Surface Winch Rescue**, towing you back to the Solar Pad with at least `40%` charge for a `15%` cash tow fee (free if you have `$0`). Tapping `B` briefly cancels without spending any money.

### 5. Buried Municipal Utility Pipes

Ignoring the yellow **"811 — CALL BEFORE YOU DIG!"** sign next to the Shed leads to three buried municipal utility lines hidden beneath your lawn:

- **Fiber Optic Conduit (`7.4 m`)** — _"NICKED DAVE'S FIBER LINE! Pretend nothing happened."_
- **Sprinkler Main (`15.2 m`)** — _"GRAZED THE WATER MAIN! HOA drone dispatched."_
- **Unmarked 811 Trunk (`23.0 m`)** — _"SPARKED AN UNMARKED TRUNK LINE! Seriously, call 811."_

### 6. Local Save & Load Persistence

Open the Pause menu (**`Menu` / `Esc`**) and select **Save Game** to persist your entire run to `localStorage`—including your exact RLE-compressed 3D carved voxel hole, player position, cash, gear tiers, backpack contents, placed Glow Lamps, and stats. Returning to the Title Screen displays **`Load Game`** alongside your saved depth, cash, and tool summary.

---

## Audio & Soundtrack

- **Relaxing Backyard Soundtrack (`sound.ts`):** A soft 76 BPM 16-bar procedural Web Audio loop in F Major / D Minor combining warm sine Rhodes chords, a gentle sub-bass root, and sparse kalimba/bell melodies routed through an isolated music bus and dynamic low-pass filter that mellows smoothly (`1950 Hz → 820 Hz`) as you descend deeper underground. Pauses cleanly on the Title Screen, Pause Menu, Victory Screen, and hidden browser tabs.
- **Procedural SFX:** Soil crunch & thump (pitch-shifted by depth), rock clinks, rising loot chimes, cash-register upgrade arpeggios, continuous filtered jetpack thrust, dynamite blasts, electric pipe zaps, and a victory fanfare.
