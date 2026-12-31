import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as prettier from "prettier";
import type { ModelPivot } from "../../src/shared/modelAssets.ts";
import { composeModelContactSheet, type TurntableViewInput } from "./contactSheet.ts";
import { auditGlbBudgets, parseGlbMetadata, type GlbInspection } from "./glbInspect.ts";
import { compressGlbTexturesToKtx2, KTX2_COMPRESSOR_VERSION } from "./ktx2Compress.ts";
import {
  auditGlbGeometry,
  compressGlbGeometry,
  MESHOPT_COMPRESSOR_VERSION,
} from "./meshoptCompress.ts";
import {
  validateGameModelManifest,
  type ResolvedGameModelManifest,
  type ResolvedModelManifestEntry,
  type TextureCompressionMode,
} from "./manifest.ts";

const MODEL_EXTENSIONS = new Set([".glb", ".gltf"]);

const REQUIRED_KTX2_PUBLIC_FILES: readonly string[] = [
  "babylon.ktx2Decoder.js",
  "uastc_astc.wasm",
  "uastc_bc7.wasm",
  "uastc_rgba8_unorm_v2.wasm",
  "uastc_rgba8_srgb_v2.wasm",
  "uastc_r8_unorm.wasm",
  "uastc_rg8_unorm.wasm",
  "msc_basis_transcoder.js",
  "msc_basis_transcoder.wasm",
  "zstddec.wasm",
];
const REQUIRED_MESHOPT_PUBLIC_FILES: readonly string[] = ["meshopt_decoder.js"];

const TURNTABLE_VIEWS: readonly { readonly slug: string; readonly label: string }[] = [
  { slug: "hero_front", label: "3/4 FRONT" },
  { slug: "hero_rear", label: "3/4 REAR" },
  { slug: "side_profile", label: "SIDE PROFILE" },
  { slug: "top_view", label: "HIGH TOP" },
];

export interface ModelPipelineRunOptions {
  readonly rootDir: string;
  readonly mode: "build" | "check";
  readonly gameFilter?: string;
  readonly assetFilter?: string;
  readonly force?: boolean;
  readonly blenderBin?: string;
  readonly ktx2PublicDir?: string;
  readonly meshoptPublicDir?: string;
}

interface ModelPipelineGameSummary {
  readonly gameId: string;
  readonly modelCount: number;
  readonly totalBytes: number;
  readonly totalTriangles: number;
  readonly outputs: readonly string[];
}

export interface ModelPipelineRunResult {
  readonly ok: boolean;
  readonly games: readonly ModelPipelineGameSummary[];
  readonly errors: readonly string[];
}

interface CompiledModelArtifact {
  readonly entry: ResolvedModelManifestEntry;
  readonly filename: string;
  readonly relativeImport: string;
  readonly sourceHash: string;
  readonly inspection: GlbInspection;
}

export interface StandaloneRenderOptions {
  readonly rootDir: string;
  readonly sourcePath: string;
  readonly outDir: string;
  readonly name?: string;
  readonly editScriptPath?: string;
  readonly pivot?: ModelPivot;
  readonly targetHeight?: number;
  readonly targetMaxExtent?: number;
  readonly facingRotationDeg?: number;
  readonly decimateRatio?: number;
  readonly flatShading?: boolean;
  readonly exportAnimations?: boolean;
  readonly textureCompression?: TextureCompressionMode;
  readonly doubleSidedMaterials?: readonly string[];
  readonly params?: Readonly<Record<string, unknown>>;
  readonly renderHero?: boolean;
  readonly blenderBin?: string;
}

export interface StandaloneRenderResult {
  readonly modelId: string;
  readonly glbPath: string;
  readonly contactSheetPath: string;
  readonly heroRenderPath?: string;
  readonly inspection: GlbInspection;
}

function toUpperSnake(id: string): string {
  return id.replace(/[^a-zA-Z0-9]+/g, "_").toUpperCase();
}

function toCamelCase(id: string): string {
  return id.replace(/-([a-z0-9])/g, (_match, char: string) => char.toUpperCase());
}

function isExecutableFile(candidate: string): boolean {
  try {
    fs.accessSync(candidate, fs.constants.X_OK);
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

export function resolveBlenderBinary(explicitBin?: string): string | null {
  const envBin = process.env["BLENDER_BIN"]?.trim();
  const candidates: string[] = [];
  if (explicitBin && explicitBin.trim().length > 0) {
    candidates.push(explicitBin.trim());
  }
  if (envBin) {
    candidates.push(envBin);
  }

  const home = os.homedir();
  const miseBlenderDir = path.join(home, ".local", "share", "mise", "installs", "blender");
  candidates.push(
    path.join(miseBlenderDir, "latest", "Blender.app", "Contents", "MacOS", "blender"),
    path.join(miseBlenderDir, "latest", "blender"),
  );
  if (fs.existsSync(miseBlenderDir)) {
    try {
      const subdirs = fs
        .readdirSync(miseBlenderDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name !== "latest")
        .map((d) => d.name)
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const sub of subdirs) {
        candidates.push(
          path.join(miseBlenderDir, sub, "Blender.app", "Contents", "MacOS", "blender"),
          path.join(miseBlenderDir, sub, "blender"),
          path.join(miseBlenderDir, sub, "bin", "blender"),
        );
      }
    } catch {
      // Ignore unreadable mise directory
    }
  }

  candidates.push(
    path.join(home, ".local", "share", "mise", "shims", "blender"),
    "/Applications/Blender.app/Contents/MacOS/blender",
    "/Applications/Blender.app/Contents/MacOS/Blender",
    "/opt/homebrew/bin/blender",
    "/usr/local/bin/blender",
    "/usr/bin/blender",
  );

  for (const candidate of candidates) {
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }

  const whichCmd = process.platform === "win32" ? "where" : "which";
  const probe = spawnSync(whichCmd, ["blender"], { encoding: "utf8" });
  if (probe.status === 0) {
    const resolved = probe.stdout.trim().split(/\r?\n/)[0]?.trim();
    if (resolved && isExecutableFile(resolved)) {
      return resolved;
    }
  }

  return null;
}

const DEFAULT_BLENDER_RUNNER_PATH = fileURLToPath(new URL("./blender_runner.py", import.meta.url));
const SOURCE_HASH_COMMENT_PATTERN = /^\/\/ @source-hash ([a-z0-9-]+):([a-z0-9]+)$/gm;

function canonicalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeJsonValue(item));
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = canonicalizeJsonValue(record[key]);
    }
    return sorted;
  }
  return value;
}

export function parseExistingSourceHashes(generatedCode: string): ReadonlyMap<string, string> {
  const hashes = new Map<string, string>();
  SOURCE_HASH_COMMENT_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SOURCE_HASH_COMMENT_PATTERN.exec(generatedCode)) !== null) {
    const id = match[1];
    const hash = match[2];
    if (id && hash) {
      hashes.set(id, hash);
    }
  }
  return hashes;
}

export function computeModelSourceHash(
  gameSrcDir: string,
  entry: ResolvedModelManifestEntry,
  runnerScriptPath: string = DEFAULT_BLENDER_RUNNER_PATH,
): string {
  const hash = crypto.createHash("sha256");
  const sortedExtraDeps =
    entry.extraHashDeps && entry.extraHashDeps.length > 0
      ? [...new Set(entry.extraHashDeps)].sort()
      : [];

  hash.update(
    JSON.stringify({
      id: entry.id,
      kind: entry.kind,
      source: entry.source,
      editScript: entry.editScript ?? null,
      pivot: entry.pivot,
      targetHeight: entry.targetHeight ?? null,
      targetMaxExtent: entry.targetMaxExtent ?? null,
      facingRotationDeg: entry.facingRotationDeg,
      decimateRatio: entry.decimateRatio,
      flatShading: entry.flatShading,
      exportAnimations: entry.exportAnimations,
      ...(entry.textureCompression !== "none"
        ? {
            textureCompression: entry.textureCompression,
            ktx2CompressorVersion: KTX2_COMPRESSOR_VERSION,
          }
        : {}),
      ...(entry.geometryCompression !== "none"
        ? {
            geometryCompression: entry.geometryCompression,
            meshoptCompressorVersion: MESHOPT_COMPRESSOR_VERSION,
          }
        : {}),
      doubleSidedMaterials: [...entry.doubleSidedMaterials].sort(),
      ...(sortedExtraDeps.length > 0 ? { extraHashDeps: sortedExtraDeps } : {}),
      params: canonicalizeJsonValue(entry.params),
    }),
  );

  if (fs.existsSync(runnerScriptPath)) {
    hash.update("\0runner\0");
    hash.update(fs.readFileSync(runnerScriptPath));
  }

  const sourcePath = path.join(gameSrcDir, entry.source);
  hash.update("\0source\0");
  hash.update(fs.readFileSync(sourcePath));

  if (entry.editScript) {
    const editPath = path.join(gameSrcDir, entry.editScript);
    hash.update("\0edit\0");
    hash.update(fs.readFileSync(editPath));
  }

  for (const dep of sortedExtraDeps) {
    const depPath = path.join(gameSrcDir, dep);
    hash.update(`\0dep:${dep}\0`);
    hash.update(fs.readFileSync(depPath));
  }

  return hash.digest("hex").slice(0, 16);
}

function invokeBlenderRunner(
  rootDir: string,
  blenderBin: string,
  config: Readonly<Record<string, unknown>>,
): void {
  const runnerPath = path.join(rootDir, "scripts", "assets3d", "blender_runner.py");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-blender-"));
  const configPath = path.join(tempDir, "config.json");

  try {
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");
    const proc = spawnSync(
      blenderBin,
      ["--background", "--factory-startup", "--python", runnerPath, "--", configPath],
      {
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    if (proc.error) {
      throw new Error(`Failed to execute Blender (${blenderBin}): ${proc.error.message}`);
    }
    if (proc.status !== 0) {
      const output = [proc.stderr, proc.stdout].filter(Boolean).join("\n").trim();
      throw new Error(`Blender exited with status ${String(proc.status)}:\n${output.slice(-2000)}`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function auditEntryGeometry(
  gameId: string,
  entry: ResolvedModelManifestEntry,
  glbBytes: Uint8Array,
): Promise<readonly string[]> {
  return auditGlbGeometry(glbBytes, {
    label: `[${gameId}] ${entry.id}`,
    requireCompression: entry.geometryCompression !== "none",
  });
}

async function readTurntableContactSheet(
  modelId: string,
  viewsDir: string,
  inspection: GlbInspection,
): Promise<Buffer> {
  const views: TurntableViewInput[] = [];
  for (const spec of TURNTABLE_VIEWS) {
    const pngPath = path.join(viewsDir, `${spec.slug}.png`);
    if (!fs.existsSync(pngPath)) {
      throw new Error(`Blender runner did not produce view render "${spec.slug}.png"`);
    }
    views.push({
      label: spec.label,
      pngBuffer: fs.readFileSync(pngPath),
    });
  }
  return composeModelContactSheet(modelId, views, inspection);
}

export async function generateModelsModuleCode(
  manifest: ResolvedGameModelManifest,
  artifacts: readonly CompiledModelArtifact[],
  rootDir: string,
): Promise<string> {
  const lines: string[] = [
    "// AUTO-GENERATED BY `yarn assets3d:build` — DO NOT EDIT MANUALLY.",
    `// Source manifest: assets-src/${manifest.gameId}/models.json`,
  ];

  for (const artifact of artifacts) {
    lines.push(`// @source-hash ${artifact.entry.id}:${artifact.sourceHash}`);
  }

  lines.push("");
  lines.push('import type { CompiledModelAsset } from "../../../shared/modelAssets.ts";');

  for (const artifact of artifacts) {
    const varName = `${toCamelCase(artifact.entry.id)}ModelUrl`;
    lines.push(`import ${varName} from ${JSON.stringify(artifact.relativeImport)};`);
  }

  lines.push("");

  for (const artifact of artifacts) {
    const { entry, inspection } = artifact;
    const exportName = `${toUpperSnake(entry.id)}_MODEL`;
    const urlVar = `${toCamelCase(entry.id)}ModelUrl`;

    lines.push(`export const ${exportName}: CompiledModelAsset = {`);
    lines.push(`  id: ${JSON.stringify(entry.id)},`);
    lines.push(`  url: ${urlVar},`);
    lines.push(`  kind: ${JSON.stringify(entry.kind)},`);
    lines.push(`  pivot: ${JSON.stringify(entry.pivot)},`);
    lines.push("  bounds: {");
    lines.push(`    width: ${String(inspection.bounds.width)},`);
    lines.push(`    height: ${String(inspection.bounds.height)},`);
    lines.push(`    depth: ${String(inspection.bounds.depth)},`);
    lines.push("  },");
    lines.push(`  triangles: ${String(inspection.triangleCount)},`);
    lines.push(`  materials: ${String(inspection.materialCount)},`);
    lines.push(`  animations: ${JSON.stringify(inspection.animationNames)},`);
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

function listModelFilesRecursive(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const found: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      found.push(...listModelFilesRecursive(full));
    } else if (entry.isFile() && MODEL_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      found.push(full);
    }
  }
  return found.sort();
}

export async function runModelAssetPipeline(
  options: ModelPipelineRunOptions,
): Promise<ModelPipelineRunResult> {
  const { rootDir, mode, gameFilter, assetFilter, force } = options;
  const assetsSrcRoot = path.join(rootDir, "assets-src");
  const gamesRoot = path.join(rootDir, "src", "games");
  const errors: string[] = [];
  const games: ModelPipelineGameSummary[] = [];

  const declaredOutputFilesByGame = new Map<string, Set<string>>();
  const failedGameIds = new Set<string>();

  const manifestGameIds: string[] = [];
  if (fs.existsSync(assetsSrcRoot)) {
    const entries = fs.readdirSync(assetsSrcRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (gameFilter && entry.name !== gameFilter) continue;
      const modelManifestPath = path.join(assetsSrcRoot, entry.name, "models.json");
      if (fs.existsSync(modelManifestPath)) {
        manifestGameIds.push(entry.name);
      }
    }
  }
  manifestGameIds.sort();

  let blenderBin: string | null = null;
  let blenderResolved = false;
  const ensureBlenderBin = (): string | null => {
    if (!blenderResolved) {
      blenderBin = resolveBlenderBinary(options.blenderBin);
      blenderResolved = true;
    }
    return blenderBin;
  };

  const checkedDecoders = new Set<string>();
  const checkDecoderPublicFiles = (
    dirName: "ktx2" | "meshopt",
    label: string,
    requiredFiles: readonly string[],
    dirOverride: string | undefined,
  ): void => {
    if (checkedDecoders.has(dirName)) {
      return;
    }
    checkedDecoders.add(dirName);
    const defaultDir = path.join(rootDir, "public", dirName);
    const shouldCheck =
      dirOverride !== undefined ||
      fs.existsSync(defaultDir) ||
      fs.existsSync(path.join(rootDir, "public")) ||
      fs.existsSync(path.join(rootDir, "package.json"));
    if (!shouldCheck) {
      return;
    }
    const decoderDir = dirOverride ?? defaultDir;
    const missing = requiredFiles.filter((file) => !fs.existsSync(path.join(decoderDir, file)));
    if (missing.length > 0) {
      errors.push(
        `Missing required self-hosted ${label} file(s) in ${path.relative(rootDir, decoderDir) || `public/${dirName}`}: ${missing.join(", ")}`,
      );
    }
  };

  for (const gameId of manifestGameIds) {
    const gameSrcDir = path.join(assetsSrcRoot, gameId);
    const gameTargetDir = path.join(gamesRoot, gameId);
    if (!fs.existsSync(gameTargetDir)) {
      errors.push(
        `assets-src/${gameId}/models.json does not match an existing game folder at src/games/${gameId}/`,
      );
      continue;
    }

    const manifestPath = path.join(gameSrcDir, "models.json");
    let manifest: ResolvedGameModelManifest;
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      manifest = validateGameModelManifest(parsed, gameId);
    } catch (err) {
      errors.push(
        `Invalid model manifest at assets-src/${gameId}/models.json: ${err instanceof Error ? err.message : String(err)}`,
      );
      failedGameIds.add(gameId);
      continue;
    }

    if (
      manifest.textureCompression !== "none" ||
      manifest.models.some((model) => model.textureCompression !== "none")
    ) {
      checkDecoderPublicFiles(
        "ktx2",
        "KTX2 decoder/WASM",
        REQUIRED_KTX2_PUBLIC_FILES,
        options.ktx2PublicDir,
      );
    }
    if (manifest.models.some((model) => model.geometryCompression !== "none")) {
      checkDecoderPublicFiles(
        "meshopt",
        "meshopt decoder",
        REQUIRED_MESHOPT_PUBLIC_FILES,
        options.meshoptPublicDir,
      );
    }

    const outAssetsDir = path.join(gameTargetDir, "assets");
    const previewDir = path.join(gameSrcDir, ".preview");
    const generatedModulePath = path.join(outAssetsDir, "models.generated.ts");

    const existingSourceHashes =
      mode === "build" && fs.existsSync(generatedModulePath)
        ? parseExistingSourceHashes(fs.readFileSync(generatedModulePath, "utf8"))
        : null;

    if (mode === "build") {
      fs.mkdirSync(outAssetsDir, { recursive: true });
      fs.mkdirSync(previewDir, { recursive: true });
    }

    const artifacts: CompiledModelArtifact[] = [];
    const declaredFiles = new Set<string>();
    const declaredPreviewFiles = new Set<string>();
    const outputs: string[] = [];
    let totalBytes = 0;
    let totalTriangles = 0;

    for (const entry of manifest.models) {
      const sourcePath = path.join(gameSrcDir, entry.source);
      if (!fs.existsSync(sourcePath)) {
        errors.push(`[${gameId}] ${entry.id}: missing source file "${entry.source}"`);
        continue;
      }
      if (entry.editScript) {
        const editPath = path.join(gameSrcDir, entry.editScript);
        if (!fs.existsSync(editPath)) {
          errors.push(`[${gameId}] ${entry.id}: missing editScript "${entry.editScript}"`);
          continue;
        }
      }
      let missingDep = false;
      for (const dep of entry.extraHashDeps ?? []) {
        const depPath = path.join(gameSrcDir, dep);
        if (!fs.existsSync(depPath)) {
          errors.push(`[${gameId}] ${entry.id}: missing extraHashDeps file "${dep}"`);
          missingDep = true;
        }
      }
      if (missingDep) {
        continue;
      }

      const filename = `${entry.id}.glb`;
      const outPath = path.join(outAssetsDir, filename);
      const previewPath = path.join(previewDir, `${entry.id}.model.contact.png`);
      const sourceHash = computeModelSourceHash(gameSrcDir, entry);

      declaredFiles.add(path.resolve(outPath));
      declaredPreviewFiles.add(path.resolve(previewPath));

      const matchesFilter = assetFilter === undefined || assetFilter === entry.id;
      // When compression is the only thing missing, compress the existing output in place: the
      // geometry is already current, and a Blender re-export could change more than its size.
      const compressInPlace =
        mode === "build" &&
        matchesFilter &&
        !force &&
        entry.geometryCompression !== "none" &&
        fs.existsSync(outPath) &&
        existingSourceHashes?.get(entry.id) ===
          computeModelSourceHash(gameSrcDir, { ...entry, geometryCompression: "none" });
      if (compressInPlace) {
        const compressed = await compressGlbGeometry(fs.readFileSync(outPath));
        const tempPath = path.join(outAssetsDir, `.${entry.id}.tmp-${String(process.pid)}.glb`);
        fs.writeFileSync(tempPath, compressed.glbBytes);
        fs.renameSync(tempPath, outPath);
      }
      const isUpToDate =
        compressInPlace ||
        (mode === "build" &&
          !force &&
          fs.existsSync(outPath) &&
          fs.existsSync(previewPath) &&
          existingSourceHashes?.get(entry.id) === sourceHash);
      const shouldBuildThisEntry = mode === "build" && matchesFilter && !isUpToDate;

      if (shouldBuildThisEntry) {
        const resolvedBlender = ensureBlenderBin();
        if (!resolvedBlender) {
          return {
            ok: false,
            games: [],
            errors: [
              "Blender executable not found. Install Blender (e.g. via mise or Homebrew) or set BLENDER_BIN.",
            ],
          };
        }

        const tempViewsDir = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-views-"));
        const tempOutPath = path.join(outAssetsDir, `.${entry.id}.tmp-${String(process.pid)}.glb`);
        try {
          invokeBlenderRunner(rootDir, resolvedBlender, {
            sourcePath,
            ...(entry.editScript
              ? { editScriptPath: path.join(gameSrcDir, entry.editScript) }
              : {}),
            outGlbPath: tempOutPath,
            viewsDir: tempViewsDir,
            pivot: entry.pivot,
            ...(entry.targetHeight !== undefined ? { targetHeight: entry.targetHeight } : {}),
            ...(entry.targetMaxExtent !== undefined
              ? { targetMaxExtent: entry.targetMaxExtent }
              : {}),
            facingRotationDeg: entry.facingRotationDeg,
            decimateRatio: entry.decimateRatio,
            flatShading: entry.flatShading,
            exportAnimations: entry.exportAnimations,
            doubleSidedMaterials: entry.doubleSidedMaterials,
            params: entry.params,
          });

          let glbBytes: Uint8Array = fs.readFileSync(tempOutPath);
          if (entry.textureCompression !== "none") {
            const compressed = await compressGlbTexturesToKtx2(glbBytes, entry.textureCompression);
            if (compressed.compressedTextures > 0) {
              glbBytes = compressed.glbBytes;
              fs.writeFileSync(tempOutPath, glbBytes);
            }
          }
          if (entry.geometryCompression !== "none") {
            glbBytes = (await compressGlbGeometry(glbBytes)).glbBytes;
            fs.writeFileSync(tempOutPath, glbBytes);
          }
          const inspection = parseGlbMetadata(glbBytes);
          const budgetErrors = [
            ...auditGlbBudgets(inspection, {
              label: `[${gameId}] ${entry.id}`,
              maxTriangles: entry.maxTriangles,
              maxBytes: entry.maxBytes,
              maxMaterials: entry.maxMaterials,
              ...(entry.maxTextureDimension !== undefined
                ? { maxTextureDimension: entry.maxTextureDimension }
                : {}),
              ...(entry.maxVramBytes !== undefined ? { maxVramBytes: entry.maxVramBytes } : {}),
              requiredAnimations: entry.requiredAnimations,
              requireKtx2: entry.textureCompression !== "none",
            }),
            ...(await auditEntryGeometry(gameId, entry, glbBytes)),
          ];
          if (budgetErrors.length > 0) {
            errors.push(...budgetErrors);
            continue;
          }

          const contactSheet = await readTurntableContactSheet(entry.id, tempViewsDir, inspection);
          fs.renameSync(tempOutPath, outPath);
          fs.writeFileSync(previewPath, contactSheet);

          artifacts.push({
            entry,
            filename,
            relativeImport: `./${filename}`,
            sourceHash,
            inspection,
          });
          outputs.push(path.relative(rootDir, outPath));
          totalBytes += inspection.byteLength;
          totalTriangles += inspection.triangleCount;
        } catch (err) {
          errors.push(
            `[${gameId}] ${entry.id}: ${err instanceof Error ? err.message : String(err)}`,
          );
        } finally {
          fs.rmSync(tempOutPath, { force: true });
          fs.rmSync(tempViewsDir, { recursive: true, force: true });
        }
      } else {
        if (!fs.existsSync(outPath)) {
          errors.push(
            `[${gameId}] Missing compiled 3D model ${path.relative(rootDir, outPath)} — run \`yarn assets3d:build\``,
          );
          continue;
        }
        try {
          const glbBytes = fs.readFileSync(outPath);
          const inspection = parseGlbMetadata(glbBytes);
          const budgetErrors = [
            ...auditGlbBudgets(inspection, {
              label: `[${gameId}] ${entry.id}`,
              maxTriangles: entry.maxTriangles,
              maxBytes: entry.maxBytes,
              maxMaterials: entry.maxMaterials,
              ...(entry.maxTextureDimension !== undefined
                ? { maxTextureDimension: entry.maxTextureDimension }
                : {}),
              ...(entry.maxVramBytes !== undefined ? { maxVramBytes: entry.maxVramBytes } : {}),
              requiredAnimations: entry.requiredAnimations,
              requireKtx2: entry.textureCompression !== "none",
            }),
            ...(await auditEntryGeometry(gameId, entry, glbBytes)),
          ];
          if (budgetErrors.length > 0) {
            errors.push(...budgetErrors);
            continue;
          }
          // When building a single --asset <id>, preserve each skipped sibling's previous
          // @source-hash so `assets3d:check` still catches unrebuilt siblings after shared .py edits.
          const preservedSourceHash =
            mode === "build" && !matchesFilter
              ? (existingSourceHashes?.get(entry.id) ?? "unbuilt")
              : sourceHash;
          artifacts.push({
            entry,
            filename,
            relativeImport: `./${filename}`,
            sourceHash: preservedSourceHash,
            inspection,
          });
          outputs.push(path.relative(rootDir, outPath));
          totalBytes += inspection.byteLength;
          totalTriangles += inspection.triangleCount;
        } catch (err) {
          errors.push(
            `[${gameId}] ${entry.id}: invalid GLB (${err instanceof Error ? err.message : String(err)})`,
          );
        }
      }
    }

    if (artifacts.length !== manifest.models.length) {
      failedGameIds.add(gameId);
      continue;
    }

    const generatedModuleSource = await generateModelsModuleCode(manifest, artifacts, rootDir);

    if (mode === "build") {
      fs.writeFileSync(generatedModulePath, generatedModuleSource, "utf8");

      if (!assetFilter) {
        for (const modelPath of listModelFilesRecursive(outAssetsDir)) {
          if (!declaredFiles.has(path.resolve(modelPath))) {
            fs.unlinkSync(modelPath);
          }
        }
        if (fs.existsSync(previewDir)) {
          for (const entry of fs.readdirSync(previewDir, { withFileTypes: true })) {
            if (entry.isFile() && entry.name.endsWith(".model.contact.png")) {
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
        `[${gameId}] Missing ${path.relative(rootDir, generatedModulePath)} — run \`yarn assets3d:build\``,
      );
    } else {
      const existingCode = fs.readFileSync(generatedModulePath, "utf8");
      if (existingCode !== generatedModuleSource) {
        errors.push(
          `[${gameId}] ${path.relative(rootDir, generatedModulePath)} is out of sync with assets-src/${gameId}/ — run \`yarn assets3d:build\``,
        );
      }
    }

    outputs.push(path.relative(rootDir, generatedModulePath));
    declaredOutputFilesByGame.set(gameId, declaredFiles);
    games.push({
      gameId,
      modelCount: artifacts.length,
      totalBytes,
      totalTriangles,
      outputs,
    });
  }

  // Guard against rogue/untracked .glb/.gltf files committed directly inside src/games/*/assets/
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
      const modelFiles = listModelFilesRecursive(assetsDir);
      const declared = declaredOutputFilesByGame.get(gameId) ?? new Set<string>();
      for (const modelPath of modelFiles) {
        if (!declared.has(path.resolve(modelPath))) {
          errors.push(
            `[${gameId}] Untracked 3D model ${path.relative(rootDir, modelPath)} is not declared in assets-src/${gameId}/models.json`,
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

export async function renderStandaloneModel(
  options: StandaloneRenderOptions,
): Promise<StandaloneRenderResult> {
  const blenderBin = resolveBlenderBinary(options.blenderBin);
  if (!blenderBin) {
    throw new Error(
      "Blender executable not found. Install Blender (e.g. via mise or Homebrew) or set BLENDER_BIN.",
    );
  }

  const absSource = path.resolve(options.sourcePath);
  if (!fs.existsSync(absSource)) {
    throw new Error(`Model source file not found: ${absSource}`);
  }

  const absOutDir = path.resolve(options.outDir);
  fs.mkdirSync(absOutDir, { recursive: true });

  const rawBase = options.name ?? path.basename(absSource, path.extname(absSource));
  const modelId = rawBase
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!modelId) {
    throw new Error(`Invalid model name: "${rawBase}"`);
  }

  const glbPath = path.join(absOutDir, `${modelId}.glb`);
  const contactSheetPath = path.join(absOutDir, `${modelId}.contact.png`);
  const heroRenderPath = options.renderHero
    ? path.join(absOutDir, `${modelId}.hero.png`)
    : undefined;

  const tempViewsDir = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-views-"));
  try {
    invokeBlenderRunner(options.rootDir, blenderBin, {
      sourcePath: absSource,
      ...(options.editScriptPath ? { editScriptPath: path.resolve(options.editScriptPath) } : {}),
      outGlbPath: glbPath,
      viewsDir: tempViewsDir,
      ...(heroRenderPath ? { heroOutPath: heroRenderPath } : {}),
      pivot: options.pivot ?? "bottom-center",
      ...(options.targetHeight !== undefined ? { targetHeight: options.targetHeight } : {}),
      ...(options.targetMaxExtent !== undefined
        ? { targetMaxExtent: options.targetMaxExtent }
        : {}),
      facingRotationDeg: options.facingRotationDeg ?? 0,
      decimateRatio: options.decimateRatio ?? 1,
      flatShading: options.flatShading ?? false,
      exportAnimations: options.exportAnimations ?? false,
      ...(options.doubleSidedMaterials && options.doubleSidedMaterials.length > 0
        ? { doubleSidedMaterials: options.doubleSidedMaterials }
        : {}),
      params: options.params ?? {},
    });

    let glbBytes: Uint8Array = fs.readFileSync(glbPath);
    const compressionMode = options.textureCompression ?? "none";
    if (compressionMode !== "none") {
      const compressed = await compressGlbTexturesToKtx2(glbBytes, compressionMode);
      if (compressed.compressedTextures > 0) {
        glbBytes = compressed.glbBytes;
        fs.writeFileSync(glbPath, glbBytes);
      }
    }
    // Previews stay uncompressed: Blender cannot reopen EXT_meshopt_compression files.
    const inspection = parseGlbMetadata(glbBytes);
    const contactSheet = await readTurntableContactSheet(modelId, tempViewsDir, inspection);
    fs.writeFileSync(contactSheetPath, contactSheet);

    return {
      modelId,
      glbPath,
      contactSheetPath,
      ...(heroRenderPath ? { heroRenderPath } : {}),
      inspection,
    };
  } finally {
    fs.rmSync(tempViewsDir, { recursive: true, force: true });
  }
}
