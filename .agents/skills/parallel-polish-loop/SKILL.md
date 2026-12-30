---
name: parallel-polish-loop
description: >-
  Game-agnostic 4-phase parallel subagent workflow (Researchers -> Disjoint Planner -> Parallel
  Implementer Shards -> Independent Judges, Verifier & Fix Loop) for multi-item polish, bug-fix,
  UX, VFX, 2D/3D asset, and audio parity batches on any 2D Excalibur or 3D Babylon.js game in
  src/games/ or shared/launcher modules.
---

# Parallel Polish Loop (Game-Agnostic Subagent Workflow)

This skill turns the main agent into a **lightweight coordinator** that resolves multi-item polish,
bug-fix, and visual/audio parity batches rapidly using parallel subagents, strict file-ownership
sharding, and independent verification judges. It applies identically to **any 2D Excalibur game**,
**any 3D Babylon.js game** in `src/games/`, and shared/launcher modules (`src/shared/`,
`src/launcher/`).

## When to Activate (and When to Skip)

- **Activate automatically** whenever the user submits:
  - A multi-item feedback or bug-fix batch (typically **3+ distinct items**), OR
  - Any cross-cutting polish request spanning two or more domains (gameplay/physics/collisions,
    2D/3D rendering/VFX, 2D/3D models/sprites, UI/HUD, audio/SFX/music, or performance/memory), OR
  - Any explicit request for a `"polish loop"`, `"parallel polish"`, or `"subagent workflow"`.
- **Skip this skill** for trivial single-file or 1–2 line edits where spawning subagents adds more
  overhead than editing directly.

## Agent Compatibility (Antigravity & Claude Code)

This skill is shared by both agents. Use the column for the runtime you are executing in, and
substitute these placeholders into every template from [references/prompts.md](./references/prompts.md):

| Placeholder / step | Antigravity                                                  | Claude Code                                             |
| ------------------ | ------------------------------------------------------------ | ------------------------------------------------------- |
| Spawn a subagent   | `invoke_subagent` with `TypeName` + `Role`                   | `Agent` with `subagent_type` + `description` (the role) |
| `<AGENT_TYPE>`     | `self` (not the offline, read-only `research` type)          | `general-purpose` (not `fork`, `Explore`, or `Plan`)    |
| `<READ_TOOL>`      | `read_file`                                                  | `Read`                                                  |
| `<SEARCH_TOOL>`    | `search_web`                                                 | `WebSearch`                                             |
| Live checklist     | `update_steps`                                               | `TaskCreate`/`TaskUpdate` or `TodoWrite`, if available  |
| `<SCRATCH_DIR>`    | `<appDataDir>/brain/<conversation-id>/scratch/polish-<slug>` | `<REPO_ROOT>/.cache/polish-loop/<slug>`                 |

**Claude Code notes:**

- Launch parallel subagents as multiple `Agent` calls in **one message** with
  `run_in_background: false`, leaving `model` unset and avoiding `isolation: "worktree"` so disjoint
  shards write cleanly into the same working tree.
- `.cache/` is gitignored and skipped by Prettier and ESLint, and persists across turns.
- If no checklist tool is available, print a single-line phase status transition instead.
- Append to every prompt that runs `yarn verify`, `yarn test:e2e`, or `yarn verify:all`: _"Set the
  Bash `timeout` to `600000`; the 2-minute default can kill these commands mid-run."_

## Coordinator Rules (Non-Negotiable)

1. **Coordinate, Do Not Implement:** Keep the main thread focused on intake triage, checklist
   tracking, contract/gate checks, and spawning subagents. Never write game code, assets, audio
   manifests, tests, or E2E specs directly in the main thread during an active loop.
2. **Pass State Through `<SCRATCH_DIR>`, Not Chat:** Store all bulky research reports, references,
   plans, captures, and judge verdicts on disk:
   ```text
   <SCRATCH_DIR>/
   ├── refs/              # Optional: verified reference PNGs & auditioned ref-*.mp3 clips (> 3 KB)
   ├── ref-findings.md    # Optional: visual/HUD/VFX/audio parity specifications from live refs
   ├── audit-*.md         # Parallel read-only codebase audits (exact file:line & test invariants)
   ├── plan.md            # 100% disjoint file ownership, verbatim contracts, guardrails & test plan
   ├── captures/          # Targeted Playwright diagnostic screenshots & telemetry dumps
   └── judge-*.md         # Independent Visual / Audio / Code judge reports (`PASS` / `NEEDS_FIX`)
   ```
   Every subagent reads inputs from disk, writes its outputs to disk, and replies with a **concise
   summary (≤ 25 lines)**.
3. **Subagent Invocation Discipline:**
   - Start every subagent prompt with: **`Do NOT spawn subagents.`**
   - Give every parallel sibling a distinct 2–5 word `Role` (e.g., `"Gameplay Codebase Auditor"`,
     `"Rendering & Audio Auditor"`, `"Shard 1 — Physics & World"`, `"Visual Parity Judge"`).
   - Launch all independent scouts, shards, judges, and fixers in parallel in the **same turn**,
     then wait reactively for completion—never poll.
4. **Live Checklist:** Update the checklist at Phase 1 start and at every phase transition:
   1. `Research references and audit codebase`
   2. `Plan disjoint shards and contracts`
   3. `Implement disjoint shards in parallel`
   4. `Verify, judge, and fix until PASS`
5. **Never Self-Grade:** Phase 4 Judges MUST be fresh, read-only subagents that did **not** write
   the implementation they are evaluating.
6. **Respect Partial-Run Requests:** Run all 4 phases end-to-end by default. If the user asks to
   review the plan before editing, pause cleanly after Phase 2 and link `<SCRATCH_DIR>/plan.md`.

7. **Parity Needs Blind & Measured Gates:**
   - When any item cites **visual parity** with an original game, read
     [visual-and-performance-gates.md](../game-reference-bible/references/visual-and-performance-gates.md)
     and run its **blind look gate** and **measured performance gate** every round. The Visual
     Judge's verdict cannot override either one.
   - When any item cites **audio / SFX / music parity** with an original game (or overhauls game
     SFX), read [audio-quality-gate.md](../game-reference-bible/references/audio-quality-gate.md)
     and run its **objective forensic audit** (`blind_audio_pairs.py audit`) and **blind audio
     gate** (`blind_audio_pairs.py build/score` with a separate fresh Blind Audio Judge reading
     `<= 3` pairs per turn) every round. The regular Independent Audio Judge's verdict cannot
     override either one.

## Setup Before Phase 1

1. Identify `<TARGET_SCOPE>` and `<RUNTIME>`:
   - **2D Game (`2D Excalibur`)**: `src/games/<game-id>/` (asset skills: `2d-game-assets`,
     `game-audio-assets`).
   - **3D Game (`3D Babylon.js`)**: `src/games/<game-id>/` (asset skills: `3d-game-assets`,
     `game-audio-assets`).
   - **Shared / Launcher (`Shared / Launcher`)**: `src/shared/` and/or `src/launcher/`.
2. Resolve `<SCRATCH_DIR>` to an absolute path (using a short lowercase `<slug>` such as
   `<game-id>-polish`), create it, and normalize the user's feedback into a numbered `<FEEDBACK_LIST>`
   so every item is tracked from Phase 1 through Phase 4.

## 4-Phase Parallel Polish Loop Overview

```text
Phase 1 — Parallel Discovery (Read-Only, All Parallel)
  ├── [Conditional] Live Reference & Audio Scout ──► refs/*.{png,mp3} + ref-findings.md
  ├── Codebase Auditor A (Gameplay / Sim / World) ──► audit-gameplay.md
  └── Codebase Auditor B (Render / UI / Audio)    ──► audit-render-audio.md

Phase 2 — Disjoint Sharding Planner
  └── Parallel Execution Planner ──► plan.md (100% disjoint file ownership + verbatim TS contracts)

Phase 3 — Parallel Disjoint Implementation
  ├── Wave 3A (Parallel): Contract-owning shards, independent asset/audio/docs shards
  └── Wave 3B (Parallel, optional): Shards consuming Wave 3A frozen contracts
      (Or launch ALL disjoint shards simultaneously when cross-shard contracts are frozen verbatim)

Phase 4 — Verifier, Independent Judge Panel & Iterative Fix Loop
  ├── Verifier & Diagnostic Capturer ──► yarn format + yarn verify + yarn test:e2e + captures/*.png
  └── Independent Fresh Judges (Parallel, Read-Only):
        ├── Visual / Parity Judge    ──► judge-visual.md  (VERDICT: PASS | NEEDS_FIX)
        ├── Audio Judge (if audio)   ──► judge-audio.md   (VERDICT: PASS | NEEDS_FIX)
        └── Code / Perf / Mem Judge  ──► judge-code.md    (VERDICT: PASS | NEEDS_FIX)
            │
            ├── If ANY judge emits NEEDS_FIX (any P0/P1) or verify/E2E fails:
            │     Disjoint Parallel Fix Subagents ──► Re-Verify & Re-Judge (up to 3 rounds)
            └── If ALL judges emit PASS (0 P0/P1) AND yarn verify:all exits 0 ──► Done!
```

## Phase-by-Phase Execution Playbook

Load prompt templates from [references/prompts.md](./references/prompts.md) right before launching
each phase.

### Phase 1 — Parallel Discovery (Read-Only)

Launch all needed researchers in **one parallel turn**:

- **Live Reference & Audio Scout (Conditional):** Spawn whenever any item references parity with an
  original/inspiration game, VFX look-and-feel, HUD/prompt styling, or SFX/music feel.
  - Captures verified high-resolution PNG screenshots and/or short clean `.mp3` clips (`> 3 KB`,
    real decoded audio—never silent/HTML stubs) from public sources without ever bypassing CAPTCHAs
    or anti-bot gates.
  - Visually inspects every screenshot and audibly auditions every `.mp3` via `<READ_TOOL>` (plus
    optional spectral/loudness metrics via `ffmpeg`), writing concrete hex palettes, layout specs,
    and acoustic profiles to `<SCRATCH_DIR>/ref-findings.md`.
- **Codebase Auditors (1–3 Parallel Read-Only Scouts):** Split cleanly by domain—typically
  **Gameplay / Physics / World / Collisions** (`audit-gameplay.md`) and **Rendering / VFX / UI /
  Audio / Assets** (`audit-render-audio.md`)—so every exact `file:line`, `src/shared/input.ts`
  binding, existing `*.test.ts` invariant, and `e2e/*.spec.ts` dependency is mapped before planning.

### Phase 2 — Disjoint Sharding Planner

Spawn one **Disjoint Sharding Planner** to synthesize all Phase 1 files into `<SCRATCH_DIR>/plan.md`:

- **Requirement → Shard Coverage Matrix:** Every user item mapped to one or more explicit shards.
- **100% Disjoint File Ownership Table:** Every writable file belongs to **exactly ONE shard**—no
  two parallel shards ever edit the same file.
- **Verbatim Frozen Shared TypeScript Contracts:** Exact interfaces, union literals, method
  signatures, and asset IDs shared across shards so consumers can build without drift.
- **Asset Pipeline Directives:** Explicitly cites `.agents/skills/2d-game-assets/SKILL.md`,
  `.agents/skills/3d-game-assets/SKILL.md`, or `.agents/skills/game-audio-assets/SKILL.md` for any
  shard creating or editing raster sprites, 3D `.glb` models, or `.mp3` audio clips.
- **Guardrails & Test Inventory:** Lists 2D/3D performance budgets, disposal/warmup hooks, affected
  unit/E2E tests, and exact diagnostic screenshots/audio clips for Phase 4 Judges.

### Phase 3 — Parallel Disjoint Implementation

Launch all disjoint implementer shards in parallel (or **Wave 3A** contract owners → **Wave 3B**
contract consumers for zero-race local `tsc --noEmit`):

- Each shard edits **ONLY** its owned files from `plan.md`.
- Shards touching 2D sprites, 3D models, or audio follow the corresponding repo skill, compile with
  `yarn assets:build` / `yarn assets3d:build` / `yarn audio:generate` + `yarn audio:build`, and
  inspect `.preview/*.contact.png` or audition compiled `.mp3` clips side-by-side against `refs/`
  via `<READ_TOOL>`.
- Each shard writes/updates colocated `*.test.ts` tests and runs targeted `vitest`, `eslint`, and
  `prettier` on its owned files before reporting back.

### Phase 4 — Verifier, Independent Judge Panel & Iterative Fix Loop

1. **Verifier & Diagnostic Capturer:**
   - Runs `yarn format` and full `yarn verify` (`assets:check`, `assets3d:check`, `audio:check`,
     `format:check`, `tsc --noEmit`, `lint`, `lint:unused`, `test:coverage`, `vite build`).
   - Updates intentional Playwright golden baselines (`yarn test:e2e:update` only when visuals
     intentionally changed), captures targeted diagnostic screenshots (and 3D draw-call/light stats
     or 2D pool/canvas stats where relevant) into `<SCRATCH_DIR>/captures/`, and runs a clean
     non-update `yarn test:e2e`.
2. **Independent Judge Panel (Parallel, Read-Only):** Spawn every applicable judge in one turn:
   - **Visual / Parity Judge** (whenever visuals, VFX, 2D/3D models, camera, or HUD changed):
     Inspects all captures and updated E2E goldens side-by-side against `refs/` via `<READ_TOOL>`,
     checking 10-foot Xbox TV legibility, alignment, silhouettes, KBM + Xbox glyphs, and 3D light /
     draw-call budgets or 2D HiDPI crispness.
   - **Audio Judge** (whenever audio assets or Web Audio routing changed): Listens to new/updated
     `.mp3` clips (and freshly stitched rapid-fire bursts) in small batches (`<= 3–4` per turn)
     **BEFORE** reading plans or audits, runs `blind_audio_pairs.py audit`, and verifies transient
     punch, `8–20 kHz` clarity, genre tone, zero cross-weapon WAV cloning, seamless loops,
     `priorityIds` preloading, and `audio:check` parity.
   - For audio parity / SFX overhaul work, the coordinator also runs the **blind audio gate** with
     a **separate** fresh Blind Audio Judge (from `audio-quality-gate.md`, seeing ONLY anonymous
     `pair-N.mp3` A/B files in batches of `<= 3` per turn—never merge it with the regular
     Independent Audio Judge above). A failed forensic audit (non-zero exit, including
     a missing recording of the running game) is a P0. A blind verdict other than `TARGET MET`, or no
     judge that can hear, means audio is reported as **not done / not verified by ear**.
   - **Code / Perf / Memory Judge** (for non-trivial simulation, rendering, or lifecycle changes):
     Audits `git diff` for hot-loop allocations, disposal leaks, `src/shared/input.ts` compliance,
     `maxSimultaneousLights` / pooling rules, and shared `AudioContext` hygiene.
   - Each judge writes `<SCRATCH_DIR>/judge-<domain>.md` classifying findings as **P0 (Blocker)**,
     **P1 (Major)**, or **P2 (Minor/Nit)** and ending with **`VERDICT: PASS`** (0 P0/P1) or
     **`VERDICT: NEEDS_FIX`** (1+ P0/P1, each mapped to an exact file).
   - For visual parity work, the coordinator also runs the **blind look gate** with a **separate**
     fresh Blind Visual Judge (from `visual-and-performance-gates.md`, seeing ONLY anonymous
     `pair-N.png` files—never merge it with the Independent Visual / Parity Judge above), and the
     Verifier runs the **performance gate**. A failed performance gate is a P0.
3. **Iterative Fix Loop:**
   - If ANY judge emits `VERDICT: NEEDS_FIX` or any check fails, group all P0/P1 items into
     **disjoint file-ownership fix shards**, launch them in parallel, re-run the Verifier (including
     fresh captures + full `yarn verify` + non-update `yarn test:e2e`), and re-run only the failing
     judge(s) until **every judge emits `VERDICT: PASS`** and **`yarn verify:all` exits 0**.
   - Cap automated fix loops at **3 rounds**; if a subjective or ambiguous tradeoff still blocks
     after round 3, pause and present the remaining options cleanly to the user. For parity work,
     report **CEILING REACHED** or **NOT MET** with the real scores; running out of rounds is not a
     pass.

## Phase Gate Checklist

Verify every gate before advancing:

1. **After Phase 1:** All requested `audit-*.md` files (and `ref-findings.md` + verified `refs/`
   files when parity/visuals/audio are in scope) exist on disk with exact `file:line` references.
2. **After Phase 2:** `plan.md` covers 100% of user items, has **zero overlapping writable files**
   across parallel shards, freezes all cross-shard TypeScript signatures verbatim, and lists exact
   Phase 4 captures/auditions.
3. **After Phase 3:** Every shard stayed strictly inside its owned files, added/updated unit tests,
   and passed targeted `vitest` + `eslint` + asset checks.
4. **After Phase 4:** Every active independent judge emitted **`VERDICT: PASS`** with **0 P0/P1
   defects** (or, for visual/audio parity work stopping at **CEILING REACHED**, remaining
   ceiling-evidenced P1s are documented per `visual-and-performance-gates.md` /
   `audio-quality-gate.md` and the run is reported as **CEILING REACHED**, never PASS/TARGET MET),
   all modified screenshots/audio clips were independently inspected via `<READ_TOOL>`, and
   **`yarn verify:all` exited 0** (including non-update `yarn test:e2e`). For visual parity work,
   the performance gate passed on measured numbers and the blind look score is reported; for audio
   parity work, the forensic audio audit passed and the blind audio score is reported.

## Final Handoff to User

Mark all 4 checklist steps done, then report concisely:

- Every user feedback item mapped to its concrete fix and key modified files.
- Independent Judge verdicts (`Visual`, `Audio`, `Code/Perf/Memory`) and any P0/P1 issues caught
  and fixed during Phase 4 loops.
- Final `yarn verify:all` results (asset checks, unit tests + coverage, build, and Playwright E2E
  parity).
