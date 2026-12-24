# Meccha Chameleon (`めっちゃカメレオン`)

3D camouflage hide-and-seek comedy built with **Babylon.js** for Xbox (UWP WebView2) and desktop browsers.

## Gameplay

Choose between two playable roles across **3 iconic 3D stages**:

- **Hider (`Paint & Hide`)**: You start as a bright porcelain-white marshmallow mannequin (`40s` Prep Phase). Sample nearby room surfaces with the **3D Eyedropper** (copying both color **and** gloss/roughness), paint your 6 body zones with **HSV sliders, 24 room-matched swatches, 8 pattern stamps, or direct 3D freehand brushstrokes**, fold into **8 silhouette-breaking poses** (Curled Balloon Ball, Horizontal Brick Plank, Flat Wall-Hug, Prone Sphinx, Statue, and more), and **Wall-Stick** right inside picture frames or walls. When the `75s` Hunt Phase begins, hold your nerve as the AI Seeker sweeps the room—or press **Whistle Taunt** for a `+150` Daredevil Bonus!
- **Seeker (`Hunt Chameleons`)**: Wield the splattered **Painted Shotgun** in first-person across a `90s` hunt to spot **5 AI Chameleons** blended into the scenery. Use **Inspect Zoom**, **Sonar Whistle Ping**, and watch your **6 Miss Hearts**—every miss splashes a neon paint splat on the wall!
- **Reveal Finale (`答え合わせ`)**: Every round ends with dramatic emerald/gold/crimson spotlights, celebratory rainbow neon tracers, and an itemized **S / A / B / C** score breakdown.

## Stages

1. **Grand Party Mansion** — Walnut ballroom, golden crystal chandeliers, neon balloon clusters, glossy grand piano, Green Damask gallery with ornate gold frames, and Red Brick & Laundry alcove.
2. **Indoor Barn Studio** — Theatrical soundstage with turquoise painted sky walls, hanging studio clouds, striped green turf, stacked golden hay bales, red barn facade, and studio dairy cows.
3. **Liminal Backrooms Lounge** — Mustard-olive damask wallpaper alcoves, pale cream carpet, drop-ceiling fluorescent grid, white fluted columns, warm oak dressers, velvet armchairs, and vintage coat racks.

## Controls

| Action                               | Xbox Gamepad | Keyboard / Mouse                                |
| :----------------------------------- | :----------- | :---------------------------------------------- |
| Move / Paint Reticle                 | Left Stick   | `W A S D` / Arrows                              |
| Orbit Camera / Look                  | Right Stick  | Mouse (Pointer Lock / RMB Drag in Paint Studio) |
| Jump / Climb Wall                    | `A`          | `Space`                                         |
| Crouch / Slide Wall / Flee           | `B`          | `B`                                             |
| Wall-Stick / Whistle Taunt / Undo    | `X`          | `R` / `X`                                       |
| Toggle Paint Studio                  | `Y`          | `Q`                                             |
| 3D Eyedropper Sample                 | `LB`         | `Shift`                                         |
| Pose Wheel / Quick-Fill / Sonar Ping | `RB`         | `F`                                             |
| Lock Hide Early / Inspect Zoom       | `LT`         | `E` / Right Mouse Button                        |
| Freehand 3D Paint / Fire Shotgun     | `RT`         | Left Mouse Button                               |
| Swatch & Gloss (Paint Studio)        | D-Pad        | `1`–`4`                                         |
| Pause / Close Overlay                | `Menu`       | `Esc`                                           |

## Architecture

- `simulation.ts`, `paintMath.ts`, `stages.ts`, `storage.ts`: Pure headless fixed-step simulation, perceptual camouflage scoring, stage definitions, and high-score persistence.
- `modelCatalog.ts`, `paintTexture.ts`, `worldBuilder.ts`, `entities3d.ts`: Babylon.js compiled `.glb` model catalog (10 headless Blender assets), per-chameleon UV-atlas `DynamicTexture` painter, stage builder (≤ 3 lights/stage), articulated 6-zone chameleon rigs, rainbow tracers, wall splats, and confetti pools.
- `hud.ts`: Scaled `1280×720` 10-foot TV HUD, left-docked Paint Studio, 8-pose wheel, Seeker HUD, Reveal card, and KBM/Xbox Pause guide.
- `audio.ts`: Adaptive Web Audio game-show synthesizer & SFX library.
- `sceneController.ts` & `index.ts`: `mountBabylonGame` integration, pointer lock, direct 3D mouse/gamepad painting, `GameDebugHandle`, and strict cleanup.
