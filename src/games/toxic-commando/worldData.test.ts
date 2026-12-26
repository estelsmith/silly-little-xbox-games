import { describe, expect, it } from "vitest";
import { WINCH_MAX_RANGE } from "./constants.ts";
import {
  computeVehicleChaseCameraPose,
  createToxicWorldLayout,
  findBestWinchAnchor,
  getTendrilArchFootings,
  resolveCircleVsCircle,
  resolveCircleVsObb,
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

  it("blocks movement through static winch pylons, dead pines, floodlights, circles, and rotated OBBs", () => {
    const layout = createToxicWorldLayout();
    const pylon = layout.winchAnchors.find((a) => !a.isBlastGate);
    expect(pylon).toBeDefined();
    if (pylon) {
      const hitPylon = resolveCircleWorldCollisions(layout, true, pylon.x + 0.1, pylon.z, 0.55);
      expect(hitPylon.collided).toBe(true);
      expect(Math.hypot(hitPylon.x - pylon.x, hitPylon.z - pylon.z)).toBeGreaterThanOrEqual(
        0.55 + 0.62 - 0.01,
      );
    }

    const pine = layout.props.find((p) => p.kind === "dead-pine");
    expect(pine).toBeDefined();
    if (pine) {
      const hitPine = resolveCircleWorldCollisions(layout, true, pine.x, pine.z + 0.1, 0.55);
      expect(hitPine.collided).toBe(true);
    }

    const out = { x: 0, z: 0, collided: false };
    resolveCircleVsCircle(0.1, 0, 0.55, 0, 0, 0.65, out);
    expect(out.collided).toBe(true);
    expect(Math.hypot(out.x, out.z)).toBeGreaterThanOrEqual(1.19);

    // Rotated Maverick OBB facing East (+X, yaw = PI/2): length along X (2.55), width along Z (1.28)
    resolveCircleVsObb(1.8, 0.2, 0.55, 0, 0, Math.PI * 0.5, 1.28, 2.55, out);
    expect(out.collided).toBe(true);
    expect(Math.abs(out.x) >= 2.55 + 0.55 - 0.05 || Math.abs(out.z) >= 1.28 + 0.55 - 0.05).toBe(
      true,
    );

    const camPose = computeVehicleChaseCameraPose(
      layout.arenaHalfExtent,
      0,
      -20,
      Math.PI * 0.5,
      0.1,
      { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
    );
    expect(camPose.x).toBeCloseTo(-9.0, 2);
    expect(camPose.z).toBeCloseTo(-20, 2);
    expect(camPose.yaw).toBeCloseTo(Math.PI * 0.5, 4);
  });

  it("places deterministic solid boulders that block player and Maverick while staying clear of all gameplay lanes", () => {
    const layout = createToxicWorldLayout();
    expect(layout.boulders.length).toBeGreaterThanOrEqual(28);
    expect(layout.boulders.length).toBeLessThanOrEqual(42);

    const tendrilArches = layout.props.filter((p) => p.kind === "tendril-arch");

    for (let i = 0; i < layout.boulders.length; i += 1) {
      const boulder = layout.boulders[i];
      expect(boulder).toBeDefined();
      if (!boulder) continue;

      const expectedRadius =
        (boulder.variant === 0 ? 0.75 : 0.7) * ((boulder.scaleX + boulder.scaleZ) * 0.5) * 0.92;
      expect(boulder.colliderRadius).toBeCloseTo(expectedRadius, 6);
      expect(boulder.colliderRadius).toBeGreaterThan(0.35);

      // Must block player (0.55m) and Maverick (2.0m), including dead-center penetration
      const playerOffset = resolveCircleWorldCollisions(
        layout,
        true,
        boulder.x + 0.15,
        boulder.z,
        0.55,
      );
      expect(playerOffset.collided).toBe(true);
      expect(
        Math.hypot(playerOffset.x - boulder.x, playerOffset.z - boulder.z),
      ).toBeGreaterThanOrEqual(0.55 + boulder.colliderRadius - 0.02);

      const playerCenter = resolveCircleWorldCollisions(layout, true, boulder.x, boulder.z, 0.55);
      expect(playerCenter.collided).toBe(true);
      expect(
        Math.hypot(playerCenter.x - boulder.x, playerCenter.z - boulder.z),
      ).toBeGreaterThanOrEqual(0.55 + boulder.colliderRadius - 0.02);

      const maverickHit = resolveCircleWorldCollisions(
        layout,
        true,
        boulder.x,
        boulder.z + 0.2,
        2.0,
      );
      expect(maverickHit.collided).toBe(true);
      expect(
        Math.hypot(maverickHit.x - boulder.x, maverickHit.z - boulder.z),
      ).toBeGreaterThanOrEqual(2.0 + boulder.colliderRadius - 0.02);

      // Clear of arena perimeter, central road, outpost pad, helipad, and Blast Gate corridor
      const r = boulder.colliderRadius;
      expect(Math.abs(boulder.x) + r).toBeLessThanOrEqual(layout.arenaHalfExtent - 4);
      expect(Math.abs(boulder.z) + r).toBeLessThanOrEqual(layout.arenaHalfExtent - 4);
      expect(Math.abs(boulder.x) - r).toBeGreaterThanOrEqual(6.4 - 1e-6);
      const insideOutpostPad = boulder.z - r < -47 && boulder.x + r > -27 && boulder.x - r < 23;
      expect(insideOutpostPad).toBe(false);
      expect(
        Math.hypot(boulder.x - layout.extractionCenter.x, boulder.z - layout.extractionCenter.z),
      ).toBeGreaterThanOrEqual(13.5 + r - 1e-6);
      expect(Math.abs(boulder.z - layout.blastGateCenter.z)).toBeGreaterThanOrEqual(5.5 + r - 1e-6);

      // Clear of spawns, box colliders, nests, crates, barrels, and winch pylons
      expect(
        Math.hypot(boulder.x - layout.playerSpawn.x, boulder.z - layout.playerSpawn.z),
      ).toBeGreaterThanOrEqual(6.0 + r - 1e-6);
      expect(
        Math.hypot(boulder.x - layout.maverickSpawn.x, boulder.z - layout.maverickSpawn.z),
      ).toBeGreaterThanOrEqual(6.5 + r - 1e-6);

      for (const box of layout.colliders) {
        const overlapsBox =
          boulder.x > box.minX - r &&
          boulder.x < box.maxX + r &&
          boulder.z > box.minZ - r &&
          boulder.z < box.maxZ + r;
        expect(overlapsBox).toBe(false);
      }
      for (const nest of layout.nestSpawns) {
        expect(Math.hypot(boulder.x - nest.x, boulder.z - nest.z)).toBeGreaterThanOrEqual(
          4.8 + r - 1e-6,
        );
      }
      for (const crate of layout.crateSpawns) {
        expect(Math.hypot(boulder.x - crate.x, boulder.z - crate.z)).toBeGreaterThanOrEqual(
          3.2 + r - 1e-6,
        );
      }
      for (const barrel of layout.barrelSpawns) {
        expect(Math.hypot(boulder.x - barrel.x, boulder.z - barrel.z)).toBeGreaterThanOrEqual(
          2.8 + r - 1e-6,
        );
      }
      for (const anchor of layout.winchAnchors) {
        expect(Math.hypot(boulder.x - anchor.x, boulder.z - anchor.z)).toBeGreaterThanOrEqual(
          3.2 + r - 1e-6,
        );
      }
      for (const arch of tendrilArches) {
        expect(Math.hypot(boulder.x - arch.x, boulder.z - arch.z)).toBeGreaterThanOrEqual(
          4.0 + r - 1e-6,
        );
      }
      for (const footing of layout.tendrilArchFootings) {
        expect(Math.hypot(boulder.x - footing.x, boulder.z - footing.z)).toBeGreaterThanOrEqual(
          footing.radius + r - 1e-6,
        );
      }
      for (let j = i + 1; j < layout.boulders.length; j += 1) {
        const other = layout.boulders[j];
        if (!other) continue;
        expect(Math.hypot(boulder.x - other.x, boulder.z - other.z)).toBeGreaterThanOrEqual(
          r + other.colliderRadius + 1.0,
        );
      }
    }
  });

  it("generates 2 solid root footings per tendril-arch that block player and Maverick while keeping arch centers drivable", () => {
    const layout = createToxicWorldLayout();
    const tendrilArches = layout.props.filter((p) => p.kind === "tendril-arch");
    expect(tendrilArches.length).toBe(5);
    expect(layout.tendrilArchFootings.length).toBe(tendrilArches.length * 2);

    for (const arch of tendrilArches) {
      const [left, right] = getTendrilArchFootings(arch);
      const halfSpan = 5.65 * arch.scale;
      const expectedRadius = 1.45 * arch.scale;

      expect(left.kind).toBe("tendril-arch-footing");
      expect(right.kind).toBe("tendril-arch-footing");
      expect(left.radius).toBeCloseTo(expectedRadius, 6);
      expect(right.radius).toBeCloseTo(expectedRadius, 6);
      expect(left.x).toBeCloseTo(arch.x - halfSpan * Math.cos(arch.yaw), 6);
      expect(left.z).toBeCloseTo(arch.z + halfSpan * Math.sin(arch.yaw), 6);
      expect(right.x).toBeCloseTo(arch.x + halfSpan * Math.cos(arch.yaw), 6);
      expect(right.z).toBeCloseTo(arch.z - halfSpan * Math.sin(arch.yaw), 6);

      // Both footings must block player (0.55m) and Maverick (2.0m)
      for (const footing of [left, right]) {
        const playerHit = resolveCircleWorldCollisions(
          layout,
          true,
          footing.x + 0.1,
          footing.z,
          0.55,
        );
        expect(playerHit.collided).toBe(true);
        expect(Math.hypot(playerHit.x - footing.x, playerHit.z - footing.z)).toBeGreaterThanOrEqual(
          0.55 + footing.radius - 0.02,
        );

        const playerDeadCenter = resolveCircleWorldCollisions(
          layout,
          true,
          footing.x,
          footing.z,
          0.55,
        );
        expect(playerDeadCenter.collided).toBe(true);
        expect(
          Math.hypot(playerDeadCenter.x - footing.x, playerDeadCenter.z - footing.z),
        ).toBeGreaterThanOrEqual(0.55 + footing.radius - 0.02);

        const maverickHit = resolveCircleWorldCollisions(
          layout,
          true,
          footing.x,
          footing.z - 0.2,
          2.0,
        );
        expect(maverickHit.collided).toBe(true);
        expect(
          Math.hypot(maverickHit.x - footing.x, maverickHit.z - footing.z),
        ).toBeGreaterThanOrEqual(2.0 + footing.radius - 0.02);
      }

      // Arch center opening stays 100% passable for both player (0.55m) and Maverick (2.0m)
      const playerCenter = resolveCircleWorldCollisions(layout, true, arch.x, arch.z, 0.55);
      expect(playerCenter.collided).toBe(false);
      expect(playerCenter.x).toBeCloseTo(arch.x, 6);
      expect(playerCenter.z).toBeCloseTo(arch.z, 6);

      const maverickCenter = resolveCircleWorldCollisions(layout, true, arch.x, arch.z, 2.0);
      expect(maverickCenter.collided).toBe(false);
      expect(maverickCenter.x).toBeCloseTo(arch.x, 6);
      expect(maverickCenter.z).toBeCloseTo(arch.z, 6);
    }
  });
});
