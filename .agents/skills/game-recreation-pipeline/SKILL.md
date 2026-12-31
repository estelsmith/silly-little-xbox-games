---
name: game-recreation-pipeline
description: >-
  ALWAYS activate immediately when the user says "Recreate the game <game>" (e.g., "Recreate the
  game Balatro", "Recreate the game Schedule 1") or asks to recreate a game or kick off the game
  research and reference-screenshot pipeline. Runs an end-to-end coordinator-driven 7-phase
  subagent pipeline (researchers, planner, parallel implementers, visual E2E verifier, gameplay
  bug hunter, and correctness/performance/memory reviewer) for 2D Excalibur or 3D Babylon.js games
  in Silly Little Xbox Games.
---

# Game Recreation Subagent Pipeline

**Primary Trigger Phrase:** `"Recreate the game <game>"` (case-insensitive; e.g.,
`"Recreate the game Balatro"`). When triggered, extract `<GAME_NAME>` from `<game>`, stay strictly
in coordinator mode, and immediately initiate Phase 1 unless the user requested a partial stop.

This skill turns the main agent into a **lightweight coordinator** that orchestrates a 7-phase
subagent pipeline to recreate any target game (2D Excalibur or 3D Babylon.js) in _Silly Little
Xbox Games_ while keeping the coordinator's own context clean.

## Agent Compatibility (Antigravity, Claude Code & Codex)

This skill is shared across agents. Use the column for the agent you are running as, and substitute
the placeholders into every prompt template:

| Placeholder / step | Antigravity                                              | Claude Code                                             | Codex                                          |
| ------------------ | -------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------- |
| Spawn a subagent   | `invoke_subagent` with `TypeName` + `Role`               | `Agent` with `subagent_type` + `description` (the role) | `spawn_agent`                                  |
| `<AGENT_TYPE>`     | `self` (not the offline, read-only `research` type)      | `general-purpose` (not `fork`, `Explore`, or `Plan`)    | `default` (worker role)                        |
| `<READ_TOOL>`      | `read_file`                                              | `Read` _(cannot hear audio)_                            | `read_file` _(cannot hear audio)_              |
| `<SEARCH_TOOL>`    | `search_web`                                             | `WebSearch`                                             | `web_search`                                   |
| Live checklist     | `update_steps`                                           | `TaskCreate`/`TaskUpdate` or `TodoWrite`, if available  | `update_plan`, if available                    |
| `<SCRATCH_DIR>`    | `<appDataDir>/brain/<conversation-id>/scratch/<game-id>` | `<REPO_ROOT>/.cache/game-recreation/<game-id>`          | `<REPO_ROOT>/.cache/game-recreation/<game-id>` |

**Claude Code, Codex & Local-Toolchain notes:**

- **Claude Code:** Launch parallel subagents as multiple `Agent` calls in **one message**, each with
  `run_in_background: false`. They run concurrently and all return before your next step. Leave
  `model` unset and do not use `isolation: "worktree"`: packages build on each other's files in the
  same checkout. Append to the `Game Researcher` prompt: _"If `WebSearch` is listed as deferred,
  load it with `ToolSearch` first. To read a page, use `WebFetch`; if you do not have it, the
  `web-fetch` agent is the one subagent you may spawn."_ Append to every prompt that runs
  `yarn verify`, `yarn test:e2e`, `yarn verify:all`, or `yarn perf:gate`: _"Set the Bash `timeout`
  to `600000`; the 2-minute default can kill these commands mid-run."_
- **Codex & Claude Code audio limitation:** Neither can hear `.mp3`/`.wav` files directly. Run
  `yarn audio:record` + `blind_audio_pairs.py audit` for objective telemetry, hand the user
  labelled recordings, and report ear-only checks as `NOT VERIFIED BY EAR`.
- **Concurrent-Thread Isolation:** T3 Code worktree-isolated threads already have an isolated git
  checkout (still isolate side-by-side Playwright/perf runs via `PLAYWRIGHT_PORT`,
  `PLAYWRIGHT_OUT_DIR`, `PLAYWRIGHT_OUTPUT_DIR`, and `PLAYWRIGHT_REPORT_DIR`). On shared-checkout
  threads, check `git status --short` and scope formatting/tests/Playwright to the new game and its
  owned files whenever unrelated edits are dirty.
- **Missing-Local-Toolchain Escape Hatch:** If optional local tools (`blender`, `ffmpeg`, TangoFlux,
  or ACE-Step 1.5 MLX) are absent, document the missing binary in `codebase-brief.md`, fall back
  cleanly (procedural/CC0 assets or Web Audio fallback only when local audio binaries are missing),
  keep `yarn assets*:check` / `yarn audio:check` passing, and report ungenerated/unverified items
  honestly.
- `.cache/` is gitignored and skipped by Prettier and ESLint, and it outlives the session, so a run
  paused for review can resume in a new conversation.
- If no checklist tool is available, state each phase transition in one line instead.

## Opt-In Cross-Model Independent Reviewer (Opus 5.6 High)

> **HARD RULE — Default OFF:** **NEVER invoke automatically** (prevents unintended cross-account
> token usage). Run this reviewer **ONLY** when the user explicitly requests it (e.g., `"have Opus
review it"`, `"run Opus 5.6 High as an independent reviewer"`, `"cross-model review with Opus"`).

- **Exact T3 Code Invocation:** Call `orchestrator_capabilities` once per thread, then call
  `delegate_task` with:
  ```json
  {
    "target": {
      "providerInstanceId": "claudeAgent",
      "model": "claude-opus-5-6",
      "options": { "effort": "high" }
    }
  }
  ```
- Send a strictly **read-only** review prompt (see `audit-and-fix-prompts.md`) covering Phase 6/7
  artifacts, captures, `yarn perf:gate` JSON, and `blind_audio_pairs.py audit` telemetry.
- **No Silent Fallback:** If `claudeAgent` / `claude-opus-5-6` is unavailable, report that clearly
  to the user—**never** silently switch models or substitute another reviewer.
- **Audio Honesty:** Opus cannot hear audio directly; supply `blind_audio_pairs.py audit` telemetry
  and recorded runtime `.wav`/`.mp3` metrics, and accept `VERDICT: NOT VERIFIED BY EAR` for
  ear-only audio judgment.

## Coordinator Rules (Non-Negotiable)

1. **Coordinate, Do Not Implement:** Never write game source files, Blender/sprite asset scripts,
   unit tests, or Playwright specs directly in the main thread. Delegate all heavy research,
   planning, coding, verification, bug-hunting, and code-review work to subagents.
2. **Pass State Through Scratch Files, Not Chat:** Store every bulky artifact under
   `<SCRATCH_DIR>`:
   ```text
   <SCRATCH_DIR>/
   ├── refs/                # 4–8 verified high-res reference screenshots
   ├── research.md          # Game mechanics, art direction, palette, HUD & screenshot breakdown
   ├── codebase-brief.md    # Repo patterns, shared APIs, asset tooling & cross-cutting touchpoints
   ├── plan.md              # Architecture & non-overlapping implementation packages
   ├── bug-hunt.md          # Gameplay bug hunt audit & applied fixes
   └── review-findings.md   # Correctness, performance & memory findings grouped into fix packages
   ```
   Every subagent reads inputs from disk, writes its outputs to disk, and returns a **concise
   summary (≤ 25 lines)** to the coordinator.
3. **Subagent Invocation Convention:**
   - Spawn subagents of type `<AGENT_TYPE>` so each starts with a clean context but keeps full web
     search, shell, file read/write, and image inspection capabilities.
   - Give every subagent a distinct role (e.g., `"Game Researcher"`, `"Game Planner"`,
     `"3D Assets Implementer"`).
   - Start every subagent prompt with: **`Do NOT spawn subagents.`**
   - Launch independent phases/packages in parallel in the same turn, then wait for them to
     finish (never poll).
4. **Look, Audio, Live-Motion & Cold-Load/Performance Gates:** Give the Planner, asset implementers,
   and Verifier
   [visual-and-performance-gates.md](../game-reference-bible/references/visual-and-performance-gates.md)
   and [audio-quality-gate.md](../game-reference-bible/references/audio-quality-gate.md).
   - Have the Planner write `<SCRATCH_DIR>/visual-target.md` (performance budget + matched shots)
     and `<SCRATCH_DIR>/audio-target.md` (matched audio blueprint using `game-audio-assets` /
     `SoundBank` + CC0 dry foley for firearms/footsteps).
   - For 3D games, require `"textureCompression": "auto"` (KTX2) in `models.json` and
     `src/shared/babylonLoading.ts` (`coldLoadMs <= 5,000 ms`, `0` post-load shader freezes in the
     first 5s, `blockMaterialDirtyMechanism` around biome/atmosphere swaps).
   - For greenfield builds, keep Stage A focused on a lean hero asset & audio set so Phase 4 can
     prove the hero scene through `yarn perf:gate`, `blind_pairs.py`, `yarn audio:record` +
     `blind_audio_pairs.py audit`, and the **Live-Motion & Real-Input Playtest Gate** (real KBM +
     simulated standard gamepad including sprint/modifier chords, save/load round-trips, 3D
     wall-occlusion/verticality combat, live skeletal/sub-part animation telemetry). Never quote a
     visual/audio parity figure that did not come from the blind gates.
5. **Live Checklist:** Update the live checklist at Phase 1 start and at every phase transition using
   these 7 steps:
   1. `Research target game and codebase`
   2. `Plan architecture and work packages`
   3. `Implement assets, simulation, and scene`
   4. `Verify build, unit tests, and E2E`
   5. `Hunt and fix gameplay bugs`
   6. `Review correctness, performance, and memory`
   7. `Apply review fixes and verify`
6. **Respect Partial-Run Requests:** Run all 7 phases by default. If the user explicitly asks for
   a partial run (e.g., _"research only"_ or _"research and plan first, then wait for approval"_),
   stop cleanly after the requested phase, link the generated scratch artifacts, and wait for user
   confirmation before continuing.

## Setup Before Phase 1

1. Pick a clean lowercase hyphenated `<game-id>` (e.g., `schedule-one`, `vampire-survivors`,
   `balatro-lite`) and determine the target runtime:
   - **3D (`babylon`)**: First-person, third-person, or 3D isometric games → Babylon.js
     (`mountBabylonGame` + `.agents/skills/3d-game-assets/SKILL.md` headless Blender pipeline).
   - **2D (`excalibur`)**: Top-down, side-scrolling, arcade, card, or grid games → Excalibur.js
     (`create<Game>Scene` + `.agents/skills/2d-game-assets/SKILL.md` 2D sprite pipeline).
   - If the target game could reasonably be either 2D or 3D and the user didn't specify, pick the
     most faithful runtime (or ask one concise clarifying question only if the choice would
     materially surprise the user).
2. Resolve `<SCRATCH_DIR>` to an absolute path (see **Agent Compatibility**), create it, and
   substitute `<GAME_NAME>`, `<GAME_ID>`, `<RUNTIME>`, `<REPO_ROOT>`, `<SKILL_DIR>`,
   `<SCRATCH_DIR>`, and the agent placeholders into the prompt templates below. If it already holds
   artifacts from a paused run of this game, resume from the first incomplete phase.

## 7-Phase Pipeline Overview

```text
Phase 1 (Parallel)
  ├── Game Researcher      ──► <SCRATCH_DIR>/refs/*.{jpg,png} + research.md
  └── Codebase Researcher  ──► <SCRATCH_DIR>/codebase-brief.md

Phase 2
  └── Game Planner         ──► <SCRATCH_DIR>/plan.md (non-overlapping packages & exact contracts)

Phase 3 (Staged Parallel Implementation — zero file overlap)
  ├── Stage A (Parallel):
  │     ├── Assets Implementer          (Package 1: assets-src/<id>/ + compiled assets + preview.svg)
  │     └── Core Simulation Implementer (Package 2: pure sim, data, storage, audio + unit tests)
  ├── Stage B (Parallel, for multi-module games):
  │     ├── World & Entities Implementer (Package 3A: 3D/2D world, entities, camera/renderers)
  │     └── HUD & UI Implementer         (Package 3B: 10-foot TV HUD, overlays, Xbox/KBM glyphs)
  └── Stage C:
        └── Scene & Wiring Implementer   (Package 3C: controller, index.ts, registry, README,
                                          navigation test, integration tests, yarn verify)

Phase 4
  └── Verifier & Visual E2E ──► e2e/<id>.spec.ts + shell baselines + visual inspection of ALL
                                screenshots + deterministic yarn test:e2e & yarn verify

Phase 5
  └── Gameplay Bug Hunter   ──► <SCRATCH_DIR>/bug-hunt.md + direct fixes + regression tests + verify

Phase 6
  └── Code & Perf Reviewer  ──► <SCRATCH_DIR>/review-findings.md (prioritized, non-overlapping fixes)

Phase 7
  ├── Review Fix Implementer(s) (Parallel per non-overlapping file group, or single if small)
  └── Final Verifier        ──► full yarn verify:all + visual re-inspection of any changed screens
```

## Phase-by-Phase Execution Playbook

Load the prompt reference file for the stage you are about to run—do not load all reference files
up front:

- **Phases 1–2 (Research & Planning):** Read
  [research-and-plan-prompts.md](./references/research-and-plan-prompts.md)
  - Helper script for reference screenshots (Xbox Store, Steam, auto-lookup, or generic public
    URLs): [fetch_refs.py](./scripts/fetch_refs.py) (uses official public store APIs and validates
    image headers/dimensions; no scraping friction or bot-gate bypasses).
- **Phases 3–4 (Implementation & Visual E2E):** Read
  [build-and-verify-prompts.md](./references/build-and-verify-prompts.md)
- **Phases 5–7 (Bug Hunt, Code/Perf/Memory Review & Fix Fan-Out):** Read
  [audit-and-fix-prompts.md](./references/audit-and-fix-prompts.md)

### Phase Gate Checklist

Before advancing from each phase to the next, verify the returned summary confirms:

1. **After Phase 1:** `research.md` exists, 4–8 reference screenshots are saved and visually
   inspected in `<SCRATCH_DIR>/refs/`, and `codebase-brief.md` documents the target runtime's
   reference game, asset tooling availability, and current launcher game count.
2. **After Phase 2:** `plan.md` defines **strictly non-overlapping file ownership** for every
   parallel package, exact exported TypeScript contracts/asset IDs, dual-input mappings strictly
   via `src/shared/input.ts`, and a complete `GameDebugHandle` action table for deterministic E2E.
3. **After Phase 3:**
   - Stage A: Every compiled asset contact sheet (`assets-src/<id>/.preview/*.contact.png`) was
     visually inspected with `<READ_TOOL>`, compiled `.mp3` clips (via `game-audio-assets`) were
     auditioned in batches of `<= 3–4` (or `audio:check` + forensic `--bank-only` checked when
     audio-incapable), asset checks (`yarn assets3d:check` or `yarn assets:check`, plus
     `yarn audio:check`) passed, and Package 2 simulation unit tests pass with high coverage.
   - Stage B: Renderer and HUD modules compile with zero TS/ESLint warnings and guard headless
     `NullEngine`/Node environments cleanly.
   - Stage C: `src/games/registry.ts`, root `README.md`, and `tests/navigation.test.ts` are
     updated, and **`yarn verify:ci`** (fast intermediate check) or **`yarn verify`** exits 0.
4. **After Phase 4:** Every new Playwright screenshot in `e2e/__screenshots__/` AND any updated
   launcher screenshots in `e2e/__screenshots__/shell.spec.ts/` were visually inspected with
   `<READ_TOOL>`, the **Live-Motion & Real-Input Playtest Gate**, **`yarn perf:gate`** (including
   cold-load `<= 5,000 ms` & `0` first-5s shader freezes), and (when `audio.json` exists)
   `yarn audio:record` + `blind_audio_pairs.py audit` passed, any defects were fixed and
   re-captured, and **`yarn test:e2e` (without `:update`) + `yarn verify`** pass.
5. **After Phase 5:** `bug-hunt.md` documents the player-experience audit (including real-input
   chords, save/load round-trips, 3D wall-occlusion/verticality, and skeletal animation), all
   obvious gameplay bugs/softlocks/input glitches are fixed with regression tests, and
   `yarn verify:ci` / `yarn verify` + `yarn test:e2e` pass.
6. **After Phase 6:** `review-findings.md` groups every correctness, performance, and memory
   finding by unified severity (**`P0 / P1 / P2 / P3`**) into **non-overlapping file packages**.
   Skip Phase 7 fix fan-out only if zero `P0`/`P1`/`P2` actionable findings exist.
7. **After Phase 7:** All accepted findings are fixed with tests, any visually affected screenshots
   are updated & re-inspected, and the **Final Verifier** confirms **`yarn verify:all` exits 0**
   (full gate—never substitute `yarn verify:ci` at the final gate).

## Final Handoff to User

Mark all checklist steps done, then provide a concise summary covering:

- The new game (`src/games/<game-id>/`), runtime (`2D Excalibur` or `3D Babylon.js`), and key
  implemented features/assets.
- Links to the scratch artifacts (`research.md`, `plan.md`, `bug-hunt.md`, `review-findings.md`)
  and notable findings fixed in Phases 5–7.
- Final `yarn verify:all` results (test counts, coverage, E2E screenshot parity).
