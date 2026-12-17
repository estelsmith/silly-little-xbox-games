import { describe, expect, it } from "vitest";
import { PLAYER_RADIUS, PLAYER_SPAWN, TOWN_HOUSES, TOWN_WAYPOINTS } from "./config.ts";
import {
  buildTownColliders,
  clampCameraDistance,
  getWaypointById,
  hasLineOfSight,
  resolveCircleMovement,
  steerAroundObstacles,
} from "./townMap.ts";

describe("townMap", () => {
  const colliders = buildTownColliders();

  it("builds static colliders for every house and solid prop", () => {
    expect(colliders.length).toBeGreaterThan(TOWN_HOUSES.length);
    for (const house of TOWN_HOUSES) {
      expect(colliders.some((c) => c.id === house.id && c.kind === "box" && c.blocksSight)).toBe(
        true,
      );
    }
  });

  it("keeps player spawn and all patrol waypoints clear of solid colliders", () => {
    const spawnCheck = resolveCircleMovement(
      PLAYER_SPAWN.x,
      PLAYER_SPAWN.z,
      PLAYER_RADIUS,
      colliders,
    );
    expect(spawnCheck.collided).toBe(false);

    for (const wp of TOWN_WAYPOINTS) {
      const wpCheck = resolveCircleMovement(wp.x, wp.z, 0.44, colliders);
      expect(wpCheck.collided).toBe(false);
    }
  });

  it("resolves circle overlaps against boxes, circles, and town bounds", () => {
    const house = TOWN_HOUSES[0];
    expect(house).toBeDefined();
    if (!house) return;

    // Inside a house footprint gets pushed out cleanly
    const pushed = resolveCircleMovement(house.x, house.z, PLAYER_RADIUS, colliders);
    expect(pushed.collided).toBe(true);
    expect(
      Math.abs(pushed.x - house.x) >= house.halfX || Math.abs(pushed.z - house.z) >= house.halfZ,
    ).toBe(true);

    // Out of bounds gets clamped inside town perimeter
    const clamped = resolveCircleMovement(120, -120, PLAYER_RADIUS, colliders);
    expect(clamped.collided).toBe(true);
    expect(Math.abs(clamped.x)).toBeLessThan(40);
    expect(Math.abs(clamped.z)).toBeLessThan(40);
  });

  it("detects blocked line-of-sight through houses and privet hedges", () => {
    // Open Main Street has unobstructed line of sight
    expect(hasLineOfSight(0, -25, 0, 25, colliders)).toBe(true);

    // Looking straight through NW colonial house is blocked
    const nwHouse = TOWN_HOUSES[0];
    expect(nwHouse).toBeDefined();
    if (!nwHouse) return;
    expect(hasLineOfSight(nwHouse.x - 7, nwHouse.z, nwHouse.x + 7, nwHouse.z, colliders)).toBe(
      false,
    );
  });

  it("clamps third-person camera distance when backing into a building or perimeter", () => {
    const openDist = clampCameraDistance(0, 0, 0, -1, 4.4, colliders);
    expect(openDist).toBeCloseTo(4.4, 2);

    const house = TOWN_HOUSES[0];
    expect(house).toBeDefined();
    if (!house) return;
    // Standing just south of the NW house facing south, camera backs north (+Z) into the house wall
    const clamped = clampCameraDistance(house.x, house.z - house.halfZ - 1.2, 0, 1, 4.4, colliders);
    expect(clamped).toBeLessThan(4.4);
    expect(clamped).toBeGreaterThanOrEqual(1.15);
  });

  it("steers around blocking obstacles and falls back safely on invalid waypoint ids", () => {
    const house = TOWN_HOUSES[0];
    expect(house).toBeDefined();
    if (!house) return;
    const steered = steerAroundObstacles(
      house.x,
      house.z - house.halfZ - 1.0,
      0,
      1,
      1.8,
      colliders,
    );
    expect(Math.hypot(steered.x, steered.z)).toBeCloseTo(1, 2);
    expect(Math.abs(steered.x)).toBeGreaterThan(0.2);

    const fallback = getWaypointById(9999);
    expect(fallback.id).toBe(0);
  });
});
