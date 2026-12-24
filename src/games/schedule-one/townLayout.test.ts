import { describe, expect, it } from "vitest";
import { PLAYER_RADIUS, WORLD_PLAYABLE_LIMIT } from "./constants.ts";
import {
  ATM_KIOSK_SPOT,
  CUSTOMER_SPOTS,
  DEAD_DROP_SPOTS,
  GROW_POT_PLACEMENTS,
  MIXING_STATIONS,
  MOTEL_BED_SPOT,
  PACKAGING_STATIONS,
  PLAYER_START_POSE,
  POLICE_CRUISER_WAYPOINTS,
  POLICE_FOOT_PATROL_EAST,
  POLICE_FOOT_PATROL_WEST,
  SHOP_COUNTER_SPOT,
  SWEATSHOP_DOOR_SPOT,
  getAllColliders,
  getCustomerSpotById,
  getZoneNameAt,
  hasLineOfSight,
  isIndoorsAt,
  resolvePlayerCollision,
} from "./townLayout.ts";

function isCollisionFree(
  x: number,
  z: number,
  radius: number,
  sweatshopUnlocked: boolean,
): boolean {
  const resolved = resolvePlayerCollision(x, z, radius, sweatshopUnlocked);
  return Math.hypot(resolved.x - x, resolved.z - z) < 0.001;
}

describe("townLayout", () => {
  it("spawns player inside Motel Room #1 collision-free and marks interior zones indoors", () => {
    expect(isCollisionFree(PLAYER_START_POSE.x, PLAYER_START_POSE.z, PLAYER_RADIUS, false)).toBe(
      true,
    );
    expect(getZoneNameAt(PLAYER_START_POSE.x, PLAYER_START_POSE.z)).toBe("MOTEL ROOM #1");
    expect(isIndoorsAt(PLAYER_START_POSE.x, PLAYER_START_POSE.z)).toBe(true);
    expect(isIndoorsAt(0, 0)).toBe(false);
    expect(getZoneNameAt(-50, -50)).toBe("NORTHTOWN STREETS");
  });

  it("allows walking cleanly through Motel Room #1 East doorway and Sweatshop doorway when unlocked", () => {
    // Motel East doorway at x = -28..-27.5, z = -4.0
    expect(isCollisionFree(-27.8, -4.0, PLAYER_RADIUS, false)).toBe(true);
    expect(isCollisionFree(-29.0, -4.0, PLAYER_RADIUS, false)).toBe(true);
    expect(isCollisionFree(-26.5, -4.0, PLAYER_RADIUS, false)).toBe(true);

    // Motel solid wall blocks player
    const pushedMotel = resolvePlayerCollision(-27.8, -8.0, PLAYER_RADIUS, false);
    expect(Math.hypot(pushedMotel.x - -27.8, pushedMotel.z - -8.0)).toBeGreaterThan(0.1);

    // Sweatshop West doorway at x = 24.25, z = 20.0: blocked when locked, passable when unlocked
    expect(isCollisionFree(24.25, 20.0, PLAYER_RADIUS, false)).toBe(false);
    expect(isCollisionFree(24.25, 20.0, PLAYER_RADIUS, true)).toBe(true);
    expect(getZoneNameAt(32, 20)).toBe("THE SWEATSHOP");
    expect(isIndoorsAt(32, 20)).toBe(true);
  });

  it("keeps every customer spot, dead drop, patrol waypoint, and station approach collision-free", () => {
    for (const spot of CUSTOMER_SPOTS) {
      expect(
        isCollisionFree(spot.x, spot.z, PLAYER_RADIUS, true),
        `Customer spot ${spot.id} collided`,
      ).toBe(true);
      expect(getCustomerSpotById(spot.id).id).toBe(spot.id);
    }

    // Fallback check for unknown spot id
    expect(getCustomerSpotById("nonexistent").id).toBe(CUSTOMER_SPOTS[0]?.id);

    for (const drop of DEAD_DROP_SPOTS) {
      expect(
        isCollisionFree(drop.x, drop.z, PLAYER_RADIUS, true),
        `Dead drop ${drop.id} collided`,
      ).toBe(true);
    }

    for (const wp of [
      ...POLICE_FOOT_PATROL_WEST,
      ...POLICE_FOOT_PATROL_EAST,
      ...POLICE_CRUISER_WAYPOINTS,
    ]) {
      expect(
        isCollisionFree(wp.x, wp.z, PLAYER_RADIUS, false),
        `Waypoint (${String(wp.x)},${String(wp.z)}) collided`,
      ).toBe(true);
    }

    // All interior grow pots, stations, bed, and exterior counter/ATM approaches must be clear
    for (const pot of GROW_POT_PLACEMENTS) {
      expect(isCollisionFree(pot.x, pot.z, PLAYER_RADIUS, true), `Pot ${pot.id} collided`).toBe(
        true,
      );
    }
    for (const station of [...MIXING_STATIONS, ...PACKAGING_STATIONS]) {
      expect(
        isCollisionFree(station.x, station.z, PLAYER_RADIUS, true),
        `Station ${station.id} collided`,
      ).toBe(true);
    }
    expect(isCollisionFree(MOTEL_BED_SPOT.x, MOTEL_BED_SPOT.z, PLAYER_RADIUS, false)).toBe(true);
    expect(isCollisionFree(SHOP_COUNTER_SPOT.x, SHOP_COUNTER_SPOT.z, PLAYER_RADIUS, false)).toBe(
      true,
    );
    // Standing in front of ATM and Sweatshop door
    expect(isCollisionFree(ATM_KIOSK_SPOT.x, ATM_KIOSK_SPOT.z - 1.2, PLAYER_RADIUS, false)).toBe(
      true,
    );
    expect(
      isCollisionFree(SWEATSHOP_DOOR_SPOT.x - 1.0, SWEATSHOP_DOOR_SPOT.z, PLAYER_RADIUS, false),
    ).toBe(true);
  });

  it("clamps coordinates within world bounds and pushes out points strictly inside colliders", () => {
    const clamped = resolvePlayerCollision(200, -200, PLAYER_RADIUS, false);
    expect(clamped.x).toBe(WORLD_PLAYABLE_LIMIT);
    expect(clamped.z).toBe(-WORLD_PLAYABLE_LIMIT);

    // Center of Taco Ticklers building (x in [-10, 12], z in [22, 36])
    const pushed = resolvePlayerCollision(1, 29, PLAYER_RADIUS, false);
    expect(isCollisionFree(pushed.x, pushed.z, PLAYER_RADIUS, false)).toBe(true);
  });

  it("computes 2D line of sight blocked by buildings, locked door, and stealth dumpsters", () => {
    // Open road segment
    expect(hasLineOfSight(-20, -10, -20, 14, false)).toBe(true);

    // Through Taco Ticklers building
    expect(hasLineOfSight(0, 18, 0, 40, false)).toBe(false);

    // Behind Motel stealth dumpster (-27.3..-25.7, -17..-15)
    expect(hasLineOfSight(-20, -16, -28.5, -16, false)).toBe(false);

    // Through Sweatshop doorway: blocked when locked, clear when unlocked
    expect(hasLineOfSight(20, 20, 30, 20, false)).toBe(false);
    expect(hasLineOfSight(20, 20, 30, 20, true)).toBe(true);

    expect(getAllColliders(false).length).toBe(getAllColliders(true).length + 1);
  });
});
