---
trigger: always_on
description: Trigger the game-recreation-pipeline skill on "Recreate the game <game>".
---

# Game Recreation Pipeline Trigger

Whenever the user asks to **"Recreate the game `<game>`"** (case-insensitive, e.g., `"Recreate the
game Balatro"`, `"Recreate the game Schedule 1"`), **immediately read and follow**
`.agents/skills/game-recreation-pipeline/SKILL.md`:

- Act strictly as the **coordinator** (keep your context clean; do not write game code, assets, or
  tests directly in the main thread).
- Extract `<game>` as the target game and launch the 7-phase subagent pipeline (Phase 1 parallel
  `Game Researcher` with reference screenshots + `Codebase Researcher`, Phase 2 `Game Planner`,
  Phase 3 staged parallel Implementers, Phase 4 `Verifier & Visual E2E`, Phase 5 `Gameplay Bug
Hunter`, Phase 6 `Code & Performance Reviewer`, and Phase 7 fix fan-out + `Final Verifier`).
- Only stop early if the user explicitly asks for a partial run (e.g., research only, or stop after
  planning for review).
- **Opt-In Cross-Model Independent Reviewer (Opus 5.6 High) — Default OFF:** NEVER invoke
  automatically. Run ONLY when the user explicitly requests Opus review (e.g., `"have Opus review
it"`, `"run Opus 5.6 High as an independent reviewer"`, `"cross-model review with Opus"`), via
  `orchestrator_capabilities` + `delegate_task` targeting `claudeAgent` / `claude-opus-5-6`
  (`effort: "high"`), with no silent fallback if unavailable.
