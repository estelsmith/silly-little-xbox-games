# Visual & Performance Gates

Any claim about graphical parity with an original game must pass **two independent gates**. Neither
can be traded for the other:

- **Look gate:** a blind judge compares what is on screen with the original.
- **Performance gate:** measured pass/fail. A game that misses it is not shippable, whatever it
  looks like.

**Why this exists:** four hill-climbs scored 92–95% on graphics with checklist rubrics ("has a
boulder model", "`<= 260` draw calls"). A blind judge scored the same frames 23–63. One of those
games already had textures and normal maps on every model, so stricter checklists do not fix this.

### Path Placeholders

- `<TARGET_FILE>`: `<BIBLE_DIR>/visual-target.md` when a Reference Bible exists, otherwise
  `<SCRATCH_DIR>/visual-target.md`.
- `<GATE_DIR>`: `<SCRATCH_DIR>/gates` (or `<BIBLE_DIR>/gates` if no separate `<SCRATCH_DIR>` is
  used).
- `<PAIR_SCRIPT>`: `<REPO_ROOT>/.agents/skills/game-reference-bible/scripts/blind_pairs.py`.

## 1. Before Production: Budget, Matched Shots, Slice

Write `<TARGET_FILE>` with the following.

1. **Performance budget.** Set it before any art is made, for the heaviest real gameplay scene (peak
   enemies, VFX, and lights), not a quiet one. Fix the Playwright `deviceScaleFactor` (`1` or `2`)
   here and keep it identical across every round. Unless the game documents tighter limits, start
   from:

   | Metric (heaviest scene, production-quality settings) | Limit                                                                  |
   | ---------------------------------------------------- | ---------------------------------------------------------------------- |
   | p95 frame interval (`rAF` delta)                     | `<= 18.0 ms` (60 FPS with vsync/timer jitter margin; empty page ~16.8) |
   | p95 main-thread work per frame on the dev machine    | `<= 8.0 ms` (margin for a slower console; **not** raw `rAF` interval)  |
   | Active lights (3D Babylon.js only)                   | `<= 4`                                                                 |
   | Draw calls, triangles (3D), decoded texture MB, load | Set per game from the measured baseline                                |
   - **3D vs 2D metrics:** `active lights` and `triangles` apply only to 3D Babylon.js games. For 2D
     Excalibur games, record them as `null` (`"2D Excalibur (not applicable)"`) and budget active
     actors/pools, room redraws, and decoded sprite/canvas texture MB instead.
   - These limits are **provisional dev-machine proxies**. Nothing in this repo measures a real
     Xbox.

2. **Matched shots.** Pick 6–8 images from `refs/` covering the main gameplay view, a hero
   character or enemy, a hero weapon or vehicle, two environments, and combat VFX. For each, specify
   the debug setup that reproduces its subject, framing, camera distance, and time of day. Prefer
   gameplay frames over key art. Do not swap in an easier reference later.

3. **Hero slice.** Before mass-producing assets, finish one hero asset and one complete scene to the
   intended quality, inside the budget. Run both gates on it. Its blind score is the first evidence
   of what is achievable. If it is well below target, change the approach (asset source, texturing,
   lighting, composition) before producing the rest.

Spend the budget where it shows. Silhouette, baked textures, lighting, fog, composition, and set
dressing usually change the picture more per millisecond than extra dynamic lights, post-processing,
or raw triangles. Use instancing, LODs, texture atlases, and smaller textures on distant props.

## 2. Look Gate

Run every round, on fresh captures. Keep the Blind Visual Judge **strictly separate** from the
regular Independent Visual / Parity Judge—never combine them into one subagent.

1. Write `<GATE_DIR>/shots.json` with absolute paths, using the matched shots:
   `[{ "ref": "/abs/refs/ref-a.jpg", "candidate": "/abs/captures/a.png" }]`
2. Build anonymous, shuffled pairs plus two controls (original vs original):

   ```bash
   python3 "<PAIR_SCRIPT>" build --shots "<GATE_DIR>/shots.json" \
     --control "/abs/refs/ref-a.jpg" "/abs/refs/ref-b.jpg" \
     --control "/abs/refs/ref-c.jpg" "/abs/refs/ref-d.jpg" \
     --pairs-dir "<GATE_DIR>/round-<N>/pairs" --key "<GATE_DIR>/round-<N>-key.json"
   ```

   The command outputs JSON containing `"files": ["/abs/.../pair-1.png", ...]`.

3. Spawn a **new** subagent using the prompt below, substituting **only** `<READ_TOOL>` and
   `<PAIR_FILES>` (one absolute path per line from `"files"`). Tell it nothing else: no game name,
   rubric, plan, target, earlier score, fix list, or the existence of controls. Never reuse an
   earlier judge:
   - **Antigravity:** `invoke_subagent` with `TypeName: "self"` and `Role: "Blind Visual Judge R<N>"`
     (never reuse via `send_message`; avoid `research` because its workspace sandbox can block
     scratch paths).
   - **Claude Code:** `Agent` with `subagent_type: "general-purpose"` and
     `description: "Blind Visual Judge R<N>"` (never `fork`).
4. Save its JSON array reply to `<GATE_DIR>/round-<N>-scores.json` and compute the result:

   ```bash
   python3 "<PAIR_SCRIPT>" score --key "<GATE_DIR>/round-<N>-key.json" \
     --scores "<GATE_DIR>/round-<N>-scores.json"
   ```

If a control scores below 85, the round is invalid: use a new judge or a better-matched control.

**Pillar 2 score = the lower of the rubric score and the blind score.** The rubric is a to-do list
that explains the gap. It can never raise the score.

### Blind Judge Prompt

```markdown
Do NOT spawn subagents. Read every image file listed below using `<READ_TOOL>` (batch all image
reads in parallel). Do not read any other file, run shell commands, search the repository, or use
the web.

Images to inspect:
<PAIR_FILES>

Each image stacks two video-game screenshots: the TOP is a reference, the BOTTOM is a candidate.
Ignore differences of content, moment, and location. Judge only rendered visual quality and art
style: how closely does the bottom match the top as something a player would see on screen?

Score each pair 0–100 for: shape (silhouette detail), surface (material detail), lighting (light and
atmosphere), density (environment and composition), and overall (visual match).
100 = could be from the same game; 75 = same style, visibly lower production quality; 50 =
recognisably the same idea, clearly a much simpler rendition; 25 = only theme or palette in common;
0 = unrelated.

Reply with ONLY a raw JSON array (no markdown fences or extra prose), using the basename without
`.png` as `"pair"`:
[{ "pair": "pair-1", "shape": 0, "surface": 0, "lighting": 0, "density": 0, "overall": 0,
"differences": ["largest visible difference", "second", "third"] }]
```

## 3. Performance Gate

Run every round on the same build that produced the captures, and again after any later change.

1. Play the heaviest scene for at least 20 seconds after a warm-up, driven by debug actions, at
   `1280×720` with the `deviceScaleFactor` fixed in `<TARGET_FILE>`.
2. Use a **hardware-accelerated** browser and record `UNMASKED_RENDERER_WEBGL`.
   - On macOS Playwright, default headless Chromium falls back to SwiftShader—launch with
     `args: ["--use-gl=angle", "--use-angle=metal"]` to get hardware Metal WebGL.
   - If `UNMASKED_RENDERER_WEBGL` still names SwiftShader, llvmpipe, or another software renderer,
     the frame times are not evidence: fix the launch flags and re-run.
   - Other threads may be building or testing on the same machine: take 3 runs and use the median.
     If the 3 runs disagree by more than 20%, run up to 2 extra runs; if contention persists, take
     the median of all runs and record the variance in the JSON rather than looping indefinitely.
3. **Measure frame interval vs. main-thread work accurately:**
   - **Frame interval (`p50`/`p95`/`max`):** `requestAnimationFrame` delta (`now - prev`).
   - **Main-thread work (`p95`):** active CPU time inside the frame callback (e.g., Babylon.js
     `SceneInstrumentation.frameTimeCounter` or `onBeforeRender`→`onAfterRender`, or Excalibur
     `preframe`→`postframe` `performance.now()` delta). **Never** log raw `rAF` delta as
     main-thread work (at 60 Hz vsync it stays `~16.7 ms` even on an idle page).
4. Record to `<GATE_DIR>/round-<N>-perf.json`: renderer, scene, `deviceScaleFactor`, p50/p95/max
   frame interval, p95 main-thread work, frames over 33 ms, draw calls, triangles (3D), active
   lights (3D), decoded texture MB, and load time, each next to its budget and the previous round. A
   metric that could not be measured (or does not apply to 2D) is `null` with a reason, never an
   estimate.
5. **PASS** needs every **budgeted** metric measured (non-`null`) and within its limit. Otherwise it
   is **NEEDS_FIX**, as a P0.

On failure, first remove cost that players cannot see (batching, instancing, culling, LODs, texture
size, shader and light count). Only then reduce visuals, and re-run the look gate if you do.
Never raise a budget to make a build pass.

**Real console check:** always report Xbox performance as **unverified** until the user has run the
build on their console. Never write "60 FPS on Xbox" from dev-machine numbers. Ask the user to play
the heaviest scene once, name the scene, and tighten the budget if it struggles.

## 4. The Parity Ceiling

WebGL inside an Xbox WebView cannot match every original game, so a requested target such as 90% may
be out of reach. Finish with exactly one status:

- **TARGET MET:** both gates pass and every pillar reaches the requested target.
- **CEILING REACHED:** the performance gate passes, but the blind score stops short of the target.
  This needs evidence: at least two genuinely different approaches to the largest remaining
  difference, each measured, where each either gained under 5 points or broke the performance
  budget. State whether the limit is **performance** (which metric) or **craft** (assets or tools we
  could not produce). Craft limits are not WebGL limits, so do not describe them as such.
- **NOT MET:** anything else, including running out of rounds.

Report the blind score next to the original target in all cases. Never lower the target, rescale the
score to the ceiling, or call a CEILING REACHED result a pass.

## 5. Defect Severity

- **P0:** the performance gate fails, or a required element is missing or broken.
- **P1:** something in a main gameplay view is clearly simpler than the reference: primitive shapes,
  flat or untextured surfaces, missing animation, empty scenery, or flat lighting. These are never
  "minor polish".
- **P2:** differences a player would not notice at couch distance.

P1 gaps shown to be at the ceiling under section 4 stay listed as P1 with that evidence. They stop
blocking the loop, but the final status is then CEILING REACHED.
