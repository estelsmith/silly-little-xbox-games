# Asset Manifest Schema Reference (`assets-src/<game-id>/manifest.json`)

Every game that uses compiled 2D raster assets declares `assets-src/<game-id>/manifest.json`,
validated strictly by [manifest.ts](../../../../scripts/assets/manifest.ts).

## Top-Level Structure

```json
{
  "version": 1,
  "gameId": "hoppers-crossing",
  "styleGuide": "Vibrant top-down 2D arcade cartoon, bold dark outlines, high couch readability.",
  "assets": [
    {
      "id": "frog",
      "kind": "spritesheet",
      "cellSize": [112, 112],
      "hiDpiScale": 2,
      "padding": 4,
      "anchor": "center",
      "scaleMode": "match-base",
      "format": "png",
      "chromaKey": {
        "color": "#ff00ff",
        "tolerance": 54,
        "feather": 28,
        "despill": 0.9,
        "removeInteriorKey": true,
        "minIslandPixels": 8
      },
      "frames": [
        { "name": "idle", "source": "frog-idle.raw.png", "prompt": "..." },
        { "name": "crouch", "source": "frog-crouch.raw.png", "prompt": "..." },
        { "name": "leap", "source": "frog-leap.raw.png", "prompt": "..." }
      ],
      "animations": {
        "idle": { "frames": [0, 1], "fps": 2.5, "loop": true },
        "hop": { "frames": [1, 2, 0], "fps": 18, "loop": false }
      }
    }
  ]
}
```

## Field Reference

| Field                        | Required | Default                                                          | Description                                                                                                                 |
| :--------------------------- | :------- | :--------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- |
| `version`                    | Yes      | —                                                                | Must be `1`.                                                                                                                |
| `gameId`                     | Yes      | —                                                                | Must match folder names `assets-src/<gameId>/` and `src/games/<gameId>/`.                                                   |
| `styleGuide`                 | No       | —                                                                | Game-level art direction notes for provenance and regeneration.                                                             |
| `assets[].id`                | Yes      | —                                                                | Lowercase kebab-case identifier (`/^[a-z][a-z0-9-]*$/`), unique per game. Generates `<id>.<format>` and `<UPPER_ID>_ASSET`. |
| `assets[].kind`              | Yes      | —                                                                | `"sprite"` (1 frame), `"spritesheet"` (1+ frames), `"preview"` (1 frame), or `"background"` (1 frame).                      |
| `assets[].cellSize`          | Yes      | —                                                                | `[width, height]` output pixel size per cell (use `2×` logical size for HiDPI).                                             |
| `assets[].hiDpiScale`        | No       | `2`                                                              | Supersampling scale (`1..4`). Used to derive default `logicalSize`.                                                         |
| `assets[].logicalSize`       | No       | `cellSize / hiDpiScale`                                          | Logical Excalibur render dimensions `[width, height]`.                                                                      |
| `assets[].padding`           | No       | `4` (sprites), `0` (bg/preview)                                  | Inner transparent safety margin in pixels around each cell.                                                                 |
| `assets[].anchor`            | No       | `"center"`                                                       | `"center"`, `"bottom-center"`, or `"top-center"`.                                                                           |
| `assets[].scaleMode`         | No       | `"match-base"` (sheet), `"fit"` (sprite), `"cover"` (bg/preview) | `"match-base"` applies one shared scale across all frames to preserve relative proportions.                                 |
| `assets[].format`            | No       | `"png"`                                                          | `"png"` (lossless) or `"webp"` (lossless).                                                                                  |
| `assets[].columns`           | No       | `frames.length`                                                  | Grid column count (defaults to a single horizontal strip).                                                                  |
| `assets[].bleed`             | No       | `false` (sprites), `true` (bg/preview)                           | If `false`, `assets:check` fails when opaque pixels touch the 1px outer cell border.                                        |
| `assets[].maxBytes`          | No       | `262144` (sprites), `524288` (bg/preview)                        | Max compiled output file size in bytes.                                                                                     |
| `assets[].maxSheetDimension` | No       | `2048` (hard cap `4096`)                                         | Maximum compiled sprite-sheet width or height in pixels (`columns * cellSize[0]` and `rows * cellSize[1]`).                 |
| `assets[].maxVramBytes`      | No       | `16777216` (16 MiB; hard cap `67108864` / 64 MiB)                | Maximum uncompressed RGBA GPU VRAM footprint (`sheetWidth * sheetHeight * 4`) enforced by `assets:build` / `assets:check`.  |
| `assets[].frames[]`          | Yes      | —                                                                | Ordered frame specs: `{ source, name?, prompt?, scaleOverride?, offset? }`.                                                 |
| `assets[].animations`        | No       | `{}`                                                             | Map of animation names to `{ frames: number[], fps: number, loop?: boolean }`.                                              |
| `assets[].styleNotes`        | No       | —                                                                | Optional per-asset art direction notes for provenance and consistency.                                                      |

## Chroma-Key Options (`assets[].chromaKey`)

| Field               | Default                                          | Description                                                                             |
| :------------------ | :----------------------------------------------- | :-------------------------------------------------------------------------------------- |
| `color`             | `"auto-corner"` (sprites), `"none"` (bg/preview) | `"none"`, `"auto-corner"`, or `"#rrggbb"`.                                              |
| `tolerance`         | `52`                                             | RGB Euclidean distance fully keyed to `alpha = 0` (`0..255`).                           |
| `feather`           | `28`                                             | Soft anti-aliased transition band above `tolerance` (`0..128`).                         |
| `despill`           | `0.85`                                           | Edge halo decontamination strength (`0..1`).                                            |
| `removeInteriorKey` | `true`                                           | Also clears enclosed pure-key gaps (e.g., between arms/legs) within `0.65 * tolerance`. |
| `minIslandPixels`   | `6`                                              | Clears disconnected stray noise specks smaller than N pixels.                           |
