import { describe, expect, it } from "vitest";
import { WINCH_MAX_RANGE } from "./constants.ts";
import {
  createToxicWorldLayout,
  findBestWinchAnchor,
  resolveCircleWorldCollisions,
  sampleMudFactor,
} from "./worldData.ts";

describe("worldData", () => {
  it("creates a valid deterministic world layout with collision-free spawns", () => {
    const layout = createToxicWorldLayout();
    expect(layout.nestSpawns.length).toBe(3);
    expect(layout.crateSpawns.length).toBe(4);
    expect(layout.barrelSpawns.length).toBe(10);

    const nonGateAnchors = layout.winchAnchors.filter((a) => !a.isBlastGate);
    expect(nonGateAnchors.length).toBe(10);

    // Player spawn and Maverick spawn must be collision-free
    const playerCol = resolveCircleWorldCollisions(
      layout,
      false,
      layout.playerSpawn.x,
      layout.playerSpawn.z,
      0.55,
    );
    expect(playerCol.collided).toBe(false);

    const maverickCol = resolveCircleWorldCollisions(
      layout,
      false,
      layout.maverickSpawn.x,
      layout.maverickSpawn.z,
      2.0,
    );
    expect(maverickCol.collided).toBe(false);
  });

  it("samples mud bog depth accurately inside and outside all mud zones", () => {
    const layout = createToxicWorldLayout();

    // Firm outpost pad has 0 mud
    expect(sampleMudFactor(layout, 0, -68)).toBe(0);

    // Deep interior of Marsh West, Marsh East, and Drill Pit
    expect(sampleMudFactor(layout, -12, -20)).toBeCloseTo(0.78, 3);
    expect(sampleMudFactor(layout, 18, -14)).toBeCloseTo(0.78, 3);
    expect(sampleMudFactor(layout, 0, 30)).toBeCloseTo(0.74, 3);

    // Edge tapering near outer west rim of Marsh West (at radius 90%)
    const edgeSample = sampleMudFactor(layout, -12 - 24 * 0.9, -20);
    expect(edgeSample).toBeGreaterThan(0);
    expect(edgeSample).toBeLessThan(0.78);
  });

  it("enforces anti-softlock: every point in every mud bog has a reachable winch pylon <= 34m", () => {
    const layout = createToxicWorldLayout();
    const pylons = layout.winchAnchors.filter((a) => !a.isBlastGate);

    for (const zone of layout.mudZones) {
      for (let gx = -1; gx <= 1; gx += 0.2) {
        for (let gz = -1; gz <= 1; gz += 0.2) {
          if (gx * gx + gz * gz > 1) continue;
          const x = zone.x + gx * zone.radiusX;
          const z = zone.z + gz * zone.radiusZ;
          let minDist = Infinity;
          for (const pylon of pylons) {
            const d = Math.hypot(pylon.x - x, pylon.z - z);
            if (d < minDist) minDist = d;
          }
          expect(minDist).toBeLessThanOrEqual(34);
          expect(minDist).toBeLessThanOrEqual(WINCH_MAX_RANGE);

          // findBestWinchAnchor must also always return a valid anchor from inside the mud
          const best = findBestWinchAnchor(layout, true, x, z, 0);
          expect(best).not.toBeNull();
        }
      }
    }
  });

  it("blocks movement through the closed Blast Gate and allows passage once opened", () => {
    const layout = createToxicWorldLayout();

    // Closed gate blocks vehicle trying to drive through z = 12
    const blocked = resolveCircleWorldCollisions(layout, false, 0, 12, 2.0);
    expect(blocked.collided).toBe(true);
    expect(Math.abs(blocked.z - 12)).toBeGreaterThan(1.5);

    // Open gate allows free passage through z = 12
    const open = resolveCircleWorldCollisions(layout, true, 0, 12, 2.0);
    expect(open.collided).toBe(false);
    expect(open.x).toBe(0);
    expect(open.z).toBe(12);

    // Perimeter walls flanking the gate still block even when gate is open
    const sideWall = resolveCircleWorldCollisions(layout, true, -20, 12, 1.0);
    expect(sideWall.collided).toBe(true);

    // Arena boundary clamping
    const clampedMin = resolveCircleWorldCollisions(layout, true, -150, -150, 1.0);
    expect(clampedMin.collided).toBe(true);
    expect(clampedMin.x).toBe(-91);
    expect(clampedMin.z).toBe(-91);

    const clampedMax = resolveCircleWorldCollisions(layout, true, 150, 150, 1.0);
    expect(clampedMax.collided).toBe(true);
    expect(clampedMax.x).toBe(91);
    expect(clampedMax.z).toBe(91);

    // Pushing out when circle center is deep inside a building collider along each face
    const insideLeft = resolveCircleWorldCollisions(layout, false, -23.5, -69, 0.6);
    expect(insideLeft.collided).toBe(true);
    expect(insideLeft.x).toBeLessThanOrEqual(-24);

    const insideRight = resolveCircleWorldCollisions(layout, false, -14.5, -69, 0.6);
    expect(insideRight.collided).toBe(true);
    expect(insideRight.x).toBeGreaterThanOrEqual(-14);

    const insideBottom = resolveCircleWorldCollisions(layout, false, -19, -73.5, 0.6);
    expect(insideBottom.collided).toBe(true);
    expect(insideBottom.z).toBeLessThanOrEqual(-74);

    const insideTop = resolveCircleWorldCollisions(layout, false, -19, -64.5, 0.6);
    expect(insideTop.collided).toBe(true);
    expect(insideTop.z).toBeGreaterThanOrEqual(-64);
  });

  it("prioritizes the closed Blast Gate winch anchor when nearby and ignores it once open", () => {
    const layout = createToxicWorldLayout();

    const closedAnchor = findBestWinchAnchor(layout, false, 0, 2, 0);
    expect(closedAnchor?.isBlastGate).toBe(true);

    const openAnchor = findBestWinchAnchor(layout, true, 0, 2, 0);
    expect(openAnchor?.isBlastGate).not.toBe(true);

    // Out of range far south-west corner returns null
    const none = findBestWinchAnchor(layout, true, -90, -90, 0);
    expect(none).toBeNull();
  });

  it("does not let the distant Blast Gate steal winch lock from a mud-bogged Maverick in the Marsh", () => {
    const layout = createToxicWorldLayout();

    // Bogged in northern Marsh West (-6, -12), facing North: should grab marsh pylon, NOT Blast Gate 24.7m away
    expect(sampleMudFactor(layout, -6, -12)).toBeGreaterThan(0.2);
    const marshWestAnchor = findBestWinchAnchor(layout, false, -6, -12, 0);
    expect(marshWestAnchor).not.toBeNull();
    expect(marshWestAnchor?.isBlastGate).not.toBe(true);

    // Bogged in Marsh East (10, -8), facing North: should grab pylon, NOT Blast Gate 22.4m away
    expect(sampleMudFactor(layout, 10, -8)).toBeGreaterThan(0.2);
    const marshEastAnchor = findBestWinchAnchor(layout, false, 10, -8, 0);
    expect(marshEastAnchor).not.toBeNull();
    expect(marshEastAnchor?.isBlastGate).not.toBe(true);
  });

  it("populates and returns a caller-supplied scratch object without allocating a new wrapper", () => {
    const layout = createToxicWorldLayout();
    const scratch = { x: 123, z: 456, collided: true };

    const openResult = resolveCircleWorldCollisions(layout, true, 0, -68, 0.55, scratch);
    expect(openResult).toBe(scratch);
    expect(scratch.x).toBe(0);
    expect(scratch.z).toBe(-68);
    expect(scratch.collided).toBe(false);

    const blockedResult = resolveCircleWorldCollisions(layout, false, 0, 12, 2.0, scratch);
    expect(blockedResult).toBe(scratch);
    expect(scratch.collided).toBe(true);
    expect(Math.abs(scratch.z - 12)).toBeGreaterThan(1.5);
  });

  it("sanitizes NaN and Infinity inputs in collision resolution, mud sampling, and winch selection", () => {
    const layout = createToxicWorldLayout();

    const nanRes = resolveCircleWorldCollisions(
      layout,
      true,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NaN,
    );
    expect(Number.isFinite(nanRes.x)).toBe(true);
    expect(Number.isFinite(nanRes.z)).toBe(true);
    expect(nanRes.x).toBe(0);
    expect(nanRes.z).toBe(0);

    const negInfRes = resolveCircleWorldCollisions(
      layout,
      false,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    );
    expect(Number.isFinite(negInfRes.x)).toBe(true);
    expect(Number.isFinite(negInfRes.z)).toBe(true);

    expect(sampleMudFactor(layout, Number.NaN, -20)).toBe(0);
    expect(sampleMudFactor(layout, -12, Number.POSITIVE_INFINITY)).toBe(0);

    expect(findBestWinchAnchor(layout, true, Number.NaN, -20, 0)).toBeNull();
    expect(findBestWinchAnchor(layout, true, -12, -20, Number.NaN)).not.toBeNull();
  });
});
