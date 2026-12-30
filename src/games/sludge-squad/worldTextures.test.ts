import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Skeleton } from "@babylonjs/core/Bones/skeleton";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import {
  FOLIAGE_DOUGLAS_FIR_ASSET,
  GROUND_ASPHALT_ALBEDO_ASSET,
  GROUND_ASPHALT_NORMAL_ASSET,
  GROUND_CONCRETE_ALBEDO_ASSET,
  GROUND_CONCRETE_NORMAL_ASSET,
  GROUND_MUD_ALBEDO_ASSET,
  GROUND_MUD_NORMAL_ASSET,
  SKY_DAYLIGHT_PNW_ASSET,
  SKY_HUB_SUNSET_ASSET,
  SKY_MOTEL_SUNRISE_ASSET,
  SKY_SWAMP_TWILIGHT_ASSET,
} from "./assets/assets.generated.ts";
import { ToxicModelCatalog } from "./modelCatalog.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
import { ToxicWorldRenderer } from "./worldBuilder.ts";
import {
  createWorldLayoutForOperation,
  sampleMudFactor,
  sampleTerrainHeight,
  sampleTerrainHeightAnalytical,
} from "./worldData.ts";
import {
  canCreateProceduralTexture,
  createBiomeSkyTexture,
  createDouglasFirFoliageTexture,
  createHighwayAsphaltPbrPair,
  createToxicWorldTextures,
  createToxicWorldTexturesProgressive,
  generateBiomeSkyDomeTexture,
  generateDamStencilTexture,
  generateFireFlipbook4x4Texture,
  generateSmokeFlipbook4x4Texture,
  generateHighwayAsphaltTexture,
  generateMossySlateCliffPair,
  generateNeonMotelSignTexture,
  generateRoadsideBillboardTexture,
  resolveBiomeSkyAsset,
  type BiomeSkyKey,
  type ToxicWorldTexturePack,
} from "./worldTextures.ts";
import type { SkyDomeBiomeId } from "./types.ts";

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
  minLineToY: number;
  fillStyles: string[];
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
    minLineToY: Number.POSITIVE_INFINITY,
    fillStyles: [],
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
    lineTo(_x, y) {
      if (y < ctx.minLineToY) {
        ctx.minLineToY = y;
      }
    },
    quadraticCurveTo() {},
    arc() {},
    rect() {},
    fill() {
      ctx.drawCalls += 1;
      if (typeof ctx.fillStyle === "string") {
        ctx.fillStyles.push(ctx.fillStyle);
      }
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
  "concreteBump",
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

const COMPILED_PBR_KEYS = [
  "terrainDiffuse",
  "terrainBump",
  "roadDiffuse",
  "roadBump",
  "mudBankDiffuse",
  "concreteDiffuse",
  "concreteBump",
] as const satisfies readonly (typeof TEXTURE_KEYS)[number][];

const COMPILED_PBR_KEY_SET = new Set<string>(COMPILED_PBR_KEYS);

const PIXEL_SYNTH_KEYS = [
  "mudSludgeDiffuse",
  "mudSludgeBump",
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

  it("generates all 20 compiled AI PBR & procedural world textures with selective anisotropy and disposes cleanly", () => {
    const { scene } = createBrowserLikeScene();

    expect(canCreateProceduralTexture(scene)).toBe(true);
    const pack = createToxicWorldTextures(scene);
    expect(pack.enabled).toBe(true);
    expect(pack.cliffBump).toBeNull();
    expect(scene.textures).toHaveLength(TEXTURE_KEYS.length);

    for (const key of TEXTURE_KEYS) {
      const tex = pack[key];
      if (COMPILED_PBR_KEY_SET.has(key)) {
        expect(tex).toBeInstanceOf(Texture);
        expect(tex).not.toBeInstanceOf(DynamicTexture);
        expect(tex?.anisotropicFilteringLevel).toBe(4);
      } else {
        expect(tex).toBeInstanceOf(DynamicTexture);
        // The gate's hazard stripes are read at a steep angle from the road
        expect(tex?.anisotropicFilteringLevel).toBe(key === "gateHazardDiffuse" ? 4 : 1);
      }
    }

    // Verify compiled AI PBR ground, asphalt & concrete URLs
    expect(pack.terrainDiffuse?.url).toBe(GROUND_MUD_ALBEDO_ASSET.url);
    expect(pack.terrainBump?.url).toBe(GROUND_MUD_NORMAL_ASSET.url);
    expect(pack.roadDiffuse?.url).toBe(GROUND_ASPHALT_ALBEDO_ASSET.url);
    expect(pack.roadBump?.url).toBe(GROUND_ASPHALT_NORMAL_ASSET.url);
    expect(pack.mudBankDiffuse?.url).toBe(GROUND_MUD_ALBEDO_ASSET.url);
    expect(pack.concreteDiffuse?.url).toBe(GROUND_CONCRETE_ALBEDO_ASSET.url);
    expect(pack.concreteBump?.url).toBe(GROUND_CONCRETE_NORMAL_ASSET.url);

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
    expect(pack.concreteBump?.uScale).toBe(6);
    expect(pack.concreteBump?.vScale).toBe(5);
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

    // Clean disposal leaves zero leaked textures
    packA.dispose();
    packB.dispose();
    expect(first.scene.textures).toHaveLength(0);
    expect(second.scene.textures).toHaveLength(0);
  });

  it("uploads sky-dome non-inverted (invertY=false) with smooth monotonic zenith-to-horizon luminance and zero polygon cutoff bands", () => {
    const { scene } = createBrowserLikeScene();
    const updateSpy = vi.spyOn(DynamicTexture.prototype, "update");

    let pack: ToxicWorldTexturePack;
    let skyUpdateInvertYCalls: (boolean | undefined)[];
    try {
      pack = createToxicWorldTextures(scene);
      skyUpdateInvertYCalls = updateSpy.mock.calls.flatMap((args, idx) => {
        const ctxTex = updateSpy.mock.contexts[idx] as DynamicTexture | undefined;
        return ctxTex?.name === "toxic-tex-sky-dome" ? [args[0]] : [];
      });
    } finally {
      updateSpy.mockRestore();
    }

    // Babylon CreateSphere assigns uv.v = 0 to +Y zenith and uv.v = 1 to -Y nadir,
    // so sky-dome MUST upload with tex.update(false) to avoid flipping clouds underground.
    expect(skyUpdateInvertYCalls).toEqual([false]);

    const skyTex = pack.skyDiffuse;
    expect(skyTex).toBeInstanceOf(DynamicTexture);
    const skyCtx = skyTex?.getContext() as unknown as MockCanvas2DContext;
    const img = skyCtx.lastPutImageData;
    expect(img).not.toBeNull();

    if (img) {
      const { width, height, data } = img;
      const allRowLuminance: number[] = [];

      for (let y = 0; y < height; y += 1) {
        let sumLuma = 0;
        for (let x = 0; x < width; x += 1) {
          const idx = (y * width + x) * 4;
          const r = data[idx] ?? 0;
          const g = data[idx + 1] ?? 0;
          const b = data[idx + 2] ?? 0;
          sumLuma += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        }
        allRowLuminance.push(sumLuma / width);
      }

      const startRow = Math.round(height * 0.1);
      const endRow = Math.round(height * 0.49);
      const upperLuma = allRowLuminance.slice(startRow, endRow + 1);

      const zenithLuma = upperLuma[0] ?? 0;
      const midLuma = upperLuma[Math.floor(upperLuma.length * 0.45)] ?? 0;
      const horizonLuma = upperLuma[upperLuma.length - 1] ?? 0;

      // Horizon mist is monotonically brighter than mid-sky and zenith
      expect(midLuma).toBeGreaterThan(zenithLuma + 15);
      expect(horizonLuma).toBeGreaterThan(midLuma + 20);

      // No abrupt dark band dip anywhere between v = 0.10 and v = 0.49
      let runningMax = -Infinity;
      let maxDip = 0;
      for (const luma of upperLuma) {
        if (luma > runningMax) {
          runningMax = luma;
        } else {
          maxDip = Math.max(maxDip, runningMax - luma);
        }
      }
      expect(maxDip).toBeLessThan(3.0);

      // Lower hemisphere (v = 0.50..1.00) blends smoothly from horizon mist into deep twilight haze
      const equatorRow = Math.round(height * 0.5);
      const lowerMistRow = Math.round(height * 0.62);
      const nadirRow = height - 1;
      const equatorLuma = allRowLuminance[equatorRow] ?? 0;
      const lowerMistLuma = allRowLuminance[lowerMistRow] ?? 0;
      const nadirLuma = allRowLuminance[nadirRow] ?? 0;
      expect(equatorLuma).toBeGreaterThan(lowerMistLuma + 10);
      expect(lowerMistLuma).toBeGreaterThan(nadirLuma + 45);

      // Zero abrupt horizontal cutoff seams anywhere across the full height (v = 0..1)
      let maxAdjacentStep = 0;
      for (let y = 1; y < allRowLuminance.length; y += 1) {
        const step = Math.abs((allRowLuminance[y] ?? 0) - (allRowLuminance[y - 1] ?? 0));
        if (step > maxAdjacentStep) {
          maxAdjacentStep = step;
        }
      }
      expect(maxAdjacentStep).toBeLessThan(3.5);

      // Zero 2D polygon cutoff overlays painted on top of the sky dome texture
      expect(skyCtx.fillStyles).toHaveLength(0);
      expect(skyCtx.minLineToY).toBe(Number.POSITIVE_INFINITY);
    }

    pack.dispose();
    expect(scene.textures).toHaveLength(0);
  });

  it("swaps world prop fallbacks (barrels, crates, arches, class-locker, jersey-barriers, helipad-flares, chopper, nest-craters, mossy-boulders, fallen-logs) to .glb instances without leaking resources", async () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("strike");
    const layout = sim.world;

    const loader: ModelContainerLoader = (source, targetScene) => {
      const srcStr = typeof source === "string" ? source : "";
      const isChopper = srcStr.includes("extraction-chopper");
      const isThinBatch = srcStr.includes("mossy-boulder") || srcStr.includes("fallen-log");
      const mat = new PBRMaterial("mock-prop-pbr", targetScene);
      const mesh = new Mesh("mock-prop-mesh", targetScene);
      mesh.material = mat;
      const container = {
        materials: [mat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          if (isThinBatch) {
            // Simulate glTF __root__ X-reflection (diag(-1, 1, 1)) to exercise ThinInstance conjugation
            rootNode.scaling.set(-1, 1, 1);
          }
          const childMesh = new Mesh(nameFn("Child"), targetScene);
          childMesh.parent = rootNode;
          const extraNodes: TransformNode[] = [];
          if (isChopper) {
            const mainRotor = new TransformNode(nameFn("MainRotor"), targetScene);
            mainRotor.parent = rootNode;
            const tailRotor = new TransformNode(nameFn("TailRotor"), targetScene);
            tailRotor.parent = rootNode;
            extraNodes.push(mainRotor, tailRotor);
          }
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              for (const n of extraNodes) n.dispose();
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

    // Before async models resolve, procedural fallbacks exist for all swappable props & scatter
    expect(scene.meshes.some((m) => m.name.startsWith("fb-barrel-body-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-crate-body-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-arch-seg-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-wreck-chassis-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-sandbag-lo-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name === "fb-barracks-terminal-desk")).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-hub-locker-cab-"))).toBe(true);
    expect(scene.getMeshByName("hub-ammo-supply-box")).not.toBeNull();
    expect(scene.meshes.some((m) => m.name.startsWith("fb-barrier-body-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-flare-canister-"))).toBe(true);
    expect(scene.getMeshByName("fb-chopper-body")).not.toBeNull();
    expect(scene.meshes.some((m) => m.name.startsWith("nest-crater-nest-"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("scatter-boulder-"))).toBe(true);
    expect(scene.getMeshByName("toxic-fallen-log-proto")).not.toBeNull();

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
    expect(scene.meshes.some((m) => m.name.startsWith("fb-hub-locker-"))).toBe(false);
    expect(scene.getMeshByName("hub-ammo-supply-box")).toBeNull();
    expect(scene.getMeshByName("hub-ammo-supply-lid")).toBeNull();
    expect(scene.meshes.some((m) => m.name.startsWith("fb-barrier-"))).toBe(false);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-flare-canister-"))).toBe(false);
    expect(scene.getMeshByName("fb-chopper-body")).toBeNull();
    expect(scene.meshes.some((m) => m.name.startsWith("nest-crater-nest-"))).toBe(false);
    expect(scene.meshes.some((m) => m.name.startsWith("scatter-boulder-"))).toBe(false);
    expect(scene.getMeshByName("toxic-fallen-log-proto")).toBeNull();
    expect(scene.materials.some((m) => m.name.startsWith("fb-barrel-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-crate-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-arch-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-wreck-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-sandbag-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-terminal-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-locker-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-hub-ammo-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-barrier-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-flare-"))).toBe(false);
    expect(scene.materials.some((m) => m.name.startsWith("fb-chopper-"))).toBe(false);
    expect(scene.getMaterialByName("nest-crater-mat")).toBeNull();
    expect(scene.getMaterialByName("toxic-boulder-mat")).toBeNull();
    expect(scene.getMaterialByName("toxic-fallen-log-mat")).toBeNull();

    // Shared cliff diffuse texture remains intact after disposing tendril arch & boulder fallback materials
    expect(scene.textures.some((t) => t.name === "toxic-tex-cliff-diff")).toBe(true);
    expect(scene.textures.some((t) => t.name === "toxic-tex-cliff-bump")).toBe(false);

    // All barrels, crates, arches, wrecks, sandbags, terminal, locker, bench crate, barriers, flares, chopper, craters & ThinInstance scatter have live .glb meshes
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-barrel-")).length).toBe(
      layout.barrelSpawns.length,
    );
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-crate-")).length).toBe(
      layout.crateSpawns.length,
    );
    expect(scene.meshes.filter((m) => m.name.startsWith("crate-beacon-crate-")).length).toBe(
      layout.crateSpawns.length,
    );
    expect(scene.meshes.filter((m) => m.name.startsWith("crate-stencil-crate-")).length).toBe(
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
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-class-locker")).length).toBe(1);
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-hub-ammo-crate")).length).toBe(1);
    const barrierCount = layout.colliders.filter((c) => c.kind === "barrier").length;
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-barrier-")).length).toBe(barrierCount);
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-extraction-flare-")).length).toBe(4);
    expect(
      scene.meshes.filter(
        (m) => m.name.startsWith("extraction-flare-smoke-") && m.getClassName() === "InstancedMesh",
      ).length,
    ).toBe(8);
    expect(scene.getTransformNodeByName("glb-extraction-chopper_root")).not.toBeNull();
    expect(scene.meshes.filter((m) => m.name.startsWith("glb-nest-crater-")).length).toBe(
      layout.nestSpawns.length,
    );

    // ThinInstance mossy-boulder & fallen-log .glb batches (1 draw call each!)
    const boulderBatch = scene.getMeshByName("glb-mossy-boulder-batch") as Mesh | null;
    const logBatch = scene.getMeshByName("glb-fallen-log-batch") as Mesh | null;
    expect(boulderBatch).not.toBeNull();
    expect(logBatch).not.toBeNull();
    expect(boulderBatch?.thinInstanceCount).toBe(layout.boulders.length);
    expect(logBatch?.thinInstanceCount ?? 0).toBeGreaterThan(0);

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

    // Verify Extraction Chopper descends smoothly & spins MainRotor + TailRotor during extraction and victory
    const chopperRoot = scene.getTransformNodeByName("extraction-chopper-root");
    const mainRotor = scene.getTransformNodeByName("glb-extraction-chopper_MainRotor");
    const tailRotor = scene.getTransformNodeByName("glb-extraction-chopper_TailRotor");
    expect(chopperRoot).not.toBeNull();
    expect(mainRotor).not.toBeNull();
    expect(tailRotor).not.toBeNull();

    sim.stage = "extraction";
    sim.extractionRemainingSec = 35;
    sim.visualTimeSec = 1.0;
    renderer.sync(sim);
    const startY = chopperRoot?.position.y ?? 0;
    const rotorY1 = mainRotor?.rotation.y ?? 0;
    const tailX1 = tailRotor?.rotation.x ?? 0;
    expect(startY).toBeGreaterThan(22);

    sim.extractionRemainingSec = 5;
    sim.visualTimeSec = 2.0;
    renderer.sync(sim);
    const midY = chopperRoot?.position.y ?? 0;
    expect(midY).toBeLessThan(startY - 12);
    expect(mainRotor?.rotation.y).not.toBeCloseTo(rotorY1, 2);
    expect(tailRotor?.rotation.x).not.toBeCloseTo(tailX1, 2);

    const beam = scene.getMeshByName("extraction-sky-beam");
    const boardingRing = scene.getMeshByName("extraction-boarding-ring");
    expect(beam?.isVisible).toBe(true);
    expect(boardingRing?.isVisible).toBe(false);

    // An evenly scaled mesh uses another shader; the pulsing beam must never pass through that size
    for (let step = 0; step < 400; step += 1) {
      sim.visualTimeSec = 2 + step * 0.01;
      renderer.sync(sim);
      expect(Math.abs((beam?.scaling.x ?? 1) - (beam?.scaling.y ?? 1))).toBeGreaterThan(0.001);
    }

    // The chopper is on its skids, still and without a beam, once the simulation says "board"
    sim.extractionRemainingSec = 0;
    sim.extractionReadyToBoard = true;
    sim.visualTimeSec = 2.5;
    renderer.sync(sim);
    expect(chopperRoot?.position.y).toBeCloseTo(0, 4);
    const parkedX = chopperRoot?.position.x;
    expect(beam?.isVisible).toBe(false);
    expect(boardingRing?.isVisible).toBe(true);

    sim.mode = "victory";
    sim.visualTimeSec = 3.0;
    renderer.sync(sim);
    expect(scene.getTransformNodeByName("extraction-beacon-root")?.isEnabled()).toBe(true);
    expect(chopperRoot?.position.y).toBeCloseTo(0, 4);
    expect(chopperRoot?.position.x).toBeCloseTo(parkedX ?? 99, 4);

    // The next mission's extraction starts with the chopper high up again
    sim.worldRevision += 1;
    sim.mode = "hub";
    sim.stage = "nests";
    renderer.sync(sim);
    expect(scene.getTransformNodeByName("extraction-beacon-root")?.isEnabled()).toBe(false);
    sim.mode = "playing";
    sim.stage = "extraction";
    sim.extractionReadyToBoard = false;
    sim.extractionRemainingSec = 35;
    renderer.sync(sim);
    expect(chopperRoot?.position.y).toBeGreaterThan(22);

    // Clean disposal leaves zero leaked meshes, materials, procedural textures, or lights
    renderer.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("toxic-tex-"))).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
  });

  it("skips terrainBump when skipHeavyBumps is true (with cliffBump always null) while preserving foreground road/sludge bumps", () => {
    const { scene } = createBrowserLikeScene();
    const pack = createToxicWorldTextures(scene, { skipHeavyBumps: true });

    expect(pack.enabled).toBe(true);
    expect(pack.terrainBump).toBeNull();
    expect(pack.cliffBump).toBeNull();
    expect(pack.terrainDiffuse).toBeInstanceOf(Texture);
    expect(pack.cliffDiffuse).toBeInstanceOf(DynamicTexture);
    expect(pack.roadBump).toBeInstanceOf(Texture);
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

    // Verify distant/secondary materials omit bumpTexture while PBR road & sludge keep bumpTexture
    const getStdMat = (name: string): StandardMaterial | undefined =>
      deferredCtx.scene.materials.find(
        (m): m is StandardMaterial => m instanceof StandardMaterial && m.name === name,
      );
    const getPbrMat = (name: string): PBRMaterial | undefined =>
      deferredCtx.scene.materials.find(
        (m): m is PBRMaterial => m instanceof PBRMaterial && m.name === name,
      );

    expect(getStdMat("toxic-cliff-mat")?.bumpTexture).toBeNull();
    expect(getStdMat("toxic-boulder-mat")?.bumpTexture).toBeNull();
    expect(getStdMat("fb-arch-obsidian")?.bumpTexture).toBeNull();
    expect(getPbrMat("toxic-ground-mat")?.bumpTexture).toBeNull();
    expect(getPbrMat("toxic-road-mat")?.bumpTexture).not.toBeNull();
    expect(getStdMat("toxic-mud-sludge-mat")?.bumpTexture).not.toBeNull();

    // Clean disposal removes every mesh, material, procedural texture, and light
    renderer.dispose();
    deferredCatalog.dispose();
    expect(deferredCtx.scene.meshes).toHaveLength(0);
    expect(deferredCtx.scene.materials).toHaveLength(0);
    expect(deferredCtx.scene.textures).toHaveLength(0);
    expect(deferredCtx.scene.lights).toHaveLength(0);
  });

  it("fixes sky-dome whiteout, builds 96x96 3D vertex-colored terrain, ThinInstance props, Hub landmarks, weather, and atmosphere presets", () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("operator");
    const catalog = new ToxicModelCatalog(scene);
    const renderer = new ToxicWorldRenderer(scene, sim.world, catalog);

    // Hub interior root starts enabled before first sync() so Hub shader warmup compiles its materials
    expect(scene.getTransformNodeByName("hub-interior-root")?.isEnabled()).toBe(true);

    // 1. Sky-dome whiteout bug fix: uses diffuseTexture * emissiveColor tint with emissiveTexture null (disableLighting = true)
    const skyMat = scene.getMaterialByName("toxic-sky-dome-mat") as StandardMaterial | null;
    expect(skyMat).not.toBeNull();
    expect(skyMat?.diffuseTexture).not.toBeNull();
    expect(skyMat?.emissiveTexture).toBeNull();
    expect(skyMat?.disableLighting).toBe(true);
    expect(skyMat?.disableDepthWrite).toBe(true);

    // 2. Indexed 96x96 smooth terrain with vertex colors, shadows, and 3D heightfield displacement
    const ground = scene.getMeshByName("toxic-valley-ground") as Mesh | null;
    expect(ground).not.toBeNull();
    expect(ground?.isUnIndexed).toBe(false);
    expect(ground?.receiveShadows).toBe(true);
    const positions = ground?.getVerticesData(VertexBuffer.PositionKind);
    const colors = ground?.getVerticesData(VertexBuffer.ColorKind);
    expect(positions?.length).toBe(97 * 97 * 3);
    expect(colors?.length).toBe(97 * 97 * 4);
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
          expect(vy).toBeCloseTo(sampleTerrainHeightAnalytical(vx, vz, sim.world.biomeId), 4);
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

    // Swamp water sheen uses physical PBR obsidian material (roughness 0.14) + ripple normals + feathered shoreline opacity mask
    const puddleMat = scene.getMaterialByName("toxic-mud-puddle-mat") as PBRMaterial | null;
    expect(puddleMat).toBeInstanceOf(PBRMaterial);
    expect(puddleMat?.opacityTexture).not.toBeNull();
    expect(puddleMat?.bumpTexture).not.toBeNull();
    expect(puddleMat?.roughness).toBeCloseTo(0.14, 2);
    expect(puddleMat?.metallic).toBe(0);
    expect(puddleMat?.isFrozen).toBe(true);
    expect(puddleMat?.disableDepthWrite).toBe(true);
    expect(puddleMat?.alpha).toBeCloseTo(0.72, 2);
    expect(scene.getMeshByName("static-mud-puddles")?.receiveShadows).toBe(false);

    // Pitch-black jagged horizon conifer cutout cards are removed so panoramic AI sky domes show clean mountain horizons
    expect(scene.getMeshByName("toxic-distant-pine-proto")).toBeNull();
    expect(scene.getMeshByName("toxic-distant-pine-proto-b")).toBeNull();
    expect(scene.getMeshByName("toxic-distant-pine-proto-c")).toBeNull();
    expect(scene.getMeshByName("toxic-distant-pine-proto-d")).toBeNull();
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

    // 5. Atmosphere presets update fog/clearColor/color grading cleanly across all 5 biome presets
    renderer.setAtmospherePreset("red-tide");
    expect(scene.fogColor.g).toBeGreaterThan(scene.fogColor.r);
    expect(scene.fogColor.g).toBeGreaterThanOrEqual(0.5);
    expect(scene.fogDensity).toBeCloseTo(0.0062, 4);
    renderer.setAtmospherePreset("slob-blitz");
    expect(scene.fogColor.b).toBeGreaterThan(scene.fogColor.r * 3);
    renderer.setAtmospherePreset("slob-blitz", { cataclysmActive: true });
    expect(scene.fogColor.r).toBeGreaterThan(scene.fogColor.b * 3);
    renderer.setAtmospherePreset("sludge-valley", { hubMode: true });
    expect(scene.fogColor.r).toBeGreaterThan(scene.fogColor.b * 1.5);
    renderer.setAtmospherePreset("sludge-valley");
    expect(scene.fogColor.b).toBeGreaterThan(scene.fogColor.r);

    // 6. ShadowCasterRegistrar, setShadowsPaused/setStaticPaused, infiniteDistance skyDome & Hub interior culling
    const skyDome = scene.getMeshByName("toxic-sky-dome");
    expect(skyDome).not.toBeNull();
    expect(skyDome?.infiniteDistance).toBe(true);
    const skyExtents = skyDome?.getBoundingInfo().boundingBox.extendSize;
    const skyRadius = skyExtents ? Math.max(skyExtents.x, skyExtents.y, skyExtents.z) : Infinity;
    expect(skyRadius).toBeGreaterThan(0);
    expect(skyRadius).toBeLessThan(220);

    const hubInterior = scene.getTransformNodeByName("hub-interior-root");
    expect(hubInterior).not.toBeNull();
    sim.mode = "hub";
    sim.player.z = -70;
    renderer.sync(sim);
    expect(hubInterior?.isEnabled()).toBe(true);

    // Disabled throughout active mission mode even when positioned near/inside the Outpost terrace
    sim.mode = "playing";
    sim.player.inVehicle = false;
    sim.player.z = 10;
    renderer.sync(sim);
    expect(hubInterior?.isEnabled()).toBe(false);

    sim.player.z = -30;
    renderer.sync(sim);
    expect(hubInterior?.isEnabled()).toBe(false);

    sim.player.z = -54;
    renderer.sync(sim);
    expect(hubInterior?.isEnabled()).toBe(false);

    sim.player.z = -72;
    renderer.sync(sim);
    expect(hubInterior?.isEnabled()).toBe(false);

    // Re-enabled immediately on returning to Hub mode
    sim.mode = "hub";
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
    expect(
      scene.textures.filter(
        (t) => t.name.startsWith("toxic-tex-") || t.name.startsWith("op2-tex-"),
      ),
    ).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
  });

  it("delivers luminous PNW teal-slate atmosphere, storm lightning, glossy obsidian-crimson sludge, nest surge/collapse, soft floodlights/wall-wash, and landmarks", () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("strike");
    const catalog = new ToxicModelCatalog(scene);
    const renderer = new ToxicWorldRenderer(scene, sim.world, catalog);

    // 1. Glossy obsidian-crimson sludge texture contains arterial crimson veins and zero neon-lime pixels
    const sludgeMat = scene.getMaterialByName("toxic-mud-sludge-mat") as StandardMaterial | null;
    expect(sludgeMat).not.toBeNull();
    expect(sludgeMat?.isFrozen).toBe(false);
    const sludgeTex = sludgeMat?.diffuseTexture as DynamicTexture | null;
    const sludgeCtx = sludgeTex?.getContext() as unknown as MockCanvas2DContext;
    const sludgePixels = sludgeCtx.lastPutImageData?.data ?? new Uint8ClampedArray(0);
    let crimsonVeinPixels = 0;
    let neonLimePixels = 0;
    for (let i = 0; i < sludgePixels.length; i += 4) {
      const r = sludgePixels[i] ?? 0;
      const g = sludgePixels[i + 1] ?? 0;
      if (r > 110 && r > g * 2.2) {
        crimsonVeinPixels += 1;
      }
      if (g > 120 && g > r + 40) {
        neonLimePixels += 1;
      }
    }
    expect(crimsonVeinPixels).toBeGreaterThan(20);
    expect(neonLimePixels).toBe(0);

    // 2. Luminous PNW teal-slate fog & deterministic storm lightning flashes in mission mode (0 extra lights!)
    sim.startMission();
    expect(scene.fogDensity).toBeCloseTo(0.0076, 4);
    expect(scene.fogColor.g).toBeGreaterThan(0.3);
    expect(scene.fogColor.b).toBeGreaterThan(scene.fogColor.r);
    const moonLight = scene.getLightByName("toxic-moon");
    const baseMoonIntensity = moonLight?.intensity ?? 0;
    const baseFogB = scene.fogColor.b;

    sim.visualTimeSec = 0;
    renderer.sync(sim);
    expect(moonLight?.intensity).toBeCloseTo(baseMoonIntensity, 3);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Peak lightning bolt at phase = 11.25s spikes moonLight & lifts fog toward icy cyan-white
    sim.visualTimeSec = 11.25;
    renderer.sync(sim);
    expect(moonLight?.intensity ?? 0).toBeGreaterThan(baseMoonIntensity + 1.0);
    expect(scene.fogColor.b).toBeGreaterThan(baseFogB + 0.1);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // After bolt ends, exact preset intensity & fogColor restore cleanly
    sim.visualTimeSec = 12.0;
    renderer.sync(sim);
    expect(moonLight?.intensity).toBeCloseTo(baseMoonIntensity, 3);
    expect(scene.fogColor.b).toBeCloseTo(baseFogB, 3);

    // 3. Living sludge UV counter-scroll, 18 bubbling blisters, corruption aprons, mist, fire & skyline landmarks
    const u0 = sludgeTex?.uOffset ?? 0;
    sim.visualTimeSec = 14.5;
    renderer.sync(sim);
    expect(sludgeTex?.uOffset).not.toBeCloseTo(u0, 4);

    const blister0 = scene.getMeshByName("toxic-sludge-blister-0");
    const blister17 = scene.getMeshByName("toxic-sludge-blister-17");
    expect(blister0?.getClassName()).toBe("InstancedMesh");
    expect(blister17?.getClassName()).toBe("InstancedMesh");

    // All 18 sludge blisters spawn strictly outside the dry central dirt road (|x| >= 7.0) inside wet mud zones
    for (let i = 0; i < 18; i += 1) {
      const blister = scene.getMeshByName(`toxic-sludge-blister-${String(i)}`);
      expect(blister, `missing sludge blister ${String(i)}`).not.toBeNull();
      const bx = blister?.position.x ?? 0;
      const bz = blister?.position.z ?? 0;
      expect(
        Math.abs(bx),
        `blister ${String(i)} spawned on central dirt road`,
      ).toBeGreaterThanOrEqual(7.0);
      expect(
        sampleMudFactor(sim.world, bx, bz),
        `blister ${String(i)} spawned outside wet mud zone`,
      ).toBeGreaterThanOrEqual(0.4);
    }
    const blisterMat = scene.getMaterialByName(
      "toxic-sludge-blister-mat",
    ) as StandardMaterial | null;
    expect(blisterMat).not.toBeNull();
    expect(blisterMat?.specularPower).toBe(72);
    expect(blisterMat?.emissiveColor.r ?? 1).toBeLessThan(0.2);

    // Horizon & distant ridge mist cylinders attach a vertically-feathered opacityTexture (0 at top & bottom rims)
    const horizonMat = scene.getMaterialByName("toxic-horizon-band-mat") as StandardMaterial | null;
    const distantRidgeMat = scene.getMaterialByName(
      "toxic-distant-ridge-band-mat",
    ) as StandardMaterial | null;
    expect(horizonMat?.opacityTexture).toBeInstanceOf(DynamicTexture);
    expect(distantRidgeMat?.opacityTexture).toBe(horizonMat?.opacityTexture);
    const horizonTex = horizonMat?.opacityTexture as DynamicTexture | null;
    const horizonCtx = horizonTex?.getContext() as unknown as MockCanvas2DContext;
    const horizonImg = horizonCtx.lastPutImageData;
    expect(horizonImg).not.toBeNull();
    if (horizonImg) {
      const w = horizonImg.width;
      const h = horizonImg.height;
      // Top rim & bottom rim alpha are strictly 0 (no harsh sky ceiling cutoff seam)
      expect(horizonImg.data[3]).toBe(0);
      expect(horizonImg.data[(h - 1) * w * 4 + 3]).toBe(0);
      // Horizon peak row (~72% down) reaches full feather opacity
      const peakRow = Math.round((h - 1) * 0.72);
      expect(horizonImg.data[peakRow * w * 4 + 3]).toBeGreaterThan(220);
    }

    const mist0 = scene.getMeshByName("toxic-ground-mist-0");
    const mist11 = scene.getMeshByName("toxic-ground-mist-11");
    expect(mist0?.getClassName()).toBe("InstancedMesh");
    expect(mist11?.getClassName()).toBe("InstancedMesh");

    expect(scene.getMeshByName("toxic-skyline-landmarks")).not.toBeNull();
    expect(
      scene.meshes.filter(
        (m) => m.name.startsWith("toxic-wreck-fire-") && m.getClassName() === "InstancedMesh",
      ).length,
    ).toBe(6);
    expect(scene.meshes.filter((m) => m.name.startsWith("corruption-apron-nest-")).length).toBe(
      sim.world.nestSpawns.length,
    );
    expect(scene.meshes.filter((m) => m.name.startsWith("corruption-apron-arch-")).length).toBe(
      sim.world.props.filter((p) => p.kind === "tendril-arch").length * 2,
    );

    // 4. Soft feathered additive floodlight cones, warm Barracks wall-wash, smooth crags & additive crimson nest halo
    const floodOuterMat = scene.getMaterialByName(
      "toxic-flood-cone-outer",
    ) as StandardMaterial | null;
    const floodInnerMat = scene.getMaterialByName(
      "toxic-flood-cone-inner",
    ) as StandardMaterial | null;
    expect(floodOuterMat?.opacityTexture).not.toBeNull();
    expect(floodOuterMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(floodOuterMat?.disableDepthWrite).toBe(true);
    expect(floodInnerMat?.opacityTexture).not.toBeNull();
    expect(floodInnerMat?.alphaMode).toBe(Constants.ALPHA_ADD);

    const wallBounceMat = scene.getMaterialByName("hub-warm-bounce-mat") as StandardMaterial | null;
    expect(wallBounceMat?.opacityTexture).not.toBeNull();
    expect(wallBounceMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(wallBounceMat?.disableDepthWrite).toBe(true);

    const cragProto = scene.getMeshByName("toxic-crag-tall-proto") as Mesh | null;
    expect(cragProto).not.toBeNull();
    expect(cragProto?.isUnIndexed).toBe(false);

    const nestCoreMat = scene.getMaterialByName("nest-core-glow-mat") as StandardMaterial | null;
    expect(nestCoreMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(nestCoreMat?.alpha).toBeCloseTo(0.3, 2);
    expect(nestCoreMat?.emissiveColor.r).toBeGreaterThan(nestCoreMat?.emissiveColor.g ?? 1);

    // 5. Nest surge pulse & smooth 1s collapse animation + clean re-freeze on worldRevision reset
    const firstNest = sim.nests[0];
    expect(firstNest).toBeDefined();
    if (firstNest) {
      const aliveGroup = scene.getTransformNodeByName(`nest-alive-${firstNest.id}`);
      const fallbackMound = scene.getMeshByName(`fb-nest-mound-${firstNest.id}`);
      const crater = scene.getMeshByName(`nest-crater-${firstNest.id}`);
      const coreHalo = scene.getMeshByName(`nest-core-halo-${firstNest.id}`);
      const apron = scene.getMeshByName(`corruption-apron-nest-${firstNest.id}`);

      firstNest.destroyed = false;
      firstNest.surgeSec = 0;
      renderer.sync(sim);
      const idleHaloScale = coreHalo?.scaling.x ?? 0;
      const idleApronScale = apron?.scaling.x ?? 0;
      expect(aliveGroup?.isWorldMatrixFrozen).toBe(true);
      expect(fallbackMound?.isWorldMatrixFrozen).toBe(true);

      firstNest.surgeSec = 1.1;
      renderer.sync(sim);
      expect(coreHalo?.scaling.x ?? 0).toBeGreaterThan(idleHaloScale * 1.25);
      expect(apron?.scaling.x ?? 0).toBeGreaterThan(idleApronScale);

      // Mid-collapse: aliveGroup & pre-glb fallback meshes unfreeze, sink & crumple while smoking crater appears
      firstNest.destroyed = true;
      firstNest.collapseSec = 0.45;
      renderer.sync(sim);
      expect(aliveGroup?.isEnabled()).toBe(true);
      expect(crater?.isEnabled()).toBe(true);
      expect(aliveGroup?.isWorldMatrixFrozen).toBe(false);
      expect(fallbackMound?.isWorldMatrixFrozen).toBe(false);
      expect(aliveGroup?.position.y ?? 0).toBeLessThan(-0.5);
      expect(aliveGroup?.scaling.y ?? 1).toBeLessThan(0.5);

      // Collapse complete: aliveGroup hides cleanly
      firstNest.collapseSec = 0;
      renderer.sync(sim);
      expect(aliveGroup?.isEnabled()).toBe(false);
      expect(crater?.isEnabled()).toBe(true);

      // World reset restores aliveGroup transform & re-freezes world matrices on aliveGroup and fallbacks
      sim.worldRevision += 1;
      firstNest.destroyed = false;
      firstNest.collapseSec = 0;
      firstNest.surgeSec = 0;
      renderer.sync(sim);
      expect(aliveGroup?.isEnabled()).toBe(true);
      expect(aliveGroup?.position.y).toBeCloseTo(0, 4);
      expect(aliveGroup?.scaling.y).toBeCloseTo(1, 4);
      expect(aliveGroup?.isWorldMatrixFrozen).toBe(true);
      expect(fallbackMound?.isWorldMatrixFrozen).toBe(true);
    }

    renderer.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(
      scene.textures.filter(
        (t) => t.name.startsWith("toxic-tex-") || t.name.startsWith("op2-tex-"),
      ),
    ).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
  });

  it("polishes environment props: feathered conifers, matte crags, caged lamps, drill-rig seating, non-torus pylon/crate beacons, feathered extraction VFX, crossed-quad sparks & skyline aviation lights", () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("strike");
    const catalog = new ToxicModelCatalog(scene);
    const renderer = new ToxicWorldRenderer(scene, sim.world, catalog);

    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // 1. Matte rough perimeter crags & clean panoramic sky horizon (zero flat black conifer cutout cards)
    expect(scene.getMaterialByName("toxic-distant-pine-mat")).toBeNull();

    const cliffMat = scene.getMaterialByName("toxic-cliff-mat") as StandardMaterial | null;
    expect(cliffMat?.specularPower).toBe(8);
    expect(cliffMat?.specularColor.r ?? 1).toBeLessThan(0.15);

    // 2. Non-torus winch pylon strobe flares (inside cage y=2.26) & grounded crate stencil + latch-LED
    const pylonHaloMat = scene.getMaterialByName(
      "pylon-beacon-halo-mat",
    ) as StandardMaterial | null;
    expect(pylonHaloMat?.emissiveTexture).toBeInstanceOf(DynamicTexture);
    expect(pylonHaloMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    const firstPylon = sim.world.winchAnchors.find((a) => !a.isBlastGate);
    const pylonHalo = firstPylon ? scene.getMeshByName(`pylon-halo-${firstPylon.id}`) : null;
    expect(pylonHalo?.position.y).toBeCloseTo(2.26, 2);

    const firstCrate = sim.world.crateSpawns[0];
    const crateLed = firstCrate ? scene.getMeshByName(`crate-beacon-${firstCrate.id}`) : null;
    const crateStencil = firstCrate ? scene.getMeshByName(`crate-stencil-${firstCrate.id}`) : null;
    expect(crateLed?.position.y).toBeCloseTo(0.68, 2);
    expect(crateLed?.position.z).toBeCloseTo(-0.54, 2);
    expect(crateStencil?.position.y).toBeCloseTo(0.05, 2);

    // 3. Caged lamps on Outpost Gate & Blast Gate, low concrete drill pads seating drill-rig-w/e cleanly atop
    expect(scene.getMeshByName("hub-gate-lamp-cage-l")).not.toBeNull();
    expect(scene.getMeshByName("hub-gate-lamp-cage-r")).not.toBeNull();
    expect(scene.getMeshByName("blast-gate-status-cage")).not.toBeNull();
    expect(scene.getMeshByName("toxic-beacon-halo-amber-proto")).not.toBeNull();
    expect(scene.getMeshByName("toxic-beacon-halo-red-proto")).not.toBeNull();

    const drillRigW = scene.getTransformNodeByName("drill-rig-drill-rig-w");
    const drillPropW = sim.world.props.find((p) => p.id === "drill-rig-w");
    expect(drillRigW).not.toBeNull();
    if (drillRigW && drillPropW) {
      const groundY = sampleTerrainHeight(drillPropW.x, drillPropW.z);
      expect(drillRigW.position.y).toBeGreaterThan(groundY + 0.9);
    }

    // 4. Feathered extraction sky-beam, ground-flush stencil ring, additive flare flames + smoke & crossed-quad blast gate sparks
    const beamMat = scene.getMaterialByName("extraction-beam-mat") as StandardMaterial | null;
    expect(beamMat?.opacityTexture).toBeInstanceOf(DynamicTexture);
    expect(beamMat?.alphaMode).toBe(Constants.ALPHA_ADD);

    const ringMat = scene.getMaterialByName("extraction-ring-mat") as StandardMaterial | null;
    expect(ringMat?.opacityTexture).toBeInstanceOf(DynamicTexture);
    expect(ringMat?.isFrozen).toBe(false);

    const flareMat = scene.getMaterialByName("extraction-flare-mat") as StandardMaterial | null;
    expect(flareMat?.emissiveTexture).toBeInstanceOf(DynamicTexture);
    expect(flareMat?.emissiveColor.r).toBe(0);
    expect(flareMat?.emissiveColor.g).toBe(0);
    expect(flareMat?.emissiveColor.b).toBe(0);
    expect(flareMat?.alphaMode).toBe(Constants.ALPHA_ADD);

    const sparkMat = scene.getMaterialByName("blast-gate-spark-mat") as StandardMaterial | null;
    expect(sparkMat?.emissiveTexture).toBeInstanceOf(DynamicTexture);
    expect(sparkMat?.alphaMode).toBe(Constants.ALPHA_ADD);

    // 5. Far-north skyline aviation warning lights (0 extra lights)
    expect(scene.getMeshByName("toxic-skyline-aviation-lights")).not.toBeNull();
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    renderer.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(
      scene.textures.filter(
        (t) => t.name.startsWith("toxic-tex-") || t.name.startsWith("op2-tex-"),
      ),
    ).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
  });

  it("dirty-checks stationary Blast Gate transforms, settled destroyed Nest aprons, and in-place atmosphere grading", () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("strike");
    const catalog = new ToxicModelCatalog(scene);
    const renderer = new ToxicWorldRenderer(scene, sim.world, catalog);

    const gateRoot = scene.getTransformNodeByName("blast-gate-root");
    const gateLeft = scene.getTransformNodeByName("blast-gate-leaf-l");
    const gateRight = scene.getTransformNodeByName("blast-gate-leaf-r");
    const gateSparks = scene.getTransformNodeByName("blast-gate-sparks");
    expect(gateRoot).not.toBeNull();
    expect(gateLeft).not.toBeNull();
    expect(gateRight).not.toBeNull();
    if (!gateRoot || !gateLeft || !gateRight) {
      throw new Error("Expected blast gate transform nodes");
    }

    // First sync establishes closed-idle Blast Gate transforms
    sim.blastGateOpen = false;
    sim.vehicle.winchActive = false;
    sim.vehicle.winchPullingGate = false;
    renderer.sync(sim);

    const rootSetSpy = vi.spyOn(gateRoot.position, "set");
    const leftSetSpy = vi.spyOn(gateLeft.position, "set");
    const rightSetSpy = vi.spyOn(gateRight.position, "set");

    // Repeated closed-idle frames skip redundant transform writes
    sim.visualTimeSec = 1.0;
    renderer.sync(sim);
    sim.visualTimeSec = 2.0;
    renderer.sync(sim);
    expect(rootSetSpy).not.toHaveBeenCalled();
    expect(leftSetSpy).not.toHaveBeenCalled();
    expect(rightSetSpy).not.toHaveBeenCalled();

    // Winch pulling shakes gate root & enables sparks without rewriting closed leaf positions
    sim.vehicle.winchActive = true;
    sim.vehicle.winchPullingGate = true;
    sim.visualTimeSec = 2.5;
    renderer.sync(sim);
    expect(rootSetSpy).toHaveBeenCalledTimes(1);
    expect(leftSetSpy).not.toHaveBeenCalled();
    expect(rightSetSpy).not.toHaveBeenCalled();
    expect(gateSparks?.isEnabled()).toBe(true);

    // Stopping winch re-seats gate root once, then returns to zero-write idle
    sim.vehicle.winchActive = false;
    sim.vehicle.winchPullingGate = false;
    renderer.sync(sim);
    expect(gateSparks?.isEnabled()).toBe(false);
    rootSetSpy.mockClear();
    leftSetSpy.mockClear();
    rightSetSpy.mockClear();
    renderer.sync(sim);
    expect(rootSetSpy).not.toHaveBeenCalled();
    expect(leftSetSpy).not.toHaveBeenCalled();
    expect(rightSetSpy).not.toHaveBeenCalled();

    // Breaching gate parts leaves once, then skips writes on subsequent frames
    sim.blastGateOpen = true;
    renderer.sync(sim);
    expect(leftSetSpy).toHaveBeenCalledTimes(1);
    expect(rightSetSpy).toHaveBeenCalledTimes(1);
    rootSetSpy.mockClear();
    leftSetSpy.mockClear();
    rightSetSpy.mockClear();
    sim.visualTimeSec = 3.5;
    renderer.sync(sim);
    expect(rootSetSpy).not.toHaveBeenCalled();
    expect(leftSetSpy).not.toHaveBeenCalled();
    expect(rightSetSpy).not.toHaveBeenCalled();

    // Destroyed Nest sets corruptionApron settled scale once and skips redundant per-frame writes
    const firstNest = sim.nests[0];
    expect(firstNest).toBeDefined();
    if (firstNest) {
      const apron = scene.getMeshByName(`corruption-apron-nest-${firstNest.id}`);
      expect(apron).not.toBeNull();
      if (apron) {
        firstNest.destroyed = true;
        firstNest.collapseSec = 0;
        renderer.sync(sim);

        const apronSetSpy = vi.spyOn(apron.scaling, "set");
        sim.visualTimeSec = 4.0;
        renderer.sync(sim);
        sim.visualTimeSec = 5.0;
        renderer.sync(sim);
        expect(apronSetSpy).not.toHaveBeenCalled();
      }
    }

    // Atmosphere preset guards redundant calls and mutates vignetteColor in place (no Color4 alloc)
    renderer.setAtmospherePreset("sludge-valley");
    const initialVignetteRef = scene.imageProcessingConfiguration.vignetteColor;
    const vignetteSetSpy = vi.spyOn(initialVignetteRef, "set");
    renderer.setAtmospherePreset("sludge-valley");
    expect(vignetteSetSpy).not.toHaveBeenCalled();

    renderer.setAtmospherePreset("red-tide");
    expect(vignetteSetSpy).toHaveBeenCalledTimes(1);
    expect(scene.imageProcessingConfiguration.vignetteColor).toBe(initialVignetteRef);

    renderer.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(
      scene.textures.filter(
        (t) => t.name.startsWith("toxic-tex-") || t.name.startsWith("op2-tex-"),
      ),
    ).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
  });

  it("distance-culls far fog-hidden valley prop rigs (> 92m) while keeping near props, skyline/nests, and warmup props enabled", () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("strike");
    const catalog = new ToxicModelCatalog(scene);
    const renderer = new ToxicWorldRenderer(scene, sim.world, catalog);

    sim.startMission();
    sim.stage = "extraction";
    sim.player.inVehicle = false;
    sim.player.x = 0;
    sim.player.z = -70;

    // Props located > 95m north of (0, -70)
    const farWreck = scene.getTransformNodeByName("wreck-root-wreck-drill-east"); // (14.5, 39.5) -> ~110.5m
    const farSandbag = scene.getTransformNodeByName("sandbag-root-sandbag-helipad-ne"); // (7.5, 76) -> ~146.2m
    const farBarrier = scene.getTransformNodeByName("barrier-root-extract-barrier-w"); // (-15, 72.75) -> ~143.5m
    const farPylon = scene.getTransformNodeByName("pylon-root-pylon-pit-w"); // (-22, 64) -> ~135.8m
    const farBarrel = scene.getTransformNodeByName("barrel-root-barrel-10"); // (8, 66) -> ~136.2m
    const farCrate = scene.getTransformNodeByName("crate-root-crate-4"); // (24, 68) -> ~140.1m
    const farFlare = scene.getTransformNodeByName("extraction-flare-root-0"); // near helipad z ~ 74 -> ~144m

    // Near prop (< 85m) and non-culled skyline/nest landmarks
    const nearWreck = scene.getTransformNodeByName("wreck-root-wreck-ramp-east"); // (13.5, -38.5) -> ~34.3m
    const skyline = scene.getMeshByName("toxic-skyline-landmarks");
    const farNest = scene.getTransformNodeByName("nest-alive-nest-3"); // (0, 56) -> 126m (must NEVER cull!)

    expect(farWreck).not.toBeNull();
    expect(farSandbag).not.toBeNull();
    expect(farBarrier).not.toBeNull();
    expect(farPylon).not.toBeNull();
    expect(farBarrel).not.toBeNull();
    expect(farCrate).not.toBeNull();
    expect(farFlare).not.toBeNull();
    expect(nearWreck).not.toBeNull();
    expect(skyline).not.toBeNull();
    expect(farNest).not.toBeNull();

    // 1. Far props (> 95m) cull cleanly; near props, skyline, and far active Nests remain enabled
    renderer.sync(sim);
    expect(farWreck?.isEnabled()).toBe(false);
    expect(farSandbag?.isEnabled()).toBe(false);
    expect(farBarrier?.isEnabled()).toBe(false);
    expect(farPylon?.isEnabled()).toBe(false);
    expect(farBarrel?.isEnabled()).toBe(false);
    expect(farCrate?.isEnabled()).toBe(false);
    expect(farFlare?.isEnabled()).toBe(false);
    expect(nearWreck?.isEnabled()).toBe(true);
    expect(skyline?.isEnabled()).toBe(true);
    expect(farNest?.isEnabled()).toBe(true);

    // 2. Cached culled flag prevents redundant per-frame setEnabled() churn
    const wreckSetSpy = farWreck ? vi.spyOn(farWreck, "setEnabled") : null;
    const pylonSetSpy = farPylon ? vi.spyOn(farPylon, "setEnabled") : null;
    renderer.sync(sim);
    expect(wreckSetSpy).not.toHaveBeenCalled();
    expect(pylonSetSpy).not.toHaveBeenCalled();

    // 3. Shader warmup keeps all live prop roots enabled even when > 95m away
    renderer.setShaderWarmupActive(true);
    renderer.sync(sim);
    expect(farWreck?.isEnabled()).toBe(true);
    expect(farSandbag?.isEnabled()).toBe(true);
    expect(farBarrier?.isEnabled()).toBe(true);
    expect(farPylon?.isEnabled()).toBe(true);
    expect(farBarrel?.isEnabled()).toBe(true);
    expect(farCrate?.isEnabled()).toBe(true);
    expect(farFlare?.isEnabled()).toBe(true);

    // Ending warmup re-culls far props on next sync()
    renderer.setShaderWarmupActive(false);
    renderer.sync(sim);
    expect(farWreck?.isEnabled()).toBe(false);
    expect(farSandbag?.isEnabled()).toBe(false);
    expect(farBarrier?.isEnabled()).toBe(false);
    expect(farPylon?.isEnabled()).toBe(false);
    expect(farBarrel?.isEnabled()).toBe(false);
    expect(farCrate?.isEnabled()).toBe(false);
    expect(farFlare?.isEnabled()).toBe(false);

    // 4. Moving focus within < 85m re-enables all far props cleanly (while respecting exploded/unavailable state)
    const barrel10 = sim.barrels.find((b) => b.id === "barrel-10");
    if (barrel10) barrel10.exploded = true;
    sim.player.x = 0;
    sim.player.z = 50;
    renderer.sync(sim);
    expect(farWreck?.isEnabled()).toBe(true);
    expect(farSandbag?.isEnabled()).toBe(true);
    expect(farBarrier?.isEnabled()).toBe(true);
    expect(farPylon?.isEnabled()).toBe(true);
    expect(farBarrel?.isEnabled()).toBe(false); // exploded barrel stays disabled
    expect(farCrate?.isEnabled()).toBe(true);
    expect(farFlare?.isEnabled()).toBe(true);

    renderer.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(
      scene.textures.filter(
        (t) => t.name.startsWith("toxic-tex-") || t.name.startsWith("op2-tex-"),
      ),
    ).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
  });

  it("generates all 5 biome sky domes with tex.update(false), plus Neon MOTEL, Dam A-11 stencil & double-yellow highway textures", () => {
    const { scene } = createBrowserLikeScene();
    const biomes: readonly SkyDomeBiomeId[] = [
      "hub-sunset",
      "sludge-valley",
      "church-daylight",
      "motel-sunrise",
      "cataclysm-crimson",
    ];
    const updateSpy = vi.spyOn(DynamicTexture.prototype, "update");
    const created: DynamicTexture[] = [];

    try {
      for (const biome of biomes) {
        const tex = generateBiomeSkyDomeTexture(scene, biome);
        created.push(tex);
        expect(tex.wrapU).toBe(Texture.WRAP_ADDRESSMODE);
        expect(tex.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
        expect(tex.getSize()).toEqual({ width: 512, height: 256 });
      }

      // Every single biome sky dome MUST call tex.update(false) to prevent inverted clouds on Babylon CreateSphere
      const skyInvertArgs = updateSpy.mock.calls.flatMap((args, idx) => {
        const ctxTex = updateSpy.mock.contexts[idx] as DynamicTexture | undefined;
        return ctxTex?.name.startsWith("toxic-tex-sky-dome") ? [args[0]] : [];
      });
      expect(skyInvertArgs).toEqual([false, false, false, false, false]);
    } finally {
      updateSpy.mockRestore();
    }

    const avgBandRgb = (tex: DynamicTexture, yFrac: number): readonly [number, number, number] => {
      const ctx = tex.getContext() as unknown as MockCanvas2DContext;
      const img = ctx.lastPutImageData;
      expect(img).not.toBeNull();
      if (!img) return [0, 0, 0];
      const y = Math.min(img.height - 1, Math.max(0, Math.round(img.height * yFrac)));
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (let x = 0; x < img.width; x += 1) {
        const idx = (y * img.width + x) * 4;
        rSum += img.data[idx] ?? 0;
        gSum += img.data[idx + 1] ?? 0;
        bSum += img.data[idx + 2] ?? 0;
      }
      return [rSum / img.width, gSum / img.width, bSum / img.width];
    };

    const [hubTex, , dayTex, motelTex, catTex] = created;
    expect(hubTex).toBeDefined();
    expect(dayTex).toBeDefined();
    expect(motelTex).toBeDefined();
    expect(catTex).toBeDefined();
    if (hubTex && dayTex && motelTex && catTex) {
      const [hubR, , hubB] = avgBandRgb(hubTex, 0.45);
      expect(hubR).toBeGreaterThan(hubB * 1.5);

      const [dayR, dayG, dayB] = avgBandRgb(dayTex, 0.35);
      const dayLuma = 0.2126 * dayR + 0.7152 * dayG + 0.0722 * dayB;
      expect(dayLuma).toBeGreaterThan(150);

      const [motelR, , motelB] = avgBandRgb(motelTex, 0.2);
      expect(motelB).toBeGreaterThan(motelR * 2.2);

      const [catR, , catB] = avgBandRgb(catTex, 0.44);
      expect(catR).toBeGreaterThan(catB * 2.8);
    }

    // Procedural signage, roadside billboard & OP 02 double-yellow highway asphalt textures
    const neonMotelTex = generateNeonMotelSignTexture(scene);
    const billboardTex = generateRoadsideBillboardTexture(scene);
    const damStencilTex = generateDamStencilTexture(scene);
    const highwayTex = generateHighwayAsphaltTexture(scene);
    created.push(neonMotelTex, billboardTex, damStencilTex, highwayTex);

    expect(neonMotelTex.getSize()).toEqual({ width: 512, height: 256 });
    expect((neonMotelTex.getContext() as unknown as MockCanvas2DContext).drawCalls).toBeGreaterThan(
      20,
    );
    expect(billboardTex.getSize()).toEqual({ width: 512, height: 256 });
    expect(billboardTex.anisotropicFilteringLevel).toBe(4);
    expect(billboardTex.wrapU).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(billboardTex.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(
      (billboardTex.getContext() as unknown as MockCanvas2DContext).lastPutImageData,
    ).not.toBeNull();
    expect((billboardTex.getContext() as unknown as MockCanvas2DContext).drawCalls).toBeGreaterThan(
      20,
    );
    expect(damStencilTex.getSize()).toEqual({ width: 512, height: 256 });
    expect(
      (damStencilTex.getContext() as unknown as MockCanvas2DContext).lastPutImageData,
    ).not.toBeNull();
    expect(highwayTex.getSize()).toEqual({ width: 256, height: 256 });
    expect(highwayTex.anisotropicFilteringLevel).toBe(4);
    // Verify yellow double centerline stripe pixels exist in highway asphalt texture
    const hwyImg = (highwayTex.getContext() as unknown as MockCanvas2DContext).lastPutImageData;
    let yellowPixels = 0;
    if (hwyImg) {
      for (let i = 0; i < hwyImg.data.length; i += 4) {
        const r = hwyImg.data[i] ?? 0;
        const g = hwyImg.data[i + 1] ?? 0;
        const b = hwyImg.data[i + 2] ?? 0;
        if (r > 170 && g > 140 && b < 80) {
          yellowPixels += 1;
        }
      }
    }
    expect(yellowPixels).toBeGreaterThan(400);

    // High-contrast 4×4 animated fire & dark-smoke flipbook sprite sheets (512×512 RGBA)
    const fireFlip = generateFireFlipbook4x4Texture(scene);
    const smokeFlip = generateSmokeFlipbook4x4Texture(scene);
    expect(fireFlip.getSize()).toEqual({ width: 512, height: 512 });
    expect(smokeFlip.getSize()).toEqual({ width: 512, height: 512 });
    expect(fireFlip.hasAlpha).toBe(true);
    expect(smokeFlip.hasAlpha).toBe(true);
    created.push(fireFlip, smokeFlip);

    for (const tex of created) {
      tex.dispose();
    }
    expect(scene.textures).toHaveLength(0);
  });

  it("renders Hub Sunset clutter, OP 02 Daylight Church/Dam A-11, and OP 03 Neon MOTEL -> Cataclysm Crimson while enforcing activeLights <= 4 and zero leaks", async () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("strike");

    const loader: ModelContainerLoader = (_source, targetScene) => {
      const mat = new PBRMaterial("mock-biome-pbr", targetScene);
      const mesh = new Mesh("mock-biome-mesh", targetScene);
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
    renderer = new ToxicWorldRenderer(scene, sim.world, catalog);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    // 1. Hub Sunset mode: Hub clutter, sunset puddles, light cones & mountain ridge ring enabled; biome roots disabled; activeLights <= 4
    sim.mode = "hub";
    sim.visualTimeSec = 11.25;
    renderer.sync(sim);
    expect(scene.getTransformNodeByName("hub-clutter-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hub-clutter-awning-canopy")).not.toBeNull();
    expect(scene.getMeshByName("hub-clutter-steel-racks")).not.toBeNull();
    expect(scene.getMeshByName("hub-clutter-repair-bench")).not.toBeNull();
    const hubYardDrumsFallback = scene.getMeshByName("hub-yard-drums-thin");
    expect(hubYardDrumsFallback).not.toBeNull();
    expect(hubYardDrumsFallback?.isEnabled()).toBe(false);
    const hubYardDrumsBatch = scene.getMeshByName("glb-hub-yard-drums-batch") as Mesh | null;
    expect(hubYardDrumsBatch?.thinInstanceCount).toBe(13);
    const hubSupplyBoxesFallback = scene.getMeshByName("hub-clutter-supply-boxes-fallback");
    expect(hubSupplyBoxesFallback?.isEnabled()).toBe(false);
    const hubSupplyCratesBatch = scene.getMeshByName("glb-hub-supply-crates-batch") as Mesh | null;
    expect(hubSupplyCratesBatch?.thinInstanceCount).toBe(6);
    expect(scene.getMeshByName("hub-worklights-fallback")?.isEnabled()).toBe(false);
    expect(scene.meshes.some((m) => m.name.startsWith("glb-hub-worklight-0"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("glb-hub-worklight-1"))).toBe(true);
    const hubCones = scene.getMeshByName("hub-yard-cones-thin") as Mesh | null;
    expect(hubCones).not.toBeNull();
    expect(hubCones?.thinInstanceCount).toBe(6);
    const awningMat = scene.getMaterialByName("hub-canvas-awning-mat") as StandardMaterial | null;
    expect(awningMat?.diffuseTexture).not.toBeNull();
    expect(awningMat?.bumpTexture).not.toBeNull();
    const repairMat = scene.getMaterialByName(
      "hub-repair-bench-red-mat",
    ) as StandardMaterial | null;
    expect(repairMat?.diffuseTexture).not.toBeNull();
    expect(repairMat?.bumpTexture).not.toBeNull();
    const hubThinMat = scene.getMaterialByName("hub-yard-thin-mat") as StandardMaterial | null;
    expect(hubThinMat?.diffuseTexture).not.toBeNull();
    expect(scene.getMeshByName("hub-sunset-puddles")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hub-sunset-light-cones")?.isEnabled()).toBe(true);
    // Outpost furniture hides with the Outpost interior, or missions show floating table legs
    const hubInterior = scene.getTransformNodeByName("hub-interior-root");
    for (const name of ["hub-props-steel", "hub-props-concrete"]) {
      const props = scene.getMeshByName(name);
      expect(props?.isEnabled()).toBe(true);
      expect(props?.isDescendantOf(hubInterior as TransformNode)).toBe(true);
    }
    expect(scene.getMeshByName("toxic-mountain-ridge-ring")).not.toBeNull();
    const hubConcreteMat = scene.getMaterialByName("toxic-concrete-mat") as PBRMaterial | null;
    expect(hubConcreteMat).toBeInstanceOf(PBRMaterial);
    expect(hubConcreteMat?.bumpTexture).not.toBeNull();
    expect(hubConcreteMat?.roughness).toBeCloseTo(0.85, 2);
    expect(scene.getTransformNodeByName("op2-daylight-root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("op3-motel-root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("toxic-rain-root")?.isEnabled()).toBe(false);
    expect(scene.fogColor.r).toBeGreaterThan(scene.fogColor.b * 1.5);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // 2. OP 02 ("red-tide" -> church-damned): Daylight PNW Highway, recessed Dam A-11, cliffs, pines, arches, landmark-church & zero OP 01 leakage
    sim.mode = "playing";
    sim.operationId = "red-tide";
    sim.world = createWorldLayoutForOperation("red-tide");
    sim.visualTimeSec = 11.25; // Must NOT trigger lightning flash in bright daylight!
    renderer.sync(sim);
    expect(scene.getTransformNodeByName("hub-interior-root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("op2-daylight-root")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("op3-motel-root")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("static-valley-roads")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("toxic-skyline-landmarks")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("toxic-skyline-aviation-lights")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("static-colliders-walls")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("static-colliders-steel-trim")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("static-colliders-drill-plinths")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("drill-rig-drill-rig-w")?.isEnabled()).toBe(false);
    // The see-through road must be drawn before the blood, scorch and shadow decals lying on it
    const road = scene.getMeshByName("op2-highway-asphalt");
    expect(road?.alphaIndex ?? Infinity).toBeLessThan(new Mesh("any-decal", scene).alphaIndex);
    scene.getMeshByName("any-decal")?.dispose();
    expect(scene.getMeshByName("op2-dam-a11-body")).not.toBeNull();
    const damStencil = scene.getMeshByName("op2-dam-a11-stencil");
    expect(damStencil).not.toBeNull();
    expect(damStencil?.position.z ?? 0).toBeGreaterThan(140);
    expect(scene.getMeshByName("op2-church-nave-shafts")).not.toBeNull();
    expect(scene.meshes.some((m) => m.name.startsWith("glb-landmark-church"))).toBe(true);
    expect(scene.meshes.some((m) => m.name.startsWith("fb-landmark-church-"))).toBe(false);
    const fernProto = scene.getMeshByName("op2-pnw-fern-proto") as Mesh | null;
    expect(fernProto?.thinInstanceCount ?? 0).toBeGreaterThan(30);
    const op2CliffProto = scene.getMeshByName("op2-cliff-escarpments") as Mesh | null;
    expect(op2CliffProto?.thinInstanceCount ?? 0).toBeGreaterThan(15);
    const op2CliffMat = scene.getMaterialByName("op2-cliff-mat") as StandardMaterial | null;
    expect(op2CliffMat?.specularPower).toBe(6);
    expect(op2CliffMat?.bumpTexture).not.toBeNull();
    // Flat 2D cutout pine cards & black macaroni-pipe tendril arches are removed; replaced by 3D tiered conifers
    expect(scene.getMeshByName("op2-green-pine-proto")).toBeNull();
    expect(scene.getMeshByName("op2-tendril-arch-proto")).toBeNull();
    const op2ConiferProto = scene.getMeshByName("op2-conifer-3d-proto") as Mesh | null;
    expect(op2ConiferProto?.thinInstanceCount ?? 0).toBeGreaterThan(80);
    expect(op2ConiferProto?.getVerticesData(VertexBuffer.ColorKind)?.length ?? 0).toBeGreaterThan(
      0,
    );
    expect(scene.fogDensity).toBeCloseTo(0.0062, 4);
    expect(scene.getLightByName("toxic-moon")?.intensity).toBeCloseTo(2.48, 2);
    expect(scene.getMeshByName("op2-ground-seam-ao")).not.toBeNull();
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // 3. OP 03 ("slob-blitz" -> neon-motel): Bioluminescent Sunrise + Neon MOTEL + zero OP 01 / Blast Gate / Fallen Log leakage -> Crimson Cataclysm Storm
    sim.operationId = "slob-blitz";
    sim.world = createWorldLayoutForOperation("slob-blitz");
    sim.sludgeEyePhase = "watching";
    sim.cataclysmStormActive = false;
    sim.visualTimeSec = 2.0;
    renderer.sync(sim);
    expect(scene.getTransformNodeByName("op2-daylight-root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("op3-motel-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("toxic-skyline-landmarks")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("static-colliders-walls")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("blast-gate-frame")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("blast-gate-root")?.isEnabled()).toBe(false);
    const logBatchOp3 = scene.getMeshByName("glb-fallen-log-batch") as Mesh | null;
    expect(logBatchOp3?.thinInstanceCount ?? 0).toBe(0);
    expect(scene.getMeshByName("op3-motel-sign-pylon")).not.toBeNull();
    expect(scene.getMeshByName("op3-motel-neon-face")).not.toBeNull();
    expect(scene.getMeshByName("op3-billboard-face")).not.toBeNull();
    expect(scene.getMeshByName("op3-motel-buildings")).not.toBeNull();
    expect(scene.getMeshByName("op3-motel-awnings")).not.toBeNull();
    expect(scene.getMeshByName("op3-motel-windows")).not.toBeNull();
    const sunDisc = scene.getMeshByName("op3-sunrise-sun-disc");
    expect(sunDisc).not.toBeNull();
    expect(sunDisc?.position.x).toBe(0);
    expect(sunDisc?.position.z).toBe(148);
    const sunDiscMat = sunDisc?.material as StandardMaterial | null;
    expect(sunDiscMat?.disableDepthWrite).toBe(true);
    expect(sunDiscMat?.emissiveTexture?.hasAlpha).toBe(true);
    expect(sunDiscMat?.opacityTexture).toBe(sunDiscMat?.emissiveTexture);
    expect(scene.getMeshByName("op3-sunrise-road-glare")).not.toBeNull();
    expect(scene.getMeshByName("op3-sculpted-mud-ruts")).not.toBeNull();
    expect(scene.getMeshByName("op3-ground-seam-ao")).not.toBeNull();
    expect(scene.getMeshByName("static-valley-roads")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("op1-wall-base-berms")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hub-ground-seam-ao")).not.toBeNull();
    // Procedural spider-stick tendril silhouettes removed in favor of instanced SpeedTree dead-pine conifers
    expect(scene.getMeshByName("op3-skyline-tendrils")).toBeNull();
    const op3Ash = scene.getMeshByName("op3-ash-motes") as Mesh | null;
    expect(op3Ash?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(80);
    expect(scene.fogColor.b).toBeGreaterThan(scene.fogColor.r * 3);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Escalate Sludge God Eye to Cataclysm -> Smoky Amber-Crimson Sunset Storm sky, fog, and storm lightning!
    sim.sludgeEyePhase = "cataclysm";
    sim.cataclysmStormActive = true;
    sim.visualTimeSec = 11.25;
    renderer.sync(sim);
    expect(scene.fogColor.r).toBeGreaterThan(scene.fogColor.b * 2.5);
    expect(scene.fogDensity).toBeCloseTo(0.0096, 4);
    expect(scene.getLightByName("toxic-moon")?.intensity ?? 0).toBeGreaterThan(2.0);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // 4. Verify camera-cone + Cataclysm fog ThinInstance compaction culls behind-camera & far instances and restores on warmup
    sim.player.x = 0;
    sim.player.z = 40;
    sim.player.yaw = 0; // Looking North (+Z); southern boulders/pines behind camera must cull!
    sim.sludgeEyePhase = "cataclysm";
    sim.cataclysmStormActive = true;
    for (let f = 0; f < 7; f += 1) {
      renderer.sync(sim);
    }
    const boulderCat = scene.getMeshByName("glb-mossy-boulder-batch") as Mesh | null;
    expect(boulderCat?.thinInstanceCount ?? 999).toBeLessThan(sim.world.boulders.length);
    // Shader warmup restores full ThinInstance counts cleanly
    renderer.setShaderWarmupActive(true);
    renderer.sync(sim);
    expect(boulderCat?.thinInstanceCount).toBe(sim.world.boulders.length);
    renderer.setShaderWarmupActive(false);

    // 5. Verify generateMossySlateCliffPair produces valid albedo + unit normal map and disposes cleanly
    const op2CliffTexPair = generateMossySlateCliffPair(scene);
    expect(op2CliffTexPair.diffuse).toBeInstanceOf(DynamicTexture);
    expect(op2CliffTexPair.bump).toBeInstanceOf(DynamicTexture);
    op2CliffTexPair.diffuse.dispose();
    op2CliffTexPair.bump.dispose();

    // 6. Clean disposal leaves zero leaked meshes, materials, procedural textures, or lights
    renderer.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(
      scene.textures.filter(
        (t) =>
          t.name.startsWith("toxic-tex-") ||
          t.name.startsWith("op2-tex-") ||
          t.name.startsWith("op3-tex-"),
      ),
    ).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
  });

  it("loads compiled 1024x512 equirectangular biome sky domes, cracked highway PBR pair, and despilled Douglas fir foliage card with headless safety", () => {
    // Headless NullEngine safely returns null without allocating scene textures
    const headlessEngine = trackEngine(new NullEngine());
    const headlessScene = new Scene(headlessEngine);
    expect(createBiomeSkyTexture(headlessScene, "hub-outpost")).toBeNull();
    expect(createBiomeSkyTexture(headlessScene, "red-tide")).toBeNull();
    expect(createBiomeSkyTexture(headlessScene, "slob-blitz")).toBeNull();
    expect(createBiomeSkyTexture(headlessScene, "sludge-valley")).toBeNull();
    expect(createHighwayAsphaltPbrPair(headlessScene)).toBeNull();
    expect(createDouglasFirFoliageTexture(headlessScene)).toBeNull();
    expect(headlessScene.textures).toHaveLength(0);

    // Pure asset resolution covers every biome/operation alias cleanly
    const expectedMap: readonly (readonly [BiomeSkyKey, typeof SKY_HUB_SUNSET_ASSET])[] = [
      ["hub-outpost", SKY_HUB_SUNSET_ASSET],
      ["hub-sunset", SKY_HUB_SUNSET_ASSET],
      ["red-tide", SKY_DAYLIGHT_PNW_ASSET],
      ["church-daylight", SKY_DAYLIGHT_PNW_ASSET],
      ["church-damned", SKY_DAYLIGHT_PNW_ASSET],
      ["slob-blitz", SKY_MOTEL_SUNRISE_ASSET],
      ["motel-sunrise", SKY_MOTEL_SUNRISE_ASSET],
      ["neon-motel", SKY_MOTEL_SUNRISE_ASSET],
      ["cataclysm-crimson", SKY_MOTEL_SUNRISE_ASSET],
      ["sludge-valley", SKY_SWAMP_TWILIGHT_ASSET],
    ];

    const { scene } = createBrowserLikeScene();
    const created: Texture[] = [];

    for (const [biomeKey, expectedAsset] of expectedMap) {
      expect(resolveBiomeSkyAsset(biomeKey)).toBe(expectedAsset);
      expect(expectedAsset.cellWidth).toBe(1024);
      expect(expectedAsset.cellHeight).toBe(512);

      const skyTex = createBiomeSkyTexture(scene, biomeKey);
      expect(skyTex).toBeInstanceOf(Texture);
      expect(skyTex?.url).toBe(expectedAsset.url);
      expect(skyTex?.invertY).toBe(false);
      expect(skyTex?.wrapU).toBe(Texture.WRAP_ADDRESSMODE);
      expect(skyTex?.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
      expect(skyTex?.anisotropicFilteringLevel).toBe(4);
      if (skyTex) created.push(skyTex);
    }

    // Highway asphalt PBR pair (512x512 albedo + Sobel tangent normal)
    const hwyPair = createHighwayAsphaltPbrPair(scene);
    expect(hwyPair).not.toBeNull();
    expect(hwyPair?.diffuse.url).toBe(GROUND_ASPHALT_ALBEDO_ASSET.url);
    expect(hwyPair?.bump.url).toBe(GROUND_ASPHALT_NORMAL_ASSET.url);
    expect(hwyPair?.diffuse.uScale).toBe(1);
    expect(hwyPair?.diffuse.vScale).toBe(8);
    expect(hwyPair?.bump.vScale).toBe(8);
    expect(hwyPair?.diffuse.wrapU).toBe(Texture.WRAP_ADDRESSMODE);
    expect(hwyPair?.diffuse.wrapV).toBe(Texture.WRAP_ADDRESSMODE);
    expect(hwyPair?.diffuse.anisotropicFilteringLevel).toBe(4);
    expect(hwyPair?.bump.anisotropicFilteringLevel).toBe(4);
    if (hwyPair) created.push(hwyPair.diffuse, hwyPair.bump);

    // Alpha-cutout Douglas fir foliage card
    const firTex = createDouglasFirFoliageTexture(scene);
    expect(firTex).toBeInstanceOf(Texture);
    expect(firTex?.url).toBe(FOLIAGE_DOUGLAS_FIR_ASSET.url);
    expect(firTex?.hasAlpha).toBe(true);
    expect(firTex?.wrapU).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(firTex?.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(firTex?.anisotropicFilteringLevel).toBe(4);
    if (firTex) created.push(firTex);

    // High-contrast 4×4 animated fire & dark-smoke flipbook sprite sheets (512×512 RGBA)
    const fireFlip = generateFireFlipbook4x4Texture(scene);
    const smokeFlip = generateSmokeFlipbook4x4Texture(scene);
    expect(fireFlip.getSize()).toEqual({ width: 512, height: 512 });
    expect(smokeFlip.getSize()).toEqual({ width: 512, height: 512 });
    expect(fireFlip.hasAlpha).toBe(true);
    expect(smokeFlip.hasAlpha).toBe(true);
    created.push(fireFlip, smokeFlip);

    for (const tex of created) {
      tex.dispose();
    }
    expect(scene.textures).toHaveLength(0);
  });

  it("draws distant boulders with fewer triangles and drops those off to the side of the view", async () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("strike");
    const loader: ModelContainerLoader = (_source, targetScene) => {
      const containers = {
        materials: [],
        meshes: [],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const rock = CreateSphere(nameFn("Rock"), { diameter: 3, segments: 8 }, targetScene);
          rock.parent = rootNode;
          return {
            rootNodes: [rootNode],
            skeletons: [],
            animationGroups: [],
            dispose: () => {
              rootNode.dispose();
            },
          };
        },
        dispose: () => undefined,
      } as unknown as AssetContainer;
      return Promise.resolve(containers);
    };
    const catalog = new ToxicModelCatalog(scene, { loader, autoLoad: false });
    const renderer = new ToxicWorldRenderer(scene, sim.world, catalog);
    await catalog.loadProgressive({ batchSize: 65 });
    renderer.rebuildFromModels();
    sim.startMission();
    const camera = new UniversalCamera("cull-cam", new Vector3(0, 3, -40), scene);
    scene.activeCamera = camera;

    const near = scene.getMeshByName("glb-cliff-boulder-batch");
    const far = scene.getMeshByName("glb-cliff-boulder-batch-far");
    if (!(near instanceof Mesh) || !(far instanceof Mesh)) {
      throw new Error("no boulder batch");
    }
    expect(far.getTotalIndices()).toBeLessThan(near.getTotalIndices() * 0.45);
    const drawn = (yaw: number): { near: Vector3[]; far: Vector3[] } => {
      camera.rotation.set(0, yaw, 0);
      camera.computeWorldMatrix();
      renderer.sync(sim);
      const at = (mesh: Mesh): Vector3[] => {
        mesh._thinInstanceDataStorage.worldMatrices = null;
        return mesh
          .thinInstanceGetWorldMatrices()
          .slice(0, mesh.thinInstanceCount)
          .map((m) => m.multiply(mesh.computeWorldMatrix(true)).getTranslation());
      };
      return { near: at(near), far: at(far) };
    };
    const distance = (p: Vector3): number =>
      Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
    const angleOff = (p: Vector3, yaw: number): number => {
      const d = Math.atan2(p.x - camera.position.x, p.z - camera.position.z) - yaw;
      return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
    };

    const north = drawn(0);
    expect(north.far.length).toBeGreaterThan(3);
    expect(Math.min(...north.far.map(distance))).toBeGreaterThan(18);
    for (const p of north.near) expect(distance(p)).toBeLessThan(26);
    // Every direction is covered once the camera looks there, and one turn is enough to switch
    const south = drawn(Math.PI);
    const shared = north.far.filter((p) => south.far.some((q) => Vector3.Distance(p, q) < 0.01));
    expect(south.far.length).toBeGreaterThan(0);
    expect(shared.filter((p) => distance(p) > 30)).toHaveLength(0);
    for (const p of north.far) {
      if (distance(p) > 40) expect(angleOff(p, 0)).toBeLessThan(1.4);
    }

    // Nothing on screen is missing: whatever any heading shows inside this view, this view shows
    const everything = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => {
      const seen = drawn((k * Math.PI) / 4);
      return [...seen.near, ...seen.far];
    });
    const northAll = [...north.near, ...north.far];
    for (const p of everything) {
      if (angleOff(p, 0) < 0.9) {
        expect(northAll.some((q) => Vector3.Distance(p, q) < 0.01)).toBe(true);
      }
    }

    renderer.dispose();
    catalog.dispose();
  });

  it("plays skeletal Idle animation for Hub NPC Leon when skinned, stops it outside Hub, and cleans up without leaking", async () => {
    const { scene } = createBrowserLikeScene();
    const sim = new SludgeSquadSimulation("strike");

    let leonSkeleton: Skeleton | null = null;
    let leonMesh: Mesh | null = null;
    let leonIdleGroup: AnimationGroup | null = null;
    let leonWalkGroup: AnimationGroup | null = null;

    const loader: ModelContainerLoader = (source, targetScene) => {
      const mat = new PBRMaterial("mock-leon-pbr", targetScene);
      const mesh = new Mesh("mock-leon-mesh", targetScene);
      mesh.material = mat;
      const isLeon = typeof source === "string" && source.includes("npc-leon");
      const container = {
        materials: [mat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const childMesh = new Mesh(nameFn("Child"), targetScene);
          childMesh.parent = rootNode;
          const skeletons: Skeleton[] = [];
          const animationGroups: AnimationGroup[] = [];
          if (isLeon && nameFn("probe").startsWith("glb-npc-leon")) {
            const skel = new Skeleton(nameFn("Armature"), nameFn("ArmatureId"), targetScene);
            skel.needInitialSkinMatrix = true;
            childMesh.skeleton = skel;
            childMesh.computeBonesUsingShaders = false;
            childMesh.doNotSyncBoundingInfo = false;
            const idleAnim = new Animation(
              nameFn("IdleAnim"),
              "position.y",
              24,
              Animation.ANIMATIONTYPE_FLOAT,
              Animation.ANIMATIONLOOPMODE_CYCLE,
            );
            idleAnim.setKeys([
              { frame: 0, value: 0 },
              { frame: 24, value: 0.02 },
            ]);
            const walkAnim = new Animation(
              nameFn("WalkAnim"),
              "position.y",
              24,
              Animation.ANIMATIONTYPE_FLOAT,
              Animation.ANIMATIONLOOPMODE_CYCLE,
            );
            walkAnim.setKeys([
              { frame: 0, value: 0 },
              { frame: 24, value: 0.05 },
            ]);
            const idle = new AnimationGroup(nameFn("Idle"), targetScene);
            idle.addTargetedAnimation(idleAnim, childMesh);
            const walk = new AnimationGroup(nameFn("Walk"), targetScene);
            walk.addTargetedAnimation(walkAnim, childMesh);
            // Simulate glTF auto-playing animation groups on instantiate
            idle.start(true);
            walk.start(true);
            skeletons.push(skel);
            animationGroups.push(idle, walk);
            leonSkeleton = skel;
            leonMesh = childMesh;
            leonIdleGroup = idle;
            leonWalkGroup = walk;
          }
          return {
            rootNodes: [rootNode],
            skeletons,
            animationGroups,
            dispose: () => {
              for (const g of animationGroups) g.dispose();
              for (const s of skeletons) s.dispose();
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
    renderer = new ToxicWorldRenderer(scene, sim.world, catalog);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(leonSkeleton).not.toBeNull();
    expect(leonMesh).not.toBeNull();
    expect(leonIdleGroup).not.toBeNull();
    expect(leonWalkGroup).not.toBeNull();
    // Auto-started groups stopped on instantiate; skeleton & mesh GPU skinning configured
    expect((leonSkeleton as Skeleton | null)?.needInitialSkinMatrix).toBe(false);
    expect((leonMesh as Mesh | null)?.computeBonesUsingShaders).toBe(true);
    expect((leonMesh as Mesh | null)?.doNotSyncBoundingInfo).toBe(true);
    expect((leonWalkGroup as AnimationGroup | null)?.isPlaying).toBe(false);

    // Entering Hub starts Idle clip looping
    sim.mode = "hub";
    renderer.sync(sim);
    expect((leonIdleGroup as AnimationGroup | null)?.isPlaying).toBe(true);
    expect((leonWalkGroup as AnimationGroup | null)?.isPlaying).toBe(false);

    // Leaving Hub stops Idle clip cleanly
    sim.mode = "playing";
    renderer.sync(sim);
    expect((leonIdleGroup as AnimationGroup | null)?.isPlaying).toBe(false);

    // Returning to Hub resumes Idle; dispose stops & cleans up with zero leaked nodes/skeletons/groups
    sim.mode = "hub";
    renderer.sync(sim);
    expect((leonIdleGroup as AnimationGroup | null)?.isPlaying).toBe(true);

    renderer.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.skeletons).toHaveLength(0);
    expect(scene.animationGroups).toHaveLength(0);
  });
});
