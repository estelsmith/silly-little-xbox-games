# Hopper's Crossing — Gameplay & Design Document

A classic 1981 Frogger–inspired arcade action crossing game built for full-screen Xbox Edge couch play and desktop keyboard/mouse testing. Guide your frog tile-by-tile across a five-lane highway, catch your breath on the safe median, leap across logs and diving turtles on a swift river, and fill all five lily-pad home bays before the countdown bar runs dry.

---

## Controls

| Action            | Xbox Gamepad         | Keyboard / Mouse          |
| :---------------- | :------------------- | :------------------------ |
| **Hop (4-Way)**   | `D-Pad` / Left Stick | `WASD` or Arrow Keys      |
| **Pause / Guide** | `Menu` / `View`      | `Esc`                     |
| **Menu Select**   | `A`                  | `Enter` / `Space` / Click |
| **Menu Back**     | `B`                  | `Esc` / `Backspace`       |

---

## Core Loop & Mechanics

1. **Snappy Grid Hopping**: Move one tile at a time on a full-screen `21 × 13` widescreen grid with a responsive one-step input buffer and 3D leap arc.
2. **Five-Lane Highway**: Dodge yellow cabs, bulldozers, teal coupes, blazing crimson race cars, and heavy semi-trucks moving in alternating directions and speeds.
3. **Safe Median**: A hazard-free stone riverwalk separating highway traffic from the rushing river so you can time your jumps.
4. **Hazardous River**: Ride moving logs and diving turtle groups across five river rows. Diving turtles flash with white ripples before submerging underwater—staying on a submerged turtle, falling into water, or drifting off the screen edge costs a life.
5. **Goal Zone & Escalating Levels**: Land in all five recessed lily-pad home bays to complete the level (`+1,000` points) and advance across four themed biomes (_Sunlit Marsh_, _Golden Bayou_, _Twilight Crossing_, _Neon Wetlands_) with faster traffic, tighter logs, more diving turtles, and river predators (**Crocodiles** with rideable backs and snapping jaws, **Log Snakes**, and peeking **Bay Crocodiles**).
6. **Scoring & Bonus Items**: Earn `+10` per new forward row, `+50` per home bay, `+10/sec` remaining time bonus, `+200` for catching glowing **Bonus Flies** in bays, `+200` for picking up and escorting the pink **Lady Frog** home, and a `1UP` extra frog at `10,000` points.
