# Audio Quality & Blind Audio Gate

Any claim about audio, SFX, or soundscape parity with an original game must pass **two independent
checks**:

- **Blind Audio Gate:** a fresh judge that **can really hear** listens to anonymous A/B pairs in
  random order. It is never told that one clip is a reference, nor that some pairs are controls or a
  trap.
- **Objective Forensic Audit (`blind_audio_pairs.py audit`):** pass/fail measurements of the compiled
  clips **and of recordings of the running game** (peak, loudness, music restarts).

Both commands exit non-zero unless they pass. A failed or missing check can never be reported as
done, whatever a rubric says.

**Why this exists:** Sludge Squad's Pillar 4 rubric scored **96 / 100 (`VERDICT: PASS`)** across
two independent audio judges while:

1. **4 distinct weapon classes** (M4 AR, `.50-cal` HMG, SMG, Revolver) cloned the **same single
   `0.25s` mono WAV** pitch-shifted with heavy low-pass filters (`5.2–7.2 kHz`).
2. **`72 / 91` SFX** had `< 0.5%` energy in `8–20 kHz` (vs `2.4–4.0%` in the real references) and
   **`47 / 91` SFX** had 90% of their energy below `2 kHz`—sounding muffled and lo-fi.
3. Primed judges batched **10–15 clips per turn** after reading the audit plan and hallucinated
   expected prompt descriptions onto off-tone clips (passing a soft lo-fi chillout pad as a "dark
   John Carpenter distorted synth brass stinger" and fairy wind-chimes as a horror combat revive).

4. The next round then "fixed" it by scooping `250–750 Hz` and boosting sub-bass: guns ended up with
   `1–9%` of their energy in `120–500 Hz` (a click over a thump, i.e. a knock), the running game
   peaked at `+3.1 dBFS`, footsteps were one 10 ms tick, and music restarted 12 times a minute. The
   clip-only audit passed all of it, and the judge prompt said which clip was the reference.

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

Clip files cannot show what a fight sounds like, so record the running game first. Serve a debug
build, then record at least one busy fight, one minute of ordinary play, walking, and (if the game
has them) a boss and a vehicle:

```bash
yarn audio:record --url http://127.0.0.1:<PORT>/ --scenario <GATE_DIR>/fight.mjs --out <GATE_DIR>/runtime
# (shorthand for: node scripts/audio/cli.ts record ...)
python3 "<AUDIO_PAIR_SCRIPT>" audit --game "<GAME_ID>" --repo-root "<REPO_ROOT>" \
  --combat <GATE_DIR>/runtime/horde.wav --recording <GATE_DIR>/runtime/walk.wav
```

_(Pass `--bank-only` only for early pre-runtime/Phase 1E bank audits before live recordings exist;
Phase 4 final verification MUST include `--combat`.)_

The scenario's default export gets `{ page, record, wait }` (Playwright page); see
`scripts/audio/recordRuntime.ts`.

**Blocking (the command exits 1):**

- `runtime`: no `--combat` recording, true peak above `-1 dBFS`, combat outside `-21..-14 LUFS`, or
  music started more than 4 times a minute.
- `clipped`: any sample `>= 0.999` in a compiled clip.
- `crossGroupClones`: different sounds share a byte-identical source `.wav`.
- `leadInOver20ms`: a one-shot takes `> 20 ms` to cross `-40 dBFS` (deliberate swells with
  `fadeInMs >= 200` are exempt).
- `hollowGuns`: a gunshot with `< 15%` of its energy in `120–500 Hz`, or `> 50%` below `120 Hz`.
- `clickyFootsteps`: over half of a step's energy above 300 Hz sits in one 10 ms tick.
- `gunFoleyAsLoudAsGuns`: a pump, bolt, magazine or casing peaks within 3 dB of the loudest gunshot.

**Review by hand:** `muffledSfx` (`< 0.5%` energy above 8 kHz and 90% rolloff `< 2 kHz`) and
`lowpassLeq8k` are P1 for firearms, reloads, blades and glass unless the sound is meant to be dull
(footfalls, flesh hits, distant thunder). Never fix them with synthetic noise or band matching.

## 3. Blind Audio Gate

Run on the **Hero Audio Slice + Final/Milestone rounds** (not on every minor intermediate fix
iteration), on fresh compiled `.mp3` clips (and freshly stitched rapid-fire bursts). Keep the
**Blind Audio Judge** strictly separate from the regular Independent Audio Judge—never combine them
into one subagent.

**The judge must be able to hear.** Most agents—including Claude Code subagents, Codex, and
Opus 5.6 High—get no sound from `.mp3`/`.wav` files and will invent plausible scores. If no hearing
judge is available, do not run this gate: hand the user labelled recordings and report audio as
**NOT VERIFIED BY EAR**, never as done.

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

   Order inside each pair is random, and a hidden trap pair (a clip against a muffled copy of itself)
   is added; a judge that scores the trap above 60 is not hearing the files.

   The command outputs JSON containing `"files": ["/abs/.../pair-1.mp3", ...]`.

3. Spawn a **new** subagent using the prompt below, substituting **only** `<READ_TOOL>` and
   `<PAIR_FILES>` (one absolute path per line from `"files"`). Tell it nothing else: no game name,
   clip IDs, prompts, rubric, plan, target, earlier score, fix list, or the existence of controls.
   Never reuse an earlier judge:
   - **Antigravity:** `invoke_subagent` with `TypeName: "self"` and
     `Role: "Blind Audio Judge R<N>"` (never reuse via `send_message`; avoid `research`).
   - **Claude Code / Codex / Opus:** not possible today (their file-reading tools return no sound);
     run the objective forensic audit + hand the user the recordings, and report audio as
     **NOT VERIFIED BY EAR**.
   - **Batching Limit (Critical):** The Blind Audio Judge reads **at most 3 audio files per turn**
     across consecutive turns so it actually listens closely to every A/B pair instead of
     hallucinating over a 10–15 file batch.
4. Save its JSON array reply to `<GATE_DIR>/audio-round-<N>-scores.json` and compute the result:

   ```bash
   python3 "<AUDIO_PAIR_SCRIPT>" score --key "<GATE_DIR>/audio-round-<N>-key.json" \
     --scores "<GATE_DIR>/audio-round-<N>-scores.json" --floor <FLOOR>
   ```

The verdict is `TARGET MET` only if the mean reaches the floor and no pair is below 70. `NOT MET`
means audio is not done: list the worst pairs as open P1s. `INVALID ROUND` (a control below **80**,
or the trap above 60) needs a fresh judge or better-matched control pairs (e.g., two combat SFX refs paired together, and two music/ambience refs paired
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

Each file plays TWO clips, A then B, separated by about 0.8 seconds of silence. Both are sound from
video games. You are not told anything else about them.

If you cannot actually hear the files (for example you only receive bytes, metadata or a transcript),
reply with exactly `CANNOT HEAR` and stop. Never estimate a score.

Ignore differences in musical notes, weapon or enemy type, and background chatter. Judge craft:
attack and weight, clarity, realism, and fit with a big-budget game. Listen for muffled or boxy
sound, a click or knock where there should be a bang or a footstep, thin or synthetic ringing,
clipping, and wrong mood.

For each pair give `overall` 0–100: how likely is it that A and B come from the same high-quality
game? 100 = same production quality; 75 = one is noticeably weaker; 50 = one is clearly lower craft;
25 = one sounds like a placeholder; 0 = broken or unrelated. Say which clip is `weaker` (`"A"`, `"B"`
or `"same"`) and what is wrong with it.

Reply with ONLY a raw JSON array (no markdown fences or extra prose), using the basename without
`.mp3` as `"pair"`:
[{ "pair": "pair-1", "overall": 0, "weaker": "A", "differences": ["largest audible defect, naming the clip", "second"] }]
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
- **NOT MET:** anything else, including a low blind score, running out of rounds or failing the
  forensic audit.
- **NOT VERIFIED BY EAR:** the forensic audit passes but nobody who can hear has judged it. Say so in
  the final report and give the user the recordings.
