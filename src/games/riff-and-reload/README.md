# Riff & Reload — Gameplay & Design Document

A heavy-metal twin-stick arena shooter built for full-screen Xbox Edge couch play and desktop keyboard/mouse testing. Battle escalating waves of enemies across a reactive concert stage, master **Active Power-Chord Reloads**, surf the beat for bonus damage, chain **Pyro Barrel** explosions, unlock an arsenal of weapons and **Encore Perks**, and survive **The Amp Golem** every 5 waves.

---

## Controls

| Action                  | Xbox Gamepad                | Keyboard / Mouse                        |
| :---------------------- | :-------------------------- | :-------------------------------------- |
| **Move**                | Left Stick                  | `W` `A` `S` `D` / Arrow Keys            |
| **Aim**                 | Right Stick                 | Mouse Pointer                           |
| **Fire Weapon**         | `RT` (Right Trigger)        | Left Click                              |
| **Throw Grenade**       | `LT` (Left Trigger)         | Right Click / `Space` / `E`             |
| **Active Reload**       | `X` (or `RT` during reload) | `R` / `X` (or Left Click during reload) |
| **Stage-Dive Dash**     | `LB` (Left Bumper)          | `Shift`                                 |
| **Swap Weapon**         | `Y`                         | `Q`                                     |
| **Amp Shockwave**       | `RB` or `A` (when charged)  | `F` or `Enter` (when charged)           |
| **Pause / Tutorial**    | `Menu` / `View`             | `Esc`                                   |
| **Menu Confirm / Back** | `A` / `B`                   | `Enter` / `Backspace` / `Esc`           |

- **Aim Coexistence & Controller Smoothing:** Pushing the Right Stick switches immediately to smoothed, deflection-weighted gamepad aiming (using a radial deadzone so gentle tilts give steady fine aim and full deflection sweeps smoothly without snapping) and preserves your last aim angle on release until the mouse pointer actually moves.
- **Gamepad Haptics:** Triggers dual-rumble feedback on weapon shots, dashes, Perfect Reloads, grenades, Amp Shockwave, and player hits.

---

## Core Mechanics

### 1. Weapons & Active "Power-Chord" Reload

Every weapon uses a finite magazine. Reloading starts automatically when empty or manually via **`X` / `R`**.

| Weapon                | Unlock            | Mag | Fire Mode        |     Damage     | Special                                              |
| :-------------------- | :---------------- | :-: | :--------------- | :------------: | :--------------------------------------------------- |
| **Heavy Pistol**      | Wave 1            | 12  | Semi-auto        |       25       | Accurate opener, low recoil                          |
| **Sawed-Off Shotgun** | Wave 2 (or crate) |  4  | Semi-auto        | 18 × 5 pellets | Heavy close-range burst & knockback                  |
| **Auto-Riff SMG**     | Wave 3 (or crate) | 28  | Full-auto (hold) |       14       | Rapid crowd shredder                                 |
| **Amp Railgun**       | Wave 4 (or crate) |  5  | Semi-auto        |       72       | High-velocity bolt, pierces 4 foes & frontal shields |

- **Active Reload Bar:** While reloading, a progress bar appears below the player with a golden **Sweet Spot** (`52%–72%`, widened by the _Extended Mag_ perk).
  - **Perfect Reload:** Pressing **`X` / `R`** (or **`RT` / LMB**) inside the sweet spot refills the magazine immediately, grants `+0.20` Intensity + `+15%` Amp Charge, and turns the entire magazine into **Amped Power-Chord Rounds** (`+35%` damage, `+1` pierce, bypasses Shielded Roadies).
  - **Jam Penalty:** Pressing outside the sweet spot briefly jams the reload (`+0.35s` penalty). Doing nothing completes a normal reload cleanly.

### 2. Stage-Dive Dash (`LB` / `Shift`)

- Launches a fast directional burst (`780 px/s` for `0.16s`) along your movement vector (or aim direction if stationary) with `0.22s` of invulnerability frames and green afterimage trails.
- `1.1s` cooldown (displayed as a compact bar beneath the player), reduced by 25% with the _Stage-Dive Slam_ perk.

### 3. Metal Intensity, Overdrive Shred & Amp Shockwave

- **Metal Intensity Bar (Top-Center):** Rises from shooting, kills, grenades, Perfect Reloads, and active threats; decays smoothly toward an activity floor during lulls.
  - Reaching **`>= 85%`** activates **OVERDRIVE SHRED**: glowing crimson player aura & stage border, `+25%` fire rate, `+20%` bullet damage, `+1` bullet pierce, and `2×` combo multiplier (capped at `8×`).
- **Amp Shockwave Charge Bar (Purple bar under Intensity):** Fills steadily from kills and Perfect Reloads (does not decay over time).
  - When full (`RB / F: AMP BLAST READY!`), pressing **`RB` / `A` / `F`** unleashes a `260 px` shockwave that **vaporizes all enemy projectiles**, deals `75` damage, and knocks back all enemies in range. (Kills from the shockwave itself do not self-refill the bar.)

### 4. Soft On-Beat Rhythm Sync

- Shooting or dashing near the quarter-note beat of the soundtrack (telegraphed by a subtle cyan pulse on the reticle ring and center-stage floor ring) awards a **Beat Sync** bonus: **`+15%` shot damage**, cyan tracer tint, and extra Metal Intensity.
- Off-beat play is never penalized—controls remain 100% responsive and free-form.

### 5. Grenades (`LT` / Right Click / `Space` / `E`)

- Start with 3 grenade slots (up to 4 with _Mega Pyro_). Grenades slide with friction, bounce off arena walls and Amp Pillars, blink faster as the `1.5s` fuse runs down, show a dashed blast-radius preview during the final `0.5s`, and detonate for `120` AOE damage (`155 px` radius).

### 6. Combo Multiplier, Wave Clear Bonus & Persistent High Score

- Chaining kills within a `3.5s` decay window ramps the score multiplier: `1× → 2× (3 kills) → 3× (6) → 4× (10) → 6× (16) → 8× (24)` (doubled up to `8×` during Overdrive). Taking damage resets combo to 0.
- Clearing a wave awards `wave × 250 × multiplier` bonus points.
- **Best Score** and **Highest Wave** persist locally in `localStorage` and display on both the HUD and Game Over overlay.

---

## Encore Upgrade Perks

After clearing every 2nd wave (Waves 2, 4, 6, …), gameplay pauses to present **3 Encore Upgrade cards** (navigate with Left/Right or hover, and confirm with `A`/`Enter`/Click). A brief `0.65s` input grace lockout prevents accidental mid-combat button presses from picking a card before you can read it:

| Perk                | Effect                                                                       |
| :------------------ | :--------------------------------------------------------------------------- |
| **Cluster Bombs**   | Primary grenades split into 3 fast mini-bomblets on detonation               |
| **Ricochet Rounds** | Player bullets bounce once off arena walls & Amp Pillars                     |
| **Vampiric Riff**   | Heal `+6 HP` every 4 kills                                                   |
| **Stage-Dive Slam** | Dashing damages (`45`) & knocks back nearby enemies; `-25%` dash cooldown    |
| **Extended Mag**    | `+35%` magazine capacity across all weapons & wider Active Reload sweet spot |
| **Mega Pyro**       | `+35%` grenade blast radius & `+1` max grenade slot                          |
| **Amp Surge**       | `+35%` faster Amp Shockwave charge & `+32%` larger blast radius              |
| **Metal Jacket**    | `+25` Max HP & instant `+35 HP` heal                                         |

---

## Enemies & Boss Waves

| Archetype                |   Introduced    | Silhouette                                | Behavior & Counterplay                                                                                                                                                               |
| :----------------------- | :-------------: | :---------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rusher**               |     Wave 1      | Spiky red chevron                         | Fast melee chaser; easily pushed back with bullet knockback                                                                                                                          |
| **Shooter**              |     Wave 2      | Orange diamond + barrel                   | Strafes at medium range firing single shots                                                                                                                                          |
| **Spreader**             |     Wave 3      | Purple winged twin-barrel                 | Fires 3-bullet fan volleys from range; dash through or flank                                                                                                                         |
| **Pyro Bomber**          |     Wave 3      | Yellow/red hazard orb                     | Rushes in and **explodes on death** (`85` dmg to nearby foes, `18` to player if too close)—great for chain kills                                                                     |
| **Brute**                |     Wave 4      | Hulking horned crimson octagon            | High HP, knockback-resistant, performs a **telegraphed bull-charge** with a glowing windup aura                                                                                      |
| **Shielded Roadie**      |     Wave 4      | Cyan armored body + curved frontal shield | Deflects normal frontal bullets; counter with flanking, Dash, Grenades, Amp Shockwave, Railgun, or Amped Power-Chord rounds                                                          |
| **The Amp Golem (Boss)** | Wave 5, 10, 15… | Massive red/gold horned speaker stack     | Dedicated Boss HP Bar, cycles 10-bullet radial spirals, 5-shot heavy fans, and bull-charges; summons Rusher reinforcements at `<= 50%` HP; drops guaranteed Health + Grenade pickups |

### Pickups & Tactical Stage Props

- **4×12 Amp Pillars (4 corners):** Solid speaker cabinets that block enemy/player bullets (and bounce Ricochet rounds) for tactical cover.
- **Explosive Pyro Barrels:** Respawn up to 3 active per wave. Shooting or blasting them triggers a `160 px` / `140` damage chain explosion with scorch marks and micro-hitstop.
- **Pickups (24% drop chance):** **Health** (`+25 HP`), **Grenade** (`+1`), and **Weapon Crate** (unlocks the next locked weapon early, or grants an Amped magazine + `+25%` Amp Charge if all weapons are unlocked).

---

## Audio & Soundtrack Design

### DOOM-Inspired Death Metal Web Audio DSP Engine (`160 BPM`, D Phrygian Dominant)

Riff & Reload synthesizes a dark, menacing, **DOOM (2016) / Death Metal** soundtrack directly in Web Audio (`src/games/riff-and-reload/audio/`) using strict DSP signal chains and clock decoupling:

- **Web Worker Lookahead Scheduler (`workerScheduler.ts`):** Uses Chris Wilson's lookahead pattern—a dedicated Blob Web Worker fires a `25ms` tick off the main game thread while scheduling 16th-note subdivisions `100ms` ahead against hardware `AudioContext.currentTime`, keeping double-kick drums and chugs rock-solid even during dense bullet-hell frames.
- **Heavy Metal Guitar DSP Chain (`metalAudio.ts`):** Dual detuned `sawtooth` oscillators (`±6 cents` in Drop D, `D2 = 73.42 Hz`) + unmuted perfect fifth (`A2 = 110 Hz`) at Tier 1+ → per-note **60ms palm-mute low-pass envelope (`2800 Hz → 450 Hz`)** → **110 Hz pre-distortion tightener** → **4× oversampled asymmetric `tanh` `WaveShaperNode`** → **4×12 cabinet emulation** (`3800 Hz` `Q = 1.2` lowpass, `750 Hz` `-4 dB` mid-scoop, `165 Hz` cab resonance) → kick-sidechained sub-bus.
- **Punchy Synthesized Metal Drums & Sub-Bass:** Kick drum pairs a rapid `140 Hz → 48 Hz` (`45ms`) sub-drop with a `12ms` `3.5 kHz` beater-click burst so 16th-note double-kicks cut cleanly through distorted guitars; snare layers a `185 Hz` triangle shell with `900 Hz` highpass noise into a `WaveShaperNode` soft-clipper; plus metallic hi-hat, crash, china, bar-4 tom fills, and seismic `105 Hz → 38 Hz` 808 sub-drops.

### Deterministic Riff-Mask Escalation (Quantized to 2-Bar Boundaries)

In `riffEngine.ts`, a 16-step binary rhythmic mask (`[1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0]`) and 4 rotating 2-bar **D Phrygian Dominant** (`[0, 1, 4, 5, 7, 8, 10]` + tritone) contours escalate deterministically across 4 tiers—shifting strictly on **2-bar (`32-step`) boundaries**:

1. **Tier 0 (`0.0–0.3`, Low Action):** Palm-muted Drop-D root pedals on the sparse syncopated mask with crushing half-time drums (snare on beat 3).
2. **Tier 1 (`0.3–0.6`, Building Wave):** Unmutes the fifth (`A2`) for roaring power chords, opens the cabinet filter on accents, and drives beats 2 & 4 snare + bar-4 fills.
3. **Tier 2 (`0.6–0.85`, High Density):** Fills mask `0`s with continuous 16th-note palm-muted chug gallops and engages continuous 16th-note double-kick drums.
4. **Tier 3 (`0.85–1.0`, Overdrive / Boss):** Adds an octave-higher harmonized Phrygian Dominant lead guitar/synth layer (updating scale degrees on 2-bar boundaries) and alternates Boss Half-Time Breakdowns with Full Double-Kick Chaos during Boss Waves.

### Mix Balance & Stinger Philosophy

- **Isolated Buses:** Music routes through `musicMasterBus` (`0.34`–`0.44` gain, glue compressor, big-SFX ducking), while all combat SFX route directly to an uncompressed `sfxBus` (`1.05` gain) ahead of a `-2.5 dB` master limiter so gunshots, reloads, shield blocks, and explosions always cut cleanly above the metal mix.
- **Groove-Friendly Stingers:** Gameplay triggers (Amp Shockwave, Perfect Reload, Wave Clear, Boss Intro, Grenade Explosion) use crisp pulses, chimes, and gentle music ducking (`0.70`–`0.86`) rather than clashing slams.
