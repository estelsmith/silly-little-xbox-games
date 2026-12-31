---
name: game-reference-bible
description: >-
  Reusable coordinator-driven pipeline to research any original game in parallel (gameplay,
  verified screenshots/visuals, auditioned audio/OST, plus optional codebase gap audit) and build a
  persistent Reference Bible & 4-pillar Parity Scorecard in .cache/reference-bibles/<game-id>/.
  Supports standalone Reference Bible creation or chaining directly into a 90%+ parity hill-climb
  and final correctness/performance/memory audit.
---

# Game Reference Bible & Parity Hill-Climb Pipeline

This skill codifies what **"build a reference bible for `<game>`"** means so you never have to
spell it out again. It turns the main agent into a **lightweight coordinator** that dispatches
parallel researchers to compile a persistent, evidence-backed **Reference Bible & Objective Parity
Scorecard** for any original game—and optionally chains directly into a **parallel parity
hill-climb** (`parallel-polish-loop`) and **final correctness/performance/memory audit**
(`codebase-audit-pipeline`).

## When to Activate

- **Activate automatically** whenever the user asks to:
  - Create or build a **Reference Bible** for any game (e.g., `"create a reference bible for
Teardown"`, `"build a reference bible against Ark"`, `"build a reference bible for Balatro"`),
    OR
  - **Update, expand, refresh, or re-score** an existing Reference Bible (e.g., `"update Teardown's
reference bible to add crane physics and rain visuals"`, `"add boss music to Schedule I's
reference bible"`, `"re-score Ark's reference bible"`, `"refresh the reference bible for
<game>"`), OR
  - **Hill-climb** a game to any target parity percentage—even without mentioning "reference bible"
    (e.g., `"hill climb Ark to 95% parity"`, `"hill-climb enter-the-gungeon to 90% parity"`,
    `"improve gameplay, sound, and graphical parity of <game>"`).
- **Distinction from sibling skills:**
  - Building a brand-new game from scratch in one pass → `game-recreation-pipeline`
  - Targeted user feedback / bug-fix batch without needing a Reference Bible or parity scorecard →
    `parallel-polish-loop`
  - Standalone code correctness / performance / memory audit → `codebase-audit-pipeline`

## Operating Modes (Automatic Detection)

1. **Mode A — New / Standalone Reference Bible (Default):** When the user asks to `"create/build a
reference bible for <game>"` without asking to immediately implement parity upgrades:
   - Run **Phase 1 (Parallel Original-Game Researchers + Optional Codebase Auditors)** →
     **Phase 2 (Reference Bible & Parity Scorecard Synthesizer)**.
   - Persist everything under `<REPO_ROOT>/.cache/reference-bibles/<game-id>/` so future threads can
     immediately reuse it without re-researching.
   - Present the Baseline Parity Scorecard (if `src/games/<game-id>/` exists) or Blueprint Summary
     (if greenfield) with clickable links to `reference-bible.md` and `refs/`, then **stop cleanly**.
2. **Mode B — Direct Parity Hill-Climb (Reusing Existing Bible or Building Fresh):** When the user
   asks to `"hill climb <game> to <TARGET_PARITY>% parity"` (default `90%`, or any target like
   `95%`) or improve gameplay, sound, and graphical parity against the original game:
   - **Stage 1 (Smart Bible Reuse vs. Full Build):** Check `<BIBLE_DIR>/reference-bible.md` and
     `<BIBLE_DIR>/refs/` first:
     - **Fast-Path Reuse (Bible + `refs/` already exist & user didn't ask to refresh):** Skip the 3
       original-game researchers! Run **only** the 2 parallel Codebase Gap Auditors
       (`audit-gameplay.md` + `audit-render-audio.md`) against the current `src/games/<game-id>/`
       codebase, and have the Synthesizer update the Baseline vs. `<TARGET_PARITY>` Scorecard in
       `<BIBLE_DIR>/reference-bible.md` (adding any deeper criteria needed if `<TARGET_PARITY>` is
       higher than the previous run, e.g. `90% → 95%`).
     - **Full Build (No bible exists yet, or user asks to refresh refs):** Run full Phases 1–2 to
       create `<BIBLE_DIR>/reference-bible.md` and `<BIBLE_DIR>/refs/`.
   - **Stage 2 (Iterative Parity Hill-Climb):** Read and follow
     `.agents/skills/parallel-polish-loop/SKILL.md`, feeding `<BIBLE_DIR>/reference-bible.md` and
     `<BIBLE_DIR>/refs/` as ground truth. Phase 4 Independent Judges score every rubric criterion
     (`0–100%`) against `reference-bible.md`, except that **Pillar 2 is capped by the blind look
     gate** and **Pillar 4 is capped by the blind audio gate**.
     **Read [references/visual-and-performance-gates.md](./references/visual-and-performance-gates.md)
     and [references/audio-quality-gate.md](./references/audio-quality-gate.md) first**: write
     `<BIBLE_DIR>/visual-target.md` and `<BIBLE_DIR>/audio-target.md`, and pass a hero visual slice
     and hero audio slice through their gates before mass-producing assets.
     - **Gate Cadence & De-Duplication:** Run the **Blind Look Gate** and **Blind Audio Gate** on
       the **Hero Slice + Final/Milestone rounds** (not on every minor intermediate fix iteration),
       and store per-round artifacts under `<BIBLE_DIR>/rounds/r<N>/`. Because Stage 3 runs a full
       `codebase-audit-pipeline` pass, avoid duplicating a full Code/Perf/Mem judge on every
       intermediate Stage 2 round (use a lightweight diff/guardrail check during intermediate
       rounds and let Stage 3 run the deep audit).
     - **Live-Motion & Cold-Load Gates:** Every 3D milestone/final round must pass the **Live-Motion
       & Real-Input Playtest Gate** (real KBM + simulated standard gamepad including sprint/modifier
       chords, save/load round-trips, 3D wall-occlusion/verticality combat checks, and skeletal
       animation / sub-part articulation telemetry for animated 3D models) and the **Cold-Load &
       Shader-Warmup Gate** (`src/shared/babylonLoading.ts`, `coldLoadMs <= 5,000 ms`, `0`
       post-load shader-compile freezes in the first 5s, `blockMaterialDirtyMechanism` around
       biome/atmosphere swaps, measured via `yarn perf:gate`).
     - **3D Blind Look Craft Ceiling:** Realistic AAA 3D titles typically plateau around
       **`55–65/100`** blind against UE5/Saber captures even with Hunyuan3D + KTX2 + CSM + ACES.
       Recognize craft ceilings early (after two genuinely different approaches fail to gain `>= 5`
       points) instead of burning 5–7 rounds.
       Iterate waves (max 3 rounds) until:
     - **Overall Weighted Parity ≥ `<TARGET_PARITY>`** (default **`90.0%`**, e.g. **`95.0%`** when
       requested),
     - **Every individual pillar ≥ `max(88.0%, <TARGET_PARITY> - 3.0%)`** (e.g., `≥ 88%` for a
       `90%` target, `≥ 92%` for a `95%` target),
     - **The performance, cold-load, and live-motion gates pass** on measured numbers (`yarn
perf:gate`, `coldLoadMs <= 5,000 ms`, `0` first-5s shader freezes — a hard gate: no visual
       gain excuses it),
     - **The objective audio forensic audit passes** (`0` clipping, `0` cross-group WAV cloning,
       `0` SFX dead-air lead-in `> 20 ms`, no unexplained muffled high-end),
     - **0 P0 / 0 P1 defects** across all active judges (unless stopping with **CEILING REACHED**,
       where ceiling-evidenced visual/audio P1s remain listed with evidence), and
     - Scoped / full verification + Playwright E2E pass cleanly.
     - If the visual or audio target is out of reach within budget or craft ceiling, stop with
       **CEILING REACHED** (or **NOT MET**) and the evidence required by the gate docs. Never
       inflate a visual or audio score to finish.
   - **Stage 3 (Final Correctness, Performance & Memory Audit):** Read and follow
     `.agents/skills/codebase-audit-pipeline/SKILL.md` in **Audit-and-Fix Mode** scoped strictly to
     `src/games/<game-id>/` so the upgraded game ships maximally optimized for Xbox UWP WebView2.
     If Stage 3 changes rendering or assets, re-run both gates; the final scores come from that build.
   - **Stage 4 (Automatic Interactive Screenshot Preview Gallery — Mandatory):** Immediately after
     Stage 3 verification passes, **always** present a swipeable screenshot preview gallery to the
     user automatically—never wait for the user to ask or offer "let me know if you want to see
     screenshots". Include all updated Playwright golden screenshots in
     `e2e/__screenshots__/<game-id>.spec.ts/`, key newly captured diagnostic screenshots in
     `<SCRATCH_DIR>/captures/` (deduplicated), `src/games/<game-id>/preview.svg` (if present), and
     — **whenever a visual look gate ran** — the final round's candidate reference-vs-ours pairs
     (`pairImage` paths from `blind_pairs.py score`, controls automatically excluded) under a
     `"Reference vs Ours"` filter tab placed first (captioned `Top: Original · Bottom: Ours · Blind
score: <X>/100`). For non-visual (e.g., audio-only or gameplay-only) runs where no visual look
     gate ran, omit `"Reference vs Ours"` cleanly instead of requiring `pairImage` files. Build
     `<BIBLE_DIR>/review-gallery.html` via
     `.agents/skills/game-reference-bible/scripts/build_gallery.py` and render it inline via
     `html_preview` → `html_render` (or embed Markdown images with absolute paths when
     `html_preview`/`html_render` are unavailable).
3. **Mode C — Update / Expand / Re-Score Existing Reference Bible:** When the user asks to add
   missing topics, capture more visual/audio refs, re-score after code edits, or refresh an existing
   bible in `<BIBLE_DIR>`:
   - **Targeted Update (`"update <game>'s reference bible to add <X>"`):** Dispatch **only** the
     applicable domain researcher(s) for the missing areas (e.g., Original Gameplay Researcher for
     missing mechanics, Original Visuals Researcher for additional screenshots/VFX/HUD specs,
     Original Audio Researcher for additional `.mp3` clips/SFX, plus Codebase Gap Auditor(s) if the
     new requirements change baseline gaps). Merge additions into existing `ref-*.md` / `refs/`
     without discarding valid existing material, then run the Synthesizer to update
     `reference-bible.md` and re-balance any edited pillar rubric so every pillar still sums to
     **exactly 100 points**.
   - **Scorecard Re-Score (`"re-score <game>'s reference bible"`):** Preserve `refs/` and
     `ref-*.md`; run only the 2 Codebase Gap Auditors + Synthesizer to update **Section 1 and
     Section 2 scorecard tables atomically** so executive totals and itemized rubrics stay in sync.
   - **Full Refresh (`"refresh the reference bible for <game>"`):** Re-run full Phases 1–2 cleanly.
   - Stop cleanly with clickable links and a concise summary of what was added/re-scored.

## What a Complete Reference Bible Contains

Every Reference Bible lives in `<BIBLE_DIR>` (`<REPO_ROOT>/.cache/reference-bibles/<game-id>/`),
which is gitignored, skipped by Prettier/ESLint, and **persists across threads**:

- **Bible Canonicalization & Round Hygiene:**
  - The `<game-id>` bible folder MUST match `src/games/<game-id>/`. If a game is renamed (e.g.,
    `ark-survival` → `primal-survival`), rename `<BIBLE_DIR>` and update internal paths cleanly.
  - Store per-round gate outputs, pairs, perf JSONs, and recordings under `<BIBLE_DIR>/rounds/r<N>/`
    so round history never collides or clutters the root bible folder.
  - Whenever re-scoring, update **Section 1 (Executive Scorecard)** and **Section 2 (100-pt
    Rubrics)** in `reference-bible.md` atomically.

```text
<REPO_ROOT>/.cache/reference-bibles/<game-id>/
├── refs/
│   ├── ref-*.{png,jpg}         # 6–12 verified high-res original-game screenshots (visually inspected)
│   └── ref-*.mp3               # 3–6 auditioned original-game audio/trailer clips (> 3 KB, real audio)
├── rounds/
│   └── r<N>/                   # Per-round captures, blind pairs/scores, perf JSON, runtime audio
├── ref-gameplay.md             # Core loop, mechanics, entities, progression, controls, edge cases
├── ref-visuals.md              # Screenshot gallery, exact hex palettes, lighting, silhouettes, VFX, HUD
├── ref-audio.md                # OST/composer style, SFX acoustic taxonomy, ambience, local AI blueprint
├── audit-gameplay.md           # [If src/games/<game-id>/ exists] Current sim/gameplay gap map (file:line)
├── audit-render-audio.md       # [If src/games/<game-id>/ exists] Current render/asset/HUD/audio gap map
├── visual-target.md            # [Mode B] Performance budget, matched shots & hero-slice results
├── audio-target.md             # [Mode B] Matched audio A/B pairs & hero-audio-slice results
├── reference-bible.md          # Unified Reference Bible, 4-Pillar Scorecard & 100-pt Judging Rubrics
└── review-gallery.html         # [Mode B] Auto-generated swipeable screenshot preview gallery for user review
```

## Agent Compatibility (Antigravity, Claude Code & Codex)

Substitute these placeholders into every template from [references/prompts.md](./references/prompts.md):

| Placeholder / step | Antigravity                                                                                                    | Claude Code                                                                                                    | Codex                                                                                                          |
| ------------------ | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Spawn a subagent   | `invoke_subagent` with `TypeName` + `Role`                                                                     | `Agent` with `subagent_type` + `description` (the role)                                                        | `spawn_agent`                                                                                                  |
| `<AGENT_TYPE>`     | `self` (not the offline, read-only `research` type)                                                            | `general-purpose` (not `fork`, `Explore`, or `Plan`)                                                           | `default` (worker role)                                                                                        |
| `<READ_TOOL>`      | `read_file`                                                                                                    | `Read` _(cannot hear audio)_                                                                                   | `read_file` _(cannot hear audio)_                                                                              |
| `<SEARCH_TOOL>`    | `search_web`                                                                                                   | `WebSearch`                                                                                                    | `web_search`                                                                                                   |
| Live checklist     | `update_steps`                                                                                                 | `TaskCreate`/`TaskUpdate` or `TodoWrite`, if available                                                         | `update_plan`, if available                                                                                    |
| `<BIBLE_DIR>`      | `<REPO_ROOT>/.cache/reference-bibles/<game-id>`                                                                | `<REPO_ROOT>/.cache/reference-bibles/<game-id>`                                                                | `<REPO_ROOT>/.cache/reference-bibles/<game-id>`                                                                |
| `<SCRATCH_DIR>`    | `<appDataDir>/brain/<conversation-id>/scratch/polish-<game-id>`                                                | `<REPO_ROOT>/.cache/polish-loop/<game-id>`                                                                     | `<REPO_ROOT>/.cache/polish-loop/<game-id>`                                                                     |
| Screenshot gallery | `build_gallery.py` → `html_preview` → `html_render` (T3 Code) or Markdown `![caption](/abs/path.png)` fallback | `build_gallery.py` → `html_preview` → `html_render` (T3 Code) or Markdown `![caption](/abs/path.png)` fallback | `build_gallery.py` → `html_preview` → `html_render` (T3 Code) or Markdown `![caption](/abs/path.png)` fallback |

**Claude Code & Codex notes:**

- **Claude Code:** Launch all Phase 1 researchers as parallel `Agent` calls in **one message** with
  `run_in_background: false`, leaving `model` unset and avoiding `isolation: "worktree"`. Append to
  the `Original Gameplay/Visuals/Audio Researcher` prompts: _"If `WebSearch` is listed as deferred,
  load it with `ToolSearch` first. To read a page, use `WebFetch`; if you do not have it, the
  `web-fetch` agent is the one subagent you may spawn."_ Append to every prompt running `yarn verify`,
  `yarn test:e2e`, `yarn verify:all`, or `yarn perf:gate`: _"Set the Bash `timeout` to `600000`; the
  2-minute default can kill these commands mid-run."_
- **Codex & Claude Code audio limitation:** Neither can hear `.mp3`/`.wav` audio directly. Run
  `blind_audio_pairs.py audit` for objective telemetry, hand the user labelled recordings, and
  report audio honestly as `NOT VERIFIED BY EAR` (never invent ear scores).
- **Missing-Local-Toolchain Escape Hatch:** If optional local tools (`blender`, `ffmpeg`, TangoFlux,
  or ACE-Step 1.5 MLX) are absent on the machine, document the missing binary explicitly in
  `ref-audio.md` / `audit-render-audio.md`, preserve existing compiled assets or CC0 sources /
  procedural fallbacks cleanly, keep `yarn assets*:check` and `yarn audio:check` passing, and never
  fabricate ungenerated asset or audio results.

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
  `<BIBLE_DIR>/reference-bible.md`, captures, perf JSON, and diffs.
- **No Silent Fallback:** If `claudeAgent` / `claude-opus-5-6` is unavailable, report that clearly
  to the user—**never** silently switch models or substitute another reviewer.
- **Audio Honesty:** Opus cannot hear audio directly; supply `blind_audio_pairs.py audit` telemetry
  and recorded runtime `.wav`/`.mp3` metrics, and accept `VERDICT: NOT VERIFIED BY EAR` for
  ear-only audio judgment.

## Coordinator Rules (Non-Negotiable)

1. **Coordinate, Do Not Research Manually:** Delegate all deep web research, screenshot/audio
   fetching, codebase auditing, and bible synthesis to subagents. Keep the main thread clean.
2. **Parallel Discovery First:** Always launch all Phase 1 researchers (3 for greenfield games, 5
   for existing games in `src/games/`) in **one parallel turn** and wait reactively—never poll.
3. **Subagent Discipline:**
   - Start every subagent prompt with: **`Do NOT spawn subagents.`**
   - Give every parallel sibling a distinct 2–5 word `Role` (e.g., `"Original Gameplay Researcher"`,
     `"Original Visuals Researcher"`, `"Original Audio Researcher"`, `"Gameplay Codebase Auditor"`,
     `"Render Audio Codebase Auditor"`).
   - Every subagent writes its full report into `<BIBLE_DIR>/` and replies with a **concise summary
     (≤ 25 lines)**.
4. **Evidence & Compliance Ground Rules:**
   - **Screenshots:** Use `.agents/skills/game-recreation-pipeline/scripts/fetch_refs.py` (Xbox/Steam
     official APIs or verified public URLs) to validate real PNG/JPEG/WebP headers & dimensions.
     **Visually inspect EVERY saved screenshot with `<READ_TOOL>`.**
   - **Audio:** Extract or download real decoded audio snippets (`> 3 KB`, non-silent) from public
     official trailers/media (`ffmpeg` metrics when available) and **audition EVERY `.mp3` with
     `<READ_TOOL>`**.
   - **Zero Anti-Bot Bypass:** NEVER bypass CAPTCHAs, Cloudflare Turnstile, login walls, or anti-bot
     gates. If a source blocks access, move to another clean public source.
5. **Concurrent-Thread Isolation:**
   - **T3 Code worktree-isolated threads** already have an isolated git checkout, so normal file
     edits and builds will not collide—still pass unique `PLAYWRIGHT_PORT`, `PLAYWRIGHT_OUT_DIR`,
     `PLAYWRIGHT_OUTPUT_DIR`, and `PLAYWRIGHT_REPORT_DIR` whenever Playwright runs side-by-side
     with another thread, and note shared-GPU contention on `yarn perf:gate`.
   - **Shared-checkout threads:** Check `git status --short`; whenever other threads have
     in-progress edits, keep all edits, formatting, unit tests, and Playwright runs strictly
     isolated to `src/games/<game-id>/`, `assets-src/<game-id>/`, `e2e/<game-id>.spec.ts`, and
     `<BIBLE_DIR>/`.
6. **Live Checklist:** Update the live checklist at every transition:
   - Mode A (Bible Only):
     1. `Run parallel original-game and codebase researchers`
     2. `Synthesize Reference Bible and parity scorecard`
   - Mode B (Bible + Hill-Climb + Audit):
     1. `Run parallel original-game and codebase researchers`
     2. `Synthesize Reference Bible and parity scorecard`
     3. `Hill-climb parity via parallel polish loop`
     4. `Run correctness, performance, and memory audit`
     5. `Present interactive screenshot preview gallery`

## Setup Before Phase 1

1. Resolve `<ORIGINAL_GAME_NAME>` (the real reference title, e.g., `ARK: Survival Evolved`,
   `Enter the Gungeon`, `Teardown`, `Balatro`), `<GAME_ID>` (matching `src/games/<game-id>/` if
   already in the repo, or a clean lowercase hyphenated slug if greenfield), `<RUNTIME>` (`2D
Excalibur` or `3D Babylon.js`), and `<TARGET_PARITY>` (parsed from user prompt, default `90%`).
2. Check whether `<BIBLE_DIR>/reference-bible.md` and `<BIBLE_DIR>/refs/` already exist:
   - **Mode B + existing bible + no explicit "refresh bible" request (Fast-Path Reuse):** Skip
     Phases 1A–1C (reuse `ref-gameplay.md`, `ref-visuals.md`, `ref-audio.md`, and `refs/`), run
     only Phases 1D–1E (`Gameplay Codebase Auditor` + `Render Audio Codebase Auditor`) against the
     current code, update the scorecard in `reference-bible.md` for `<TARGET_PARITY>`, and proceed
     straight into Stage 2 (`parallel-polish-loop`).
   - **Otherwise:** Check whether `src/games/<GAME_ID>/` exists—if `true`, spawn all **5 parallel
     Phase 1 subagents** (3 Original Game Researchers + 2 Codebase Gap Auditors); if `false`, spawn
     the **3 parallel Original Game Researchers** only (Greenfield Reference Bible).
3. Create `<BIBLE_DIR>` and `<BIBLE_DIR>/refs/` if not already present.

## Phase-by-Phase Execution Playbook

Load prompt templates from [references/prompts.md](./references/prompts.md) right before launching
each phase.

### Phase 1 — Parallel Multi-Domain Research & Codebase Gap Audit

Launch all applicable read-only subagents in **one parallel turn**:

1. **`Original Gameplay Researcher`** → `<BIBLE_DIR>/ref-gameplay.md`
   - Core loop, moment-to-moment controls, weapons/tools/items, enemy/AI/boss behaviors, level/biome
     structure, progression/economy/crafting, signature physics/quirks, anti-softlock rules, and
     natural Xbox Gamepad + KBM mappings.
2. **`Original Visuals Researcher`** → `<BIBLE_DIR>/refs/ref-*.{png,jpg}` + `<BIBLE_DIR>/ref-visuals.md`
   - Fetches 6–12 verified high-resolution screenshots spanning title/hub, core gameplay, iconic
     mechanics/entities, HUD/inventory/menus, lighting/biomes, and combat/VFX using
     `.agents/skills/game-recreation-pipeline/scripts/fetch_refs.py`.
   - Visually inspects EVERY image via `<READ_TOOL>` and documents exact hex palettes, lighting &
     atmosphere, camera framing, silhouettes/proportions, VFX layers, and 10-foot HUD anatomy.
3. **`Original Audio Researcher`** → `<BIBLE_DIR>/refs/ref-*.mp3` + `<BIBLE_DIR>/ref-audio.md`
   - Researches composer/OST identity, adaptive music states, weapon/action/entity SFX taxonomy,
     environmental ambience loops, and iconic stingers.
   - Captures 3–6 verified reference `.mp3` clips (`> 3 KB`, real audio) from official trailers/public
     media and auditions every clip via `<READ_TOOL>` (recording LUFS/spectral notes via `ffmpeg`).
   - Checks local audio toolchain readiness (`ffmpeg`, TangoFlux, ACE-Step 1.5 MLX) and drafts a
     concrete `assets-src/<game-id>/audio.json` clip blueprint following `game-audio-assets`.
4. **`Gameplay Codebase Auditor`** _(only when `src/games/<GAME_ID>/` exists)_ → `<BIBLE_DIR>/audit-gameplay.md`
   - Exact `file:line` inventory of simulation, data/catalogs, world/level generation, storage,
     `src/shared/input.ts` bindings, unit tests, and gameplay parity gaps.
5. **`Render & Audio Codebase Auditor`** _(only when `src/games/<GAME_ID>/` exists)_ → `<BIBLE_DIR>/audit-render-audio.md`
   - Inspects current 2D/3D renderers, HUD/UI, `audio.ts`, existing `.preview/*.contact.png` sheets,
     and ALL current Playwright screenshots under `e2e/__screenshots__/<GAME_ID>.spec.ts/` via
     `<READ_TOOL>`, documenting visual/asset/HUD/audio gaps and local Blender/sprite/audio tool
     readiness.

### Phase 2 — Reference Bible & Objective Parity Scorecard Synthesizer

Spawn **1 read-only Synthesizer subagent** to consolidate all Phase 1 reports (and visually/audibly
verify key files in `<BIBLE_DIR>/refs/` via `<READ_TOOL>`) into `<BIBLE_DIR>/reference-bible.md`:

- **Section 1 — Executive Parity Scorecard:** Weighted 4-pillar table:
  - **Pillar 1 — Gameplay & Simulation Parity (`30%`)**
  - **Pillar 2 — Graphics, Lighting, Models/Sprites & VFX Parity (`30%`)**
  - **Pillar 3 — HUD, UI & Xbox/KBM Ergonomics Parity (`20%`)**
  - **Pillar 4 — Audio, Music & Soundscape Parity (`20%`)**
  - Shows **Baseline Score %** (when existing game), **Target Score %** (overall
    `≥ <TARGET_PARITY>`, every pillar `≥ max(88%, <TARGET_PARITY> - 3%)`), and top gaps driving
    each score.
- **Section 2 — Objective 100-Point Judging Rubrics (Per Pillar):**
  - Itemized criteria (`G1..Gn`, `V1..Vn`, `U1..Un`, `A1..An` summing to 100 pts per pillar) with
    **concrete, verifiable pass conditions** so Phase 4 Independent Judges grade objectively instead
    of guessing.
  - Pillar 2 criteria describe **how it must look next to a named `refs/` image**, not which assets or
    techniques exist. Frame rate, draw calls, and memory earn **no** Pillar 2 points; they belong to
    the separate performance gate.
  - Pillar 4 criteria describe **how it must sound next to a named `refs/ref-*.mp3` clip**
    (transient punch, high-frequency clarity, tonal fit, burst cohesion), not merely whether clip
    IDs exist. Baseline Pillar 4 is provisional until the Blind Audio Gate has run.
- **Section 3 — Canonical Visual, HUD & Soundscape Quick Reference:**
  - Exact hex palettes, lighting/material rules, 10-foot Xbox TV HUD specs, and auditioned audio
    LUFS/spectral benchmarks mapped to exact files in `<BIBLE_DIR>/refs/`.
- **Section 4 — Prioritized Parity Roadmap:**
  - Highest-leverage wave breakdown to reach `≥ <TARGET_PARITY>` parity (or MVP→Polish scope for
    greenfield).

### Phase Gate Checklist

1. **After Phase 1:** All 3 (or 5) reports exist in `<BIBLE_DIR>/`, `refs/` contains 6–12 verified
   visually inspected screenshots and 3–6 auditioned `.mp3` clips (or clear documentation if public
   trailer audio was unavailable without bypassing gates).
2. **After Phase 2:** `<BIBLE_DIR>/reference-bible.md` contains all 4 sections, every pillar rubric
   sums to 100 points, and every criterion has an objective pass condition.

### Stage 4 (Mode B Only) — Automatic Interactive Screenshot Preview Gallery

**Mandatory on every hill-climb (never wait for the user to ask):** After Stage 3 finishes and final
Playwright screenshots are verified clean, immediately assemble and display a swipeable preview
gallery of the upgraded game:

1. **Gather Slides:** Collect all updated Playwright golden screenshots under
   `e2e/__screenshots__/<GAME_ID>.spec.ts/`, key diagnostic captures from `<SCRATCH_DIR>/captures/`
   that showcase newly upgraded mechanics/HUD/VFX (skipping near-duplicates),
   `src/games/<GAME_ID>/preview.svg` (if present), and — **when a visual look gate ran** — all
   candidate pairs from the final look gate (using the `pairImage` paths in `blind_pairs.py score`'s
   `worstFirst` output, which automatically excludes controls) under a `"Reference vs Ours"`
   category, first in the list, each captioned with
   `Top: Original · Bottom: Ours · Blind score: <X>/100`. For non-visual runs where no visual look
   gate ran, skip `"Reference vs Ours"` cleanly and include the E2E goldens and captures.
2. **Generate `<BIBLE_DIR>/review-gallery.html`:** Write a concise
   `<BIBLE_DIR>/gallery-slides.json` (`[{ "path", "title", "desc", "category" }]` with clear 1-line
   captions describing what changed) or pass directory flags directly to the reusable script:
   ```bash
   python3 "<REPO_ROOT>/.agents/skills/game-reference-bible/scripts/build_gallery.py" \
     --title "<ORIGINAL_GAME_NAME> — <FINAL_PARITY>% Parity Review" \
     --slides-json "<BIBLE_DIR>/gallery-slides.json" \
     --out "<BIBLE_DIR>/review-gallery.html"
   ```
   _(The script automatically optimizes large PNG sets into lightweight JPEGs under
   `<BIBLE_DIR>/gallery-img/` so inline HTML rendering stays fast and crisp, and produces a
   theme-aware swipe/arrow/thumbnail carousel compliant with `html_render`.)_
3. **Render Inline Automatically:**
   - **When `html_preview` and `html_render` are available (T3 Code — load via `tool_search` /
     `tool_call` if deferred):**
     1. Call `html_preview({ path: "<BIBLE_DIR>/review-gallery.html", width: 728 })`.
     2. Visually verify the preview PNG with `<READ_TOOL>` and confirm zero console errors and zero
        clipping.
     3. Call
        `html_render({ path: "<BIBLE_DIR>/review-gallery.html", title: "<ORIGINAL_GAME_NAME> — <FINAL_PARITY>% Parity Screenshots", height: <contentHeight + 12> })`
        (clamped `80..2000`) immediately before your final handoff text. Per `html_render` rules, do
        not announce or restate the rendered gallery frame in text.
   - **Fallback (when `html_preview`/`html_render` are unavailable in the current environment):**
     Embed the key updated screenshots directly in your final reply using Markdown image syntax
     (`![<caption>](<absolute-path>)`) with concise captions.

## Final Handoff to User

- **In Mode A (Reference Bible Only):** Mark checklist steps done and present:
  - Clickable links to `<BIBLE_DIR>/reference-bible.md`, the sub-reports, and `<BIBLE_DIR>/refs/`
    (listing screenshot & audio reference counts).
  - The **4-Pillar Baseline vs. Target Parity Scorecard** table (or Greenfield Blueprint summary)
    and top 5 highest-leverage parity gaps.
  - Note that the Reference Bible is saved persistently and ready whenever they want to run a
    parity hill-climb or recreation.
- **In Mode B (Full Parity Hill-Climb + Audit):** Complete **Stage 4** (rendering the swipeable
  screenshot preview gallery automatically—never omit screenshots or wait for the user to ask), mark
  all checklist steps done, and report the final status (**TARGET MET**, **CEILING REACHED**, or
  **NOT MET**), the blind look score, the blind audio score (plus forensic audio audit summary),
  the measured performance numbers against budget, that real Xbox performance is **unverified**
  until the user tries it (naming the heaviest scene to test), initial vs. final 4-pillar parity
  scores, key
  gameplay/visual/asset/HUD/audio upgrades, correctness/perf/memory findings resolved, clickable
  links to `reference-bible.md` and the audit report, and exact verification results.
