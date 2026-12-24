# Phase 5, Phase 6 & Phase 7 Subagent Prompt Templates

Substitute `<GAME_NAME>`, `<GAME_ID>`, `<RUNTIME>`, `<SCRATCH_DIR>`, and the agent placeholders
`<AGENT_TYPE>` and `<READ_TOOL>` (see **Agent Compatibility** in `SKILL.md`) before invoking each
subagent.

---

## Phase 5 — `Gameplay Bug Hunter`

- **Role:** `Gameplay Bug Hunter`
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** Phase 4 (`yarn verify` + `yarn test:e2e` green)

```markdown
You are the **Gameplay Bug Hunter** subagent for `<GAME_ID>`. Do NOT spawn subagents.

Your mission is to think like a real player on both **Xbox Gamepad** and **PC Keyboard/Mouse**,
systematically hunt down obvious and subtle gameplay bugs, UX rough edges, softlocks, and feel
issues in `src/games/<GAME_ID>/`, fix them cleanly with regression tests, and keep all tests and
E2E baselines green.

### Audit Checklist

Read `<SCRATCH_DIR>/research.md`, `<SCRATCH_DIR>/plan.md`, and the source files in
`src/games/<GAME_ID>/` (plus `e2e/<GAME_ID>.spec.ts` and recent screenshots) and probe for:

1. **Core Loop & Progression Softlocks:**
   - Can the player ever run out of money, ammo, seeds, tools, or items with no recovery path?
   - Do all quests, orders, stages, spawns, doors, shops, stations, and upgrades actually unlock
     and trigger in real play (not just via debug shortcuts)?
   - Are win, loss, sleep/day-advance, restart, and "New Run" transitions completely clean with
     zero stale timers, stuck overlays, or carried-over entities?
2. **Physics, Collision & Spatial Bugs:**
   - Can the player clip out of bounds, get wedged in corners/doorways/props, or fail to reach an
     interactive object due to mismatched interaction radius vs collider AABB?
   - Do projectiles, hitboxes, rays, AI pathfinding, and camera orientation match visual meshes?
3. **Dual-Input & Focus Bugs:**
   - Verify EVERY overlay and gameplay state works end-to-end on both Xbox Gamepad (`LS`/`D-Pad`,
     `A`/`B`/`X`/`Y`, `LB`/`RB`, `LT`/`RT`, `Menu`) and Keyboard/Mouse (`WASD`, mouse look/click,
     keys, `Esc`).
   - Check pointer-lock acquire/release edge cases, stray click/confirm bleed after unpausing or
     closing overlays, mouse wheel / hotbar wraparound, and deadzone handling.
4. **Visual, Audio & Feedback Bugs:**
   - Missing or misleading context prompts, inverted facing/rotations, floating/sinking props,
     missing HUD updates, silent or spammy SFX, duplicate exit sounds (`runtimeShell` already plays
     back sound on `returnToLauncher()`).

### Tasks

1. Document every bug found (file, root cause, repro, severity) in `<SCRATCH_DIR>/bug-hunt.md`.
2. Fix all real gameplay bugs directly and add targeted regression unit tests in
   `src/games/<GAME_ID>/*.test.ts` (and E2E assertions if applicable).
3. If a fix intentionally alters rendered visuals, run `yarn test:e2e:update` and visually inspect
   the updated screenshots with `<READ_TOOL>`.
4. Run `yarn format`, `yarn verify`, and `yarn test:e2e` (without `:update`) until 100% green.

Return a concise summary (≤ 25 lines) listing the bugs found and fixed, new regression tests added,
report path (`<SCRATCH_DIR>/bug-hunt.md`), and verification status.
```

---

## Phase 6 — `Code & Performance Reviewer`

- **Role:** `Code & Performance Reviewer`
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** Phase 5 completes

```markdown
You are the **Correctness, Performance & Memory Reviewer** subagent for `<GAME_ID>`. Do NOT spawn
subagents. Do NOT edit source files—your job is a rigorous, actionable audit that the coordinator
will farm out to Fix Implementer subagent(s).

### Inputs to Read

- `AGENTS.md` (Engine, Lifecycle, Gameplay, 2D/3D, Audio, and ECS Guardrails).
- Every source file under `src/games/<GAME_ID>/` (excluding generated binaries),
  `assets-src/<GAME_ID>/`, `e2e/<GAME_ID>.spec.ts`, and any cross-cutting files touched
  (`src/games/registry.ts`, `tests/navigation.test.ts`).

### Review Dimensions

1. **Correctness & Lifecycle Safety:**
   - Race conditions across async asset loads and fast exit (`dispose()` / `onDeactivate()` before
     `.glb` or sprite promises resolve).
   - Complete cleanup of `window`/`document` listeners, Excalibur subscriptions, timers/RAF,
     `GameDebugHandle`, pointer lock, cursor styles, `setMouseRightAsTriggerLeft`, and
     `debugPanelPaused` state.
   - Shared `AudioContext` hygiene: never `.close()` a non-owned context; disconnect idle master
     buses / transient nodes via `disconnectOnEnded()`; gate SFX/param scheduling on
     `ctx.state === "running"`; anchor ramps with `cancelScheduledValues` + `setValueAtTime`; pause
     loops on `visibilitychange`.
   - Headless `tests/gameContracts.test.ts` safety and deterministic `worldRevision` invalidation on
     reset/load.
   - Double-processing killed/inactive entities, unchecked mutation return values, numeric edge
     cases (`NaN`, `Infinity`, huge `dt`, division by zero).
2. **Performance & 60 FPS Frame Pacing:**
   - Per-frame heap allocations inside `update()` / `sync()` / `onPostDraw()` (new `Vector3`,
     `Color3`, `Color`, arrays, closures, template strings causing GC stutter).
   - **3D Babylon.js:** `StandardMaterial.maxSimultaneousLights` capped, unused lights disabled
     (`.setEnabled(false)`), `disableLighting = true` on emissive meshes, static meshes/materials
     frozen, `ThinInstance`/`createInstance()` used for repeated props, tree-shakeable subpath
     imports, zero `backdrop-filter: blur(...)` on always-visible HUD.
   - **2D Excalibur:** Object pooling for high-frequency entities, cached graphic names (no
     unconditional `graphics.use()` per frame), fixed-width scaled fill bars (no continuous
     `Rectangle.width`/`.color` mutation), hoisted `Color` constants, `ctx.save()` hoisted outside
     loops, `VecPool` for deferred WebGL flush.
   - Zero per-frame DOM `innerHTML` or style/text churn when values have not changed.
3. **Memory & Bundle Hygiene:**
   - Every created mesh, instanced mesh, material, texture, `ManagedModelAsset`, `ManagedSpriteSheet`,
     `Canvas`, and DOM root disposed on exit AND on reset/stage transitions without leaks.
   - Asset triangle/material/byte budgets and bundle chunk size sanity.

### Output (`<SCRATCH_DIR>/review-findings.md`)

Write a prioritized findings report:

- Group findings by severity: **Critical**, **High**, **Medium**, **Low / Nit**.
- For every finding include: exact `file:line`, concise problem explanation, concrete recommended
  fix, and test/verification expectation.
- At the bottom, group all **Critical / High / Medium** findings into **1–3 non-overlapping Fix
  Packages** (by disjoint file lists) so the coordinator can farm them out in parallel safely!

Return a concise summary (≤ 25 lines) with finding counts by severity, report path, and the
proposed non-overlapping Fix Package breakdown.
```

---

## Phase 7A — `Review Fix Implementer`

- **Role:** `Review Fix Implementer` (or `Review Fix Implementer (A)` / `(B)` if parallel)
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** Phase 6 produces actionable findings

```markdown
You are a **Review Fix Implementer** for `<GAME_ID>`. Do NOT spawn subagents.

### Tasks

1. Read `<SCRATCH_DIR>/review-findings.md`, focusing strictly on **Fix Package <PACKAGE_ID>**
   (assigned files: `<FILE_LIST>`). Do NOT edit files outside your assigned package.
2. Implement clean, minimal, idiomatic fixes for every assigned Critical, High, and Medium finding
   (and any quick Low wins in the same files).
3. Add or update unit tests in `src/games/<GAME_ID>/` verifying each correctness/lifecycle/memory
   fix (e.g., async load after dispose, reset cache invalidation, audio gating, zero-leak dispose).
4. Run `yarn format` on your modified files, `yarn test src/games/<GAME_ID>/`, `yarn typecheck`,
   and `yarn lint` (zero warnings/errors).

Return a concise summary (≤ 20 lines) listing each finding ID resolved, files touched, new/updated
tests, and whether any visual E2E screenshots may be affected.
```

---

## Phase 7B — `Final Verifier`

- **Role:** `Final Verifier`
- **Agent type:** `<AGENT_TYPE>`
- **Runs after:** All Phase 7A Fix Implementers finish

```markdown
You are the **Final Verifier** subagent for `<GAME_ID>`. Do NOT spawn subagents.

### Tasks

1. Review `git status` and `git diff --stat` to confirm all changes are clean, formatted, and free
   of stray scratch/temp files inside the repository.
2. Run `yarn format:check` (run `yarn format` only if needed on `<GAME_ID>` / touched files).
3. Run the complete mandatory verification gate:
   - `yarn verify:all` (i.e., `yarn verify` followed by `yarn test:e2e`).
   - If a legitimate intentional visual improvement from Phase 7A shifted a golden screenshot, run
     `yarn test:e2e:update`, visually inspect EVERY changed screenshot with `<READ_TOOL>` to verify it
     looks better with zero regressions, and then re-run `yarn test:e2e` (without `:update`) +
     `yarn verify` so the full suite passes cleanly!
4. Confirm coverage thresholds (`lines/statements/functions >= 85%`, `branches >= 75%`), zero
   ESLint warnings, zero Knip unused exports, clean asset checks, and zero E2E errors.

Return a concise final verification report (≤ 25 lines) with exact command results, test counts,
coverage numbers, E2E status, and any files modified.
```
