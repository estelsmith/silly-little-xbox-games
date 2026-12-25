import { describe, expect, it } from "vitest";
import { VOXEL_SIZE } from "./constants.ts";
import { buildMissionWorld, getMissionDef, MISSIONS } from "./levels.ts";
import { VoxelMaterial } from "./types.ts";
import { VoxelWorld } from "./voxelWorld.ts";

describe("levels", () => {
  it("builds all 3 missions with valid non-softlocking spawns, targets, alarm supports, vehicles, and propane", () => {
    expect(MISSIONS.length).toBe(3);

    for (const mission of MISSIONS) {
      expect(getMissionDef(mission.id).id).toBe(mission.id);
      const world = new VoxelWorld();
      const layout = buildMissionWorld(mission.id, world);

      // Required & optional target counts match MissionDef
      const reqCount = layout.targets.filter((t) => t.required).length;
      const optCount = layout.targets.filter((t) => !t.required).length;
      expect(reqCount).toBe(mission.requiredCount);
      expect(optCount).toBe(mission.optionalCount);

      // Player spawn stands on dry solid ground with 2 voxels of open headroom
      const sp = world.worldToGrid(mission.spawnPos.x, mission.spawnPos.y, mission.spawnPos.z);
      expect(world.getMaterial(sp.gx, 0, sp.gz)).toBe(VoxelMaterial.Ground);
      expect(world.isBlocking(sp.gx, 1, sp.gz)).toBe(false);
      expect(world.isBlocking(sp.gx, 2, sp.gz)).toBe(false);

      // Escape zone sits on dry solid ground with open air
      const ez = world.worldToGrid(
        mission.escapeZonePos.x,
        mission.escapeZonePos.y,
        mission.escapeZonePos.z,
      );
      expect(world.getMaterial(ez.gx, 0, ez.gz)).toBe(VoxelMaterial.Ground);
      expect(world.isBlocking(ez.gx, 1, ez.gz)).toBe(false);

      // Every target sits in open air and every alarm-wired target has a real destructible support voxel
      for (const target of layout.targets) {
        const tg = world.worldToGrid(target.pos.x, target.pos.y + 0.1, target.pos.z);
        expect(world.isBlocking(tg.gx, tg.gy, tg.gz)).toBe(false);
        expect(world.isBlocking(tg.gx, tg.gy - 1, tg.gz)).toBe(true);
        if (target.alarmWired) {
          expect(target.alarmBoxPos).not.toBeNull();
          expect(target.alarmSupportVoxel).not.toBeNull();
          if (target.alarmSupportVoxel) {
            const supMat = world.getMaterial(
              target.alarmSupportVoxel.x,
              target.alarmSupportVoxel.y,
              target.alarmSupportVoxel.z,
            );
            expect(supMat).not.toBe(VoxelMaterial.Air);
            expect(supMat).not.toBe(VoxelMaterial.Ground);
            expect(target.alarmSupportVoxel.y).toBeGreaterThanOrEqual(1);
          }
        }
      }

      // Every vehicle spawns in open air above solid dry ground
      expect(layout.vehicles.length).toBe(2);
      for (const vehicle of layout.vehicles) {
        const vg = world.worldToGrid(vehicle.x, vehicle.y + 0.1, vehicle.z);
        expect(world.getMaterial(vg.gx, 0, vg.gz)).toBe(VoxelMaterial.Ground);
        expect(world.isBlocking(vg.gx, 1, vg.gz)).toBe(false);
        expect(world.isBlocking(vg.gx, 2, vg.gz)).toBe(false);
      }

      // Propane tanks spawn in open air
      expect(layout.propaneTanks.length).toBeGreaterThanOrEqual(4);
      for (const tank of layout.propaneTanks) {
        const pg = world.worldToGrid(tank.x, tank.y + 0.1, tank.z);
        expect(world.isBlocking(pg.gx, pg.gy, pg.gz)).toBe(false);
      }

      expect(layout.staticDecor.length).toBeGreaterThan(5);
      expect(layout.buildingFootprints.length).toBeGreaterThanOrEqual(4);
    }
  });

  it("includes signature architectural landmarks in Marina and Villa Gordon", () => {
    const marinaWorld = new VoxelWorld();
    buildMissionWorld("west-point-marina", marinaWorld);
    // Central canal water + intact south pier bridge + steel bar grille (vertical + crossbars) on boathouse vault
    expect(marinaWorld.getMaterial(35, 0, 20)).toBe(VoxelMaterial.Water);
    expect(marinaWorld.getMaterial(35, 0, 56)).toBe(VoxelMaterial.Ground);
    expect(marinaWorld.getMaterial(46, 2, 19)).toBe(VoxelMaterial.Steel);
    expect(marinaWorld.getMaterial(46, 2, 20)).toBe(VoxelMaterial.Steel);
    expect(marinaWorld.getMaterial(46, 4, 22)).toBe(VoxelMaterial.Steel);

    const villaWorld = new VoxelWorld();
    buildMissionWorld("villa-gordon", villaWorld);
    // Courtyard pool, 2nd floor cantilevered slab, stairs, and red shipping container below balcony
    expect(villaWorld.getMaterial(36, 0, 42)).toBe(VoxelMaterial.Water);
    expect(villaWorld.getMaterial(24, 6, 33)).toBe(VoxelMaterial.Concrete);
    expect(villaWorld.getMaterial(36, 1, 21)).toBe(VoxelMaterial.Wood);
    expect(villaWorld.getMaterial(36, 5, 17)).toBe(VoxelMaterial.Wood);
    expect(villaWorld.getMaterial(20, 4, 38)).toBe(VoxelMaterial.Brick);
    // Stairwell opening directly above staircase so player never hits ceiling
    expect(villaWorld.getMaterial(36, 6, 19)).toBe(VoxelMaterial.Air);
    expect(VOXEL_SIZE).toBe(0.75);
  });
});
