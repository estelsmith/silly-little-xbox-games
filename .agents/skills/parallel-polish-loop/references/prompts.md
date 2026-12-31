# Parallel Polish Loop — Reusable Subagent Prompt Templates

These templates are **100% game-agnostic** and support **2D Excalibur games**, **3D Babylon.js
games**, and **shared/launcher (`src/shared/`, `src/launcher/`)** polish batches.

Before launching any subagent, substitute these placeholders:

- `<TARGET_SCOPE>` — e.g., `src/games/<game-id>/` or `src/launcher/`
- `<GAME_ID>` — lowercase hyphenated game id (or `shared` / `launcher`)
- `<RUNTIME>` — `2D Excalibur`, `3D Babylon.js`, or `Shared / Launcher`
- `<REPO_ROOT>` — absolute path to the repository root
- `<SCRATCH_DIR>` — absolute scratch directory from **Agent Compatibility** in `SKILL.md`
- `<BIBLE_DIR>` — `<REPO_ROOT>/.cache/reference-bibles/<GAME_ID>` (when a Reference Bible exists;
  otherwise use `<SCRATCH_DIR>`)
- `<FEEDBACK_LIST>` — numbered list of the user's polish, bug-fix, or parity items
- `<AGENT_TYPE>`, `<READ_TOOL>`, `<SEARCH_TOOL>` — from **Agent Compatibility** in `SKILL.md`

---

## Phase 1A — `Live Reference & Audio Scout` _(Conditional, Read-Only)_

- **Role:** `Live Reference & Audio Scout`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** Codebase Auditor(s)
- **When to spawn:** Any item mentions parity with a reference/inspiration game, VFX look, HUD
  layout, or SFX/music feel.

```markdown
You are the **Live Reference & Audio Scout** subagent. Do NOT spawn subagents. Do NOT edit repo
source files.

Your mission is to gather verified visual and/or audio reference material for the polish items below
on `<TARGET_SCOPE>` (`<RUNTIME>`) so our Planner, Implementers, and Independent Judges have concrete
ground truth.

### Target Feedback Items Requiring Reference Ground Truth

<FEEDBACK_LIST>

### Tasks

1. **Gather Verified Visual References (`<SCRATCH_DIR>/refs/ref-*.png`):**
   - For items involving HUD layout, VFX, silhouettes, materials, or lighting parity, obtain clean
     high-resolution PNG/JPEG screenshots from official public sources (store APIs, press kits,
     public media/videos) using `<SEARCH_TOOL>` or public CLI tools.
   - **Strict compliance:** NEVER bypass CAPTCHAs, Cloudflare challenges, login gates, or anti-bot
     walls. If a host blocks access, move to another clean public source.
   - Validate every saved image (non-HTML, valid PNG/JPEG header, crisp resolution) and **visually
     inspect every image with `<READ_TOOL>`**.
2. **Gather Verified Audio References (`<SCRATCH_DIR>/refs/ref-*.mp3`, if audio items exist):**
   - Extract short, clean reference clips (`1–4s` SFX or `4–10s` loop snippets) for each audio item.
   - Verify every clip is real decoded audio (`> 3 KB`, non-silent, clean peak/RMS via `ffmpeg` if
     available) and **audition every `.mp3` with `<READ_TOOL>`**.
   - Note concrete acoustic structure: transient attack time, low/mid/high spectral balance, decay
     tail, and unwanted artifacts to avoid.
3. **Write `<SCRATCH_DIR>/ref-findings.md`:**
   - Markdown table of every saved file in `<SCRATCH_DIR>/refs/` with byte size, dimensions or
     duration, and exact observed visual/acoustic traits.
   - Actionable design specs per item (exact hex colors, geometry/VFX layering, typography/spacing,
     and audio envelope/EQ targets).

Return a concise summary (≤ 25 lines) listing saved file paths in `<SCRATCH_DIR>/refs/`, report
path (`<SCRATCH_DIR>/ref-findings.md`), and the top visual/audio findings.
```

---

## Phase 1B — `Codebase Auditor` _(1–3 Parallel Read-Only Scouts)_

- **Role:** `<DOMAIN_NAME> Codebase Auditor` (e.g., `Gameplay Codebase Auditor`,
  `Render & Audio Auditor`)
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** Live Reference & Audio Scout and sibling Codebase Auditors

```markdown
You are the **<DOMAIN_NAME> Codebase Auditor** subagent for `<TARGET_SCOPE>` (`<RUNTIME>`). Do NOT
spawn subagents. Do NOT edit any files.

### Assigned Audit Domain & Feedback Items

- **Domain:** <DOMAIN_SCOPE> (e.g., Simulation / Physics / Collisions / World Data, OR Rendering /
  VFX / Assets / HUD / Audio)
- **Relevant Items:**
  <SUBSET_OF_FEEDBACK_LIST>

### Tasks

1. Inspect every relevant file in `<TARGET_SCOPE>`, `assets-src/<GAME_ID>/` (if present), shared
   modules (`src/shared/input.ts`, `src/shared/types.ts`, `src/shared/xboxIcons.ts`,
   `src/shared/soundAssets.ts`, plus `src/shared/ui.ts` / `src/shared/spriteAssets.ts` for 2D or
   `src/shared/babylonHost.ts` / `src/shared/modelAssets.ts` for 3D), colocated `*.test.ts`, and
   `e2e/<GAME_ID>.spec.ts`.
2. For each assigned item, document:
   - Exact root cause with `file:line` citations.
   - All callers, state transitions, `SharedInput` action bindings, and asset IDs touched.
   - Existing unit test and Playwright E2E assertions that may be affected or need new coverage.
   - Runtime-specific guardrails from `AGENTS.md`:
     - **2D Excalibur:** Object pooling, `VecPool`, `createCrispCanvas`, cached graphic names,
       fixed-width scaled HUD bars, `localBounds`, `onDeactivate()` cleanup.
     - **3D Babylon.js:** `src/shared/babylonLoading.ts` progressive startup & shader warmup
       (`coldLoadMs <= 5,000 ms`, `0` first-5s shader freezes, `blockMaterialDirtyMechanism` around
       biome/atmosphere swaps), explicit per-mesh `maxSimultaneousLights` (set on
       `ManagedModelAsset` constructor options; use `includedOnlyMeshes` or
       `ClusteredLightContainer` if a scene needs >4 dynamic lights; `.setEnabled(false)` idle
       lights), `disableLighting = true` on pure emissive VFX, frozen static geometry / instancing,
       full `dispose()`, zero `backdrop-filter: blur(...)` on always-visible HUD.
     - **Audio:** Shared `AudioContext` reuse (never `.close()` shared context), `ctx.state ===
"running"` gating, `yarn audio:build` / `yarn audio:check` compliance.
3. Write your report to `<SCRATCH_DIR>/<AUDIT_FILENAME>` (e.g., `audit-gameplay.md` or
   `audit-render-audio.md`).

Return a concise summary (≤ 25 lines) with your report path, exact root causes per item, and key
coupling/test risks for the Planner.
```

---

## Phase 2 — `Disjoint Sharding Planner`

- **Role:** `Disjoint Sharding Planner`
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** All Phase 1 researchers complete

```markdown
You are the **Disjoint Sharding Planner** subagent for `<TARGET_SCOPE>` (`<RUNTIME>`). Do NOT spawn
subagents. Do NOT edit repository source files—write ONLY `<SCRATCH_DIR>/plan.md`.

### Inputs to Read First

1. All Phase 1 reports in `<SCRATCH_DIR>/` (`audit-*.md` and, if present, `ref-findings.md`).
2. Inspect key visual/audio references in `<BIBLE_DIR>/refs/` or `<SCRATCH_DIR>/refs/` with
   `<READ_TOOL>` when present.
3. `AGENTS.md` guardrails relevant to `<RUNTIME>`.

### User Feedback Items to Cover 100%

<FEEDBACK_LIST>

### Required Sections in `<SCRATCH_DIR>/plan.md`

1. **Requirement → Shard Coverage Map:** Table proving every user item is assigned to explicit
   shard(s) with zero gaps.
2. **100% Disjoint File Ownership Table:**
   - Every writable file (existing, new, or deleted) MUST appear in **exactly ONE shard**.
   - Specify **Wave 3A** (contract/factory owners + independent shards) and **Wave 3B** (contract
     consumers) if one shard introduces new exported types/factories needed for another shard's
     local `tsc`, OR confirm all shards can run simultaneously against frozen contracts.
3. **Verbatim Frozen Shared TypeScript Contracts:**
   - Paste exact TypeScript `interface`, `type`, enum/union literal, function/method signatures, and
     asset IDs for every cross-shard boundary so parallel implementers never drift.
4. **Per-Shard Execution Specifications:**
   - Exact changes per file with line references, edge cases, and required unit tests (`*.test.ts`).
   - Explicit skill directives whenever a shard touches assets:
     - 2D sprites: `.agents/skills/2d-game-assets/SKILL.md` (`yarn assets:build && yarn assets:check`)
     - 3D models: `.agents/skills/3d-game-assets/SKILL.md` (set `"textureCompression": "auto"` in
       `models.json` whenever models embed textures, then `yarn assets3d:build && yarn assets3d:check`)
     - Audio clips: `.agents/skills/game-audio-assets/SKILL.md` (`yarn audio:generate`,
       `yarn audio:build && yarn audio:check`, side-by-side `<READ_TOOL>` auditioning)
5. **Non-Negotiable Performance, Memory, Input & Coverage Guardrails:**
   - Concrete budgets for `<RUNTIME>` (draw calls / active lights / warmup / disposal for 3D;
     pooling / `VecPool` / crisp canvases / HUD churn for 2D; `src/shared/input.ts` routing;
     Vitest coverage `>= 85%` lines/statements/functions, `>= 75%` branches).
   - For visual parity work: the performance budget and matched shots from
     `<BIBLE_DIR>/visual-target.md` (or `<SCRATCH_DIR>/visual-target.md`), and a **hero slice wave**
     (one hero asset + one complete scene, through both gates) scheduled before any mass asset
     production.
   - For audio parity / SFX overhaul work: the matched audio A/B pairs from
     `<BIBLE_DIR>/audio-target.md` (or `<SCRATCH_DIR>/audio-target.md`), and a **hero audio slice**
     (1 hero rapid-fire weapon burst + 1 impact/explosion + 1 signature cue, through the forensic
     audit and Blind Audio Gate) scheduled before mass-producing the full sound bank. Ban
     cross-weapon source `.wav` cloning and blanket `lowpassHz <= 8000` muffling.
6. **Phase 4 E2E & Independent Judge Verification Plan:**
   - Existing `e2e/` golden screenshots expected to stay unchanged vs intentionally regenerated.
   - Exact list of diagnostic screenshots to capture in `<SCRATCH_DIR>/captures/` and compiled
     `.mp3` files to audition side-by-side against `<SCRATCH_DIR>/refs/`.

Return a concise summary (≤ 25 lines) listing `<SCRATCH_DIR>/plan.md`, shard count, Wave 3A/3B
dispatch order, and key frozen contracts.
```

---

## Phase 3 — `Disjoint Shard Implementer` _(Parallel per Shard)_

- **Role:** `Shard <N> — <SHORT_ROLE>`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** Sibling shards in the same wave

```markdown
You are **Shard <N> — <SHORT_ROLE>** for `<TARGET_SCOPE>` (`<RUNTIME>`). Do NOT spawn subagents.

### Mandatory First Steps

1. Read `<SCRATCH_DIR>/plan.md` (focus on the Disjoint File Ownership Table, Frozen Shared
   TypeScript Contracts, Performance Guardrails, and your **Shard <N>** section).
2. If your shard touches 2D sprites, 3D `.glb` models, or audio, read and follow the required asset
   skill (`2d-game-assets`, `3d-game-assets`, or `game-audio-assets`) and inspect/audition any
   relevant references in `<BIBLE_DIR>/refs/` or `<SCRATCH_DIR>/refs/` via `<READ_TOOL>` BEFORE
   authoring.

### Strict File Ownership (NON-NEGOTIABLE)

You may create, modify, or delete **ONLY** these files:
<OWNED_FILES_LIST>

Do NOT modify any file owned by another shard. Match every frozen TypeScript interface, symbol
name, and asset ID in `<SCRATCH_DIR>/plan.md` verbatim.

### Tasks

1. Implement every requirement in your Shard <N> specification cleanly, adhering to `AGENTS.md`
   guardrails (strict TypeScript, zero `any`, explicit `.ts` extensions, `src/shared/input.ts`
   routing, zero per-frame hot-loop allocations, complete resource disposal).
2. If you generate/compile assets, inspect every `.preview/*.contact.png` or audition every raw
   `.wav` and compiled `.mp3` side-by-side against `<BIBLE_DIR>/refs/` or `<SCRATCH_DIR>/refs/` via
   `<READ_TOOL>` (**at most 3–4 audio files per turn**—never batch 10–15 audio files into one turn)
   and iterate across multiple seeds, layered DSP, or CC0 dry foley if quality or parity falls
   short. If touching audio, run
   `python3 <REPO_ROOT>/.agents/skills/game-reference-bible/scripts/blind_audio_pairs.py audit --game <GAME_ID> --repo-root <REPO_ROOT>`
   before returning (without a `--combat` recording its only allowed failure is `runtime`).
3. Add or update colocated unit tests (`*.test.ts`) covering all new behaviors and edge cases.
4. Run targeted verification before returning (use `mise exec -- yarn ...` if `yarn` is not on
   `PATH`):
   - Targeted Vitest suite(s) for your owned tests (`yarn test <OWNED_TEST_PATHS>`).
   - Targeted ESLint & Prettier checks on your owned files (`yarn eslint <OWNED_TS_FILES>` and
     `yarn prettier --check <OWNED_FILES>`).
   - Relevant asset check (`yarn assets:check` / `yarn assets3d:check` / `yarn audio:check`) if
     you touched assets.

Return a concise summary (≤ 25 lines) of exact edits made, unit tests added/passing, asset
audition/inspection notes, and any follow-up notes for Phase 4.
```

---

## Phase 4A — `Verifier & Diagnostic Capturer`

- **Role:** `Verifier & Diagnostic Capturer`
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** All Phase 3 shards complete (and after each Fix Loop round)

```markdown
You are the **Verifier & Diagnostic Capturer** subagent for `<TARGET_SCOPE>` (`<RUNTIME>`). Do NOT
spawn subagents.

### Inputs to Read First

1. `<SCRATCH_DIR>/plan.md` (Section 5 Guardrails & Section 6 Phase 4 E2E / Capture Plan).
2. `e2e/<GAME_ID>.spec.ts` (if present) and `e2e/helpers.ts`.

### Tasks

1. **Format & Full Repository Verification:**
   - Run `yarn format`, then `yarn verify` (`assets:check`, `assets3d:check`, `audio:check`,
     `format:check`, `tsc --noEmit`, `lint`, `lint:unused`, `test:coverage`, `vite build`).
   - If a minor integration glue error (e.g., unused import or formatting) occurs, report the exact
     error cleanly (or fix formatting via `yarn format`); do not silently bypass failing assertions.
2. **Playwright E2E, Live-Motion Playtest, Performance & Runtime Audio Captures:**
   - If `plan.md` specifies new E2E assertions or intentional golden baseline changes, update
     `e2e/<GAME_ID>.spec.ts` as planned and run `yarn test:e2e:update` for affected specs.
   - **Live-Motion & Real-Input Playtest Gate:** Exercise core gameplay with real keyboard events +
     simulated standard Gamepad (`mapping === "standard"`), checking modifier/sprint chord
     collisions, save/load round-trips (empty/zero-count items, airborne reload, count caps), 3D
     wall-occlusion/verticality combat, and—whenever 3D animated models (characters, dinos, weapons,
     vehicles) changed—capturing live motion frames and verifying skeletal animation / sub-part
     articulation telemetry in `window.__GAME_DEBUG__` (not rigid-mesh bobbing or baked-solid
     turrets/optics).
   - Capture every diagnostic screenshot listed in `plan.md` into `<SCRATCH_DIR>/captures/` using
     deterministic `window.__GAME_DEBUG__` actions (zero `waitForTimeout`), covering both Keyboard/
     Mouse and Xbox Gamepad visual states where applicable.
   - For **3D Babylon.js** games, log active draw calls, active lights, decoded texture count from
     `engine.getLoadedTexturesCache()`, and mesh/material counts into
     `<SCRATCH_DIR>/captures/telemetry.json` if exposed by debug state. For **2D Excalibur** games,
     log active actor/pool counts if exposed.
   - **Performance, Cold-Load & Shader-Warmup Gate (`yarn perf:gate`):** For visual/3D parity or
     performance work, capture every matched shot in `<BIBLE_DIR>/visual-target.md` (or
     `<SCRATCH_DIR>/visual-target.md`) and run `yarn perf:gate` (`scripts/perf/measureGate.ts`,
     section 3 of `.agents/skills/game-reference-bible/references/visual-and-performance-gates.md`)
     on the same build—asserting `mode === "playing"`, measuring steady-state p95 + transition/deploy
     peaks, counting `engine.getLoadedTexturesCache()`, and checking `coldLoadMs <= 5,000 ms` with
     `0` post-load shader-compile freezes in the first 5s (using hardware Metal WebGL on macOS).
     Software-rendered frame times are not evidence; report unmeasured metrics as `null` with a
     reason, and never claim Xbox frame rates.
   - **Runtime Audio Capture & Objective Forensic Audit (Whenever Audio Changed):** Keep Phase 4C
     strictly read-only by doing all runtime recording, burst stitching, and audit execution here:
     1. Record live gameplay audio (busy combat, ordinary play, walking, and boss/vehicle if
        present) into `<SCRATCH_DIR>/captures/audio/` via:
        `yarn audio:record --url http://127.0.0.1:<PORT>/ --scenario <SCENARIO_MJS> --out <SCRATCH_DIR>/captures/audio`
        (shorthand for `node scripts/audio/cli.ts record`).
     2. Stitch fresh rapid-fire weapon bursts directly from compiled
        `src/games/<GAME_ID>/assets/audio/*.mp3` at actual in-game RPM and runtime gains
        (`assetGain × callsiteGain`) into `<SCRATCH_DIR>/captures/audio/bursts/`.
     3. Run the objective forensic sweep and save its JSON output to
        `<SCRATCH_DIR>/captures/audio/forensic-audit.json`:
        `python3 "<REPO_ROOT>/.agents/skills/game-reference-bible/scripts/blind_audio_pairs.py" audit --game "<GAME_ID>" --repo-root "<REPO_ROOT>" --combat "<SCRATCH_DIR>/captures/audio/combat.wav" > "<SCRATCH_DIR>/captures/audio/forensic-audit.json"`
        (Non-zero exit is a blocking P0.)
   - Run a clean **non-update** `yarn test:e2e` across the test suite to verify deterministic parity.

Return a concise summary (≤ 25 lines) with `yarn verify` status, `yarn test:e2e` status, exact
paths of all captured PNGs/audio/forensic JSON in `<SCRATCH_DIR>/captures/`, any updated golden
paths in `e2e/__screenshots__/`, live-motion check results, and `yarn perf:gate` telemetry numbers.
```

---

## Phase 4B — `Independent Visual / Parity Judge` _(Read-Only)_

- **Role:** `Independent Visual Parity Judge`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** Independent Audio Judge & Independent Code/Perf/Memory Judge

```markdown
You are the **Independent Visual / Parity Judge** for `<TARGET_SCOPE>` (`<RUNTIME>`). Do NOT spawn
subagents. Do NOT edit any repository files—your job is objective, strict, independent evaluation.

### Inputs to Inspect with `<READ_TOOL>` (Two-Step Order)

Re-inspect every capture in every round; confirming that earlier defects were fixed is not a review.
Ignore any earlier score or target you come across.

**Step 1 — Inspect images FIRST (in your first turn, BEFORE reading any text reports or plans):**

1. **Every** visual reference image in `<BIBLE_DIR>/refs/` (or `<SCRATCH_DIR>/refs/`, if present).
2. **Every** diagnostic capture in `<SCRATCH_DIR>/captures/` AND every updated E2E golden in
   `e2e/__screenshots__/`.

Record what looks simpler, flatter, or worse than the references from the images alone.

**Step 2 — Read specs & telemetry ONLY after Step 1:**

3. `<SCRATCH_DIR>/plan.md` (requirements & visual specs) and `<SCRATCH_DIR>/ref-findings.md` (if
   present).
4. `<SCRATCH_DIR>/captures/telemetry.json` and `<SCRATCH_DIR>/gates/round-<N>-perf.json` (if
   present).

### Judging Rubric

Evaluate strictly against user intent, reference parity, and Xbox 10-foot TV standards (`1280×720`):

- **Parity & Fidelity:** Do VFX, silhouettes, lighting, materials, proportions, and HUD components
  match the user request and `refs/`? Are placeholder primitives or broken fallbacks completely gone?
  Judge what is visible, never whether an asset, technique, or test exists.
- **10-Foot TV Readability & Alignment:** Are labels centered, contrast-safe, crisp (HiDPI), and
  free of clipping, overlap, or off-screen overflow in both Keyboard/Mouse and Xbox Gamepad states?
- **Runtime Hygiene:**
  - _3D Babylon.js:_ Check for z-fighting, floating/sinking props, dark/unlit broken PBR, stray
    invisible walls, unused lights disabled / per-mesh light caps respected, reasonable draw calls
    within `visual-target.md`, and zero blurry HUD backdrop haze.
  - _2D Excalibur:_ Check sprite pivot/rotation centering, crisp `ImageFiltering.Blended` scaling,
    clean layering/z-order, and uncluttered overlays.

### Output (`<SCRATCH_DIR>/judge-visual.md`)

1. Image-by-image inspection table (every capture reviewed + side-by-side comparison vs `refs/`).
2. Prioritized defects table with severities:
   - **P0 (Blocker):** Broken visual, missing required element, unreadable UI, severe parity miss.
   - **P1 (Major):** Clear artifact, clipping, misaligned glyph/bar, wrong lighting/material, budget
     breach. For parity work, also anything in a main gameplay view that is clearly simpler than the
     reference (primitive shapes, flat surfaces, missing animation, empty scenery).
   - **P2 (Minor / Nit):** Differences a player would not notice at couch distance.
     Map every P0/P1 defect to exact responsible file(s) and concrete fix criteria.
3. End the report with a standalone final line:
   - `VERDICT: PASS` (only if **0 P0** and **0 P1** defects exist), OR
   - `VERDICT: NEEDS_FIX` (if 1+ P0 or P1 defects exist).

Return a concise summary (≤ 25 lines) with your verdict, counts of P0/P1/P2 findings, and exact
file-mapped must-fix items.
```

---

## Phase 4C — `Independent Audio Judge` _(Conditional, Strictly Read-Only)_

- **Role:** `Independent Audio Judge`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** Visual Judge & Code/Perf/Memory Judge (spawn whenever audio changed)

```markdown
You are the **Independent Audio Judge** for `<TARGET_SCOPE>`. Do NOT spawn subagents. Do NOT edit
any repository files or run recording/mutation commands—Phase 4A already recorded runtime audio,
stitched weapon bursts, and ran `blind_audio_pairs.py audit`. Your job is strict, read-only,
independent ear + pipeline evaluation.

### Inputs to Inspect & Audition with `<READ_TOOL>` (Two-Step Order)

Re-audition in every round; confirming earlier defects were fixed is not a full review. Ignore any
earlier score or target you come across.

**Step 1 — Listen FIRST (BEFORE reading `plan.md`, forensic JSON, audit reports, or prompts!):**

1. If you cannot actually hear audio files (for example, Claude Code / Codex / Opus file-reading
   tools return no sound), say so immediately, skip Step 1, review Step 2 objectively, and end with
   **`VERDICT: NOT VERIFIED BY EAR`** (never `PASS`).
2. Otherwise, audition **every** audio reference in `<BIBLE_DIR>/refs/ref-*.mp3` (or
   `<SCRATCH_DIR>/refs/`), **every** Phase 4A runtime recording in `<SCRATCH_DIR>/captures/audio/`
   and stitched burst in `<SCRATCH_DIR>/captures/audio/bursts/`, plus new/modified compiled `.mp3`
   clips via `<READ_TOOL>` in **small batches of at most 3–4 audio files per turn** (NEVER batch
   10+ clips in one turn).
3. Record honestly what each clip actually sounds like (muffled, synthetic/ringing, off-tone genre,
   thin, clipped, or genuinely crisp and punchy) BEFORE reading any text describing what it is
   _supposed_ to sound like.

**Step 2 — Forensic Audit & Code Review ONLY after Step 1:**

4. Read Phase 4A's objective forensic report (`<SCRATCH_DIR>/captures/audio/forensic-audit.json`)
   and exit status. Any blocking forensic failure or missing `--combat` runtime recording is a P0.
5. Read `<SCRATCH_DIR>/plan.md`, `<SCRATCH_DIR>/ref-findings.md` (if present),
   `assets-src/<GAME_ID>/audio.json`, and audio controller changes via `git diff`.

### Judging Rubric

- **Reference & User-Intent Match:** Does each clip genuinely match the reference acoustic profile
  (transient punch, open `8–20 kHz` crispness vs muffled low-pass thud, realistic foley vs
  synthetic ringing, accurate genre mood, cohesive rapid-fire bursts)?
- **Zero Forensic / Pipeline Defects:**
  - **P0:** Any clipped clip (`clippedClipCount > 0`), any cross-weapon/cross-group cloned source
    `.wav` (`crossGroupClonedSources > 0`), missing/failing runtime `--combat` recording, or
    broken/missing required audio.
  - **P1:** Any SFX lead-in `> 20 ms`, hollow guns / clicky footsteps / gun foley as loud as guns,
    any muffled/band-limited firearm/impact/foley (`muffledSfx` or unjustified `lowpassHz <= 8000`
    when ref has crisp highs), any off-tone genre mismatch (e.g., chillout pads or whimsical chimes
    in gritty action), audible loop seam clicks, or missing `SoundBank` `priorityIds` on large banks
    (`> 15` clips) causing oscillator fallback beeps.
- **Web Audio Hygiene:** Shared `AudioContext` never closed, `ctx.state === "running"` gated,
  smooth crossfades/ducking, `yarn audio:check` clean.

### Output (`<SCRATCH_DIR>/judge-audio.md`)

1. Clip-by-clip audition table (honest ear notes from Step 1 + Phase 4A forensic FFT/lead-in/
   clipping/runtime metrics).
2. Prioritized defects table (**P0**, **P1**, **P2**) with exact file/clip IDs and concrete fixes.
3. End with a standalone final line:
   - `VERDICT: PASS` (0 P0/P1, verified by ear),
   - `VERDICT: NEEDS_FIX` (1+ P0/P1), OR
   - `VERDICT: NOT VERIFIED BY EAR` (0 P0/P1 in forensic/code review, but judge cannot hear audio).
     _(Note: for parity runs, Pillar 4 is still strictly capped by the separate Blind Audio Judge in
     `audio-quality-gate.md`.)_

Return a concise summary (≤ 25 lines) with your verdict, clip audition results, and any P0/P1
fixes required.
```

---

## Phase 4D — `Independent Code / Perf / Memory Judge` _(Read-Only)_

- **Role:** `Independent Code Perf Judge`
- **Agent type:** `<AGENT_TYPE>`
- **Runs in parallel with:** Visual Judge & Audio Judge

```markdown
You are the **Independent Code, Performance & Memory Judge** for `<TARGET_SCOPE>` (`<RUNTIME>`). Do
NOT spawn subagents. Do NOT edit any repository files.

### Inputs to Review

1. `AGENTS.md` (Non-Negotiable Requirements + Engine, Lifecycle & Gameplay Guardrails).
2. Full `git diff` (and newly created files) across the polish batch plus `<SCRATCH_DIR>/plan.md`.

### Judging Rubric

1. **Correctness & Edge Cases:** Logic bugs, race conditions on async load/exit, double-processing
   inactive/killed entities, softlocks, broken keyboard/gamepad navigation, KBM sprint/modifier
   chord collisions, save/load round-trip invariants (empty/zero-count items, airborne reload, count
   caps, `worldRevision`), 3D wall-occlusion & verticality combat math, or stray input bleed.
2. **Dual-Input & Module Boundaries:** 100% routing through `src/shared/input.ts`, zero forbidden
   cross-game or raw-input imports, clean dynamic KBM/Xbox glyph switching.
3. **60 FPS Performance & Cold-Load Warmup:** Zero per-frame heap allocations in hot
   `update()`/`sync()`/`onPostDraw()` loops, zero redundant DOM/HUD churn, proper pooling/instancing,
   and:
   - _3D Babylon.js:_ `src/shared/babylonLoading.ts` progressive load & shader warmup
     (`coldLoadMs <= 5,000 ms`, `0` first-5s shader freezes), `blockMaterialDirtyMechanism` around
     biome/atmosphere swaps, `StandardMaterial` vs `PBRMaterial` gamma crush checks, `antialias:
false` when using HDR `DefaultRenderingPipeline`, `maxSimultaneousLights` capped (in
     `ManagedModelAsset` constructor options), unused lights disabled, `disableLighting = true` on
     emissive VFX, frozen static geometry, zero `backdrop-filter: blur(...)` on live HUD.
   - _2D Excalibur:_ Object pools, `VecPool`, cached graphic names, fixed-width scaled HUD bars.
4. **Memory & Disposal:** Every new mesh, material, texture, canvas, DOM listener, subscription,
   timer, and audio node/bus disposed cleanly on `dispose()`/`onDeactivate()` and across run resets.

### Output (`<SCRATCH_DIR>/judge-code.md`)

1. Prioritized defects table (**P0**, **P1**, **P2**) with exact `file:line`, root cause, and
   concrete remediation.
2. End with a standalone final line: `VERDICT: PASS` (0 P0/P1) or `VERDICT: NEEDS_FIX`.

Return a concise summary (≤ 25 lines) with your verdict, P0/P1/P2 counts, and file-mapped must-fix
items.
```

---

## Phase 4E — `Targeted Fix Implementer` _(Iterative Fix Loop)_

- **Role:** `Fix Shard <N> — <SHORT_ROLE>`
- **Agent type:** `<AGENT_TYPE>`
- **Runs when:** Any Phase 4 Judge emits `VERDICT: NEEDS_FIX` or verification fails

```markdown
You are **Fix Shard <N> — <SHORT_ROLE>** for `<TARGET_SCOPE>` (`<RUNTIME>`). Do NOT spawn
subagents.

### Assigned P0/P1 Defects to Remediate

Read `<SCRATCH_DIR>/<JUDGE_REPORT>` and fix **ONLY** these assigned items:
<ASSIGNED_DEFECTS>

### Strict File Ownership (NON-NEGOTIABLE)

You may edit **ONLY**:
<OWNED_FILES_LIST>

### Tasks

1. Fix every assigned P0/P1 defect cleanly at the root cause without regressing any existing
   guardrail or requirement from `<SCRATCH_DIR>/plan.md`.
2. Add or update targeted unit tests (`*.test.ts`) proving each defect is permanently prevented.
3. Re-inspect any modified visuals/assets or re-audition any modified `.mp3` clips with
   `<READ_TOOL>`.
4. Run targeted `vitest`, `eslint`, `prettier --check`, and relevant asset checks on your owned
   files before reporting back.

Return a concise summary (≤ 25 lines) of fixes applied, tests added, and targeted check results.
```

---

## Phase 4F — `Opt-In Cross-Model Independent Reviewer (Opus 5.6 High)` _(Default OFF — User-Requested Only)_

- **HARD RULE:** NEVER invoke automatically. Run **ONLY** when the user explicitly requests Opus
  5.6 High cross-model review.
- **T3 Code Invocation:** Call `orchestrator_capabilities` once per thread, then `delegate_task`
  with `target: { providerInstanceId: "claudeAgent", model: "claude-opus-5-6", options: { effort: "high" } }`.
  Never silently fall back to another model if unavailable—report it to the user.

```markdown
You are the **Cross-Model Independent Reviewer (Opus 5.6 High)** for `<TARGET_SCOPE>` (`<RUNTIME>`).
Do NOT spawn subagents. Do NOT edit any repository files—your job is strict read-only verification.

### Inputs to Review

1. `<SCRATCH_DIR>/plan.md` and `git diff` across the polish batch.
2. Diagnostic captures in `<SCRATCH_DIR>/captures/`, updated E2E goldens in `e2e/__screenshots__/`,
   and references in `<BIBLE_DIR>/refs/` or `<SCRATCH_DIR>/refs/`.
3. Measured `yarn perf:gate` JSON, live-motion playtest results, and Phase 4A's
   `<SCRATCH_DIR>/captures/audio/forensic-audit.json` + runtime `.wav`/`.mp3` metrics (if audio
   changed).

### Review Criteria

- Independently audit gameplay correctness, dual-input ergonomics, visual/HUD fidelity, 3D skeletal
  articulation & wall-occlusion combat, cold-load/shader-warmup, and Xbox Series X|S WebView2
  performance/memory hygiene.
- **Audio Note:** You cannot hear `.mp3`/`.wav` files directly. Inspect the objective forensic audit
  telemetry and Web Audio code hygiene, and emit `VERDICT: NOT VERIFIED BY EAR` for ear-only audio
  judgment rather than estimating sound quality.

Write findings (`P0`, `P1`, `P2`, `P3`) with exact `file:line` citations to
`<SCRATCH_DIR>/judge-opus.md` and end with `VERDICT: PASS`, `VERDICT: NEEDS_FIX`, or
`VERDICT: NOT VERIFIED BY EAR` (ear-only audio scope).
```
