import { describe, expect, it } from "vitest";
import { ARENA_HALF_SIZE, ARENA_OBSTACLES, PLAYER_RADIUS } from "./constants.ts";
import {
  clamp,
  computeStereoPan,
  findDestructibleBarricadeHit,
  findMantleTarget,
  finiteOrZero,
  getLookDirection,
  getSupportFloorY,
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
    const north = getLookDirection(Math.PI, 0);
    expect(north.x).toBeCloseTo(0, 6);
    expect(north.y).toBeCloseTo(0, 6);
    expect(north.z).toBeCloseTo(-1, 6);

    const eastDown = getLookDirection(Math.PI / 2, Math.PI / 4);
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

describe("simGeometry verticality, auto-mantle, and destructible barricades", () => {
  it("resolves support floor elevation across ground, step-ledges, battlements, and broken barricades", () => {
    // Open ground
    expect(getSupportFloorY(0, 0, 0, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(0);

    // On top of 1.45m north-west step-ledge
    expect(getSupportFloorY(-12.5, -17.4, 1.45, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(1.45);
    // Standing on ground next to step-ledge does not teleport up
    expect(getSupportFloorY(-12.5, -17.4, 0, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(0);

    // On top of 2.75m north-west battlement and south battlement
    expect(getSupportFloorY(-12.5, -20.5, 2.75, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(2.75);
    expect(getSupportFloorY(0, 20.8, 2.75, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(2.75);

    // Stepping off battlement onto adjacent 1.45m step-ledge drops floor support to 1.45m
    expect(getSupportFloorY(-12.5, -17.4, 2.75, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(1.45);

    // Non-mantleable pillar does not support standing even above height
    expect(getSupportFloorY(-9.5, -9.5, 8.0, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(0);

    // Intact destructible barricade supports at 1.45m; shattered barricade drops to 0m
    expect(getSupportFloorY(0, -16.8, 1.45, PLAYER_RADIUS, EMPTY_BROKEN)).toBe(1.45);
    expect(getSupportFloorY(0, -16.8, 1.45, PLAYER_RADIUS, new Set(["barricade-n"]))).toBe(0);
  });

  it("finds valid <= 1.8m auto-mantle targets and rejects stationary, away, or too-tall faces", () => {
    // Stationary returns null
    expect(findMantleTarget(-12.5, 0, -15.6, 0, 0, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Walking north toward 1.45m step-ledge from ground
    const stepLedge = findMantleTarget(-12.5, 0, -15.6, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(stepLedge?.id).toBe("ledge-nw");

    // Walking south away from step-ledge returns null
    expect(findMantleTarget(-12.5, 0, -15.6, 0, 1, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Already on step-ledge (y = 1.45) walking north onto 2.75m battlement (rise = 1.30 <= 1.8m)
    const battlement = findMantleTarget(-12.5, 1.45, -17.8, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(battlement?.id).toBe("battlement-nw");

    // Directly at 2.75m battlement from ground (rise = 2.75 > 1.8m) is too tall without jumping
    expect(findMantleTarget(-17.0, 0, -17.8, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Mid-jump (y = 1.1m) approaching south 2.75m battlement (rise = 1.65 <= 1.8m) succeeds
    const jumpBattlement = findMantleTarget(0, 1.1, 18.2, 0, 1, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(jumpBattlement?.id).toBe("battlement-s");

    // Non-mantleable pillar is never a mantle target
    expect(findMantleTarget(-9.5, 0, -7.4, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Broken barricade is ignored
    expect(
      findMantleTarget(0, 0, -15.4, 0, -1, PLAYER_RADIUS, new Set(["barricade-n"])),
    ).toBeNull();
    expect(findMantleTarget(0, 0, -15.4, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN)?.id).toBe(
      "barricade-n",
    );

    // Overlapping the edge footprint (distSq <= 1e-6): moving toward center succeeds, away fails
    expect(findMantleTarget(-12.5, 0, -16.3, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN)?.id).toBe(
      "ledge-nw",
    );
    expect(findMantleTarget(-12.5, 0, -16.3, 0, 1, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // At seam z = 18.8 between ledge-se (z: 16.6..18.8) and battlement-s (z: 18.8..22.8),
    // moving +Z targets battlement-s while moving -Z targets ledge-se
    expect(findMantleTarget(6.2, 1.1, 18.8, 0, 1, PLAYER_RADIUS, EMPTY_BROKEN)?.id).toBe(
      "battlement-s",
    );
    expect(findMantleTarget(6.2, 1.1, 18.8, 0, -1, PLAYER_RADIUS, EMPTY_BROKEN)?.id).toBe(
      "ledge-se",
    );
  });

  it("detects intact destructible barricades on contact and skips broken or solid obstacles", () => {
    // Contacting north barricade
    const northHit = findDestructibleBarricadeHit(0, -15.5, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(northHit?.id).toBe("barricade-n");
    expect(northHit?.cacheReward).toBe("ruby");

    // Contacting east barricade (life-sigil cache)
    const eastHit = findDestructibleBarricadeHit(16.1, 0, PLAYER_RADIUS, EMPTY_BROKEN);
    expect(eastHit?.id).toBe("barricade-e");
    expect(eastHit?.cacheReward).toBe("life-sigil");

    // Already shattered barricade returns null
    expect(
      findDestructibleBarricadeHit(0, -15.5, PLAYER_RADIUS, new Set(["barricade-n"])),
    ).toBeNull();

    // Far away returns null
    expect(findDestructibleBarricadeHit(0, 0, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();

    // Solid pillar / battlement are not destructible
    expect(findDestructibleBarricadeHit(-9.5, -7.9, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();
    expect(findDestructibleBarricadeHit(0, 18.7, PLAYER_RADIUS, EMPTY_BROKEN)).toBeNull();
  });
});

describe("simGeometry collision resolution, point checks, and raycasts", () => {
  it("resolves circle collision against arena bounds, pillars (outside & inside), height clearance, and broken barricades", () => {
    const out = { x: 0, z: 0 };

    // Arena wall clamping
    resolveCircleArenaAndObstacles(40, -40, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBeCloseTo(ARENA_HALF_SIZE - PLAYER_RADIUS, 6);
    expect(out.z).toBeCloseTo(-(ARENA_HALF_SIZE - PLAYER_RADIUS), 6);

    // Outside corner pushout against pillar-nw (-9.5, -9.5, half 1.5 -> [-11, -8])
    resolveCircleArenaAndObstacles(-7.7, -9.5, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBeCloseTo(-8 + PLAYER_RADIUS, 6);
    expect(out.z).toBeCloseTo(-9.5, 6);

    // Inside AABB minimum penetration pushout along all 4 faces of pillar-nw [-11, -8] x [-11, -8]
    resolveCircleArenaAndObstacles(-10.8, -9.5, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBeCloseTo(-11 - PLAYER_RADIUS, 6);

    resolveCircleArenaAndObstacles(-8.2, -9.5, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBeCloseTo(-8 + PLAYER_RADIUS, 6);

    resolveCircleArenaAndObstacles(-9.5, -10.8, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.z).toBeCloseTo(-11 - PLAYER_RADIUS, 6);

    resolveCircleArenaAndObstacles(-9.5, -8.2, 0, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.z).toBeCloseTo(-8 + PLAYER_RADIUS, 6);

    // Height clearance allows walking across top of 1.45m ledge-nw without pushout
    resolveCircleArenaAndObstacles(-12.5, -17.4, 1.45, PLAYER_RADIUS, out, EMPTY_BROKEN);
    expect(out.x).toBe(-12.5);
    expect(out.z).toBe(-17.4);

    // Broken barricade lets player pass directly through its center at y = 0
    resolveCircleArenaAndObstacles(0, -16.8, 0, PLAYER_RADIUS, out, new Set(["barricade-n"]));
    expect(out.x).toBe(0);
    expect(out.z).toBe(-16.8);
  });

  it("tests pointHitsObstacle with padding, vertical bounds, and broken obstacles", () => {
    expect(pointHitsObstacle(-9.5, 2.0, -9.5, 0)).toBe(true);
    expect(pointHitsObstacle(-9.5, -0.2, -9.5, 0)).toBe(false);
    expect(pointHitsObstacle(-9.5, 8.0, -9.5, 0)).toBe(false);
    expect(pointHitsObstacle(-7.8, 1.0, -9.5, 0.25)).toBe(true);
    expect(pointHitsObstacle(0, 1.0, -16.8, 0)).toBe(true);
    expect(pointHitsObstacle(0, 1.0, -16.8, 0, new Set(["barricade-n"]))).toBe(false);
  });

  it("raycasts against arena obstacles for LOS occlusion across positive, negative, parallel, and broken cases", () => {
    // Non-positive maxDist
    expect(raycastObstacleDistance({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 0)).toBe(0);

    // Clear lane down center at eye height (1.75m clears 1.45m barricade-n)
    expect(raycastObstacleDistance({ x: 0, y: 1.75, z: 5 }, { x: 0, y: 0, z: -1 }, 20)).toBe(20);

    // Low ray at y = 1.0 hits intact barricade-n (front face at z = -16.05)
    const hitBarricade = raycastObstacleDistance(
      { x: 0, y: 1.0, z: 0 },
      { x: 0, y: 0, z: -1 },
      30,
      EMPTY_BROKEN,
    );
    expect(hitBarricade).toBeCloseTo(16.05, 5);

    // Same ray passes cleanly when barricade-n is shattered
    const clearBroken = raycastObstacleDistance(
      { x: 0, y: 1.0, z: 0 },
      { x: 0, y: 0, z: -1 },
      20,
      new Set(["barricade-n"]),
    );
    expect(clearBroken).toBe(20);

    // Ray along +X hitting pillar-ne (minX = 8) from origin (0, 2, -9.5)
    expect(raycastObstacleDistance({ x: 0, y: 2, z: -9.5 }, { x: 1, y: 0, z: 0 }, 20)).toBeCloseTo(
      8,
      5,
    );

    // Negative X/Y/Z diagonal ray hitting pillar-nw
    const diagLen = Math.hypot(1, 0.2, 1);
    const diagHit = raycastObstacleDistance(
      { x: -5, y: 4, z: -5 },
      { x: -1 / diagLen, y: -0.2 / diagLen, z: -1 / diagLen },
      20,
    );
    expect(diagHit).toBeLessThan(10);
    expect(diagHit).toBeGreaterThan(3);

    // Ray starting inside a pillar returns 0
    expect(raycastObstacleDistance({ x: -9.5, y: 1, z: -9.5 }, { x: 1, y: 0, z: 0 }, 15)).toBe(0);

    // Vertical downward ray onto top of battlement-s (height 2.75) from y = 6
    const downHit = raycastObstacleDistance({ x: 0, y: 6, z: 20.8 }, { x: 0, y: -1, z: 0 }, 10);
    expect(downHit).toBeCloseTo(3.25, 5);

    // Parallel miss outside Y bounds
    expect(raycastObstacleDistance({ x: -9.5, y: 9, z: 0 }, { x: 0, y: 0, z: -1 }, 20)).toBe(20);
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

  it("ensures every obstacle in ARENA_OBSTACLES has unique IDs and positive dimensions", () => {
    const ids = new Set(ARENA_OBSTACLES.map((o) => o.id));
    expect(ids.size).toBe(ARENA_OBSTACLES.length);
    for (const obs of ARENA_OBSTACLES) {
      expect(obs.halfW).toBeGreaterThan(0);
      expect(obs.halfD).toBeGreaterThan(0);
      expect(obs.height).toBeGreaterThan(0);
    }
  });
});
