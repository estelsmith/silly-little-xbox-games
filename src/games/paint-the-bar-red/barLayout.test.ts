import { describe, expect, it } from "vitest";
import {
  BAR_COLLIDERS,
  BAR_SURFACES,
  BIKER_BAR_LAYOUT,
  getCeilingHeightAt,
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
  LEVEL_IDS,
  PATRON_ARCHETYPES,
  PATRON_SPAWNS,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
} from "./config.ts";
import { DISCO_LEVEL, PRISON_LEVEL, getLevelDefinition } from "./levels.ts";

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

  it("places player, all patrons, and all world pickups cleanly without collider overlap across ALL 3 levels", () => {
    for (const levelId of LEVEL_IDS) {
      const level = getLevelDefinition(levelId);
      expect(level.patrons.length).toBeGreaterThanOrEqual(22);
      expect(level.weapons.length).toBeGreaterThanOrEqual(20);

      // Player spawn check
      const pSpawn = level.playerSpawn;
      const pFloor = getFloorHeightAt(pSpawn.x, pSpawn.z, pSpawn.y + 0.1, level);
      expect(pFloor, `${levelId} player spawn floor`).toBeCloseTo(pSpawn.y, 2);
      const pRes = resolveMovement(
        pSpawn.x,
        pSpawn.y,
        pSpawn.z,
        PLAYER_RADIUS,
        pSpawn.x,
        pSpawn.z,
        level.colliders,
        false,
        level,
      );
      expect(pRes.hitWall, `${levelId} player spawn collider overlap`).toBe(false);

      // Every patron spawn check
      for (const patron of level.patrons) {
        const arch = PATRON_ARCHETYPES[patron.archetype];
        const floorY = getFloorHeightAt(patron.x, patron.z, patron.y + 0.1, level);
        expect(floorY, `${levelId} floor height for ${patron.id}`).toBeCloseTo(patron.y, 2);

        const res = resolveMovement(
          patron.x,
          patron.y,
          patron.z,
          arch.radius,
          patron.x,
          patron.z,
          level.colliders,
          false,
          level,
        );
        expect(res.hitWall, `${levelId} collider overlap for ${patron.id}`).toBe(false);
      }

      // Every weapon pickup check: never buried inside any solid non-climbable collider
      for (const wp of level.weapons) {
        for (const col of level.colliders) {
          if (!col.blocksMovement) continue;
          const insideX = wp.x > col.minX + 0.02 && wp.x < col.maxX - 0.02;
          const insideZ = wp.z > col.minZ + 0.02 && wp.z < col.maxZ - 0.02;
          const insideY = wp.y >= col.minY + 0.02 && wp.y < col.maxY - 0.02;
          expect(
            insideX && insideZ && insideY,
            `${levelId} pickup ${wp.id} buried inside collider ${col.id}`,
          ).toBe(false);
        }
      }
    }
  });

  it("validates The Disco stairs, VIP Balcony railings, DJ Booth stage, and VIP Office doorway", () => {
    expect(DISCO_LEVEL.patrons).toHaveLength(22);
    expect(DISCO_LEVEL.weapons).toHaveLength(20);

    // Walking up SE stairs along +Z keeps floor height continuous up to 3.2m VIP Balcony
    let y = 0;
    for (let z = -7.2; z <= -2.2; z += 0.4) {
      const nextY = getFloorHeightAt(11.15, z, y, DISCO_LEVEL);
      expect(nextY).toBeGreaterThanOrEqual(y - 0.01);
      y = nextY;
    }
    expect(y).toBeCloseTo(3.2, 2);
    expect(isOnStairs(11.15, -5.0, DISCO_LEVEL)).toBe(true);
    expect(getStairHeightAt(11.15, -5.0, DISCO_LEVEL)).toBeCloseTo(1.6, 2);

    // Stepping off top landing onto East VIP Balcony stays at 3.2m
    expect(getFloorHeightAt(9.6, 0.5, y, DISCO_LEVEL)).toBeCloseTo(3.2, 2);
    expect(getZoneAt(9.6, 3.2, 0.5, DISCO_LEVEL)).toBe("mezzanine");

    // West balcony railing blocks walking off at Y = 3.2, clearable when jumping (Y = 4.0)
    const blocked = resolveMovement(
      9.4,
      3.2,
      0.5,
      PLAYER_RADIUS,
      7.8,
      0.5,
      DISCO_LEVEL.colliders,
      false,
      DISCO_LEVEL,
    );
    expect(blocked.hitWall).toBe(true);
    expect(blocked.x).toBeGreaterThan(8.4);

    const vaulted = resolveMovement(
      9.4,
      4.0,
      0.5,
      PLAYER_RADIUS,
      7.8,
      0.5,
      DISCO_LEVEL.colliders,
      false,
      DISCO_LEVEL,
    );
    expect(vaulted.x).toBeCloseTo(7.8, 2);

    // DJ Booth platform is directly walkable from main floor
    expect(getFloorHeightAt(5.4, 7.8, 0, DISCO_LEVEL)).toBeCloseTo(0.72, 2);
    expect(getZoneAt(5.4, 0.72, 7.8, DISCO_LEVEL)).toBe("stage");

    // North VIP Office double doorway is open at X = 0, Z = 9.0
    const officeEnter = resolveMovement(
      0,
      0,
      8.4,
      PLAYER_RADIUS,
      0,
      9.8,
      DISCO_LEVEL.colliders,
      false,
      DISCO_LEVEL,
    );
    expect(officeEnter.hitWall).toBe(false);
    expect(isInBackroom(officeEnter.x, officeEnter.z, DISCO_LEVEL)).toBe(true);
    expect(getZoneAt(officeEnter.x, 0, officeEnter.z, DISCO_LEVEL)).toBe("backroom");
  });

  it("validates The Prison steel stairs, U-shaped Guard Catwalk, cellblock bars, and Solitary doorway", () => {
    expect(PRISON_LEVEL.patrons).toHaveLength(24);
    expect(PRISON_LEVEL.weapons).toHaveLength(20);

    // Walking up West steel stairs along +Z climbs smoothly to 3.2m Guard Catwalk
    let y = 0;
    for (let z = 1.4; z <= 6.8; z += 0.4) {
      const nextY = getFloorHeightAt(-9.4, z, y, PRISON_LEVEL);
      expect(nextY).toBeGreaterThanOrEqual(y - 0.01);
      y = nextY;
    }
    expect(y).toBeCloseTo(3.2, 2);
    expect(isOnStairs(-9.4, 3.8, PRISON_LEVEL)).toBe(true);
    expect(getStairHeightAt(-9.4, 3.8, PRISON_LEVEL)).toBeCloseTo(1.6, 2);

    // U-shaped Guard Catwalk spans West (-11.5), North (0, 8.7), and East (+11.5) at Y = 3.2
    expect(getFloorHeightAt(-11.5, 0, 3.2, PRISON_LEVEL)).toBeCloseTo(3.2, 2);
    expect(getFloorHeightAt(0, 8.7, 3.2, PRISON_LEVEL)).toBeCloseTo(3.2, 2);
    expect(getFloorHeightAt(11.5, 0, 3.2, PRISON_LEVEL)).toBeCloseTo(3.2, 2);
    expect(getZoneAt(11.5, 3.2, 0, PRISON_LEVEL)).toBe("mezzanine");

    // West cellblock bars block ground-floor movement past X = -11.2, while West catwalk at Y = 3.2 is open
    const blockedGround = resolveMovement(
      -10.5,
      0,
      0,
      PLAYER_RADIUS,
      -12.0,
      0,
      PRISON_LEVEL.colliders,
      false,
      PRISON_LEVEL,
    );
    expect(blockedGround.hitWall).toBe(true);
    expect(blockedGround.x).toBeGreaterThanOrEqual(-11.2 + PLAYER_RADIUS - 0.02);

    const openCatwalk = resolveMovement(
      -11.5,
      3.2,
      2.0,
      PLAYER_RADIUS,
      -11.5,
      -2.0,
      PRISON_LEVEL.colliders,
      false,
      PRISON_LEVEL,
    );
    expect(openCatwalk.hitWall).toBe(false);
    expect(openCatwalk.z).toBeCloseTo(-2.0, 2);

    // Weight room reports "stage" zone; Kitchen/Solitary doorway at X = 2.1, Z = 10.0 is open
    expect(getZoneAt(6.0, 0, -5.0, PRISON_LEVEL)).toBe("stage");
    const kitchenEnter = resolveMovement(
      2.1,
      0,
      9.3,
      PLAYER_RADIUS,
      2.1,
      10.8,
      PRISON_LEVEL.colliders,
      false,
      PRISON_LEVEL,
    );
    expect(kitchenEnter.hitWall).toBe(false);
    expect(isInBackroom(kitchenEnter.x, kitchenEnter.z, PRISON_LEVEL)).toBe(true);
    expect(getZoneAt(kitchenEnter.x, 0, kitchenEnter.z, PRISON_LEVEL)).toBe("backroom");
  });

  it("keeps Disco West Cocktail Bar North & South service aisles wide open for player and bartender", () => {
    // North aisle between bar counter (maxZ = 3.1) and NW pillar (minZ = 4.34)
    const northPass = resolveMovement(
      -10.1,
      0,
      3.72,
      PLAYER_RADIUS,
      -7.2,
      3.72,
      DISCO_LEVEL.colliders,
      false,
      DISCO_LEVEL,
    );
    expect(northPass.hitWall).toBe(false);
    expect(northPass.x).toBeCloseTo(-7.2, 2);

    // South aisle between bar counter (minZ = -3.1) and SW pillar (maxZ = -4.34)
    const southPass = resolveMovement(
      -10.1,
      0,
      -3.72,
      PLAYER_RADIUS,
      -7.2,
      -3.72,
      DISCO_LEVEL.colliders,
      false,
      DISCO_LEVEL,
    );
    expect(southPass.hitWall).toBe(false);
    expect(southPass.x).toBeCloseTo(-7.2, 2);
  });

  it("blocks kind === 'wall' (including Prison solitary bars) in combat LOS while keeping tables open", () => {
    // Prison solitary divider at X = 1.85..2.05, Z = 11.6..15.5 has blocksSight: false, kind: "wall"
    expect(hasLineOfSight(1.2, 1.2, 13.5, 2.8, 1.2, 13.5, PRISON_LEVEL.colliders, false)).toBe(
      true,
    );
    expect(hasLineOfSight(1.2, 1.2, 13.5, 2.8, 1.2, 13.5, PRISON_LEVEL.colliders, true)).toBe(
      false,
    );

    // Tables have blocksSight: false and kind: "table" -> remain open even with includeAllWalls
    expect(hasLineOfSight(-3.6, 1.2, -6.0, -3.6, 1.2, -3.8, BIKER_BAR_LAYOUT.colliders, true)).toBe(
      true,
    );
  });

  it("computes overhead ceiling heights for bar canopy, backrooms, and mezzanine undersides", () => {
    // Beneath Biker Bar hanging canopy (-5.6, -0.5)
    expect(getCeilingHeightAt(-5.6, -0.5, 0.5, BIKER_BAR_LAYOUT)).toBeCloseTo(3.07, 2);
    // Open Biker Bar main hall
    expect(getCeilingHeightAt(0, -5, 0, BIKER_BAR_LAYOUT)).toBeCloseTo(6.4, 2);
    // Biker Bar backroom
    expect(getCeilingHeightAt(0, 11.5, 0, BIKER_BAR_LAYOUT)).toBeCloseTo(3.15, 2);
    // Beneath Prison North Catwalk (0, 8.7) vs up on top of the catwalk (Y = 3.2)
    expect(getCeilingHeightAt(0, 8.7, 0.8, PRISON_LEVEL)).toBeCloseTo(3.05, 2);
    expect(getCeilingHeightAt(0, 8.7, 3.2, PRISON_LEVEL)).toBeCloseTo(7.0, 2);
    // Prison kitchen/solitary backroom
    expect(getCeilingHeightAt(0, 12.5, 0, PRISON_LEVEL)).toBeCloseTo(3.25, 2);
    // Disco VIP office
    expect(getCeilingHeightAt(0, 12.0, 0, DISCO_LEVEL)).toBeCloseTo(3.15, 2);
  });

  it("provides a climbable collider and walkable surface for Prison solitary bench", () => {
    // Bench visual is at X = 5.02 (4.595..5.445), Z = 13.6 (12.5..14.7), height = 0.48
    const blocked = resolveMovement(
      4.1,
      0,
      13.6,
      PLAYER_RADIUS,
      5.0,
      13.6,
      PRISON_LEVEL.colliders,
      false,
      PRISON_LEVEL,
    );
    expect(blocked.hitWall).toBe(true);
    expect(blocked.x).toBeLessThanOrEqual(4.595 - PLAYER_RADIUS + 0.02);

    expect(getFloorHeightAt(5.02, 13.6, 0.3, PRISON_LEVEL)).toBeCloseTo(0.48, 2);
  });
});
