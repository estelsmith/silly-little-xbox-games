# Audio Quality & Blind Audio Gate

Any claim about audio, SFX, or soundscape parity with an original game must pass **two independent
checks**:

- **Blind Audio Gate:** a fresh blind judge listens to anonymous A/B audio pairs (reference first,
  silence gap, candidate second) alongside hidden original-vs-original control pairs, without
  knowing clip names, prompts, rubrics, or targets.
- **Objective Forensic Audit (`blind_audio_pairs.py audit`):** measured pass/fail telemetry for
  clipping, dead-air lead-in, cross-group WAV cloning, and high-frequency spectral muffling.

**Why this exists:** Sludge Squad's Pillar 4 rubric scored **96 / 100 (`VERDICT: PASS`)** across
two independent audio judges while:

1. **4 distinct weapon classes** (M4 AR, `.50-cal` HMG, SMG, Revolver) cloned the **same single
   `0.25s` mono WAV** pitch-shifted with heavy low-pass filters (`5.2–7.2 kHz`).
2. **`72 / 91` SFX** had `< 0.5%` energy in `8–20 kHz` (vs `2.4–4.0%` in the real references) and
   **`47 / 91` SFX** had 90% of their energy below `2 kHz`—sounding muffled and lo-fi.
3. Primed judges batched **10–15 clips per turn** after reading the audit plan and hallucinated
   expected prompt descriptions onto off-tone clips (passing a soft lo-fi chillout pad as a "dark
   John Carpenter distorted synth brass stinger" and fairy wind-chimes as a horror combat revive).

Checklist rubrics alone ("104 clips exist", "0 clipped samples") cannot measure whether sound
effects actually sound good.

### Path Placeholders

- `<AUDIO_TARGET_FILE>`: `<BIBLE_DIR>/audio-target.md` when a Reference Bible exists, otherwise
  `<SCRATCH_DIR>/audio-target.md`.
- `<GATE_DIR>`: `<SCRATCH_DIR>/gates` (or `<BIBLE_DIR>/gates` if no separate `<SCRATCH_DIR>` is
  used).
- `<AUDIO_PAIR_SCRIPT>`:
  `<REPO_ROOT>/.agents/skills/game-reference-bible/scripts/blind_audio_pairs.py`.

## 1. Before Mass Production: Matched Audio Pairs & Hero Audio Slice

Write `<AUDIO_TARGET_FILE>` before generating or overhauling a game's sound bank:

1. **Matched Audio Pairs (5–8 pairs):** Map concrete clips from `<BIBLE_DIR>/refs/ref-*.mp3` to
   matching in-game candidate captures/renders (e.g., primary rapid-fire weapon **stitched burst at
   actual in-game RPM**, secondary/heavy weapon, impact/explosion, creature/boss vocal, vehicle or
   ambient loop, and combat music/stinger). Do **not** compare a single isolated `0.2s` shot against
   a `6s` rapid-fire trailer clip—stitch a matching burst at the real in-game fire rate and runtime
   gain (`assetGain × callsiteGain`) first!
2. **Hero Audio Slice:** Before mass-producing 30–100+ clips, finish **1 hero rapid-fire weapon
   burst + 1 impact/explosion + 1 signature cue** (e.g., boss vocal or stinger) and run both the
   **Objective Forensic Audit** and the **Blind Audio Gate** on them.
   - If single-take TangoFlux produces band-limited (`< 0.5%` energy in `8–20 kHz`), muffled, or
     wrong-character transients, **change the authoring approach immediately** (multi-seed selection
     with ≥ 3 takes, layered transient + body DSP composition in `ffmpeg`/Python, or verified CC0
     studio dry foley) before generating the rest of the bank.

## 2. Objective Forensic Audit (Hard Hygiene Gate)

Run every round on the compiled audio bank before launching the Blind Audio Judge:

```bash
python3 "<AUDIO_PAIR_SCRIPT>" audit --game "<GAME_ID>" --repo-root "<REPO_ROOT>"
```

**Hard P0 / P1 rules from `audit` output:**

- **P0 — Digital Clipping:** `clippedClipCount > 0` (`|x| >= 0.999` on native channel layout).
- **P0 — Cross-Weapon / Cross-Group Source Cloning:** `crossGroupClonedSources > 0` (distinct weapon
  classes or distinct sound categories sharing byte-identical source `.wav` files pitched up/down).
- **P1 — Dead-Air Lead-In:** `leadInOver20msCount > 0` (any one-shot `sfx` taking `> 20 ms` to cross
  `-40 dBFS`).
- **P1 — Blanket Muffling / Dead High-End:** Any firearm, reload, melee blade, glass shatter, or
  crisp impact flagged in `muffledSfx` (`< 0.5%` energy in `8–20 kHz` AND `90%` spectral rolloff
  `< 2000 Hz`) or capped by an aggressive `lowpassHz <= 8000` without an explicit acoustic reason
  when the matching reference clip has `>= 1.5%` energy in `8–20 kHz`.

## 3. Blind Audio Gate

Run every round on fresh compiled `.mp3` clips (and freshly stitched rapid-fire bursts). Keep the
**Blind Audio Judge** strictly separate from the regular Independent Audio Judge—never combine them
into one subagent.

1. Write `<GATE_DIR>/audio-clips.json` with absolute paths using the matched audio pairs:
   `[{ "label": "ar-burst", "ref": "/abs/refs/ref-ar-burst.mp3", "candidate": "/abs/bursts/ar-burst.mp3" }]`
2. Build anonymous, equal-loudness, shuffled A/B pairs plus **at least two controls** (original
   reference clip vs another original reference clip from the same game):

   ```bash
   python3 "<AUDIO_PAIR_SCRIPT>" build --clips "<GATE_DIR>/audio-clips.json" \
     --control "/abs/refs/ref-a.mp3" "/abs/refs/ref-b.mp3" \
     --control "/abs/refs/ref-c.mp3" "/abs/refs/ref-d.mp3" \
     --pairs-dir "<GATE_DIR>/audio-round-<N>/pairs" \
     --key "<GATE_DIR>/audio-round-<N>-key.json"
   ```

   The command outputs JSON containing `"files": ["/abs/.../pair-1.mp3", ...]`.

3. Spawn a **new** subagent using the prompt below, substituting **only** `<READ_TOOL>` and
   `<PAIR_FILES>` (one absolute path per line from `"files"`). Tell it nothing else: no game name,
   clip IDs, prompts, rubric, plan, target, earlier score, fix list, or the existence of controls.
   Never reuse an earlier judge:
   - **Antigravity:** `invoke_subagent` with `TypeName: "self"` and
     `Role: "Blind Audio Judge R<N>"` (never reuse via `send_message`; avoid `research`).
   - **Claude Code:** `Agent` with `subagent_type: "general-purpose"` and
     `description: "Blind Audio Judge R<N>"` (never `fork`).
   - **Batching Limit (Critical):** The Blind Audio Judge reads **at most 3 audio files per turn**
     across consecutive turns so it actually listens closely to every A/B pair instead of
     hallucinating over a 10–15 file batch.
4. Save its JSON array reply to `<GATE_DIR>/audio-round-<N>-scores.json` and compute the result:

   ```bash
   python3 "<AUDIO_PAIR_SCRIPT>" score --key "<GATE_DIR>/audio-round-<N>-key.json" \
     --scores "<GATE_DIR>/audio-round-<N>-scores.json"
   ```

If any control scores below **80**, the round is invalid: use a fresh judge or better-matched
control pairs (e.g., two combat SFX refs paired together, and two music/ambience refs paired
together).

**Pillar 4 score = the lower of the rubric score and the blind audio score.** The rubric is a to-do
list that explains coverage gaps. It can never raise Pillar 4 above the blind score.

### Blind Audio Judge Prompt

```markdown
Do NOT spawn subagents. Listen to every audio file listed below using `<READ_TOOL>` in small batches
of **at most 3 audio files per turn** (do not read more than 3 audio files in one turn). Do not read
any other file, run shell commands, search the repository, or use the web.

Audio files to audition:
<PAIR_FILES>

Each audio file plays TWO clips back-to-back separated by ~0.8 seconds of silence:

- **Clip A (first):** reference game audio.
- **Clip B (second):** candidate game audio.

Ignore differences in exact musical notes, specific enemy/weapon variant, or background chatter.
Judge strictly **audio craft, transient punch, spectral clarity, realism, and tonal fit**: how
closely does Clip B match Clip A as audio from the same high-production video game?

Watch specifically for common low-quality defects in Clip B:

- Muffled / "under a blanket" / heavy low-pass thuds lacking crisp upper crack or mechanical bite
- Thin, papery, synthetic, or lo-fi metallic ringing / buzz
- Off-tone genre mismatch (e.g., dreamy chillout pads or whimsical fairy chimes in gritty action)
- Flat, muddy, repetitive, or clipped bursts

Score each pair 0–100 for:

- `punch` (transient attack, weight, impact)
- `clarity` (crisp high-frequency detail vs muffled/muddy)
- `realism` (authentic foley/instrumentation vs synthetic/ringing/lo-fi)
- `tone` (genre, mood, and mix cohesion with Clip A)
- `overall` (holistic audio quality match to Clip A)

Scale: 100 = indistinguishable production quality from Clip A; 75 = same vibe, noticeably less crisp
or punchy; 50 = recognizable intent, clearly muffled, synthetic, or lower craft; 25 = rough
placeholder or badly off-tone; 0 = broken or unrelated.

Reply with ONLY a raw JSON array (no markdown fences or extra prose), using the basename without
`.mp3` as `"pair"`:
[{ "pair": "pair-1", "punch": 0, "clarity": 0, "realism": 0, "tone": 0, "overall": 0,
"differences": ["largest audible defect or difference in Clip B", "second", "third"] }]
```

## 4. Audio Craft Ceiling (Honesty Rule)

Local generative models (TangoFlux / ACE-Step) may not match AAA studio recorded foley on every
sound category. Never inflate a Pillar 4 score to hit a target:

- **TARGET MET (Audio):** Forensic audit has `0` P0/P1 defects, Pillar 4 rubric `>= floor`, AND
  Blind Audio Score `>= floor` (`max(88%, <TARGET_PARITY> - 3%)`).
- **CEILING REACHED (Audio craft limit):** Forensic audit passes (`0` clipping, `0` cloning, `0`
  dead-air lead-in), and you tested **at least two genuinely different authoring approaches** on the
  worst-scoring pairs (e.g., Approach 1: multi-seed TangoFlux + open EQ; Approach 2: layered
  transient+body DSP composition or CC0 recorded foley), each measured with a fresh Blind Audio
  Judge, where neither gained `>= 5` points. Report the real blind score and list the remaining
  audio P1s with evidence.
- **NOT MET:** anything else, including running out of rounds or failing the forensic audit.
