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

## 1. Before Production: Target Hardware, Budget, Matched Shots, Slice

### Target Hardware Profile — Xbox Series X|S (UWP WebView2 + WebGL 2.0)

Our Xbox host (`xbox-uwp/`) publishes via the Xbox Live Creators Program in the **Games** category
(Game Mode), running Chromium **WebView2** over **ANGLE → D3D11**:

- **Real console headroom:** UWP **Game Mode** receives **5 GB RAM**, **6 exclusive Zen 2 CPU
  cores** (~`3.6–3.8 GHz`, roughly `60–63%` of Apple M2 Max single-core speed), and **100% RDNA 2
  GPU access** (**Series S:** `4.01 TFLOPS`, `224 GB/s`; **Series X:** `12.15 TFLOPS`, `560 GB/s`).
  `src/shared/babylonHost.ts` caps internal 3D backing buffers at `1920×1080` on 4K TVs.
- **Real WebView2 / WebGL 2.0 bottlenecks (respect these):**
  1. **Main-thread JS + ANGLE draw-call CPU overhead:** Keep `p95` main-thread work `<= 8.0 ms` on
     an Apple M2 Max (~`12.8 ms` projected on Series X|S Zen 2, safely inside `16.67 ms` for 60 FPS).
  2. **Chromium multi-process memory discipline:** WebView2 renderer sandboxes can OOM well below the
     5 GB UWP container ceiling if textures/buffers leak or bloat unchecked; always `.dispose()`
     unused resources, share materials/atlases, and prefer GPU-compressed textures (KTX2 / S3TC
     BC1–BC3 / BPTC BC7, natively supported by Xbox ANGLE D3D11 for 4×–8× lower VRAM) over huge
     duplicated uncompressed RGBA8 maps.
  3. **No WebGPU on Xbox UWP** (`requestDevice()` is unavailable on console) and **no CSS
     `backdrop-filter: blur(...)`** on always-visible HUD over a live 60 FPS WebGL2 canvas (forces
     per-frame compositor readbacks and blur passes).
- **NOT hard Xbox Series X|S limits (do NOT self-censor art on these):**
  - **`activeLights <= 4` is NOT a hardware limit.** `4` is only Babylon.js's default
    `StandardMaterial.maxSimultaneousLights`. D3D11/ANGLE provides ~14 fragment UBO slots (`6–8`
    forward lights per hero material is feasible), `light.includedOnlyMeshes` lets a scene use many
    regional lights while each mesh evaluates `<= 4`, and `@babylonjs/core` v9 supports
    `ClusteredLightContainer` (Forward+ in WebGL 2.0) for dozens of dynamic point/spot lights.
  - **`120k–180k` triangles is NOT a Series X|S GPU ceiling.** Series S/X RDNA 2 easily renders
    **`500k–1M+` static/instanced triangles** at 1080p60 when draw calls and main-thread work stay
    within budget.
  - **Lightweight post-processing is NOT off-limits.** At 720p–1080p on Series S/X, Babylon's
    `DefaultRenderingPipeline` (ACES/AgX tone mapping, half-res bloom, color grading LUT),
    prefiltered `.env` IBL, `1024–2048px` PCF/CSM shadow maps, and even half-res SSAO2 are
    affordable—measure their actual frame cost instead of banning them up front.
  - **There is no documented `250–300 MiB` Xbox VRAM wall** (never cite unverified mobile-Safari
    memory ceilings as Xbox specs).

Write `<TARGET_FILE>` with the following.

1. **Performance budget.** Set it before any art is made, for the heaviest real gameplay scene (peak
   enemies, VFX, and lights), not a quiet one. Fix the Playwright `deviceScaleFactor` (`1` or `2`)
   here and keep it identical across every round. Start from these **Xbox Series X|S** dev-machine
   proxies:

   | Metric (heaviest scene, production-quality settings)      | Hard vs. Provisional Limit                                                                           | Notes                                                                                                                                                                                                                         |
   | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | **p95 frame interval (`rAF` delta)** _(Hard)_             | `<= 18.0 ms`                                                                                         | 60 FPS with vsync/timer jitter margin (empty Metal page ~16.8 ms)                                                                                                                                                             |
   | **p95 main-thread work per frame (dev machine)** _(Hard)_ | `<= 8.0 ms`                                                                                          | Active CPU inside frame callback (`~12.8 ms` projected on Series X\|S Zen 2; **not** raw `rAF` delta)                                                                                                                         |
   | **Frames over `33 ms` (in `>= 20 s` run)** _(Hard)_       | `<= 2–3`                                                                                             | Prevents shader/GC hitches                                                                                                                                                                                                    |
   | **Draw calls (3D)** _(Provisional proxy)_                 | `<= 450` (start from baseline; tighten if main-thread nears `8.0 ms`)                                | CPU/ANGLE bound; use instancing/`ThinInstance`/merging for repeated props                                                                                                                                                     |
   | **Active triangles (3D)** _(Provisional proxy)_           | `<= 600,000` (static/instanced)                                                                      | Series S/X RDNA 2 handles high static geometry easily; use LODs only when GPU/load time needs it                                                                                                                              |
   | **Lighting (3D)** _(Provisional proxy)_                   | `<= 4` forward lights/mesh default (`<= 6` hero) OR `includedOnlyMeshes` / `ClusteredLightContainer` | Always `.setEnabled(false)` unused dynamic lights; never treat 4 scene lights as a hard hardware cap                                                                                                                          |
   | **Decoded GPU texture memory** _(Provisional proxy)_      | `<= 320 MB` RGBA8+mips (or higher effective res via KTX2/BCn)                                        | Count decoded GPU bytes, not `.glb` file size; keep well clear of WebView2 renderer OOM                                                                                                                                       |
   | **Cold scene load time** _(Hard for 3D)_                  | `<= 5,000 ms`, `0` post-load shader freezes (first 5s)                                               | Use `src/shared/babylonLoading.ts` (`createBabylonStartupSession`, `runConcurrentQueue`, `runWideFovShaderWarmup`, `muteSceneForLoading`, `createFrameYielder`) + `blockMaterialDirtyMechanism` around biome/atmosphere swaps |
   - **3D vs 2D metrics:** `draw calls (3D)`, `active triangles`, and `lighting (3D)` apply only to
     3D Babylon.js games. For 2D Excalibur games, record them as `null`
     (`"2D Excalibur (not applicable)"`) and budget active actors/pools, room redraws, and decoded
     sprite/canvas texture MB instead.
   - All limits above are **provisional dev-machine proxies** for **Xbox Series X|S**. Nothing in
     this repo measures a real Xbox console.

2. **Matched shots.** Pick 6–8 images from `refs/` covering the main gameplay view, a hero
   character or enemy, a hero weapon or vehicle, two environments, and combat VFX. For each, specify
   the debug setup that reproduces its subject, framing, camera distance, and time of day. Prefer
   gameplay frames over key art. Do not swap in an easier reference later.

3. **Hero slice.** Before mass-producing assets, finish one hero asset and one complete scene to the
   intended quality, inside the budget. Run both gates on it. Its blind score is the first evidence
   of what is achievable. If it is well below target, change the approach (asset source, texturing,
   lighting, composition) before producing the rest.

Spend the budget where it shows. Silhouette, lighting, IBL, shadows, tone mapping/bloom, baked
textures, fog, composition, and set dressing usually change the picture more per millisecond than
brute-force unbatched draw calls. Use instancing, LODs, texture atlases, and **always set
`"textureCompression": "auto"` in `assets-src/<game-id>/models.json`** for any 3D game with embedded
textures so `yarn assets3d:build` compiles them to KTX2 / Basis Universal (`BC7`/`ASTC` in GPU
VRAM, 4×–8× smaller than uncompressed RGBA8), letting you afford crisp `512–2048px` textures and
rich hero silhouettes inside budget.

## 2. Look Gate

Run on the **Hero Slice + Final/Milestone rounds** (not on every minor intermediate fix iteration),
on fresh captures stored under `<BIBLE_DIR>/rounds/r<N>/` (or `<GATE_DIR>/round-<N>/`). Keep the
Blind Visual Judge **strictly separate** from the regular Independent Visual / Parity Judge—never
combine them into one subagent.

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

## 3. Performance, Cold-Load & Shader-Warmup Gate

Run on every Hero Slice, milestone, and final round on the same build that produced the captures,
and again after any later rendering or asset change. Use the shared measurement harness:

```bash
yarn perf:gate --game <GAME_ID> --out <GATE_DIR>/round-<N>-perf.json
```

(`scripts/perf/measureGate.ts` automates the hardware Metal WebGL launch, asserts
`mode === "playing"` throughout, records both steady-state p95 and transition/deploy peak frames,
and measures decoded textures via `engine.getLoadedTexturesCache()` — never `scene.textures` alone.)

1. **Steady-State & Transition Measurement:** Play the heaviest scene for at least 20 seconds after
   a warm-up, driven by debug actions, at `1280×720` with the `deviceScaleFactor` fixed in
   `<TARGET_FILE>`. The run must prove its own scene: `yarn perf:gate` asserts `mode === "playing"`
   throughout, samples state before each top-up, and captures a proof screenshot—discard the run if
   the game ever left play, the enemy count fell below the planned minimum, or the weapon was not
   firing. Measure level changes, biome/atmosphere swaps, deploy transitions, and returns as
   separate peak-frame checks against the `33 ms` limit.
2. **Cold-Load & Shader-Warmup Gate (3D Babylon.js Mandatory):**
   - Require `src/shared/babylonLoading.ts` (`createBabylonStartupSession`, `BabylonLoadingOverlay`,
     `runConcurrentQueue`, `runWideFovShaderWarmup`, `muteSceneForLoading`, `createFrameYielder`).
   - Enforce **`coldLoadMs <= 5,000 ms`** and **`0` post-load shader-compile freezes (`> 50 ms`
     frame stall)** during the first 5 seconds of live gameplay.
   - Wrap biome, lighting, and atmosphere transitions in `scene.blockMaterialDirtyMechanism = true`
     (always restored in `finally`) to prevent mass shader recompilation spikes.
3. **Hardware-Accelerated WebGL:** Record `UNMASKED_RENDERER_WEBGL`.
   - On macOS Playwright, default headless Chromium falls back to SwiftShader—`yarn perf:gate`
     launches with `args: ["--use-gl=angle", "--use-angle=metal"]` for hardware Metal WebGL.
   - If `UNMASKED_RENDERER_WEBGL` still names SwiftShader, llvmpipe, or another software renderer,
     the frame times are not evidence: fix the launch flags and re-run.
   - Other threads may be building or testing on the same machine: take 3 runs and use the median.
     If the 3 runs disagree by more than 20%, run up to 2 extra runs; if contention persists, take
     the median of all runs and record the variance in the JSON rather than looping indefinitely.
4. **Measure Frame Interval, Main-Thread Work & Decoded Textures Accurately:**
   - **Frame interval (`p50`/`p95`/`max`):** `requestAnimationFrame` delta (`now - prev`).
   - **Main-thread work (`p95`):** active CPU time inside the frame callback (e.g., Babylon.js
     `SceneInstrumentation.frameTimeCounter` or `onBeforeRender`→`onAfterRender`, or Excalibur
     `preframe`→`postframe` `performance.now()` delta). **Never** log raw `rAF` delta as
     main-thread work (at 60 Hz vsync it stays `~16.7 ms` even on an idle page).
   - **Decoded GPU textures (3D):** Always count **`engine.getLoadedTexturesCache()`** (includes IBL
     prefilters, shadow maps, RTTs, and KTX2/internal textures)—**never** `scene.textures` alone.
5. Record to `<GATE_DIR>/round-<N>-perf.json`: renderer, scene, `deviceScaleFactor`, p50/p95/max
   frame interval, p95 main-thread work, frames over 33 ms (steady-state and transition/deploy peak),
   first-5s shader freeze count, draw calls, triangles (3D), active lights (3D), decoded texture MB
   (from `engine.getLoadedTexturesCache()`), and `coldLoadMs`, each next to its budget and the
   previous round. A metric that could not be measured (or does not apply to 2D) is `null` with a
   reason, never an estimate.
6. **PASS** needs every **budgeted** metric measured (non-`null`) and within its limit. Otherwise it
   is **NEEDS_FIX**, as a P0.

## 3B. Live-Motion & Real-Input Playtest Gate

Do **not** rely solely on `window.__GAME_DEBUG__` shortcuts and frozen still screenshots. Before
clearing a milestone or final round, verify live gameplay behavior via Playwright and unit tests:

1. **Real Keyboard + Simulated Standard Gamepad:** Drive core movement, sprint, crouch/dodge,
   primary/secondary actions, hotbar/inventory, and pause/unpause using real keyboard events and a
   simulated standard Gamepad (`mapping === "standard"`). Explicitly test **modifier/sprint chord
   collisions** (e.g., `Shift` + `WASD`, `Shift` + interact/crouch/aim, `LB`/`RB` + triggers).
2. **Save/Load Round-Trip Invariants:** Exercise save → reload/restore with edge-case payloads
   (empty/zero-count inventory slots, airborne reload or mid-cooldown state, stack/count caps, and
   monotonic `worldRevision` cache invalidation).
3. **3D Wall-Occlusion & Verticality Combat:** Verify rays, melee swings, projectiles, and AI aggro
   do not shoot or hit through solid walls/floor slabs, and properly account for vertical elevation
   deltas (stairs, platforms, cliffs).
4. **3D Live Skeletal Animation & Sub-Part Articulation:** Whenever 3D animated models (characters,
   dinos, weapons, vehicles) are added or swapped, capture motion frames and assert **live skeletal
   animation or sub-part articulation** (never rigid-mesh bobbing or baked-solid turrets/optics) and
   expose animation telemetry (active clip/bone or articulated part state) in `window.__GAME_DEBUG__`.

On failure, first remove cost that players cannot see (batching, instancing, culling, LODs, texture
compression/deduplication, unused lights). Only then reduce visuals, and re-run the look gate if you
do. **Never** raise the hard frame-time limits (`p95 frame interval <= 18.0 ms`, `p95 main-thread <=
8.0 ms`, `frames over 33 ms`) to make a build pass. If an overly tight _provisional proxy cap_
(e.g., an initial guess on triangle count, draw calls, or texture MB) is the only thing blocking a
visual upgrade while hard frame-time metrics have strong headroom (e.g., `p95 main-thread < 6.0 ms`
and `p95 frame interval <= 17.5 ms`), you may recalibrate that provisional proxy cap in
`<TARGET_FILE>` within the Xbox Series X|S guidance in Section 1 and document why.

**Real console check:** always report Xbox performance as **unverified** until the user has run the
build on their console. Never write "60 FPS on Xbox" from dev-machine numbers. Ask the user to play
the heaviest scene once, name the scene, and tighten the budget if it struggles.

## 4. The Parity Ceiling

WebGL inside an Xbox WebView cannot match every original game, so a requested target such as 90% may
be out of reach. Finish with exactly one status:

- **TARGET MET:** both gates pass and every pillar reaches the requested target.
- **CEILING REACHED:** the performance gate passes, but the blind score stops short of the target.
  This needs evidence: at least two genuinely different approaches to the largest remaining
  difference, each measured, where each either gained under 5 points or broke the **hard frame-time
  performance budget**. State whether the limit is **performance** (which measured hard metric) or
  **craft** (assets or tools we could not produce). Never blame a false/overstated WebGL limit
  (such as `4` scene lights, `120k–180k` triangles, `48–180 MB` textures, or "no post-processing")
  as a performance ceiling when hard frame times still have headroom; craft limits are not WebGL
  limits, so do not describe them as such.
  - **Realistic 3D Blind Look Craft Ceiling:** Photorealistic AAA 3D reference titles (e.g., UE5 /
    Saber Interactive captures) typically plateau around **`55–65/100`** on blind side-by-side look
    scoring in WebGL2 even with Hunyuan3D assets, KTX2 textures, CSM shadows, IBL, and ACES tone
    mapping. Recognize this craft ceiling early once two genuinely different visual approaches fail
    to gain `>= 5` points instead of burning 5–7 low-yield rounds.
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
