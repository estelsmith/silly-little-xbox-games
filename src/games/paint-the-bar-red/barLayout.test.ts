import { describe, expect, it } from "vitest";
import {
  BAR_COLLIDERS,
  BAR_SURFACES,
  getFloorHeightAt,
  getStairHeightAt,
  getZoneAt,
  hasLineOfSight,
  isInBackroom,
  isOnStairs,
  raycastWallHit,
  resolveMovement,
} from "./barLayout.ts";
import {
  BAR_COUNTER_HEIGHT,
  BAR_MEZZANINE_Y,
  BAR_POOL_TABLE_HEIGHT,
  BAR_STAGE_HEIGHT,
  BAR_STAIRS_END_X,
  BAR_STAIRS_START_X,
  BAR_TABLE_HEIGHT,
  PATRON_ARCHETYPES,
  PATRON_SPAWNS,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
} from "./config.ts";

describe("barLayout", () => {
  it("samples main floor, stage, tables, pool tables, and bar counter heights accurately", () => {
    expect(getFloorHeightAt(0, -7.2, 0)).toBe(0);

    // Band stage is directly walkable from main floor
    expect(getFloorHeightAt(9.0, -5.0, 0)).toBeCloseTo(BAR_STAGE_HEIGHT, 4);

    // Tables, pool tables, and bar counter require jumping above climb tolerance
    expect(getFloorHeightAt(-3.6, -5.0, 0)).toBe(0);
    expect(getFloorHeightAt(-3.6, -5.0, BAR_TABLE_HEIGHT - 0.1)).toBeCloseTo(BAR_TABLE_HEIGHT, 4);

    expect(getFloorHeightAt(-1.6, 2.6, 0)).toBe(0);
    expect(getFloorHeightAt(-1.6, 2.6, BAR_POOL_TABLE_HEIGHT - 0.1)).toBeCloseTo(
      BAR_POOL_TABLE_HEIGHT,
      4,
    );

    expect(getFloorHeightAt(-3.6, -0.5, 0)).toBe(0);
    expect(getFloorHeightAt(-3.6, -0.5, BAR_COUNTER_HEIGHT - 0.1)).toBeCloseTo(
      BAR_COUNTER_HEIGHT,
      4,
    );
  });

  it("computes smooth staircase ramp heights from main floor to North Mezzanine", () => {
    expect(isOnStairs(10.6, 4.4)).toBe(true);
    expect(isOnStairs(8.2, 4.4)).toBe(true);
    expect(isOnStairs(5.8, 4.4)).toBe(true);
    expect(isOnStairs(0.0, 4.4)).toBe(false);

    expect(getStairHeightAt(BAR_STAIRS_START_X)).toBeCloseTo(0, 4);
    expect(getStairHeightAt((BAR_STAIRS_START_X + BAR_STAIRS_END_X) * 0.5)).toBeCloseTo(
      BAR_MEZZANINE_Y * 0.5,
      4,
    );
    expect(getStairHeightAt(BAR_STAIRS_END_X)).toBeCloseTo(BAR_MEZZANINE_Y, 4);

    // Walking up stairs step-by-step keeps floor height continuous
    let y = 0;
    for (let x = 10.6; x >= 5.2; x -= 0.4) {
      const nextY = getFloorHeightAt(x, 4.45, y);
      expect(nextY).toBeGreaterThanOrEqual(y - 0.01);
      y = nextY;
    }
    expect(y).toBeCloseTo(BAR_MEZZANINE_Y, 2);

    // Stepping off top landing onto North Mezzanine stays at 3.2m
    expect(getFloorHeightAt(5.4, 6.2, y)).toBeCloseTo(BAR_MEZZANINE_Y, 4);
  });

  it("separates mezzanine deck height from main floor underneath", () => {
    // North mezzanine (Z = 7.0)
    expect(getFloorHeightAt(0, 7.0, 0)).toBe(0);
    expect(getFloorHeightAt(0, 7.0, 2.5)).toBeCloseTo(BAR_MEZZANINE_Y, 4);

    // West mezzanine (X = -10.4, Z = 0)
    expect(getFloorHeightAt(-10.4, 0, 0)).toBe(0);
    expect(getFloorHeightAt(-10.4, 0, 3.2)).toBeCloseTo(BAR_MEZZANINE_Y, 4);

    // Upstairs mezzanine table jumpable from mezzanine, not main floor
    expect(getFloorHeightAt(-0.5, 7.2, 3.2)).toBeCloseTo(BAR_MEZZANINE_Y, 4);
    expect(getFloorHeightAt(-0.5, 7.2, BAR_MEZZANINE_Y + BAR_TABLE_HEIGHT - 0.1)).toBeCloseTo(
      BAR_MEZZANINE_Y + BAR_TABLE_HEIGHT,
      4,
    );
  });

  it("blocks mezzanine railings when walking, allows vaulting when jumping, and ignores them on main floor", () => {
    // On mezzanine at y = 3.2, trying to walk South across North railing (Z = 5.2) is blocked
    const blocked = resolveMovement(0, BAR_MEZZANINE_Y, 6.0, PLAYER_RADIUS, 0, 4.8);
    expect(blocked.hitWall).toBe(true);
    expect(blocked.z).toBeGreaterThan(5.2);

    // Jumping high enough (y = 4.0) clears the railing to dive into the main hall
    const vaulted = resolveMovement(0, 4.0, 6.0, PLAYER_RADIUS, 0, 4.8);
    expect(vaulted.z).toBeCloseTo(4.8, 2);

    // Walking underneath the mezzanine railing on main floor (y = 0) is completely unobstructed
    const underneath = resolveMovement(2.0, 0, 6.0, PLAYER_RADIUS, 2.0, 4.8);
    expect(underneath.hitWall).toBe(false);
    expect(underneath.z).toBeCloseTo(4.8, 4);

    // Stair top opening (X = 5.5, Z = 5.2) is open for walking onto mezzanine
    const stairExit = resolveMovement(5.5, BAR_MEZZANINE_Y, 4.6, PLAYER_RADIUS, 5.5, 5.8);
    expect(stairExit.hitWall).toBe(false);
    expect(stairExit.z).toBeCloseTo(5.8, 4);
  });

  it("allows passage through the Backroom double doorway while blocking outer walls and North partition", () => {
    // Open doorway center (X = 0, Z = 8.4 -> 9.8)
    const throughDoor = resolveMovement(0, 0, 8.4, PLAYER_RADIUS, 0, 9.8);
    expect(throughDoor.hitWall).toBe(false);
    expect(throughDoor.z).toBeCloseTo(9.8, 4);
    expect(isInBackroom(throughDoor.x, throughDoor.z)).toBe(true);

    // Solid North partition East of doorway (X = 4.0, Z = 8.4 -> 9.5)
    const hitPartition = resolveMovement(4.0, 0, 8.4, PLAYER_RADIUS, 4.0, 9.5);
    expect(hitPartition.hitWall).toBe(true);
    expect(hitPartition.z).toBeLessThan(9.0);

    // Outer West & South walls clamp interior bounds
    const hitWest = resolveMovement(-11.0, 0, 0, PLAYER_RADIUS, -13.0, 0);
    expect(hitWest.hitWall).toBe(true);
    expect(hitWest.x).toBeGreaterThanOrEqual(-12.0 + PLAYER_RADIUS - 0.01);

    const hitSouth = resolveMovement(0, 0, -8.0, PLAYER_RADIUS, 0, -10.0);
    expect(hitSouth.hitWall).toBe(true);
    expect(hitSouth.z).toBeGreaterThanOrEqual(-9.0 + PLAYER_RADIUS - 0.01);

    // Backroom North wall clamps at Z <= 15.0 - radius
    const hitBackNorth = resolveMovement(0, 0, 14.0, PLAYER_RADIUS, 0, 16.0);
    expect(hitBackNorth.hitWall).toBe(true);
    expect(hitBackNorth.z).toBeLessThanOrEqual(15.0 - PLAYER_RADIUS + 0.01);
  });

  it("keeps the Island Bar hollow interior accessible via the North-West service gap", () => {
    // Walking behind bar at (-5.6, -0.5) has no collision
    const behindBar = resolveMovement(-5.6, 0, -0.5, PLAYER_RADIUS, -5.6, 0.2);
    expect(behindBar.hitWall).toBe(false);

    // Exiting via North-West service gap (X = -6.6, Z = 1.0 -> 2.6) is unobstructed
    const serviceGap = resolveMovement(-6.6, 0, 1.0, PLAYER_RADIUS, -6.6, 2.6);
    expect(serviceGap.hitWall).toBe(false);

    // Walking straight through the East front bar counter at y = 0 is blocked
    const frontCounter = resolveMovement(-2.6, 0, -0.5, PLAYER_RADIUS, -3.6, -0.5);
    expect(frontCounter.hitWall).toBe(true);
    expect(frontCounter.x).toBeGreaterThan(-3.2);
  });

  it("reports accurate zones, wall raycasts, and line-of-sight queries", () => {
    expect(getZoneAt(0, 0, -5)).toBe("main-hall");
    expect(getZoneAt(9.0, 0.55, -5.0)).toBe("stage");
    expect(getZoneAt(0, 3.2, 7.0)).toBe("mezzanine");
    expect(getZoneAt(0, 0, 11.0)).toBe("backroom");

    // Raycast East from near East wall hits wall-east with normal (-1, 0, 0)
    const eastHit = raycastWallHit(10.0, 1.4, 0, 1, 0, 0, 5.0);
    expect(eastHit.hit).toBe(true);
    expect(eastHit.colliderId).toBe("wall-east");
    expect(eastHit.x).toBeCloseTo(12.0, 2);
    expect(eastHit.normalX).toBe(-1);

    // Line of sight passes through the open Backroom doorway but is blocked by the partition wall
    expect(hasLineOfSight(0, 1.4, 6.0, 0, 1.4, 12.0)).toBe(true);
    expect(hasLineOfSight(4.0, 1.4, 6.0, 4.0, 1.4, 12.0)).toBe(false);

    // Degenerate zero-length ray safely returns no hit
    expect(raycastWallHit(0, 1, 0, 0, 0, 0, 5).hit).toBe(false);
    expect(BAR_COLLIDERS.length).toBeGreaterThan(20);
    expect(BAR_SURFACES.length).toBeGreaterThan(10);
  });

  it("places player spawn and all 22 patron spawns cleanly outside colliders at valid floor heights", () => {
    expect(PATRON_SPAWNS).toHaveLength(22);

    const playerRes = resolveMovement(
      PLAYER_SPAWN.x,
      PLAYER_SPAWN.y,
      PLAYER_SPAWN.z,
      PLAYER_RADIUS,
      PLAYER_SPAWN.x,
      PLAYER_SPAWN.z,
    );
    expect(playerRes.hitWall).toBe(false);

    for (const spawn of PATRON_SPAWNS) {
      const arch = PATRON_ARCHETYPES[spawn.archetype];
      const floorY = getFloorHeightAt(spawn.x, spawn.z, spawn.y + 0.1);
      expect(floorY, `floor height for ${spawn.id}`).toBeCloseTo(spawn.y, 2);

      const res = resolveMovement(spawn.x, spawn.y, spawn.z, arch.radius, spawn.x, spawn.z);
      expect(res.hitWall, `collider overlap for ${spawn.id}`).toBe(false);
    }
  });
});
