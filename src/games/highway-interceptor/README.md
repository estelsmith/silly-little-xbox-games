# Highway Interceptor — Gameplay & Design Document

A Spy Hunter–inspired top-down coastal highway pursuit game built for full-screen Xbox Edge couch play and desktop keyboard/mouse testing. Weave through four lanes of coastal traffic at redline speed, ram enemy pursuit cars off the highway into fiery crashes, dodge civilian vehicles and oil slicks, and dock inside the moving **Weapons Van** rear ramp to repair your hull and equip temporary heavy gadgets (**Smoke Screen**, **Oil Slick**, or **Roof Rockets**).

---

## Controls

| Action                   | Xbox Gamepad                     | Keyboard / Mouse          |
| :----------------------- | :------------------------------- | :------------------------ |
| **Steer Left / Right**   | Left Stick or D-Pad Left / Right | `A` / `D` or Left / Right |
| **Accelerate**           | `RT` (Right Trigger)             | `W` or `Up`               |
| **Brake**                | `LT` (Left Trigger)              | `S` or `Down`             |
| **Forward Machine Guns** | `RB` (Right Bumper)              | Left Click                |
| **Deploy Heavy Gadget**  | `A`                              | Right Click or `E`        |
| **Pause / Controls**     | `Menu` / `View`                  | `Esc`                     |

---

## Core Loop & Mechanics

1. **High-Speed Coastal Pursuit**: Speed vertically up a four-lane coastal highway with escalating sectors (_Sunset Coast_, _Cliffside Pass_, _Twilight Causeway_, _Redline Overpass_). Analog steering gives smooth, responsive lane weaving with subtle chassis lean and tire skid marks under hard braking or sharp carving.
2. **Ramming & Forward Twin Machine Guns**: Shove rival pursuit cars sideways off the asphalt onto the coastal shoulder to trigger an instant **RAMMED!** spin-out explosion, or shred lighter pursuers with twin hood-mounted machine guns (`RB` / Left Click).
3. **Civilian Traffic & Oil Slicks**: Friendly pastel civilian vehicles cruise the lanes—dodging them preserves your **Combo Multiplier** (`1×` up to `8×`), while colliding with or destroying a civilian (grazing shots alone do not trigger the penalty) costs `-250` points and resets your streak. Watch for dark highway oil slicks that cause a brief fishtail spin!
4. **Weapons Van Docking & Heavy Gadgets**: Periodically, a radio banner and lane beacon announce an approaching **Weapons Van** semi-truck. Align behind its glowing green rear ramp to dock, repair `+35` hull armor, and cycle through three heavy gadgets deployed with `A` / Right Click / `E`:
   - **Smoke Screen (6 charges)**: Billowing smoke clouds blind and spin out pursuing enemies.
   - **Oil Slick (6 charges)**: Drops an iridescent slick behind your bumper that sends trailing enemies spinning off the highway.
   - **Roof Rockets (5 salvos)**: Fires twin explosive roof-mounted missiles forward to obliterate even heavily armored **Enforcers** and **Road Lords**.
