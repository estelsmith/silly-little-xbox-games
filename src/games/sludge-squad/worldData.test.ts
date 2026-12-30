import { churchHighwayCenterX } from "./scenery.ts";
import { afterEach, describe, expect, it } from "vitest";
import {
  FORTIFICATION_COSTS,
  FORTIFICATION_CYCLE_ORDER,
  FORTIFICATION_MAX_AMMO,
  FORTIFICATION_MAX_HP,
  HUB_BARREL_RESPAWN_SEC,
  OPERATION_ORDER,
  OPERATION_SPECS,
  WINCH_MAX_RANGE,
} from "./constants.ts";
import {
  CAB_MAX_LEAN_YAW_RAD,
  computeVehicleCabCameraPose,
  computeVehicleChaseCameraPose,
  createNavField,
  createToxicWorldLayout,
  createWorldLayoutForOperation,
  findBestWinchAnchor,
  getActiveBiome,
  getTendrilArchFootings,
  MARSH_WATER_LEVEL_Y,
  raycastBoulders,
  raycastTerrain,
  resolveCircleVsCircle,
  resolveCircleVsObb,
  resolveCircleWorldCollisions,
  sampleFootstepSurface,
  sampleMudFactor,
  sampleNavDetour,
  sampleNavDistance,
  sampleSupportHeight,
  sampleTerrainHeight,
  sampleTerrainHeightAnalytical,
  sampleTerrainNormal,
  setActiveBiome,
  updateNavField,
  WALKABLE_PASS_MARGIN,
} from "./worldData.ts";

describe("worldData", () => {
  afterEach(() => {
    setActiveBiome("sludge-valley");
  });
  it("creates a valid deterministic world layout with collision-free spawns", () => {
    const layout = createToxicWorldLayout();
    expect(layout.nestSpawns.length).toBe(3);
    expect(layout.crateSpawns.length).toBe(4);
    expect(layout.barrelSpawns.length).toBe(11);
    const hubBarrel = layout.barrelSpawns.find((b) => b.id === "barrel-hub-range");
    expect(hubBarrel).toBeDefined();
    expect(hubBarrel?.hubRespawnSec).toBe(HUB_BARREL_RESPAWN_SEC);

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

    // Deep interior of Marsh West, Marsh East, Drill Pit, and Zone 4 Sludge Crater
    expect(layout.mudZones.length).toBe(4);
    expect(sampleMudFactor(layout, -12, -20)).toBeCloseTo(0.78, 3);
    expect(sampleMudFactor(layout, 18, -14)).toBeCloseTo(0.78, 3);
    expect(sampleMudFactor(layout, 0, 30)).toBeCloseTo(0.74, 3);
    expect(sampleMudFactor(layout, 0, 56)).toBeCloseTo(0.72, 3);

    // Edge tapering near outer west rim of Marsh West and east rim of Zone 4 Sludge Crater
    const edgeSample = sampleMudFactor(layout, -12 - 24 * 0.9, -20);
    expect(edgeSample).toBeGreaterThan(0);
    expect(edgeSample).toBeLessThan(0.78);

    const craterEdgeSample = sampleMudFactor(layout, 14 * 0.9, 56);
    expect(craterEdgeSample).toBeGreaterThan(0);
    expect(craterEdgeSample).toBeLessThan(0.72);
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

    // Pushing out when circle center is deep inside a standalone building collider (drill-pad-w) along each face
    const insideLeft = resolveCircleWorldCollisions(layout, false, -35.5, 32, 0.6);
    expect(insideLeft.collided).toBe(true);
    expect(insideLeft.x).toBeLessThanOrEqual(-36);

    const insideRight = resolveCircleWorldCollisions(layout, false, -28.5, 32, 0.6);
    expect(insideRight.collided).toBe(true);
    expect(insideRight.x).toBeGreaterThanOrEqual(-28);

    const insideBottom = resolveCircleWorldCollisions(layout, false, -32, 28.5, 0.6);
    expect(insideBottom.collided).toBe(true);
    expect(insideBottom.z).toBeLessThanOrEqual(28);

    const insideTop = resolveCircleWorldCollisions(layout, false, -32, 35.5, 0.6);
    expect(insideTop.collided).toBe(true);
    expect(insideTop.z).toBeGreaterThanOrEqual(36);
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
      sampleTerrainHeight(0, -20),
      -20,
      Math.PI * 0.5,
      0.1,
      { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
    );
    expect(camPose.x).toBeCloseTo(-9.0, 2);
    expect(camPose.z).toBeCloseTo(-20, 2);
    expect(camPose.yaw).toBeCloseTo(Math.PI * 0.5, 4);
    expect(camPose.y).toBeGreaterThanOrEqual(sampleTerrainHeight(camPose.x, camPose.z) + 1.35);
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

  it("samples C1-smooth 3D heightfield elevation tiers with exact flat pads and drivable corridors", () => {
    // Elevated flat Outpost Hub Terrace (+2.40m across z in [-86, -47], x in [-26, 22])
    for (const [x, z] of [
      [0, -78],
      [-26, -86],
      [22, -47],
      [-13.2, -74],
      [13.8, -71.5],
      [7.5, -60.5],
      [7.4, -61.2],
      [-9.5, -64],
    ] as const) {
      expect(sampleTerrainHeight(x, z)).toBeCloseTo(2.4, 5);
    }

    // Smooth Outpost Access Ramp descends from +2.40m at z=-47 to valley floor around z=-32
    const rampTop = sampleTerrainHeight(0, -47);
    const rampMid = sampleTerrainHeight(0, -39.5);
    const rampBottom = sampleTerrainHeight(0, -32);
    expect(rampTop).toBeCloseTo(2.4, 5);
    expect(rampMid).toBeLessThan(rampTop);
    expect(rampMid).toBeGreaterThan(rampBottom);
    expect(rampBottom).toBeLessThan(0.25);
    expect(rampBottom).toBeGreaterThan(-0.35);

    // Sunken Black Sludge Marsh bowls (< -0.5m) with crowned central road causeway (-0.10..+0.25m)
    expect(sampleTerrainHeight(-12, -20)).toBeCloseTo(-0.85, 2);
    expect(sampleTerrainHeight(18, -14)).toBeCloseTo(-0.85, 2);
    const roadMarsh = sampleTerrainHeight(0, -20);
    expect(roadMarsh).toBeGreaterThanOrEqual(-0.1);
    expect(roadMarsh).toBeLessThanOrEqual(0.25);

    // Blast Gate perimeter sill (+0.55m across z in [9, 15])
    expect(sampleTerrainHeight(0, 9)).toBeCloseTo(0.55, 4);
    expect(sampleTerrainHeight(0, 12)).toBeCloseTo(0.55, 4);
    expect(sampleTerrainHeight(0, 15)).toBeCloseTo(0.55, 4);
    expect(sampleTerrainHeight(-16, 12)).toBeCloseTo(0.55, 4);

    // Drill Site flanking rises (+1.85m) and central drill pit (-0.45m)
    expect(sampleTerrainHeight(-32, 32)).toBeCloseTo(1.85, 2);
    expect(sampleTerrainHeight(32, 26)).toBeCloseTo(1.85, 2);
    expect(sampleTerrainHeight(0, 30)).toBeCloseTo(-0.45, 2);

    // Sludge Crater (-1.10m) and flat Extraction Helipad deck (+0.85m within radius 12.5m)
    expect(sampleTerrainHeight(0, 56)).toBeCloseTo(-1.1, 2);
    expect(sampleTerrainHeight(0, 74)).toBeCloseTo(0.85, 5);
    expect(sampleTerrainHeight(12, 74)).toBeCloseTo(0.85, 5);
    expect(sampleTerrainHeight(0, 62)).toBeCloseTo(0.85, 5);

    // Outer valley flanks rise into rolling Pacific Northwest hills (+1.5m to +3.6m)
    const westHill = sampleTerrainHeight(-62, -10);
    const eastHill = sampleTerrainHeight(64, 10);
    expect(westHill).toBeGreaterThanOrEqual(1.5);
    expect(westHill).toBeLessThanOrEqual(3.8);
    expect(eastHill).toBeGreaterThanOrEqual(1.5);
    expect(eastHill).toBeLessThanOrEqual(3.8);

    // Finite and C1-smooth gradients with no cliffs along the central driving corridor
    const normal = { x: 0, y: 0, z: 0 };
    for (let z = -80; z <= 80; z += 1.0) {
      const h = sampleTerrainHeight(0, z);
      expect(Number.isFinite(h)).toBe(true);
      const hNext = sampleTerrainHeight(0, z + 0.5);
      expect(Math.abs(hNext - h)).toBeLessThan(0.45);
      sampleTerrainNormal(0, z, normal);
      expect(Math.hypot(normal.x, normal.y, normal.z)).toBeCloseTo(1, 5);
      expect(normal.y).toBeGreaterThan(0.7);
    }

    // NaN/Infinity safety
    expect(sampleTerrainHeight(Number.NaN, 0)).toBe(0);
    expect(sampleTerrainHeight(0, Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("computes unit-length upward terrain normals and raycasts sloped hills accurately", () => {
    const out = { x: 0, y: 0, z: 0 };

    // Flat Outpost terrace normal points straight up
    const flatN = sampleTerrainNormal(0, -70, out);
    expect(flatN).toBe(out);
    expect(flatN.x).toBeCloseTo(0, 5);
    expect(flatN.y).toBeCloseTo(1, 5);
    expect(flatN.z).toBeCloseTo(0, 5);

    // Outpost Access Ramp slopes downward toward +Z, so normal tilts toward +Z
    const rampN = sampleTerrainNormal(0, -39.5, out);
    expect(Math.hypot(rampN.x, rampN.y, rampN.z)).toBeCloseTo(1, 5);
    expect(rampN.y).toBeGreaterThan(0.85);
    expect(rampN.z).toBeGreaterThan(0.1);

    // Non-finite inputs fall back to +Y up normal
    sampleTerrainNormal(Number.NaN, 0, out);
    expect(out).toEqual({ x: 0, y: 1, z: 0 });

    // Downward ray onto flat terrace at y=+2.40m from y=5.40m hits at exact distance 3.0m
    const downHit = raycastTerrain(0, 5.4, -70, 0, -1, 0, 20);
    expect(downHit).not.toBeNull();
    expect(downHit ?? 0).toBeCloseTo(3.0, 2);

    // Horizontal ray from marsh floor (-0.2m) toward rising Outpost ramp hits the slope
    const slopeHit = raycastTerrain(0, 0.8, -32, 0, 0, -1, 30);
    expect(slopeHit).not.toBeNull();
    if (slopeHit !== null) {
      const hitZ = -32 - slopeHit;
      expect(sampleTerrainHeight(0, hitZ)).toBeCloseTo(0.8, 1);
    }

    // Skyward ray returns null
    expect(raycastTerrain(0, 4.0, -70, 0, 0.5, 0.866, 90)).toBeNull();

    // Ray starting underground returns 0; invalid ray returns null
    expect(raycastTerrain(0, 0.5, -70, 0, -1, 0, 10)).toBe(0);
    expect(raycastTerrain(0, 5, 0, 0, 0, 0, 10)).toBeNull();
    expect(raycastTerrain(Number.NaN, 5, 0, 0, -1, 0, 10)).toBeNull();
  });

  it("clamps Maverick chase camera above surrounding terrain so it never clips through hills", () => {
    const layout = createToxicWorldLayout();
    const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };

    // Vehicle sitting at base of Outpost Access Ramp facing North (camera is 9m South up the hill!)
    const vehX = 0;
    const vehZ = -36;
    const vehY = sampleTerrainHeight(vehX, vehZ);
    computeVehicleChaseCameraPose(layout.arenaHalfExtent, vehX, vehY, vehZ, 0, 0, pose);
    const camGroundY = sampleTerrainHeight(pose.x, pose.z);
    expect(pose.y).toBeGreaterThanOrEqual(camGroundY + 1.35 - 1e-6);
    expect(pose.y).toBeGreaterThanOrEqual(vehY + 3.95 - 1e-6);

    // Vehicle deep inside Sludge Crater facing North while camera backs onto rim/hill
    const craterY = sampleTerrainHeight(0, 56);
    computeVehicleChaseCameraPose(layout.arenaHalfExtent, 0, craterY, 56, Math.PI * 0.5, 0, pose);
    expect(pose.y).toBeGreaterThanOrEqual(sampleTerrainHeight(pose.x, pose.z) + 1.35 - 1e-6);

    // Vehicle near rising west rim hills with camera backing directly up the flank
    const flankVehY = sampleTerrainHeight(-38, -10);
    computeVehicleChaseCameraPose(
      layout.arenaHalfExtent,
      -38,
      flankVehY,
      -10,
      Math.PI * 0.5,
      0,
      pose,
    );
    expect(pose.y).toBeGreaterThanOrEqual(sampleTerrainHeight(pose.x, pose.z) + 1.35 - 1e-6);
  });

  it("validates Hub stations, 6 range targets, 4 fortifications, solid wrecks/sandbags, and hub containment", () => {
    const layout = createToxicWorldLayout();

    // Hub spawn & stations sit cleanly on the +2.40m Outpost Terrace
    expect(layout.hubBarrierZ).toBe(-48.5);
    expect(layout.hubRangeTargets.length).toBe(6);
    expect(layout.fortificationSlots.length).toBe(4);
    expect(layout.wreckedCars.length).toBeGreaterThanOrEqual(6);
    expect(layout.sandbagBunkers.length).toBeGreaterThanOrEqual(6);

    expect(sampleTerrainHeight(layout.hubSpawn.x, layout.hubSpawn.z)).toBeCloseTo(2.4, 5);
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.hubSpawn.x,
        layout.hubSpawn.z,
        0.55,
        undefined,
        true,
      ).collided,
    ).toBe(false);

    // Hub station furniture centers are solid colliders, while player approach positions in front of them stay clear
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.hubStations.barracks.x,
        layout.hubStations.barracks.z,
        0.55,
        undefined,
        true,
      ).collided,
    ).toBe(true);
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.hubStations.barracks.x - 1.5,
        layout.hubStations.barracks.z,
        0.55,
        undefined,
        true,
      ).collided,
    ).toBe(false);
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.hubStations.ammo.x,
        layout.hubStations.ammo.z,
        0.55,
        undefined,
        true,
      ).collided,
    ).toBe(true);
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.hubStations.ammo.x,
        layout.hubStations.ammo.z - 1.5,
        0.55,
        undefined,
        true,
      ).collided,
    ).toBe(false);
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.hubStations.locker.x,
        layout.hubStations.locker.z,
        0.55,
        undefined,
        true,
      ).collided,
    ).toBe(true);
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.hubStations.locker.x + 1.5,
        layout.hubStations.locker.z,
        0.55,
        undefined,
        true,
      ).collided,
    ).toBe(false);
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.hubStations.maverick.x,
        layout.hubStations.maverick.z,
        2.0,
        undefined,
        true,
      ).collided,
    ).toBe(false);

    // Hub containment stops player at z <= hubBarrierZ - radius when hubContained is true
    const contained = resolveCircleWorldCollisions(layout, false, 0, -45.0, 0.55, undefined, true);
    expect(contained.collided).toBe(true);
    expect(contained.z).toBeLessThanOrEqual(layout.hubBarrierZ - 0.55 + 1e-6);

    // When hubContained is false, player can freely walk past hubBarrierZ down the ramp
    const uncontained = resolveCircleWorldCollisions(
      layout,
      false,
      0,
      -45.0,
      0.55,
      undefined,
      false,
    );
    expect(uncontained.collided).toBe(false);
    expect(uncontained.z).toBeCloseTo(-45.0, 5);

    // All 4 Helipad fortification slots cover all 4 distinct kinds, stay clear of static colliders, & have valid costs
    expect(layout.fortificationSlots.map((slot) => slot.kind)).toEqual([
      "shock-coil",
      "floodlight-generator",
      "barbed-wire",
      "auto-turret",
    ]);
    const floodlightSlot = layout.fortificationSlots.find((slot) => slot.id === "fort-east-ramp");
    expect(floodlightSlot).toEqual({
      id: "fort-east-ramp",
      label: "East Ramp Floodlight",
      kind: "floodlight-generator",
      x: 10.5,
      z: 65,
      yaw: 0.45,
      cost: 1,
    });
    for (const slot of layout.fortificationSlots) {
      expect(slot.cost).toBeGreaterThanOrEqual(1);
      expect(slot.cost).toBeLessThanOrEqual(2);
      expect(resolveCircleWorldCollisions(layout, true, slot.x, slot.z, 0.55).collided).toBe(false);
    }

    // All wrecked cars are strictly clear of central road, spawns, nests, helipad, Blast Gate, and block movement
    for (const wreck of layout.wreckedCars) {
      const boundR = Math.hypot(wreck.halfWidth, wreck.halfLength) * wreck.scale;
      expect(Math.abs(wreck.x) - boundR).toBeGreaterThan(6.4);
      expect(Math.abs(wreck.z - layout.blastGateCenter.z)).toBeGreaterThan(5.5);
      expect(
        Math.hypot(wreck.x - layout.extractionCenter.x, wreck.z - layout.extractionCenter.z),
      ).toBeGreaterThan(15);
      for (const nest of layout.nestSpawns) {
        expect(Math.hypot(wreck.x - nest.x, wreck.z - nest.z)).toBeGreaterThan(4.5 + boundR);
      }

      const hit = resolveCircleWorldCollisions(layout, true, wreck.x, wreck.z, 0.55);
      expect(hit.collided).toBe(true);
    }

    // All sandbag bunkers block player collision cleanly
    for (const bunker of layout.sandbagBunkers) {
      const hit = resolveCircleWorldCollisions(layout, true, bunker.x, bunker.z, 0.55);
      expect(hit.collided).toBe(true);
    }
  });

  it("matches bilinear heightfield LUT against analytical heightfield within < 5mm across playable valley, < 3cm on rim cliffs, and < 1e-5 on flat pads", () => {
    // 21 x 21 = 441 off-grid and on-grid coordinates across the playable valley [-85, 85]
    let maxPlayableErr = 0;
    let sampleCount = 0;
    for (let ix = 0; ix < 21; ix += 1) {
      const x = -84.37 + ix * 8.437;
      for (let iz = 0; iz < 21; iz += 1) {
        const z = -84.23 + iz * 8.423;
        const lutH = sampleTerrainHeight(x, z);
        const anaH = sampleTerrainHeightAnalytical(x, z);
        const err = Math.abs(lutH - anaH);
        if (err > maxPlayableErr) maxPlayableErr = err;
        sampleCount += 1;
        expect(err).toBeLessThan(0.005);
      }
    }
    expect(sampleCount).toBe(441);
    expect(maxPlayableErr).toBeLessThan(0.005);

    // Steep outer perimeter rim cliffs (z in [-92, -86] & [85, 92]) stay within < 3cm
    for (const [x, z] of [
      [-91.37, -91.23],
      [0.25, -89.75],
      [45.13, 88.62],
      [-52.4, 91.2],
    ] as const) {
      expect(
        Math.abs(sampleTerrainHeight(x, z) - sampleTerrainHeightAnalytical(x, z)),
      ).toBeLessThan(0.03);
    }

    // Exact match (< 1e-5) on all flat pads (Outpost Terrace, Blast Gate sill, Helipad deck)
    for (const [x, z] of [
      [0, -78],
      [-13.2, -74],
      [13.8, -71.5],
      [22, -47],
      [0, 12],
      [-10.3, 11.7],
      [0, 74],
      [5.37, 71.19],
    ] as const) {
      expect(
        Math.abs(sampleTerrainHeight(x, z) - sampleTerrainHeightAnalytical(x, z)),
      ).toBeLessThan(1e-5);
    }

    // Outside [-96, 96] falls back directly to exact analytical height
    expect(sampleTerrainHeight(110.25, -104.75)).toBe(
      sampleTerrainHeightAnalytical(110.25, -104.75),
    );
  });

  it("maintains spatial-grid collision parity across boxes, Blast Gate states, circles, and rotated OBBs", () => {
    const layout = createToxicWorldLayout();

    // Verify open points stay collision-free
    for (const [x, z, r] of [
      [0, -70, 0.55],
      [0, -20, 2.0],
      [0, 0, 1.0],
      [0, 44, 2.0],
      [0, 74, 2.0],
    ] as const) {
      const res = resolveCircleWorldCollisions(layout, true, x, z, r);
      expect(res.collided).toBe(false);
      expect(res.x).toBe(x);
      expect(res.z).toBe(z);
    }

    // Verify Blast Gate open vs closed transitions cleanly via spatial grid
    expect(resolveCircleWorldCollisions(layout, false, 0, 12, 0.55).collided).toBe(true);
    expect(resolveCircleWorldCollisions(layout, true, 0, 12, 0.55).collided).toBe(false);

    // Verify building edges, pylons, boulders, wrecked cars, and sandbag bunkers all resolve cleanly
    const bunkerEdge = resolveCircleWorldCollisions(layout, false, -14.05, -69, 0.55);
    expect(bunkerEdge.collided).toBe(true);
    expect(bunkerEdge.x).toBeGreaterThanOrEqual(-14 + 0.55 - 1e-4);

    for (const wreck of layout.wreckedCars) {
      const res = resolveCircleWorldCollisions(layout, true, wreck.x + 0.1, wreck.z - 0.1, 0.55);
      expect(res.collided).toBe(true);
      // Resolved point must no longer collide with that OBB
      const check = resolveCircleVsObb(
        res.x,
        res.z,
        0.54,
        wreck.x,
        wreck.z,
        wreck.yaw,
        wreck.halfWidth * wreck.scale,
        wreck.halfLength * wreck.scale,
        { x: 0, z: 0, collided: false },
      );
      expect(check.collided).toBe(false);
    }

    for (const bunker of layout.sandbagBunkers) {
      const res = resolveCircleWorldCollisions(layout, true, bunker.x - 0.1, bunker.z + 0.1, 0.55);
      expect(res.collided).toBe(true);
      const check = resolveCircleVsObb(
        res.x,
        res.z,
        0.54,
        bunker.x,
        bunker.z,
        bunker.yaw,
        bunker.halfWidth * bunker.scale,
        bunker.halfDepth * bunker.scale,
        { x: 0, z: 0, collided: false },
      );
      expect(check.collided).toBe(false);
    }
  });

  it("blocks movement through Hub Barracks walls, terminal, Class Locker, and ammo bench while keeping Barracks open bays walkable", () => {
    const layout = createToxicWorldLayout();
    const terraceY = sampleTerrainHeight(0, -72);

    // Solid non-walkable Barracks East, North, and South-East wing walls + corner stanchions
    for (const [x, z] of [
      [19.3, -71.5], // East back wall
      [15.0, -67.2], // North wall
      [18.0, -75.8], // South-East structural wing wall
      [10.72, -75.78], // SW corner stanchion
      [10.72, -67.22], // NW corner stanchion
      [13.8, -71.5], // Barracks Mission Terminal
      [-13.55, -74.0], // Class Locker cabinets
    ] as const) {
      const hitGround = resolveCircleWorldCollisions(
        layout,
        false,
        x,
        z,
        0.55,
        undefined,
        true,
        terraceY,
      );
      expect(hitGround.collided).toBe(true);
      // Tall/non-walkable structures still block even when jumping high
      const hitHigh = resolveCircleWorldCollisions(
        layout,
        false,
        x,
        z,
        0.55,
        undefined,
        true,
        terraceY + 1.5,
      );
      expect(hitHigh.collided).toBe(true);
    }

    // Open West bay & South-West front bay doorways into Barracks stay completely walkable
    for (const [x, z] of [
      [10.5, -71.5], // West bay center doorway
      [12.3, -71.5], // Standing in front of Barracks terminal
      [13.5, -76.0], // South-West open bay doorway
      [15.2, -74.0], // Interior room walkway
      [-11.7, -74.0], // Standing in front of Class Locker
      [-9.5, -73.0], // Standing in front of Range Ammo Bench
    ] as const) {
      const open = resolveCircleWorldCollisions(
        layout,
        false,
        x,
        z,
        0.55,
        undefined,
        true,
        terraceY,
      );
      expect(open.collided).toBe(false);
    }

    // Table next to Class Locker (Range Ammo Bench): blocks walking through at ground level, walkable when jumping on top
    const benchBlocked = resolveCircleWorldCollisions(
      layout,
      false,
      -9.5,
      -71.5,
      0.55,
      undefined,
      true,
      terraceY,
    );
    expect(benchBlocked.collided).toBe(true);

    const benchTopY = terraceY + 0.99;
    const benchOnTop = resolveCircleWorldCollisions(
      layout,
      false,
      -9.5,
      -71.5,
      0.55,
      undefined,
      true,
      benchTopY - 0.1,
    );
    expect(benchOnTop.collided).toBe(false);
    expect(sampleSupportHeight(layout, false, -9.5, -71.5, benchTopY, 0.55)).toBeCloseTo(
      benchTopY,
      3,
    );
  });

  it("enforces 3D height-aware collisions and walkable support surfaces for marsh-pier-1 dock and boulders", () => {
    const layout = createToxicWorldLayout();
    const pier = layout.props.find((p) => p.id === "marsh-pier-1");
    expect(pier).toBeDefined();
    if (pier) {
      const pierY = Math.max(sampleTerrainHeight(pier.x, pier.z), MARSH_WATER_LEVEL_Y + 0.04);
      const deckTopY = pierY + 0.62;

      // 1. Legacy 2D (vehicle/zombie) and low marsh-water player are blocked from walking through the pier
      expect(resolveCircleWorldCollisions(layout, true, pier.x, pier.z, 2.0).collided).toBe(true);
      const lowWaterY = sampleTerrainHeight(-24.25, -18);
      expect(lowWaterY).toBeLessThan(deckTopY - WALKABLE_PASS_MARGIN);
      const sideBlocked = resolveCircleWorldCollisions(
        layout,
        true,
        -24.8,
        -18,
        0.55,
        undefined,
        false,
        lowWaterY,
      );
      expect(sideBlocked.collided).toBe(true);

      // 2. From west shoreline (flush with deck) or after jumping up, player passes onto dock deck and stands on deckTopY
      const westShoreY = sampleTerrainHeight(-35.75, -18);
      expect(westShoreY).toBeGreaterThanOrEqual(deckTopY - WALKABLE_PASS_MARGIN);
      const onDeck = resolveCircleWorldCollisions(
        layout,
        true,
        pier.x,
        pier.z,
        0.55,
        undefined,
        false,
        deckTopY,
      );
      expect(onDeck.collided).toBe(false);
      expect(sampleSupportHeight(layout, true, pier.x, pier.z, deckTopY, 0.55)).toBeCloseTo(
        deckTopY,
        4,
      );
      // Walking from west shore can step smoothly onto the pier deck without jumping
      expect(sampleSupportHeight(layout, true, -35.2, -18, westShoreY, 0.55)).toBeCloseTo(
        deckTopY,
        4,
      );
    }

    // 3. Tall boulders block at ground level, allow horizontal traversal when elevated, and support player on topY
    const tallBoulder = layout.boulders.find(
      (b) => b.scaleY * (b.variant === 0 ? 0.9 : 0.85) > 0.75,
    );
    expect(tallBoulder).toBeDefined();
    if (tallBoulder) {
      const baseY = sampleTerrainHeight(tallBoulder.x, tallBoulder.z);
      const topY = baseY + tallBoulder.scaleY * (tallBoulder.variant === 0 ? 0.9 : 0.85);

      // Ground-level player cannot walk through boulder side
      const groundHit = resolveCircleWorldCollisions(
        layout,
        true,
        tallBoulder.x + 0.1,
        tallBoulder.z,
        0.55,
        undefined,
        false,
        baseY,
      );
      expect(groundHit.collided).toBe(true);

      // Elevated player clears boulder side horizontally and lands cleanly on topY
      const elevated = resolveCircleWorldCollisions(
        layout,
        true,
        tallBoulder.x + 0.1,
        tallBoulder.z,
        0.55,
        undefined,
        false,
        topY,
      );
      expect(elevated.collided).toBe(false);
      expect(
        sampleSupportHeight(layout, true, tallBoulder.x, tallBoulder.z, topY, 0.55),
      ).toBeCloseTo(topY, 4);

      // Standing at baseY cannot step directly onto a >0.75m tall boulder without jumping
      expect(
        sampleSupportHeight(layout, true, tallBoulder.x, tallBoulder.z, baseY, 0.55),
      ).toBeCloseTo(baseY, 4);
    }

    // NaN/Infinity safety on sampleSupportHeight
    expect(sampleSupportHeight(layout, true, Number.NaN, 0, 0, 0.55)).toBe(0);
    expect(sampleSupportHeight(layout, true, 0, -70, Number.NaN, 0.55)).toBeCloseTo(2.4, 4);
  });

  it("encloses the Outpost Hub with a watertight 360-degree 3.6m fortified wall perimeter and openable front gate", () => {
    const layout = createToxicWorldLayout();
    const terraceY = sampleTerrainHeight(0, -78);

    const wallIds = [
      "outpost-wall-w",
      "outpost-wall-e",
      "outpost-wall-s",
      "outpost-wall-nw",
      "outpost-wall-ne",
    ] as const;

    for (const id of wallIds) {
      const box = layout.colliders.find((c) => c.id === id);
      expect(box).toBeDefined();
      expect(box?.kind).toBe("structure");
      expect(box?.height).toBeCloseTo(3.6, 3);
      expect(box?.walkable).not.toBe(true);
    }

    // Old low walkable outpost-barrier-w/e must be gone (no jump-over loophole!)
    expect(layout.colliders.find((c) => c.id === "outpost-barrier-w")).toBeUndefined();
    expect(layout.colliders.find((c) => c.id === "outpost-barrier-e")).toBeUndefined();

    // Sweep every 0.5m along all 5 perimeter walls: zero gaps at ground height AND jumping height
    for (let z = -85.5; z <= -48.0; z += 0.5) {
      expect(
        resolveCircleWorldCollisions(layout, false, -24.8, z, 0.55, undefined, true, terraceY)
          .collided,
      ).toBe(true);
      expect(
        resolveCircleWorldCollisions(layout, false, -24.8, z, 0.55, undefined, true, terraceY + 1.5)
          .collided,
      ).toBe(true);
      expect(
        resolveCircleWorldCollisions(layout, false, 21.0, z, 0.55, undefined, true, terraceY)
          .collided,
      ).toBe(true);
      expect(
        resolveCircleWorldCollisions(layout, false, 21.0, z, 0.55, undefined, true, terraceY + 1.5)
          .collided,
      ).toBe(true);
    }
    for (let x = -25.0; x <= 21.0; x += 0.5) {
      expect(
        resolveCircleWorldCollisions(layout, false, x, -85.4, 0.55, undefined, true, terraceY)
          .collided,
      ).toBe(true);
      expect(
        resolveCircleWorldCollisions(layout, false, x, -85.4, 0.55, undefined, true, terraceY + 1.5)
          .collided,
      ).toBe(true);
    }
    for (let x = -25.0; x <= -5.2; x += 0.5) {
      expect(
        resolveCircleWorldCollisions(layout, false, x, -48.3, 0.55, undefined, true, terraceY)
          .collided,
      ).toBe(true);
    }
    for (let x = 11.2; x <= 21.0; x += 0.5) {
      expect(
        resolveCircleWorldCollisions(layout, false, x, -48.3, 0.55, undefined, true, terraceY)
          .collided,
      ).toBe(true);
    }

    // Front gate span x in [-4.2, +10.2], z = -48.5: closed in Hub, wide open when deployed
    for (let x = -4.2; x <= 10.2; x += 2.4) {
      expect(
        resolveCircleWorldCollisions(layout, false, x, -48.5, 0.55, undefined, true, terraceY)
          .collided,
      ).toBe(true);
      expect(
        resolveCircleWorldCollisions(layout, false, x, -48.5, 0.55, undefined, false, terraceY)
          .collided,
      ).toBe(false);
    }

    // Key interior positions (E2E Hub camera, HUB_SPAWN, MAVERICK_SPAWN) remain completely unobstructed
    for (const [x, z, r] of [
      [-2.5, -83.5, 0.55],
      [layout.hubSpawn.x, layout.hubSpawn.z, 0.55],
      [layout.maverickSpawn.x, layout.maverickSpawn.z, 2.0],
    ] as const) {
      expect(
        resolveCircleWorldCollisions(layout, false, x, z, r, undefined, true, terraceY).collided,
      ).toBe(false);
    }
  });

  it("seats drill-rig-w and drill-rig-e cleanly atop low 1.15m concrete pump pads while preserving solid X/Z collision bounds", () => {
    const layout = createToxicWorldLayout();

    const expectedPads = [
      {
        padId: "drill-pad-w",
        rigId: "drill-rig-w",
        minX: -36,
        maxX: -28,
        minZ: 28,
        maxZ: 36,
      },
      {
        padId: "drill-pad-e",
        rigId: "drill-rig-e",
        minX: 28,
        maxX: 36,
        minZ: 22,
        maxZ: 30,
      },
    ] as const;

    for (const spec of expectedPads) {
      const pad = layout.colliders.find((c) => c.id === spec.padId);
      expect(pad).toBeDefined();
      expect(pad?.kind).toBe("building");
      expect(pad?.walkable).not.toBe(true);
      expect(pad?.minX).toBe(spec.minX);
      expect(pad?.maxX).toBe(spec.maxX);
      expect(pad?.minZ).toBe(spec.minZ);
      expect(pad?.maxZ).toBe(spec.maxZ);
      expect(pad?.height).toBeCloseTo(1.15, 4);
      expect(pad?.height).toBeLessThanOrEqual(1.3);

      const rig = layout.props.find((p) => p.id === spec.rigId);
      expect(rig).toBeDefined();
      const centerX = (spec.minX + spec.maxX) * 0.5;
      const centerZ = (spec.minZ + spec.maxZ) * 0.5;
      expect(rig?.x).toBe(centerX);
      expect(rig?.z).toBe(centerZ);

      // Pump pad remains a solid non-walkable obstacle for both player and Maverick
      const playerHit = resolveCircleWorldCollisions(layout, true, spec.minX + 0.5, centerZ, 0.55);
      expect(playerHit.collided).toBe(true);
      expect(playerHit.x).toBeLessThanOrEqual(spec.minX);

      const maverickHit = resolveCircleWorldCollisions(layout, true, spec.maxX - 0.5, centerZ, 2.0);
      expect(maverickHit.collided).toBe(true);
      expect(maverickHit.x).toBeGreaterThanOrEqual(spec.maxX);
    }
  });

  it("places Leon Dorsey cleanly beside the Barracks terminal and spawns the valley Sludge Seed clear of colliders", () => {
    const layout = createToxicWorldLayout();

    // Leon NPC stands on the flat +2.40m Outpost Terrace beside the Barracks terminal bay
    expect(layout.hubStations.leonPos).toEqual({ x: 11.4, z: -72.0, yaw: -0.95 });
    expect(
      sampleTerrainHeight(layout.hubStations.leonPos.x, layout.hubStations.leonPos.z),
    ).toBeCloseTo(2.4, 5);
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.hubStations.leonPos.x,
        layout.hubStations.leonPos.z,
        0.45,
        undefined,
        true,
      ).collided,
    ).toBe(false);

    // Valley Sludge Seed rests directly on terrain clear of all colliders and boulders
    expect(layout.sludgeSeedSpawn.x).toBe(-12.5);
    expect(layout.sludgeSeedSpawn.z).toBe(-2.0);
    expect(layout.sludgeSeedSpawn.y).toBeCloseTo(
      sampleTerrainHeight(layout.sludgeSeedSpawn.x, layout.sludgeSeedSpawn.z),
      5,
    );
    expect(
      resolveCircleWorldCollisions(
        layout,
        false,
        layout.sludgeSeedSpawn.x,
        layout.sludgeSeedSpawn.z,
        0.55,
      ).collided,
    ).toBe(false);
  });

  it("provides 3 distinct multi-biome operation layouts with collision-free spawns, fuel cans, fortifications, and landmarks", () => {
    const valley = createWorldLayoutForOperation("sludge-valley");
    const church = createWorldLayoutForOperation("red-tide");
    const motel = createWorldLayoutForOperation("slob-blitz");

    expect(valley).toBe(createToxicWorldLayout());
    expect(valley.biomeId).toBe("sludge-valley");
    expect(church.biomeId).toBe("church-damned");
    expect(motel.biomeId).toBe("neon-motel");

    // Distinct landmark colliders per biome
    expect(church.colliders.some((c) => c.id === "church-nave-main")).toBe(true);
    expect(church.colliders.some((c) => c.id === "dam-a11-wall")).toBe(true);
    expect(church.colliders.some((c) => c.id === "motel-wing-w")).toBe(false);

    expect(motel.colliders.some((c) => c.id === "motel-wing-w")).toBe(true);
    expect(motel.colliders.some((c) => c.id === "motel-wing-e")).toBe(true);
    expect(motel.colliders.some((c) => c.id === "motel-sign-pylon")).toBe(true);
    expect(motel.colliders.some((c) => c.id === "church-nave-main")).toBe(false);

    // Distinct OP 02 & OP 03 fortification pads cover all 6 FortificationKinds
    expect(church.fortificationSlots.length).toBe(6);
    expect(motel.fortificationSlots.length).toBe(6);
    for (const kind of FORTIFICATION_CYCLE_ORDER) {
      expect(church.fortificationSlots.some((slot) => slot.kind === kind)).toBe(true);
      expect(motel.fortificationSlots.some((slot) => slot.kind === kind)).toBe(true);
      expect(FORTIFICATION_COSTS[kind]).toBeGreaterThanOrEqual(1);
      expect(FORTIFICATION_MAX_HP[kind]).toBeGreaterThan(0);
      expect(FORTIFICATION_MAX_AMMO[kind]).toBeGreaterThanOrEqual(0);
    }

    // OP 03 Neon Motel blitz spawn point (0, 36) and north portico corridor are completely clear
    expect(resolveCircleWorldCollisions(motel, true, 0, 36, 2.0).collided).toBe(false);
    expect(resolveCircleWorldCollisions(motel, true, 0, 55, 2.0).collided).toBe(false);
    expect(resolveCircleWorldCollisions(motel, true, 0, 74, 2.0).collided).toBe(false);

    // OP 02 Church sanctuary courtyard & approach corridor are clear
    expect(resolveCircleWorldCollisions(church, true, 0, 16, 2.0).collided).toBe(false);
    expect(resolveCircleWorldCollisions(church, true, 0, 48, 2.0).collided).toBe(false);

    for (const opId of OPERATION_ORDER) {
      const layout = createWorldLayoutForOperation(opId);
      expect(layout.biomeId).toBe(OPERATION_SPECS[opId].biomeId);
      expect(layout.fuelCanSpawns.length).toBe(3);

      // Spawns, fuel cans, fortification pads, and sludge seed must be collision-free
      expect(
        resolveCircleWorldCollisions(
          layout,
          false,
          layout.playerSpawn.x,
          layout.playerSpawn.z,
          0.55,
        ).collided,
      ).toBe(false);
      expect(
        resolveCircleWorldCollisions(
          layout,
          false,
          layout.maverickSpawn.x,
          layout.maverickSpawn.z,
          2.0,
        ).collided,
      ).toBe(false);
      expect(
        resolveCircleWorldCollisions(
          layout,
          false,
          layout.sludgeSeedSpawn.x,
          layout.sludgeSeedSpawn.z,
          0.55,
        ).collided,
      ).toBe(false);

      for (const fuel of layout.fuelCanSpawns) {
        expect(resolveCircleWorldCollisions(layout, true, fuel.x, fuel.z, 0.45).collided).toBe(
          false,
        );
      }
      for (const slot of layout.fortificationSlots) {
        expect(resolveCircleWorldCollisions(layout, true, slot.x, slot.z, 0.55).collided).toBe(
          false,
        );
      }
    }
  });

  it("enforces anti-softlock across all 3 biomes: every mud zone point has a reachable winch pylon <= 34m", () => {
    for (const opId of OPERATION_ORDER) {
      const layout = createWorldLayoutForOperation(opId);
      const pylons = layout.winchAnchors.filter((a) => !a.isBlastGate);
      expect(pylons.length).toBeGreaterThanOrEqual(8);
      expect(layout.mudZones.length).toBeGreaterThanOrEqual(3);

      for (const zone of layout.mudZones) {
        for (let gx = -1; gx <= 1; gx += 0.25) {
          for (let gz = -1; gz <= 1; gz += 0.25) {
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
            expect(findBestWinchAnchor(layout, true, x, z, 0)).not.toBeNull();
          }
        }
      }
    }
  });

  it("maintains per-biome 385x385 heightfield LUT accuracy (< 5mm), shared Hub terrace, and biome-accurate sampleSupportHeight", () => {
    const biomes = ["sludge-valley", "church-damned", "neon-motel"] as const;

    for (const biomeId of biomes) {
      setActiveBiome(biomeId);
      expect(getActiveBiome()).toBe(biomeId);

      // Shared Hub terrace invariant: +2.40m across all 3 biomes
      expect(sampleTerrainHeight(0, -78)).toBeCloseTo(2.4, 5);
      expect(sampleTerrainHeight(13.8, -71.5)).toBeCloseTo(2.4, 5);
      expect(sampleTerrainHeight(-13.2, -74)).toBeCloseTo(2.4, 5);

      // LUT vs analytical stays < 5mm across playable valley [-85, 85]
      let maxErr = 0;
      for (let ix = 0; ix < 21; ix += 1) {
        const x = -84.37 + ix * 8.437;
        for (let iz = 0; iz < 21; iz += 1) {
          const z = -84.23 + iz * 8.423;
          const lutH = sampleTerrainHeight(x, z);
          const anaH = sampleTerrainHeightAnalytical(x, z, biomeId);
          const err = Math.abs(lutH - anaH);
          if (err > maxErr) maxErr = err;
          expect(err, `${biomeId} (${String(x)}, ${String(z)})`).toBeLessThan(0.005);
        }
      }
      expect(maxErr).toBeLessThan(0.005);
    }

    // Distinct biome elevation signatures
    setActiveBiome("sludge-valley");
    const valleyCraterY = sampleTerrainHeight(0, 56);
    setActiveBiome("church-damned");
    const churchSanctuaryY = sampleTerrainHeight(0, 56);
    setActiveBiome("neon-motel");
    const motelCourtyardY = sampleTerrainHeight(0, 36);
    const motelBasinY = sampleTerrainHeight(0, 44);

    expect(valleyCraterY).toBeCloseTo(-1.1, 2);
    expect(churchSanctuaryY).toBeCloseTo(1.15, 2);
    expect(motelCourtyardY).toBeGreaterThan(motelBasinY + 0.4);

    // sampleSupportHeight respects the passed layout's biome even when activeBiomeId differs
    setActiveBiome("sludge-valley");
    const churchLayout = createWorldLayoutForOperation("red-tide");
    const churchCoverY = sampleTerrainHeightAnalytical(-11.5, 48.7, "church-damned") + 1.25;
    expect(sampleSupportHeight(churchLayout, true, -11.5, 48.7, churchCoverY, 0.55)).toBeCloseTo(
      churchCoverY,
      2,
    );

    const motelLayout = createWorldLayoutForOperation("slob-blitz");
    const motelBarrierY = sampleTerrainHeightAnalytical(15, 72.75, "neon-motel") + 1.3;
    expect(sampleSupportHeight(motelLayout, true, 15, 72.75, motelBarrierY, 0.55)).toBeCloseTo(
      motelBarrierY,
      2,
    );
  });

  it("guarantees OBB clearance for Maverick, Thunder, and Ambulance against carport posts, floodlight-outpost, hose coil, wheel chocks, and nearby props in Hub and all operations", () => {
    const vehicleFootprints = [
      { kind: "maverick", halfW: 2.985 * 0.5, halfL: 5.2 * 0.5 },
      { kind: "thunder", halfW: 2.501 * 0.5, halfL: 5.4 * 0.5 },
      { kind: "ambulance", halfW: 2.563 * 0.5, halfL: 5.8 * 0.5 },
    ] as const;

    // Signed distance from a circle (px, pz, r) to a vehicle OBB centered at (vx, vz) with yaw
    const obbCircleClearance = (
      vx: number,
      vz: number,
      yaw: number,
      halfW: number,
      halfL: number,
      px: number,
      pz: number,
      obsRadius: number,
    ): number => {
      const dx = px - vx;
      const dz = pz - vz;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      // Vehicle local right = (cosY, -sinY), local forward = (sinY, cosY)
      const localX = dx * cosY - dz * sinY;
      const localZ = dx * sinY + dz * cosY;
      const clampedX = Math.max(-halfW, Math.min(halfW, localX));
      const clampedZ = Math.max(-halfL, Math.min(halfL, localZ));
      const outsideDist = Math.hypot(localX - clampedX, localZ - clampedZ);
      if (outsideDist > 0) {
        return outsideDist - obsRadius;
      }
      const insidePen = Math.min(halfW - Math.abs(localX), halfL - Math.abs(localZ));
      return -(insidePen + obsRadius);
    };

    const hubLayout = createToxicWorldLayout();
    const hubVeh = hubLayout.hubStations.maverick;
    expect(hubVeh).toEqual({ x: 7.4, z: -61.2, yaw: -0.16 });

    const floodlightOutpost = hubLayout.props.find((p) => p.id === "floodlight-outpost");
    expect(floodlightOutpost).toBeDefined();
    expect(floodlightOutpost?.x).toBeCloseTo(11.8, 4);
    expect(floodlightOutpost?.z).toBeCloseTo(-54.6, 4);
    expect(floodlightOutpost?.yaw).toBeCloseTo(-2.15, 4);

    const carportPosts: readonly (readonly [number, number])[] = [
      [3.7, -65.4],
      [3.7, -57.0],
      [11.1, -65.4],
      [11.1, -57.0],
    ];
    const bayCosY = Math.cos(hubVeh.yaw);
    const baySinY = Math.sin(hubVeh.yaw);
    const wheelChocks = [
      [-1.05, 3.15],
      [1.05, 3.15],
      [-1.05, -3.15],
      [1.05, -3.15],
    ].map(
      ([cxOff, czOff]) =>
        [
          hubVeh.x + (cxOff ?? 0) * bayCosY + (czOff ?? 0) * baySinY,
          hubVeh.z - (cxOff ?? 0) * baySinY + (czOff ?? 0) * bayCosY,
        ] as const,
    );

    for (const veh of vehicleFootprints) {
      // 1. Outpost Hub carport bay spawn (7.4, -61.2, yaw -0.16)
      for (const [px, pz] of carportPosts) {
        const postClear = obbCircleClearance(
          hubVeh.x,
          hubVeh.z,
          hubVeh.yaw,
          veh.halfW,
          veh.halfL,
          px,
          pz,
          0.08,
        );
        expect(
          postClear,
          `Hub ${veh.kind} vs carport post (${String(px)}, ${String(pz)})`,
        ).toBeGreaterThanOrEqual(1.65);
      }

      if (floodlightOutpost) {
        const flClearHub = obbCircleClearance(
          hubVeh.x,
          hubVeh.z,
          hubVeh.yaw,
          veh.halfW,
          veh.halfL,
          floodlightOutpost.x,
          floodlightOutpost.z,
          0.75,
        );
        expect(flClearHub, `Hub ${veh.kind} vs floodlight-outpost`).toBeGreaterThanOrEqual(3.5);
      }

      const hoseClear = obbCircleClearance(
        hubVeh.x,
        hubVeh.z,
        hubVeh.yaw,
        veh.halfW,
        veh.halfL,
        10.3,
        -58.0,
        0.38,
      );
      expect(hoseClear, `Hub ${veh.kind} vs hub-hose-coil`).toBeGreaterThanOrEqual(0.95);

      for (const [cx, cz] of wheelChocks) {
        const chockClear = obbCircleClearance(
          hubVeh.x,
          hubVeh.z,
          hubVeh.yaw,
          veh.halfW,
          veh.halfL,
          cx,
          cz,
          0.14,
        );
        expect(chockClear, `Hub ${veh.kind} vs hub-wheel-chock`).toBeGreaterThan(0.08);
      }

      for (const curbX of [hubVeh.x - 2.95, hubVeh.x + 2.95]) {
        const curbClear = obbCircleClearance(
          hubVeh.x,
          hubVeh.z,
          hubVeh.yaw,
          veh.halfW,
          veh.halfL,
          curbX,
          hubVeh.z,
          0.12,
        );
        expect(curbClear, `Hub ${veh.kind} vs hub-bay-curb`).toBeGreaterThanOrEqual(0.95);
      }

      // 2. OP 01 & OP 02 mission spawn (MAVERICK_SPAWN = (5.5, -56, -0.22))
      if (floodlightOutpost) {
        const flClearMission = obbCircleClearance(
          hubLayout.maverickSpawn.x,
          hubLayout.maverickSpawn.z,
          hubLayout.maverickSpawn.yaw,
          veh.halfW,
          veh.halfL,
          floodlightOutpost.x,
          floodlightOutpost.z,
          0.75,
        );
        expect(flClearMission, `Mission ${veh.kind} vs floodlight-outpost`).toBeGreaterThanOrEqual(
          3.5,
        );
      }

      // 3. OP 03 mission spawn (6.2, 36.0, -0.18) clears barrels & sandbags
      const op3Layout = createWorldLayoutForOperation("slob-blitz");
      for (const barrel of op3Layout.barrelSpawns) {
        const bClear = obbCircleClearance(
          6.2,
          36.0,
          -0.18,
          veh.halfW,
          veh.halfL,
          barrel.x,
          barrel.z,
          0.4,
        );
        expect(bClear, `OP 03 ${veh.kind} vs ${barrel.id}`).toBeGreaterThan(0.95);
      }
      for (const sb of op3Layout.sandbagBunkers) {
        const sClear = obbCircleClearance(
          6.2,
          36.0,
          -0.18,
          veh.halfW,
          veh.halfL,
          sb.x,
          sb.z,
          Math.max(sb.halfWidth, sb.halfDepth),
        );
        expect(sClear, `OP 03 ${veh.kind} vs ${sb.id}`).toBeGreaterThan(0.5);
      }
    }
  });
});

describe("worldData audit fixes (2026-12)", () => {
  afterEach(() => {
    setActiveBiome("sludge-valley");
  });

  it("keeps the marsh road dry between its bogs but floods the marked road zones", () => {
    const layout = createWorldLayoutForOperation("sludge-valley");
    for (let z = -40; z <= 0; z += 2) {
      expect(sampleMudFactor(layout, 0, z), `z ${String(z)}`).toBe(0);
      expect(sampleMudFactor(layout, 4, z), `z ${String(z)}`).toBe(0);
    }
    expect(sampleMudFactor(layout, -14, -20)).toBeGreaterThan(0.5);
    expect(sampleMudFactor(layout, 0, 30)).toBeGreaterThan(0.5);
  });

  it("names the material underfoot from the ground that is drawn there", () => {
    const layout = createWorldLayoutForOperation("sludge-valley");
    const at = (x: number, z: number): string =>
      sampleFootstepSurface(layout, x, z, sampleTerrainHeight(x, z));
    expect(at(0, -60)).toBe("concrete");
    expect(at(0, -20)).toBe("concrete");
    expect(at(-14, -20)).toBe("mud");
    expect(at(-60, 30)).toBe("grass");

    const pier = layout.props.find((p) => p.kind === "pier");
    if (!pier) throw new Error("no pier");
    const deckY = sampleSupportHeight(layout, false, pier.x, pier.z, 10);
    expect(sampleFootstepSurface(layout, pier.x, pier.z, deckY)).toBe("wood");
  });

  it("routes walkers around the gate wall and stays out of the way when the line is clear", () => {
    const layout = createWorldLayoutForOperation("sludge-valley");
    const field = createNavField();
    const out = { x: 0, z: 0 };

    updateNavField(field, layout, false, -28, 20);
    expect(sampleNavDistance(field, -28, 4)).toBe(Infinity);
    expect(sampleNavDetour(field, -28, 4, out)).toBe(false);

    updateNavField(field, layout, true, -28, 20);
    // 16 m apart through the wall, but the walk goes by the gate near x = 0
    expect(sampleNavDistance(field, -28, 4)).toBeGreaterThan(40);
    expect(sampleNavDistance(field, -28, 4)).toBeLessThan(90);
    expect(sampleNavDetour(field, -28, 4, out)).toBe(true);
    expect(out.x).toBeGreaterThan(0.5);
    expect(Math.hypot(out.x, out.z)).toBeCloseTo(1, 6);

    expect(sampleNavDetour(field, -28, 27, out)).toBe(false);
  });

  it("curves the church highway gently and keeps every solid prop off it", () => {
    const layout = createWorldLayoutForOperation("red-tide");
    let tightest = Infinity;
    for (let z = -50; z <= 20; z += 0.5) {
      const slope = (churchHighwayCenterX(z + 0.5) - churchHighwayCenterX(z - 0.5)) / 1;
      const bend =
        churchHighwayCenterX(z + 0.5) - 2 * churchHighwayCenterX(z) + churchHighwayCenterX(z - 0.5);
      const radius = Math.pow(1 + slope * slope, 1.5) / Math.max(1e-9, Math.abs(bend) / 0.25);
      tightest = Math.min(tightest, radius);
    }
    // A 1.7 m wide truck turns inside this; the old curve pinched to 3 m before the gate
    expect(tightest).toBeGreaterThan(10);

    const solids = [
      ...layout.winchAnchors.filter((a) => !a.isBlastGate).map((a) => ({ ...a, r: 0.62 })),
      ...layout.boulders.map((b) => ({ ...b, r: b.colliderRadius })),
      ...layout.wreckedCars.map((w) => ({ ...w, r: 2.4 })),
      ...layout.props.filter((p) => p.kind === "dead-pine").map((p) => ({ ...p, r: 0.6 })),
    ].filter((o) => o.z > -40 && o.z < 14);
    for (const o of solids) {
      expect(Math.abs(o.x - churchHighwayCenterX(o.z)) - o.r, o.id).toBeGreaterThan(4.8);
    }
  });

  it("hits a boulder with a low ray and passes over it with a high one", () => {
    const layout = createWorldLayoutForOperation("sludge-valley");
    const boulder = [...layout.boulders].sort((a, b) => b.scaleY - a.scaleY)[0];
    if (!boulder) throw new Error("no boulder");
    const groundY = sampleTerrainHeight(boulder.x, boulder.z);
    const from = boulder.z - 5;
    const low = raycastBoulders(layout, boulder.x, groundY + 0.3, from, 0, 0, 1, 20);
    expect(low).not.toBeNull();
    expect(low ?? 0).toBeGreaterThan(5 - boulder.colliderRadius - 1.5);
    expect(low ?? 99).toBeLessThan(5);
    expect(
      raycastBoulders(layout, boulder.x, groundY + boulder.scaleY + 1, from, 0, 0, 1, 7),
    ).toBeNull();
    expect(raycastBoulders(layout, boulder.x, groundY + 0.3, from, 0, 0, 1, 2)).toBeNull();
  });

  it("puts the cab camera in the driver's seat and limits how far it turns", () => {
    const out = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    computeVehicleCabCameraPose("maverick", 10, 1, 20, Math.PI / 2, Math.PI / 2, 0, 0, 0, out);
    // Heading +x: forward is +x and the driver's left is +z
    expect(out.x).toBeGreaterThan(10.5);
    expect(out.z).toBeGreaterThan(20.2);
    expect(out.y).toBeGreaterThan(2.5);
    expect(out.yaw).toBeCloseTo(Math.PI / 2, 6);

    computeVehicleCabCameraPose("maverick", 0, 0, 0, 3, -3, 0, 0, 0, out);
    expect(out.yaw).toBeCloseTo(3 + (Math.PI * 2 - 6), 6);
    computeVehicleCabCameraPose("maverick", 0, 0, 0, 0, 2.5, 0, 0, 0, out);
    expect(out.yaw).toBeCloseTo(CAB_MAX_LEAN_YAW_RAD, 6);
  });
});
