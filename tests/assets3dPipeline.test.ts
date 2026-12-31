import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { runAssetPipeline } from "../scripts/assets/compiler.ts";
import {
  computeModelSourceHash,
  generateModelsModuleCode,
  parseExistingSourceHashes,
  resolveBlenderBinary,
  runModelAssetPipeline,
} from "../scripts/assets3d/compiler.ts";
import { composeModelContactSheet } from "../scripts/assets3d/contactSheet.ts";
import { auditGlbBudgets, parseGlbMetadata } from "../scripts/assets3d/glbInspect.ts";
import {
  classifyTextureSlots,
  compressGlbTexturesToKtx2,
} from "../scripts/assets3d/ktx2Compress.ts";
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
    expect(mower?.doubleSidedMaterials).toEqual([]);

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
    expect(info.sceneTriangleCount).toBe(240);
    expect(info.vertexCount).toBe(24);
    expect(info.sceneVertexCount).toBe(24);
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

    // Validate optional BIN chunk header/length and embedded buffers[0].byteLength
    const validWithBin = buildSyntheticGlb(
      {
        asset: { version: "2.0" },
        buffers: [{ byteLength: 12 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
        accessors: [{ count: 3, min: [0, 0, 0], max: [1, 1, 1] }],
      },
      new Uint8Array(12),
    );
    expect(parseGlbMetadata(validWithBin).triangleCount).toBe(1);

    // Wrong BIN chunk type fails
    const badBinType = Buffer.from(validWithBin);
    const jsonLen = badBinType.readUInt32LE(12);
    badBinType.writeUInt32LE(0xdeadbeef, 20 + jsonLen + 4);
    expect(() => parseGlbMetadata(badBinType)).toThrow(/second chunk is not BIN/);

    // buffers[0].byteLength exceeding BIN chunk length fails
    const truncatedBuf = buildSyntheticGlb(
      {
        asset: { version: "2.0" },
        buffers: [{ byteLength: 64 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
        accessors: [{ count: 3, min: [0, 0, 0], max: [1, 1, 1] }],
      },
      new Uint8Array(12),
    );
    expect(() => parseGlbMetadata(truncatedBuf)).toThrow(/exceeds BIN chunk length/);

    // Multi-instance scene nodes accumulate sceneTriangleCount and trigger triangle budget
    const instancedGlb = buildSyntheticGlb({
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0, 1] }],
      nodes: [
        { name: "CopyA", mesh: 0 },
        { name: "CopyB", mesh: 0 },
      ],
      meshes: [
        {
          name: "SharedMesh",
          primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }],
        },
      ],
      accessors: [{ count: 24, min: [0, 0, 0], max: [1, 1, 1] }, { count: 300 }],
    });
    const instancedInfo = parseGlbMetadata(instancedGlb);
    expect(instancedInfo.triangleCount).toBe(100);
    expect(instancedInfo.sceneTriangleCount).toBe(200);
    const instancedBudget = auditGlbBudgets(instancedInfo, {
      label: "instanced",
      maxTriangles: 150,
      maxBytes: 65536,
      maxMaterials: 4,
    });
    expect(instancedBudget.some((e) => e.includes("200 exceeds maxTriangles"))).toBe(true);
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

  it("canonicalizes params keys and hashes blender_runner.py in computeModelSourceHash", () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "demo");
    fs.mkdirSync(path.join(gameSrcDir, "models"), { recursive: true });
    fs.writeFileSync(path.join(gameSrcDir, "models", "prop.py"), "def build_model(b, p): pass\n");
    const runnerA = path.join(rootDir, "runner_a.py");
    const runnerB = path.join(rootDir, "runner_b.py");
    fs.writeFileSync(runnerA, "# runner v1\n");
    fs.writeFileSync(runnerB, "# runner v2\n");

    const manifestA = validateGameModelManifest(
      {
        version: 1,
        gameId: "demo",
        models: [
          {
            id: "crate",
            kind: "prop",
            source: "models/prop.py",
            params: { b: 2, a: { y: 1, x: 0 } },
          },
        ],
      },
      "demo",
    );
    const manifestB = validateGameModelManifest(
      {
        version: 1,
        gameId: "demo",
        models: [
          {
            id: "crate",
            kind: "prop",
            source: "models/prop.py",
            params: { a: { x: 0, y: 1 }, b: 2 },
          },
        ],
      },
      "demo",
    );

    const entryA = manifestA.models[0];
    const entryB = manifestB.models[0];
    expect(entryA).toBeDefined();
    expect(entryB).toBeDefined();
    if (!entryA || !entryB) return;
    expect(computeModelSourceHash(gameSrcDir, entryA, runnerA)).toBe(
      computeModelSourceHash(gameSrcDir, entryB, runnerA),
    );
    expect(computeModelSourceHash(gameSrcDir, entryA, runnerA)).not.toBe(
      computeModelSourceHash(gameSrcDir, entryA, runnerB),
    );
  });

  it("preserves skipped sibling @source-hash values during assets3d:build --asset <id>", async () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "shared-game");
    const gameOutAssetsDir = path.join(rootDir, "src", "games", "shared-game", "assets");
    fs.mkdirSync(path.join(gameSrcDir, "models"), { recursive: true });
    fs.mkdirSync(gameOutAssetsDir, { recursive: true });
    fs.mkdirSync(path.join(rootDir, "scripts", "assets3d"), { recursive: true });
    fs.writeFileSync(path.join(rootDir, "scripts", "assets3d", "blender_runner.py"), "# dummy\n");

    const sharedPy = path.join(gameSrcDir, "models", "shared.py");
    fs.writeFileSync(sharedPy, "# v1\n", "utf8");

    const rawManifest = {
      version: 1,
      gameId: "shared-game",
      models: [
        { id: "prop-a", kind: "prop", source: "models/shared.py", params: { variant: "a" } },
        { id: "prop-b", kind: "prop", source: "models/shared.py", params: { variant: "b" } },
      ],
    };
    fs.writeFileSync(path.join(gameSrcDir, "models.json"), JSON.stringify(rawManifest), "utf8");

    const glb = makeSampleBoxGlb({ triangleCount: 12, materialCount: 1 });
    fs.writeFileSync(path.join(gameOutAssetsDir, "prop-a.glb"), glb);
    fs.writeFileSync(path.join(gameOutAssetsDir, "prop-b.glb"), glb);

    const manifest = validateGameModelManifest(rawManifest, "shared-game");
    const entry0 = manifest.models[0];
    const entry1 = manifest.models[1];
    expect(entry0).toBeDefined();
    expect(entry1).toBeDefined();
    if (!entry0 || !entry1) return;
    const hashA1 = computeModelSourceHash(gameSrcDir, entry0);
    const hashB1 = computeModelSourceHash(gameSrcDir, entry1);

    const initialCode = await generateModelsModuleCode(
      manifest,
      manifest.models.map((entry, idx) => ({
        entry,
        filename: `${entry.id}.glb`,
        relativeImport: `./${entry.id}.glb`,
        sourceHash: idx === 0 ? hashA1 : hashB1,
        inspection: parseGlbMetadata(glb),
      })),
      rootDir,
    );
    fs.writeFileSync(path.join(gameOutAssetsDir, "models.generated.ts"), initialCode, "utf8");

    // Create a tiny fake Blender script that writes a valid GLB + 4 PNG views from config.json
    const viewPng = await sharp({
      create: { width: 16, height: 16, channels: 4, background: { r: 20, g: 40, b: 60, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const fakeGlbTemplate = path.join(rootDir, "template.glb");
    const fakeViewTemplate = path.join(rootDir, "view.png");
    fs.writeFileSync(fakeGlbTemplate, glb);
    fs.writeFileSync(fakeViewTemplate, viewPng);

    const fakeBlender = path.join(rootDir, "fake-blender.mjs");
    fs.writeFileSync(
      fakeBlender,
      `#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
const cfgPath = process.argv[process.argv.indexOf("--") + 1];
const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
fs.copyFileSync(${JSON.stringify(fakeGlbTemplate)}, cfg.outGlbPath);
for (const slug of ["hero_front", "hero_rear", "side_profile", "top_view"]) {
  fs.copyFileSync(${JSON.stringify(fakeViewTemplate)}, path.join(cfg.viewsDir, slug + ".png"));
}
`,
      { mode: 0o755 },
    );

    // Edit shared.py and rebuild ONLY prop-a
    fs.writeFileSync(sharedPy, "# v2 modified\n", "utf8");
    const partialBuild = await runModelAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "shared-game",
      assetFilter: "prop-a",
      blenderBin: fakeBlender,
    });
    expect(partialBuild.ok).toBe(true);

    const updatedCode = fs.readFileSync(path.join(gameOutAssetsDir, "models.generated.ts"), "utf8");
    const hashesAfter = parseExistingSourceHashes(updatedCode);
    const hashA2 = computeModelSourceHash(gameSrcDir, entry0);
    expect(hashesAfter.get("prop-a")).toBe(hashA2);
    // Sibling prop-b MUST retain its old v1 hash rather than getting stamped with v2!
    expect(hashesAfter.get("prop-b")).toBe(hashB1);

    // Check mode MUST catch unrebuilt prop-b as out of sync
    const checkStale = await runModelAssetPipeline({
      rootDir,
      mode: "check",
      gameFilter: "shared-game",
    });
    expect(checkStale.ok).toBe(false);
    expect(checkStale.errors.some((e) => e.includes("out of sync"))).toBe(true);
  });

  it("resolves explicit executable Blender binaries via resolveBlenderBinary", () => {
    const dir = createTempWorkspace();
    const fakeBin = path.join(dir, "blender-fake");
    fs.writeFileSync(fakeBin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    expect(resolveBlenderBinary(fakeBin)).toBe(fakeBin);
  });

  it("validates manifest and per-model textureCompression modes and classifies material slots", () => {
    const manifest = validateGameModelManifest(
      {
        version: 1,
        gameId: "ktx-game",
        textureCompression: "auto",
        models: [
          { id: "hero", kind: "character", source: "models/hero.py" },
          {
            id: "crate",
            kind: "prop",
            source: "models/crate.py",
            textureCompression: "etc1s",
          },
          {
            id: "solid",
            kind: "prop",
            source: "models/solid.py",
            textureCompression: "none",
          },
        ],
      },
      "ktx-game",
    );

    expect(manifest.textureCompression).toBe("auto");
    expect(manifest.models[0]?.textureCompression).toBe("auto");
    expect(manifest.models[1]?.textureCompression).toBe("etc1s");
    expect(manifest.models[2]?.textureCompression).toBe("none");

    expect(() =>
      validateGameModelManifest(
        {
          version: 1,
          gameId: "ktx-game",
          textureCompression: "invalid-codec",
          models: [],
        },
        "ktx-game",
      ),
    ).toThrow(/textureCompression/);

    expect(classifyTextureSlots(["normalTexture"])).toBe("normal");
    expect(classifyTextureSlots(["metallicRoughnessTexture"])).toBe("linear-data");
    expect(classifyTextureSlots(["occlusionTexture"])).toBe("linear-data");
    expect(classifyTextureSlots(["baseColorTexture"])).toBe("srgb-color");
    expect(classifyTextureSlots(["emissiveTexture"])).toBe("srgb-color");
    expect(classifyTextureSlots([])).toBe("srgb-color");
  });

  it("compresses embedded PBR textures in a GLB to KTX2 with slot-aware presets and enforces requireKtx2 in check", async () => {
    // Build a real textured GLB with odd-sized albedo PNG (10x10 -> padded to 12x12),
    // linear normal PNG (16x16), and linear metallicRoughness PNG (16x16).
    const albedoPng = await sharp({
      create: {
        width: 10,
        height: 10,
        channels: 4,
        background: { r: 210, g: 85, b: 40, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const normalPng = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 4,
        background: { r: 128, g: 128, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const ormPng = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 4,
        background: { r: 255, g: 180, b: 30, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const doc = new Document();
    const buffer = doc.createBuffer();
    const pos = doc
      .createAccessor("pos")
      .setType("VEC3")
      .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
      .setBuffer(buffer);
    const uv = doc
      .createAccessor("uv")
      .setType("VEC2")
      .setArray(new Float32Array([0, 0, 1, 0, 0, 1]))
      .setBuffer(buffer);
    const indices = doc
      .createAccessor("idx")
      .setType("SCALAR")
      .setArray(new Uint16Array([0, 1, 2]))
      .setBuffer(buffer);

    const albedoTex = doc
      .createTexture("albedo")
      .setMimeType("image/png")
      .setImage(new Uint8Array(albedoPng));
    const normalTex = doc
      .createTexture("normal")
      .setMimeType("image/png")
      .setImage(new Uint8Array(normalPng));
    const ormTex = doc
      .createTexture("orm")
      .setMimeType("image/png")
      .setImage(new Uint8Array(ormPng));

    const mat = doc
      .createMaterial("PbrMat")
      .setBaseColorTexture(albedoTex)
      .setNormalTexture(normalTex)
      .setMetallicRoughnessTexture(ormTex);
    const prim = doc
      .createPrimitive()
      .setAttribute("POSITION", pos)
      .setAttribute("TEXCOORD_0", uv)
      .setIndices(indices)
      .setMaterial(mat);
    const mesh = doc.createMesh("Tri").addPrimitive(prim);
    const node = doc.createNode("Root").setMesh(mesh);
    doc.createScene("Scene").addChild(node);

    const io = new NodeIO();
    const rawGlb = await io.writeBinary(doc);

    const rawInspection = parseGlbMetadata(rawGlb);
    expect(rawInspection.rasterTextureCount).toBe(3);
    expect(rawInspection.ktx2TextureCount).toBe(0);
    expect(rawInspection.usesKhrTextureBasisu).toBe(false);

    // Uncompressed raster GLB must fail requireKtx2 audit
    const rawBudgetErrors = auditGlbBudgets(rawInspection, {
      label: "[test] pbr-tri",
      maxTriangles: 100,
      maxBytes: 256 * 1024,
      maxMaterials: 4,
      requireKtx2: true,
    });
    expect(rawBudgetErrors.some((e) => e.includes("uncompressed raster texture"))).toBe(true);

    // Compress in both "auto" (UASTC+RDO/Zstd) and "etc1s" (ETC1S albedo + UASTC linear)
    for (const mode of ["auto", "etc1s"] as const) {
      const result = await compressGlbTexturesToKtx2(rawGlb, mode);
      expect(result.compressedTextures).toBe(3);
      expect(result.skippedTextures).toBe(0);

      const ktxInspection = parseGlbMetadata(result.glbBytes);
      expect(ktxInspection.ktx2TextureCount).toBe(3);
      expect(ktxInspection.rasterTextureCount).toBe(0);
      expect(ktxInspection.usesKhrTextureBasisu).toBe(true);
      expect(
        auditGlbBudgets(ktxInspection, {
          label: `[test] pbr-tri-${mode}`,
          maxTriangles: 100,
          maxBytes: 256 * 1024,
          maxMaterials: 4,
          requireKtx2: true,
        }),
      ).toEqual([]);
    }

    // Textureless GLB passes through untouched without adding KHR_texture_basisu
    const untexturedGlb = makeSampleBoxGlb();
    const untouched = await compressGlbTexturesToKtx2(untexturedGlb, "auto");
    expect(untouched.compressedTextures).toBe(0);
    expect(parseGlbMetadata(untouched.glbBytes).usesKhrTextureBasisu).toBe(false);

    // Corrupted KTX2 magic header is rejected by parseGlbMetadata
    const badKtxGlb = buildSyntheticGlb(
      {
        asset: { version: "2.0" },
        extensionsUsed: ["KHR_texture_basisu"],
        extensionsRequired: ["KHR_texture_basisu"],
        buffers: [{ byteLength: 16 }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 16 }],
        images: [{ mimeType: "image/ktx2", bufferView: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
        accessors: [{ count: 3, min: [0, 0, 0], max: [1, 1, 1] }],
      },
      new Uint8Array(16).fill(0x55),
    );
    expect(() => parseGlbMetadata(badKtxGlb)).toThrow(/missing KTX2 magic header/);

    // Source hash stays identical for default/"none" and changes when KTX2 mode changes
    const dir = createTempWorkspace();
    const srcDir = path.join(dir, "assets-src", "h");
    fs.mkdirSync(path.join(srcDir, "models"), { recursive: true });
    fs.writeFileSync(path.join(srcDir, "models", "m.py"), "# model\n", "utf8");
    const mNone = validateGameModelManifest(
      { version: 1, gameId: "h", models: [{ id: "m", kind: "prop", source: "models/m.py" }] },
      "h",
    ).models[0];
    const mAuto = validateGameModelManifest(
      {
        version: 1,
        gameId: "h",
        textureCompression: "auto",
        models: [{ id: "m", kind: "prop", source: "models/m.py" }],
      },
      "h",
    ).models[0];
    const mEtc1s = validateGameModelManifest(
      {
        version: 1,
        gameId: "h",
        textureCompression: "etc1s",
        models: [{ id: "m", kind: "prop", source: "models/m.py" }],
      },
      "h",
    ).models[0];
    expect(mNone).toBeDefined();
    expect(mAuto).toBeDefined();
    expect(mEtc1s).toBeDefined();
    if (mNone && mAuto && mEtc1s) {
      const hNone = computeModelSourceHash(srcDir, mNone);
      const hAuto = computeModelSourceHash(srcDir, mAuto);
      const hEtc1s = computeModelSourceHash(srcDir, mEtc1s);
      expect(hNone).not.toBe(hAuto);
      expect(hAuto).not.toBe(hEtc1s);
    }
  });

  it("inspects PNG, JPEG, and KTX2 texture dimensions and enforces maxTextureDimension and maxVramBytes", async () => {
    const pngTex = await sharp({
      create: {
        width: 64,
        height: 32,
        channels: 4,
        background: { r: 200, g: 120, b: 60, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const jpgTex = await sharp({
      create: { width: 128, height: 64, channels: 3, background: { r: 80, g: 140, b: 220 } },
    })
      .jpeg({ quality: 85 })
      .toBuffer();

    const doc = new Document();
    const buffer = doc.createBuffer();
    const pos = doc
      .createAccessor("pos")
      .setType("VEC3")
      .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
      .setBuffer(buffer);
    const uv = doc
      .createAccessor("uv")
      .setType("VEC2")
      .setArray(new Float32Array([0, 0, 1, 0, 0, 1]))
      .setBuffer(buffer);
    const indices = doc
      .createAccessor("idx")
      .setType("SCALAR")
      .setArray(new Uint16Array([0, 1, 2]))
      .setBuffer(buffer);

    const t1 = doc.createTexture("t1").setMimeType("image/png").setImage(new Uint8Array(pngTex));
    const t2 = doc.createTexture("t2").setMimeType("image/jpeg").setImage(new Uint8Array(jpgTex));
    const mat = doc.createMaterial("M").setBaseColorTexture(t1).setEmissiveTexture(t2);
    const prim = doc
      .createPrimitive()
      .setAttribute("POSITION", pos)
      .setAttribute("TEXCOORD_0", uv)
      .setIndices(indices)
      .setMaterial(mat);
    doc
      .createScene("S")
      .addChild(doc.createNode("N").setMesh(doc.createMesh("Mesh").addPrimitive(prim)));

    const rawGlb = await new NodeIO().writeBinary(doc);
    const rawInfo = parseGlbMetadata(rawGlb);
    expect(rawInfo.maxTextureDimension).toBe(128);
    // Uncompressed RGBA8 + mipmaps: ceil(64*32*4*4/3) + ceil(128*64*4*4/3) = 10923 + 43691 = 54614
    expect(rawInfo.estimatedTextureVramBytes).toBe(
      Math.ceil(64 * 32 * 4 * (4 / 3)) + Math.ceil(128 * 64 * 4 * (4 / 3)),
    );

    const budgetErrs = auditGlbBudgets(rawInfo, {
      label: "[test] tex-budget",
      maxTriangles: 100,
      maxBytes: 256 * 1024,
      maxMaterials: 4,
      maxTextureDimension: 64,
      maxVramBytes: 20_000,
    });
    expect(budgetErrs.some((e) => e.includes("maxTextureDimension"))).toBe(true);
    expect(budgetErrs.some((e) => e.includes("maxVramBytes"))).toBe(true);

    // After KTX2 compression, dimensions are parsed from KTX2 header bytes 20..27 and VRAM drops ~4x
    const compressed = await compressGlbTexturesToKtx2(rawGlb, "auto");
    const ktxInfo = parseGlbMetadata(compressed.glbBytes);
    expect(ktxInfo.maxTextureDimension).toBe(128);
    expect(ktxInfo.estimatedTextureVramBytes).toBe(
      Math.ceil(64 * 32 * (4 / 3)) + Math.ceil(128 * 64 * (4 / 3)),
    );
    expect(ktxInfo.estimatedTextureVramBytes).toBeLessThan(rawInfo.estimatedTextureVramBytes / 3);
  });

  it("rolls back failed atomic GLB builds without corrupting existing output and skips unchanged builds unless --force", async () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "atomic-game");
    const gameOutAssetsDir = path.join(rootDir, "src", "games", "atomic-game", "assets");
    fs.mkdirSync(path.join(gameSrcDir, "models"), { recursive: true });
    fs.mkdirSync(gameOutAssetsDir, { recursive: true });
    fs.mkdirSync(path.join(rootDir, "scripts", "assets3d"), { recursive: true });
    fs.writeFileSync(path.join(rootDir, "scripts", "assets3d", "blender_runner.py"), "# dummy\n");
    fs.writeFileSync(path.join(gameSrcDir, "models", "prop.py"), "# v1\n", "utf8");
    fs.writeFileSync(path.join(gameSrcDir, "models", "helper.py"), "# helper v1\n", "utf8");

    const rawManifest = {
      version: 1,
      gameId: "atomic-game",
      models: [
        {
          id: "crate",
          kind: "prop",
          source: "models/prop.py",
          extraHashDeps: ["models/helper.py"],
          maxTriangles: 50,
          maxBytes: 65536,
          maxMaterials: 4,
        },
      ],
    };
    fs.writeFileSync(path.join(gameSrcDir, "models.json"), JSON.stringify(rawManifest), "utf8");

    const goodGlb = makeSampleBoxGlb({ triangleCount: 12, materialCount: 1 });
    const tooDenseGlb = makeSampleBoxGlb({ triangleCount: 200, materialCount: 1 });
    const viewPng = await sharp({
      create: { width: 16, height: 16, channels: 4, background: { r: 20, g: 40, b: 60, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const activeTemplatePath = path.join(rootDir, "active.glb");
    const viewTemplatePath = path.join(rootDir, "view.png");
    const invokeCountPath = path.join(rootDir, "blender-invocations.txt");
    fs.writeFileSync(activeTemplatePath, goodGlb);
    fs.writeFileSync(viewTemplatePath, viewPng);
    fs.writeFileSync(invokeCountPath, "", "utf8");

    const fakeBlender = path.join(rootDir, "fake-blender-atomic.mjs");
    fs.writeFileSync(
      fakeBlender,
      `#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
fs.appendFileSync(${JSON.stringify(invokeCountPath)}, "run\\n");
const cfgPath = process.argv[process.argv.indexOf("--") + 1];
const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
fs.copyFileSync(${JSON.stringify(activeTemplatePath)}, cfg.outGlbPath);
for (const slug of ["hero_front", "hero_rear", "side_profile", "top_view"]) {
  fs.copyFileSync(${JSON.stringify(viewTemplatePath)}, path.join(cfg.viewsDir, slug + ".png"));
}
`,
      { mode: 0o755 },
    );

    // 1. Initial build succeeds and invokes Blender once
    const first = await runModelAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "atomic-game",
      blenderBin: fakeBlender,
    });
    expect(first.ok).toBe(true);
    const countRuns = () =>
      fs.readFileSync(invokeCountPath, "utf8").trim().split("\n").filter(Boolean).length;
    expect(countRuns()).toBe(1);

    // 2. Second build without changes skips Blender (incremental skip)
    const second = await runModelAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "atomic-game",
      blenderBin: fakeBlender,
    });
    expect(second.ok).toBe(true);
    expect(countRuns()).toBe(1);

    // 3. --force rebuilds even when hashes match
    const forced = await runModelAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "atomic-game",
      force: true,
      blenderBin: fakeBlender,
    });
    expect(forced.ok).toBe(true);
    expect(countRuns()).toBe(2);

    // 4. Editing extraHashDeps file invalidates hash and fails check mode
    fs.writeFileSync(path.join(gameSrcDir, "models", "helper.py"), "# helper v2\n", "utf8");
    const staleDep = await runModelAssetPipeline({
      rootDir,
      mode: "check",
      gameFilter: "atomic-game",
    });
    expect(staleDep.ok).toBe(false);
    expect(staleDep.errors.some((e) => e.includes("out of sync"))).toBe(true);

    // 5. Failed budget build rolls back atomically: previous good crate.glb is untouched & no .tmp file remains
    const outGlbPath = path.join(gameOutAssetsDir, "crate.glb");
    const previousBytes = fs.readFileSync(outGlbPath);
    fs.writeFileSync(activeTemplatePath, tooDenseGlb);
    const failedBuild = await runModelAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "atomic-game",
      blenderBin: fakeBlender,
    });
    expect(failedBuild.ok).toBe(false);
    expect(failedBuild.errors.some((e) => e.includes("exceeds maxTriangles"))).toBe(true);
    expect(fs.readFileSync(outGlbPath).equals(previousBytes)).toBe(true);
    expect(fs.readdirSync(gameOutAssetsDir).some((f) => f.includes(".tmp-"))).toBe(false);
  });

  it("keeps computeModelSourceHash backward-compatible without extraHashDeps and validates public/ktx2 files", async () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "ktx-check");
    const gameOutAssetsDir = path.join(rootDir, "src", "games", "ktx-check", "assets");
    fs.mkdirSync(path.join(gameSrcDir, "models"), { recursive: true });
    fs.mkdirSync(gameOutAssetsDir, { recursive: true });
    fs.writeFileSync(path.join(gameSrcDir, "models", "m.py"), "# model\n", "utf8");
    fs.writeFileSync(path.join(gameSrcDir, "models", "dep.py"), "# dep\n", "utf8");

    expect(() =>
      validateGameModelManifest(
        {
          version: 1,
          gameId: "ktx-check",
          models: [
            { id: "m", kind: "prop", source: "models/m.py", extraHashDeps: ["../escape.py"] },
          ],
        },
        "ktx-check",
      ),
    ).toThrow(/stay inside/);

    const mOmitted = validateGameModelManifest(
      {
        version: 1,
        gameId: "ktx-check",
        models: [{ id: "m", kind: "prop", source: "models/m.py" }],
      },
      "ktx-check",
    ).models[0];
    const mEmpty = validateGameModelManifest(
      {
        version: 1,
        gameId: "ktx-check",
        models: [{ id: "m", kind: "prop", source: "models/m.py", extraHashDeps: [] }],
      },
      "ktx-check",
    ).models[0];
    const mWithDep = validateGameModelManifest(
      {
        version: 1,
        gameId: "ktx-check",
        models: [
          { id: "m", kind: "prop", source: "models/m.py", extraHashDeps: ["models/dep.py"] },
        ],
      },
      "ktx-check",
    ).models[0];
    expect(mOmitted && mEmpty && mWithDep).toBeTruthy();
    if (mOmitted && mEmpty && mWithDep) {
      expect(computeModelSourceHash(gameSrcDir, mOmitted)).toBe(
        computeModelSourceHash(gameSrcDir, mEmpty),
      );
      expect(computeModelSourceHash(gameSrcDir, mWithDep)).not.toBe(
        computeModelSourceHash(gameSrcDir, mOmitted),
      );
    }

    // Verify public/ktx2 integrity check catches missing decoder/WASM files
    const rawManifest = {
      version: 1,
      gameId: "ktx-check",
      textureCompression: "auto",
      models: [{ id: "m", kind: "prop", source: "models/m.py" }],
    };
    fs.writeFileSync(path.join(gameSrcDir, "models.json"), JSON.stringify(rawManifest), "utf8");
    const glb = makeSampleBoxGlb({ triangleCount: 12, materialCount: 1 });
    fs.writeFileSync(path.join(gameOutAssetsDir, "m.glb"), glb);
    const manifest = validateGameModelManifest(rawManifest, "ktx-check");
    const entry = manifest.models[0];
    if (!entry) return;
    const code = await generateModelsModuleCode(
      manifest,
      [
        {
          entry,
          filename: "m.glb",
          relativeImport: "./m.glb",
          sourceHash: computeModelSourceHash(gameSrcDir, entry),
          inspection: parseGlbMetadata(glb),
        },
      ],
      rootDir,
    );
    fs.writeFileSync(path.join(gameOutAssetsDir, "models.generated.ts"), code, "utf8");

    const emptyKtx2Dir = path.join(rootDir, "public", "ktx2");
    fs.mkdirSync(emptyKtx2Dir, { recursive: true });
    const missingKtx2 = await runModelAssetPipeline({
      rootDir,
      mode: "check",
      gameFilter: "ktx-check",
      ktx2PublicDir: emptyKtx2Dir,
    });
    expect(missingKtx2.ok).toBe(false);
    expect(missingKtx2.errors.some((e) => e.includes("Missing required self-hosted KTX2"))).toBe(
      true,
    );
  });
});
