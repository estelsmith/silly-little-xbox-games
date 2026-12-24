import { describe, expect, it } from "vitest";
import { DEFAULT_CHAMELEON_HEX, DEFAULT_CHAMELEON_ROUGHNESS, MAX_PAINT_OPS } from "./constants.ts";
import {
  applyPaintOp,
  computeBuriedRatio,
  computeColorSimilarity,
  createDefaultPaintState,
  evaluateCamouflage,
  generateAiChameleonPaint,
  hexToHsv,
  hexToRgb,
  hsvToHex,
  normalizeHex,
  rgbToHex,
} from "./paintMath.ts";
import { getStageDefinition } from "./stages.ts";

describe("paintMath", () => {
  it("normalizes 6-char, 3-char, and malformed hex strings safely", () => {
    expect(normalizeHex("#3effd3")).toBe("#3EFFD3");
    expect(normalizeHex("abc")).toBe("#AABBCC");
    expect(normalizeHex("not-a-color")).toBe(DEFAULT_CHAMELEON_HEX);
  });

  it("converts RGB <-> Hex and clamps out-of-range channels", () => {
    expect(hexToRgb("#3EFFD3")).toEqual({ r: 62, g: 255, b: 211 });
    expect(rgbToHex({ r: 62, g: 255, b: 211 })).toBe("#3EFFD3");
    expect(rgbToHex({ r: -20, g: 310, b: Number.NaN })).toBe("#00FF00");
  });

  it("round-trips HSV <-> Hex across all 6 hue sectors and grayscale", () => {
    const samples = [
      "#FF0000", // 0 deg
      "#E6EC1C", // ~60 deg
      "#00FF44", // ~120 deg
      "#1FC2A8", // ~180 deg
      "#2B4FD9", // ~240 deg
      "#E821A5", // ~300 deg
      "#EDEFF2", // low saturation
      "#000000", // black
    ];

    for (const hex of samples) {
      const hsv = hexToHsv(hex);
      const roundTripped = hsvToHex(hsv.h, hsv.s, hsv.v);
      expect(computeColorSimilarity(hex, roundTripped)).toBeGreaterThan(0.985);
    }

    // Wraparound and non-finite safety
    expect(hsvToHex(-60, 1, 1)).toBe("#FF00FF");
    expect(hsvToHex(420, 1, 1)).toBe("#FFFF00");
    expect(hsvToHex(Number.NaN, Number.NaN, Number.NaN)).toBe("#000000");
  });

  it("computes perceptual color similarity with 1.0 for exact match and low score for opposites", () => {
    expect(computeColorSimilarity("#3EFFD3", "#3EFFD3")).toBe(1);
    expect(computeColorSimilarity("#000000", "#FFFFFF")).toBeLessThan(0.05);
    expect(computeColorSimilarity("#4F6E1E", "#48651A")).toBeGreaterThan(0.95);
    expect(computeColorSimilarity("#4F6E1E", "#E821A5")).toBeLessThan(0.5);
  });

  it("applies fill, pattern, and stroke paint ops while capping history and updating revision", () => {
    let paint = createDefaultPaintState();
    expect(paint.baseHex).toBe(DEFAULT_CHAMELEON_HEX);
    expect(paint.roughness).toBe(DEFAULT_CHAMELEON_ROUGHNESS);
    expect(paint.revision).toBe(1);

    paint = applyPaintOp(
      paint,
      {
        kind: "pattern",
        zone: "all",
        colorHex: "#4f6e1e",
        secondaryHex: "#2a3b10",
        pattern: "stripes",
      },
      0.74,
    );
    expect(paint.baseHex).toBe("#4F6E1E");
    expect(paint.zonePattern.torso).toBe("stripes");
    expect(paint.zonePattern.head).toBe("stripes");
    expect(paint.roughness).toBe(0.74);
    expect(paint.revision).toBe(2);

    // Single-zone fill updates only that zone
    paint = applyPaintOp(paint, {
      kind: "fill",
      zone: "head",
      colorHex: "#C99A2E",
    });
    expect(paint.zoneHex.head).toBe("#C99A2E");
    expect(paint.zoneHex.torso).toBe("#4F6E1E");

    // Stroke blends toward brush color
    const beforeArm = paint.zoneHex.leftArm;
    paint = applyPaintOp(paint, {
      kind: "stroke",
      zone: "leftArm",
      colorHex: "#3EFFD3",
      u: 0.25,
      v: 0.5,
      radiusUv: 0.08,
    });
    expect(paint.zoneHex.leftArm).not.toBe(beforeArm);
    expect(computeColorSimilarity(paint.zoneHex.leftArm, "#3EFFD3")).toBeGreaterThan(
      computeColorSimilarity(beforeArm, "#3EFFD3"),
    );

    // Cap ops at MAX_PAINT_OPS while preserving persistent baseZone* pattern & secondary color
    for (let i = 0; i < MAX_PAINT_OPS + 10; i += 1) {
      paint = applyPaintOp(paint, {
        kind: "stroke",
        zone: "torso",
        colorHex: "#3EFFD3",
        u: 0.5,
        v: 0.5,
        radiusUv: 0.05,
      });
    }
    expect(paint.ops.length).toBe(MAX_PAINT_OPS);
    expect(paint.baseZoneHex?.torso).toBe("#4F6E1E");
    expect(paint.baseZoneSecondaryHex?.torso).toBe("#2A3B10");
    expect(paint.baseZonePattern?.torso).toBe("stripes");
    expect(paint.baseZoneHex?.head).toBe("#C99A2E");
    expect(paint.baseZonePattern?.head).toBe("solid");
    expect(paint.baseZoneSecondaryHex?.head).toBeUndefined();
  });

  it("handles bounded hexToRgb cache cleanly across more than 512 unique colors", () => {
    for (let i = 0; i < 600; i += 1) {
      const hex = `#${i.toString(16).padStart(6, "0").toUpperCase()}`;
      const rgb = hexToRgb(hex);
      expect(rgbToHex(rgb)).toBe(hex);
    }
    expect(computeColorSimilarity("#000001", "#000001")).toBe(1);
  });

  it("scores high camouflage when color, gloss, pattern, and pose match a hiding anchor", () => {
    const mansion = getStageDefinition("party-mansion");
    const balloonAnchor = mansion.hidingAnchors[0];
    expect(balloonAnchor).toBeDefined();
    if (!balloonAnchor) return;

    const whiteStand = evaluateCamouflage(
      {
        x: balloonAnchor.x,
        y: balloonAnchor.y,
        z: balloonAnchor.z,
        pose: "stand",
        wallStuck: false,
        paint: createDefaultPaintState(),
      },
      mansion,
    );

    const glossyMint = applyPaintOp(
      createDefaultPaintState(),
      { kind: "fill", zone: "all", colorHex: "#3EFFD3" },
      0.04,
    );
    const balloonCamo = evaluateCamouflage(
      {
        x: balloonAnchor.x,
        y: balloonAnchor.y,
        z: balloonAnchor.z,
        pose: "balloon-ball",
        wallStuck: false,
        paint: glossyMint,
      },
      mansion,
    );

    expect(balloonCamo.totalPercent).toBeGreaterThanOrEqual(92);
    expect(balloonCamo.roughnessMatchPercent).toBe(100);
    expect(balloonCamo.poseFitPercent).toBeGreaterThanOrEqual(95);
    expect(balloonCamo.totalPercent).toBeGreaterThan(whiteStand.totalPercent + 30);
    expect(balloonCamo.isBuriedWarning).toBe(false);
  });

  it("detects buried penetration inside solid colliders and arena walls", () => {
    const mansion = getStageDefinition("party-mansion");
    // Center of mansion-piano-block (x: -6.8..-4.2, y: 0..1.35, z: 2.2..4.8)
    const insidePiano = computeBuriedRatio(-5.5, 0, 3.5, "box-crouch", mansion);
    expect(insidePiano).toBeGreaterThan(0.8);

    const buriedEval = evaluateCamouflage(
      {
        x: -5.5,
        y: 0,
        z: 3.5,
        pose: "box-crouch",
        wallStuck: false,
        paint: createDefaultPaintState(),
      },
      mansion,
    );
    expect(buriedEval.isBuriedWarning).toBe(true);

    // Pushing outside perimeter wall also triggers buried ratio
    const pastWall = computeBuriedRatio(11.95, 0, 0, "stand", mansion);
    expect(pastWall).toBeGreaterThan(0.35);
  });

  it("generates deterministic AI chameleon paint tiered from sloppy < clever < master", () => {
    const barn = getStageDefinition("barn-studio");
    const hayAnchor = barn.hidingAnchors[0];
    expect(hayAnchor).toBeDefined();
    if (!hayAnchor) return;

    const sloppyA = generateAiChameleonPaint(hayAnchor, "sloppy", 42);
    const sloppyB = generateAiChameleonPaint(hayAnchor, "sloppy", 42);
    expect(sloppyA).toEqual(sloppyB);

    const clever = generateAiChameleonPaint(hayAnchor, "clever", 42);
    const master = generateAiChameleonPaint(hayAnchor, "master", 42);

    const scoreFor = (paint: ReturnType<typeof createDefaultPaintState>): number =>
      evaluateCamouflage(
        {
          x: hayAnchor.x,
          y: hayAnchor.y,
          z: hayAnchor.z,
          pose: hayAnchor.idealPose,
          wallStuck: Boolean(hayAnchor.wallNormal),
          paint,
        },
        barn,
      ).totalPercent;

    expect(scoreFor(master)).toBeGreaterThanOrEqual(88);
    expect(scoreFor(master)).toBeGreaterThanOrEqual(scoreFor(clever));
    expect(scoreFor(clever)).toBeGreaterThan(scoreFor(sloppyA));
  });
});
