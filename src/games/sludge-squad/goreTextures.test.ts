import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it } from "vitest";
import {
  createGoreTexturePack,
  GORE_ATLAS_CELL,
  GORE_ATLAS_COLS,
  GORE_ATLAS_ROWS,
  GORE_FRAME_PUFF,
  GORE_FRAME_SPLASH,
  GORE_SPLASH_FRAMES,
  synthesizeGoreSplashAtlas,
  type GoreTexturePack,
} from "./goreTextures.ts";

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

const PIXEL_GORE_KEYS = [
  "crimson",
  "acidPuddle",
  "fireballCloud",
  "smokePlume",
  "sparkStreak",
  "blastScorch",
] as const satisfies readonly (keyof Omit<GoreTexturePack, "enabled" | "dispose">)[];

const ALL_GORE_KEYS = [...PIXEL_GORE_KEYS, "splashAtlas"] as const;

/** Alpha of one atlas cell, as a square array. */
function atlasCellAlpha(atlas: Uint8Array, frame: number): Uint8Array {
  const n = GORE_ATLAS_CELL;
  const stride = n * GORE_ATLAS_COLS;
  const ox = (frame % GORE_ATLAS_COLS) * n;
  const oy = Math.floor(frame / GORE_ATLAS_COLS) * n;
  const out = new Uint8Array(n * n);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      out[y * n + x] = atlas[((oy + y) * stride + ox + x) * 4 + 3] ?? 0;
    }
  }
  return out;
}

/** Number of separate shapes left when the cell is cut at `threshold`. */
function countIslands(alpha: Uint8Array, threshold: number, minPixels: number): number {
  const n = GORE_ATLAS_CELL;
  const seen = new Uint8Array(n * n);
  const stack: number[] = [];
  let islands = 0;
  for (let start = 0; start < alpha.length; start += 1) {
    if (seen[start] === 1 || (alpha[start] ?? 0) < threshold) {
      continue;
    }
    let pixels = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const at = stack.pop() ?? 0;
      pixels += 1;
      const x = at % n;
      for (const next of [x > 0 ? at - 1 : -1, x < n - 1 ? at + 1 : -1, at - n, at + n]) {
        if (next >= 0 && next < alpha.length && seen[next] === 0) {
          seen[next] = 1;
          if ((alpha[next] ?? 0) >= threshold) {
            stack.push(next);
          }
        }
      }
    }
    if (pixels >= minPixels) {
      islands += 1;
    }
  }
  return islands;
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

  it("generates all gore & combat VFX textures with expected sizes, alpha pixels, clean margins, and zero leaks on dispose", () => {
    const { scene } = createBrowserLikeScene();
    const pack = createGoreTexturePack(scene);

    expect(pack.enabled).toBe(true);
    expect(scene.textures).toHaveLength(ALL_GORE_KEYS.length);

    for (const key of PIXEL_GORE_KEYS) {
      const tex = pack[key];
      expect(tex).toBeInstanceOf(DynamicTexture);
      expect(tex?.hasAlpha).toBe(true);
      expect(tex?.wrapU).toBe(Texture.CLAMP_ADDRESSMODE);
      expect(tex?.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
      expect(tex?.anisotropicFilteringLevel).toBe(4);
    }
    expect(pack.splashAtlas?.getSize()).toEqual({
      width: GORE_ATLAS_COLS * GORE_ATLAS_CELL,
      height: GORE_ATLAS_ROWS * GORE_ATLAS_CELL,
    });

    // The whole pack must stay smaller than the 5.6 MB (with mips) set it replaced.
    let texels = 0;
    for (const key of ALL_GORE_KEYS) {
      const size = pack[key]?.getSize();
      texels += (size?.width ?? 0) * (size?.height ?? 0);
    }
    expect((texels * 4 * 4) / 3).toBeLessThan(2.4 * 1024 * 1024);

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

    // Blood on bodywork is dark red, not the old saturated pink-red.
    const bloodCtx = pack.crimson?.getContext() as unknown as MockCanvas2DContext;
    const blood = bloodCtx.lastPutImageData?.data ?? new Uint8ClampedArray(0);
    let red = 0;
    let other = 0;
    let count = 0;
    for (let i = 0; i < blood.length; i += 4) {
      if ((blood[i + 3] ?? 0) > 64) {
        red += blood[i] ?? 0;
        other += Math.max(blood[i + 1] ?? 0, blood[i + 2] ?? 0);
        count += 1;
      }
    }
    expect(count).toBeGreaterThan(500);
    expect(red / count).toBeLessThan(120);
    expect(red).toBeGreaterThan(other * 6);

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

    packA.dispose();
    packB.dispose();
    expect(first.scene.textures).toHaveLength(0);
    expect(second.scene.textures).toHaveLength(0);
  });

  it("draws every splash as an irregular blot that tears into pieces as it erodes", () => {
    const atlas = synthesizeGoreSplashAtlas();
    const n = GORE_ATLAS_CELL;
    const shapes = new Set<string>();
    for (let f = 0; f < GORE_SPLASH_FRAMES; f += 1) {
      const alpha = atlasCellAlpha(atlas, GORE_FRAME_SPLASH + f);
      // Outline radius over 48 directions: a disc has no spread, a starburst alternates evenly.
      const radii: number[] = [];
      for (let a = 0; a < 48; a += 1) {
        const ang = (a / 48) * Math.PI * 2;
        let r = 0;
        for (let d = 0; d < n / 2 - 1; d += 1) {
          const x = Math.round(n / 2 + Math.cos(ang) * d);
          const y = Math.round(n / 2 + Math.sin(ang) * d);
          if ((alpha[y * n + x] ?? 0) > 40) {
            r = d;
          }
        }
        radii.push(r);
      }
      const mean = radii.reduce((sum, r) => sum + r, 0) / radii.length;
      const spread = Math.sqrt(
        radii.reduce((sum, r) => sum + (r - mean) * (r - mean), 0) / radii.length,
      );
      expect(spread / mean, `splash ${String(f)} outline`).toBeGreaterThan(0.12);
      shapes.add(radii.join(","));

      const islands = Math.max(
        ...[60, 100, 140, 170, 200].map((threshold) => countIslands(alpha, threshold, 4)),
      );
      expect(islands, `splash ${String(f)} erosion`).toBeGreaterThanOrEqual(3);
    }
    expect(shapes.size).toBe(GORE_SPLASH_FRAMES);
  });

  it("keeps a clear margin round every atlas cell so frames never bleed into each other", () => {
    const atlas = synthesizeGoreSplashAtlas();
    const n = GORE_ATLAS_CELL;
    for (let f = 0; f < GORE_ATLAS_COLS * GORE_ATLAS_ROWS; f += 1) {
      const alpha = atlasCellAlpha(atlas, f);
      let covered = 0;
      let edge = 0;
      for (let i = 0; i < n; i += 1) {
        for (let m = 0; m < 2; m += 1) {
          edge = Math.max(
            edge,
            alpha[m * n + i] ?? 0,
            alpha[(n - 1 - m) * n + i] ?? 0,
            alpha[i * n + m] ?? 0,
            alpha[i * n + n - 1 - m] ?? 0,
          );
        }
      }
      for (const a of alpha) {
        if (a > 40) {
          covered += 1;
        }
      }
      expect(edge, `frame ${String(f)} margin`).toBeLessThan(8);
      expect(covered, `frame ${String(f)} coverage`).toBeGreaterThan(n * n * 0.03);
    }
    expect(GORE_FRAME_PUFF).toBeLessThan(GORE_ATLAS_COLS * GORE_ATLAS_ROWS);
  });
});
