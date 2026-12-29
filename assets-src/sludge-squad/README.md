# Sludge Squad Audio Sources & Licensing

All compiled `.mp3` clips in `src/games/sludge-squad/assets/audio/` are declared in
`assets-src/sludge-squad/audio.json` and compiled reproducibly via `yarn audio:build --game sludge-squad`.

## Source Provenance

1. **Verified CC0 1.0 Public Domain Dry Recorded Firearms (`ar-shot-1..3`, `turret-hmg-shot-1..2`):**
   - **Library:** _The Free Firearm Sound Effects Library_ by Still North Media / Ben Jaszczak (and contributors Brian Nelson, Kevin Heras, Matthew Nanney).
   - **License:** **CC0 1.0 Universal (Public Domain Dedication)** — no copyright restrictions, no attribution required.
   - **Source Mirror:** `https://github.com/buddingmonkey/FreeFirearmsSFXLibrary` (also mirrored on OpenGameArt: `https://opengameart.org/content/the-free-firearm-sound-library`).
   - **Individual 96 kHz / 24-bit live-fire shots sliced & mastered via `assets-src/sludge-squad/scripts/master_hybrid_sfx.py` (`craft_cc0_ar` / `craft_cc0_hmg`):**
     - `ar-shot-1.wav`: `Prepared SFX/AK-47/C_28P.wav` (shot #1) + `Prepared SFX/AR-15/D_32P.wav` (shot #1 high-velocity supersonic crack) + clean sub chest kick, bolt clack, and urban/canyon slapback IR.
     - `ar-shot-2.wav`: `Prepared SFX/AK-47/C_28P.wav` (shot #2) + `Prepared SFX/AR-15/D_32P.wav` (shot #2 high-velocity crack).
     - `ar-shot-3.wav`: `Prepared SFX/SKS/U_14P.wav` (shot #1) + `Prepared SFX/AK-47/C_28P.wav` (shot #3 high-velocity crack).
     - `turret-hmg-shot-1.wav`: `Prepared SFX/Mosin Nagant/M_21P.wav` (shot #1, 7.62×54R full-power rifle blast) + `Prepared SFX/Savage 10 .300 Blackout/T_27P.wav` (shot #1 upper crack) + `.50-cal` low-end concussion & cast-iron breech slam.
     - `turret-hmg-shot-2.wav`: `Prepared SFX/Mosin Nagant/M_21P.wav` (shot #2) + `Prepared SFX/Savage 10 .300 Blackout/T_27P.wav` (shot #2 upper crack).

2. **Project-Local AI Generation & Hybrid DSP Mastering (All Remaining Clips):**
   - **SFX, Foley, Vocals & Loops:** Generated locally via **TangoFlux** (`scripts/audio/tangoflux_runner.py`, seeds/prompts in `audio.json`) and mastered via `assets-src/sludge-squad/scripts/master_hybrid_sfx.py`.
     - Round 4 surgical rebuilds: `boss-slam.wav` (layered quarry granite blast seed `64279` + seismic boulder shockwave seed `64013`), `boss-roar.wav` (layered raw predator throat grit seed `65011` + deep chest sub-roar seed `65147`), `skill-barricade.wav` (layered Tesla electric lock seed `69257` + armored steel slam seed `69019`).
   - **Music & Stingers:** Generated locally via **ACE-Step 1.5 MLX** (`scripts/audio/acestep_runner.py`, seeds/prompts in `audio.json`) and beat-locked/loop-mastered via `master_hybrid_sfx.py`.
     - Round 4 `music-horde.wav`: ACE-Step seed `61153` (`111 BPM`, `D minor`, dark ominous gothic industrial horror doom metal + cinematic war drums + John Carpenter horror synth), beat-locked 4-bar drop loop (`8.65s`).
