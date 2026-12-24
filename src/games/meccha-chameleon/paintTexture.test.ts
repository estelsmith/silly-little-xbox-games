import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { BODY_ZONE_ORDER, PATTERN_ORDER } from "./constants.ts";
import { applyPaintOp, createDefaultPaintState } from "./paintMath.ts";
import {
  BODY_ZONE_UV_RECTS,
  canCreateDynamicTexture,
  ChameleonPaintSurface,
  createProceduralRoomTexture,
  drawPatternInRect,
  paintChameleonAtlasToContext,
  paintRoomTextureToContext,
  remapMeshUvsToRect,
  resolveBodyZoneFromUv,
  roughnessToSpecularParams,
  type RoomTextureStyle,
} from "./paintTexture.ts";

function createMock2dContext(fillRectSpy = vi.fn()): CanvasRenderingContext2D {
  const gradientStub = {
    addColorStop: vi.fn(),
  };
  return {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fillRect: fillRectSpy,
    strokeRect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    createLinearGradient: vi.fn(() => gradientStub),
  } as unknown as CanvasRenderingContext2D;
}

describe("paintTexture utilities & ChameleonPaintSurface", () => {
  it("partitions the 6 body zones cleanly across [0..1] × [0..1] UV space", () => {
    for (const zone of BODY_ZONE_ORDER) {
      const rect = BODY_ZONE_UV_RECTS[zone];
      expect(rect.u1).toBeGreaterThan(rect.u0);
      expect(rect.v1).toBeGreaterThan(rect.v0);
      const midU = (rect.u0 + rect.u1) * 0.5;
      const midV = (rect.v0 + rect.v1) * 0.5;
      expect(resolveBodyZoneFromUv(midU, midV)).toBe(zone);
    }
  });

  it("remaps primitive mesh UVs cleanly into a single body zone guttered rect", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const box = CreateBox("uv-test-box", { size: 1 }, scene);
    const rect = BODY_ZONE_UV_RECTS.torso;

    remapMeshUvsToRect(box, rect, 0.01);
    const uvs = box.getVerticesData(VertexBuffer.UVKind);
    expect(uvs).not.toBeNull();
    if (uvs) {
      for (let i = 0; i < uvs.length; i += 2) {
        const u = uvs[i] ?? -1;
        const v = uvs[i + 1] ?? -1;
        expect(u).toBeGreaterThanOrEqual(rect.u0);
        expect(u).toBeLessThanOrEqual(rect.u1);
        expect(v).toBeGreaterThanOrEqual(rect.v0);
        expect(v).toBeLessThanOrEqual(rect.v1);
      }
    }

    box.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("maps roughness monotonically from super-glossy latex (0.0) to chalky matte (0.95)", () => {
    const glossy = roughnessToSpecularParams(0.0);
    const satin = roughnessToSpecularParams(0.45);
    const matte = roughnessToSpecularParams(0.95);

    expect(glossy.specularPower).toBe(128);
    expect(glossy.specularIntensity).toBeCloseTo(0.92, 2);
    expect(satin.specularPower).toBeLessThan(glossy.specularPower);
    expect(satin.specularPower).toBeGreaterThan(matte.specularPower);
    expect(matte.specularPower).toBe(6);
    expect(matte.specularIntensity).toBeCloseTo(0.06, 2);
  });

  it("renders all 8 pattern stamps, all bespoke room texture styles, and chameleon paint atlases onto a 2D canvas", () => {
    const fillRectSpy = vi.fn();
    const ctx = createMock2dContext(fillRectSpy);
    for (const pattern of PATTERN_ORDER) {
      expect(() => {
        drawPatternInRect(ctx, pattern, "#3EFFD3", "#141416", 0, 0, 128, 128);
      }).not.toThrow();
    }

    const roomStyles: readonly RoomTextureStyle[] = [
      "damask-green",
      "walnut-panel",
      "marble-diamond",
      "barn-sky",
      "barn-turf",
      "barn-wood",
      "backrooms-damask",
      "backrooms-carpet",
      "brick",
    ];
    for (const style of roomStyles) {
      expect(() => {
        paintRoomTextureToContext(ctx, 256, style, "#4F6E1E", "#2A3B10");
      }).not.toThrow();
    }

    let paint = createDefaultPaintState();
    paint = applyPaintOp(paint, {
      kind: "pattern",
      zone: "torso",
      colorHex: "#4F6E1E",
      secondaryHex: "#2A3B10",
      pattern: "stripes",
    });
    paint = applyPaintOp(paint, {
      kind: "fill",
      zone: "all",
      colorHex: "#3EFFD3",
    });
    paint = applyPaintOp(paint, {
      kind: "stroke",
      zone: "head",
      colorHex: "#E821A5",
      u: 0.16,
      v: 0.75,
      radiusUv: 0.06,
    });
    paint = applyPaintOp(paint, {
      kind: "stroke",
      zone: "all",
      colorHex: "#FFE63B",
      u: 0.5,
      v: 0.25,
      radiusUv: 0.05,
    });
    expect(() => {
      paintChameleonAtlasToContext(ctx, 512, paint);
    }).not.toThrow();
    expect(fillRectSpy).toHaveBeenCalled();

    // Regression: single freehand brush stroke on an unpainted mannequin keeps base white (does not tint entire zone)
    const strokeFillStyles: string[] = [];
    const strokeCtx = createMock2dContext(
      vi.fn(() => {
        if (typeof strokeCtx.fillStyle === "string") {
          strokeFillStyles.push(strokeCtx.fillStyle);
        }
      }),
    );
    const strokeOnly = applyPaintOp(createDefaultPaintState(), {
      kind: "stroke",
      zone: "torso",
      colorHex: "#E821A5",
      u: 0.5,
      v: 0.75,
      radiusUv: 0.04,
    });
    paintChameleonAtlasToContext(strokeCtx, 512, strokeOnly);
    expect(strokeFillStyles).toEqual(["#EDEFF2"]);
  });

  it("gracefully falls back under NullEngine without rendering canvas and syncs color & gloss", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    expect(canCreateDynamicTexture(scene)).toBe(false);
    expect(createProceduralRoomTexture(scene, "room-test", "damask-green", "#4F6E1E")).toBeNull();

    const surface = new ChameleonPaintSurface(scene, "player-cham", 512, 4);
    expect(surface.resolution).toBe(512);
    expect(surface.material.maxSimultaneousLights).toBe(4);

    let paint = createDefaultPaintState();
    expect(surface.sync(paint)).toBe(true);
    // Second sync with identical revision & roughness is a zero-work no-op
    expect(surface.sync(paint)).toBe(false);

    // Paint glossy mint latex
    paint = applyPaintOp(paint, { kind: "fill", zone: "all", colorHex: "#3EFFD3" }, 0.0);
    expect(surface.sync(paint)).toBe(true);
    expect(surface.material.specularPower).toBe(128);
    expect(surface.material.diffuseColor.g).toBeGreaterThan(0.9);

    // Reveal emissive highlight set/clear
    surface.setRevealHighlight(new Color3(0.2, 0.9, 0.5));
    expect(surface.material.emissiveColor.g).toBeCloseTo(0.9, 2);
    surface.setRevealHighlight(null);
    expect(surface.material.emissiveColor.g).toBe(0);

    // Roughness-only change (identical revision) updates specular without triggering atlas/diffuse redraw
    const diffuseBefore = surface.material.diffuseColor.clone();
    const roughOnlyPaint = { ...paint, roughness: 0.9 };
    expect(roughOnlyPaint.revision).toBe(paint.revision);
    expect(surface.sync(roughOnlyPaint)).toBe(true);
    expect(surface.material.specularPower).toBe(roughnessToSpecularParams(0.9).specularPower);
    expect(surface.material.diffuseColor.equals(diffuseBefore)).toBe(true);

    surface.dispose();
    // Sync after dispose is safe no-op
    expect(surface.sync(paint)).toBe(false);

    scene.dispose();
    engine.dispose();
  });

  it("keeps unpainted base porcelain-white and preserves 2-color pattern secondary color past 64 strokes", () => {
    // (a) 70 brush strokes on an unpainted chameleon must NOT snap the whole zone solid at op 64
    let strokeOnly = createDefaultPaintState();
    for (let i = 0; i < 70; i += 1) {
      strokeOnly = applyPaintOp(strokeOnly, {
        kind: "stroke",
        zone: "torso",
        colorHex: "#E821A5",
        u: 0.4 + (i % 10) * 0.02,
        v: 0.6 + Math.floor(i / 10) * 0.02,
        radiusUv: 0.04,
      });
    }
    const strokeFillStyles: string[] = [];
    const strokeCtx = createMock2dContext(
      vi.fn(() => {
        if (typeof strokeCtx.fillStyle === "string") {
          strokeFillStyles.push(strokeCtx.fillStyle);
        }
      }),
    );
    paintChameleonAtlasToContext(strokeCtx, 512, strokeOnly);
    expect(strokeFillStyles).toEqual(["#EDEFF2"]);

    // (b) 70 brush strokes over a 2-color stripes pattern preserve BOTH primary & secondary colors after op #0 is evicted
    let striped = applyPaintOp(createDefaultPaintState(), {
      kind: "pattern",
      zone: "all",
      colorHex: "#3EFFD3",
      secondaryHex: "#E821A5",
      pattern: "stripes",
    });
    for (let i = 0; i < 70; i += 1) {
      striped = applyPaintOp(striped, {
        kind: "stroke",
        zone: "head",
        colorHex: "#FFE63B",
        u: 0.1 + (i % 5) * 0.02,
        v: 0.7,
        radiusUv: 0.03,
      });
    }
    expect(striped.ops.every((op) => op.kind === "stroke")).toBe(true);

    const stripeFillStyles: string[] = [];
    const stripeCtx = createMock2dContext(
      vi.fn(() => {
        if (typeof stripeCtx.fillStyle === "string") {
          stripeFillStyles.push(stripeCtx.fillStyle);
        }
      }),
    );
    paintChameleonAtlasToContext(stripeCtx, 512, striped);
    expect(stripeFillStyles).toContain("#3EFFD3");
    expect(stripeFillStyles).toContain("#E821A5");
  });

  it("memoizes the 2D canvas capability probe per document in canCreateDynamicTexture", () => {
    const originalDocument = Reflect.get(globalThis, "document") as Document | undefined;
    const createElementSpy = vi.fn(() => ({
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({})),
    }));
    const fakeDoc = { createElement: createElementSpy } as unknown as Document;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: fakeDoc,
    });
    try {
      const fakeScene = {
        getEngine: () => ({
          getRenderingCanvas: () => ({}),
        }),
      } as unknown as Scene;

      expect(canCreateDynamicTexture(fakeScene)).toBe(true);
      expect(canCreateDynamicTexture(fakeScene)).toBe(true);
      expect(canCreateDynamicTexture(fakeScene)).toBe(true);
      expect(createElementSpy).toHaveBeenCalledTimes(1);
    } finally {
      if (originalDocument === undefined) {
        Reflect.deleteProperty(globalThis, "document");
      } else {
        Object.defineProperty(globalThis, "document", {
          configurable: true,
          writable: true,
          value: originalDocument,
        });
      }
    }
  });
});
