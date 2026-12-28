---
name: 3d-game-assets
description: >-
  Reproducible 3D model creation, editing, and glTF (.glb) compilation pipeline using headless
  Blender for Silly Little Xbox Games. Use this skill whenever creating, editing, importing,
  optimizing, or previewing 3D models (.py Blender generators, .blend files, or .glb/.gltf assets)
  for any Babylon.js game in src/games/.
---

# 3D Game Assets & Headless Blender Pipeline

This workspace uses a two-stage 3D asset workflow powered by headless **Blender** (locally via
`mise` or `BLENDER_BIN`) and pure-Node glTF binary validation in CI (`yarn assets3d:check`):

1. **Authoring (local):** Place procedural Blender Python scripts (`.py`), `.blend` files, or raw
   external `.glb`/`.gltf` meshes under `assets-src/<game-id>/models/` and declare build/budget
   rules in `assets-src/<game-id>/models.json`.
2. **Compilation & Visual Inspection (local):** Run `yarn assets3d:build` to execute Blender
   headlessly, normalize scale/pivot/shading, export game-ready `.glb` files into
   `src/games/<game-id>/assets/`, emit typed `models.generated.ts`, and render a 4-angle studio
   contact sheet at `assets-src/<game-id>/.preview/<id>.model.contact.png`.
3. **Verification (CI-safe, enforced in `yarn verify`):** `yarn assets3d:check` validates every
   `models.json`, parses `.glb` binaries directly in Node (no Blender required in CI), enforces
   triangle/material/byte/animation budgets, checks source-hash freshness against
   `models.generated.ts`, and blocks untracked `.glb`/`.gltf` files in `src/games/*/assets/`.

Never commit raw uncompiled `.glb` or `.gltf` files directly inside `src/games/<game-id>/assets/`—
`yarn assets3d:check` rejects any 3D model not declared in `assets-src/<game-id>/models.json`.

## Coordinate & Style Conventions

- **Blender Authoring Space:** Blender is right-handed **Z-up** with **-Y** as the default front
  camera view (`+X` right, `+Z` up). The exporter automatically converts to glTF **Y-up** (`export_yup=True`),
  where Blender `-Y` maps to glTF `+Z` (forward) and Blender `+Z` maps to glTF `+Y` (up).
- **Real-World Scale:** Author in meters (e.g., riding lawnmower ~`1.1 m` tall, character ~`1.6 m`
  tall, crate ~`1.0 m`). Use `targetHeight` or `targetMaxExtent` in `models.json` when normalizing
  external meshes.
- **Pivot Alignment:** Default `pivot: "bottom-center"` seats the model's lowest vertex cleanly at
  `y = 0` centered horizontally so placing meshes on terrain/arenas requires zero manual Y offsets.
- **Art Style Comes From the Target:** For a game based on an original, match the shapes, shading,
  and surface detail in its `refs/` images. Low-poly and flat shading are style choices for games
  that are meant to look that way, never a default for parity work.
- **Xbox 10-Foot TV Readability:** Favor strong silhouettes and clear contrast at couch distance.
- **Budget by Scene, Not Habit:** Set triangle, material, and texture budgets from the game's
  measured performance budget. Give hero assets seen up close more of it and distant or repeated
  props less (LODs, instancing, shared atlases, small textures). Baked textures and normal maps
  usually add more visible detail per millisecond than triangles, but they cost video memory: count
  decoded size, not file size. The manifest defaults are safety limits, not quality targets.

## Step-by-Step Workflow

### 1. Author or Import the Model Source

Place source files under `assets-src/<game-id>/models/`:

- **Procedural Blender Python (`.py`) — Stylized or Detailed PBR Models:** Export a
  `build_model(bpy, params)` function (no need to clear the default scene—the runner starts from an
  empty scene). Build geometry with `bmesh` / `bpy.ops.mesh`, assign named `Principled BSDF`
  materials (`Base Color`, `Roughness`, `Metallic`, plus UV-mapped/baked albedo and normal textures
  and smooth shading with `"flatShading": false` when matching realistic or detailed `refs/`), and
  keep parts cleanly named for instancing or sub-mesh animation in Babylon.js.
- **Existing `.blend` or Raw `.glb`/`.gltf`:** Reference it as `source` in `models.json`, and
  optionally attach an `editScript` (`.py` defining `edit_model(bpy, params)`) to recolor materials,
  swap/remove sub-meshes, merge geometry, or tune shading before export.

### 2. Declare the Model in `assets-src/<game-id>/models.json`

See [models-schema.md](./references/models-schema.md) for all fields and defaults:

```json
{
  "version": 1,
  "gameId": "mower-mayhem",
  "styleGuide": "Chunky low-poly suburban toys with crisp silhouettes.",
  "models": [
    {
      "id": "riding-mower",
      "kind": "vehicle",
      "source": "models/riding-mower.py",
      "pivot": "bottom-center",
      "targetHeight": 1.15,
      "flatShading": true,
      "maxTriangles": 4500,
      "maxBytes": 262144,
      "maxMaterials": 8
    }
  ]
}
```

### 3. Build & Visually Inspect

Run the Blender build pipeline (use `mise exec --` or `~/bin/mise exec --` if `blender` is managed
by `mise`):

```bash
yarn assets3d:build
```

(Or scope to a single game or asset during iteration:
`yarn assets3d:build --game <game-id> --asset <id>`.)

For standalone prototyping outside a registered game folder, render directly into a scratch folder:

```bash
yarn assets3d:render path/to/model.py --out /tmp/preview --name my-model --hero
```

**Always open and visually inspect `assets-src/<game-id>/.preview/<id>.model.contact.png` with your
file-reading tool (`read_file` / `Read`)** to verify:

- Strong, readable silhouette from all 4 angles (`3/4 FRONT`, `3/4 REAR`, `SIDE PROFILE`, `HIGH TOP`).
- Clean grounding at the studio pedestal (`pivot: "bottom-center"` rests flush with no floating or
  sinking wheels/feet).
- For parity work, a side-by-side match with the relevant `refs/` image. If it is clearly simpler,
  iterate; passing `assets3d:check` says nothing about how it looks.
- No inside-out normals, z-fighting overlaps, detached floating parts, or washed-out colors.
- Reasonable triangle count, material count, bounding box dimensions, and `.glb` size in the header.

Iterate on the `.py` script (or `editScript` / `models.json` parameters) and re-run until crisp.

### 4. Wire Into Babylon.js via `src/shared/modelAssets.ts`

Import the generated descriptor from `./assets/models.generated.ts` and wrap it with
`createManagedModelAsset(...)` from `src/shared/modelAssets.ts`:

- Importing `src/shared/modelAssets.ts` automatically registers `@babylonjs/loaders/glTF/2.0/glTFLoader`
  while keeping `@babylonjs/loaders` lazily code-split out of the launcher and 2D games.
- Call `await model.ensureLoaded()` once per scene, then `model.instantiate({ namePrefix, maxSimultaneousLights: 4, freezeWorldMatrix })`
  for cheap repeated instances.
- Always call `instance.dispose()` and `model.dispose()` in the Babylon scene's `onDispose` hook.

### 5. Verify Before Finishing

Run the full verification gate:

```bash
yarn verify:all
```

`yarn assets3d:check` (included in `yarn verify`) validates every `models.json`, `.glb` integrity,
poly/material/byte/animation budgets, `models.generated.ts` source-hash freshness, and blocks
untracked `.glb`/`.gltf` files inside `src/games/*/assets/`.
