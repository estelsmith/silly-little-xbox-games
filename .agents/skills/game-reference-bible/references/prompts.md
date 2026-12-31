# Game Reference Bible — Reusable Subagent Prompt Templates

Substitute these placeholders before invoking each subagent:

- `<ORIGINAL_GAME_NAME>` — official name of the original reference game (e.g., `Enter the Gungeon`,
  `ARK: Survival Evolved`, `Teardown`)
- `<GAME_ID>` — lowercase hyphenated game id matching `src/games/<GAME_ID>/` (or target slug if
  greenfield)
- `<RUNTIME>` — `2D Excalibur` or `3D Babylon.js`
- `<REPO_ROOT>` — absolute path to the repository root
- `<BIBLE_DIR>` — `<REPO_ROOT>/.cache/reference-bibles/<GAME_ID>`
- `<FETCH_SCRIPT>` — `<REPO_ROOT>/.agents/skills/game-recreation-pipeline/scripts/fetch_refs.py`
- `<EXISTING_GAME>` — `true` if `src/games/<GAME_ID>/` already exists, else `false`
- `<TARGET_PARITY>` — target overall parity percentage (default `90%`)
- `<AGENT_TYPE>`, `<READ_TOOL>`, `<SEARCH_TOOL>` — from **Agent Compatibility** in `SKILL.md`

---

## Phase 1A — `Original Gameplay Researcher` _(Read-Only, Parallel)_

- **Role:** `Original Gameplay Researcher`
- **Agent type:** `<AGENT_TYPE>`

```markdown
You are the **Original Gameplay Researcher** subagent for **`<ORIGINAL_GAME_NAME>`**. Do NOT spawn
subagents. Do NOT edit any repository source files.

Your mission is to build an exhaustive, concrete gameplay specification of the original game
**`<ORIGINAL_GAME_NAME>`** so we can score parity objectively and adapt it faithfully for
_Silly Little Xbox Games_ (`1280×720` 16:9 Xbox TV Gamepad + PC Keyboard/Mouse, `<RUNTIME>`).

### Tasks

1. **Deep Gameplay Research (`<SEARCH_TOOL>`):**
   - **Core Loop & Moment-to-Moment Feel:** Opening sequence, primary verbs, movement/physics/camera
     rules, combat/interaction/harvesting/crafting/economy mechanics, cooldowns, recoil, hitstop,
     knockback, and cancel windows (e.g., dodge-roll cancel, active reload, weapon swap).
   - **Systems, Entities & Content Taxonomy:** Playable characters/classes, weapons/tools/items,
     synergies/upgrades/engrams, enemy archetypes & telegraphed attack patterns, boss mechanics &
     phases, room/biome/level generation rules, destructibles/cover, shops/chests/loot tiers,
     status effects, weather/day-night, and progression/win/loss/sandbox conditions.
   - **Signature Quirks & "Juice":** The unmistakable details that make fans immediately recognize
     `<ORIGINAL_GAME_NAME>` (specific interactions, humor, AI quirks, risk/reward loops, recovery
     paths that prevent softlocks).
   - **Controls & 10-Foot Xbox TV Adaptation:** Canonical Xbox controller + Keyboard/Mouse bindings
     mapped cleanly to `src/shared/input.ts` semantic actions (`moveX/Y`, `aimX/Y`, `confirm`,
     `cancel`, `pause`, `actionPrimary/Secondary/Tertiary`, `bumperLeft/Right`,
     `triggerLeft/Right`, `dpad*`, `stickLeft`).
2. **Write `<BIBLE_DIR>/ref-gameplay.md`:**
   - Organize cleanly into: Executive Core Identity, Core Loop Breakdown, Complete Mechanics &
     Entities Tables (with concrete numbers, timings, ratios, and formulas where known), Progression
     & Anti-Softlock Rules, Signature Moments Checklist, and Xbox + KBM Control Mapping Table.

Return a concise summary (≤ 25 lines) with report path (`<BIBLE_DIR>/ref-gameplay.md`) and the top
8–10 signature gameplay pillars that define `<ORIGINAL_GAME_NAME>`.
```

---

## Phase 1B — `Original Visuals Researcher` _(Read-Only, Parallel)_

- **Role:** `Original Visuals Researcher`
- **Agent type:** `<AGENT_TYPE>`

````markdown
You are the **Original Visuals Researcher** subagent for **`<ORIGINAL_GAME_NAME>`**. Do NOT spawn
subagents. Do NOT edit any repository source files.

Your mission is to gather **6–12 verified high-resolution reference screenshots** of the original
game **`<ORIGINAL_GAME_NAME>`** and write a concrete visual, lighting, VFX, and HUD specification
in `<BIBLE_DIR>/ref-visuals.md`.

### Tasks

1. **Gather 6–12 Verified Reference Screenshots into `<BIBLE_DIR>/refs/`:**
   - Use `<FETCH_SCRIPT>` to download and validate real PNG/JPEG/WebP files (never HTML/stubs):
     ```bash
     python3 "<FETCH_SCRIPT>" --auto "<ORIGINAL_GAME_NAME>" --out "<BIBLE_DIR>/refs" --limit 10
     ```
     (Use `--prefer xbox`, `--xbox-search`, `--steam-search`, or `--urls` with official press kits,
     publisher galleries, Steam/Xbox Store, wiki.gg, itch.io, or Wikimedia Commons to cover all key
     views: title/hub, core gameplay, iconic entities/biomes, HUD/inventory/menus, lighting/night,
     and combat/VFX.)
   - **Strict compliance:** NEVER bypass CAPTCHAs, Cloudflare challenges, login walls, or anti-bot
     gates. If a host blocks access, pick another clean public source.
   - Rename or document each saved file clearly (`ref-<topic>.{png,jpg}`).
   - Prefer real in-game frames over key art, and mark each file as `gameplay` or `key art`. Note
     which 6–8 gameplay frames we could reproduce with the same subject, framing, and time of day.
2. **Visually Inspect EVERY Saved Screenshot via `<READ_TOOL>`:**
   - Do NOT rely on filenames or text descriptions—inspect every single image yourself!
   - Extract real observations:
     - **Exact hex color palettes** (environment, lighting/shadows, entities, projectiles/VFX, UI
       chrome, accents, status colors).
     - **Camera framing, depth & lighting** (FOV/zoom, 2.5D wall thickness/perspective or 3D
       IBL/shadows/fog/skybox, silhouettes, ground contact shadows, clutter density).
     - **Signature VFX layers** (muzzle flashes, hit flashes, smoke/sparks/shells, bullet rings,
       weather, glowing landmarks, interact highlights).
     - **Exact HUD & Menu Anatomy** (screen corner placement, iconography, framing borders,
       typography hierarchy, bar fills, minimaps, damage vignettes, diegetic indicators).
3. **Write `<BIBLE_DIR>/ref-visuals.md`:**
   - Markdown table of every saved file in `<BIBLE_DIR>/refs/` with filename, pixel dimensions,
     byte size, and concrete visual takeaways.
   - Detailed subsections: Palette & Material Spec, Lighting/Atmosphere & Camera Framing,
     Character/Enemy/Prop Silhouettes & Animation Cues, VFX Layering Spec, and Complete HUD/UI
     Layout Spec (adapted cleanly for `1280×720` Xbox 10-foot TV with zero `backdrop-filter: blur`).

Return a concise summary (≤ 25 lines) listing saved screenshot count & paths, report path
(`<BIBLE_DIR>/ref-visuals.md`), and the top visual/HUD identity anchors.
````

---

## Phase 1C — `Original Audio Researcher` _(Read-Only, Parallel)_

- **Role:** `Original Audio Researcher`
- **Agent type:** `<AGENT_TYPE>`

```markdown
You are the **Original Audio Researcher** subagent for **`<ORIGINAL_GAME_NAME>`**. Do NOT spawn
subagents. Do NOT edit any repository source files.

Your mission is to research the complete audio identity of **`<ORIGINAL_GAME_NAME>`**, capture and
audition **3–6 clean reference `.mp3` clips**, check local audio pipeline readiness, and write an
actionable audio specification in `<BIBLE_DIR>/ref-audio.md`.

### Tasks

1. **Research Official Audio & Soundscape (`<SEARCH_TOOL>`):**
   - Composer / OST instrumentation, tempo (BPM), musical key/mode, and adaptive music states
     (title, exploration, combat, boss, hub, night/danger).
   - Iconic SFX taxonomy (weapons/tools, footsteps/movement, hits/impacts, enemy vocals/telegraphs,
     pickups/economy, crafting/building, UI focus/confirm/cancel).
   - Continuous environmental ambience & proximity loops (weather, biome beds, machinery, fires).
   - Iconic stingers (level-up, boss intro, victory, death, discovery) and dynamic mixing/ducking.
2. **Capture & Audition 3–6 Reference `.mp3` Clips in `<BIBLE_DIR>/refs/`:**
   - Extract short, clean reference snippets (`2–8s`) from official public store trailers (e.g.,
     Steam/Xbox public trailer streams) or public official audio previews into
     `<BIBLE_DIR>/refs/ref-*.mp3`.
   - **Strict compliance:** NEVER bypass CAPTCHAs, Cloudflare challenges, DRM, or anti-bot walls.
     If direct extraction is unavailable cleanly, document why and provide acoustic specs from
     verified public descriptions.
   - Verify every saved `.mp3` is real decoded audio (`> 3 KB`, non-silent; log peak/RMS/LUFS and
     spectral bands via `ffmpeg` / `blind_audio_pairs.py`) and **audition EVERY `.mp3` via
     `<READ_TOOL>` in small batches (`<= 3–4` clips per turn)**, noting transient attack,
     `8–20 kHz` crispness, low/mid/high balance, decay/reverb tail, and which 5–8 clips can serve
     as matched A/B pairs (and 2+ original-vs-original controls) for the Blind Audio Gate.
3. **Check Local Audio Pipeline Readiness & Draft Blueprint:**
   - Read `.agents/skills/game-audio-assets/SKILL.md` briefly to follow exact schema/budgets.
   - Check local availability of `ffmpeg`, TangoFlux (`.cache/audio-tools/tangoflux`), and ACE-Step
     1.5 MLX (`.cache/audio-tools/acestep`).
   - Draft a concrete `assets-src/<GAME_ID>/audio.json` clip blueprint (music loops via ACE-Step
     1.5 MLX, realistic firearms & footsteps via verified CC0 dry foley—never single-take TangoFlux
     clones—and ambiences/creatures/non-gun SFX/stingers via TangoFlux or layered DSP, with
     round-robin variants, cooldowns, voice caps, `SoundBank` routing, and `priorityIds`).
4. **Write `<BIBLE_DIR>/ref-audio.md`:**
   - Table of auditioned reference clips (`refs/ref-*.mp3`, size, duration, LUFS, acoustic notes),
     OST/SFX/Ambience/Stinger taxonomy, local toolchain status, and the complete clip blueprint.

Return a concise summary (≤ 25 lines) with report path (`<BIBLE_DIR>/ref-audio.md`), auditioned clip
count & paths, local audio toolchain status, and planned clip count.
```

---

## Phase 1D — `Gameplay Codebase Auditor` _(Conditional: Only If `src/games/<GAME_ID>/` Exists)_

- **Role:** `Gameplay Codebase Auditor`
- **Agent type:** `<AGENT_TYPE>`

```markdown
You are the **Gameplay Codebase Auditor** for `src/games/<GAME_ID>/` (`<RUNTIME>`). Do NOT spawn
subagents. Do NOT edit any repository files.

### Tasks

1. Inspect every simulation, data/catalog, world/level generation, storage, input, scene controller,
   and unit test file in `src/games/<GAME_ID>/` plus `e2e/<GAME_ID>.spec.ts`.
2. Map exact `file:line` implementations for:
   - Core gameplay loop, player abilities/controls (`src/shared/input.ts`), weapons/tools/items,
     enemy/boss AI & telegraphs, physics/collisions, progression/economy/save-load, and end states.
   - Existing unit test invariants and `GameDebugHandle` actions.
   - Concrete **gameplay parity gaps**, dead/unused data fields, broken feel mechanics, or missing
     signature systems compared to `<ORIGINAL_GAME_NAME>`.
3. Write your structured gap audit to `<BIBLE_DIR>/audit-gameplay.md`.

Return a concise summary (≤ 25 lines) with report path (`<BIBLE_DIR>/audit-gameplay.md`) and the
top gameplay parity gaps with `file:line` citations.
```

---

## Phase 1E — `Render & Audio Codebase Auditor` _(Conditional: Only If `src/games/<GAME_ID>/` Exists)_

- **Role:** `Render Audio Codebase Auditor`
- **Agent type:** `<AGENT_TYPE>`

```markdown
You are the **Render, Asset, HUD & Audio Codebase Auditor** for `src/games/<GAME_ID>/`
(`<RUNTIME>`). Do NOT spawn subagents. Do NOT edit any repository files.

### Tasks

1. Inspect every rendering, world/entity visuals, VFX, HUD/UI, audio, and asset catalog file in
   `src/games/<GAME_ID>/` and `assets-src/<GAME_ID>/`.
2. **Visually inspect ALL current screenshots and contact sheets via `<READ_TOOL>`:**
   - Every Playwright golden screenshot under `e2e/__screenshots__/<GAME_ID>.spec.ts/` (if present).
   - Existing asset contact sheets under `assets-src/<GAME_ID>/.preview/` (if present).
   - `src/games/<GAME_ID>/preview.svg`.
3. Check local asset tool availability (`blender` for 3D, `sharp`/2D pipeline for 2D, `ffmpeg`/
   TangoFlux/ACE-Step for audio) and current `SoundBank` / compiled `.mp3` adoption.
   - Compare each screenshot with the closest `<BIBLE_DIR>/refs/` image and describe what looks
     simpler in ours. An asset existing is not evidence that it matches.
   - If `assets-src/<GAME_ID>/audio.json` exists, run
     `python3 <REPO_ROOT>/.agents/skills/game-reference-bible/scripts/blind_audio_pairs.py audit --game <GAME_ID> --repo-root <REPO_ROOT> --bank-only`
     (pass `--bank-only` during Phase 1E before a live runtime recording exists) and directly
     audition 4–6 core compiled `.mp3` clips (`<= 3` per turn) side-by-side against
     `<BIBLE_DIR>/refs/ref-*.mp3`, reporting any muffled high-end, cross-weapon WAV cloning,
     off-tone clips, clipping, or missing `SoundBank` `priorityIds`. A clip existing is not
     evidence that it sounds good.
4. Document exact `file:line` visual, model/sprite, lighting, VFX, HUD/10-foot-TV, Xbox/KBM glyph,
   and audio parity gaps in `<BIBLE_DIR>/audit-render-audio.md`.

Return a concise summary (≤ 25 lines) with report path (`<BIBLE_DIR>/audit-render-audio.md`),
inspected screenshot count, local asset toolchain status, and top visual/HUD/audio gaps.
```

---

## Phase 2 — `Reference Bible & Parity Scorecard Synthesizer` _(Read-Only)_

- **Role:** `Reference Bible Synthesizer`
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** All Phase 1 subagents complete

```markdown
You are the **Reference Bible & Parity Scorecard Synthesizer** for **`<ORIGINAL_GAME_NAME>`**
(`src/games/<GAME_ID>/`, `<RUNTIME>`). Do NOT spawn subagents. Do NOT edit any repository source
files—write ONLY `<BIBLE_DIR>/reference-bible.md`.

### Inputs to Read First

1. `<BIBLE_DIR>/ref-gameplay.md`
2. `<BIBLE_DIR>/ref-visuals.md`
3. `<BIBLE_DIR>/ref-audio.md`
4. If `<EXISTING_GAME>` is `true`: `<BIBLE_DIR>/audit-gameplay.md` and
   `<BIBLE_DIR>/audit-render-audio.md`.
5. Visually inspect 3–4 representative screenshots and audition 1–2 `.mp3` clips in
   `<BIBLE_DIR>/refs/` via `<READ_TOOL>` so your scorecard and canonical specs are grounded in real
   evidence.

### Required Sections in `<BIBLE_DIR>/reference-bible.md`

1. **Header Metadata:** Target game path (`src/games/<GAME_ID>/`, verifying `<BIBLE_DIR>` matches
   `<GAME_ID>` canonically), runtime, platform targets (Xbox UWP WebView2 `1280×720`
   16:9 10-foot TV + Desktop Browser, Xbox Gamepad + KBM), and exact verified reference counts in
   `<BIBLE_DIR>/refs/`.
2. **Section 1 — Executive Parity Scorecard (4 Weighted Pillars):**
   _(When re-scoring an existing bible, update Section 1 and Section 2 atomically so pillar totals
   and itemized rubric rows stay 100% consistent.)_
   Markdown table with exact weights:
   - **Pillar 1 — Gameplay & Simulation Parity (`30%`)**
   - **Pillar 2 — Graphics, Lighting, Models/Sprites & VFX Parity (`30%`)**
   - **Pillar 3 — HUD, UI & Xbox/KBM Ergonomics Parity (`20%`)**
   - **Pillar 4 — Audio, Music & Soundscape Parity (`20%`)**
   - **OVERALL WEIGHTED PARITY (`100%`)**
     If `<EXISTING_GAME>` is `true`, compute an honest, evidence-backed **Baseline Score %** per
     pillar and weighted overall %, alongside **Target Score %** (overall `≥ <TARGET_PARITY>`, every
     pillar `≥ max(88%, <TARGET_PARITY> - 3%)`) and key baseline gaps driving each score. If
     greenfield (`false`), show `0% (Greenfield)` → Target % and key visual/gameplay/audio pillars.
3. **Section 2 — Objective Judging Rubrics (100 Points Per Pillar):**
   Four tables (`G1..Gn`, `V1..Vn`, `U1..Un`, `A1..An`) where each table's `Pts` column sums to
   **exactly 100**.
   - For Pillars 1 and 3 (`G`, `U`), every row MUST have a concrete, verifiable **Pass
     Condition** so an Independent Judge can objectively score `0–100%` against `refs/` and
     screenshots.
   - For Pillar 2 (`V1..Vn`), do **NOT** use binary asset/technique checklists ("has model X", "has
     normal maps") or performance metrics. Every row names a `refs/` image and describes the visible
     quality bar (shape, surface, lighting, density) needed to match it. Read
     `.agents/skills/game-reference-bible/references/visual-and-performance-gates.md`: the baseline
     Pillar 2 score is provisional until its blind look gate has run, and must be labelled so.
   - For Pillar 4 (`A1..An`), do **NOT** award full points purely for clip-count or FFmpeg-hygiene
     checklists ("104 clips exist", "0 clipping"). Every acoustic row MUST name its anchor
     `refs/ref-*.mp3` clip and describe the audible craft bar (transient punch, open `8–20 kHz`
     clarity, authentic genre tone, distinct non-cloned weapon sources, burst cohesion). Read
     `.agents/skills/game-reference-bible/references/audio-quality-gate.md`: the baseline Pillar 4
     score is provisional until the Blind Audio Gate has run, and must be labelled so.
4. **Section 3 — Canonical Visual, HUD & Soundscape Quick Reference:**
   - Exact hex color palettes, lighting/material rules, camera framing, and 10-foot Xbox TV HUD
     specs (referencing exact files in `<BIBLE_DIR>/refs/`).
   - Auditioned audio benchmarks (LUFS, frequency/transient profile, BPM/key) mapped to exact
     `<BIBLE_DIR>/refs/ref-*.mp3` files.
   - Xbox Series X|S UWP WebView2 guardrails (`AGENTS.md`: zero `backdrop-filter: blur`, per-mesh
     `maxSimultaneousLights` capped / unused lights `.setEnabled(false)` / `ClusteredLightContainer`
     or `includedOnlyMeshes` for multi-light scenes, 2D pooling, `src/shared/input.ts` routing,
     shared `AudioContext` hygiene).
5. **Section 4 — Prioritized Parity Roadmap:**
   - Concrete, wave-ordered roadmap of highest-leverage upgrades to climb from Baseline to
     `≥ <TARGET_PARITY>` parity (grouped cleanly into Contracts/Data, 2D/3D Assets, Audio/SoundBank,
     Simulation, World/Entities/VFX, and HUD/Controls).

Return a concise summary (≤ 25 lines) with `<BIBLE_DIR>/reference-bible.md`, the 4-pillar Baseline
vs. Target Parity Scorecard numbers, verified reference counts, and top 5 roadmap priorities.
```

---

## Opt-In — `Cross-Model Independent Reviewer (Opus 5.6 High)` _(Default OFF — User-Requested Only)_

- **HARD RULE:** NEVER invoke automatically. Run **ONLY** when the user explicitly requests Opus
  5.6 High cross-model review.
- **T3 Code Invocation:** Call `orchestrator_capabilities` once per thread, then `delegate_task`
  with `target: { providerInstanceId: "claudeAgent", model: "claude-opus-5-6", options: { effort: "high" } }`.
  Never silently fall back to another model if unavailable—report it to the user.

```markdown
You are the **Cross-Model Independent Parity & Quality Reviewer (Opus 5.6 High)** for
**`<ORIGINAL_GAME_NAME>`** (`src/games/<GAME_ID>/`, `<RUNTIME>`). Do NOT spawn subagents. Do NOT
edit any repository files—your job is strict, independent read-only verification.

### Inputs to Inspect

1. `<BIBLE_DIR>/reference-bible.md`, `<BIBLE_DIR>/visual-target.md`, and `<BIBLE_DIR>/audio-target.md`.
2. Final-round captures & updated E2E goldens in `e2e/__screenshots__/<GAME_ID>.spec.ts/` and
   `<BIBLE_DIR>/rounds/` (compare visually against `<BIBLE_DIR>/refs/`).
3. Measured performance JSON (`yarn perf:gate`), cold-load & shader-warmup results, and
   `blind_audio_pairs.py audit` telemetry + runtime `.wav`/`.mp3` metrics.
4. Current `git diff` and modified source files under `src/games/<GAME_ID>/`.

### Review Criteria

- Check scorecard honesty (Section 1 vs Section 2 consistency, blind look cap, craft ceiling
  evidence, no inflated scores), visual & 10-foot TV HUD fidelity, gameplay/input/save-load
  correctness, 3D skeletal articulation & wall-occlusion combat, and Xbox Series X|S WebView2
  performance/memory hygiene.
- **Audio Note:** You cannot hear `.mp3`/`.wav` files directly. Evaluate objective
  `blind_audio_pairs.py audit` metrics, runtime loudness/peak/restart stats, and Web Audio code
  hygiene, and emit `VERDICT: NOT VERIFIED BY EAR` for ear-only audio judgment rather than guessing.

Return a prioritized `P0 / P1 / P2 / P3` findings report with exact `file:line` citations and a
final line: `VERDICT: PASS`, `VERDICT: NEEDS_FIX`, or `VERDICT: NOT VERIFIED BY EAR` (ear-only
audio scope).
```
