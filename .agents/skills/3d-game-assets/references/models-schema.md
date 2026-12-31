# 3D Model Manifest Schema Reference (`assets-src/<game-id>/models.json`)

Every game that uses compiled 3D `.glb` models declares `assets-src/<game-id>/models.json`,
validated strictly by [manifest.ts](../../../../scripts/assets3d/manifest.ts).

## Top-Level Structure

```json
{
  "version": 1,
  "gameId": "mower-mayhem",
  "styleGuide": "Chunky low-poly suburban toys with crisp flat-shaded silhouettes.",
  "textureCompression": "auto",
  "models": [
    {
      "id": "riding-mower",
      "kind": "vehicle",
      "source": "models/riding-mower.py",
      "pivot": "bottom-center",
      "targetHeight": 1.15,
      "facingRotationDeg": 0,
      "decimateRatio": 1,
      "flatShading": true,
      "exportAnimations": false,
      "maxTriangles": 4500,
      "maxBytes": 262144,
      "maxMaterials": 8,
      "requiredAnimations": [],
      "params": {
        "paintColor": "#d92b2b"
      },
      "styleNotes": "Red deck, yellow seat, black knobby tires, chrome steering column."
    }
  ]
}
```

## Field Reference

| Field                           | Required | Default                                      | Description                                                                                                                                                                                                                                                              |
| :------------------------------ | :------- | :------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                       | Yes      | —                                            | Must be `1`.                                                                                                                                                                                                                                                             |
| `gameId`                        | Yes      | —                                            | Must match folder names `assets-src/<gameId>/` and `src/games/<gameId>/`.                                                                                                                                                                                                |
| `styleGuide`                    | No       | —                                            | Game-level 3D art direction notes for consistency.                                                                                                                                                                                                                       |
| `textureCompression`            | No       | `"none"`                                     | Default KTX2 / Basis Universal texture compression for all textured models: `"none"`, `"auto"` (recommended: UASTC+RDO/Zstd albedo + UASTC linear normal/ORM), `"uastc"`, or `"etc1s"` (ETC1S albedo + UASTC linear normal/ORM). Textureless `.glb`s are left untouched. |
| `geometryCompression`           | No       | `"meshopt"`                                  | Default geometry compression: `"meshopt"` (`EXT_meshopt_compression`, float attributes and vertex order kept) or `"none"`.                                                                                                                                               |
| `models[].id`                   | Yes      | —                                            | Lowercase kebab-case identifier (`/^[a-z][a-z0-9-]*$/`), unique per game. Generates `<id>.glb` and `<UPPER_ID>_MODEL`.                                                                                                                                                   |
| `models[].kind`                 | Yes      | —                                            | `"prop"`, `"vehicle"`, `"character"`, or `"environment"`.                                                                                                                                                                                                                |
| `models[].source`               | Yes      | —                                            | Relative path inside `assets-src/<gameId>/` ending in `.py`, `.blend`, `.glb`, or `.gltf`.                                                                                                                                                                               |
| `models[].editScript`           | No       | —                                            | Optional relative `.py` script defining `edit_model(bpy, params)` run after opening/importing `source`.                                                                                                                                                                  |
| `models[].pivot`                | No       | `"bottom-center"`                            | `"bottom-center"` (base rests on `y = 0`), `"center"` (centered on origin), or `"preserve"`.                                                                                                                                                                             |
| `models[].targetHeight`         | No       | —                                            | Uniformly scales model so world height equals N meters. Mutually exclusive with `targetMaxExtent`.                                                                                                                                                                       |
| `models[].targetMaxExtent`      | No       | —                                            | Uniformly scales model so largest axis extent equals N meters. Mutually exclusive with `targetHeight`.                                                                                                                                                                   |
| `models[].facingRotationDeg`    | No       | `0`                                          | Z-axis yaw rotation in degrees applied in Blender before export.                                                                                                                                                                                                         |
| `models[].decimateRatio`        | No       | `1`                                          | Collapse decimation factor in `(0, 1]` applied to meshes before export.                                                                                                                                                                                                  |
| `models[].flatShading`          | No       | `false`                                      | If `true`, sets flat polygon shading on all exported meshes for crisp low-poly facets.                                                                                                                                                                                   |
| `models[].exportAnimations`     | No       | `false`                                      | Whether to export Blender NLA/action animations into the `.glb`.                                                                                                                                                                                                         |
| `models[].textureCompression`   | No       | Manifest `textureCompression` (`"none"`)     | Optional per-model override (`"none"`, `"auto"`, `"uastc"`, or `"etc1s"`). Always use `"auto"` (or `"etc1s"`) for textured models, especially `512–2048px` maps and hill-climbs.                                                                                         |
| `models[].geometryCompression`  | No       | Manifest `geometryCompression` (`"meshopt"`) | Optional per-model override (`"meshopt"` or `"none"`), for a model whose close-up suffers from compression.                                                                                                                                                              |
| `models[].maxTriangles`         | No       | `8000` (prop), `10000` (veh/char), `25000`   | Per-model triangle budget enforced by `assets3d:build` and `assets3d:check` (fallback default only—override freely in `models.json` for high-detail hero assets on Xbox Series X\|S).                                                                                    |
| `models[].maxBytes`             | No       | `524288` (512 KB), `1048576` (env)           | Maximum `.glb` file size in bytes (fallback default only—override in `models.json` when hero models embed higher-res PBR textures).                                                                                                                                      |
| `models[].maxMaterials`         | No       | `12`                                         | Maximum PBR material count per model.                                                                                                                                                                                                                                    |
| `models[].maxTextureDimension`  | No       | `2048`                                       | Maximum width or height in pixels for any texture embedded in the compiled `.glb`, enforced by `assets3d:build` and `assets3d:check`.                                                                                                                                    |
| `models[].maxVramBytes`         | No       | Kind-based budget                            | Maximum estimated decoded GPU VRAM footprint in bytes across all embedded textures in the `.glb` (accounting for KTX2 block compression vs uncompressed RGBA), enforced by `assets3d:build` and `assets3d:check`.                                                        |
| `models[].requiredAnimations`   | No       | `[]`                                         | Animation clip names that must exist in the exported `.glb`.                                                                                                                                                                                                             |
| `models[].doubleSidedMaterials` | No       | `[]`                                         | Material names exported as double-sided (`doubleSided: true` / no backface culling), e.g., thin foliage cards, flags, or cloth panels.                                                                                                                                   |
| `models[].extraHashDeps`        | No       | `[]`                                         | Additional relative file paths inside `assets-src/<gameId>/` (such as shared Python helper modules or raw texture files) folded into `@source-hash` so `assets3d:check` catches upstream edits.                                                                          |
| `models[].params`               | No       | `{}`                                         | Plain JSON object forwarded as `params` to `build_model(bpy, params)` / `edit_model(bpy, params)`.                                                                                                                                                                       |
| `models[].styleNotes`           | No       | —                                            | Per-asset art direction notes.                                                                                                                                                                                                                                           |

## Blender Python Authoring Contract

A procedural source script (`.py`) should define:

```python
def build_model(bpy, params):
    """Create meshes and materials in the active empty scene."""
    ...
```

An optional `editScript` (`.py`) should define:

```python
def edit_model(bpy, params):
    """Modify objects/materials already loaded from source."""
    ...
```

Do not add cameras or lights in `build_model` (or if present in a `.blend`, the runner ignores them
during `.glb` export and replaces them with a standardized studio rig during contact-sheet renders).
