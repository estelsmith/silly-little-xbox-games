# Paint the Bar Red — Audio Assets (`assets-src/paint-the-bar-red/`)

Reproducible local-AI + clean dry transient DSP audio asset pipeline for `src/games/paint-the-bar-red/` (**84 compiled `.mp3` clips** across 6 scenario music loops, 5 continuous stereo ambience/power loops, and 73 material-distinct combat/vocal/firearm/power/UI SFX).

## Authoring Methodology (3-Tier High-Craft Protocol)

1. **Multi-Seed Local Generation:**
   - **SFX, Vocals & Ambience (`tangoflux`):** Generated via `scripts/audio/tangoflux_runner.py` with pure physical foley prompts (zero negations, zero film/game buzzwords) and distinct seeds for every round-robin member and every material class (zero cross-group WAV cloning).
   - **Scenario Music (`acestep`):** Generated via `scripts/audio/acestep_runner.py` (ACE-Step 1.5 MLX) across all 3 venues × 2 states (`music-bar-brawl` 144 BPM E Minor heavy distorted biker hard rock, `music-bar-calm` 102 BPM E Minor roadhouse blues-rock jukebox, `music-disco-brawl` 128 BPM A Minor 1978 funk-disco fight anthem, `music-disco-calm` 118 BPM A Minor disco lounge, `music-prison-brawl` 138 BPM D Minor industrial metal riot rock, `music-prison-calm` 92 BPM D Minor institutional tension) with explicit `negativePrompt` guardrails and multi-seed auditioning.
2. **Clean Dry Transient & Spectral Craft (`scripts/layer_sfx.py`):**
   - Run via `.cache/audio-tools/tangoflux/.venv/bin/python assets-src/paint-the-bar-red/scripts/layer_sfx.py`.
   - **Zero boxy baked early reflections on dry SFX:** Individual `.wav` clips stay crisp, punchy, and un-boxy with natural unchopped decay tails, rich `60–220 Hz` chest weight, scooped `420–460 Hz` mud, smooth `2.5–6 kHz` bite, silky `1.0–2.5%` open air in `8–20 kHz` (zero `lowpassHz <= 8000` muffling), `<= 10 ms` lead-in onset, and `0` clipping.
   - Cohesive room glue is supplied at runtime by `SoundBank`'s smooth diffuse stereo velvet-noise reverb send + `DynamicsCompressorNode` master bus (mirrored in `scripts/stitch_audio_pairs.py`).
3. **Compilation & Verification:**
   - Compile: `mise exec -- yarn audio:build --game paint-the-bar-red`
   - Validate: `mise exec -- yarn audio:check --game paint-the-bar-red`
   - Forensic Audit: `python3 .agents/skills/game-reference-bible/scripts/blind_audio_pairs.py audit --game paint-the-bar-red`
   - Full 8-Pair Stitch: `.cache/audio-tools/tangoflux/.venv/bin/python assets-src/paint-the-bar-red/scripts/stitch_audio_pairs.py --mode full ...`
