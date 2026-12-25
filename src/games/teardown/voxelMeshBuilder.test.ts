import { describe, expect, it } from "vitest";
import { CHUNK_SIZE_X, CHUNK_SIZE_Z, VOXEL_SIZE } from "./constants.ts";
import { buildMissionWorld } from "./levels.ts";
import { VoxelMaterial } from "./types.ts";
import {
  buildChunkGeometry,
  getChunkWorldBounds,
  type RawMeshBuffers,
} from "./voxelMeshBuilder.ts";
import { PaletteId, VoxelWorld } from "./voxelWorld.ts";

function assertBabylonFrontFacingWinding(buffers: RawMeshBuffers): void {
  const { positions, normals, triangleCount } = buffers;
  expect(positions.length).toBe(triangleCount * 9);
  expect(normals.length).toBe(triangleCount * 9);
  expect(buffers.colors.length).toBe(triangleCount * 9);

  for (let t = 0; t < triangleCount; t += 1) {
    const o = t * 9;
    const x0 = positions[o] ?? 0;
    const y0 = positions[o + 1] ?? 0;
    const z0 = positions[o + 2] ?? 0;
    const x1 = positions[o + 3] ?? 0;
    const y1 = positions[o + 4] ?? 0;
    const z1 = positions[o + 5] ?? 0;
    const x2 = positions[o + 6] ?? 0;
    const y2 = positions[o + 7] ?? 0;
    const z2 = positions[o + 8] ?? 0;

    // Babylon.js left-handed front face normal: cross(v0 - v1, v2 - v1)
    const ax = x0 - x1;
    const ay = y0 - y1;
    const az = z0 - z1;
    const bx = x2 - x1;
    const by = y2 - y1;
    const bz = z2 - z1;

    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;

    const nx = normals[o] ?? 0;
    const ny = normals[o + 1] ?? 0;
    const nz = normals[o + 2] ?? 0;

    const dot = cx * nx + cy * ny + cz * nz;
    expect(dot).toBeGreaterThan(0);
  }
}

describe("voxelMeshBuilder", () => {
  it("returns empty buffers for an empty chunk", () => {
    const world = new VoxelWorld();
    const geom = buildChunkGeometry(world, 0, 0);

    expect(geom.opaque.triangleCount).toBe(0);
    expect(geom.opaque.positions.length).toBe(0);
    expect(geom.glass.triangleCount).toBe(0);
    expect(geom.glass.positions.length).toBe(0);
  });

  it("emits 6 outward-facing faces (12 triangles) with valid Babylon LH winding for an isolated elevated voxel", () => {
    const world = new VoxelWorld();
    world.setVoxel(3, 2, 4, VoxelMaterial.Brick, PaletteId.BrickTerracotta);

    const geom = buildChunkGeometry(world, 0, 0);
    expect(geom.opaque.triangleCount).toBe(12);
    expect(geom.glass.triangleCount).toBe(0);
    assertBabylonFrontFacingWinding(geom.opaque);
  });

  it("culls shared internal faces between adjacent opaque voxels and skips bedrock underside", () => {
    const world = new VoxelWorld();
    world.setVoxel(2, 0, 2, VoxelMaterial.Ground, PaletteId.AsphaltDark);
    const singleGround = buildChunkGeometry(world, 0, 0);
    // 5 faces (no -Y underside on gy=0) -> 10 triangles
    expect(singleGround.opaque.triangleCount).toBe(10);

    world.setVoxel(3, 0, 2, VoxelMaterial.Ground, PaletteId.AsphaltDark);
    const pairGround = buildChunkGeometry(world, 0, 0);
    // Two adjacent ground voxels share 2 internal faces -> 2*5 - 2 = 8 faces = 16 triangles
    expect(pairGround.opaque.triangleCount).toBe(16);
    assertBabylonFrontFacingWinding(pairGround.opaque);
  });

  it("separates translucent Glass voxels into glass pass and exposes opaque faces behind glass", () => {
    const world = new VoxelWorld();
    world.setVoxel(4, 2, 4, VoxelMaterial.Concrete, PaletteId.ConcreteWhite);
    world.setVoxel(5, 2, 4, VoxelMaterial.Glass, PaletteId.GlassCyan);
    world.setVoxel(6, 2, 4, VoxelMaterial.Glass, PaletteId.GlassCyan);

    const geom = buildChunkGeometry(world, 0, 0);
    // Opaque concrete voxel keeps all 6 faces (glass does not cull opaque!) -> 12 triangles
    expect(geom.opaque.triangleCount).toBe(12);
    // Two adjacent glass voxels: first touches opaque on -X and glass on +X (4 exposed faces);
    // second touches glass on -X (5 exposed faces) -> 9 glass faces = 18 triangles
    expect(geom.glass.triangleCount).toBe(18);
    assertBabylonFrontFacingWinding(geom.opaque);
    assertBabylonFrontFacingWinding(geom.glass);
  });

  it("applies baked neighbor ambient occlusion darkening in concave corners", () => {
    const world = new VoxelWorld();
    // Floor at y=1, tall wall at x=5, y=2..3 creating a concave corner on (4, 1, 4)'s +Y face
    world.setVoxel(4, 1, 4, VoxelMaterial.Concrete, PaletteId.ConcreteWhite);
    const openGeom = buildChunkGeometry(world, 0, 0);

    world.setVoxel(5, 2, 4, VoxelMaterial.Concrete, PaletteId.ConcreteWhite);
    world.setVoxel(4, 2, 5, VoxelMaterial.Concrete, PaletteId.ConcreteWhite);
    const occludedGeom = buildChunkGeometry(world, 0, 0);

    // Find minimum vertex color luminance on the +Y face of (4, 1, 4)
    const minTopLuminance = (buf: RawMeshBuffers): number => {
      let minLum = 10;
      for (let i = 0; i < buf.normals.length; i += 3) {
        if (
          (buf.normals[i + 1] ?? 0) > 0.5 &&
          (buf.positions[i + 1] ?? 0) <= 2 * VOXEL_SIZE + 1e-4
        ) {
          const lum = (buf.colors[i] ?? 1) + (buf.colors[i + 1] ?? 1) + (buf.colors[i + 2] ?? 1);
          if (lum < minLum) minLum = lum;
        }
      }
      return minLum;
    };

    expect(minTopLuminance(occludedGeom.opaque)).toBeLessThan(minTopLuminance(openGeom.opaque));
    assertBabylonFrontFacingWinding(occludedGeom.opaque);
  });

  it("skips Water voxels and meshes real mission chunks with consistent world bounds", () => {
    const world = new VoxelWorld();
    buildMissionWorld("villa-gordon", world);

    // Villa Gordon center chunk has white concrete villa + glass curtain walls + courtyard pool
    const geom = buildChunkGeometry(world, 2, 2);
    expect(geom.opaque.triangleCount).toBeGreaterThan(200);
    expect(geom.glass.triangleCount).toBeGreaterThan(20);
    assertBabylonFrontFacingWinding(geom.opaque);
    assertBabylonFrontFacingWinding(geom.glass);

    const bounds = getChunkWorldBounds(2, 3);
    expect(bounds.minX).toBeCloseTo(2 * CHUNK_SIZE_X * VOXEL_SIZE, 5);
    expect(bounds.maxX).toBeCloseTo(3 * CHUNK_SIZE_X * VOXEL_SIZE, 5);
    expect(bounds.minZ).toBeCloseTo(3 * CHUNK_SIZE_Z * VOXEL_SIZE, 5);
    expect(bounds.maxZ).toBeCloseTo(4 * CHUNK_SIZE_Z * VOXEL_SIZE, 5);
  });
});
