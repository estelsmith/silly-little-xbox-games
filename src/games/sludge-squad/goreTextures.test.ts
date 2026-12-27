import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it } from "vitest";
import { createGoreTexturePack, type GoreTexturePack } from "./goreTextures.ts";

interface MockImageData {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

interface MockCanvas2DContext {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lastPutImageData: MockImageData | null;
  drawCalls: number;
  readonly ops: string[];
  getImageData(sx: number, sy: number, sw: number, sh: number): MockImageData;
  putImageData(imageData: MockImageData, dx: number, dy: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
  stroke(): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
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
  const ops: string[] = [];
  const ctx: MockCanvas2DContext = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lastPutImageData: null,
    drawCalls: 0,
    ops,
    getImageData(_sx, _sy, sw, sh) {
      return {
        width: sw,
        height: sh,
        data: new Uint8ClampedArray(sw * sh * 4),
      };
    },
    putImageData(imageData, dx, dy) {
      ctx.lastPutImageData = {
        width: imageData.width,
        height: imageData.height,
        data: new Uint8ClampedArray(imageData.data),
      };
      ctx.drawCalls += 1;
      ops.push(
        `putImageData:${String(imageData.width)}x${String(imageData.height)}@${String(dx)},${String(dy)}`,
      );
    },
    clearRect(x, y, w, h) {
      ctx.drawCalls += 1;
      ops.push(`clearRect:${String(x)},${String(y)},${String(w)},${String(h)}`);
    },
    fillRect(x, y, w, h) {
      ctx.drawCalls += 1;
      ops.push(`fillRect:${String(x)},${String(y)},${String(w)},${String(h)}`);
    },
    beginPath() {},
    closePath() {},
    moveTo(x, y) {
      ops.push(`M:${x.toFixed(2)},${y.toFixed(2)}`);
    },
    lineTo(x, y) {
      ops.push(`L:${x.toFixed(2)},${y.toFixed(2)}`);
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      ops.push(`Q:${cpx.toFixed(2)},${cpy.toFixed(2)},${x.toFixed(2)},${y.toFixed(2)}`);
    },
    arc(x, y, r) {
      ops.push(`A:${x.toFixed(2)},${y.toFixed(2)},${r.toFixed(2)}`);
    },
    fill() {
      ctx.drawCalls += 1;
      ops.push("fill");
    },
    stroke() {
      ctx.drawCalls += 1;
      ops.push("stroke");
    },
    save() {},
    restore() {},
    translate(x, y) {
      ops.push(`T:${x.toFixed(2)},${y.toFixed(2)}`);
    },
    rotate(a) {
      ops.push(`R:${a.toFixed(3)}`);
    },
    scale(x, y) {
      ops.push(`S:${x.toFixed(2)},${y.toFixed(2)}`);
    },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      ops.push(
        `RG:${x0.toFixed(1)},${y0.toFixed(1)},${r0.toFixed(1)},${x1.toFixed(1)},${y1.toFixed(1)},${r1.toFixed(1)}`,
      );
      return {
        addColorStop(offset: number, color: string) {
          ops.push(`CS:${offset.toFixed(2)}:${color}`);
        },
      };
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

const ALL_GORE_KEYS = [
  "crimson",
  "toxic",
  "molten",
  "bloodMist",
  "bloodPoolAtlas",
  "acidPuddle",
  "mudClod",
  "fireballCloud",
  "smokePlume",
  "sparkStreak",
  "blastScorch",
] as const satisfies readonly (keyof Omit<GoreTexturePack, "enabled" | "dispose">)[];

const PIXEL_GORE_KEYS = [
  "bloodMist",
  "bloodPoolAtlas",
  "acidPuddle",
  "mudClod",
  "fireballCloud",
  "smokePlume",
  "sparkStreak",
  "blastScorch",
] as const satisfies readonly (typeof ALL_GORE_KEYS)[number][];

const VECTOR_GORE_KEYS = [
  "crimson",
  "toxic",
  "molten",
] as const satisfies readonly (typeof ALL_GORE_KEYS)[number][];

function countOpaqueRegion(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
): number {
  let count = 0;
  for (let y = y0; y < y0 + h; y += 1) {
    const row = y * width;
    for (let x = x0; x < x0 + w; x += 1) {
      if ((data[(row + x) * 4 + 3] ?? 0) > 16) {
        count += 1;
      }
    }
  }
  return count;
}

describe("goreTextures PS3 gore & combat VFX texture pack", () => {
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

  function createBrowserLikeScene(): { readonly scene: Scene } {
    const fakeDocument = {
      addEventListener() {},
      removeEventListener() {},
      createElement(tag: string) {
        if (tag.toLowerCase() === "canvas") {
          return createMockCanvas(false);
        }
        return {};
      },
    };
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: fakeDocument,
    });
    const renderingCanvas = createMockCanvas(false);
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
    return { scene: new Scene(engine) };
  }

  it("returns disabled null pack cleanly under headless NullEngine with zero leaks", () => {
    const engine = trackEngine(new NullEngine());
    const scene = new Scene(engine);

    const pack = createGoreTexturePack(scene);
    expect(pack.enabled).toBe(false);
    for (const key of ALL_GORE_KEYS) {
      expect(pack[key]).toBeNull();
    }
    expect(scene.textures).toHaveLength(0);

    expect(() => {
      pack.dispose();
      pack.dispose();
    }).not.toThrow();
    expect(scene.textures).toHaveLength(0);
  });

  it("generates all 11 gore & combat VFX textures with expected sizes, alpha pixels, clean margins, and zero leaks on dispose", () => {
    const { scene } = createBrowserLikeScene();
    const pack = createGoreTexturePack(scene);

    expect(pack.enabled).toBe(true);
    expect(scene.textures).toHaveLength(ALL_GORE_KEYS.length);

    for (const key of ALL_GORE_KEYS) {
      const tex = pack[key];
      expect(tex).toBeInstanceOf(DynamicTexture);
      expect(tex?.hasAlpha).toBe(true);
      expect(tex?.wrapU).toBe(Texture.CLAMP_ADDRESSMODE);
      expect(tex?.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
      expect(tex?.anisotropicFilteringLevel).toBe(4);
    }

    // Verify exact resolutions for all 11 textures
    expect(pack.crimson?.getSize()).toEqual({ width: 256, height: 256 });
    expect(pack.toxic?.getSize()).toEqual({ width: 256, height: 256 });
    expect(pack.molten?.getSize()).toEqual({ width: 256, height: 256 });
    expect(pack.bloodMist?.getSize()).toEqual({ width: 256, height: 256 });
    expect(pack.bloodPoolAtlas?.getSize()).toEqual({ width: 512, height: 512 });
    expect(pack.acidPuddle?.getSize()).toEqual({ width: 256, height: 256 });
    expect(pack.mudClod?.getSize()).toEqual({ width: 128, height: 128 });
    expect(pack.fireballCloud?.getSize()).toEqual({ width: 128, height: 128 });
    expect(pack.smokePlume?.getSize()).toEqual({ width: 128, height: 128 });
    expect(pack.sparkStreak?.getSize()).toEqual({ width: 64, height: 128 });
    expect(pack.blastScorch?.getSize()).toEqual({ width: 256, height: 256 });

    // Backwards-compatible vector gore splatters execute draw calls cleanly
    for (const key of VECTOR_GORE_KEYS) {
      const ctx = pack[key]?.getContext() as unknown as MockCanvas2DContext;
      expect(ctx.drawCalls).toBeGreaterThan(40);
    }

    // Pixel-synthesized PS3 VFX textures have non-empty interior alpha & clean transparent corners
    for (const key of PIXEL_GORE_KEYS) {
      const ctx = pack[key]?.getContext() as unknown as MockCanvas2DContext;
      const img = ctx.lastPutImageData;
      expect(img, `expected putImageData for ${key}`).not.toBeNull();
      const data = img?.data ?? new Uint8ClampedArray(0);
      const width = img?.width ?? 0;
      const height = img?.height ?? 0;

      let nonEmptyAlpha = 0;
      let transparentPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3] ?? 0;
        if (a > 16) {
          nonEmptyAlpha += 1;
        } else if (a === 0) {
          transparentPixels += 1;
        }
      }
      expect(nonEmptyAlpha, `${key} should have non-empty alpha pixels`).toBeGreaterThan(500);
      expect(transparentPixels, `${key} should have transparent edge pixels`).toBeGreaterThan(200);

      // Corner pixels fade cleanly to (0,0,0,0)
      const corners = [
        0,
        (width - 1) * 4,
        (height - 1) * width * 4,
        ((height - 1) * width + (width - 1)) * 4,
      ];
      for (const cIdx of corners) {
        expect(data[cIdx]).toBe(0);
        expect(data[cIdx + 1]).toBe(0);
        expect(data[cIdx + 2]).toBe(0);
        expect(data[cIdx + 3]).toBe(0);
      }
    }

    // Verify bloodPoolAtlas has 4 distinct populated 256×256 quadrants with zero bleed on the center seam
    const atlasCtx = pack.bloodPoolAtlas?.getContext() as unknown as MockCanvas2DContext;
    const atlasData = atlasCtx.lastPutImageData?.data ?? new Uint8ClampedArray(0);
    const q0 = countOpaqueRegion(atlasData, 512, 0, 0, 256, 256);
    const q1 = countOpaqueRegion(atlasData, 512, 256, 0, 256, 256);
    const q2 = countOpaqueRegion(atlasData, 512, 0, 256, 256, 256);
    const q3 = countOpaqueRegion(atlasData, 512, 256, 256, 256, 256);
    expect(q0).toBeGreaterThan(4000);
    expect(q1).toBeGreaterThan(4000);
    expect(q2).toBeGreaterThan(4000);
    expect(q3).toBeGreaterThan(4000);
    expect(new Set([q0, q1, q2, q3]).size).toBeGreaterThanOrEqual(3);

    // Verify seam rows/columns between quadrants stay transparent (alpha === 0)
    let seamNonZero = 0;
    for (let i = 0; i < 512; i += 1) {
      if ((atlasData[(255 * 512 + i) * 4 + 3] ?? 0) !== 0) seamNonZero += 1;
      if ((atlasData[(256 * 512 + i) * 4 + 3] ?? 0) !== 0) seamNonZero += 1;
      if ((atlasData[(i * 512 + 255) * 4 + 3] ?? 0) !== 0) seamNonZero += 1;
      if ((atlasData[(i * 512 + 256) * 4 + 3] ?? 0) !== 0) seamNonZero += 1;
    }
    expect(seamNonZero).toBe(0);

    // Verify acidPuddle is predominantly bright toxic green/lime
    const acidCtx = pack.acidPuddle?.getContext() as unknown as MockCanvas2DContext;
    const acidData = acidCtx.lastPutImageData?.data ?? new Uint8ClampedArray(0);
    let acidR = 0;
    let acidG = 0;
    let acidB = 0;
    for (let i = 0; i < acidData.length; i += 4) {
      if ((acidData[i + 3] ?? 0) > 64) {
        acidR += acidData[i] ?? 0;
        acidG += acidData[i + 1] ?? 0;
        acidB += acidData[i + 2] ?? 0;
      }
    }
    expect(acidG).toBeGreaterThan(acidR * 1.6);
    expect(acidG).toBeGreaterThan(acidB * 2.2);

    // Verify arterial crimson gore mist & blood pool atlas have saturated red dominance
    const mistCtx = pack.bloodMist?.getContext() as unknown as MockCanvas2DContext;
    const mistData = mistCtx.lastPutImageData?.data ?? new Uint8ClampedArray(0);
    let mistR = 0;
    let mistG = 0;
    let mistB = 0;
    let mistCount = 0;
    for (let i = 0; i < mistData.length; i += 4) {
      if ((mistData[i + 3] ?? 0) > 64) {
        mistR += mistData[i] ?? 0;
        mistG += mistData[i + 1] ?? 0;
        mistB += mistData[i + 2] ?? 0;
        mistCount += 1;
      }
    }
    expect(mistCount).toBeGreaterThan(500);
    expect(mistR / mistCount).toBeGreaterThan(150);
    expect(mistR).toBeGreaterThan(mistG * 6);
    expect(mistR).toBeGreaterThan(mistB * 5);

    // Idempotent disposal leaves zero leaked textures
    pack.dispose();
    expect(scene.textures).toHaveLength(0);
    expect(() => {
      pack.dispose();
    }).not.toThrow();
    expect(scene.textures).toHaveLength(0);
  });

  it("produces deterministic byte-identical textures and draw commands across independent runs", () => {
    const first = createBrowserLikeScene();
    const second = createBrowserLikeScene();

    const packA = createGoreTexturePack(first.scene);
    const packB = createGoreTexturePack(second.scene);

    for (const key of PIXEL_GORE_KEYS) {
      const ctxA = packA[key]?.getContext() as unknown as MockCanvas2DContext;
      const ctxB = packB[key]?.getContext() as unknown as MockCanvas2DContext;
      const dataA = ctxA.lastPutImageData?.data;
      const dataB = ctxB.lastPutImageData?.data;
      expect(dataA).toBeDefined();
      expect(dataB).toBeDefined();
      expect(dataA?.length).toBe(dataB?.length);

      let mismatches = 0;
      if (dataA && dataB) {
        for (let i = 0; i < dataA.length; i += 1) {
          if (dataA[i] !== dataB[i]) {
            mismatches += 1;
          }
        }
      }
      expect(mismatches, `${key} differed between runs`).toBe(0);
    }

    for (const key of VECTOR_GORE_KEYS) {
      const ctxA = packA[key]?.getContext() as unknown as MockCanvas2DContext;
      const ctxB = packB[key]?.getContext() as unknown as MockCanvas2DContext;
      expect(ctxA.ops).toEqual(ctxB.ops);
    }

    packA.dispose();
    packB.dispose();
    expect(first.scene.textures).toHaveLength(0);
    expect(second.scene.textures).toHaveLength(0);
  });
});
