---
name: codebase-audit-pipeline
description: >-
  Coordinator-driven parallel subagent pipeline for codebase correctness, 60 FPS performance, and
  Xbox UWP WebView2 memory/VRAM audits across all games, a single game, global launcher/shared
  shell/UWP host, or asset pipelines. Produces prioritized per-area review reports (P0-P3) and
  optionally fans out disjoint parallel fixers plus full verification.
---

# Codebase Audit Pipeline (Correctness, Performance & Memory)

This skill turns the main agent into a **lightweight coordinator** that runs rigorous,
Xbox-WebView2-aware **correctness, 60 FPS performance, and memory/VRAM audits** using parallel
read-only subagents, produces clean per-area review documents (`P0` → `P3`), and—when requested—
executes a parallel disjoint fix fan-out followed by full verification.

## When to Activate

- **Activate automatically** whenever the user asks to:
  - Audit or review the codebase, all games, a specific game, the launcher/shared runtime, UWP host,
    or asset pipelines for **code correctness, performance, memory leaks, VRAM/GPU usage, or Xbox
    optimization** (e.g., `"run a codebase audit"`, `"audit <game>"`, `"audit all games"`, `"review
<game> for correctness and performance"`, `"check for memory leaks"`), OR
  - Run an `"audit and fix"` / `"audit and optimize"` pass, OR
  - Follow up on a completed audit report with `"fix them all"` / `"fix P0 and P1"`.
- **Skip this skill** for feature requests, multi-item gameplay/visual polish batches (use
  `parallel-polish-loop`), or building a new game from scratch (use `game-recreation-pipeline`).

## Operating Modes (Default vs. Auto-Fix)

1. **Report-First Mode (Default):** When the user asks for an audit/review without explicitly asking
   to apply fixes immediately:
   - Run **Phase 1 (Parallel Read-Only Audits)** only.
   - Deliver **one separate review document per audited area** (so no single file is overwhelming)
     plus a concise summary table in chat (`P0`/`P1`/`P2`/`P3` counts, clickable links, and
     highest-leverage starting decisions).
   - Stop cleanly and let the user choose which areas or priority tiers to fix.
2. **Audit-and-Fix Mode:** When the user explicitly asks to `"audit and fix"`, `"audit and
optimize"`, `"review and fix"`, or replies `"fix them all"` / `"fix P0 and P1"` after Phase 1:
   - Run **Phase 1** (if not already done) → **Phase 2 (Parallel Disjoint Fix Fan-Out)** →
     **Phase 3 (Final Verification & Visual Re-Inspection)**.

## Agent Compatibility (Antigravity, Claude Code & Codex)

This skill works identically across agents. Substitute these placeholders into every template from
[references/prompts.md](./references/prompts.md):

| Placeholder / step | Antigravity                                            | Claude Code                                             | Codex                                                  |
| ------------------ | ------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------ |
| Spawn a subagent   | `invoke_subagent` with `TypeName` + `Role`             | `Agent` with `subagent_type` + `description` (the role) | `spawn_agent`                                          |
| `<AGENT_TYPE>`     | `self` (not the offline, read-only `research` type)    | `general-purpose` (not `fork`, `Explore`, or `Plan`)    | `default` (worker role)                                |
| `<READ_TOOL>`      | `read_file`                                            | `Read` _(cannot hear audio)_                            | `read_file` _(cannot hear audio)_                      |
| Live checklist     | `update_steps`                                         | `TaskCreate`/`TaskUpdate` or `TodoWrite`, if available  | `update_plan`, if available                            |
| `<AUDIT_DIR>`      | `<REPO_ROOT>/.cache/codebase-audits/<slug>-<YYYYMMDD>` | `<REPO_ROOT>/.cache/codebase-audits/<slug>-<YYYYMMDD>`  | `<REPO_ROOT>/.cache/codebase-audits/<slug>-<YYYYMMDD>` |

**Shared persistence, Claude Code, Codex & Local-Toolchain notes:**

- Storing reports in `<REPO_ROOT>/.cache/codebase-audits/<slug>-<YYYYMMDD>` keeps them gitignored,
  skipped by Prettier/ESLint, clickable in editors/T3 Code, and reusable if fixes happen in a later
  turn or thread.
- **Claude Code:** Launch parallel subagents as multiple `Agent` calls in **one message** with
  `run_in_background: false`, leaving `model` unset and avoiding `isolation: "worktree"` so disjoint
  fix shards write into the same working tree. Append to every prompt that runs `yarn verify`,
  `yarn test:e2e`, `yarn verify:all`, or `yarn perf:gate`: _"Set the Bash `timeout` to `600000`; the
  2-minute default can kill these commands mid-run."_
- **Codex & Claude Code audio limitation:** Neither can hear `.mp3`/`.wav` audio directly; rely on
  `blind_audio_pairs.py audit` / `yarn audio:check` telemetry and report ear-only checks as
  `NOT VERIFIED BY EAR`.
- **Missing-Local-Toolchain Escape Hatch:** If optional local tools (`blender`, `ffmpeg`, TangoFlux,
  ACE-Step MLX) are unavailable, flag asset rebuilds that require them instead of failing silently
  or fabricating outputs, and keep pure-Node checks (`yarn assets*:check`, `yarn audio:check`)
  green.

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
- Send a strictly **read-only** review prompt (see `references/prompts.md`) referencing
  `<AUDIT_DIR>/audit-*.md` and any Phase 2 `git diff`.
- **No Silent Fallback:** If `claudeAgent` / `claude-opus-5-6` is unavailable, report that clearly
  to the user—**never** silently switch models or substitute another reviewer.
- **Audio Honesty:** Opus cannot hear audio directly; supply `blind_audio_pairs.py audit` telemetry
  and recorded runtime `.wav`/`.mp3` metrics, and accept `VERDICT: NOT VERIFIED BY EAR` for
  ear-only audio judgment.

## Coordinator Rules (Non-Negotiable)

1. **Coordinate, Do Not Audit or Patch Directly:** Keep the main thread clean for scope discovery,
   checklist tracking, dispatching parallel subagents, and synthesizing the master summary table.
   Never manually read every game file or write fix code in the main thread.
2. **One Document Per Area:** Always write separate priority-ordered Markdown reports under
   `<AUDIT_DIR>/audit-<area>.md` (`P0` → `P3`) rather than one giant monolithic dump.
   ```text
   <AUDIT_DIR>/
   ├── audit-global-launcher-and-shared.md   # Launcher, runtimeShell, input, babylonHost, UWP host, Vite build
   ├── audit-asset-pipelines.md              # 2D/3D/audio CLI scripts, loaders, compiled asset budgets
   └── audit-<game-id>.md                    # One independent report per audited game
   ```
   Every subagent writes its report to disk and returns a **concise summary (≤ 25 lines)** with
   exact `P0`/`P1`/`P2`/`P3` counts and top 3 highlights.
3. **Subagent Discipline:**
   - Start every subagent prompt with: **`Do NOT spawn subagents.`**
   - Give every parallel sibling a distinct 2–5 word `Role` (e.g., `"Audit — Global & UWP"`,
     `"Audit — Asset Pipelines"`, `"Audit — ark-survival"`).
   - Launch all independent auditors (and later, all independent fixers) in **one parallel turn**
     and wait reactively—never poll.
4. **Concurrent-Thread Isolation Rule (Critical):**
   - **T3 Code worktree-isolated threads** have their own isolated git checkout, so file edits and
     builds do not collide—still pass unique `PLAYWRIGHT_PORT`, `PLAYWRIGHT_OUT_DIR`,
     `PLAYWRIGHT_OUTPUT_DIR`, and `PLAYWRIGHT_REPORT_DIR` when running Playwright side-by-side with
     another thread.
   - **Shared-checkout threads:** Before Phase 2 or Phase 3 on a **single-game or scoped audit**,
     run `git status --short`. If unrelated games or files have in-progress edits from concurrent
     threads, **strictly scope** all edits, `yarn prettier --write <OWNED_FILES>`,
     `yarn eslint <OWNED_FILES>`, `yarn test src/games/<game-id>/`, and
     `npx playwright test e2e/<game-id>.spec.ts` to the audited scope—NEVER touch or run repo-wide
     `yarn format` on dirty files belonging to another thread!
5. **Live Checklist:** Update the checklist at Phase 1 start and every phase transition:
   - Report-First Mode:
     1. `Discover audit scope and areas`
     2. `Run parallel read-only area audits`
     3. `Synthesize prioritized audit index`
   - Audit-and-Fix Mode (append): 4. `Apply disjoint audit fixes in parallel` 5. `Verify build, tests, and E2E parity`

## Setup Before Phase 1

1. **Resolve `<AUDIT_SCOPE>` dynamically** (never hardcode the game list):
   - **Full-Repo Audit** (default for `"audit the codebase"` / `"audit all games"`):
     - Inspect `src/games/registry.ts` (or `ls src/games/`) to enumerate **every registered game**
       and its runtime (`2D Excalibur` vs `3D Babylon.js`).
     - Include two platform areas in addition to every game:
       1. `global-launcher-and-shared`: `src/main.ts`, `src/launcher/`, `src/shared/` (excluding
          `spriteAssets.ts`, `modelAssets.ts`, `soundAssets.ts`), `xbox-uwp/`, `vite.config.ts`.
       2. `asset-pipelines`: `scripts/assets/`, `scripts/assets3d/`, `scripts/audio/`,
          `src/shared/spriteAssets.ts`, `src/shared/modelAssets.ts`, `src/shared/soundAssets.ts`,
          and compiled asset manifests/sizes across `assets-src/` & `src/games/*/assets/`.
   - **Single-Game Audit** (`"audit <game>"`):
     - Target `src/games/<game-id>/`, `assets-src/<game-id>/`, and `e2e/<game-id>.spec.ts`.
     - Spawn **1 auditor** for small/medium games (`≤ 8` source files) or **2 parallel domain
       auditors** (Simulation/Gameplay/Input/Storage + Rendering/VFX/Assets/HUD/Audio) for large
       games (`> 8` source files), merging into `<AUDIT_DIR>/audit-<game-id>.md` if split.
   - **Subsystem Audit** (`"audit launcher"`, `"audit shared"`, `"audit uwp"`, `"audit pipelines"`):
     - Target only the requested area(s).
2. Create `<AUDIT_DIR>` (e.g., `<REPO_ROOT>/.cache/codebase-audits/full-20261227` or
   `<REPO_ROOT>/.cache/codebase-audits/<game-id>-20261227`).

## 3-Phase Audit Pipeline Overview

```text
Phase 1 — Parallel Read-Only Audits (100% Concurrent)
  ├── [If full/platform] Global Launcher, Shared Shell & UWP Auditor ──► audit-global-launcher-and-shared.md
  ├── [If full/platform] 2D/3D/Audio Asset Pipelines Auditor         ──► audit-asset-pipelines.md
  └── [Per game in scope] Game Auditor (<game-id>)                   ──► audit-<game-id>.md
        │
        ├── Report-First Mode (default): Present master table + clickable doc links → STOP for review
        └── Audit-and-Fix Mode (or user approves fixes):
              │
Phase 2 — Disjoint Parallel Fix Fan-Out
  ├── Wave 2A (if shared/pipeline files are being fixed):
  │     ├── Global Launcher / Shared / UWP Fixer
  │     └── 2D / 3D / Audio Asset Pipelines Fixer
  └── Wave 2B (All games in parallel, or non-overlapping Fix Packages within a single game):
        └── Fix Implementer per disjoint file group (strictly zero file overlap)
              │
Phase 3 — Final Verification & Visual Re-Inspection
  └── Final Verifier ──► format + yarn verify + yarn test:e2e (+ visual inspection if goldens shift)
```

## Phase-by-Phase Execution Playbook

Load prompt templates from [references/prompts.md](./references/prompts.md) right before dispatching
each phase.

### Phase 1 — Parallel Read-Only Audits

- Launch all area auditors in **one parallel turn** using the matching template in
  [references/prompts.md](./references/prompts.md):
  - **Game Auditor** (2D Excalibur or 3D Babylon.js)
  - **Global Launcher, Shared Runtime Shell & Xbox UWP Auditor**
  - **2D, 3D & Audio Asset Pipelines Auditor**
- Every auditor enforces the **Xbox UWP WebView2-First Rubric** (Correctness & Lifecycle Safety,
  60 FPS Frame Pacing, Memory/VRAM/Bundle Hygiene) and grades every finding:
  - **`P0` (Critical):** Crash, WebGL context loss / Xbox WebView2 OOM risk, softlock, broken core
    gameplay, severe VRAM/memory leak, or broken shared contract.
  - **`P1` (High):** Severe 60 FPS frame drop, GC hitch, lifecycle/disposal leak, dual-input bug,
    unbounded resource growth, or major bundle/draw-call/light-budget breach.
  - **`P2` (Medium):** Noticeable hot-loop allocations, redundant DOM/HUD churn, edge-case bugs,
    suboptimal batching, or non-critical lifecycle hygiene gaps.
  - **`P3` (Low):** Minor cleanup, small micro-optimizations, or non-blocking nits.
- Every report ends with a **Non-Overlapping Fix Package Breakdown** (disjoint file groups) so
  Phase 2 can execute immediately without an extra planning pass.

### Phase 2 — Parallel Disjoint Fix Fan-Out _(When Fixing)_

- Confirm which priority tiers are in scope (default: **all `P0`, `P1`, and `P2`**, plus quick `P3`
  wins inside already-modified files, unless the user narrows to e.g. `P0`/`P1` only).
- **Wave ordering:**
  - If fixes touch `src/shared/` or asset compiler scripts **and** games, run **Wave 2A**
    (Shared/Launcher/UWP + Asset Pipelines) first so updated shared APIs/assets are settled, then
    **Wave 2B** (all Games in parallel).
  - For a single-game audit, fan out the non-overlapping Fix Packages from `audit-<game-id>.md` in
    parallel (strictly zero overlapping files across sibling fixers).
- Each fixer implements clean root-cause fixes, adds targeted regression unit tests (`*.test.ts`),
  rebuilds compiled assets via `yarn assets:build` / `yarn assets3d:build` / `yarn audio:build` if
  asset sources changed, and passes scoped `vitest`, `eslint`, and `prettier --check`.

### Phase 3 — Final Verification & Visual Re-Inspection _(When Fixing)_

- Spawn the **Final Audit Verifier** subagent:
  - **Clean repo (no concurrent unrelated edits):** Run `yarn format`, `yarn verify`, and
    `yarn test:e2e`.
  - **Concurrent threads active (unrelated games dirty in `git status`):** Format/lint/test only the
    audited files and specs (`yarn prettier --write <FILES>`, `yarn eslint <FILES>`,
    `yarn typecheck`, `yarn test <SCOPED_TESTS>`, `npx playwright test e2e/<game-id>.spec.ts`), and
    explicitly report that repo-wide `yarn verify:all` was scoped due to concurrent work.
  - If a legitimate performance/rendering fix intentionally changes pixels (e.g., fixing broken
    lighting or unfreezing lit PBR materials), update only the affected spec snapshots, visually
    inspect EVERY changed screenshot via `<READ_TOOL>`, and re-run non-update Playwright tests.

## Final Handoff to User

- **After Report-First Phase 1:** Present a compact Markdown summary table (Area, clickable report
  path, `P0`/`P1`/`P2`/`P3`/Total counts) + Top 3–5 highest-leverage starting decisions, and ask
  which areas or priority tiers to fix.
- **After Audit-and-Fix (Phases 1–3):** Report findings resolved per area, key Xbox RAM/VRAM/FPS
  improvements, new regression tests added, clickable audit report links, and exact verification
  results.
