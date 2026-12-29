# Sludge Squad Audio Sources & Licensing

All compiled `.mp3` clips in `src/games/sludge-squad/assets/audio/` are declared in
`assets-src/sludge-squad/audio.json` and compiled reproducibly via `yarn audio:build --game sludge-squad`.

## Source Provenance

1. **Verified CC0 1.0 Public Domain Dry Recorded Firearms (`ar-shot-1..3`, `turret-hmg-shot-1..2`):**
   - **Library:** _The Free Firearm Sound Effects Library_ by Still North Media / Ben Jaszczak (and contributors Brian Nelson, Kevin Heras, Matthew Nanney).
   - **License:** **CC0 1.0 Universal (Public Domain Dedication)** — no copyright restrictions, no attribution required.
   - **Source Mirror:** `https://github.com/buddingmonkey/FreeFirearmsSFXLibrary` (also mirrored on OpenGameArt: `https://opengameart.org/content/the-free-firearm-sound-library`).
   - **Mastered via `assets-src/sludge-squad/scripts/master_hybrid_sfx.py` (`polish_cc0_livefire`):** preserves the genuine 96 kHz / 24-bit live-fire AK-47, AR-15, SKS, Mosin 7.62×54R, and .300 Blackout attack crack and natural outdoor decay tail while balancing 5-band chest weight and upper air (`2.0–4.7%` in `8–20 kHz`) with zero pitched sine-chirp knocking.

2. **Project-Local AI Generation & Hybrid Broadband DSP Mastering (All Remaining Clips):**
   - **SFX, Foley, Firearms, Footsteps, Vocals & Loops:** Generated locally via **TangoFlux** (`scripts/audio/tangoflux_runner.py`, exact prompts & seeds recorded in `audio.json`) and mastered via `assets-src/sludge-squad/scripts/master_hybrid_sfx.py`.
     - **Firearms (`shotgun-shot-1..2`, `turret-hmg-shot-3`, `smg-shot-1..2`, `revolver-shot`, `sniper-shot`):** Multi-seed TangoFlux takes layered with non-tonal broadband low-frequency chest concussion (`26–112 Hz`), scooped hollow knocking band (`170–420 Hz`), short damped non-ringing steel bolt/action transients, and full rolling outdoor valley decay tails (`0.42–0.94s`).
     - **Footsteps (`footstep-concrete-1..2`, `footstep-mud-1..2`):** Natural multi-step TangoFlux human walking recordings sliced to clean single heel-to-toe boot footfalls with soft broadband weight transfer (concrete tread scuff & wet mud squelch/suction, zero pitched sine knocking).
     - **Boss / Skills:** `boss-slam.wav` (layered quarry granite blast seed `64279` + seismic boulder shockwave seed `64013`), `boss-roar.wav` (layered raw predator throat grit seed `65011` + deep chest sub-roar seed `65147`), `skill-barricade.wav` (layered Tesla electric lock seed `69257` + armored steel slam seed `69019`).
   - **Music & Stingers:** Generated locally via **ACE-Step 1.5 MLX** (`scripts/audio/acestep_runner.py`, seeds/prompts in `audio.json`) and beat-locked/loop-mastered via `master_hybrid_sfx.py`.
     - Round 4 `music-horde.wav`: ACE-Step seed `61153` (`111 BPM`, `D minor`, dark ominous gothic industrial horror doom metal + cinematic war drums + John Carpenter horror synth), beat-locked 4-bar drop loop (`8.65s`).
