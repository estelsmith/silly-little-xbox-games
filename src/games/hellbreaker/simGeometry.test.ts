import { describe, expect, it } from "vitest";
import { clamp, finiteOrZero, lookDirection } from "../../shared/gameMath.ts";
import {
  ARENA_OBSTACLES,
  PLAYER_RADIUS,
  WAVE_SPAWNS,
  ZONE_1_HALF_W,
  ZONE_1_MAX_Z,
  ZONE_2_HALF_W,
  ZONE_3_BASIN_FLOOR_Y,
  ZONE_3_HALF_W,
  ZONE_3_MIN_Z,
  ZONE_GATE_1_Z,
  ZONE_GATE_2_Z,
} from "./constants.ts";
import {
  computeStereoPan,
  findDestructibleBarricadeHit,
  findMantleTarget,
  getBaseFloorY,
  getSiegeZoneAtZ,
  getSupportFloorY,
  getZoneAtZ,
  getZoneHalfWidthAtZ,
  normalizeAngle,
  pointHitsObstacle,
  raycastEnemyCylinder,
  raycastObstacleDistance,
  resolveCircleArenaAndObstacles,
} from "./simGeometry.ts";

const EMPTY_BROKEN: ReadonlySet<string> = new Set();

describe("simGeometry math helpers", () => {
  it("clamps numbers and converts non-finite values to zero", () => {
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(4, 0, 10)).toBe(4);
    expect(clamp(15, 0, 10)).toBe(10);

    expect(finiteOrZero(3.5)).toBe(3.5);
    expect(finiteOrZero(-0)).toBe(-0);
    expect(finiteOrZero(Number.NaN)).toBe(0);
    expect(finiteOrZero(Number.POSITIVE_INFINITY)).toBe(0);
    expect(finiteOrZero(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it("normalizes angles into (-PI, PI] in O(1) and guards non-finite values", () => {
    expect(normalizeAngle(0)).toBe(0);
    expect(normalizeAngle(-0)).toBe(0);
    expect(normalizeAngle(Math.PI)).toBeCloseTo(Math.PI, 6);
    expect(normalizeAngle(-Math.PI)).toBeCloseTo(-Math.PI, 6);
    expect(normalizeAngle(1.5 * Math.PI)).toBeCloseTo(-0.5 * Math.PI, 6);
    expect(normalizeAngle(-1.5 * Math.PI)).toBeCloseTo(0.5 * Math.PI, 6);
    expect(normalizeAngle(1000 * Math.PI + 0.25)).toBeCloseTo(0.25, 6);
    expect(normalizeAngle(Number.NaN)).toBe(0);
    expect(normalizeAngle(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("computes unit look directions from yaw and pitch", () => {
    const north = lookDirection(Math.PI, 0);
    expect(north.x).toBeCloseTo(0, 6);
    expect(north.y).toBeCloseTo(0, 6);
    expect(north.z).toBeCloseTo(-1, 6);

    const eastDown = lookDirection(Math.PI / 2, Math.PI / 4);
    expect(eastDown.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(eastDown.y).toBeCloseTo(-Math.SQRT1_2, 6);
    expect(eastDown.z).toBeCloseTo(0, 6);
  });

  it("computes left-handed stereo pan relative to listener facing yaw", () => {
    // Facing +Z (yaw = 0): +X is right, -X is left
    expect(computeStereoPan(0, 0, 0, 0, 10)).toBeCloseTo(0, 6);
    expect(computeStereoPan(0, 0, 0, 10, 0)).toBeCloseTo(1, 6);
    expect(computeStereoPan(0, 0, 0, -10, 0)).toBeCloseTo(-1, 6);

    // Facing -Z (yaw = PI): -X is right, +X is left
    expect(computeStereoPan(0, 0, Math.PI, -8, 0)).toBeCloseTo(1, 6);
    expect(computeStereoPan(0, 0, Math.PI, 8, 0)).toBeCloseTo(-1, 6);

    // Colocated source does not produce NaN
    expect(computeStereoPan(3, 4, 0.5, 3, 4)).toBe(0);
  });
});

describe("simGeometry 3-zone siege floor, widths, and zone queries", () => {
  it("computes continuous base floor elevation across viaduct, courtyard, stepped ramp, and sunken boss pit", () => {
    expect(getBaseFloorY(41.5)).toBe(0);
    expect(getBaseFloorY(18)).toBe(0);
    expect(getBaseFloorY(0)).toBe(0);
    expect(getBaseFloorY(-22)).toBe(0);
    expect(getBaseFloorY(-25)).toBeCloseTo(-0.6, 6);
    expect(getBaseFloorY(-28)).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 6);
    expect(getBaseFloorY(-46)).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 6);
  });

  it("returns exact zone half-widths and siege zone IDs across all zones and Atlan warfront mode", () => {
    expect(getZoneHalfWidthAtZ(35)).toBe(ZONE_1_HALF_W);
    expect(getZoneHalfWidthAtZ(18.01)).toBe(ZONE_1_HALF_W);
    expect(getZoneHalfWidthAtZ(18)).toBe(ZONE_2_HALF_W);
    expect(getZoneHalfWidthAtZ(0)).toBe(ZONE_2_HALF_W);
    expect(getZoneHalfWidthAtZ(-22)).toBe(ZONE_2_HALF_W);
    expect(getZoneHalfWidthAtZ(-22.01)).toBe(ZONE_3_HALF_W);
    expect(getZoneHalfWidthAtZ(-48)).toBe(ZONE_3_HALF_W);

    expect(getZoneAtZ(35)).toBe("viaduct");
    expect(getZoneAtZ(18)).toBe("courtyard");
    expect(getZoneAtZ(-22)).toBe("courtyard");
    expect(getZoneAtZ(-22.5)).toBe("citadel");
    expect(getZoneAtZ(-48, "atlan")).toBe("warfront");
    expect(getSiegeZoneAtZ(35)).toBe("viaduct");
    expect(getSiegeZoneAtZ(-46, "atlan")).toBe("warfront");
  });
});

describe("simGeometry verticality, auto-mantle, and destructible barricades", () => {
  it("resolves support floor elevation across viaduct, courtyard, sunken pit, step-ledges, battlements, and broken barricades", () => {
    // Open ground in each zone
    expect(getSupportFloorY(0, 35, 0, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(0);
    expect(getSupportFloorY(0, 0, 0, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(0);
    expect(getSupportFloorY(0, -25, -0.6, PLAYER_RADIUS, EMPTY_BROKEN)).toBeCloseTo(-0.6, 6);
    expect(getSupportFloorY(0, -46, -1.2, PLAYER_RADIUS, EMPTY_BROKEN)).toBeCloseTo(-1.2, 6);

    // On top of 1.45m north-west step-ledge (-14.5, -16.7)
    expect(getSupportFloorY(-14.5, -16.7, 1.45, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(1.45);
    // Standing on ground next to step-ledge does not teleport up
    expect(getSupportFloorY(-14.5, -16.7, 0, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(0);

    // On top of 2.75m north-west and west battlements
    expect(getSupportFloorY(-14.5, -19.8, 2.75, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(2.75);
    expect(getSupportFloorY(-19.8, -8.5, 2.75, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(2.75);

    // Stepping off battlement onto adjacent 1.45m step-ledge drops floor support to 1.45m
    expect(getSupportFloorY(-14.5, -16.7, 2.75, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(1.45);

    // Non-mantleable pillar does not support standing even above height
    expect(getSupportFloorY(-10.5, -8.5, 8.0, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(0);

    // Intact destructible barricade supports at 1.45m; shattered barricade drops to 0m
    expect(getSupportFloorY(0, -14.5, 1.45, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(1.45);
    expect(getSupportFloorY(0, -14.5, 1.45, PLAYER_RADIUS, new Set(["barricade-n"]))).toBe(0);
  });

  it("finds valid <= 1.8m auto-mantle targets and rejects stationary, away, or too-tall faces", () => {
    // Stationary returns null
    expect(findMantleTarget(-14.5, 0, -14.9, 0, 0, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Walking north toward 1.45m step-ledge (-14.5, -16.7, z in [-17.8, -15.6]) from ground
    const stepLedge = findMantleTarget(-14.5, 0, -14.9, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(stepLedge?.id).toBe("ledge-nw");

    // Walking south away from step-ledge returns null
    expect(findMantleTarget(-14.5, 0, -14.9, 0, 1, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Already on step-ledge (y = 1.45) walking north onto 2.75m battlement-nw (rise = 1.30 <= 1.8m)
    const battlement = findMantleTarget(-14.5, 1.45, -17.2, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(battlement?.id).toBe("battlement-nw");

    // Directly at 2.75m battlement from ground (rise = 2.75 > 1.8m) is too tall without jumping
    expect(findMantleTarget(-18.5, 0, -17.2, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Mid-jump (y = 1.1m) approaching east 2.75m battlement-e (rise = 1.65 <= 1.8m) succeeds
    const jumpBattlement = findMantleTarget(17.2, 1.1, -11.5, 1, 0, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(jumpBattlement?.id).toBe("battlement-e");

    // Non-mantleable pillar is never a mantle target
    expect(findMantleTarget(-10.5, 0, -6.4, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Broken barricade is ignored
    expect(
      findMantleTarget(0, 0, -13.1, 0, -1, PLAYER_RADIUS, new Set(["barricade-n"])),
    ).toBeNull();
    expect(findMantleTarget(0, 0, -13.1, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN)?.id).toBe(
      "barricade-n",
    );

    // Overlapping the edge footprint (distSq <= 1e-6): moving toward center succeeds, away fails
    expect(findMantleTarget(-14.5, 0, -15.6, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN)?.id).toBe(
      "ledge-nw",
    );
    expect(findMantleTarget(-14.5, 0, -15.6, 0, 1, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // At seam x = 17.8 between ledge-e (x: 15.6..17.8) and battlement-e (x: 17.8..21.8),
    // moving +X targets battlement-e while moving -X targets ledge-e
    expect(findMantleTarget(17.8, 1.1, -8.5, 1, 0, PLAYER_RADIUS, EMPTY_BROKEN)?.id).toBe(
      "battlement-e",
    );
    expect(findMantleTarget(17.8, 1.1, -8.5, -1, 0, PLAYER_RADIUS, EMPTY_BROKEN)?.id).toBe(
      "ledge-e",
    );
  });

  it("detects intact destructible barricades on contact and skips broken or solid obstacles", () => {
    // Contacting north barricade (0, -14.5)
    const northHit = findDestructibleBarricadeHit(0, -13.2, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(northHit?.id).toBe("barricade-n");
    expect(northHit?.cacheReward).toBe("ruby");

    // Contacting east barricade (16.5, 0 -> life-sigil cache)
    const eastHit = findDestructibleBarricadeHit(15.1, 0, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(eastHit?.id).toBe("barricade-e");
    expect(eastHit?.cacheReward).toBe("life-sigil");

    // Already shattered barricade returns null
    expect(
      findDestructibleBarricadeHit(0, -13.2, PLAYER_RADIUS, new Set(["barricade-n"])),
    ).toBeNull();

    // Far away returns null
    expect(findDestructibleBarricadeHit(0, 0, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Solid pillar / battlement are not destructible
    expect(findDestructibleBarricadeHit(-10.5, -6.9, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();
    expect(findDestructibleBarricadeHit(-14.5, -17.7, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();
  });
});

describe("simGeometry collision resolution, gates, point checks, and raycasts", () => {
  it("enforces 3-zone walls, closed gates, and doorway corner shoulders without sideways teleporting", () => {
    const out = { x: 0, z: 0 };

    // Zone 1 closed Iron Siege Gate (gate1Open = false) keeps entities inside z in [18+r, 48-r] and x in ±(14-r)
    resolveCircleArenaAndObstacles(25, 10, 0, PLAYER_RADIUS, out, EMPTY_BROKEN, {
      gate1Open: false,
      gate2Open: false,
    });
    expect(out.x).toBeCloseTo(ZONE_1_HALF_W - PLAYER_RADIUS, 6);
    expect(out.z).toBeCloseTo(ZONE_GATE_1_Z + PLAYER_RADIUS, 6);

    // South viaduct wall clamp
    resolveCircleArenaAndObstacles(0, 60, 0, PLAYER_RADIUS, out, EMPTY_BROKEN, {
      gate1Open: false,
      gate2Open: false,
    });
    expect(out.z).toBeCloseTo(ZONE_1_MAX_Z - PLAYER_RADIUS, 6);

    // Gate 1 open, Gate 2 closed: allows Courtyard up to z = -22 + r, width ±(22 - r)
    resolveCircleArenaAndObstacles(-30, -35, 0, PLAYER_RADIUS, out, EMPTY_BROKEN, {
      gate1Open: true,
      gate2Open: false,
    });
    expect(out.x).toBeCloseTo(-(ZONE_2_HALF_W - PLAYER_RADIUS), 6);
    expect(out.z).toBeCloseTo(ZONE_GATE_2_Z + PLAYER_RADIUS, 6);

    // Both gates open (default): allows Sunken Hell Citadel Boss Pit down to z = -60 + r, width ±(24 - r)
    resolveCircleArenaAndObstacles(40, -70, -1.2, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBeCloseTo(ZONE_3_HALF_W - PLAYER_RADIUS, 6);
    expect(out.z).toBeCloseTo(ZONE_3_MIN_Z + PLAYER_RADIUS, 6);

    // Approaching Zone 1 wall shoulder from Courtyard at x = 18 slides cleanly along z = 18 - r
    resolveCircleArenaAndObstacles(18, 17.8, 0, PLAYER_RADIUS, out, EMPTY_BROKEN, {
      gate1Open: true,
      gate2Open: true,
    });
    expect(out.x).toBeCloseTo(18, 6);
    expect(out.z).toBeCloseTo(ZONE_GATE_1_Z - PLAYER_RADIUS, 6);

    // Walking straight through the Zone 1 doorway within ±(14 - r) passes smoothly into Viaduct
    resolveCircleArenaAndObstacles(10, 18.2, 0, PLAYER_RADIUS, out, EMPTY_BROKEN, {
      gate1Open: true,
      gate2Open: true,
    });
    expect(out.x).toBeCloseTo(10, 6);
    expect(out.z).toBeCloseTo(18.2, 6);

    // Approaching Zone 2 wall shoulder from Zone 3 at x = 23 slides cleanly along z = -22 - r
    resolveCircleArenaAndObstacles(23, -22.2, -0.5, PLAYER_RADIUS, out, EMPTY_BROKEN, {
      gate1Open: true,
      gate2Open: true,
    });
    expect(out.x).toBeCloseTo(23, 6);
    expect(out.z).toBeCloseTo(ZONE_GATE_2_Z - PLAYER_RADIUS, 6);

    // Deep inside Zone 2 outside ±22 clamps x cleanly without snapping z to -22
    resolveCircleArenaAndObstacles(23.2, -5, 0, PLAYER_RADIUS, out, EMPTY_BROKEN, {
      gate1Open: true,
      gate2Open: true,
    });
    expect(out.x).toBeCloseTo(ZONE_2_HALF_W - PLAYER_RADIUS, 6);
    expect(out.z).toBeCloseTo(-5, 6);
  });

  it("resolves circle collision against pillars (outside & inside), sunken citadel spires, height clearance, and broken barricades", () => {
    const out = { x: 0, z: 0 };

    // Outside corner pushout against pillar-nw (-10.5, -8.5, half 1.5 -> [-12, -9] x [-10, -7])
    resolveCircleArenaAndObstacles(-8.7, -8.5, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBeCloseTo(-9 + PLAYER_RADIUS, 6);
    expect(out.z).toBeCloseTo(-8.5, 6);

    // Inside AABB minimum penetration pushout along all 4 faces of pillar-nw [-12, -9] x [-10, -7]
    resolveCircleArenaAndObstacles(-11.8, -8.5, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBeCloseTo(-12 - PLAYER_RADIUS, 6);

    resolveCircleArenaAndObstacles(-9.2, -8.5, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBeCloseTo(-9 + PLAYER_RADIUS, 6);

    resolveCircleArenaAndObstacles(-10.5, -9.8, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.z).toBeCloseTo(-10 - PLAYER_RADIUS, 6);

    resolveCircleArenaAndObstacles(-10.5, -7.2, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.z).toBeCloseTo(-7 + PLAYER_RADIUS, 6);

    // Sunken Zone 3 citadel-pillar-nw (-15.5, -50.5, half 1.6, baseY = -1.2, top = 7.0)
    resolveCircleArenaAndObstacles(-13.6, -50.5, -1.2, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBeCloseTo(-13.9 + PLAYER_RADIUS, 6);

    // Height clearance allows walking across top of 1.45m ledge-nw (-14.5, -16.7) without pushout
    resolveCircleArenaAndObstacles(-14.5, -16.7, 1.45, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBe(-14.5);
    expect(out.z).toBe(-16.7);

    // Broken barricade lets player pass directly through its center at y = 0
    resolveCircleArenaAndObstacles(0, -14.5, 0, PLAYER_RADIUS, out, new Set(["barricade-n"]));
    expect(out.x).toBe(0);
    expect(out.z).toBe(-14.5);
  });

  it("tests pointHitsObstacle with padding, vertical bounds (including sunken baseY), and broken obstacles", () => {
    expect(pointHitsObstacle(-10.5, 2.0, -8.5, 0)).toBe(true);
    expect(pointHitsObstacle(-10.5, -0.2, -8.5, 0)).toBe(false);
    expect(pointHitsObstacle(-10.5, 8.0, -8.5, 0)).toBe(false);
    expect(pointHitsObstacle(-8.8, 1.0, -8.5, 0.25)).toBe(true);
    expect(pointHitsObstacle(0, 1.0, -14.5, 0)).toBe(true);
    expect(pointHitsObstacle(0, 1.0, -14.5, 0, new Set(["barricade-n"]))).toBe(false);

    // Sunken Zone 3 pillar (baseY = -1.2, topY = 7.0) hits at y = -0.8 and misses below -1.2 or above 7.0
    expect(pointHitsObstacle(-15.5, -0.8, -50.5, 0)).toBe(true);
    expect(pointHitsObstacle(-15.5, -1.5, -50.5, 0)).toBe(false);
    expect(pointHitsObstacle(-15.5, 7.2, -50.5, 0)).toBe(false);
  });

  it("raycasts against arena obstacles for LOS occlusion across positive, negative, parallel, sunken, and broken cases", () => {
    // Non-positive maxDist
    expect(raycastObstacleDistance({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 0)).toBe(0);

    // Clear lane down center at eye height (1.75m clears 1.45m barricade-n)
    expect(raycastObstacleDistance({ x: 0, y: 1.75, z: 5 }, { x: 0, y: 0, z: -1 }, 20)).toBe(20);

    // Low ray at y = 1.0 hits intact barricade-n (front face at z = -13.75)
    const hitBarricade = raycastObstacleDistance(
      { x: 0, y: 1.0, z: 0 },
      { x: 0, y: 0, z: -1 },
      30,
      EMPTY_BROKEN,
    );
    expect(hitBarricade).toBeCloseTo(13.75, 5);

    // Same ray passes cleanly when barricade-n is shattered
    const clearBroken = raycastObstacleDistance(
      { x: 0, y: 1.0, z: 0 },
      { x: 0, y: 0, z: -1 },
      20,
      new Set(["barricade-n"]),
    );
    expect(clearBroken).toBe(20);

    // Ray along +X hitting pillar-ne (minX = 9) from origin (0, 2, -8.5)
    expect(raycastObstacleDistance({ x: 0, y: 2, z: -8.5 }, { x: 1, y: 0, z: 0 }, 20)).toBeCloseTo(
      9,
      5,
    );

    // Ray inside sunken boss pit at y = -0.5 hits citadel-pillar-ne (minX = 13.9)
    expect(
      raycastObstacleDistance({ x: 0, y: -0.5, z: -50.5 }, { x: 1, y: 0, z: 0 }, 25),
    ).toBeCloseTo(13.9, 5);

    // Negative X/Y/Z diagonal ray hitting pillar-nw
    const diagLen = Math.hypot(1, 0.2, 1);
    const diagHit = raycastObstacleDistance(
      { x: -6, y: 4, z: -4 },
      { x: -1 / diagLen, y: -0.2 / diagLen, z: -1 / diagLen },
      20,
    );
    expect(diagHit).toBeLessThan(10);
    expect(diagHit).toBeGreaterThan(3);

    // Ray starting inside a pillar returns 0
    expect(raycastObstacleDistance({ x: -10.5, y: 1, z: -8.5 }, { x: 1, y: 0, z: 0 }, 15)).toBe(0);

    // Vertical downward ray onto top of battlement-nw (-14.5, -19.8, height 2.75) from y = 6
    const downHit = raycastObstacleDistance(
      { x: -14.5, y: 6, z: -19.8 },
      { x: 0, y: -1, z: 0 },
      10,
    );
    expect(downHit).toBeCloseTo(3.25, 5);

    // Parallel miss outside Y bounds
    expect(raycastObstacleDistance({ x: -10.5, y: 9, z: 0 }, { x: 0, y: 0, z: -1 }, 20)).toBe(20);
  });

  it("raycasts enemy hit cylinders with headshot detection and vertical/edge cases", () => {
    const enemy = { x: 0, y: 0, z: -10, radius: 0.65, height: 2.0 };

    // Invalid maxDist
    expect(raycastEnemyCylinder({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, enemy, -1)).toBeNull();

    // Torso hit (y = 1.0 < 1.5 headshot threshold)
    const bodyHit = raycastEnemyCylinder({ x: 0, y: 1.0, z: 0 }, { x: 0, y: 0, z: -1 }, enemy, 20);
    expect(bodyHit).not.toBeNull();
    expect(bodyHit?.headshot).toBe(false);
    expect(bodyHit?.dist).toBeCloseTo(10 - (0.65 + 0.14), 5);

    // Headshot hit (y = 1.7 >= 1.5 threshold)
    const headHit = raycastEnemyCylinder({ x: 0, y: 1.7, z: 0 }, { x: 0, y: 0, z: -1 }, enemy, 20);
    expect(headHit).not.toBeNull();
    expect(headHit?.headshot).toBe(true);

    // Miss horizontally, above, beyond maxDist, and behind
    expect(raycastEnemyCylinder({ x: 3, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, enemy, 20)).toBeNull();
    expect(
      raycastEnemyCylinder({ x: 0, y: 2.5, z: 0 }, { x: 0, y: 0, z: -1 }, enemy, 20),
    ).toBeNull();
    expect(raycastEnemyCylinder({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, enemy, 5)).toBeNull();
    expect(raycastEnemyCylinder({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, enemy, 20)).toBeNull();

    // Origin inside enemy cylinder exits through far wall (t1)
    const insideHit = raycastEnemyCylinder(
      { x: 0, y: 1.0, z: -10 },
      { x: 0, y: 0, z: -1 },
      enemy,
      10,
    );
    expect(insideHit?.dist).toBeCloseTo(0.65 + 0.14, 5);
    expect(insideHit?.headshot).toBe(false);

    // Vertical ray cases (a < 1e-8)
    expect(
      raycastEnemyCylinder({ x: 5, y: 5, z: -10 }, { x: 0, y: -1, z: 0 }, enemy, 10),
    ).toBeNull();
    expect(
      raycastEnemyCylinder({ x: 0, y: 1.8, z: -10 }, { x: 0, y: -1, z: 0 }, enemy, 10),
    ).toEqual({ dist: 0, headshot: true });
    expect(
      raycastEnemyCylinder({ x: 0, y: 4.5, z: -10 }, { x: 0, y: -1, z: 0 }, enemy, 10),
    ).toEqual({ dist: 2.5, headshot: true });
    expect(
      raycastEnemyCylinder({ x: 0, y: -1.5, z: -10 }, { x: 0, y: 1, z: 0 }, enemy, 10),
    ).toEqual({ dist: 1.5, headshot: false });
    expect(
      raycastEnemyCylinder({ x: 0, y: 4.5, z: -10 }, { x: 0, y: 1, z: 0 }, enemy, 10),
    ).toBeNull();
  });

  it("ensures every obstacle has unique IDs/positive dimensions and every wave spawn is unobstructed inside its zone", () => {
    const ids = new Set(ARENA_OBSTACLES.map((o) => o.id));
    expect(ids.size).toBe(ARENA_OBSTACLES.length);
    for (const obs of ARENA_OBSTACLES) {
      expect(obs.halfW).toBeGreaterThan(0);
      expect(obs.halfD).toBeGreaterThan(0);
      expect(obs.height).toBeGreaterThan(0);
    }

    const out = { x: 0, z: 0 };
    for (const wave of WAVE_SPAWNS) {
      for (const spawn of wave) {
        const floorY = getBaseFloorY(spawn.z);
        expect(pointHitsObstacle(spawn.x, floorY + 0.5, spawn.z, 1.0)).toBe(false);
        resolveCircleArenaAndObstacles(spawn.x, spawn.z, floorY, 1.0, out, EMPTY_BROKEN);
        expect(out.x).toBeCloseTo(spawn.x, 4);
        expect(out.z).toBeCloseTo(spawn.z, 4);
      }
    }
  });
});
