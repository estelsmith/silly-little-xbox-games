# Riff & Reload — Gameplay & Design Document

A heavy-metal twin-stick arena shooter (1–2 Player Local Co-op) built for full-screen couch play on **Xbox via the UWP WebView2 host app** as well as desktop/console browsers for PC testing. Battle escalating waves and themed **Wave Mutators** across a reactive concert stage, master **Active Power-Chord Reloads**, build **Beat-Sync Streaks**, overcharge **4×12 Amp Pillars** with chain-lightning, chain **Pyro Barrel** explosions, unlock an arsenal of weapons and **Encore Perks**, and survive **The Amp Golem** and **The Pyro Stage Rig** every 5 waves.

---

## Controls

| Action                  | Xbox Gamepad                                              | Keyboard / Mouse                                               |
| :---------------------- | :-------------------------------------------------------- | :------------------------------------------------------------- |
| **Move**                | Left Stick                                                | `W` `A` `S` `D` / Arrow Keys                                   |
| **Aim**                 | Right Stick                                               | Mouse Pointer                                                  |
| **Fire Weapon**         | `RT` (Right Trigger)                                      | Left Click                                                     |
| **Throw Grenade**       | `LT` (Left Trigger)                                       | Right Click / `E`                                              |
| **Active Reload**       | `X`                                                       | `R` / `X`                                                      |
| **Stage-Dive Dash**     | `LB` (Left Bumper)                                        | `Shift`                                                        |
| **Swap Weapon**         | `Y` / `D-Pad` (`◀`/`▶` cycle, `▲` heavy, `▼` close-range) | `Q` / `1`–`4` (`1` heavy, `2` next, `3` close, `4` prev)       |
| **Amp Shockwave**       | `RB` or `A` (when charged)                                | `F`, `Space`, or `Enter` (when charged)                        |
| **Pause / Tutorial**    | `Menu` / `View`                                           | `Esc`                                                          |
| **Lobby Start / Join**  | `Menu` (start) / `A` (join or leave) / `B` (back)         | `Enter` / `Space` (join or start) / `Esc` / `Backspace` (back) |
| **Menu Confirm / Back** | `A` / `B`                                                 | `Enter` / `Space` / `Backspace` / `Esc`                        |

- **Aim Coexistence & Controller Smoothing:** Pushing the Right Stick switches immediately to smoothed, deflection-weighted gamepad aiming (using a radial deadzone so gentle tilts give steady fine aim and full deflection sweeps smoothly without snapping) and preserves your last aim angle on release until the mouse pointer actually moves.
- **Gamepad Haptics:** Triggers per-controller dual-rumble feedback on weapon shots, dashes, Perfect Reloads, grenades, Amp Shockwave, revives, and player hits.

---

## Core Mechanics

### 1. Weapons, Recoil Bloom & Active "Power-Chord" Reload

Every weapon uses a finite magazine and models per-weapon **recoil bloom** and recovery (with backward kickback—strongest on the Sawed-Off Shotgun—and tighter recoil/spread with the _Steady Hands_ perk). Reloading starts automatically when empty or manually via **`X` / `R`**.

| Weapon                | Unlock            | Mag | Fire Mode        |     Damage     | Special                                              |
| :-------------------- | :---------------- | :-: | :--------------- | :------------: | :--------------------------------------------------- |
| **Heavy Pistol**      | Wave 1            | 12  | Semi-auto        |       25       | Accurate opener, low recoil                          |
| **Sawed-Off Shotgun** | Wave 2 (or crate) |  4  | Semi-auto        | 18 × 5 pellets | Heavy close-range burst, knockback & recoil kickback |
| **Auto-Riff SMG**     | Wave 3 (or crate) | 28  | Full-auto (hold) |       14       | Rapid crowd shredder with heavy sustained recoil     |
| **Assault Rifle**     | Wave 4 (or crate) | 20  | Full-auto (hold) |       26       | Controlled full-auto (~½ SMG fire rate, low recoil)  |
| **Amp Railgun**       | Wave 5 (or crate) |  5  | Semi-auto        |       72       | High-velocity bolt, pierces 4 foes & frontal shields |

- **Active Reload Bar:** While reloading, a progress bar appears below the player with a golden **Sweet Spot** (`52%–72%`, widened by the _Extended Mag_ perk).
  - **Perfect Reload:** Pressing **`X` / `R`** inside the sweet spot refills the magazine immediately, grants `+0.20` Intensity + `+15%` Amp Charge, and turns the entire magazine into **Amped Power-Chord Rounds** (`+35%` damage, `+1` pierce, bypasses Shielded Roadies, and overcharges Amp Pillars).
  - **Jam Penalty:** Pressing outside the sweet spot briefly jams the reload (`+0.35s` penalty). Doing nothing completes a normal reload cleanly.

### 2. Stage-Dive Dash (`LB` / `Shift`)

- Launches a fast directional burst (`780 px/s` for `0.16s`) along your movement vector (or aim direction if stationary) with `0.22s` of invulnerability frames and color-matched afterimage trails (emerald for P1, cyan for P2).
- `1.1s` cooldown (displayed as a compact bar beneath the player), reduced by 25% with the _Stage-Dive Slam_ perk.

### 3. Metal Intensity, Overdrive Shred & Amp Shockwave

- **Metal Intensity Bar (Top-Center):** Rises from shooting, kills, grenades, Perfect Reloads, and active threats; decays smoothly toward an activity floor during lulls.
  - Reaching **`>= 85%`** activates **OVERDRIVE SHRED**: glowing crimson player aura & stage border, `+25%` fire rate, `+20%` bullet damage, `+1` bullet pierce, and `2×` combo multiplier (capped at `8×`).
- **Amp Shockwave Charge Bar (Purple bar directly under each player's HP bar):** Fills independently per player from kills, Beat-Sync streaks, and Perfect Reloads (does not decay over time).
  - When full (the purple bar pulses with a bright magenta glow), pressing **`RB` / `A` / `F` / `Space` / `Enter`** unleashes a `260 px` shockwave that **vaporizes all enemy projectiles**, deals `75` damage, and knocks back all enemies in range. (Kills from the shockwave itself do not self-refill the bar.)

### 4. Soft On-Beat Rhythm Sync & Beat Streaks

- Shooting or dashing near the quarter-note beat of the soundtrack (telegraphed by a subtle cyan pulse on the reticle ring and center-stage floor ring) awards a **Beat Sync** bonus: **`+15%` shot damage**, cyan tracer tint, golden sparks, harmonic chime, and extra Metal Intensity.
- Consecutive on-beat shots build a **Beat Streak**, awarding `+2.5%` Amp Shockwave charge per on-beat shot plus an extra `+5%` bonus and `BEAT x4!` milestone callout every 4 consecutive on-beat hits.
- Off-beat play is never penalized—controls remain 100% responsive and free-form.

### 5. Grenades (`LT` / Right Click / `E`)

- Start with 3 grenade slots (up to 4 with _Mega Pyro_). Grenades slide with friction, bounce off arena walls and Amp Pillars, blink faster as the `1.5s` fuse runs down, show a dashed blast-radius preview during the final `0.5s`, and detonate for `120` AOE damage (`155 px` radius).

### 6. Combo Multiplier, Wave Clear Bonus & Persistent High Score

- Chaining kills within a `3.5s` decay window ramps the score multiplier (`1× → 2× (3 kills) → 3× (6) → 4× (10) → 6× (16) → 8× (24)`, doubled up to `8×` during Overdrive), displayed in a prominent upper-center **Multiplier Badge** with escalating tier ranks (`AMPED`, `RIFFING`, `SHREDDING`, `FACE MELTER`, `METAL GOD`), a live decay timer bar, kill scale-pops, and on-screen tier-up callouts. Taking damage resets combo to 0.
- Clearing a wave awards `wave × 250 × multiplier` bonus points.
- **Best Score** and **Highest Wave** persist locally in `localStorage` and display on the Game Over overlay.

### 7. 2-Player Local Co-op & Join Lobby

- Launching Riff & Reload opens the **Join Lobby**, where up to 2 local devices (any combination of Xbox Gamepads and Keyboard/Mouse) can join or drop out independently (`A` to toggle ready on controllers, `Menu` to start; `Enter`/`Space` to join/start on keyboard, `Esc`/`B` to return to the Launcher; cards and hint bar are also clickable with a mouse).
- **Color-Coded Identity & Grouped HUD:** P1 renders in emerald green with top-left HP/Amp/Perks and bottom-left loadout; P2 renders in electric cyan with top-right HP/Amp/Perks and bottom-right loadout, independent Amp Shockwave bars, and independent Encore Perks.
- **Co-op Scaling:** Enemy wave rosters scale by `+35%`, Boss HP scales by `+45%`, and pickup drop chance scales by `+25%`. Weapon unlocks from waves and Weapon Crates are shared across both players.
- **Downed & Revive Loop:** Reaching `0 HP` while a teammate still stands puts the player into a **Downed** state with a glowing revive ring. Standing inside a downed teammate's ring for `2.0s` revives them at `40% HP` with `1.5s` of invulnerability; clearing the wave automatically **Encore Revives** any downed teammate at `50% HP`. Game Over triggers only when both players are down simultaneously.
- **Dual-Row Simultaneous Encore Perks:** Every 2nd wave, both players pick their own Encore Perk simultaneously on stacked P1 (emerald) and P2 (cyan) card rows.

---

## Encore Upgrade Perks

After clearing every 2nd wave (Waves 2, 4, 6, …), gameplay pauses to present up to **3 unowned Encore Upgrade cards** per player (navigate with Left/Right or hover, and confirm with `A`/`Enter`/Click). Owned power-ups display as compact rows of matching HUD icons (wrapping every 8 perks), already-owned perks are never offered again, and the selector stops appearing once all 11 perks have been collected (or shows `ALL PERKS OWNED` for a maxed player in 2P co-op). A brief `0.65s` input grace lockout prevents accidental mid-combat button presses from picking a card before you can read it:

| Perk                | Effect                                                                       |
| :------------------ | :--------------------------------------------------------------------------- |
| **Cluster Bombs**   | Primary grenades split into 3 fast mini-bomblets on detonation               |
| **Ricochet Rounds** | Player bullets bounce once off arena walls & Amp Pillars                     |
| **Vampiric Riff**   | Heal `+6 HP` every 4 kills                                                   |
| **Stage-Dive Slam** | Dashing damages (`45`) & knocks back nearby enemies; `-25%` dash cooldown    |
| **Extended Mag**    | `+35%` magazine capacity across all weapons & wider Active Reload sweet spot |
| **Mega Pyro**       | `+35%` grenade blast radius & `+1` max grenade slot                          |
| **Amp Surge**       | `+37.5%` Amp Shockwave charge per kill (`8%` → `11%`) & `+32%` blast radius  |
| **Metal Jacket**    | `+25` Max HP & instant `+35 HP` heal                                         |
| **Steady Hands**    | `-50%` weapon recoil & tighter sustained spread (including Shotgun pellets)  |
| **Scavenger**       | `+100%` pickup drop chance (`10%` → `20%`)                                   |
| **Quick Hands**     | `-50%` reload time & `50%` chance to always trigger a Perfect Reload         |

---

## Enemies, Telegraphs, Wave Mutators & Boss Waves

Every dangerous enemy attack is clearly telegraphed on the stage floor: **Shooters** and **Spreaders** project crimson laser sights `0.35s` before firing, **Brutes** and **The Amp Golem** project glowing charge-lane arrows during windup, and **Stage-Edge Flame Vents** and **Boss Mortars** paint growing warning rings before erupting.

| Archetype                     |    Introduced    | Silhouette                                | Behavior & Counterplay                                                                                                                                                                   |
| :---------------------------- | :--------------: | :---------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rusher**                    |      Wave 1      | Spiky red chevron                         | Fast melee chaser; easily pushed back with bullet knockback                                                                                                                              |
| **Shooter**                   |      Wave 2      | Orange diamond + barrel                   | Strafes at medium range with a laser-sight telegraph before firing single shots                                                                                                          |
| **Spreader**                  |      Wave 3      | Purple winged twin-barrel                 | Projects a 3-beam laser fan before firing 3-bullet volleys; dash through or flank                                                                                                        |
| **Pyro Bomber**               |      Wave 3      | Yellow/red hazard orb                     | Rushes in and **explodes on death** (`85` dmg to nearby foes, `18` to player if too close)—great for chain kills                                                                         |
| **Brute**                     |      Wave 4      | Hulking horned crimson octagon            | High HP, knockback-resistant, performs a **telegraphed bull-charge** with a glowing lane arrow                                                                                           |
| **Shielded Roadie**           |      Wave 4      | Cyan armored body + curved frontal shield | Deflects normal frontal bullets; counter with flanking, Dash, Grenades, Amp Shockwave, Railgun, or Amped Power-Chord rounds                                                              |
| **The Amp Golem (Boss)**      | Wave 5, 15, 25…  | Massive red/gold horned speaker stack     | Dedicated Boss HP Bar, cycles 10-bullet radial spirals, 5-shot heavy fans, and bull-charges; enters **Phase-2 Overload** at `<= 50%` HP summoning Rusher minions; drops Health + Grenade |
| **The Pyro Stage Rig (Boss)** | Wave 10, 20, 30… | Towering orange/crimson pyrotechnic rig   | Launches telegraphed **Boss Mortar** barrages and heavy flame spreads; enters **Phase-2 Meltdown** at `<= 50%` HP summoning Pyro Bombers & accelerating mortars; drops Health + Grenade  |

### Wave Mutators (Wave 6+)

On even, non-boss waves starting at **Wave 6**, a rotating **Wave Mutator** modifies the round and awards a score bonus (displayed beneath the Overdrive bar):

- **MOSH PIT (`1.25×` score):** `+40%` enemy count composed entirely of Rushers and Brutes with faster spawns (`0.78×` interval).
- **PYRO SHOW (`1.25×` score):** Extra Pyro Bombers, up to 4 Explosive Pyro Barrels, and rapid Stage-Edge Flame Vents (`3.2s` cadence).
- **DOUBLE TIME (`1.5×` score):** Relentless accelerated enemy spawn cadence (`0.65×` interval).

### Pickups, Stage Hazards & Tactical Props

- **4×12 Amp Pillars (4 corners):** Solid speaker cabinets that block bullets (and bounce Ricochet rounds) for tactical cover. Hitting a pillar with **Amped Power-Chord rounds** or the **Amp Railgun** overcharges it (`3.0s` cooldown), firing **chain-lightning arcs** (`55` damage) to up to 3 enemies within `260 px`.
- **Explosive Pyro Barrels:** Respawn up to 3 active per wave (4 during _Pyro Show_). Shooting or blasting them triggers a `160 px` / `140` damage chain explosion with scorch marks and micro-hitstop.
- **Stage-Edge Flame Vents (Wave 4+):** Beat-synced pairs of telegraphed pyrotechnic fire vents erupt along the stage perimeter, scorching both enemies (`65` dmg) and players (`16` dmg).
- **Pickups (`10%` base drop chance; `20%` with _Scavenger_; `+25%` in 2P co-op):** Magnetically pull toward nearby eligible players and blink before expiring. Includes **Health** (`+25 HP`), **Grenade** (`+1`), and **Weapon Crate** (unlocks the next locked weapon early for the whole team, or refills an Amped magazine + `+25%` Amp Charge if all weapons are unlocked).

---

## Audio & Soundtrack Design

### CC0-1.0 Sample-Backed Heavy Metal Engine (Web Worker Lookahead)

Instead of raw oscillator synthesis, the soundtrack (`src/games/riff-and-reload/audio/`) sequences **16 lossless `.flac` studio samples** sourced exclusively from **CC0 1.0 Universal (Public Domain)** libraries (see [CREDITS.md](./audio/samples/CREDITS.md)) driven by a **Web Worker Lookahead Scheduler** (`workerScheduler.ts`, `25ms` worker tick, `140ms` hardware-timestamped lookahead with automatic `setInterval` fallback on worker errors and clean worker termination on stop):

- **Guitars:** Double-tracked stereo Drop-D palm-muted chugs, multi-sampled open power chords (`D2`, `F2`, `A2`), and bridge-pickup lead shred notes (`FreePats Electric Guitar FSBS dist2`).
- **Bass:** Picked Yamaha RBX electric bass (`E1`, `F1`, `A1`) playing a full octave beneath the guitars (`FreePats Electric Bass YR`).
- **Drums:** Close + overhead studio-mixed 24" kick, 14" rimshot snare, 14" hi-hat, 17" crash, 18" china, and 14"/18" toms (`Karoryfer Big Rusty Drums`).

### Evolving Song Structure (`148 BPM`, Drop-D / D-Phrygian with E-Minor Modulation)

To prevent short-loop fatigue, `arrangements.ts` progresses through a **56-bar (~91s) 14-section multi-movement metal suite** with 8 distinct drum grooves (`thrash`, `driving`, `groove`, `halftime`, `solo`, `dbeat`, `tribal`, `stomp`), 6 rotating bar-4 drum fills, and pass-over-pass harmony/cymbal evolution (preserving your spot across pauses and advancing after Boss waves instead of rewinding to bar 1):

1. **Thrash Gallop Verse** — tight palm-muted gallops, deliberate 16th-note rests, and Phrygian stabs.
2. **Melodic Pre-Chorus** — open driving chord lift (`Bb → C → D → A`).
3. **Anthemic Chorus** — ringing progression (`D → Bb → F → C` / `G → A`) with a melodic lead hook that blooms into twin-guitar harmony on repeat passes and Overdrive.
4. **Syncopated Groove Bridge** — hard stops, chromatic climbs, and 18" china accents.
5. **Punk-Thrash Gallop Verse B** — relentless D-beat drive and pedal-point climbs.
6. **Tribal War-Tom & Bass Interlude** — rhythm and lead guitars drop out for bars 1–2 so picked electric bass and pounding war-toms carry the groove, then slam back in on bars 3–4 with a `B2` pickup into E Minor.
7. **Modulated E-Minor Assault** — whole-step key-center shift up to E Minor / E Phrygian over D-beat drums.
8. **Twin-Guitar Harmony Duel** — harmonized dual-lead melody in E Minor pivoting back to Drop D via `A2`.
9. **Chorus Return** → **Stop-Start Chug Stomp** (full-band dead stops) → **Shred Guitar Solo** → **Half-Time Crusher** → **Double-Kick Climax Chorus** (with octave `D3` slams and twin-guitar harmony) → **Descending Thrash Turnaround**.
10. **Dedicated 24-bar (~39s) Boss Suite** — **Half-Time Breakdown** → **Boss Phrygian Blitz** → **Chug Stomp** → **Modulated E Assault** → **Harmony Duel** → **Shred Solo**.

### Mix Balance & Stinger Philosophy

- **Isolated Buses:** Music routes through `musicMasterBus` (`0.30`–`0.40` gain, dedicated warmth & glue compressor) and `musicDuckBus` (which smoothly fades ringing cymbals to `0` over `20ms` on pause/exit/tab-hide), while all combat SFX route directly to an uncompressed `sfxBus` (`1.05` gain) ahead of a gentle `-3 dB` master limiter. Music can never pump or drown out gunshots, hit impacts, or explosions.
- **Groove-Friendly Stingers:** Gameplay triggers (Amp Shockwave, Perfect Reload, Wave Clear, Boss Intro, Amped Shots) use clean, non-clashing pulses, chimes, clicks, and gentle music ducking (`0.62`–`0.88`) rather than loud out-of-tempo guitar/cymbal slams, preserving musical flow at all times.
