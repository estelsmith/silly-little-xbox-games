import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { createGoreTexturePack } from "./goreTextures.ts";
import { ToxicModelCatalog } from "./modelCatalog.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
import { ToxicWorldRenderer } from "./worldBuilder.ts";
import { sampleTerrainHeight } from "./worldData.ts";
import {
  canCreateProceduralTexture,
  createToxicWorldTextures,
  createToxicWorldTexturesProgressive,
  type ToxicWorldTexturePack,
} from "./worldTextures.ts";

interface MockImageData {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

interface MockCanvas2DContext {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  lastPutImageData: MockImageData | null;
  drawCalls: number;
  getImageData(sx: number, sy: number, sw: number, sh: number): MockImageData;
  putImageData(imageData: MockImageData, dx: number, dy: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(): void;
  stroke(): void;
  clip(): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  setLineDash(segments: number[]): void;
  createLinearGradient(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): { addColorStop(offset: number, color: string): void };
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): { addColorStop(offset: number, color: string): void };
}

interface MockCanvasElement {
  width: number;
  height: number;
  readonly ctx: MockCanvas2DContext;
  getContext(contextId: string): MockCanvas2DContext | null;
  addEventListener(type: string, listener: unknown): void;
  removeEventListener(type: string, listener: unknown): void;
  remove(): void;
}

function createMockCanvas2DContext(): MockCanvas2DContext {
  const ctx: MockCanvas2DContext = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    lastPutImageData: null,
    drawCalls: 0,
    getImageData(_sx, _sy, sw, sh) {
      return {
        width: sw,
        height: sh,
        data: new Uint8ClampedArray(sw * sh * 4),
      };
    },
    putImageData(imageData) {
      ctx.lastPutImageData = {
        width: imageData.width,
        height: imageData.height,
        data: new Uint8ClampedArray(imageData.data),
      };
      ctx.drawCalls += 1;
    },
    clearRect() {
      ctx.drawCalls += 1;
    },
    fillRect() {
      ctx.drawCalls += 1;
    },
    fillText() {
      ctx.drawCalls += 1;
    },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    rect() {},
    fill() {
      ctx.drawCalls += 1;
    },
    stroke() {
      ctx.drawCalls += 1;
    },
    clip() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    setLineDash() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
  };
  return ctx;
}

function createMockCanvas(returnNullContext = false): MockCanvasElement {
  const ctx = createMockCanvas2DContext();
  return {
    width: 0,
    height: 0,
    ctx,
    getContext(contextId: string) {
      if (contextId !== "2d" || returnNullContext) {
        return null;
      }
      return ctx;
    },
    addEventListener() {},
    removeEventListener() {},
    remove() {},
  };
}

const TEXTURE_KEYS = [
  "terrainDiffuse",
  "terrainBump",
  "roadDiffuse",
  "roadBump",
  "mudSludgeDiffuse",
  "mudSludgeBump",
  "mudBankDiffuse",
  "concreteDiffuse",
  "wallDiffuse",
  "buildingDiffuse",
  "barrierDiffuse",
  "gateDiffuse",
  "gateHazardDiffuse",
  "cliffDiffuse",
  "woodDiffuse",
  "skyDiffuse",
  "helipadDiffuse",
  "reedDiffuse",
  "scrubDiffuse",
] as const satisfies readonly (keyof Omit<ToxicWorldTexturePack, "enabled" | "dispose">)[];

const PIXEL_SYNTH_KEYS = [
  "terrainDiffuse",
  "terrainBump",
  "roadDiffuse",
  "roadBump",
  "mudSludgeDiffuse",
  "mudSludgeBump",
  "mudBankDiffuse",
  "concreteDiffuse",
  "wallDiffuse",
  "buildingDiffuse",
  "barrierDiffuse",
  "gateDiffuse",
  "cliffDiffuse",
  "woodDiffuse",
  "skyDiffuse",
  "helipadDiffuse",
] as const satisfies readonly (typeof TEXTURE_KEYS)[number][];

const NORMAL_MAP_KEYS = [
  "terrainBump",
  "roadBump",
  "mudSludgeBump",
] as const satisfies readonly (typeof TEXTURE_KEYS)[number][];

describe("worldTextures procedural texture & normal-map pipeline", () => {
  const originalDocument = Reflect.get(globalThis, "document") as Document | undefined;
  const enginesToDispose: NullEngine[] = [];

  function trackEngine(engine: NullEngine): NullEngine {
    enginesToDispose.push(engine);
    return engine;
  }

  afterEach(() => {
    for (const engine of enginesToDispose) {
      engine.dispose();
    }
    enginesToDispose.length = 0;

    if (originalDocument === undefined) {
      Reflect.deleteProperty(globalThis, "document");
    } else {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        writable: true,
        value: originalDocument,
      });
    }
  });

  function installMockDocument(options: { nullContext?: boolean; throwOnCreate?: boolean } = {}): {
    readonly createdCanvases: MockCanvasElement[];
  } {
    const createdCanvases: MockCanvasElement[] = [];
    const fakeDocument = {
      addEventListener() {},
      removeEventListener() {},
      createElement(tag: string) {
        if (options.throwOnCreate) {
          throw new Error("canvas creation disabled");
        }
        if (tag.toLowerCase() === "canvas") {
          const canvas = createMockCanvas(options.nullContext === true);
          createdCanvases.push(canvas);
          return canvas;
        }
        return {};
      },
    };
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: fakeDocument,
    });
    return { createdCanvases };
  }

  function createBrowserLikeScene(
    options: { nullContext?: boolean; throwOnCreate?: boolean } = {},
  ): {
    readonly scene: Scene;
    readonly createdCanvases: MockCanvasElement[];
  } {
    const { createdCanvases } = installMockDocument(options);
    const renderingCanvas = createMockCanvas(options.nullContext === true);
    const engine = trackEngine(
      new NullEngine({
        renderWidth: 512,
        renderHeight: 256,
        textureSize: 512,
        deterministicLockstep: false,
        lockstepMaxSteps: 4,
        renderingCanvas: renderingCanvas as unknown as HTMLCanvasElement,
      }),
    );
    const scene = new Scene(engine);
    return { scene, createdCanvases };
  }

  it("returns disabled null texture pack cleanly on headless NullEngine without adding scene textures", () => {
    const engine = trackEngine(new NullEngine());
    const scene = new Scene(engine);

    expect(canCreateProceduralTexture(scene)).toBe(false);
    expect(scene.textures).toHaveLength(0);

    const pack = createToxicWorldTextures(scene);
    expect(pack.enabled).toBe(false);
    for (const key of TEXTURE_KEYS) {
      expect(pack[key]).toBeNull();
    }
    expect(scene.textures).toHaveLength(0);

    // Safe idempotent dispose
    expect(() => {
      pack.dispose();
      pack.dispose();
    }).not.toThrow();
  });

  it("handles missing 2D canvas context or failing canvas probe gracefully", () => {
    const nullCtx = createBrowserLikeScene({ nullContext: true });
    expect(canCreateProceduralTexture(nullCtx.scene)).toBe(false);
    const packNullCtx = createToxicWorldTextures(nullCtx.scene);
    expect(packNullCtx.enabled).toBe(false);
    expect(nullCtx.scene.textures).toHaveLength(0);

    const throwing = createBrowserLikeScene({ throwOnCreate: true });
    expect(canCreateProceduralTexture(throwing.scene)).toBe(false);
    const packThrow = createToxicWorldTextures(throwing.scene);
    expect(packThrow.enabled).toBe(false);
    expect(throwing.scene.textures).toHaveLength(0);
  });

  it("generates all 19 procedural diffuse & tangent-space normal maps with selective anisotropy and disposes cleanly", () => {
    const { scene } = createBrowserLikeScene();

    expect(canCreateProceduralTexture(scene)).toBe(true);
    const pack = createToxicWorldTextures(scene);
    expect(pack.enabled).toBe(true);
    expect(pack.cliffBump).toBeNull();
    expect(scene.textures).toHaveLength(TEXTURE_KEYS.length);

    for (const key of TEXTURE_KEYS) {
      const tex = pack[key];
      expect(tex).toBeInstanceOf(DynamicTexture);
      const expectedAniso = key === "terrainDiffuse" || key === "roadDiffuse" ? 4 : 1;
      expect(tex?.anisotropicFilteringLevel).toBe(expectedAniso);
    }

    // Verify wrap modes, UV tiling scales, anisotropy, helipad resolution, and alpha flags
    expect(pack.terrainDiffuse?.wrapU).toBe(Texture.WRAP_ADDRESSMODE);
    expect(pack.terrainDiffuse?.wrapV).toBe(Texture.WRAP_ADDRESSMODE);
    expect(pack.terrainDiffuse?.uScale).toBe(28);
    expect(pack.terrainDiffuse?.vScale).toBe(28);
    expect(pack.terrainDiffuse?.anisotropicFilteringLevel).toBe(4);
    expect(pack.terrainBump?.uScale).toBe(28);
    expect(pack.terrainBump?.vScale).toBe(28);
    expect(pack.helipadDiffuse?.getSize()).toEqual({ width: 256, height: 256 });

    expect(pack.roadDiffuse?.uScale).toBe(1);
    expect(pack.roadDiffuse?.vScale).toBe(5);
    expect(pack.roadBump?.vScale).toBe(5);

    expect(pack.mudSludgeDiffuse?.uScale).toBe(4.5);
    expect(pack.mudSludgeDiffuse?.vScale).toBe(4.5);
    expect(pack.mudSludgeBump?.uScale).toBe(4.5);

    expect(pack.mudBankDiffuse?.uScale).toBe(6);
    expect(pack.concreteDiffuse?.uScale).toBe(6);
    expect(pack.concreteDiffuse?.vScale).toBe(5);
    expect(pack.wallDiffuse?.uScale).toBe(9);
    expect(pack.wallDiffuse?.vScale).toBe(1);
    expect(pack.buildingDiffuse?.uScale).toBe(3);
    expect(pack.buildingDiffuse?.vScale).toBe(2);
    expect(pack.barrierDiffuse?.uScale).toBe(2);
    expect(pack.gateDiffuse?.uScale).toBe(2);
    expect(pack.gateHazardDiffuse?.uScale).toBe(3);
    expect(pack.cliffDiffuse?.uScale).toBe(2);
    expect(pack.woodDiffuse?.vScale).toBe(2);

    // Sky dome wraps horizontally and clamps vertically
    expect(pack.skyDiffuse?.wrapU).toBe(Texture.WRAP_ADDRESSMODE);
    expect(pack.skyDiffuse?.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);

    // Helipad & alpha-cutout foliage clamp on both U and V
    expect(pack.helipadDiffuse?.wrapU).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(pack.helipadDiffuse?.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);

    expect(pack.reedDiffuse?.wrapU).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(pack.reedDiffuse?.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(pack.reedDiffuse?.hasAlpha).toBe(true);

    expect(pack.scrubDiffuse?.wrapU).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(pack.scrubDiffuse?.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(pack.scrubDiffuse?.hasAlpha).toBe(true);

    // Validate pixel buffers written to every pixel-synthesized texture (aggregate per-texture to keep tests sub-second)
    for (const key of PIXEL_SYNTH_KEYS) {
      const tex = pack[key];
      const ctx = tex?.getContext() as unknown as MockCanvas2DContext;
      const img = ctx.lastPutImageData;
      expect(img, `expected putImageData for ${key}`).not.toBeNull();
      const data = img?.data ?? new Uint8ClampedArray(0);
      expect(data.length).toBeGreaterThan(0);

      let nonZeroRgb = 0;
      let nonOpaqueAlpha = 0;
      let nonFinite = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i] ?? 0;
        const g = data[i + 1] ?? 0;
        const b = data[i + 2] ?? 0;
        const a = data[i + 3] ?? 0;
        if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
          nonFinite += 1;
        }
        if (a !== 255) {
          nonOpaqueAlpha += 1;
        }
        if (r > 0 || g > 0 || b > 0) {
          nonZeroRgb += 1;
        }
      }
      expect(nonFinite, `${key} had non-finite pixel values`).toBe(0);
      expect(nonOpaqueAlpha, `${key} had non-opaque alpha`).toBe(0);
      expect(nonZeroRgb, `${key} had empty RGB data`).toBeGreaterThan(0);
    }

    // Validate tangent-space normal maps have valid outward-facing unit normals (nz > 0 => blue > 128)
    for (const key of NORMAL_MAP_KEYS) {
      const tex = pack[key];
      const ctx = tex?.getContext() as unknown as MockCanvas2DContext;
      const data = ctx.lastPutImageData?.data ?? new Uint8ClampedArray(0);
      let sampled = 0;
      let validUnitNormals = 0;
      let nonPositiveZ = 0;
      for (let i = 0; i < data.length; i += 4 * 17) {
        const nx = ((data[i] ?? 128) - 128) / 127.5;
        const ny = ((data[i + 1] ?? 128) - 128) / 127.5;
        const nz = ((data[i + 2] ?? 255) - 128) / 127.5;
        const len = Math.hypot(nx, ny, nz);
        if (nz <= 0) {
          nonPositiveZ += 1;
        }
        if (len >= 0.9 && len <= 1.1) {
          validUnitNormals += 1;
        }
        sampled += 1;
      }
      expect(sampled).toBeGreaterThan(100);
      expect(nonPositiveZ, `${key} had inward-facing normal`).toBe(0);
      expect(validUnitNormals).toBe(sampled);
    }

    // Validate purely 2D vector-drawn textures executed canvas draw calls
    for (const key of ["gateHazardDiffuse", "reedDiffuse", "scrubDiffuse"] as const) {
      const tex = pack[key];
      const ctx = tex?.getContext() as unknown as MockCanvas2DContext;
      expect(ctx.drawCalls, `expected 2D draw calls for ${key}`).toBeGreaterThan(10);
    }

    // Disposing removes every generated texture cleanly (zero leaks, idempotent)
    pack.dispose();
    expect(scene.textures).toHaveLength(0);
    expect(() => {
      pack.dispose();
    }).not.toThrow();
    expect(scene.textures).toHaveLength(0);
  });

  it("produces deterministic, byte-identical procedural textures across runs", () => {
    const first = createBrowserLikeScene();
    const second = createBrowserLikeScene();

    const packA = createToxicWorldTextures(first.scene);
    const packB = createToxicWorldTextures(second.scene);

    for (const key of PIXEL_SYNTH_KEYS) {
      const ctxA = packA[key]?.getContext() as unknown as MockCanvas2DContext;
      const ctxB = packB[key]?.getContext() as unknown as MockCanvas2DContext;
      const dataA = ctxA.lastPutImageData?.data;
      const dataB = ctxB.lastPutImageData?.data;
      expect(dataA).toBeDefined();
      expect(dataB).toBeDefined();
      expect(dataA?.length).toBe(dataB?.length);
      let mismatchCount = 0;
      if (dataA && dataB) {
        for (let i = 0; i < dataA.length; i += 1) {
          if (dataA[i] !== dataB[i]) {
            mismatchCount += 1;
          }
        }
      }
      expect(mismatchCount, `${key} differed across runs`).toBe(0);
    }

    packA.dispose();
    packB.dispose();
    expect(first.scene.textures).toHaveLength(0);
    expect(second.scene.textures).toHaveLength(0);
  });

  it("swaps explosive-barrel, supply-crate, and tendril-arch fallbacks to .glb instances without leaking resources", async () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("strike");
    const layout = sim.world;

    const loader: ModelContainerLoader = (_source, targetScene) => {
      const mat = new PBRMaterial("mock-prop-pbr", targetScene);
      const mesh = new Mesh("mock-prop-mesh", targetScene);
      mesh.material = mat;
      const container = {
        materials: [mat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const childMesh = new Mesh(nameFn("Child"), targetScene);
          childMesh.parent = rootNode;
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              childMesh.dispose();
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          mesh.dispose();
          mat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    };

    let renderer: ToxicWorldRenderer | null = null;
    const catalog = new ToxicModelCatalog(scene, {
      loader,
      onAllLoaded: () => {
        renderer?.rebuildFromModels();
      },
    });
    renderer = new ToxicWorldRenderer(scene, layout, catalog);

    // Before async models resolve, procedural fallbacks exist for barrels, crates, arches, wrecks, sandbags & terminal
    expect(scene.meshes.some((m) => m.name.startsWith("fb-barrel-body-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-crate-body-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-arch-seg-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-wreck-chassis-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-sandbag-lo-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name === "fb-barracks-terminal-desk")).toBe(true);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    // After rebuildFromModels(), all fallback meshes & materials for swapped props are disposed
    expect(scene.meshes.some((m) => m.name.startsWith("fb-barrel-"))).toBe(false);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-crate-"))).toBe(false);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-arch-"))).toBe(false);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-wreck-"))).toBe(false);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-sandbag-"))).toBe(false);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-barracks-terminal-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-barrel-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-crate-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-arch-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-wreck-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-sandbag-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-terminal-"))).toBe(false);

    // Shared cliff diffuse texture remains intact after disposing tendril arch fallback material (cliffBump removed)
    expect(scene.textures.some((t) => t.name === "toxic-tex-cliff-diff")).toBe(true);
    expect(scene.textures.some((t) => t.name === "toxic-tex-cliff-bump")).toBe(false);

    // All barrels, crates, tendril arches, wrecked cars, sandbag bunkers & barracks terminal have live .glb meshes
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-barrel-")).length).toBe(
      layout.barrelSpawns.length,
    );
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-crate-")).length).toBe(
      layout.crateSpawns.length,
    );
    expect(scene.meshes.filter((m) => m.name.startsWith("crate-beacon-crate-")).length).toBe(
      layout.crateSpawns.length,
    );
    const tendrilArchCount = layout.props.filter((p) => p.kind === "tendril-arch").length;
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-tendril-arch-")).length).toBe(
      tendrilArchCount,
    );
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-wreck-")).length).toBe(
      layout.wreckedCars.length,
    );
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-sandbag-")).length).toBe(
      layout.sandbagBunkers.length,
    );
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-barracks-terminal")).length).toBe(1);

    // Verify sync() hides supply crates in Hub mode and toggles visibility cleanly in mission mode
    renderer.sync(sim);
    const crateRoot = scene.getTransformNodeByName("crate-root-crate-1");
    expect(crateRoot?.isEnabled()).toBe(false);

    sim.startMission();
    renderer.sync(sim);
    const firstBarrel = sim.barrels[0];
    const barrelRoot = scene.getTransformNodeByName(`barrel-root-${firstBarrel?.id ?? "barrel-1"}`);
    expect(barrelRoot?.isEnabled()).toBe(true);
    expect(crateRoot?.isEnabled()).toBe(true);

    if (firstBarrel) firstBarrel.exploded = true;
    if (sim.crates[0]) sim.crates[0].available = false;
    renderer.sync(sim);
    expect(barrelRoot?.isEnabled()).toBe(false);
    expect(crateRoot?.isEnabled()).toBe(false);

    // Clean disposal leaves zero leaked meshes, materials, procedural textures, or lights
    renderer.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("toxic-tex-"))).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
  });

  it("generates all 3 procedural gore splatter textures (crimson, toxic, molten) and disposes cleanly", () => {
    const headlessEngine = trackEngine(new NullEngine());
    const headlessScene = new Scene(headlessEngine);
    const headlessPack = createGoreTexturePack(headlessScene);
    expect(headlessPack.enabled).toBe(false);
    expect(headlessPack.crimson).toBeNull();
    expect(headlessPack.toxic).toBeNull();
    expect(headlessPack.molten).toBeNull();
    expect(() => {
      headlessPack.dispose();
    }).not.toThrow();

    const { scene } = createBrowserLikeScene();
    const pack = createGoreTexturePack(scene);
    expect(pack.enabled).toBe(true);
    expect(scene.textures).toHaveLength(11);

    for (const key of ["crimson", "toxic", "molten"] as const) {
      const tex = pack[key];
      expect(tex).toBeInstanceOf(DynamicTexture);
      expect(tex?.hasAlpha).toBe(true);
      expect(tex?.wrapU).toBe(Texture.CLAMP_ADDRESSMODE);
      expect(tex?.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
      expect(tex?.anisotropicFilteringLevel).toBe(4);
      const ctx = tex?.getContext() as unknown as MockCanvas2DContext;
      expect(ctx.drawCalls).toBeGreaterThan(40);
    }

    // Idempotent disposal leaves zero leaked textures
    pack.dispose();
    expect(scene.textures).toHaveLength(0);
    expect(() => {
      pack.dispose();
    }).not.toThrow();
    expect(scene.textures).toHaveLength(0);
  });

  it("skips terrainBump when skipHeavyBumps is true (with cliffBump always null) while preserving foreground road/sludge bumps", () => {
    const { scene } = createBrowserLikeScene();
    const pack = createToxicWorldTextures(scene, { skipHeavyBumps: true });

    expect(pack.enabled).toBe(true);
    expect(pack.terrainBump).toBeNull();
    expect(pack.cliffBump).toBeNull();
    expect(pack.terrainDiffuse).toBeInstanceOf(DynamicTexture);
    expect(pack.cliffDiffuse).toBeInstanceOf(DynamicTexture);
    expect(pack.roadBump).toBeInstanceOf(DynamicTexture);
    expect(pack.mudSludgeBump).toBeInstanceOf(DynamicTexture);
    expect(scene.textures).toHaveLength(TEXTURE_KEYS.length - 1);

    pack.dispose();
    expect(scene.textures).toHaveLength(0);
  });

  it("builds textures progressively across yielded frames with monotonic progress, sync byte-parity, and clean cancellation", async () => {
    // 1. Headless NullEngine returns empty disabled pack immediately without yielding
    const headlessEngine = trackEngine(new NullEngine());
    const headlessScene = new Scene(headlessEngine);
    const headlessYield = vi.fn(() => Promise.resolve());
    const headlessPack = await createToxicWorldTexturesProgressive(headlessScene, {
      yieldFrame: headlessYield,
    });
    expect(headlessPack.enabled).toBe(false);
    expect(headlessYield).not.toHaveBeenCalled();
    expect(headlessScene.textures).toHaveLength(0);

    // 2. Full progressive build matches synchronous pixel output byte-for-byte
    const syncCtx = createBrowserLikeScene();
    const syncPack = createToxicWorldTextures(syncCtx.scene);

    const progCtx = createBrowserLikeScene();
    const progressEvents: { readonly ratio: number; readonly detail: string }[] = [];
    let yieldCount = 0;
    const progPack = await createToxicWorldTexturesProgressive(progCtx.scene, {
      yieldFrame: () => {
        yieldCount += 1;
        return Promise.resolve();
      },
      onProgress: (ratio, detail) => {
        progressEvents.push({ ratio, detail });
      },
    });

    expect(progPack.enabled).toBe(true);
    expect(yieldCount).toBeGreaterThanOrEqual(5);
    expect(progressEvents.length).toBeGreaterThanOrEqual(6);
    expect(progressEvents[0]?.ratio).toBe(0);
    expect(progressEvents[progressEvents.length - 1]?.ratio).toBe(1);
    for (let i = 1; i < progressEvents.length; i += 1) {
      const prev = progressEvents[i - 1];
      const curr = progressEvents[i];
      expect(curr?.ratio).toBeGreaterThanOrEqual(prev?.ratio ?? 0);
      expect(curr?.detail.length ?? 0).toBeGreaterThan(0);
    }

    expect(progCtx.scene.textures).toHaveLength(TEXTURE_KEYS.length);
    for (const key of PIXEL_SYNTH_KEYS) {
      const ctxSync = syncPack[key]?.getContext() as unknown as MockCanvas2DContext;
      const ctxProg = progPack[key]?.getContext() as unknown as MockCanvas2DContext;
      const dataSync = ctxSync.lastPutImageData?.data;
      const dataProg = ctxProg.lastPutImageData?.data;
      expect(dataSync).toBeDefined();
      expect(dataProg).toBeDefined();
      expect(dataProg?.length).toBe(dataSync?.length);
      let mismatches = 0;
      if (dataSync && dataProg) {
        for (let i = 0; i < dataSync.length; i += 1) {
          if (dataSync[i] !== dataProg[i]) mismatches += 1;
        }
      }
      expect(mismatches, `${key} progressive output diverged from sync`).toBe(0);
    }

    syncPack.dispose();
    progPack.dispose();
    expect(syncCtx.scene.textures).toHaveLength(0);
    expect(progCtx.scene.textures).toHaveLength(0);

    // 3. Mid-build cancellation cleanly disposes all partially created textures
    const cancelCtx = createBrowserLikeScene();
    let cancelYields = 0;
    let cancelled = false;
    const cancelledPack = await createToxicWorldTexturesProgressive(cancelCtx.scene, {
      yieldFrame: () => {
        cancelYields += 1;
        if (cancelYields === 2) {
          cancelled = true;
        }
        return Promise.resolve();
      },
      isCancelled: () => cancelled,
    });
    expect(cancelledPack.enabled).toBe(false);
    expect(cancelYields).toBe(2);
    expect(cancelCtx.scene.textures).toHaveLength(0);

    // 4. Mid-build scene disposal aborts cleanly without throwing
    const disposedCtx = createBrowserLikeScene();
    let disposeYields = 0;
    const disposedPack = await createToxicWorldTexturesProgressive(disposedCtx.scene, {
      yieldFrame: () => {
        disposeYields += 1;
        if (disposeYields === 2) {
          disposedCtx.scene.dispose();
        }
        return Promise.resolve();
      },
    });
    expect(disposedPack.enabled).toBe(false);
    expect(disposeYields).toBe(2);
  });

  it("supports ToxicWorldRenderer deferBuild lifecycle, static mesh merging, lean bump maps, and zero-leak disposal", async () => {
    const sim = new SludgeSquadSimulation("strike");
    const layout = sim.world;

    // 1. Safe dispose() BEFORE buildWithTextures() leaves zero leaked resources
    const earlyCtx = createBrowserLikeScene();
    const earlyCatalog = new ToxicModelCatalog(earlyCtx.scene);
    const earlyRenderer = new ToxicWorldRenderer(earlyCtx.scene, layout, earlyCatalog, {
      deferBuild: true,
    });

    expect(earlyCtx.scene.lights).toHaveLength(4);
    expect(earlyCtx.scene.meshes).toHaveLength(0);
    expect(earlyCtx.scene.textures).toHaveLength(0);

    // Safe no-ops before buildWithTextures()
    expect(() => {
      earlyRenderer.sync(sim);
      earlyRenderer.rebuildFromModels();
    }).not.toThrow();

    earlyRenderer.dispose();
    earlyCatalog.dispose();
    expect(earlyCtx.scene.lights).toHaveLength(0);
    expect(earlyCtx.scene.meshes).toHaveLength(0);
    expect(earlyCtx.scene.materials).toHaveLength(0);
    expect(earlyCtx.scene.textures).toHaveLength(0);

    // Passing a texture pack after dispose() cleanly disposes it with zero leaks
    const postDisposePack = createToxicWorldTextures(earlyCtx.scene, { skipHeavyBumps: true });
    expect(earlyCtx.scene.textures.length).toBeGreaterThan(0);
    earlyRenderer.buildWithTextures(postDisposePack);
    expect(earlyCtx.scene.textures).toHaveLength(0);

    // 2. Full deferred progressive build -> sync -> verify merged meshes & lean bumps -> dispose
    const deferredCtx = createBrowserLikeScene();
    const deferredCatalog = new ToxicModelCatalog(deferredCtx.scene);
    const renderer = new ToxicWorldRenderer(deferredCtx.scene, layout, deferredCatalog, {
      deferBuild: true,
    });

    const textures = await createToxicWorldTexturesProgressive(deferredCtx.scene, {
      skipHeavyBumps: true,
      yieldFrame: () => Promise.resolve(),
    });
    expect(textures.terrainBump).toBeNull();
    expect(textures.cliffBump).toBeNull();

    renderer.buildWithTextures(textures);
    // Repeated buildWithTextures() is a safe no-op
    renderer.buildWithTextures(textures);
    renderer.sync(sim);

    // Verify merged static world meshes replaced unmerged box/disc/strut clusters
    const meshNames = new Set(deferredCtx.scene.meshes.map((m) => m.name));
    expect(meshNames.has("static-valley-roads")).toBe(true);
    expect(meshNames.has("static-mud-banks")).toBe(true);
    expect(meshNames.has("static-mud-sludge")).toBe(true);
    expect(meshNames.has("static-mud-puddles")).toBe(true);
    expect(meshNames.has("static-colliders-walls")).toBe(true);
    expect(meshNames.has("static-colliders-steel-trim")).toBe(true);
    expect(meshNames.has("drill-dark-drill-rig-w")).toBe(true);
    expect(meshNames.has("drill-steel-drill-rig-w")).toBe(true);
    expect(meshNames.has("tower-dark-outpost-tower-1")).toBe(true);
    expect(meshNames.has("fl-dark-floodlight-outpost")).toBe(true);

    // Verify rendered scatter boulders match WorldLayout.boulders 1:1
    const renderedBoulders = deferredCtx.scene.meshes.filter((m) =>
      m.name.startsWith("scatter-boulder-"),
    );
    expect(renderedBoulders).toHaveLength(layout.boulders.length);
    for (const boulder of layout.boulders) {
      const mesh = deferredCtx.scene.meshes.find((m) => m.name === `scatter-${boulder.id}`);
      expect(mesh).toBeDefined();
      expect(mesh?.position.x).toBeCloseTo(boulder.x, 4);
      expect(mesh?.position.z).toBeCloseTo(boulder.z, 4);
      expect(mesh?.rotation.y).toBeCloseTo(boulder.yaw, 4);
    }

    // Verify distant/secondary materials omit bumpTexture while foreground road & sludge keep bumpTexture
    const getStdMat = (name: string): StandardMaterial | undefined =>
      deferredCtx.scene.materials.find(
        (m): m is StandardMaterial => m instanceof StandardMaterial && m.name === name,
      );

    expect(getStdMat("toxic-cliff-mat")?.bumpTexture).toBeNull();
    expect(getStdMat("toxic-boulder-mat")?.bumpTexture).toBeNull();
    expect(getStdMat("fb-arch-obsidian")?.bumpTexture).toBeNull();
    expect(getStdMat("toxic-ground-mat")?.bumpTexture).toBeNull();
    expect(getStdMat("toxic-road-mat")?.bumpTexture).not.toBeNull();
    expect(getStdMat("toxic-mud-sludge-mat")?.bumpTexture).not.toBeNull();

    // Clean disposal removes every mesh, material, procedural texture, and light
    renderer.dispose();
    deferredCatalog.dispose();
    expect(deferredCtx.scene.meshes).toHaveLength(0);
    expect(deferredCtx.scene.materials).toHaveLength(0);
    expect(deferredCtx.scene.textures).toHaveLength(0);
    expect(deferredCtx.scene.lights).toHaveLength(0);
  });

  it("fixes sky-dome whiteout, builds 64x64 3D vertex-colored terrain, ThinInstance props, Hub landmarks, weather, and atmosphere presets", () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("operator");
    const catalog = new ToxicModelCatalog(scene);
    const renderer = new ToxicWorldRenderer(scene, sim.world, catalog);

    // 1. Sky-dome whiteout bug fix: emissiveColor MUST be Black when emissiveTexture is attached
    const skyMat = scene.getMaterialByName("toxic-sky-dome-mat") as StandardMaterial | null;
    expect(skyMat).not.toBeNull();
    expect(skyMat?.emissiveTexture).not.toBeNull();
    expect(skyMat?.emissiveColor.r).toBe(0);
    expect(skyMat?.emissiveColor.g).toBe(0);
    expect(skyMat?.emissiveColor.b).toBe(0);

    // 2. Indexed 64x64 smooth terrain with vertex colors, shadows, and 3D heightfield displacement
    const ground = scene.getMeshByName("toxic-valley-ground") as Mesh | null;
    expect(ground).not.toBeNull();
    expect(ground?.isUnIndexed).toBe(false);
    expect(ground?.receiveShadows).toBe(true);
    const positions = ground?.getVerticesData(VertexBuffer.PositionKind);
    const colors = ground?.getVerticesData(VertexBuffer.ColorKind);
    expect(positions?.length).toBe(65 * 65 * 3);
    expect(colors?.length).toBe(65 * 65 * 4);
    let minY = Infinity;
    let maxY = -Infinity;
    if (positions) {
      for (let i = 0; i < positions.length; i += 3) {
        const vx = positions[i] ?? 0;
        const vy = positions[i + 1] ?? 0;
        const vz = positions[i + 2] ?? 0;
        if (vy < minY) minY = vy;
        if (vy > maxY) maxY = vy;
        if (i % 300 === 0) {
          expect(vy).toBeCloseTo(sampleTerrainHeight(vx, vz), 4);
        }
      }
    }
    expect(minY).toBeLessThan(-0.7);
    expect(maxY).toBeGreaterThan(2.3);

    // 3. Outpost Hub structures, backlit signs, Hub Perimeter Gate & strict <= 4 lights
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);
    // fxPointLight stays permanently enabled (no shader recompile toggles) and restricts includedOnlyMeshes to ground/road/pads
    const fxLight = scene.getLightByName("toxic-fx-flash");
    expect(fxLight?.isEnabled()).toBe(true);
    expect(fxLight?.includedOnlyMeshes.length).toBe(4);
    expect(scene.getMeshByName("hub-barracks-walls")).not.toBeNull();
    expect(scene.getMeshByName("hub-barracks-sign-face")).not.toBeNull();
    expect(scene.getMeshByName("hub-barracks-sign-face-s")).not.toBeNull();
    expect(scene.getMeshByName("hub-barracks-floor-spill")).not.toBeNull();
    expect(scene.getMeshByName("hub-barracks-wall-glow-n")).not.toBeNull();
    expect(scene.getMeshByName("hub-locker-sign-face")).not.toBeNull();
    expect(scene.getMeshByName("hub-ammo-supply-box")).not.toBeNull();
    expect(scene.getMeshByName("hub-ammo-supply-lid")).not.toBeNull();
    expect(scene.getTransformNodeByName("hub-barracks-terminal-root")).not.toBeNull();

    // Swamp water sheen uses frozen darkened slate-black material + feathered shoreline opacity mask (no animated ripple bump, no receiveShadows)
    const puddleMat = scene.getMaterialByName("toxic-mud-puddle-mat") as StandardMaterial | null;
    expect(puddleMat).not.toBeNull();
    expect(puddleMat?.opacityTexture).not.toBeNull();
    expect(puddleMat?.bumpTexture).toBeNull();
    expect(puddleMat?.isFrozen).toBe(true);
    expect(puddleMat?.disableDepthWrite).toBe(true);
    expect(puddleMat?.alpha).toBeCloseTo(0.58, 2);
    expect(scene.getMeshByName("static-mud-puddles")?.receiveShadows).toBe(false);

    // 4 varied asymmetric distant PNW conifer silhouette prototypes batched via ThinInstances
    const pineA = scene.getMeshByName("toxic-distant-pine-proto") as Mesh | null;
    const pineB = scene.getMeshByName("toxic-distant-pine-proto-b") as Mesh | null;
    const pineC = scene.getMeshByName("toxic-distant-pine-proto-c") as Mesh | null;
    const pineD = scene.getMeshByName("toxic-distant-pine-proto-d") as Mesh | null;
    expect(pineA).not.toBeNull();
    expect(pineB).not.toBeNull();
    expect(pineC).not.toBeNull();
    expect(pineD).not.toBeNull();
    const totalRimPines =
      (pineA?.thinInstanceCount ?? 0) +
      (pineB?.thinInstanceCount ?? 0) +
      (pineC?.thinInstanceCount ?? 0) +
      (pineD?.thinInstanceCount ?? 0);
    expect(totalRimPines).toBeGreaterThan(200);
    const reedProto = scene.getMeshByName("toxic-marsh-reed-proto") as Mesh | null;
    const scrubProto = scene.getMeshByName("toxic-scrub-grass-proto") as Mesh | null;
    expect(reedProto?.thinInstanceCount ?? 0).toBeGreaterThan(40);
    expect(scrubProto?.thinInstanceCount ?? 0).toBeGreaterThan(40);

    const hubArmL = scene.getTransformNodeByName("hub-gate-arm-l");
    const hubArmR = scene.getTransformNodeByName("hub-gate-arm-r");
    expect(hubArmL).not.toBeNull();
    expect(hubArmR).not.toBeNull();

    sim.mode = "hub";
    renderer.sync(sim);
    expect(hubArmL?.rotation.z).toBeCloseTo(0, 4);
    expect(hubArmR?.rotation.z).toBeCloseTo(0, 4);

    sim.mode = "playing";
    renderer.sync(sim);
    expect(hubArmL?.rotation.z).toBeCloseTo(1.38, 4);
    expect(hubArmR?.rotation.z).toBeCloseTo(-1.38, 4);

    // 4. Deterministic instanced storm rain curtain (90 streaks) & floating embers (28 motes)
    const rain0 = scene.getMeshByName("toxic-rain-0");
    const rain89 = scene.getMeshByName("toxic-rain-89");
    const ember0 = scene.getMeshByName("toxic-ember-0");
    const ember27 = scene.getMeshByName("toxic-ember-27");
    expect(rain0?.getClassName()).toBe("InstancedMesh");
    expect(rain89?.getClassName()).toBe("InstancedMesh");
    expect(ember0?.getClassName()).toBe("InstancedMesh");
    expect(ember27?.getClassName()).toBe("InstancedMesh");

    sim.visualTimeSec = 1.25;
    renderer.sync(sim);
    const rainY1 = rain0?.position.y ?? 0;
    const emberY1 = ember0?.position.y ?? 0;
    sim.visualTimeSec = 1.75;
    renderer.sync(sim);
    expect(rain0?.position.y).not.toBe(rainY1);
    expect(ember0?.position.y).not.toBe(emberY1);
    // Resetting visualTimeSec produces identical deterministic positions
    sim.visualTimeSec = 1.25;
    renderer.sync(sim);
    expect(rain0?.position.y).toBeCloseTo(rainY1, 5);
    expect(ember0?.position.y).toBeCloseTo(emberY1, 5);

    // 5. Atmosphere presets update fog/clearColor/color grading cleanly across all 3 operations
    renderer.setAtmospherePreset("red-tide");
    expect(scene.fogColor.r).toBeGreaterThan(scene.fogColor.b);
    renderer.setAtmospherePreset("slob-blitz");
    expect(scene.fogColor.b).toBeGreaterThan(scene.fogColor.r);
    renderer.setAtmospherePreset("sludge-valley");
    expect(scene.fogColor.b).toBeGreaterThan(scene.fogColor.r);

    // 6. ShadowCasterRegistrar, setShadowsPaused/setStaticPaused, infiniteDistance skyDome & Hub interior culling
    const skyDome = scene.getMeshByName("toxic-sky-dome");
    expect(skyDome?.infiniteDistance).toBe(true);

    const hubInterior = scene.getTransformNodeByName("hub-interior-root");
    expect(hubInterior).not.toBeNull();
    sim.mode = "hub";
    sim.player.z = -70;
    renderer.sync(sim);
    expect(hubInterior?.isEnabled()).toBe(true);

    sim.mode = "playing";
    sim.player.inVehicle = false;
    sim.player.z = 10;
    renderer.sync(sim);
    expect(hubInterior?.isEnabled()).toBe(false);

    sim.player.z = -30;
    renderer.sync(sim);
    expect(hubInterior?.isEnabled()).toBe(true);

    const dummyNode = new TransformNode("shadow-test-node", scene);
    expect(() => {
      renderer.registerShadowCaster(dummyNode, true);
      renderer.unregisterShadowCaster(dummyNode, true);
      renderer.setShadowsPaused(true);
      renderer.setShadowsPaused(false);
      renderer.setStaticPaused(true);
      renderer.setStaticPaused(false);
    }).not.toThrow();
    dummyNode.dispose();

    renderer.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
  });
});
