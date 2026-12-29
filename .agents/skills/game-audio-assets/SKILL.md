---
name: game-audio-assets
description: >-
  Reproducible local-AI game audio generation (TangoFlux SFX + ACE-Step 1.5 MLX music),
  ffmpeg mastering, MP3 compilation, and shared Web Audio runtime pipeline for Silly Little Xbox
  Games. Use this skill whenever generating, editing, mastering, importing, or integrating sound
  effects, loops, ambience, impulse responses, or music tracks for any game in src/games/.
---

# Game Audio Assets & Web Audio Runtime Pipeline

This workspace uses a reproducible, project-local audio asset pipeline (zero global Python
installs; CI-safe pure-Node verification via `yarn audio:check`):

1. **Project-Local Setup (once per machine):** Toolchain binaries (`python`, `uv`, `ffmpeg`) are
   managed by `mise` in `.mise.toml`. Run `yarn audio:setup` (or `yarn audio:setup tangoflux` /
   `yarn audio:setup acestep`) to install isolated Python virtual environments under
   `.cache/audio-tools/` (gitignored).
2. **Authoring & Generation (local):** Declare clips in `assets-src/<game-id>/audio.json` and place
   hand-authored `.wav`/`.flac` files—or generate raw `.wav` clips locally via `yarn audio:generate`
   using **TangoFlux** (SFX, foley, loops, ambience) and **ACE-Step 1.5 MLX** (instrumental music).
3. **Audition & Mastering (local):** Listen to generated `.wav` / compiled `.mp3` files directly
   with `read_file`, iterate prompts/seeds/trimming as needed, then run `yarn audio:build` to
   master with `ffmpeg` (trim, EQ, seamless loop crossfade, fade in/out, EBU R128 loudness or
   short-transient peak limiting), encode to `src/games/<game-id>/assets/audio/<id>.mp3`, and emit
   typed `src/games/<game-id>/assets/audio.generated.ts`.
4. **Verification (CI-safe, enforced in `yarn verify`):** `yarn audio:check` parses compiled `.mp3`
   binaries purely in Node (no `ffmpeg` or Python required in CI), enforces file size & format
   budgets, checks `@source-hash` freshness against `audio.generated.ts`, and blocks untracked
   `.mp3`/`.wav`/`.ogg`/`.m4a` files committed anywhere in `src/games/*/assets/`.

Never commit untracked audio files directly inside `src/games/<game-id>/assets/`—`yarn audio:check`
rejects any audio file not declared in `assets-src/<game-id>/audio.json`.

## Choosing an Engine & Prompt Craft

- **TangoFlux (`engine: "tangoflux"`):** Best for **SFX, foley, weapons, impacts, UI, vehicle
  loops, and environmental ambience** (`0.5s–15s`, 44.1 kHz stereo).
  - Be purely physical and acoustic: describe physical source, material, distance, and decay (e.g.,
    `"close-up pump-action shotgun blast outdoors, crisp crack and punchy low thump, short natural tail"`).
  - **CRITICAL TangoFlux Prompt Rule (No Negations / No Film Words):** TangoFlux does not support
    negative conditioning—it attends to _every_ noun in the prompt! **NEVER** write `"no music"`,
    `"no voices"`, `"no horns"`, `"no thunder"`, `"no sirens"`, `"cinematic"`, `"horror movie"`,
    or `"action game"` in TangoFlux prompts, or TangoFlux will inject music chords, horns, thunder,
    or voices into your SFX. Describe strictly what you _want_ to hear in pure physical foley terms.
  - For rapid-fire or frequent SFX (footsteps, gunshots, zombie growls), generate **2–3 variations**
    sharing a `"group"` (different `seed`s) so `SoundBank.playGroup(...)` cycles naturally.
  - **Video-Game Rapid-Fire Weapon Rule:** Never use long (`0.6s+`), shrill outdoor rifle cracks OR
    heavy lowpass filters (`<= 8 kHz`, which turn guns into muffled "knocking on doors" and kill
    `8–14 kHz` ballistic crack). Match the AAA firearm power curve: **0ms transient onset**, tight
    **`0.20s–0.28s` decay**, strong `30–85 Hz` chest sub-thump, **scooped boxy `250–750 Hz`**, and
    **open `1–14 kHz` muzzle crack + metallic bolt bite** across matched round-robin takes, minimal
    reverb send (`≤0.08`), and **no `duckMusic`** on rapid fire. Use continuous `kind: "loop"`
    assets for beam/flamethrower weapons, and always audition a simulated rapid-fire burst at the
    actual in-game fire rate!
  - **No Cross-Weapon Cloning or Blanket Muffling (HARD RULE):**
    - **NEVER** clone one weapon's `.wav` into a different weapon class via `playbackRate` (e.g.,
      pitching an AR shot into an HMG, SMG, and Revolver). Distinct weapon classes must have
      distinct source audio; round-robin variants within the same group should come from distinct
      seeds or recordings rather than byte-identical clones.
    - **NEVER** slap blanket `lowpassHz <= 8000` filters onto firearms, reloads, glass shatters,
      melee blades, or crisp impacts to "warm them up"—that strips the upper presence band
      (`8–20 kHz`) and produces muddy, lo-fi audio. Prefer open bandwidth (`lowpassHz` omitted or
      `>= 11000`), gentle `highShelfDb`, or regenerating cleaner takes.
- **Overcoming TangoFlux's Craft Ceiling (3-Tier SFX Authoring):**
  TangoFlux's VAE works well for ambience, weather, rumbles, and organic textures, but frequently
  produces **band-limited (`< 8 kHz`), blurry, or ringing transients** on crisp firearms, glass,
  reloads, hitmarkers, and punchy melee impacts. Because `audio.json` accepts any `.wav`/`.flac`/
  `.ogg`/`.mp3` source inside `assets-src/<game-id>/`, choose the right tier instead of settling for
  one-shot muddy takes:
  1. **Multi-Seed Auditioning (minimum 3 seeds per hero SFX):** Never generate 20+ clips in a single
     blind batch and accept take #1. For hero weapons, hits, vocals, and stingers, test multiple
     seeds and audition raw `.wav` takes before mastering.
  2. **Layered / Hybrid DSP Design:** Combine crisp transient layers (sharp crack, bolt click,
     glass impact, sub-thump) with a TangoFlux body/tail using `ffmpeg` / Python DSP into
     `assets-src/<game-id>/audio/<id>.wav` (keep the recipe script reproducible under
     `assets-src/<game-id>/` when used) so attacks stay razor-sharp while tails feel organic.
  3. **Verified CC0 / Public-Domain Dry Studio Foley:** For crisp firearms, mechanical reloads,
     glass, footsteps, and metallic impacts where TangoFlux still sounds band-limited or synthetic,
     using clean **CC0 / Public-Domain** recorded `.wav` foley (e.g., Kenney, OpenGameArt CC0,
     Freesound CC0—documenting license/source in `assets-src/<game-id>/README.md`) is explicitly
     encouraged and compiles identically through `yarn audio:build`.
  - For continuous loops (`kind: "loop"` or `"ambience"`), prompt for steady-state texture without
    sudden starts/stops (e.g., `"steady idling V8 truck engine running smoothly at constant RPM, continuous deep mechanical diesel exhaust rumble"`)
    and generate slightly longer than needed (`6–12s`) so `seamlessLoop: true` has clean material to
    crossfade.
- **ACE-Step 1.5 (`engine: "acestep"`):** Best for **instrumental music tracks** (`15s–90s`, MLX
  accelerated on Apple Silicon).
  - Always specify instrumentation, tempo (`bpm`), mood, mix clarity, and key (`keyScale`), and
    keep prompts instrumental-focused (the runner automatically passes `instrumental: true` and
    `lyrics: "[Instrumental]"`).
  - Generate `24–45s` loopable phrases at an explicit `bpm` so `loopCrossfadeMs: 900` wraps smoothly.

## Manifest Schema (`assets-src/<game-id>/audio.json`)

Validated strictly by [manifest.ts](../../../scripts/audio/manifest.ts):

```json
{
  "version": 1,
  "gameId": "highway-interceptor",
  "styleGuide": "Gritty retro-arcade action mix with punchy dry weapons and driving synth-rock.",
  "clips": [
    {
      "id": "shotgun-blast-1",
      "kind": "sfx",
      "group": "shotgun",
      "source": "audio/shotgun-blast-1.wav",
      "gain": 1.0,
      "generator": {
        "engine": "tangoflux",
        "prompt": "punchy close-up 12-gauge shotgun blast outdoors, sharp transient crack and deep bass thump, short dry valley tail",
        "durationSec": 1.5,
        "steps": 25,
        "seed": 101
      },
      "trimSilence": true,
      "maxDurationSec": 1.1,
      "fadeInMs": 3,
      "fadeOutMs": 30,
      "targetLufs": -14,
      "channels": 1,
      "sampleRate": 44100,
      "bitrateKbps": 96,
      "maxBytes": 98304
    },
    {
      "id": "v8-engine-loop",
      "kind": "loop",
      "source": "audio/v8-engine-loop.wav",
      "gain": 0.75,
      "generator": {
        "engine": "tangoflux",
        "prompt": "steady roaring V8 muscle car engine loop, constant mid-RPM mechanical exhaust rumble, clean close outdoor recording",
        "durationSec": 8.0,
        "steps": 25,
        "seed": 202
      },
      "seamlessLoop": true,
      "loopCrossfadeMs": 250,
      "targetLufs": -18,
      "channels": 2
    },
    {
      "id": "chase-theme",
      "kind": "music",
      "source": "audio/chase-theme.wav",
      "gain": 0.85,
      "generator": {
        "engine": "acestep",
        "prompt": "driving 1980s synthwave action chase soundtrack, analog bassline, punchy electronic drums, electric guitar riff, instrumental",
        "durationSec": 32,
        "steps": 8,
        "bpm": 128,
        "keyScale": "D Minor",
        "seed": 303
      },
      "seamlessLoop": true,
      "loopCrossfadeMs": 900,
      "targetLufs": -19,
      "channels": 2,
      "bitrateKbps": 128,
      "maxBytes": 655360
    }
  ]
}
```

### Mastering Defaults by `kind`

| Field             | `sfx`         | `loop`          | `ambience`      | `music`         | `ir`          |
| :---------------- | :------------ | :-------------- | :-------------- | :-------------- | :------------ |
| `loop`            | `false`       | `true`          | `true`          | `true`          | `false`       |
| `trimSilence`     | `true`        | `false`         | `false`         | `false`         | `false`       |
| `fadeInMs`        | `5`           | `0`             | `0`             | `0`             | `0`           |
| `fadeOutMs`       | `25`          | `0`             | `0`             | `0`             | `0`           |
| `seamlessLoop`    | `false`       | `true`          | `true`          | `true`          | `false`       |
| `loopCrossfadeMs` | `0`           | `250`           | `900`           | `900`           | `0`           |
| `targetLufs`      | `-14`         | `-18`           | `-18`           | `-19`           | `null` (skip) |
| `channels`        | `1` (mono)    | `2` (stereo)    | `2` (stereo)    | `2` (stereo)    | `2` (stereo)  |
| `bitrateKbps`     | `96` (mono)   | `128` (stereo)  | `128` (stereo)  | `128` (stereo)  | `128`         |
| `maxBytes`        | `98304` (96K) | `262144` (256K) | `262144` (256K) | `655360` (640K) | `98304` (96K) |

## Step-by-Step Workflow

### 1. Ensure Project-Local Tools Are Installed

```bash
yarn audio:setup
```

(Or install only one engine with `yarn audio:setup tangoflux` or `yarn audio:setup acestep`.)

### 2. Generate Raw Source `.wav` Clips

```bash
yarn audio:generate --game <game-id>
```

- Skips clips whose raw `source` file already exists; pass `--force` (and optionally `--asset <id>`)
  to regenerate a specific clip with a refined prompt or seed.
- **Always audition generated `.wav` clips using `read_file` in small batches (`<= 3–4` audio files
  per turn)** before mastering—never batch 10–15 clips into a single turn—to verify:
  - No unwanted speech, vocal artifacts, clicks, metallic ringing, or abrupt cutoffs.
  - Appropriate energy, crispness (not muffled/under-a-blanket), genre tone, and length for the
    gameplay event.
  - Clean steady-state texture on loops/ambience without cyclic buzz.

### 3. Master & Compile to `.mp3` + `audio.generated.ts`

```bash
yarn audio:build --game <game-id>
```

(Or scope to one clip during iteration: `yarn audio:build --game <game-id> --asset <id>`.)

Audition compiled `src/games/<game-id>/assets/audio/<id>.mp3` files with `read_file` (`<= 3–4`
clips per turn, side-by-side with reference `.mp3` clips when available) to verify trimming,
loudness balance, spectral crispness, and loop smoothness. Run the objective forensic audit:

```bash
python3 .agents/skills/game-reference-bible/scripts/blind_audio_pairs.py audit --game <game-id>
```

Confirm `0` clipped clips, `0` SFX with `> 20 ms` dead-air lead-in, `0` cross-group cloned WAVs,
and no unintended high-frequency muffling before finalizing `audio.json`.

### 4. Wire Into Gameplay via `src/shared/soundAssets.ts`

Import `AUDIO_ASSET_LIST` from `./assets/audio.generated.ts` and instantiate `SoundBank`:

- Pass the shared unlocked `AudioContext` from `context.getAudioContext?.()` to
  `bank.attachContext(ctx)` and `void bank.preload(ctx)` (never close a shared `AudioContext`).
- **Always pass `priorityIds`** to `new SoundBank(AUDIO_ASSET_LIST, { priorityIds: [...] })` for any
  game with `> 15` clips (listing UI focus/confirm, primary weapons, hit feedback, and active hub
  music first) so core combat cues decode immediately instead of falling back to crude procedural
  oscillator beeps during initial preload.
- Play one-shots with `bank.playClip("id", { pan, rateJitter: 0.06, sendToReverb: 0.15, cooldownSec: 0.06 })`
  or round-robin groups with `bank.playGroup("shotgun", { rateJitter: 0.05 })`.
- Crossfade music with `bank.setMusicTrack("chase-theme", 1.2)` and modulate continuous loops with
  `bank.syncLoop("v8-engine-loop", { active: true, gain: 0.6, playbackRate: 1.25, lowpassHz: 3200 })`.
- Forward tab visibility changes via `subscribeVisibilityChange((hidden) => bank.setSuspended(hidden))`.
- Always call `bank.detachContext()` / `bank.dispose()` in `onDeactivate()` / `onDispose` so idle
  buses and loops never stay connected on the shared audio thread.
- Because `playClip()` / `playGroup()` / `syncLoop()` return `false` while preloading or if a
  buffer is unavailable, games can optionally fall back to lightweight procedural Web Audio SFX
  before preload finishes.

### 5. Verify Before Finishing

```bash
yarn verify:all
```

`yarn audio:check` (included in `yarn verify`) validates every `audio.json`, MP3 frame structure,
channels/sampleRate/byte budgets, `audio.generated.ts` `@source-hash` freshness, and blocks
untracked audio files in `src/games/*/assets/`.
