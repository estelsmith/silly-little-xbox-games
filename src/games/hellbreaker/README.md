# Hellbreaker (`hellbreaker`)

3D dark-medieval first-person siege shooter built with **Babylon.js (`@babylonjs/core`)** for Xbox TV & desktop browsers, inspired by _DOOM: The Dark Ages_.

## Core Combat & 90%+ Parity Features

1. **Shield Saw — Block, Green Hell Surge Parry, Throw & Shield Charge:**
   - **Block & Parry (`LT` / `RMB` / `E`):** `50 ms` shield raise hard-cancels weapon recovery, weapon swaps, melee swings, and active Shield Charges, and recalls a thrown Shield Saw. Absorbs attacks in a `110°` frontal arc (`150+` Shield HP, regenerates after `1.4s`; shattering causes a `2.5s` Guard Break). Timing your block inside the slider-driven **Green Hell Surge Parry** window (`140–400 ms`) reflects green projectiles at `2.5×` damage, staggers heavy melee attacks, refills `+1`/`+2` melee charges, procs your equipped **Shield Rune**, and triggers hitstop + `0.35×` micro-slow-mo.
   - **Shield Throw & Embed (`LB` / `Shift`):** Hurl the serrated Shield Saw up to `28m` to cleave through fodder, embed into Heavy/Boss demons for saw-grind stun, shatter **Superheated Metal Armor**, and detonate **Shredder Pincushion** spikes.
   - **Shield Charge Bull-Rush (`LT + RT` / `RMB + LMB`):** Target-locked (`±16°`, `20m`) `28 m/s` ram that obliterates fodder, shatters destructible courtyard barricades to expose hidden Gold/Ruby/Life Sigil caches, and triggers a `4.5m` AoE stagger slam.
   - **4 Parry Shield Runes:** `Ground Fissure`, `Holy Swarm`, `Auto Turret`, and `Heaven Splitter` (lightning chain).
2. **8 Heavy Firearms (`5` Ammo Pools) + `0.15×` Slow-Mo Weapon Wheel:**
   - **Shotgun Class:** `Combat Shotgun` & `Super Shotgun` (`Shells`)
   - **Railspike Class:** `Shredder` (embeddable Pincushion spikes) & `Impaler` (`2×` headshot + _Stalwart_ parry empowerment) (`Spikes`)
   - **Plasma Class:** `Accelerator` (heat-ramp fire rate) & `Cycler` (Shock chain lightning) (`Cells`)
   - **Siege & Ultimate:** `Chainshot` (chargeable flail-cannon with _Eldritch Blessing_ free parry charge) (`Cores`) and `BFC` (Ballistic Force Crossbow firing arcane tendril bolts) (`BFC Bolts`).
   - Tap `Y` / `Q` to quick-swap previous weapon; **hold `Y` / `Q` (`≥ 180 ms`)** to open the **`0.15×` Slow-Mo Radial Weapon Wheel**. Press `X` / `R` to swap weapon variants or D-Pad / `1–4` for direct weapon classes.
3. **3 Charge-Based Heavy Melees, Armor Puzzles & First-Person Glory Strikes:**
   - Unlock and equip `Power Gauntlet` (`3→4` charges, escalating combo), `Iron Flail` (`140°` cleave, `2.5×` armor shred, Armor drops), and `Dreadmace` (`4.5m` AoE, Health + full Universal Ammo burst).
   - **Superheated Metal Armor & Blue Energy Shield Puzzles:** Heat enemy metal armor white-hot and shatter it with Shield Throw/Charge/Flail/full Chainshot (`5.0m` molten AoE); overload blue energy shields with `Accelerator`/`Cycler` for a `5.5m` electric chain explosion (`Shocked` `+25%` dmg).
   - **First-Person Glory Strikes (`RB` / `F`):** Execute Violet **Dazed** demons within `5.5m` for a `0.35s` lunge with brief invulnerability and vitals/ammo bursts.
4. **5-Wave Siege Escalation, Sentinel Shrine, Difficulty Sliders & Atlan Mech Climax:**
   - **8 Enemy Archetypes across 5 Waves:** `Imp Stalker`, `Iron Shield Trooper`, `Plasma Shield Trooper`, `Hell Knight`, `Mancubus`, `Leader Demon` (Golden Morale Shield linked to its warband -> drops `Demonic Essence` raising max HP/Armor/Ammo), Wave 4 3-phase **`Vagary Champion` Boss** (Crimson Trapezoid HP + Violet Stagger Bar + Acid Pools), and Wave 5 playable **Atlan Mech vs. Hell Titan** colossal showdown (3-hit Punch Combo, `280 ms` Perfect Dodge, Earth Stomp hull repair, Rocket Punch Finisher).
   - **Sentinel Shrine (`B` / `X` near altar):** 3-card upgrade forge (`GUNS`, `SHIELD`, `MELEE`) with 12 upgrades spending Gold/Rubies/Wraithstones plus live Rune & Melee loadout switching, paired with `Life Sigils` (`0..3`) lethal auto-revives.
   - **Live Difficulty Sliders:** 4 presets (`Aspiring Slayer`, `Hurt Me Plenty`, `Ultra-Violence`, `Nightmare`) + 6 live sliders (`Game Speed`, `Parry Window`, `Projectile Speed`, `Daze Duration`, `Damage to Slayer`, `Damage to Demons`) persisted in `localStorage`.
5. **Custom 3D Asset & AI Audio Pipelines:**
   - **31 Headless Blender `.glb` Models** (`assets-src/hellbreaker/models.json` -> `src/games/hellbreaker/assets/*.glb` + `models.generated.ts`): 11 dual-hand & Atlan viewmodels, 6 rigged demon/boss/titan characters, 4 gothic siege props, 9 gothic 3D pickups, and the live rigged Title `slayer-diorama.glb`, compressed with ETC1S albedos + 512px UASTC ORM maps (`22.3 MB` total) and streamed in two priority tiers (`15` Tier-1 Title + Wave 1 models behind an opaque gothic loading screen with 3-pass multi-light shader warmup, `16` Tier-2 models silently in the background) within a strict `≤ 4` active Babylon light budget.
   - **49 Compiled `.mp3` Audio Clips** (`assets-src/hellbreaker/audio.json` -> `src/games/hellbreaker/assets/audio/*.mp3` + `audio.generated.ts`): 4 adaptive bar-aligned dark-medieval metal OST tracks (`music-title`, `music-combat`, `music-boss`, `music-atlan`), gothic hall IR reverb, continuous Shield Saw & brazier loops, and spatialized combat/demon SFX via `SoundBank`.

## Controls

All gameplay and menu input routes through `src/shared/input.ts` (`SharedInput`) with live Xbox glyph (`src/shared/xboxIcons.ts`) and KBM keycap switching.

| Action                                | Xbox Gamepad               | Keyboard & Mouse                    |
| :------------------------------------ | :------------------------- | :---------------------------------- |
| Move / Forward Auto-Sprint            | Left Stick (`LS`)          | `W A S D` / Arrow Keys              |
| Look / Aim                            | Right Stick (`RS`)         | Pointer-Lock Mouse (`Click` canvas) |
| Fire / Chainshot Charge / Atlan Jab   | `RT`                       | `Left Click`                        |
| Shield Block & Parry / Atlan Dodge    | `LT`                       | `Right Click` / `E`                 |
| Shield Charge Bull-Rush               | `LT` + `RT`                | `Right Click` + `Left Click`        |
| Shield Throw / Recall / Atlan Stomp   | `LB`                       | `Shift`                             |
| Heavy Melee / Glory Strike            | `RB`                       | `F`                                 |
| Quick-Swap (Tap) / Weapon Wheel Hold  | `Y`                        | `Q`                                 |
| Variant Swap / Rocket Punch / Shrine  | `X`                        | `R` / `X`                           |
| Jump / Auto-Mantle / Atlan Dodge      | `A`                        | `Space`                             |
| Sentinel Shrine Interact (near altar) | `B` / `X`                  | `B` / `R`                           |
| Direct Weapon Class Slots + BFC       | `D-Pad Up/Right/Down/Left` | `1` / `2` / `3` / `4` (`G`)         |
| Pause / Controls / Sliders Tabs       | `Menu` (`LB`/`RB` tabs)    | `Esc` (`Shift`/`F` tabs)            |
| Menu Navigate / Adjust / Confirm      | `D-Pad` / `LS` + `A`       | Arrows / `W A S D` + `Enter`/Click  |

## Architecture

- `types.ts`, `constants.ts`, `simGeometry.ts`, `storage.ts`: Frozen contracts, Sentinel Courtyard geometry (`ARENA_OBSTACLES`, `2.75m` battlements, `1.45m` mantle ledges, destructible barricades, `SENTINEL_SHRINE_POS`), orthogonal `PALETTE` tokens, and `localStorage` persistence for records & Difficulty Sliders.
- `weapons.ts`, `enemies.ts`, `progression.ts`, `simulation.ts`: Pure deterministic headless simulation driving all 8 firearms, 3 melees, 4 Shield Runes, Superheated Metal & Plasma Overload armor puzzles, Glory Strikes, 5-wave AI + Vagary Boss + Atlan Mech duel, Sentinel Shrine, Essence caps, Life Sigils, and Difficulty Sliders.
- `modelCatalog.ts`, `arenaBuilder.ts`, `viewmodels3d.ts`, `entities3d.ts`, `vfx3d.ts`, `worldRenderer.ts`: Tree-shakeable Babylon.js 3D renderer with two-tier sliding-window streaming for 31 ETC1S/KTX2 `.glb` models, 3-pass multi-light (4/3/2-light) + skeletal shader warmup, 4 dynamic biome lighting moods (`≤ 4` lights), wet-basalt specular arena, dual-hand viewmodels, 6 orthogonal unlit status overlays, and `worldRevision`-flushed VFX pools.
- `hudStyles.ts`, `hudMenus.ts`, `hud.ts`: Zero-`backdrop-filter` 10-foot Xbox TV `1280×720` HUD (objective tracker, 11-dot compass, Crimson Trapezoid Boss HP + Violet Stagger bar, Atlan Finisher meter, currencies & Life Sigils, 4 weapon reticles + Glory Strike lock, Shield Dial + Rune badge, live Slayer Portrait + chevrons, 3-card Sentinel Shrine, `0.15×` Radial Weapon Wheel, and Pause Controls/Sliders).
- `audio.ts`, `audioFallback.ts`: `SoundBank`-backed adaptive OST, gothic hall convolution reverb, pitch-ramped Shield Saw & brazier loops, visibility/shared-context lifecycle hygiene, and procedural Web Audio fallback.
- `sceneController.ts`, `index.ts`: `UniversalCamera`, complete `SharedInput` routing (Weapon Wheel tap/hold, Shield Charge, Shrine proximity, Atlan controls), pointer-lock hygiene, dual-motor Xbox rumble profiles, `GameDebugHandle`, and `mountHellbreaker`.

## Debug Actions (`window.__GAME_DEBUG__`)

Available in dev mode, `VITE_ENABLE_DEBUG=true`, or `?debug=1`:

- **Controls (`invoke`):** `freezeSim`, `stepFrame`, `resetRun`, `godMode`
- **Actions:** `preloadModels()`, `startRun()`, `retryWave()`, `setMode(mode)`, `setPaused(paused)`, `resetRun(startPlaying?)`, `setFreezeSim(frozen)`, `stepSim(dt?)`, `setInputMode(mode)`, `setPlayerPose(x, y, z, yaw, pitch)`, `setPlayerVitals(hp, armor?, shells?, shieldHp?)`, `equipWeapon(id, instant?)`, `equipMelee(id)`, `equipRune(id)` / `equipShieldRune(id)`, `openWeaponWheel(open?)` / `setWeaponWheelOpen(open)`, `openShrine()`, `closeShrine()`, `buyUpgrade(id)`, `grantCurrencies(gold, rubies, wraithstones, sigils?)`, `setSliders(partial)` / `setDifficultySliders(partial)`, `applyDifficultyPreset(preset)`, `setSlidersPanelOpen(open)`, `setControlsGuideOpen(open)`, `spawnEnemy(kind, x, z, aiState?)`, `spawnProjectile(kind, x, y, z, vx, vy, vz)`, `clearEnemiesAndProjectiles()`, `spawnCombatShowcase()`, `spawnIncomingParryOrb()`, `spawnSuperheatShowcase()`, `triggerParryShowcase()`, `triggerShieldBlock()`, `triggerShieldThrow()`, `triggerShieldCharge()`, `triggerGloryStrike()`, `triggerMelee()`, `superheatEnemy(id)`, `dazeEnemy(id)`, `startLeaderWave()`, `startBossShowcase()` / `startBossFight()`, `startAtlanShowcase()` / `startAtlanClimax()`, `forceWave(wave)`, `forceOutcome(outcome)`, `forceVictory()`, `forceDefeat()`, `clearBannerAndToast()`, `resetVisualPhase()`, `returnToLauncher()`
