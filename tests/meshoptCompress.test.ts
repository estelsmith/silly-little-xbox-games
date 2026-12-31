import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Tools } from "@babylonjs/core/Misc/tools";
import { Scene } from "@babylonjs/core/scene";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer/decoder";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeModelSourceHash,
  generateModelsModuleCode,
  parseExistingSourceHashes,
  runModelAssetPipeline,
} from "../scripts/assets3d/compiler.ts";
import { parseGlbMetadata } from "../scripts/assets3d/glbInspect.ts";
import { validateGameModelManifest } from "../scripts/assets3d/manifest.ts";
import {
  auditGlbGeometry,
  compressGlbGeometry,
  hasMeshoptGeometry,
} from "../scripts/assets3d/meshoptCompress.ts";
import {
  configureSelfHostedMeshoptDecoder,
  createManagedModelAsset,
  type CompiledModelAsset,
} from "../src/shared/modelAssets.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PUBLIC_DECODER = path.join(REPO_ROOT, "public", "meshopt", "meshopt_decoder.js");
const GRID = 24;

function readIo(): NodeIO {
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
}

/** A wavy skinned sheet split into two primitives that share their middle column of vertices. */
async function buildSheetGlb(): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const accessor = (
    type: "SCALAR" | "VEC2" | "VEC3" | "VEC4",
    array: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
  ) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const mesh = document.createMesh("Sheet");

  for (const [part, offset] of [0, GRID - 1].entries()) {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const weights: number[] = [];
    const joints: number[] = [];
    const indices: number[] = [];
    for (let row = 0; row < GRID; row += 1) {
      for (let col = 0; col < GRID; col += 1) {
        const x = (col + offset) * 0.0371;
        const y = Math.sin(x * 3 + row) * 0.217;
        positions.push(x, y, row * 0.0533);
        const length = Math.hypot(0.31, 1, y);
        normals.push(0.31 / length, 1 / length, y / length);
        uvs.push(col / (GRID - 1), row / (GRID - 1));
        const a = 1 / 3 + col * 0.01;
        weights.push(a, (1 - a) * 0.6, (1 - a) * 0.4, 0);
        joints.push(0, 1, 2, 0);
        if (row > 0 && col > 0) {
          const i = row * GRID + col;
          indices.push(i, i - 1, i - GRID, i - 1, i - GRID - 1, i - GRID);
        }
      }
    }
    mesh.addPrimitive(
      document
        .createPrimitive()
        .setAttribute("POSITION", accessor("VEC3", Float32Array.from(positions)))
        .setAttribute("NORMAL", accessor("VEC3", Float32Array.from(normals)))
        .setAttribute("TEXCOORD_0", accessor("VEC2", Float32Array.from(uvs)))
        .setAttribute("WEIGHTS_0", accessor("VEC4", Float32Array.from(weights)))
        .setAttribute("JOINTS_0", accessor("VEC4", Uint16Array.from(joints)))
        .setIndices(accessor("SCALAR", Uint16Array.from(indices)))
        .setMaterial(document.createMaterial(`Mat${String(part)}`)),
    );
  }

  const node = document
    .createNode("SheetNode")
    .setMesh(mesh)
    .setTranslation([1.25, 0.5, -3])
    .setScale([0.5, 2, 1]);
  document.createScene("Scene").addChild(node);
  const sampler = document
    .createAnimationSampler()
    .setInput(accessor("SCALAR", Float32Array.from([0, 0.3337, 1])))
    .setOutput(accessor("VEC3", Float32Array.from([0, 0, 0, 0.12345678, 1, 2, 0, 0, 0])));
  document
    .createAnimation("wave")
    .addSampler(sampler)
    .addChannel(
      document
        .createAnimationChannel()
        .setTargetNode(node)
        .setTargetPath("translation")
        .setSampler(sampler),
    );
  return new NodeIO().writeBinary(document);
}

function rewriteJson(glb: Uint8Array, edit: (json: string) => string): Uint8Array {
  const buffer = Buffer.from(glb);
  const jsonLength = buffer.readUInt32LE(12);
  const json = Buffer.from(edit(buffer.subarray(20, 20 + jsonLength).toString("utf8")).trimEnd());
  const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const out = Buffer.concat([buffer.subarray(0, 20), padded, buffer.subarray(20 + jsonLength)]);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(padded.length, 12);
  return out;
}

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as { MeshoptDecoder?: unknown }).MeshoptDecoder;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** 500 points with random float bits, which no compressor can shrink. */
async function buildNoiseGlb(): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  let state = 7;
  const random = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const positions = Float32Array.from(
    { length: 1500 },
    () => (random() - 0.5) * 2 ** (random() * 200 - 100),
  );
  const primitive = document
    .createPrimitive()
    .setMode(0)
    .setAttribute(
      "POSITION",
      document.createAccessor().setType("VEC3").setArray(positions).setBuffer(buffer),
    );
  document
    .createScene()
    .addChild(document.createNode().setMesh(document.createMesh().addPrimitive(primitive)));
  return readIo().writeBinary(document);
}

describe("meshopt geometry compression", () => {
  it("keeps topology, nodes, materials, animation, and float attributes while shrinking the file", async () => {
    const original = await buildSheetGlb();
    const result = await compressGlbGeometry(original);
    expect(result.compressedStreams).toBeGreaterThanOrEqual(8);
    expect(result.outputGeometryBytes).toBeLessThan(result.inputGeometryBytes * 0.6);
    expect(result.glbBytes.byteLength).toBeLessThan(original.byteLength * 0.8);

    const io = readIo();
    const before = (await io.readBinary(original)).getRoot();
    const after = (await io.readBinary(result.glbBytes)).getRoot();
    const beforeNode = before.listNodes()[0];
    const afterNode = after.listNodes()[0];
    expect(afterNode?.getName()).toBe("SheetNode");
    expect(afterNode?.getMatrix()).toEqual(beforeNode?.getMatrix());
    expect(after.listMaterials().map((m) => m.getName())).toEqual(["Mat0", "Mat1"]);

    const tolerance: Readonly<Record<string, number>> = {
      POSITION: 0,
      NORMAL: 2 ** -12,
      TEXCOORD_0: 2 ** -17,
      WEIGHTS_0: 2 ** -15,
      JOINTS_0: 0,
    };
    const beforePrimitives = before.listMeshes()[0]?.listPrimitives() ?? [];
    const afterPrimitives = after.listMeshes()[0]?.listPrimitives() ?? [];
    expect(afterPrimitives).toHaveLength(2);
    for (const [p, primitive] of afterPrimitives.entries()) {
      const source = beforePrimitives[p];
      expect(primitive.getIndices()?.getArray()).toEqual(source?.getIndices()?.getArray());
      expect(primitive.listSemantics().sort()).toEqual(Object.keys(tolerance).sort());
      for (const semantic of primitive.listSemantics()) {
        const actual = primitive.getAttribute(semantic);
        const expected = source?.getAttribute(semantic);
        expect(actual?.getComponentType()).toBe(expected?.getComponentType());
        const actualArray = actual?.getArray() ?? [];
        const expectedArray = expected?.getArray() ?? [];
        expect(actualArray).toHaveLength(expectedArray.length);
        let worst = 0;
        for (let i = 0; i < expectedArray.length; i += 1) {
          worst = Math.max(worst, Math.abs((actualArray[i] ?? 0) - (expectedArray[i] ?? 0)));
        }
        expect(worst).toBeLessThanOrEqual((tolerance[semantic] ?? 0) * 1.01);
      }
      const weights = primitive.getAttribute("WEIGHTS_0")?.getArray() ?? [];
      for (let i = 0; i < weights.length; i += 4) {
        const sum = [0, 1, 2, 3].reduce((total, j) => total + (weights[i + j] ?? 0), 0);
        expect(sum).toBe(1);
      }
    }

    // The seam between the two materials must stay closed exactly.
    const left = afterPrimitives[0]?.getAttribute("POSITION");
    const right = afterPrimitives[1]?.getAttribute("POSITION");
    for (let row = 0; row < GRID; row += 1) {
      expect(right?.getElement(row * GRID, [])).toEqual(
        left?.getElement(row * GRID + GRID - 1, []),
      );
    }

    const samplers = (root: typeof before) => root.listAnimations()[0]?.listSamplers()[0];
    expect(samplers(after)?.getInput()?.getArray()).toEqual(
      samplers(before)?.getInput()?.getArray(),
    );
    expect(samplers(after)?.getOutput()?.getArray()).toEqual(
      samplers(before)?.getOutput()?.getArray(),
    );

    const inspectedBefore = parseGlbMetadata(original);
    const inspectedAfter = parseGlbMetadata(result.glbBytes);
    expect(inspectedAfter.triangleCount).toBe(inspectedBefore.triangleCount);
    expect(inspectedAfter.bounds).toEqual(inspectedBefore.bounds);
  });

  it("is a no-op on an already compressed file", async () => {
    const once = await compressGlbGeometry(await buildSheetGlb());
    const twice = await compressGlbGeometry(once.glbBytes);
    expect(twice.compressedStreams).toBe(0);
    expect(twice.glbBytes).toBe(once.glbBytes);
  });

  it("audits decoded geometry and rejects raw, corrupt, or out-of-range data", async () => {
    const original = await buildSheetGlb();
    const { glbBytes } = await compressGlbGeometry(original);
    const audit = (bytes: Uint8Array, requireCompression = true) =>
      auditGlbGeometry(bytes, { label: "sheet", requireCompression });

    expect(await audit(glbBytes)).toEqual([]);
    expect(await audit(original, false)).toEqual([]);
    expect((await audit(original)).join()).toMatch(/uncompressed geometry/);

    // Geometry that would not get smaller stays raw, and rebuilding could not change that.
    const incompressible = await buildNoiseGlb();
    const kept = await compressGlbGeometry(incompressible);
    expect(kept.compressedStreams).toBe(0);
    expect(await audit(kept.glbBytes)).toEqual([]);

    const fewerVertices = rewriteJson(glbBytes, (json) =>
      json.replace(`"count":${String(GRID * GRID)}`, '"count":100'),
    );
    expect((await audit(fewerVertices)).join()).toMatch(/past the last vertex/);

    const wrongBounds = rewriteJson(glbBytes, (json) =>
      json.replace(/"max":\[[^\]]+\]/, '"max":[0,0,0]'),
    );
    expect((await audit(wrongBounds)).join()).toMatch(/outside its declared bounds/);

    const notRequired = rewriteJson(glbBytes, (json) =>
      json.replace('"extensionsRequired"', '"extensionsIgnored"'),
    );
    expect((await audit(notRequired)).join()).toMatch(/not required/);

    const corrupt = new Uint8Array(glbBytes);
    const binStart = 28 + new DataView(corrupt.buffer).getUint32(12, true);
    corrupt.fill(0xff, binStart, binStart + 64);
    expect(await audit(corrupt)).toHaveLength(1);
  });

  it("validates geometryCompression modes and only hashes them when enabled", () => {
    const manifest = (extra: object, modelExtra: object = {}) =>
      validateGameModelManifest(
        {
          version: 1,
          gameId: "g",
          ...extra,
          models: [{ id: "m", kind: "prop", source: "models/m.py", ...modelExtra }],
        },
        "g",
      );
    expect(manifest({}).models[0]?.geometryCompression).toBe("meshopt");
    expect(manifest({ geometryCompression: "none" }).models[0]?.geometryCompression).toBe("none");
    expect(
      manifest({ geometryCompression: "none" }, { geometryCompression: "meshopt" }).models[0]
        ?.geometryCompression,
    ).toBe("meshopt");
    expect(() => manifest({ geometryCompression: "draco" })).toThrow(/none, meshopt/);
  });

  it("compresses an up-to-date uncompressed output in place, without Blender", async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-meshopt-test-"));
    tempDirs.push(rootDir);
    const gameSrcDir = path.join(rootDir, "assets-src", "sheet-game");
    const assetsDir = path.join(rootDir, "src", "games", "sheet-game", "assets");
    fs.mkdirSync(path.join(gameSrcDir, "models"), { recursive: true });
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(gameSrcDir, "models", "sheet.py"), "def build_model(b, p): pass\n");
    const rawManifest = {
      version: 1,
      gameId: "sheet-game",
      models: [{ id: "sheet", kind: "prop", source: "models/sheet.py" }],
    };
    const glb = await buildSheetGlb();
    const outPath = path.join(assetsDir, "sheet.glb");
    const generatedPath = path.join(assetsDir, "models.generated.ts");
    const writeOutputs = async (geometryCompression: "none" | "meshopt"): Promise<void> => {
      const manifest = validateGameModelManifest(
        { ...rawManifest, geometryCompression },
        "sheet-game",
      );
      const entry = manifest.models[0];
      if (!entry) throw new Error("missing entry");
      fs.writeFileSync(outPath, glb);
      fs.writeFileSync(
        generatedPath,
        await generateModelsModuleCode(
          manifest,
          [
            {
              entry,
              filename: "sheet.glb",
              relativeImport: "./sheet.glb",
              sourceHash: computeModelSourceHash(gameSrcDir, entry),
              inspection: parseGlbMetadata(glb),
            },
          ],
          rootDir,
        ),
      );
    };
    fs.writeFileSync(path.join(gameSrcDir, "models.json"), JSON.stringify(rawManifest));
    await writeOutputs("none");

    const stale = await runModelAssetPipeline({ rootDir, mode: "check" });
    expect(stale.ok).toBe(false);

    const failingBlender = path.join(rootDir, "no-blender");
    const built = await runModelAssetPipeline({
      rootDir,
      mode: "build",
      blenderBin: failingBlender,
    });
    expect(built.errors).toEqual([]);
    expect(hasMeshoptGeometry(fs.readFileSync(outPath))).toBe(true);
    const hash = parseExistingSourceHashes(fs.readFileSync(generatedPath, "utf8")).get("sheet");
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect((await runModelAssetPipeline({ rootDir, mode: "check" })).ok).toBe(true);

    // A raw .glb behind an up-to-date hash is still caught.
    await writeOutputs("meshopt");
    const raw = await runModelAssetPipeline({ rootDir, mode: "check" });
    expect(raw.errors.join()).toMatch(/uncompressed geometry/);

    // The self-hosted decoder is required once a manifest compresses geometry.
    const missing = await runModelAssetPipeline({
      rootDir,
      mode: "check",
      meshoptPublicDir: path.join(rootDir, "public", "meshopt"),
    });
    expect(missing.errors.join()).toMatch(/Missing required self-hosted meshopt decoder/);
  });
});

describe("self-hosted meshopt decoder", () => {
  it("ships the installed meshoptimizer decoder and resolves it under a hosting subpath", () => {
    const installed = path.join(REPO_ROOT, "node_modules", "meshoptimizer", "meshopt_decoder.cjs");
    expect(fs.readFileSync(PUBLIC_DECODER).equals(fs.readFileSync(installed))).toBe(true);
    expect(
      configureSelfHostedMeshoptDecoder("https://example.github.io/some-games/index.html?debug=1"),
    ).toBe("https://example.github.io/some-games/meshopt/meshopt_decoder.js");
    expect(configureSelfHostedMeshoptDecoder("about:blank")).toBe("./meshopt/meshopt_decoder.js");
  });

  it("loads a compressed model through Babylon with float vertices that merge like any other mesh", async () => {
    const requested: string[] = [];
    vi.spyOn(Tools, "LoadBabylonScriptAsync").mockImplementation((url) => {
      requested.push(url);
      const sandbox: { MeshoptDecoder?: unknown } & Record<string, unknown> = {
        WebAssembly,
        Uint8Array,
        Promise,
      };
      vm.runInNewContext(fs.readFileSync(PUBLIC_DECODER, "utf8"), sandbox);
      (globalThis as { MeshoptDecoder?: unknown }).MeshoptDecoder = sandbox.MeshoptDecoder;
      return Promise.resolve();
    });

    const { glbBytes } = await compressGlbGeometry(await buildSheetGlb());
    const asset: CompiledModelAsset = {
      id: "sheet",
      url: "./sheet.glb",
      kind: "prop",
      pivot: "preserve",
      bounds: { width: 1, height: 1, depth: 1 },
      triangles: 0,
      materials: 2,
      animations: ["wave"],
    };
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const model = createManagedModelAsset(asset, scene, { source: glbBytes });
    expect(await model.ensureLoaded()).toBe(true);
    expect(requested).toEqual(["./meshopt/meshopt_decoder.js"]);

    const meshes = (model.getContainer()?.meshes ?? []).filter(
      (mesh): mesh is Mesh => mesh instanceof Mesh && mesh.getTotalVertices() > 0,
    );
    expect(meshes).toHaveLength(2);
    for (const mesh of meshes) {
      expect(mesh.getVerticesData("position")).toBeInstanceOf(Float32Array);
      expect(mesh.getVerticesData("position")).toHaveLength(GRID * GRID * 3);
      expect(mesh.getVerticesData("normal")).toHaveLength(GRID * GRID * 3);
      expect(mesh.getIndices()).toHaveLength((GRID - 1) * (GRID - 1) * 6);
    }
    const merged = Mesh.MergeMeshes(meshes, false, true);
    expect(merged?.getTotalVertices()).toBe(GRID * GRID * 2);
    model.dispose();
    scene.dispose();
    engine.dispose();
  });
});
