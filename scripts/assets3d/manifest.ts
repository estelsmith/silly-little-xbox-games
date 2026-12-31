import path from "node:path";
import type { ModelKind, ModelPivot } from "../../src/shared/modelAssets.ts";

export type TextureCompressionMode = "none" | "auto" | "uastc" | "etc1s";
type GeometryCompressionMode = "none" | "meshopt";

export interface ResolvedModelManifestEntry {
  readonly id: string;
  readonly kind: ModelKind;
  readonly source: string;
  readonly editScript?: string;
  readonly pivot: ModelPivot;
  readonly targetHeight?: number;
  readonly targetMaxExtent?: number;
  readonly facingRotationDeg: number;
  readonly decimateRatio: number;
  readonly flatShading: boolean;
  readonly exportAnimations: boolean;
  readonly textureCompression: TextureCompressionMode;
  readonly geometryCompression: GeometryCompressionMode;
  readonly maxTriangles: number;
  readonly maxBytes: number;
  readonly maxMaterials: number;
  readonly maxTextureDimension?: number;
  readonly maxVramBytes?: number;
  readonly requiredAnimations: readonly string[];
  readonly doubleSidedMaterials: readonly string[];
  readonly extraHashDeps?: readonly string[];
  readonly params: Readonly<Record<string, unknown>>;
  readonly styleNotes?: string;
}

export interface ResolvedGameModelManifest {
  readonly version: 1;
  readonly gameId: string;
  readonly styleGuide?: string;
  readonly textureCompression: TextureCompressionMode;
  readonly geometryCompression: GeometryCompressionMode;
  readonly models: readonly ResolvedModelManifestEntry[];
}

const VALID_KINDS: ReadonlySet<string> = new Set<ModelKind>([
  "prop",
  "vehicle",
  "character",
  "environment",
]);
const VALID_PIVOTS: ReadonlySet<string> = new Set<ModelPivot>([
  "bottom-center",
  "center",
  "preserve",
]);
const VALID_SOURCE_EXTENSIONS: ReadonlySet<string> = new Set([".py", ".blend", ".glb", ".gltf"]);
const VALID_TEXTURE_COMPRESSION_MODES: ReadonlySet<string> = new Set<TextureCompressionMode>([
  "none",
  "auto",
  "uastc",
  "etc1s",
]);
const VALID_GEOMETRY_COMPRESSION_MODES: ReadonlySet<string> = new Set<GeometryCompressionMode>([
  "none",
  "meshopt",
]);

const MODEL_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const WINDOWS_DRIVE_PREFIX = /^[a-zA-Z]:/;

const DEFAULT_MAX_TRIANGLES_BY_KIND: Readonly<Record<ModelKind, number>> = {
  prop: 8000,
  vehicle: 10000,
  character: 10000,
  environment: 25000,
};

const DEFAULT_MAX_BYTES_BY_KIND: Readonly<Record<ModelKind, number>> = {
  prop: 512 * 1024,
  vehicle: 512 * 1024,
  character: 512 * 1024,
  environment: 1024 * 1024,
};

const DEFAULT_MAX_MATERIALS = 12;

export function isContainedRelativePath(source: string): boolean {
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

function assertPositiveNumber(value: unknown, fieldPath: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${fieldPath} must be a positive finite number`);
  }
  return value;
}

function assertPositiveInt(value: unknown, fieldPath: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${fieldPath} must be a positive integer`);
  }
  return value;
}

function assertTextureCompressionMode(
  value: unknown,
  fallback: TextureCompressionMode,
  fieldPath: string,
): TextureCompressionMode {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "string" || !VALID_TEXTURE_COMPRESSION_MODES.has(value)) {
    throw new Error(`${fieldPath} must be one of: none, auto, uastc, etc1s`);
  }
  return value as TextureCompressionMode;
}

function assertGeometryCompressionMode(
  value: unknown,
  fallback: GeometryCompressionMode,
  fieldPath: string,
): GeometryCompressionMode {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "string" || !VALID_GEOMETRY_COMPRESSION_MODES.has(value)) {
    throw new Error(`${fieldPath} must be one of: none, meshopt`);
  }
  return value as GeometryCompressionMode;
}

function validateModelEntry(
  raw: unknown,
  index: number,
  defaultTextureCompression: TextureCompressionMode,
  defaultGeometryCompression: GeometryCompressionMode,
): ResolvedModelManifestEntry {
  const prefix = `models[${String(index)}]`;
  if (!isPlainRecord(raw)) {
    throw new Error(`${prefix} must be an object`);
  }

  const id = raw["id"];
  if (typeof id !== "string" || !MODEL_ID_PATTERN.test(id)) {
    throw new Error(`${prefix}.id must be a kebab-case identifier (e.g. "riding-mower")`);
  }

  const kind = raw["kind"];
  if (typeof kind !== "string" || !VALID_KINDS.has(kind)) {
    throw new Error(`${prefix}.kind must be one of: prop, vehicle, character, environment`);
  }
  const typedKind = kind as ModelKind;

  const source = raw["source"];
  if (typeof source !== "string" || source.trim().length === 0) {
    throw new Error(`${prefix}.source must be a non-empty relative path`);
  }
  if (!isContainedRelativePath(source)) {
    throw new Error(`${prefix}.source ("${source}") must stay inside the game's assets-src folder`);
  }
  const sourceExt = path.extname(source).toLowerCase();
  if (!VALID_SOURCE_EXTENSIONS.has(sourceExt)) {
    throw new Error(
      `${prefix}.source ("${source}") must end with one of: .py, .blend, .glb, .gltf`,
    );
  }

  let editScript: string | undefined;
  if (raw["editScript"] !== undefined && raw["editScript"] !== null) {
    if (typeof raw["editScript"] !== "string" || raw["editScript"].trim().length === 0) {
      throw new Error(`${prefix}.editScript must be a non-empty relative path to a .py script`);
    }
    if (!isContainedRelativePath(raw["editScript"])) {
      throw new Error(
        `${prefix}.editScript ("${raw["editScript"]}") must stay inside the game's assets-src folder`,
      );
    }
    if (path.extname(raw["editScript"]).toLowerCase() !== ".py") {
      throw new Error(`${prefix}.editScript ("${raw["editScript"]}") must end with .py`);
    }
    editScript = raw["editScript"];
  }

  const rawPivot = raw["pivot"] ?? "bottom-center";
  if (typeof rawPivot !== "string" || !VALID_PIVOTS.has(rawPivot)) {
    throw new Error(`${prefix}.pivot must be one of: bottom-center, center, preserve`);
  }
  const pivot = rawPivot as ModelPivot;

  let targetHeight: number | undefined;
  if (raw["targetHeight"] !== undefined) {
    targetHeight = assertPositiveNumber(raw["targetHeight"], `${prefix}.targetHeight`);
  }

  let targetMaxExtent: number | undefined;
  if (raw["targetMaxExtent"] !== undefined) {
    targetMaxExtent = assertPositiveNumber(raw["targetMaxExtent"], `${prefix}.targetMaxExtent`);
  }

  if (targetHeight !== undefined && targetMaxExtent !== undefined) {
    throw new Error(`${prefix} cannot set both targetHeight and targetMaxExtent`);
  }

  let facingRotationDeg = 0;
  if (raw["facingRotationDeg"] !== undefined) {
    if (
      typeof raw["facingRotationDeg"] !== "number" ||
      !Number.isFinite(raw["facingRotationDeg"])
    ) {
      throw new Error(`${prefix}.facingRotationDeg must be a finite number`);
    }
    facingRotationDeg = raw["facingRotationDeg"];
  }

  let decimateRatio = 1;
  if (raw["decimateRatio"] !== undefined) {
    if (
      typeof raw["decimateRatio"] !== "number" ||
      !Number.isFinite(raw["decimateRatio"]) ||
      raw["decimateRatio"] <= 0 ||
      raw["decimateRatio"] > 1
    ) {
      throw new Error(`${prefix}.decimateRatio must be a number in (0, 1]`);
    }
    decimateRatio = raw["decimateRatio"];
  }

  const flatShading = raw["flatShading"] ?? false;
  if (typeof flatShading !== "boolean") {
    throw new Error(`${prefix}.flatShading must be a boolean`);
  }

  const exportAnimations = raw["exportAnimations"] ?? false;
  if (typeof exportAnimations !== "boolean") {
    throw new Error(`${prefix}.exportAnimations must be a boolean`);
  }

  const textureCompression = assertTextureCompressionMode(
    raw["textureCompression"],
    defaultTextureCompression,
    `${prefix}.textureCompression`,
  );
  const geometryCompression = assertGeometryCompressionMode(
    raw["geometryCompression"],
    defaultGeometryCompression,
    `${prefix}.geometryCompression`,
  );

  const maxTriangles =
    raw["maxTriangles"] === undefined
      ? DEFAULT_MAX_TRIANGLES_BY_KIND[typedKind]
      : assertPositiveInt(raw["maxTriangles"], `${prefix}.maxTriangles`);

  const maxBytes =
    raw["maxBytes"] === undefined
      ? DEFAULT_MAX_BYTES_BY_KIND[typedKind]
      : assertPositiveInt(raw["maxBytes"], `${prefix}.maxBytes`);

  const maxMaterials =
    raw["maxMaterials"] === undefined
      ? DEFAULT_MAX_MATERIALS
      : assertPositiveInt(raw["maxMaterials"], `${prefix}.maxMaterials`);

  const maxTextureDimension =
    raw["maxTextureDimension"] === undefined
      ? undefined
      : assertPositiveInt(raw["maxTextureDimension"], `${prefix}.maxTextureDimension`);

  const maxVramBytes =
    raw["maxVramBytes"] === undefined
      ? undefined
      : assertPositiveInt(raw["maxVramBytes"], `${prefix}.maxVramBytes`);

  const requiredAnimations: string[] = [];
  if (raw["requiredAnimations"] !== undefined) {
    if (!Array.isArray(raw["requiredAnimations"])) {
      throw new Error(`${prefix}.requiredAnimations must be an array of strings`);
    }
    for (let i = 0; i < raw["requiredAnimations"].length; i += 1) {
      const anim = raw["requiredAnimations"][i] as unknown;
      if (typeof anim !== "string" || anim.trim().length === 0) {
        throw new Error(`${prefix}.requiredAnimations[${String(i)}] must be a non-empty string`);
      }
      requiredAnimations.push(anim);
    }
  }

  const doubleSidedMaterials: string[] = [];
  if (raw["doubleSidedMaterials"] !== undefined) {
    if (!Array.isArray(raw["doubleSidedMaterials"])) {
      throw new Error(`${prefix}.doubleSidedMaterials must be an array of strings`);
    }
    for (let i = 0; i < raw["doubleSidedMaterials"].length; i += 1) {
      const matName = raw["doubleSidedMaterials"][i] as unknown;
      if (typeof matName !== "string" || matName.trim().length === 0) {
        throw new Error(`${prefix}.doubleSidedMaterials[${String(i)}] must be a non-empty string`);
      }
      doubleSidedMaterials.push(matName);
    }
  }

  const extraHashDeps: string[] = [];
  if (raw["extraHashDeps"] !== undefined) {
    if (!Array.isArray(raw["extraHashDeps"])) {
      throw new Error(`${prefix}.extraHashDeps must be an array of relative file paths`);
    }
    for (let i = 0; i < raw["extraHashDeps"].length; i += 1) {
      const dep = raw["extraHashDeps"][i] as unknown;
      if (typeof dep !== "string" || dep.trim().length === 0) {
        throw new Error(`${prefix}.extraHashDeps[${String(i)}] must be a non-empty relative path`);
      }
      if (!isContainedRelativePath(dep)) {
        throw new Error(
          `${prefix}.extraHashDeps[${String(i)}] ("${dep}") must stay inside the game's assets-src folder`,
        );
      }
      extraHashDeps.push(dep);
    }
  }

  let params: Readonly<Record<string, unknown>> = {};
  if (raw["params"] !== undefined) {
    if (!isPlainRecord(raw["params"])) {
      throw new Error(`${prefix}.params must be a plain object`);
    }
    params = raw["params"];
  }

  let styleNotes: string | undefined;
  if (raw["styleNotes"] !== undefined) {
    if (typeof raw["styleNotes"] !== "string") {
      throw new Error(`${prefix}.styleNotes must be a string`);
    }
    styleNotes = raw["styleNotes"];
  }

  return {
    id,
    kind: typedKind,
    source,
    ...(editScript !== undefined ? { editScript } : {}),
    pivot,
    ...(targetHeight !== undefined ? { targetHeight } : {}),
    ...(targetMaxExtent !== undefined ? { targetMaxExtent } : {}),
    facingRotationDeg,
    decimateRatio,
    flatShading,
    exportAnimations,
    textureCompression,
    geometryCompression,
    maxTriangles,
    maxBytes,
    maxMaterials,
    ...(maxTextureDimension !== undefined ? { maxTextureDimension } : {}),
    ...(maxVramBytes !== undefined ? { maxVramBytes } : {}),
    requiredAnimations,
    doubleSidedMaterials,
    ...(extraHashDeps.length > 0 ? { extraHashDeps } : {}),
    params,
    ...(styleNotes !== undefined ? { styleNotes } : {}),
  };
}

export function validateGameModelManifest(
  raw: unknown,
  expectedGameId: string,
): ResolvedGameModelManifest {
  if (!isPlainRecord(raw)) {
    throw new Error("Model manifest root must be a JSON object");
  }
  if (raw["version"] !== 1) {
    throw new Error("Model manifest version must be 1");
  }
  if (typeof raw["gameId"] !== "string" || raw["gameId"] !== expectedGameId) {
    throw new Error(
      `Model manifest gameId ("${String(raw["gameId"])}") must match directory name "${expectedGameId}"`,
    );
  }

  let styleGuide: string | undefined;
  if (raw["styleGuide"] !== undefined) {
    if (typeof raw["styleGuide"] !== "string") {
      throw new Error("Model manifest styleGuide must be a string");
    }
    styleGuide = raw["styleGuide"];
  }

  const textureCompression = assertTextureCompressionMode(
    raw["textureCompression"],
    "none",
    "Model manifest textureCompression",
  );
  const geometryCompression = assertGeometryCompressionMode(
    raw["geometryCompression"],
    "meshopt",
    "Model manifest geometryCompression",
  );

  const rawModels = raw["models"];
  if (!Array.isArray(rawModels)) {
    throw new Error("Model manifest models must be an array");
  }

  const models: ResolvedModelManifestEntry[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < rawModels.length; i += 1) {
    const entry = validateModelEntry(rawModels[i], i, textureCompression, geometryCompression);
    if (seenIds.has(entry.id)) {
      throw new Error(`Duplicate model id "${entry.id}" in manifest`);
    }
    seenIds.add(entry.id);
    models.push(entry);
  }

  return {
    version: 1,
    gameId: expectedGameId,
    ...(styleGuide !== undefined ? { styleGuide } : {}),
    textureCompression,
    geometryCompression,
    models,
  };
}
