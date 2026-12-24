import path from "node:path";

type AssetKind = "sprite" | "spritesheet" | "preview" | "background";
type AssetFormat = "png" | "webp";
export type AnchorMode = "center" | "bottom-center" | "top-center";
type ScaleMode = "fit" | "match-base" | "cover";
type ChromaKeyColor = "none" | "auto-corner" | `#${string}`;

export interface ResolvedChromaKeyConfig {
  readonly color: ChromaKeyColor;
  readonly tolerance: number;
  readonly feather: number;
  readonly despill: number;
  readonly removeInteriorKey: boolean;
  readonly minIslandPixels: number;
}

interface ResolvedAssetFrameSpec {
  readonly source: string;
  readonly name: string;
  readonly prompt?: string;
  readonly scaleOverride: number;
  readonly offset: readonly [number, number];
}

interface ResolvedAssetAnimationSpec {
  readonly frames: readonly number[];
  readonly fps: number;
  readonly loop: boolean;
}

export interface ResolvedAssetManifestEntry {
  readonly id: string;
  readonly kind: AssetKind;
  readonly frames: readonly ResolvedAssetFrameSpec[];
  readonly cellSize: readonly [number, number];
  readonly hiDpiScale: number;
  readonly logicalSize: readonly [number, number];
  readonly padding: number;
  readonly anchor: AnchorMode;
  readonly scaleMode: ScaleMode;
  readonly chromaKey: ResolvedChromaKeyConfig;
  readonly format: AssetFormat;
  readonly columns: number;
  readonly rows: number;
  readonly bleed: boolean;
  readonly maxBytes: number;
  readonly maxSheetDimension: number;
  readonly maxVramBytes: number;
  readonly animations: Readonly<Record<string, ResolvedAssetAnimationSpec>>;
  readonly styleNotes?: string;
}

export interface ResolvedGameAssetManifest {
  readonly version: 1;
  readonly gameId: string;
  readonly styleGuide?: string;
  readonly assets: readonly ResolvedAssetManifestEntry[];
}

const VALID_KINDS: ReadonlySet<string> = new Set<AssetKind>([
  "sprite",
  "spritesheet",
  "preview",
  "background",
]);
const VALID_FORMATS: ReadonlySet<string> = new Set<AssetFormat>(["png", "webp"]);
const VALID_ANCHORS: ReadonlySet<string> = new Set<AnchorMode>([
  "center",
  "bottom-center",
  "top-center",
]);
const VALID_SCALE_MODES: ReadonlySet<string> = new Set<ScaleMode>(["fit", "match-base", "cover"]);

const ASSET_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const FRAME_NAME_PATTERN = /^[a-z][a-z0-9_-]*$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const WINDOWS_DRIVE_PREFIX = /^[a-zA-Z]:/;

const DEFAULT_SPRITE_MAX_BYTES = 256 * 1024;
const DEFAULT_BACKGROUND_MAX_BYTES = 512 * 1024;
const DEFAULT_MAX_SHEET_DIMENSION = 2048;
const HARD_MAX_SHEET_DIMENSION = 4096;
const DEFAULT_MAX_VRAM_BYTES = 16 * 1024 * 1024; // 16 MiB uncompressed RGBA (2048x2048x4)
const HARD_MAX_VRAM_BYTES = 64 * 1024 * 1024; // 64 MiB hard cap (4096x4096x4)

function isContainedRelativePath(source: string): boolean {
  if (
    source.includes("\0") ||
    path.isAbsolute(source) ||
    path.posix.isAbsolute(source) ||
    path.win32.isAbsolute(source) ||
    WINDOWS_DRIVE_PREFIX.test(source)
  ) {
    return false;
  }

  const segments = source.split(/[\\/]/);
  if (segments.some((segment) => segment === "..")) {
    return false;
  }

  const posixNormalized = path.posix.normalize(source.replace(/\\/g, "/"));
  if (
    posixNormalized === "" ||
    posixNormalized === "." ||
    posixNormalized === ".." ||
    posixNormalized.startsWith("../") ||
    path.posix.isAbsolute(posixNormalized)
  ) {
    return false;
  }

  const virtualRoot = path.resolve(path.sep, "assets-src-root");
  const resolved = path.resolve(virtualRoot, posixNormalized);
  const rel = path.relative(virtualRoot, resolved);
  return (
    rel.length > 0 &&
    rel !== "." &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertPositiveInt(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer`);
  }
  return value;
}

function assertNonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
  return value;
}

function assertFiniteRange(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label} must be a number in [${String(min)}, ${String(max)}]`);
  }
  return value;
}

function validateChromaKey(raw: unknown, kind: AssetKind, label: string): ResolvedChromaKeyConfig {
  const defaultColor: ChromaKeyColor =
    kind === "sprite" || kind === "spritesheet" ? "auto-corner" : "none";

  if (raw === undefined) {
    return {
      color: defaultColor,
      tolerance: 52,
      feather: 28,
      despill: 0.85,
      removeInteriorKey: true,
      minIslandPixels: 6,
    };
  }
  if (!isPlainRecord(raw)) {
    throw new Error(`${label}.chromaKey must be an object`);
  }

  const rawColor = raw["color"] ?? defaultColor;
  if (
    typeof rawColor !== "string" ||
    (rawColor !== "none" && rawColor !== "auto-corner" && !HEX_COLOR_PATTERN.test(rawColor))
  ) {
    throw new Error(
      `${label}.chromaKey.color must be "none", "auto-corner", or a 6-digit hex color like "#ff00ff"`,
    );
  }

  const tolerance =
    raw["tolerance"] === undefined
      ? 52
      : assertFiniteRange(raw["tolerance"], 0, 255, `${label}.chromaKey.tolerance`);
  const feather =
    raw["feather"] === undefined
      ? 28
      : assertFiniteRange(raw["feather"], 0, 128, `${label}.chromaKey.feather`);
  const despill =
    raw["despill"] === undefined
      ? 0.85
      : assertFiniteRange(raw["despill"], 0, 1, `${label}.chromaKey.despill`);
  const removeInteriorKey =
    raw["removeInteriorKey"] === undefined ? true : Boolean(raw["removeInteriorKey"]);
  if (raw["removeInteriorKey"] !== undefined && typeof raw["removeInteriorKey"] !== "boolean") {
    throw new Error(`${label}.chromaKey.removeInteriorKey must be a boolean`);
  }
  const minIslandPixels =
    raw["minIslandPixels"] === undefined
      ? 6
      : assertNonNegativeInt(raw["minIslandPixels"], `${label}.chromaKey.minIslandPixels`);

  return {
    color: rawColor as ChromaKeyColor,
    tolerance,
    feather,
    despill,
    removeInteriorKey,
    minIslandPixels,
  };
}

function validateFrames(
  rawFrames: unknown,
  kind: AssetKind,
  label: string,
): readonly ResolvedAssetFrameSpec[] {
  if (!Array.isArray(rawFrames) || rawFrames.length === 0) {
    throw new Error(`${label}.frames must be a non-empty array`);
  }
  if (kind !== "spritesheet" && rawFrames.length !== 1) {
    throw new Error(`${label}.frames must contain exactly 1 frame for kind "${kind}"`);
  }

  const seenNames = new Set<string>();
  return rawFrames.map((item, idx) => {
    const frameLabel = `${label}.frames[${String(idx)}]`;
    if (!isPlainRecord(item)) {
      throw new Error(`${frameLabel} must be an object`);
    }
    const source = item["source"];
    if (typeof source !== "string" || source.trim().length === 0) {
      throw new Error(`${frameLabel}.source must be a non-empty relative path`);
    }
    if (!isContainedRelativePath(source)) {
      throw new Error(`${frameLabel}.source must stay inside the game's assets-src directory`);
    }

    const rawName = item["name"];
    const name = rawName === undefined ? `frame_${String(idx)}` : rawName;
    if (typeof name !== "string" || !FRAME_NAME_PATTERN.test(name)) {
      throw new Error(
        `${frameLabel}.name must match ${FRAME_NAME_PATTERN.source} (got ${JSON.stringify(name)})`,
      );
    }
    if (seenNames.has(name)) {
      throw new Error(`${label} has duplicate frame name "${name}"`);
    }
    seenNames.add(name);

    const prompt = item["prompt"];
    if (prompt !== undefined && typeof prompt !== "string") {
      throw new Error(`${frameLabel}.prompt must be a string`);
    }

    const scaleOverride =
      item["scaleOverride"] === undefined
        ? 1
        : assertFiniteRange(item["scaleOverride"], 0.1, 4, `${frameLabel}.scaleOverride`);

    let offset: readonly [number, number] = [0, 0];
    if (item["offset"] !== undefined) {
      const rawOffset = item["offset"];
      if (
        !Array.isArray(rawOffset) ||
        rawOffset.length !== 2 ||
        typeof rawOffset[0] !== "number" ||
        typeof rawOffset[1] !== "number" ||
        !Number.isFinite(rawOffset[0]) ||
        !Number.isFinite(rawOffset[1])
      ) {
        throw new Error(`${frameLabel}.offset must be a [dx, dy] numeric tuple`);
      }
      offset = [Math.round(rawOffset[0]), Math.round(rawOffset[1])];
    }

    return {
      source,
      name,
      ...(prompt !== undefined ? { prompt } : {}),
      scaleOverride,
      offset,
    };
  });
}

function validateAnimations(
  rawAnimations: unknown,
  frameCount: number,
  label: string,
): Readonly<Record<string, ResolvedAssetAnimationSpec>> {
  if (rawAnimations === undefined) {
    return {};
  }
  if (!isPlainRecord(rawAnimations)) {
    throw new Error(`${label}.animations must be an object`);
  }

  const resolved: Record<string, ResolvedAssetAnimationSpec> = {};
  for (const [animName, rawSpec] of Object.entries(rawAnimations)) {
    const animLabel = `${label}.animations.${animName}`;
    if (!FRAME_NAME_PATTERN.test(animName)) {
      throw new Error(`${animLabel} has invalid animation name "${animName}"`);
    }
    if (!isPlainRecord(rawSpec)) {
      throw new Error(`${animLabel} must be an object`);
    }
    const rawFrames = rawSpec["frames"];
    if (!Array.isArray(rawFrames) || rawFrames.length === 0) {
      throw new Error(`${animLabel}.frames must be a non-empty array of frame indices`);
    }
    const frames: number[] = [];
    for (let i = 0; i < rawFrames.length; i += 1) {
      const frameIdx: unknown = rawFrames[i];
      if (
        typeof frameIdx !== "number" ||
        !Number.isInteger(frameIdx) ||
        frameIdx < 0 ||
        frameIdx >= frameCount
      ) {
        throw new Error(
          `${animLabel}.frames[${String(i)}] must be an integer in [0, ${String(frameCount - 1)}]`,
        );
      }
      frames.push(frameIdx);
    }

    const fps = assertFiniteRange(rawSpec["fps"], 0.1, 120, `${animLabel}.fps`);
    const rawLoop = rawSpec["loop"];
    if (rawLoop !== undefined && typeof rawLoop !== "boolean") {
      throw new Error(`${animLabel}.loop must be a boolean`);
    }

    resolved[animName] = {
      frames,
      fps,
      loop: rawLoop ?? true,
    };
  }

  return resolved;
}

export function validateGameAssetManifest(
  raw: unknown,
  expectedGameId: string,
): ResolvedGameAssetManifest {
  if (!isPlainRecord(raw)) {
    throw new Error(`Manifest for "${expectedGameId}" must be a JSON object`);
  }
  if (raw["version"] !== 1) {
    throw new Error(`Manifest for "${expectedGameId}" must declare "version": 1`);
  }
  const gameId = raw["gameId"];
  if (typeof gameId !== "string" || gameId !== expectedGameId) {
    throw new Error(
      `Manifest gameId "${String(gameId)}" must match directory name "${expectedGameId}"`,
    );
  }
  const styleGuide = raw["styleGuide"];
  if (styleGuide !== undefined && typeof styleGuide !== "string") {
    throw new Error(`Manifest for "${expectedGameId}" styleGuide must be a string`);
  }

  const rawAssets = raw["assets"];
  if (!Array.isArray(rawAssets) || rawAssets.length === 0) {
    throw new Error(`Manifest for "${expectedGameId}" must define a non-empty "assets" array`);
  }

  const seenIds = new Set<string>();
  const assets: ResolvedAssetManifestEntry[] = rawAssets.map((entry, idx) => {
    const label = `${expectedGameId}.assets[${String(idx)}]`;
    if (!isPlainRecord(entry)) {
      throw new Error(`${label} must be an object`);
    }

    const id = entry["id"];
    if (typeof id !== "string" || !ASSET_ID_PATTERN.test(id)) {
      throw new Error(
        `${label}.id must match ${ASSET_ID_PATTERN.source} (got ${JSON.stringify(id)})`,
      );
    }
    if (seenIds.has(id)) {
      throw new Error(`Manifest for "${expectedGameId}" has duplicate asset id "${id}"`);
    }
    seenIds.add(id);

    const kind = entry["kind"];
    if (typeof kind !== "string" || !VALID_KINDS.has(kind)) {
      throw new Error(
        `${label}.kind must be one of "sprite", "spritesheet", "preview", "background"`,
      );
    }
    const typedKind = kind as AssetKind;

    const frames = validateFrames(entry["frames"], typedKind, `${expectedGameId}:${id}`);

    const rawCellSize = entry["cellSize"];
    if (!Array.isArray(rawCellSize) || rawCellSize.length !== 2) {
      throw new Error(`${expectedGameId}:${id}.cellSize must be a [width, height] tuple`);
    }
    const cellW = assertPositiveInt(rawCellSize[0], `${expectedGameId}:${id}.cellSize[0]`);
    const cellH = assertPositiveInt(rawCellSize[1], `${expectedGameId}:${id}.cellSize[1]`);

    const hiDpiScale =
      entry["hiDpiScale"] === undefined
        ? 2
        : assertFiniteRange(entry["hiDpiScale"], 1, 4, `${expectedGameId}:${id}.hiDpiScale`);

    let logicalSize: readonly [number, number] = [
      Math.round((cellW / hiDpiScale) * 100) / 100,
      Math.round((cellH / hiDpiScale) * 100) / 100,
    ];
    if (entry["logicalSize"] !== undefined) {
      const rawLogical = entry["logicalSize"];
      if (!Array.isArray(rawLogical) || rawLogical.length !== 2) {
        throw new Error(`${expectedGameId}:${id}.logicalSize must be a [width, height] tuple`);
      }
      const lw = assertFiniteRange(
        rawLogical[0],
        1,
        4096,
        `${expectedGameId}:${id}.logicalSize[0]`,
      );
      const lh = assertFiniteRange(
        rawLogical[1],
        1,
        4096,
        `${expectedGameId}:${id}.logicalSize[1]`,
      );
      logicalSize = [lw, lh];
    }

    const defaultPadding = typedKind === "sprite" || typedKind === "spritesheet" ? 4 : 0;
    const padding =
      entry["padding"] === undefined
        ? defaultPadding
        : assertNonNegativeInt(entry["padding"], `${expectedGameId}:${id}.padding`);
    if (padding * 2 >= cellW || padding * 2 >= cellH) {
      throw new Error(
        `${expectedGameId}:${id}.padding (${String(padding)}) leaves no drawable area inside ${String(cellW)}x${String(cellH)}`,
      );
    }

    const rawAnchor = entry["anchor"] ?? "center";
    if (typeof rawAnchor !== "string" || !VALID_ANCHORS.has(rawAnchor)) {
      throw new Error(
        `${expectedGameId}:${id}.anchor must be "center", "bottom-center", or "top-center"`,
      );
    }

    const defaultScaleMode: ScaleMode =
      typedKind === "spritesheet" ? "match-base" : typedKind === "sprite" ? "fit" : "cover";
    const rawScaleMode = entry["scaleMode"] ?? defaultScaleMode;
    if (typeof rawScaleMode !== "string" || !VALID_SCALE_MODES.has(rawScaleMode)) {
      throw new Error(`${expectedGameId}:${id}.scaleMode must be "fit", "match-base", or "cover"`);
    }

    const chromaKey = validateChromaKey(entry["chromaKey"], typedKind, `${expectedGameId}:${id}`);

    const rawFormat = entry["format"] ?? "png";
    if (typeof rawFormat !== "string" || !VALID_FORMATS.has(rawFormat)) {
      throw new Error(`${expectedGameId}:${id}.format must be "png" or "webp"`);
    }

    const columns =
      entry["columns"] === undefined
        ? frames.length
        : assertPositiveInt(entry["columns"], `${expectedGameId}:${id}.columns`);
    if (columns > frames.length) {
      throw new Error(
        `${expectedGameId}:${id}.columns (${String(columns)}) cannot exceed frame count (${String(frames.length)})`,
      );
    }
    const rows = Math.ceil(frames.length / columns);

    const defaultBleed = typedKind === "preview" || typedKind === "background";
    const rawBleed = entry["bleed"];
    if (rawBleed !== undefined && typeof rawBleed !== "boolean") {
      throw new Error(`${expectedGameId}:${id}.bleed must be a boolean`);
    }
    const bleed = rawBleed ?? defaultBleed;

    const defaultMaxBytes =
      typedKind === "preview" || typedKind === "background"
        ? DEFAULT_BACKGROUND_MAX_BYTES
        : DEFAULT_SPRITE_MAX_BYTES;
    const maxBytes =
      entry["maxBytes"] === undefined
        ? defaultMaxBytes
        : assertPositiveInt(entry["maxBytes"], `${expectedGameId}:${id}.maxBytes`);

    const maxSheetDimension =
      entry["maxSheetDimension"] === undefined
        ? DEFAULT_MAX_SHEET_DIMENSION
        : assertPositiveInt(
            entry["maxSheetDimension"],
            `${expectedGameId}:${id}.maxSheetDimension`,
          );
    if (maxSheetDimension > HARD_MAX_SHEET_DIMENSION) {
      throw new Error(
        `${expectedGameId}:${id}.maxSheetDimension (${String(maxSheetDimension)}) cannot exceed ${String(HARD_MAX_SHEET_DIMENSION)}px`,
      );
    }

    const maxVramBytes =
      entry["maxVramBytes"] === undefined
        ? DEFAULT_MAX_VRAM_BYTES
        : assertPositiveInt(entry["maxVramBytes"], `${expectedGameId}:${id}.maxVramBytes`);
    if (maxVramBytes > HARD_MAX_VRAM_BYTES) {
      throw new Error(
        `${expectedGameId}:${id}.maxVramBytes (${String(maxVramBytes)}) cannot exceed ${String(HARD_MAX_VRAM_BYTES)} bytes`,
      );
    }

    const sheetWidth = columns * cellW;
    const sheetHeight = rows * cellH;
    if (sheetWidth > maxSheetDimension || sheetHeight > maxSheetDimension) {
      throw new Error(
        `${expectedGameId}:${id} sheet dimensions ${String(sheetWidth)}x${String(sheetHeight)} exceed maxSheetDimension (${String(maxSheetDimension)}px)`,
      );
    }

    const vramBytes = sheetWidth * sheetHeight * 4;
    if (vramBytes > maxVramBytes) {
      throw new Error(
        `${expectedGameId}:${id} uncompressed RGBA VRAM footprint (${String(vramBytes)} bytes) exceeds maxVramBytes (${String(maxVramBytes)} bytes)`,
      );
    }

    const animations = validateAnimations(
      entry["animations"],
      frames.length,
      `${expectedGameId}:${id}`,
    );

    const styleNotes = entry["styleNotes"];
    if (styleNotes !== undefined && typeof styleNotes !== "string") {
      throw new Error(`${expectedGameId}:${id}.styleNotes must be a string`);
    }

    return {
      id,
      kind: typedKind,
      frames,
      cellSize: [cellW, cellH],
      hiDpiScale,
      logicalSize,
      padding,
      anchor: rawAnchor as AnchorMode,
      scaleMode: rawScaleMode as ScaleMode,
      chromaKey,
      format: rawFormat as AssetFormat,
      columns,
      rows,
      bleed,
      maxBytes,
      maxSheetDimension,
      maxVramBytes,
      animations,
      ...(styleNotes !== undefined ? { styleNotes } : {}),
    };
  });

  return {
    version: 1,
    gameId,
    ...(styleGuide !== undefined ? { styleGuide } : {}),
    assets,
  };
}
