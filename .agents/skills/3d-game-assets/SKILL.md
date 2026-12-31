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
   headlessly, normalize scale/pivot/shading, compress embedded PBR textures to **KTX2 / Basis
   Universal (`KHR_texture_basisu`)** when `textureCompression` is enabled (`"auto"`, `"uastc"`, or
   `"etc1s"` — **always enable `"textureCompression": "auto"` whenever models embed textures**,
   especially `512–2048px` maps and parity hill-climbs!), compress vertex and index data with
   **meshopt (`EXT_meshopt_compression`)** (on by default), export game-ready `.glb` files into
   `src/games/<game-id>/assets/`, emit typed `models.generated.ts`, and render a 4-angle studio
   contact sheet at `assets-src/<game-id>/.preview/<id>.model.contact.png`.
3. **Verification (CI-safe, enforced in `yarn verify`):** `yarn assets3d:check` validates every
   `models.json`, parses `.glb` binaries directly in Node (no Blender required in CI), verifies KTX2
   headers & `KHR_texture_basisu` compliance whenever `textureCompression` is enabled, decodes meshopt
   geometry and checks it against the accessor counts and bounds, enforces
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
- **Budget by Scene, Not Habit (Xbox Series X|S Target):** Set triangle, material, and texture
  budgets from the game's measured performance budget (Series S/X RDNA 2 handles `500k+` static/
  instanced triangles and `512–2048px` KTX2-compressed PBR textures cleanly when draw calls and
  main-thread work stay under budget). Give hero assets seen up close generous geometry/texture
  detail and use LODs, instancing, shared atlases, and `"textureCompression": "auto"` for repeated
  props. Count decoded GPU texture size, not `.glb` file size. The manifest defaults (`8k–10k` tris,
  `512 KB`) are only fallback defaults—override `maxTriangles` and `maxBytes` explicitly in
  `models.json` whenever hero assets need higher silhouette or texture fidelity.
- **Use KTX2 / Basis Universal for All Textured Models (`"textureCompression": "auto"`):**
  Whenever a game's `.glb` models embed albedo, normal, or metallic-roughness textures (and always
  during visual parity hill-climbs), set `"textureCompression": "auto"` (or `"etc1s"` for ultra-lean
  diffuse-heavy prop catalogs) at the top level of `assets-src/<game-id>/models.json`. The compiler
  uses slot-aware encoding (UASTC + `isNormalMap` + linear for normals, UASTC + linear for ORM,
  UASTC/RDO or ETC1S + sRGB for albedo/emissive, plus pre-baked mipmaps and Zstd supercompression)
  while automatically leaving textureless `.glb`s untouched. `src/shared/modelAssets.ts` registers
  `KHR_texture_basisu` and points Babylon.js's decoder at self-hosted WASM files under
  `public/ktx2/` (copied to `dist/ktx2/`) so Xbox Series X|S ANGLE D3D11 transcodes directly to
  hardware `BC7`/`BC1` (**4×–8× lower VRAM**) with zero external CDN requests.

- **Geometry Compression Is On by Default (`"geometryCompression": "meshopt"`):** The compiler
  (`scripts/assets3d/meshoptCompress.ts`) rounds normals (within `0.03°`), texture coordinates, and
  skin weights to a fine grid, then packs all vertex data with meshopt. Vertex positions stay exact:
  overlapping parts in the same plane would otherwise swap which one shows. Triangles, vertex
  order, node transforms, pivots, skins, and animation data are unchanged, and Babylon still
  hands game code plain `Float32Array`s, so merging, instancing, and direct vertex reads work as
  before. The decoder is self-hosted in `public/meshopt/`. When only the compression step is out of
  date, `yarn assets3d:build` recompresses the existing `.glb` instead of re-running Blender. Set
  `"geometryCompression": "none"` on a model if a close-up ever shows a problem. Blender cannot open
  a compressed `.glb`: edit the source in `assets-src/`, never the compiled file.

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
- **Image-to-3D via Hunyuan3D-2.1-mlx (Hero Organic / Complex Props & Creatures):** For organic
  creatures, characters, or complex sculpted props where procedural `bmesh` alone is too simple,
  generate clean concept art on a flat neutral backdrop and run **Hunyuan3D-2.1-mlx** locally to
  produce a raw `.glb` in `assets-src/<game-id>/models/`. Always clean, decimate, re-orient, fix
  materials/UVs, and normalize scale/pivot via an `editScript` (or wrapper `.py`) using the shared
  cleanup helpers below, and enable `"textureCompression": "auto"` in `models.json` before
  compiling with `yarn assets3d:build`.
- **Skeletal Auto-Rigging Best Practices:** **Avoid `ARMATURE_AUTO`** (`bpy.ops.object.parent_set(type='ARMATURE_AUTO')`)—Blender's
  heat-bone weighting frequently fails on non-manifold, multi-part, or AI-generated meshes and leaks
  weights across limbs. Instead, use deterministic capsule/distance skinning via
  `scripts/assets3d/helpers/auto_rig.py`, author named NLA animation clips (`idle`, `walk`, `run`,
  `attack`, etc.), and declare `"exportAnimations": true` plus `"requiredAnimations": [...]` in
  `models.json`.
- **Shared Blender Python Helpers (`scripts/assets3d/helpers/`):** Import these reusable modules
  from your `.py` generators and `editScript`s (and list any custom local helper files in
  `extraHashDeps` when needed so `@source-hash` tracks edits):
  - `ai_mesh_cleanup.py`: Mesh cleanup, loose-part/degenerate-face removal, decimation, orientation,
    and material/texture normalization for Hunyuan3D-2.1-mlx and other imported `.glb` meshes.
  - `pbr_textures.py`: Procedural PBR texture generation, UV unwrapping, and albedo/normal/roughness
    baking helpers.
  - `speedtree_foliage.py`: Layered branch clusters, canopy foliage cards, outward vertex-normal
    smoothing, and `doubleSidedMaterials`-ready leaf meshes.
  - `auto_rig.py`: Deterministic capsule skinning + NLA clip authoring for rigged characters and
    creatures without `ARMATURE_AUTO`.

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

- Importing `src/shared/modelAssets.ts` automatically registers `@babylonjs/loaders/glTF/2.0/glTFLoader`,
  `KHR_materials_emissive_strength`, `KHR_texture_basisu` (with self-hosted `public/ktx2/`
  transcoders), and `EXT_meshopt_compression` (with the self-hosted `public/meshopt/` decoder) while keeping `@babylonjs/loaders` lazily code-split out of the launcher and 2D games.
- **Set `maxSimultaneousLights` on `createManagedModelAsset(...)`, NOT on `model.instantiate(...)`:**
  Pass `{ maxSimultaneousLights: 4 }` to `createManagedModelAsset(asset, scene, { maxSimultaneousLights: 4 })`,
  call `await model.ensureLoaded()` once per scene, then call `model.instantiate({ namePrefix, freezeWorldMatrix })`
  for cheap GPU instancing. **Warning:** passing a differing `maxSimultaneousLights` to
  `model.instantiate(...)` forces `doNotInstantiate: true` (deep mesh cloning + cloned material
  variants) because Babylon `InstancedMesh` shares its source mesh's material, silently breaking
  instancing and inflating draw calls!
- **Textureless PBR Optimization & Material Freezing (`createManagedModelAsset` options):**
  - `optimizeTexturelessPbr` (defaults to `true` when using the default glTF loader): automatically
    converts untextured solid-color glTF `PBRMaterial`s into deduplicated scene-level
    `StandardMaterial`s to eliminate PBR shader compilation and BRDF LUT overhead. Pass
    `{ optimizeTexturelessPbr: false }` to opt out on untextured metallic/IBL meshes that need full
    PBR environment reflections.
  - `freezeMaterials`: `true` freezes all converted `StandardMaterial`s, `false` freezes none, and
    `undefined` (default) freezes only pure-emissive unlit materials (`disableLighting = true`).
- Always call `instance.dispose()` and `model.dispose()` in the Babylon scene's `onDispose` hook.

### 5. Verify Before Finishing

Run the full verification gate:

```bash
yarn verify:all
```

`yarn assets3d:check` (included in `yarn verify`) validates every `models.json`, `.glb` integrity,
poly/material/byte/animation budgets, `models.generated.ts` source-hash freshness, and blocks
untracked `.glb`/`.gltf` files inside `src/games/*/assets/`.
