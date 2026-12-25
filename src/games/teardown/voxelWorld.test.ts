import { describe, expect, it } from "vitest";
import {
  CHUNK_COUNT,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  GRID_X,
  GRID_Z,
  VOXEL_SIZE,
} from "./constants.ts";
import { VoxelMaterial } from "./types.ts";
import {
  getChunkCoords,
  getChunkIndex,
  getMaterialHardness,
  getPaletteRgb,
  PaletteId,
  VoxelWorld,
} from "./voxelWorld.ts";

describe("VoxelWorld", () => {
  it("converts between world and grid coordinates and checks bounds", () => {
    const world = new VoxelWorld();
    expect(world.isInBounds(0, 0, 0)).toBe(true);
    expect(world.isInBounds(GRID_X - 1, 19, GRID_Z - 1)).toBe(true);
    expect(world.isInBounds(-1, 0, 0)).toBe(false);
    expect(world.isInBounds(0, 20, 0)).toBe(false);

    const center = world.gridToWorldCenter(10, 2, 15);
    expect(center.x).toBeCloseTo(10.5 * VOXEL_SIZE);
    expect(center.y).toBeCloseTo(2.5 * VOXEL_SIZE);
    expect(center.z).toBeCloseTo(15.5 * VOXEL_SIZE);

    expect(world.worldToGrid(center.x, center.y, center.z)).toEqual({ gx: 10, gy: 2, gz: 15 });
    expect(world.getMaterial(-1, 0, 0)).toBe(VoxelMaterial.Air);
    expect(world.getPaletteId(-1, 0, 0)).toBe(0);
    expect(getPaletteRgb(999)).toEqual([0.6, 0.6, 0.6]);
  });

  it("maps chunk indices and marks neighbor chunks dirty across chunk seams", () => {
    const world = new VoxelWorld();
    world.consumeDirtyChunks(); // clear any initial flags
    expect(world.hasDirtyChunks()).toBe(false);

    // Edit voxel at seam gx = CHUNK_SIZE_X (first voxel of chunkX=1), gz = CHUNK_SIZE_Z
    expect(
      world.setVoxel(CHUNK_SIZE_X, 2, CHUNK_SIZE_Z, VoxelMaterial.Brick, PaletteId.BrickTerracotta),
    ).toBe(true);
    // Setting identical voxel returns false
    expect(
      world.setVoxel(CHUNK_SIZE_X, 2, CHUNK_SIZE_Z, VoxelMaterial.Brick, PaletteId.BrickTerracotta),
    ).toBe(false);
    // Out of bounds returns false
    expect(world.setVoxel(-1, 2, 2, VoxelMaterial.Brick, 0)).toBe(false);

    const dirty = world.consumeDirtyChunks();
    expect(dirty).toContain(getChunkIndex(1, 1));
    expect(dirty).toContain(getChunkIndex(0, 1));
    expect(dirty).toContain(getChunkIndex(1, 0));

    // Also test far-edge seam (CHUNK_SIZE_X - 1)
    world.setVoxel(CHUNK_SIZE_X - 1, 2, CHUNK_SIZE_Z - 1, VoxelMaterial.Wood, PaletteId.TimberWarm);
    const dirty2 = world.consumeDirtyChunks();
    expect(dirty2).toContain(getChunkIndex(0, 0));
    expect(dirty2).toContain(getChunkIndex(1, 0));
    expect(dirty2).toContain(getChunkIndex(0, 1));

    const coords = getChunkCoords(getChunkIndex(3, 4));
    expect(coords).toEqual({ chunkX: 3, chunkZ: 4 });
  });

  it("supports fillBox, hollowBox, dirty chunk budgets, and blocking checks", () => {
    const world = new VoxelWorld();
    world.fillBox(0, 0, 0, GRID_X - 1, 0, GRID_Z - 1, VoxelMaterial.Ground, PaletteId.AsphaltDark);
    world.hollowBox(10, 1, 10, 16, 5, 16, VoxelMaterial.Brick, PaletteId.BrickTerracotta, {
      roof: true,
      floor: true,
      roofMat: VoxelMaterial.Steel,
      roofPalette: PaletteId.SteelDark,
      floorMat: VoxelMaterial.Concrete,
      floorPalette: PaletteId.ConcreteGrey,
    });

    // Interior is hollow air
    expect(world.getMaterial(13, 3, 13)).toBe(VoxelMaterial.Air);
    // Floor, wall, roof match options
    expect(world.getMaterial(13, 1, 13)).toBe(VoxelMaterial.Concrete);
    expect(world.getMaterial(10, 3, 13)).toBe(VoxelMaterial.Brick);
    expect(world.getMaterial(13, 5, 13)).toBe(VoxelMaterial.Steel);

    // Blocking checks: water & air are non-blocking; below y=0 and outside XZ are blocking
    world.setVoxel(20, 0, 20, VoxelMaterial.Water, PaletteId.WaterDeep);
    expect(world.isBlocking(20, 0, 20)).toBe(false);
    expect(world.isBlocking(13, 3, 13)).toBe(false);
    expect(world.isBlocking(10, 3, 13)).toBe(true);
    expect(world.isBlocking(10, -1, 10)).toBe(true);
    expect(world.isBlocking(10, 25, 10)).toBe(false);
    expect(world.isBlocking(-2, 2, 10)).toBe(true);

    world.markAllChunksDirty();
    expect(world.hasDirtyChunks()).toBe(true);
    const batch = world.consumeDirtyChunks(6);
    expect(batch.length).toBe(6);
    const rest = world.consumeDirtyChunks();
    expect(rest.length).toBe(CHUNK_COUNT - 6);
  });

  it("carves spheres respecting material hardness and protects bedrock ground (gy=0)", () => {
    const world = new VoxelWorld();
    world.fillBox(10, 0, 10, 20, 0, 20, VoxelMaterial.Ground, PaletteId.AsphaltDark);
    world.fillBox(12, 1, 12, 16, 4, 16, VoxelMaterial.Brick, PaletteId.BrickTerracotta);
    world.setVoxel(14, 2, 14, VoxelMaterial.Steel, PaletteId.SteelDark);

    const center = world.gridToWorldCenter(14, 2, 14);
    // Hardness 3 carves brick but leaves steel & gy=0 ground intact
    const res1 = world.carveSphere(center, 1.4, 3);
    expect(res1.brokenCount).toBeGreaterThan(0);
    expect(res1.dominantMaterial).toBe(VoxelMaterial.Brick);
    expect(res1.dominantRgb).toEqual(getPaletteRgb(PaletteId.BrickTerracotta));
    expect(res1.brokenPositions.length).toBeGreaterThan(0);
    expect(world.getMaterial(14, 2, 14)).toBe(VoxelMaterial.Steel);
    expect(world.getMaterial(14, 0, 14)).toBe(VoxelMaterial.Ground);

    // Hardness 5 melts the remaining steel voxel
    const res2 = world.carveSphere(center, 0.8, 5);
    expect(res2.brokenCount).toBe(1);
    expect(res2.dominantMaterial).toBe(VoxelMaterial.Steel);
    expect(world.getMaterial(14, 2, 14)).toBe(VoxelMaterial.Air);

    // Verify all hardness tiers
    expect(getMaterialHardness(VoxelMaterial.Air)).toBe(0);
    expect(getMaterialHardness(VoxelMaterial.Glass)).toBe(1);
    expect(getMaterialHardness(VoxelMaterial.Foliage)).toBe(1);
    expect(getMaterialHardness(VoxelMaterial.Wood)).toBe(2);
    expect(getMaterialHardness(VoxelMaterial.Brick)).toBe(3);
    expect(getMaterialHardness(VoxelMaterial.Trim)).toBe(3);
    expect(getMaterialHardness(VoxelMaterial.Concrete)).toBe(4);
    expect(getMaterialHardness(VoxelMaterial.Steel)).toBe(5);
    expect(getMaterialHardness(VoxelMaterial.Ground)).toBe(99);
    expect(getMaterialHardness(VoxelMaterial.Water)).toBe(99);
  });

  it("performs accurate 3D DDA raycasts including water filtering and outside-bounds entry", () => {
    const world = new VoxelWorld();
    world.fillBox(10, 1, 10, 10, 5, 14, VoxelMaterial.Brick, PaletteId.BrickTerracotta);
    world.setVoxel(8, 2, 12, VoxelMaterial.Water, PaletteId.WaterDeep);

    // Zero direction returns no hit
    expect(world.raycast({ x: 5, y: 2, z: 9 }, { x: 0, y: 0, z: 0 }, 10).hit).toBe(false);

    // Ray along +X passes through water when ignoreWater = true and hits brick at gx=10
    const start = world.gridToWorldCenter(5, 2, 12);
    const hitBrick = world.raycast(start, { x: 1, y: 0, z: 0 }, 15, true);
    expect(hitBrick.hit).toBe(true);
    expect(hitBrick.gx).toBe(10);
    expect(hitBrick.gy).toBe(2);
    expect(hitBrick.gz).toBe(12);
    expect(hitBrick.material).toBe(VoxelMaterial.Brick);
    expect(hitBrick.normal).toEqual({ x: -1, y: 0, z: 0 });

    // With ignoreWater = false, hits water voxel at gx=8
    const hitWater = world.raycast(start, { x: 1, y: 0, z: 0 }, 15, false);
    expect(hitWater.hit).toBe(true);
    expect(hitWater.gx).toBe(8);
    expect(hitWater.material).toBe(VoxelMaterial.Water);

    // Ray starting outside world enters grid and hits wall
    const outsideOrigin = { x: -2, y: start.y, z: start.z };
    const hitFromOutside = world.raycast(outsideOrigin, { x: 1, y: 0, z: 0 }, 20, true);
    expect(hitFromOutside.hit).toBe(true);
    expect(hitFromOutside.gx).toBe(10);

    // Ray missing AABB completely
    const miss = world.raycast({ x: -5, y: 50, z: -5 }, { x: 0, y: 1, z: 0 }, 20);
    expect(miss.hit).toBe(false);

    // Rays entering from outside along Y and Z axes, plus parallel-outside misses
    const hitFromAbove = world.raycast(
      { x: 10.5 * VOXEL_SIZE, y: 20, z: 12.5 * VOXEL_SIZE },
      { x: 0, y: -1, z: 0 },
      25,
    );
    expect(hitFromAbove.hit).toBe(true);
    expect(hitFromAbove.gy).toBe(5);
    expect(hitFromAbove.normal).toEqual({ x: 0, y: 1, z: 0 });

    const hitFromSouth = world.raycast(
      { x: 10.5 * VOXEL_SIZE, y: 2.5 * VOXEL_SIZE, z: -2 },
      { x: 0, y: 0, z: 1 },
      20,
    );
    expect(hitFromSouth.hit).toBe(true);
    expect(hitFromSouth.gz).toBe(10);
    expect(hitFromSouth.normal).toEqual({ x: 0, y: 0, z: -1 });

    expect(world.raycast({ x: 5, y: -5, z: 5 }, { x: 1, y: 0, z: 0 }, 20).hit).toBe(false);
    expect(world.raycast({ x: 5, y: 5, z: -5 }, { x: 1, y: 0, z: 0 }, 20).hit).toBe(false);
  });

  it("guards carveSphere and raycast against NaN, Infinity, negative, and oversized inputs", () => {
    const world = new VoxelWorld();
    world.fillBox(12, 1, 12, 16, 4, 16, VoxelMaterial.Brick, PaletteId.BrickTerracotta);
    world.setVoxel(65, 2, 65, VoxelMaterial.Brick, PaletteId.BrickTerracotta);

    const center = world.gridToWorldCenter(14, 2, 14);
    expect(world.carveSphere(center, Number.NaN, 5).brokenCount).toBe(0);
    expect(world.carveSphere(center, -1, 5).brokenCount).toBe(0);
    expect(world.carveSphere(center, 0, 5).brokenCount).toBe(0);
    expect(world.carveSphere(center, Number.POSITIVE_INFINITY, 5).brokenCount).toBe(0);
    expect(world.carveSphere({ x: Number.NaN, y: center.y, z: center.z }, 2, 5).brokenCount).toBe(
      0,
    );
    expect(world.carveSphere(center, 2, Number.NaN).brokenCount).toBe(0);
    expect(world.carveSphere(center, 2, 0).brokenCount).toBe(0);
    expect(world.getMaterial(14, 2, 14)).toBe(VoxelMaterial.Brick);

    // Oversized finite radius is capped at 24m so distant voxels remain intact
    const capped = world.carveSphere(center, 100, 5);
    expect(capped.brokenCount).toBeGreaterThan(0);
    expect(world.getMaterial(65, 2, 65)).toBe(VoxelMaterial.Brick);

    // Non-finite raycast inputs safely return NO_HIT
    expect(world.raycast({ x: Number.NaN, y: 2, z: 2 }, { x: 1, y: 0, z: 0 }, 10).hit).toBe(false);
    expect(
      world.raycast({ x: 2, y: 2, z: 2 }, { x: Number.POSITIVE_INFINITY, y: 0, z: 0 }, 10).hit,
    ).toBe(false);
    expect(world.raycast({ x: 2, y: 2, z: 2 }, { x: 1, y: 0, z: 0 }, Number.NaN).hit).toBe(false);
    expect(
      world.raycast({ x: 2, y: 2, z: 2 }, { x: 1, y: 0, z: 0 }, Number.POSITIVE_INFINITY).hit,
    ).toBe(false);
  });

  it("queries column top surface and cleanly clones/restores snapshots", () => {
    const world = new VoxelWorld();
    world.setVoxel(12, 0, 12, VoxelMaterial.Ground, PaletteId.AsphaltDark);
    world.setVoxel(12, 4, 12, VoxelMaterial.Wood, PaletteId.TimberWarm);

    expect(world.getColumnTopSurface(12, 12)).toEqual({
      material: VoxelMaterial.Wood,
      paletteId: PaletteId.TimberWarm,
      topGy: 4,
    });
    expect(world.getColumnTopSurface(30, 30)).toEqual({
      material: VoxelMaterial.Air,
      paletteId: 0,
      topGy: -1,
    });
    expect(world.getColumnTopSurface(-1, 0).topGy).toBe(-1);

    const snap = world.cloneSnapshot();
    world.setVoxel(12, 4, 12, VoxelMaterial.Air, 0);
    expect(world.getMaterial(12, 4, 12)).toBe(VoxelMaterial.Air);

    // Invalid snapshot length is safely ignored
    world.restoreSnapshot({ materials: new Uint8Array(4), paletteIds: new Uint8Array(4) });
    expect(world.getMaterial(12, 4, 12)).toBe(VoxelMaterial.Air);

    world.restoreSnapshot(snap);
    expect(world.getMaterial(12, 4, 12)).toBe(VoxelMaterial.Wood);
    expect(world.getVoxelRgb(12, 4, 12)).toEqual(getPaletteRgb(PaletteId.TimberWarm));
  });
});
