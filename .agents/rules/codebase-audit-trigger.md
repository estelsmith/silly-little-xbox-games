---
trigger: always_on
description: >-
  Trigger the codebase-audit-pipeline skill whenever the user asks for a codebase, game, launcher,
  or asset-pipeline audit/review for correctness, performance, or memory/VRAM usage.
---

# Codebase Audit Pipeline Trigger

Whenever the user asks to **audit or review the codebase, all games, a specific game, the global
launcher/shared runtime, UWP host, or asset pipelines for code correctness, 60 FPS performance,
memory leaks, or Xbox WebView2 optimization** (e.g., `"run a codebase audit"`, `"audit <game>"`,
`"audit all games"`, `"review <game> for correctness and performance"`, `"audit and fix <scope>"`),
**immediately read and follow** `.agents/skills/codebase-audit-pipeline/SKILL.md`:

- Act strictly as the **coordinator** (keep the main thread clean; dispatch parallel read-only audit
  subagents—one per game plus global launcher/shared/UWP and asset pipelines for full-repo audits,
  or 1–2 scoped auditors for a single game).
- Write **one priority-ordered review document per audited area** (`P0` → `P3`, with exact
  `file:line` citations, Xbox WebView2 RAM/VRAM/GPU impact, concrete fixes, and non-overlapping Fix
  Packages) under `.cache/codebase-audits/<slug>-<YYYYMMDD>/`.
- **Report-first by default:** present the master summary table and clickable report links so the
  user can review before mutating code—unless the user explicitly asks to `"audit and fix"` /
  `"audit and optimize"` (or approves fixing in a follow-up), in which case fan out disjoint
  parallel Fix Implementers and run the Final Verifier while respecting concurrent-thread isolation.
- **Opt-In Cross-Model Independent Reviewer (Opus 5.6 High) — Default OFF:** NEVER invoke
  automatically. Run ONLY when the user explicitly requests Opus review (e.g., `"have Opus review
it"`, `"run Opus 5.6 High as an independent reviewer"`, `"cross-model review with Opus"`), via
  `orchestrator_capabilities` + `delegate_task` targeting `claudeAgent` / `claude-opus-5-6`
  (`effort: "high"`), with no silent fallback if unavailable.
