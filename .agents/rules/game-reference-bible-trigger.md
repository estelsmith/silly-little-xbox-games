---
trigger: always_on
description: >-
  Trigger the game-reference-bible skill whenever the user asks to create, build, update, expand,
  refresh, or re-score a reference bible for a game, or hill-climb a game to a target parity %.
---

# Game Reference Bible & Parity Hill-Climb Trigger

Whenever the user asks to **create, build, update, expand, refresh, or re-score a reference bible
for a game** (e.g., `"create a reference bible for <game>"`, `"update <game>'s reference bible to
add <missing topics>"`, `"refresh the reference bible for <game>"`, `"re-score <game>'s reference
bible"`) OR asks to **hill-climb / improve a game to a target parity % against the original**
(e.g., `"hill climb Ark to 95% parity"`, `"hill-climb <game> to 90% parity"`, `"improve gameplay,
sound, and graphical parity of <game>"`), **immediately read and follow**
`.agents/skills/game-reference-bible/SKILL.md`:

- Act strictly as the **coordinator** and check `.cache/reference-bibles/<game-id>/reference-bible.md`
  first.
- **Mode A — New / Standalone Reference Bible:** Dispatch parallel read-only researchers (Original
  Gameplay, Original Visuals with 6–12 verified inspected screenshots, Original Audio with 3–6
  auditioned clips, plus 2 Codebase Gap Auditors if `src/games/<game-id>/` exists), synthesize
  `.cache/reference-bibles/<game-id>/reference-bible.md` with the 4-pillar Scorecard (Gameplay 30%,
  Graphics/VFX 30%, HUD/Ergonomics 20%, Audio 20%, 100-pt rubrics each), and stop cleanly.
- **Mode B — Direct Parity Hill-Climb (`"hill climb <game> to <N>% parity"`):** Parse
  `<TARGET_PARITY>` (default `90%`). If a complete Reference Bible + `refs/` already exists, **skip
  original-game web research** (reuse it!), run only a fresh 2-agent Codebase Gap Audit to refresh
  current scores against `<TARGET_PARITY>`, then chain into `parallel-polish-loop` (until weighted
  parity `≥ <TARGET_PARITY>`, every pillar `≥ max(88%, <TARGET_PARITY> - 3%)`, and `0` P0/P1, with
  the graphics pillar capped by a **blind look gate**, the audio pillar capped by a **blind audio
  gate** + objective forensic audit, and a **measured performance gate** that must always pass; if
  the target is out of reach, report the ceiling honestly) +
  `codebase-audit-pipeline` (final correctness/perf/memory audit) + **Stage 4 automatic swipeable
  screenshot preview gallery** (`build_gallery.py` → `html_preview` → `html_render`, or inline
  Markdown images when unavailable) without waiting for the user to ask. If no bible exists yet,
  build it first and continue seamlessly.
- **Mode C — Update / Expand / Re-Score Existing Reference Bible:** Dispatch **only** the domain
  researcher(s)/auditor(s) needed for the missing topics (or only the 2 Codebase Gap Auditors when
  re-scoring after code edits, or full Phase 1–2 on an explicit full refresh), merge new findings &
  `refs/` non-destructively, re-balance any modified 100-pt rubric(s) in `reference-bible.md`
  (updating Section 1 and Section 2 atomically), and stop cleanly with a diff summary of what
  changed.
- **Opt-In Cross-Model Independent Reviewer (Opus 5.6 High) — Default OFF:** NEVER invoke
  automatically. Run ONLY when the user explicitly requests Opus review (e.g., `"have Opus review
it"`, `"run Opus 5.6 High as an independent reviewer"`, `"cross-model review with Opus"`), via
  `orchestrator_capabilities` + `delegate_task` targeting `claudeAgent` / `claude-opus-5-6`
  (`effort: "high"`), with no silent fallback if unavailable.
