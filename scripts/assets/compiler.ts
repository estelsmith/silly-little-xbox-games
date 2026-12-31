import fs from "node:fs";
import path from "node:path";
import * as prettier from "prettier";
import sharp from "sharp";
import {
  auditCellQuality,
  blitIntoCell,
  computeAnchorPlacement,
  computeOpaqueBounds,
  cropRgbaRegion,
  removeChromaKey,
  renderContactSheetOverlay,
  type PixelBounds,
} from "./imageOps.ts";
import {
  validateGameAssetManifest,
  type ResolvedAssetManifestEntry,
  type ResolvedGameAssetManifest,
} from "./manifest.ts";

const RASTER_EXTENSIONS = new Set([".png", ".webp", ".jpg", ".jpeg"]);

interface CompiledAssetArtifact {
  readonly entry: ResolvedAssetManifestEntry;
  readonly filename: string;
  readonly relativeImport: string;
  /** Encoded sheet. Only `build` needs it: `check` compares decoded pixels, and encoding is slow. */
  readonly buffer?: Buffer;
  readonly sheetRgba: Uint8Array;
  readonly sheetWidth: number;
  readonly sheetHeight: number;
  readonly contactSheetBuffer?: Buffer;
}

const DEFAULT_CHECK_RGBA_TOLERANCE = 1;

export function compareRgbaBuffers(
  actual: Uint8Array,
  expected: Uint8Array,
  maxChannelDelta = DEFAULT_CHECK_RGBA_TOLERANCE,
): { readonly matches: boolean; readonly maxDelta: number; readonly mismatchCount: number } {
  if (actual.length !== expected.length) {
    return {
      matches: false,
      maxDelta: 255,
      mismatchCount: Math.abs(actual.length - expected.length),
    };
  }
  let maxDelta = 0;
  let mismatchCount = 0;
  for (let i = 0; i < actual.length; i += 1) {
    const delta = Math.abs((actual[i] ?? 0) - (expected[i] ?? 0));
    if (delta > maxDelta) {
      maxDelta = delta;
    }
    if (delta > maxChannelDelta) {
      mismatchCount += 1;
    }
  }
  return {
    matches: mismatchCount === 0,
    maxDelta,
    mismatchCount,
  };
}

export interface PipelineRunOptions {
  readonly rootDir: string;
  readonly mode: "build" | "check";
  readonly gameFilter?: string;
  readonly assetFilter?: string;
}

interface PipelineGameSummary {
  readonly gameId: string;
  readonly assetCount: number;
  readonly totalBytes: number;
  readonly outputs: readonly string[];
}

export interface PipelineRunResult {
  readonly ok: boolean;
  readonly games: readonly PipelineGameSummary[];
  readonly errors: readonly string[];
}

interface DecodedPreparedFrame {
  readonly name: string;
  readonly source: string;
  readonly rgba: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly scaleOverride: number;
  readonly offset: readonly [number, number];
  readonly bounds: PixelBounds | null;
}

function toUpperSnake(id: string): string {
  return id.replace(/[^a-zA-Z0-9]+/g, "_").toUpperCase();
}

function toCamelCase(id: string): string {
  return id.replace(/-([a-z0-9])/g, (_match, char: string) => char.toUpperCase());
}

async function encodeImageBuffer(
  rgba: Uint8Array,
  width: number,
  height: number,
  format: "png" | "webp",
): Promise<Buffer> {
  const pipeline = sharp(rgba, {
    raw: { width, height, channels: 4 },
  });
  if (format === "webp") {
    return pipeline.webp({ lossless: true, effort: 6 }).toBuffer();
  }
  return pipeline.png({ compressionLevel: 9, effort: 10, palette: false }).toBuffer();
}

async function compileAssetEntry(
  gameSrcDir: string,
  entry: ResolvedAssetManifestEntry,
  mode: PipelineRunOptions["mode"],
): Promise<{ readonly artifact?: CompiledAssetArtifact; readonly errors: readonly string[] }> {
  const errors: string[] = [];
  const [cellW, cellH] = entry.cellSize;
  const innerW = cellW - entry.padding * 2;
  const innerH = cellH - entry.padding * 2;

  const prepared: DecodedPreparedFrame[] = [];

  for (const frame of entry.frames) {
    const rawPath = path.join(gameSrcDir, frame.source);
    if (!fs.existsSync(rawPath)) {
      errors.push(`${entry.id}/${frame.name}: missing raw source file "${frame.source}"`);
      continue;
    }

    let decoded: {
      readonly data: Buffer;
      readonly info: { readonly width: number; readonly height: number };
    };
    try {
      decoded = await sharp(rawPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    } catch (err) {
      errors.push(
        `${entry.id}/${frame.name}: failed to decode raw source "${frame.source}": ${err instanceof Error ? err.message : String(err)}`,
      );
      continue;
    }
    const rawRgba = new Uint8Array(
      decoded.data.buffer,
      decoded.data.byteOffset,
      decoded.data.length,
    );
    const cleaned = removeChromaKey(
      rawRgba,
      decoded.info.width,
      decoded.info.height,
      entry.chromaKey,
    );

    if (entry.scaleMode === "cover") {
      prepared.push({
        name: frame.name,
        source: frame.source,
        rgba: cleaned,
        width: decoded.info.width,
        height: decoded.info.height,
        scaleOverride: frame.scaleOverride,
        offset: frame.offset,
        bounds: null,
      });
      continue;
    }

    const bounds = computeOpaqueBounds(cleaned, decoded.info.width, decoded.info.height);
    if (!bounds) {
      errors.push(
        `${entry.id}/${frame.name}: image became completely transparent after chroma-key removal`,
      );
      continue;
    }

    const cropped = cropRgbaRegion(cleaned, decoded.info.width, bounds);
    prepared.push({
      name: frame.name,
      source: frame.source,
      rgba: cropped,
      width: bounds.width,
      height: bounds.height,
      scaleOverride: frame.scaleOverride,
      offset: frame.offset,
      bounds,
    });
  }

  if (errors.length > 0) {
    return { errors };
  }

  // Compute shared scale for "match-base" so every animation frame preserves real proportions
  let maxCropW = 1;
  let maxCropH = 1;
  for (const frame of prepared) {
    if (frame.width > maxCropW) maxCropW = frame.width;
    if (frame.height > maxCropH) maxCropH = frame.height;
  }
  const sharedScale = Math.min(innerW / maxCropW, innerH / maxCropH);

  const sheetWidth = entry.columns * cellW;
  const sheetHeight = entry.rows * cellH;
  const sheetRgba = new Uint8Array(sheetWidth * sheetHeight * 4);

  for (let i = 0; i < prepared.length; i += 1) {
    const frame = prepared[i];
    if (!frame) continue;

    let cellRgba: Uint8Array;
    if (entry.scaleMode === "cover") {
      const resized = await sharp(frame.rgba, {
        raw: { width: frame.width, height: frame.height, channels: 4 },
      })
        .resize(cellW, cellH, { fit: "cover", kernel: "lanczos3" })
        .ensureAlpha()
        .raw()
        .toBuffer();
      cellRgba = new Uint8Array(resized.buffer, resized.byteOffset, resized.length);
    } else {
      const baseScale =
        entry.scaleMode === "match-base"
          ? sharedScale
          : Math.min(innerW / frame.width, innerH / frame.height);
      const scale = baseScale * frame.scaleOverride;
      const targetW = Math.max(1, Math.round(frame.width * scale));
      const targetH = Math.max(1, Math.round(frame.height * scale));

      const resized = await sharp(frame.rgba, {
        raw: { width: frame.width, height: frame.height, channels: 4 },
      })
        .resize(targetW, targetH, { fit: "fill", kernel: "lanczos3" })
        .ensureAlpha()
        .raw()
        .toBuffer();
      const spriteRgba = new Uint8Array(resized.buffer, resized.byteOffset, resized.length);

      const placement = computeAnchorPlacement(
        cellW,
        cellH,
        targetW,
        targetH,
        entry.padding,
        entry.anchor,
        frame.offset,
      );
      cellRgba = blitIntoCell(spriteRgba, targetW, targetH, cellW, cellH, placement.x, placement.y);
    }

    const audit = auditCellQuality(cellRgba, cellW, cellH, {
      expectTransparency: entry.chromaKey.color !== "none",
      allowEdgeBleed: entry.bleed,
      frameLabel: `${entry.id}/${frame.name}`,
    });
    errors.push(...audit.errors);

    const col = i % entry.columns;
    const row = Math.floor(i / entry.columns);
    const ox = col * cellW;
    const oy = row * cellH;
    for (let y = 0; y < cellH; y += 1) {
      const srcStart = y * cellW * 4;
      const dstStart = ((oy + y) * sheetWidth + ox) * 4;
      sheetRgba.set(cellRgba.subarray(srcStart, srcStart + cellW * 4), dstStart);
    }
  }

  const buffer =
    mode === "build"
      ? await encodeImageBuffer(sheetRgba, sheetWidth, sheetHeight, entry.format)
      : undefined;
  if (buffer && buffer.byteLength > entry.maxBytes) {
    errors.push(
      `${entry.id}: compiled size ${String(buffer.byteLength)} bytes exceeds maxBytes budget (${String(entry.maxBytes)} bytes)`,
    );
  }

  if (errors.length > 0) {
    return { errors };
  }

  let contactSheetBuffer: Buffer | undefined;
  if (mode === "build") {
    const contactRgba = renderContactSheetOverlay(
      sheetRgba,
      sheetWidth,
      sheetHeight,
      cellW,
      cellH,
      entry.columns,
      entry.frames.length,
      entry.padding,
      entry.anchor,
    );
    contactSheetBuffer = await encodeImageBuffer(contactRgba, sheetWidth, sheetHeight, "png");
  }
  const filename = `${entry.id}.${entry.format}`;

  return {
    artifact: {
      entry,
      filename,
      relativeImport: `./${filename}`,
      ...(buffer ? { buffer } : {}),
      sheetRgba,
      sheetWidth,
      sheetHeight,
      ...(contactSheetBuffer ? { contactSheetBuffer } : {}),
    },
    errors: [],
  };
}

async function generateAssetsModuleCode(
  manifest: ResolvedGameAssetManifest,
  artifacts: readonly {
    readonly entry: ResolvedAssetManifestEntry;
    readonly relativeImport: string;
  }[],
  rootDir: string,
): Promise<string> {
  const lines: string[] = [
    "// AUTO-GENERATED BY `yarn assets:build` — DO NOT EDIT MANUALLY.",
    `// Source manifest: assets-src/${manifest.gameId}/manifest.json`,
    "",
    'import type { CompiledSpriteAsset } from "../../../shared/spriteAssets.ts";',
  ];

  for (const artifact of artifacts) {
    const varName = `${toCamelCase(artifact.entry.id)}AssetUrl`;
    lines.push(`import ${varName} from ${JSON.stringify(artifact.relativeImport)};`);
  }

  lines.push("");

  for (const artifact of artifacts) {
    const { entry } = artifact;
    const exportName = `${toUpperSnake(entry.id)}_ASSET`;
    const urlVar = `${toCamelCase(entry.id)}AssetUrl`;
    const frameNamesJson = JSON.stringify(entry.frames.map((f) => f.name));
    const animationsJson = JSON.stringify(entry.animations);

    lines.push(`export const ${exportName}: CompiledSpriteAsset = {`);
    lines.push(`  id: ${JSON.stringify(entry.id)},`);
    lines.push(`  url: ${urlVar},`);
    lines.push(`  kind: ${JSON.stringify(entry.kind)},`);
    lines.push(`  cellWidth: ${String(entry.cellSize[0])},`);
    lines.push(`  cellHeight: ${String(entry.cellSize[1])},`);
    lines.push(`  logicalWidth: ${String(entry.logicalSize[0])},`);
    lines.push(`  logicalHeight: ${String(entry.logicalSize[1])},`);
    lines.push(`  hiDpiScale: ${String(entry.hiDpiScale)},`);
    lines.push(`  columns: ${String(entry.columns)},`);
    lines.push(`  rows: ${String(entry.rows)},`);
    lines.push(`  frameCount: ${String(entry.frames.length)},`);
    lines.push(`  frameNames: ${frameNamesJson},`);
    lines.push(`  animations: ${animationsJson},`);
    lines.push("};");
    lines.push("");
  }

  const rawSource = lines.join("\n");
  const prettierConfig = await prettier.resolveConfig(path.join(rootDir, ".prettierrc.json"));
  return prettier.format(rawSource, {
    ...prettierConfig,
    parser: "typescript",
  });
}

function listRasterFilesRecursive(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const found: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      found.push(...listRasterFilesRecursive(full));
    } else if (entry.isFile() && RASTER_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      found.push(full);
    }
  }
  return found.sort();
}

export async function runAssetPipeline(options: PipelineRunOptions): Promise<PipelineRunResult> {
  const { rootDir, mode, gameFilter, assetFilter } = options;
  const assetsSrcRoot = path.join(rootDir, "assets-src");
  const gamesRoot = path.join(rootDir, "src", "games");
  const errors: string[] = [];
  const games: PipelineGameSummary[] = [];

  const declaredOutputFilesByGame = new Map<string, Set<string>>();
  const failedGameIds = new Set<string>();

  const manifestGameIds: string[] = [];
  if (fs.existsSync(assetsSrcRoot)) {
    const entries = fs.readdirSync(assetsSrcRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (gameFilter && entry.name !== gameFilter) continue;
      const manifestPath = path.join(assetsSrcRoot, entry.name, "manifest.json");
      const modelManifestPath = path.join(assetsSrcRoot, entry.name, "models.json");
      const audioManifestPath = path.join(assetsSrcRoot, entry.name, "audio.json");
      if (fs.existsSync(manifestPath)) {
        manifestGameIds.push(entry.name);
      } else if (!fs.existsSync(modelManifestPath) && !fs.existsSync(audioManifestPath)) {
        errors.push(`assets-src/${entry.name}/ is missing manifest.json`);
      }
    }
  }
  manifestGameIds.sort();

  for (const gameId of manifestGameIds) {
    const gameSrcDir = path.join(assetsSrcRoot, gameId);
    const gameTargetDir = path.join(gamesRoot, gameId);
    if (!fs.existsSync(gameTargetDir)) {
      errors.push(
        `assets-src/${gameId}/ does not match an existing game folder at src/games/${gameId}/`,
      );
      continue;
    }

    const manifestPath = path.join(gameSrcDir, "manifest.json");
    let manifest: ResolvedGameAssetManifest;
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      manifest = validateGameAssetManifest(parsed, gameId);
    } catch (err) {
      errors.push(
        `Invalid manifest at assets-src/${gameId}/manifest.json: ${err instanceof Error ? err.message : String(err)}`,
      );
      failedGameIds.add(gameId);
      continue;
    }

    const outAssetsDir = path.join(gameTargetDir, "assets");
    const previewDir = path.join(gameSrcDir, ".preview");
    const generatedModulePath = path.join(outAssetsDir, "assets.generated.ts");

    const compiledArtifacts: CompiledAssetArtifact[] = [];
    const moduleEntries: {
      readonly entry: ResolvedAssetManifestEntry;
      readonly relativeImport: string;
    }[] = [];
    const declaredFiles = new Set<string>();
    const declaredPreviewFiles = new Set<string>();
    const outputs: string[] = [];
    let totalBytes = 0;
    let entryFailed = false;

    for (const entry of manifest.assets) {
      const filename = `${entry.id}.${entry.format}`;
      const outPath = path.join(outAssetsDir, filename);
      const previewPath = path.join(previewDir, `${entry.id}.contact.png`);
      declaredFiles.add(path.resolve(outPath));
      declaredPreviewFiles.add(path.resolve(previewPath));
      moduleEntries.push({ entry, relativeImport: `./${filename}` });

      if (assetFilter !== undefined && assetFilter !== entry.id) {
        if (!fs.existsSync(outPath)) {
          errors.push(
            `[${gameId}] Missing compiled asset ${path.relative(rootDir, outPath)} — run \`yarn assets:build\``,
          );
          entryFailed = true;
        } else {
          totalBytes += fs.statSync(outPath).size;
          outputs.push(path.relative(rootDir, outPath));
        }
        continue;
      }

      const compiled = await compileAssetEntry(gameSrcDir, entry, mode);
      if (compiled.errors.length > 0 || !compiled.artifact) {
        errors.push(...compiled.errors.map((msg) => `[${gameId}] ${msg}`));
        entryFailed = true;
      } else {
        compiledArtifacts.push(compiled.artifact);
      }
    }

    if (entryFailed) {
      failedGameIds.add(gameId);
      continue;
    }

    const generatedModuleSource = await generateAssetsModuleCode(manifest, moduleEntries, rootDir);

    if (mode === "build") {
      fs.mkdirSync(outAssetsDir, { recursive: true });
      fs.mkdirSync(previewDir, { recursive: true });
    }

    for (const artifact of compiledArtifacts) {
      const outPath = path.join(outAssetsDir, artifact.filename);
      const previewPath = path.join(previewDir, `${artifact.entry.id}.contact.png`);
      outputs.push(path.relative(rootDir, outPath));

      if (artifact.buffer) {
        totalBytes += artifact.buffer.byteLength;
        fs.writeFileSync(outPath, artifact.buffer);
        if (artifact.contactSheetBuffer) {
          fs.writeFileSync(previewPath, artifact.contactSheetBuffer);
        }
      } else {
        if (!fs.existsSync(outPath)) {
          errors.push(
            `[${gameId}] Missing compiled asset ${path.relative(rootDir, outPath)} — run \`yarn assets:build\``,
          );
        } else {
          const existing = fs.readFileSync(outPath);
          totalBytes += existing.byteLength;
          if (existing.byteLength > artifact.entry.maxBytes) {
            errors.push(
              `[${gameId}] Compiled asset ${path.relative(rootDir, outPath)} (${String(existing.byteLength)} bytes) exceeds maxBytes budget (${String(artifact.entry.maxBytes)} bytes)`,
            );
          } else {
            try {
              const decoded = await sharp(existing)
                .ensureAlpha()
                .raw()
                .toBuffer({ resolveWithObject: true });
              if (
                decoded.info.width !== artifact.sheetWidth ||
                decoded.info.height !== artifact.sheetHeight
              ) {
                errors.push(
                  `[${gameId}] Compiled asset ${path.relative(rootDir, outPath)} dimensions (${String(decoded.info.width)}x${String(decoded.info.height)}) do not match expected ${String(artifact.sheetWidth)}x${String(artifact.sheetHeight)} — run \`yarn assets:build\``,
                );
              } else {
                const actualRgba = new Uint8Array(
                  decoded.data.buffer,
                  decoded.data.byteOffset,
                  decoded.data.length,
                );
                const diff = compareRgbaBuffers(actualRgba, artifact.sheetRgba);
                if (!diff.matches) {
                  errors.push(
                    `[${gameId}] Compiled asset ${path.relative(rootDir, outPath)} is out of sync with assets-src/${gameId}/ (max RGBA delta ${String(diff.maxDelta)}, ${String(diff.mismatchCount)} channel mismatches) — run \`yarn assets:build\``,
                  );
                }
              }
            } catch (err) {
              errors.push(
                `[${gameId}] Failed to decode compiled asset ${path.relative(rootDir, outPath)}: ${err instanceof Error ? err.message : String(err)} — run \`yarn assets:build\``,
              );
            }
          }
        }
      }
    }

    if (mode === "build") {
      fs.writeFileSync(generatedModulePath, generatedModuleSource, "utf8");

      if (!assetFilter) {
        for (const rasterPath of listRasterFilesRecursive(outAssetsDir)) {
          if (!declaredFiles.has(path.resolve(rasterPath))) {
            fs.unlinkSync(rasterPath);
          }
        }

        if (fs.existsSync(previewDir)) {
          for (const entry of fs.readdirSync(previewDir, { withFileTypes: true })) {
            if (entry.isFile() && entry.name.endsWith(".contact.png")) {
              const fullPath = path.resolve(path.join(previewDir, entry.name));
              if (!declaredPreviewFiles.has(fullPath)) {
                fs.unlinkSync(fullPath);
              }
            }
          }
        }
      }
    } else if (!fs.existsSync(generatedModulePath)) {
      errors.push(
        `[${gameId}] Missing ${path.relative(rootDir, generatedModulePath)} — run \`yarn assets:build\``,
      );
    } else {
      const existingCode = fs.readFileSync(generatedModulePath, "utf8");
      if (existingCode !== generatedModuleSource) {
        errors.push(
          `[${gameId}] ${path.relative(rootDir, generatedModulePath)} is out of sync — run \`yarn assets:build\``,
        );
      }
    }

    outputs.push(path.relative(rootDir, generatedModulePath));
    declaredOutputFilesByGame.set(gameId, declaredFiles);
    games.push({
      gameId,
      assetCount: compiledArtifacts.length,
      totalBytes,
      outputs,
    });
  }

  // Guard against rogue/untracked raster files committed directly inside src/games/*/assets/
  if (fs.existsSync(gamesRoot)) {
    const gameDirs = fs
      .readdirSync(gamesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => !gameFilter || name === gameFilter)
      .sort();

    for (const gameId of gameDirs) {
      if (failedGameIds.has(gameId)) {
        continue;
      }
      const assetsDir = path.join(gamesRoot, gameId, "assets");
      const rasters = listRasterFilesRecursive(assetsDir);
      const declared = declaredOutputFilesByGame.get(gameId) ?? new Set<string>();
      for (const rasterPath of rasters) {
        if (!declared.has(path.resolve(rasterPath))) {
          errors.push(
            `[${gameId}] Untracked raster asset ${path.relative(rootDir, rasterPath)} is not declared in assets-src/${gameId}/manifest.json`,
          );
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    games,
    errors,
  };
}
