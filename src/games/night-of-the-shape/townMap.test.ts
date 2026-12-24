import { describe, expect, it } from "vitest";
import { PLAYER_RADIUS, PLAYER_SPAWN, TOWN_HOUSES, TOWN_PROPS, TOWN_WAYPOINTS } from "./config.ts";
import {
  buildTownColliders,
  clampCameraDistance,
  clampCameraSegment,
  findEnvironmentalKillAnchor,
  getWaypointById,
  hasLineOfSight,
  hasPhysicalLineOfClearance,
  isPointInsideEnterableHouse,
  resolveCircleMovement,
  steerAroundObstacles,
  type MapCollider,
} from "./townMap.ts";

describe("townMap", () => {
  const colliders = buildTownColliders();
  const solidHouse = TOWN_HOUSES.find((h) => !h.enterable);
  const openHouse = TOWN_HOUSES.find((h) => h.enterable);

  it("builds static colliders for solid houses and hollow perimeter walls for enterable houses", () => {
    expect(colliders.length).toBeGreaterThan(TOWN_HOUSES.length);
    for (const house of TOWN_HOUSES) {
      if (house.enterable) {
        expect(colliders.some((c) => c.id === `${house.id}-wall-nl` && c.kind === "box")).toBe(
          true,
        );
        expect(colliders.some((c) => c.id === `${house.id}-wall-w` && c.kind === "box")).toBe(true);
      } else {
        expect(colliders.some((c) => c.id === house.id && c.kind === "box" && c.blocksSight)).toBe(
          true,
        );
      }
    }
  });

  it("keeps player spawn, enterable house interiors, and all patrol waypoints clear of solid colliders", () => {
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

    expect(openHouse).toBeDefined();
    if (openHouse) {
      // Center of enterable house and its front/back open doorways are completely unobstructed
      expect(
        resolveCircleMovement(openHouse.x, openHouse.z, PLAYER_RADIUS, colliders).collided,
      ).toBe(false);
      expect(
        resolveCircleMovement(openHouse.x, openHouse.z - openHouse.halfZ, PLAYER_RADIUS, colliders)
          .collided,
      ).toBe(false);
      expect(
        resolveCircleMovement(openHouse.x, openHouse.z + openHouse.halfZ, PLAYER_RADIUS, colliders)
          .collided,
      ).toBe(false);
      expect(isPointInsideEnterableHouse(openHouse.x, openHouse.z)).toBe(true);
      expect(isPointInsideEnterableHouse(0, 0)).toBe(false);
    }
  });

  it("resolves circle overlaps against solid houses, circles, and town bounds", () => {
    expect(solidHouse).toBeDefined();
    if (!solidHouse) return;

    // Inside a solid house footprint gets pushed out cleanly
    const pushed = resolveCircleMovement(solidHouse.x, solidHouse.z, PLAYER_RADIUS, colliders);
    expect(pushed.collided).toBe(true);
    expect(
      Math.abs(pushed.x - solidHouse.x) >= solidHouse.halfX ||
        Math.abs(pushed.z - solidHouse.z) >= solidHouse.halfZ,
    ).toBe(true);

    // Out of bounds gets clamped inside town perimeter
    const clamped = resolveCircleMovement(120, -120, PLAYER_RADIUS, colliders);
    expect(clamped.collided).toBe(true);
    expect(Math.abs(clamped.x)).toBeLessThan(40);
    expect(Math.abs(clamped.z)).toBeLessThan(40);
  });

  it("blocks sight through solid houses while allowing stalking through open house peeking windows", () => {
    // Open Main Street has unobstructed line of sight
    expect(hasLineOfSight(0, -25, 0, 25, colliders)).toBe(true);

    // Looking straight through a solid house is blocked
    expect(solidHouse).toBeDefined();
    if (solidHouse) {
      expect(
        hasLineOfSight(solidHouse.x - 7, solidHouse.z, solidHouse.x + 7, solidHouse.z, colliders),
      ).toBe(false);
    }

    // Looking from front yard straight into an enterable house through its front window succeeds
    expect(openHouse).toBeDefined();
    if (openHouse) {
      const frontSign = Math.cos(openHouse.yaw) >= 0 ? 1 : -1;
      expect(
        hasLineOfSight(
          openHouse.x - 2.2,
          openHouse.z + frontSign * (openHouse.halfZ + 2.5),
          openHouse.x - 2.2,
          openHouse.z,
          colliders,
        ),
      ).toBe(true);
    }
  });

  it("finds sedan-slam and wall-pin environmental kill anchors near cars and house walls", () => {
    const sedan = TOWN_PROPS.find((p) => p.modelId === "retro-sedan");
    expect(sedan).toBeDefined();
    if (sedan) {
      const anchor = findEnvironmentalKillAnchor(sedan.x + 1.4, sedan.z + 1.4, colliders);
      expect(anchor?.kind).toBe("sedan-slam");
    }

    expect(solidHouse).toBeDefined();
    if (solidHouse) {
      const wallAnchor = findEnvironmentalKillAnchor(
        solidHouse.x,
        solidHouse.z - solidHouse.halfZ - 0.8,
        colliders,
      );
      expect(wallAnchor?.kind).toBe("wall-pin");
    }

    // Center of wide Main Street has no environmental kill anchor
    expect(findEnvironmentalKillAnchor(0, 0, colliders)).toBeNull();
  });

  it("clamps third-person camera distance and lateral shoulder offset without clipping close walls", () => {
    const openDist = clampCameraDistance(0, 0, 0, -1, 4.4, colliders);
    expect(openDist).toBeCloseTo(4.4, 2);

    expect(solidHouse).toBeDefined();
    if (!solidHouse) return;
    // Standing 1.2m from a wall pulls the camera in to the true hit distance (< 1.0m), never clips behind the wall
    const clamped = clampCameraDistance(
      solidHouse.x,
      solidHouse.z - solidHouse.halfZ - 1.2,
      0,
      1,
      4.4,
      colliders,
    );
    expect(clamped).toBeLessThan(1.0);
    expect(clamped).toBeGreaterThanOrEqual(0.22);

    // Lateral shoulder segment stops before penetrating an adjacent house wall
    const wallEdgeX = solidHouse.x - solidHouse.halfX;
    const clampedShoulder = clampCameraSegment(
      wallEdgeX - 0.5,
      solidHouse.z,
      wallEdgeX + 0.4,
      solidHouse.z,
      colliders,
    );
    expect(clampedShoulder.x).toBeLessThan(wallEdgeX);
  });

  it("steers around blocking obstacles and falls back safely on invalid waypoint ids", () => {
    expect(solidHouse).toBeDefined();
    if (!solidHouse) return;
    const steered = steerAroundObstacles(
      solidHouse.x,
      solidHouse.z - solidHouse.halfZ - 1.0,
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

  it("prevents third-person camera wall clipping when shoulder clamps near a wall or origin is inside pad", () => {
    expect(solidHouse).toBeDefined();
    if (!solidHouse) return;
    const wallEdgeX = solidHouse.x - solidHouse.halfX;
    // Shoulder clamping leaves >= 0.38m clearance (> CAMERA_WALL_PAD 0.35m)
    const shoulder = clampCameraSegment(
      wallEdgeX - 0.55,
      solidHouse.z,
      wallEdgeX + 0.3,
      solidHouse.z,
      colliders,
    );
    expect(shoulder.x).toBeLessThanOrEqual(wallEdgeX - 0.37);

    // Even if an origin starts inside CAMERA_WALL_PAD (hitT === 0), clampCameraDistance returns min collision dist (0.22)
    const clippedDist = clampCameraDistance(wallEdgeX - 0.2, solidHouse.z, 1, 0, 4.4, colliders);
    expect(clippedDist).toBeCloseTo(0.22, 3);
  });

  it("blocks physical clearance through enterable house walls while allowing open doorways and low furniture", () => {
    expect(openHouse).toBeDefined();
    if (!openHouse) return;
    const frontSign = Math.cos(openHouse.yaw) >= 0 ? 1 : -1;
    // Across the front window wall (x offset -2.2 from center): sight passes, physical clearance is blocked!
    expect(
      hasLineOfSight(
        openHouse.x - 2.2,
        openHouse.z + frontSign * (openHouse.halfZ + 1.2),
        openHouse.x - 2.2,
        openHouse.z,
        colliders,
      ),
    ).toBe(true);
    expect(
      hasPhysicalLineOfClearance(
        openHouse.x - 2.2,
        openHouse.z + frontSign * (openHouse.halfZ + 1.2),
        openHouse.x - 2.2,
        openHouse.z,
        colliders,
      ),
    ).toBe(false);

    // Straight through the open center doorway: physical clearance succeeds!
    expect(
      hasPhysicalLineOfClearance(
        openHouse.x,
        openHouse.z + frontSign * (openHouse.halfZ + 1.2),
        openHouse.x,
        openHouse.z,
        colliders,
      ),
    ).toBe(true);
  });

  it("steers around thin 0.34m enterable house walls and 0.50m fences without overshooting", () => {
    expect(openHouse).toBeDefined();
    if (!openHouse) return;
    // Standing just east of openHouse east wall (0.34m thick), attempting to walk straight west with 1.8m lookAhead
    const eastFaceX = openHouse.x + openHouse.halfX;
    const steeredWall = steerAroundObstacles(eastFaceX + 0.55, openHouse.z, -1, 0, 1.8, colliders);
    expect(Math.abs(steeredWall.z)).toBeGreaterThan(0.25);

    // Standing just west of wooden fence-nw-alley (0.50m thick), attempting to walk straight east with 1.8m lookAhead
    const fence = TOWN_PROPS.find((p) => p.id === "fence-nw-alley");
    expect(fence).toBeDefined();
    if (fence) {
      const steeredFence = steerAroundObstacles(fence.x - 0.85, fence.z, 1, 0, 1.8, colliders);
      expect(Math.abs(steeredFence.z)).toBeGreaterThan(0.25);
    }
  });

  it("reuses scratch output in resolveCircleMovement without allocating", () => {
    const scratch = { x: 0, z: 0, collided: false };
    const result = resolveCircleMovement(0, 0, PLAYER_RADIUS, colliders, 38.8, scratch);
    expect(result).toBe(scratch);
    expect(result.collided).toBe(false);
  });

  it("enforces wall-pin face span >= 1.2m and clamps anchor >= 0.55m inward from wall corners", () => {
    // Thin 0.34m wall face along Z should be rejected when approaching its narrow edge
    const thinJambColliders: readonly MapCollider[] = [
      {
        id: "house-test-wall-nr",
        kind: "box",
        minX: 0,
        maxX: 3.0,
        minZ: 0,
        maxZ: 0.34,
        blocksSight: true,
        blocksCamera: true,
      },
    ];
    // Victim beside the narrow 0.34m west jamb (normalX = -1, Z span = 0.34 < 1.2m) -> null!
    expect(findEnvironmentalKillAnchor(-0.7, 0.17, thinJambColliders)).toBeNull();

    // Victim near the south corner of the wide 3.0m face (x = 0.1, z = -0.8) -> wallX clamped >= 0.55m from corner!
    const anchor = findEnvironmentalKillAnchor(0.1, -0.8, thinJambColliders);
    expect(anchor?.kind).toBe("wall-pin");
    if (anchor?.kind === "wall-pin") {
      expect(anchor.wallX).toBeGreaterThanOrEqual(0.55);
      expect(anchor.wallX).toBeLessThanOrEqual(3.0 - 0.55);
    }
  });
});
