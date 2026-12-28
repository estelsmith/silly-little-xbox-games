import { describe, expect, it } from "vitest";
import {
  PIXEL_FONT_HEIGHT,
  drawPixelFrame,
  drawPixelPriceTag,
  drawPixelShellCoin,
  drawPixelSpeechBubble,
  drawPixelText,
  measurePixelText,
} from "./pixelFont.ts";

interface FillRectCall {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly fillStyle: string;
}

function createRecordingContext(): {
  readonly ctx: CanvasRenderingContext2D;
  readonly rects: FillRectCall[];
  readonly getSmoothing: () => boolean;
} {
  const rects: FillRectCall[] = [];
  let fillStyle = "#000000";
  let imageSmoothingEnabled = true;

  const ctx = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(val: string) {
      fillStyle = val;
    },
    get imageSmoothingEnabled() {
      return imageSmoothingEnabled;
    },
    set imageSmoothingEnabled(val: boolean) {
      imageSmoothingEnabled = val;
    },
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, fillStyle });
    },
  } as unknown as CanvasRenderingContext2D;

  return {
    ctx,
    rects,
    getSmoothing: () => imageSmoothingEnabled,
  };
}

describe("Caliber Keep pixelFont & stepped pixel UI primitives", () => {
  it("measures pixel text deterministically across scales, empty strings, punctuation, and symbols", () => {
    expect(measurePixelText("", 2)).toEqual({ width: 0, height: PIXEL_FONT_HEIGHT * 2 });
    expect(measurePixelText("A", 1)).toEqual({ width: 5, height: 7 });
    expect(measurePixelText("A", 3)).toEqual({ width: 15, height: 21 });

    // Non-positive or NaN scale safely falls back to 1
    expect(measurePixelText("AB", 0)).toEqual({ width: 11, height: 7 });
    expect(measurePixelText("AB", Number.NaN)).toEqual({ width: 11, height: 7 });

    // Proportional widths for narrow punctuation and Caliber Keep symbols
    const m1 = measurePixelText("CH I · BASTION", 2);
    const m2 = measurePixelText("30/240", 3);
    const m3 = measurePixelText("10/∞", 2);
    const m4 = measurePixelText("We aim to please!", 2);
    expect(m1.width).toBeGreaterThan(80);
    expect(m2.width).toBeGreaterThan(60);
    expect(m3.width).toBeGreaterThan(20);
    expect(m4.width).toBeGreaterThan(100);
    expect(m4.height).toBe(14);
  });

  it("renders crisp integer-snapped pixel glyphs with outline, drop shadow, alignments, and fallback chars", () => {
    const { ctx, rects, getSmoothing } = createRecordingContext();

    // Empty string is a no-op
    drawPixelText(ctx, "", 10, 10, { scale: 2, color: "#FFFFFF" });
    expect(rects).toHaveLength(0);

    // Full charset + outline + shadow + center/middle alignment
    drawPixelText(ctx, "AK-47 · 30/240 [E] ~", 100.4, 50.6, {
      scale: 2,
      color: "#FFFFFF",
      outlineColor: "#0E0C12",
      shadowColor: "#111111",
      align: "center",
      baseline: "middle",
    });

    expect(getSmoothing()).toBe(false);
    expect(rects.length).toBeGreaterThan(40);
    for (const r of rects) {
      expect(Number.isInteger(r.x)).toBe(true);
      expect(Number.isInteger(r.y)).toBe(true);
      expect(Number.isInteger(r.w)).toBe(true);
      expect(Number.isInteger(r.h)).toBe(true);
      expect(r.h).toBe(2);
    }
    expect(rects.some((r) => r.fillStyle === "#FFFFFF")).toBe(true);
    expect(rects.some((r) => r.fillStyle === "#0E0C12")).toBe(true);
    expect(rects.some((r) => r.fillStyle === "#111111")).toBe(true);

    // Right / bottom alignment with lowercase text
    const before = rects.length;
    drawPixelText(ctx, "We aim to please!", 200, 80, {
      scale: 2,
      color: "#141010",
      align: "right",
      baseline: "bottom",
    });
    expect(rects.length).toBeGreaterThan(before);
    const added = rects.slice(before);
    for (const r of added) {
      expect(r.x + r.w).toBeLessThanOrEqual(200);
      expect(r.y + r.h).toBeLessThanOrEqual(80);
    }
  });

  it("draws stepped pixel frames, parchment speech bubbles, shell coins, and diegetic price tags using only fillRect", () => {
    const { ctx, rects } = createRecordingContext();

    drawPixelFrame(ctx, 10.3, 12.7, 120, 48, {
      fill: "#10121C",
      border: "#E2E8F0",
      innerBevel: "#FFFFFF",
      outerShadow: "#0E0C12",
      notch: 4,
      borderWidth: 2,
    });
    drawPixelFrame(ctx, 0, 0, 40, 20, {
      fill: "#10121C",
      border: "#E2E8F0",
      notch: 0,
      borderWidth: 2,
    });
    drawPixelFrame(ctx, 0, 0, 80, 40, {
      fill: "#10121C",
      border: "#E2E8F0",
      notch: 6,
      borderWidth: 2,
    });

    const beforeBubble = rects.length;
    drawPixelSpeechBubble(ctx, 20, 8, 180, 36, 110);
    expect(rects.length).toBeGreaterThan(beforeBubble + 8);

    const beforeCoin = rects.length;
    drawPixelShellCoin(ctx, 12, 12, 2);
    expect(rects.length).toBeGreaterThan(beforeCoin + 4);

    const beforePrice = rects.length;
    drawPixelPriceTag(ctx, 25, 100, 20, true, 2);
    drawPixelPriceTag(ctx, 40, 200, 20, false, 2);
    expect(rects.length).toBeGreaterThan(beforePrice + 16);
    expect(rects.some((r) => r.fillStyle === "#FFE45C")).toBe(true);
    expect(rects.some((r) => r.fillStyle === "#F87171")).toBe(true);
  });
});
