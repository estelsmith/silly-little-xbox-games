import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { runAssetPipeline } from "../scripts/assets/compiler.ts";
import {
  computeModelSourceHash,
  generateModelsModuleCode,
  resolveBlenderBinary,
  runModelAssetPipeline,
} from "../scripts/assets3d/compiler.ts";
import { composeModelContactSheet } from "../scripts/assets3d/contactSheet.ts";
import { auditGlbBudgets, parseGlbMetadata } from "../scripts/assets3d/glbInspect.ts";
import {
  isContainedRelativePath,
  validateGameModelManifest,
} from "../scripts/assets3d/manifest.ts";

function buildSyntheticGlb(gltfJson: Record<string, unknown>, binPayload?: Uint8Array): Buffer {
  const jsonText = JSON.stringify(gltfJson);
  const rawJsonBytes = Buffer.from(jsonText, "utf8");
  const jsonPad = (4 - (rawJsonBytes.length % 4)) % 4;
  const jsonChunk = Buffer.concat([rawJsonBytes, Buffer.alloc(jsonPad, 0x20)]);

  let binChunk = Buffer.alloc(0);
  if (binPayload && binPayload.byteLength > 0) {
    const binPad = (4 - (binPayload.byteLength % 4)) % 4;
    const paddedBin = Buffer.concat([Buffer.from(binPayload), Buffer.alloc(binPad, 0)]);
    const binHeader = Buffer.alloc(8);
    binHeader.writeUInt32LE(paddedBin.byteLength, 0);
    binHeader.writeUInt32LE(0x004e4942, 4); // "BIN\0"
    binChunk = Buffer.concat([binHeader, paddedBin]);
  }

  const totalLength = 12 + 8 + jsonChunk.byteLength + binChunk.byteLength;
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);
  header.writeUInt32LE(jsonChunk.byteLength, 12);
  header.writeUInt32LE(0x4e4f534a, 16); // "JSON"

  return Buffer.concat([header, jsonChunk, binChunk]);
}

function makeSampleBoxGlb(options?: {
  readonly scale?: readonly [number, number, number];
  readonly animations?: readonly string[];
  readonly materialCount?: number;
  readonly triangleCount?: number;
}): Buffer {
  const triCount = options?.triangleCount ?? 12;
  const materialCount = options?.materialCount ?? 2;
  const scale = options?.scale ?? [1, 1, 1];
  return buildSyntheticGlb({
    asset: { version: "2.0", generator: "unit-test" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "MowerRoot", mesh: 0, scale: [...scale], translation: [0, 0.5 * scale[1], 0] }],
    meshes: [
      {
        name: "MowerBody",
        primitives: [
          {
            attributes: { POSITION: 0 },
            indices: 1,
            mode: 4,
          },
        ],
      },
    ],
    accessors: [
      { count: 24, min: [-0.5, -0.5, -0.75], max: [0.5, 0.5, 0.75] },
      { count: triCount * 3 },
    ],
    materials: Array.from({ length: materialCount }, (_, i) => ({ name: `Mat_${String(i)}` })),
    animations: (options?.animations ?? []).map((name) => ({ name })),
  });
}

const tempDirs: string[] = [];

function createTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-assets3d-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("3D model manifest validation", () => {
  it("validates a valid models.json manifest and applies sensible defaults", () => {
    const manifest = validateGameModelManifest(
      {
        version: 1,
        gameId: "mower-mayhem",
        styleGuide: "Chunky low-poly toys",
        models: [
          {
            id: "riding-mower",
            kind: "vehicle",
            source: "models/riding-mower.py",
            targetHeight: 1.15,
            params: { color: "#d92b2b" },
          },
          {
            id: "yard-arena",
            kind: "environment",
            source: "models/arena.blend",
            editScript: "models/clean-arena.py",
            pivot: "preserve",
            flatShading: true,
          },
        ],
      },
      "mower-mayhem",
    );

    expect(manifest.models).toHaveLength(2);
    const mower = manifest.models[0];
    expect(mower?.pivot).toBe("bottom-center");
    expect(mower?.targetHeight).toBe(1.15);
    expect(mower?.maxTriangles).toBe(10000);
    expect(mower?.maxBytes).toBe(512 * 1024);
    expect(mower?.maxMaterials).toBe(12);
    expect(mower?.decimateRatio).toBe(1);
    expect(mower?.flatShading).toBe(false);
    expect(mower?.exportAnimations).toBe(false);

    const arena = manifest.models[1];
    expect(arena?.maxTriangles).toBe(25000);
    expect(arena?.maxBytes).toBe(1024 * 1024);
    expect(arena?.editScript).toBe("models/clean-arena.py");
    expect(arena?.flatShading).toBe(true);
  });

  it("rejects invalid manifests, path traversal, bad extensions, and conflicting scale options", () => {
    expect(() => validateGameModelManifest({ version: 2, gameId: "g", models: [] }, "g")).toThrow(
      /version/,
    );
    expect(() =>
      validateGameModelManifest({ version: 1, gameId: "wrong", models: [] }, "expected"),
    ).toThrow(/match directory/);

    expect(isContainedRelativePath("models/mower.py")).toBe(true);
    expect(isContainedRelativePath("../escape.py")).toBe(false);
    expect(isContainedRelativePath("/abs/mower.py")).toBe(false);
    expect(isContainedRelativePath("C:\\mower.py")).toBe(false);

    expect(() =>
      validateGameModelManifest(
        {
          version: 1,
          gameId: "g",
          models: [{ id: "m", kind: "prop", source: "../outside.py" }],
        },
        "g",
      ),
    ).toThrow(/stay inside/);

    expect(() =>
      validateGameModelManifest(
        {
          version: 1,
          gameId: "g",
          models: [{ id: "m", kind: "prop", source: "models/mesh.fbx" }],
        },
        "g",
      ),
    ).toThrow(/\.py, \.blend, \.glb, \.gltf/);

    expect(() =>
      validateGameModelManifest(
        {
          version: 1,
          gameId: "g",
          models: [
            {
              id: "m",
              kind: "prop",
              source: "models/a.py",
              targetHeight: 1.0,
              targetMaxExtent: 2.0,
            },
          ],
        },
        "g",
      ),
    ).toThrow(/cannot set both/);

    expect(() =>
      validateGameModelManifest(
        {
          version: 1,
          gameId: "g",
          models: [
            { id: "dup", kind: "prop", source: "models/a.py" },
            { id: "dup", kind: "prop", source: "models/b.py" },
          ],
        },
        "g",
      ),
    ).toThrow(/Duplicate model id/);
  });
});

describe("GLB binary parser and budget auditing", () => {
  it("extracts triangles, vertices, materials, animations, and world-transformed bounds", () => {
    const glb = makeSampleBoxGlb({
      scale: [2, 1.5, 1],
      animations: ["Drive", "Idle"],
      materialCount: 4,
      triangleCount: 240,
    });
    const info = parseGlbMetadata(glb);

    expect(info.version).toBe("2.0");
    expect(info.meshCount).toBe(1);
    expect(info.primitiveCount).toBe(1);
    expect(info.triangleCount).toBe(240);
    expect(info.vertexCount).toBe(24);
    expect(info.materialCount).toBe(4);
    expect(info.animationNames).toEqual(["Drive", "Idle"]);
    expect(info.nodeNames).toEqual(["MowerRoot"]);
    expect(info.bounds.width).toBeCloseTo(2, 3);
    expect(info.bounds.height).toBeCloseTo(1.5, 3);
    expect(info.bounds.depth).toBeCloseTo(1.5, 3);
    expect(info.bounds.min[1]).toBeCloseTo(0, 3);
  });

  it("supports triangle-strip primitives and rejects corrupted GLB files", () => {
    const stripGlb = buildSyntheticGlb({
      asset: { version: "2.0" },
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 5 }] }],
      accessors: [{ count: 6, min: [0, 0, 0], max: [1, 1, 1] }],
    });
    const stripInfo = parseGlbMetadata(stripGlb);
    expect(stripInfo.triangleCount).toBe(4);

    expect(() => parseGlbMetadata(new Uint8Array(8))).toThrow(/too small/);

    const badMagic = Buffer.from(stripGlb);
    badMagic.writeUInt32LE(0x12345678, 0);
    expect(() => parseGlbMetadata(badMagic)).toThrow(/magic header/);

    const badLength = Buffer.from(stripGlb);
    badLength.writeUInt32LE(999999, 8);
    expect(() => parseGlbMetadata(badLength)).toThrow(/does not match/);
  });

  it("flags exceeded triangle, byte, material, and missing animation budgets", () => {
    const glb = makeSampleBoxGlb({
      triangleCount: 5000,
      materialCount: 6,
      animations: ["Idle"],
    });
    const info = parseGlbMetadata(glb);

    const errs = auditGlbBudgets(info, {
      label: "mower",
      maxTriangles: 2000,
      maxBytes: 100,
      maxMaterials: 4,
      requiredAnimations: ["Idle", "Boost"],
    });
    expect(errs).toHaveLength(4);
    expect(errs.some((e) => e.includes("triangle count"))).toBe(true);
    expect(errs.some((e) => e.includes("compiled size"))).toBe(true);
    expect(errs.some((e) => e.includes("material count"))).toBe(true);
    expect(errs.some((e) => e.includes('missing required animation "Boost"'))).toBe(true);
  });
});

describe("3D model contact sheet and check-mode pipeline", () => {
  it("composes a 4-angle studio contact sheet PNG", async () => {
    const viewPng = await sharp({
      create: {
        width: 64,
        height: 64,
        channels: 4,
        background: { r: 40, g: 80, b: 140, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const inspection = parseGlbMetadata(makeSampleBoxGlb());
    const sheet = await composeModelContactSheet(
      "low-poly-mower",
      [
        { label: "3/4 FRONT", pngBuffer: viewPng },
        { label: "3/4 REAR", pngBuffer: viewPng },
        { label: "SIDE PROFILE", pngBuffer: viewPng },
        { label: "HIGH TOP", pngBuffer: viewPng },
      ],
      inspection,
    );

    const meta = await sharp(sheet).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(1072);
    expect(meta.height).toBe(1140);
  });

  it("validates compiled GLBs in check mode, detects stale sources, and blocks untracked GLBs", async () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "mower-game");
    const gameOutAssetsDir = path.join(rootDir, "src", "games", "mower-game", "assets");
    fs.mkdirSync(path.join(gameSrcDir, "models"), { recursive: true });
    fs.mkdirSync(gameOutAssetsDir, { recursive: true });

    const sourcePyPath = path.join(gameSrcDir, "models", "mower.py");
    fs.writeFileSync(sourcePyPath, "def build_model(bpy, params):\n    pass\n", "utf8");

    const rawManifest = {
      version: 1,
      gameId: "mower-game",
      models: [
        {
          id: "mower",
          kind: "vehicle",
          source: "models/mower.py",
          maxTriangles: 1000,
          maxBytes: 65536,
          maxMaterials: 4,
        },
      ],
    };
    fs.writeFileSync(path.join(gameSrcDir, "models.json"), JSON.stringify(rawManifest), "utf8");

    const glb = makeSampleBoxGlb({ triangleCount: 120, materialCount: 2 });
    fs.writeFileSync(path.join(gameOutAssetsDir, "mower.glb"), glb);

    const manifest = validateGameModelManifest(rawManifest, "mower-game");
    const entry = manifest.models[0];
    expect(entry).toBeDefined();
    if (!entry) return;

    const generatedCode = await generateModelsModuleCode(
      manifest,
      [
        {
          entry,
          filename: "mower.glb",
          relativeImport: "./mower.glb",
          sourceHash: computeModelSourceHash(gameSrcDir, entry),
          inspection: parseGlbMetadata(glb),
        },
      ],
      rootDir,
    );
    fs.writeFileSync(path.join(gameOutAssetsDir, "models.generated.ts"), generatedCode, "utf8");

    // 1. Clean check passes for both 3D and 2D pipelines
    const clean3d = await runModelAssetPipeline({ rootDir, mode: "check" });
    expect(clean3d.ok).toBe(true);
    expect(clean3d.games).toHaveLength(1);
    expect(clean3d.games[0]?.totalTriangles).toBe(120);

    const clean2d = await runAssetPipeline({ rootDir, mode: "check" });
    expect(clean2d.ok).toBe(true);

    // 2. Editing mower.py without rebuilding triggers source-hash staleness failure
    fs.writeFileSync(sourcePyPath, "def build_model(bpy, params):\n    return 42\n", "utf8");
    const stale = await runModelAssetPipeline({ rootDir, mode: "check" });
    expect(stale.ok).toBe(false);
    expect(stale.errors.some((e) => e.includes("out of sync"))).toBe(true);

    // Restore source and add an untracked GLB file
    fs.writeFileSync(sourcePyPath, "def build_model(bpy, params):\n    pass\n", "utf8");
    fs.writeFileSync(path.join(gameOutAssetsDir, "rogue.glb"), glb);
    const untracked = await runModelAssetPipeline({ rootDir, mode: "check" });
    expect(untracked.ok).toBe(false);
    expect(untracked.errors.some((e) => e.includes("Untracked 3D model"))).toBe(true);
  });

  it("resolves explicit executable Blender binaries via resolveBlenderBinary", () => {
    const dir = createTempWorkspace();
    const fakeBin = path.join(dir, "blender-fake");
    fs.writeFileSync(fakeBin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    expect(resolveBlenderBinary(fakeBin)).toBe(fakeBin);
  });
});
