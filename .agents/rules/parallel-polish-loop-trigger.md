---
trigger: always_on
description: >-
  Trigger the parallel-polish-loop skill on multi-item polish, visual/audio parity, or bug-fix
  batches for any game or shared module.
---

# Parallel Polish Loop Trigger

Whenever the user submits a **multi-item polish pass, feedback batch, visual/audio/UX parity
upgrade, or multi-bug fix loop** (typically 3+ distinct items or any cross-cutting polish request
spanning gameplay, collisions, rendering/VFX, 2D/3D assets, UI/HUD, audio, or performance — or
explicitly asks for a `"polish loop"`, `"parallel polish"`, or `"subagent workflow"`) on **any game
in `src/games/` (2D Excalibur or 3D Babylon.js)** or on `src/launcher/` / `src/shared/`,
**immediately read and follow** `.agents/skills/parallel-polish-loop/SKILL.md`:

- Act strictly as the **coordinator** (keep the main thread clean; delegate research, planning,
  disjoint parallel implementation, full verification, and independent judging to subagents).
- Scale phases intelligently: include the **Live Reference & Audio Scout** whenever feedback cites
  parity with a reference title or requests visual/VFX/UI/audio polish; skip the skill entirely for
  trivial 1–2 line single-file edits.
- Enforce **100% disjoint file ownership** across parallel implementers with frozen cross-shard
  TypeScript contracts, and iterate **Implement → Verify & Independent Judge → Targeted Fix** until
  every judge emits `VERDICT: PASS` (0 P0/P1 defects) — or an audio-incapable judge emits
  `VERDICT: NOT VERIFIED BY EAR` while `blind_audio_pairs.py audit` + all other judges emit `PASS` —
  and `yarn verify:all` exits 0.
- **Opt-In Cross-Model Independent Reviewer (Opus 5.6 High) — Default OFF:** NEVER invoke
  automatically. Run ONLY when the user explicitly requests Opus review (e.g., `"have Opus review
it"`, `"run Opus 5.6 High as an independent reviewer"`, `"cross-model review with Opus"`), via
  `orchestrator_capabilities` + `delegate_task` targeting `claudeAgent` / `claude-opus-5-6`
  (`effort: "high"`), with no silent fallback if unavailable.
