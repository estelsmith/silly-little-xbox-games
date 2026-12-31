import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { describe, expect, it } from "vitest";
import {
  BEDROCK_DEPTH,
  CHARGER_PAD_POS,
  DIG_HALF_EXTENT,
  DYNAMITE_BLAST_RADIUS,
  getStratumAtDepth,
  SHED_TERMINAL_POS,
  SIGN_811_POS,
} from "./config.ts";
import { VoxelWorld } from "./voxelWorld.ts";

describe("VoxelWorld & Surface Nets", () => {
  it("initializes flat backyard surface at y = 0 with air above and solid earth below", () => {
    const world = new VoxelWorld();
    expect(world.sampleDensity(0, 0.5, 0)).toBeLessThan(0);
    expect(world.sampleDensity(0, -0.5, 0)).toBeGreaterThan(0);
    expect(world.sampleDensity(0, 10, 0)).toBeLessThan(0);
    expect(world.sampleDensity(0, -40, 0)).toBeGreaterThan(0);
    // Outside dig pit footprint stays flat ground at y = 0
    expect(world.sampleDensity(15, 0.4, 15)).toBeLessThan(0);
    expect(world.sampleDensity(15, -0.4, 15)).toBeGreaterThan(0);
  });

  it("raycasts downward onto the flat lawn at y ≈ 0 with upward normal", () => {
    const world = new VoxelWorld();
    const hit = world.raycastTerrain({ x: 0, y: 1.5, z: 0 }, { x: 0, y: -1, z: 0 }, 4.0);
    expect(hit).not.toBeNull();
    expect(hit?.point.y).toBeCloseTo(0, 1);
    expect(hit?.normal.y).toBeGreaterThan(0.95);
    expect(hit?.insideDigZone).toBe(true);
    expect(hit?.isBedrock).toBe(false);
    expect(hit?.stratum.id).toBe("topsoil");

    // Ray pointing at sky misses
    expect(world.raycastTerrain({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 1, z: 0 }, 5)).toBeNull();
    // Zero-length direction returns null safely
    expect(world.raycastTerrain({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: 0 }, 5)).toBeNull();
  });

  it("carves spherical holes, marks chunks dirty, and enforces hardness, dig zone & bedrock limits", () => {
    const world = new VoxelWorld();
    world.consumeDirtyChunks();

    // Outside dig zone is rejected
    const outside = world.carveSphere(DIG_HALF_EXTENT + 1.5, -0.5, 0, 1.2, 4);
    expect(outside.outsideDigZone).toBe(true);
    expect(outside.dugVolume).toBe(0);

    // Bedrock is rejected
    const bedrock = world.carveSphere(0, -(BEDROCK_DEPTH + 0.5), 0, 1.2, 4);
    expect(bedrock.hitBedrock).toBe(true);
    expect(bedrock.dugVolume).toBe(0);

    // Limestone (hardness 2) is blocked by Tier 1 shovel
    const hard = world.carveSphere(0, -14.5, 0, 1.2, 1);
    expect(hard.blockedByHardness).toBe(true);
    expect(hard.requiredHardness).toBe(2);
    expect(hard.dugVolume).toBe(0);

    // Dynamite (ignoreHardness = true) breaks right through Limestone!
    const blast = world.carveSphere(0, -14.5, 0, 2.2, 1, true);
    expect(blast.dugVolume).toBeGreaterThan(0);
    expect(world.sampleDensity(0, -14.5, 0)).toBeLessThan(0);

    // Normal topsoil carve works with Tier 1 shovel
    const topCarve = world.carveSphere(0, -0.5, 0, 1.3, 1);
    expect(topCarve.dugVolume).toBeGreaterThan(0);
    expect(topCarve.dirtyChunks.length).toBeGreaterThan(0);
    expect(world.sampleDensity(0, -0.5, 0)).toBeLessThan(0);
    expect(world.consumeDirtyChunks().length).toBeGreaterThan(0);
    expect(world.consumeDirtyChunks()).toEqual([]);

    // Re-carving purely inside already-excavated clamped air (-1.5) must not dirty any chunks
    const airCarve1 = world.carveSphere(0, -14.5, 0, 2.2, 4, true);
    expect(airCarve1.dugVolume).toBe(0);
    world.consumeDirtyChunks();
    const airCarve2 = world.carveSphere(0, -14.5, 0, 0.9, 4, true);
    expect(airCarve2.dugVolume).toBe(0);
    expect(airCarve2.dirtyChunks).toEqual([]);
    expect(world.consumeDirtyChunks()).toEqual([]);
  });

  it("generates single-pass unindexed flat-shaded Surface Nets geometry with stride-3 RGB colors and verified outward +Y normals", () => {
    const world = new VoxelWorld();
    const topChunkIdx = world.chunkCount - 1;
    const geom = world.buildChunkGeometry(topChunkIdx);

    expect(geom.triangleCount).toBeGreaterThan(100);
    expect(geom.triangleCount).toBe(geom.positions.length / 9);
    expect(geom.normals.length).toBe(geom.positions.length);
    // Stride-3 RGB colors match positions.length; unindexed geometry omits redundant index buffer
    expect(geom.colors.length).toBe(geom.positions.length);
    expect(geom.indices.length).toBe(0);

    // Direct flat-shaded normals must match Babylon's VertexData.ComputeNormals
    const vertexCount = geom.positions.length / 3;
    const seqIndices = new Uint32Array(vertexCount);
    for (let i = 0; i < vertexCount; i += 1) {
      seqIndices[i] = i;
    }
    const expectedNormals = new Float32Array(geom.positions.length);
    VertexData.ComputeNormals(geom.positions, seqIndices, expectedNormals);
    for (let i = 0; i < geom.normals.length; i += 1) {
      expect(geom.normals[i]).toBeCloseTo(expectedNormals[i] ?? 0, 4);
    }

    // Every surface normal on the flat initial backyard must point upward (+Y)
    let upwardCount = 0;
    for (let i = 0; i < geom.normals.length; i += 3) {
      const ny = geom.normals[i + 1] ?? 0;
      if (ny > 0.9) {
        upwardCount += 1;
      }
    }
    expect(upwardCount).toBeGreaterThan(100);

    // Subsequent chunk builds reuse internal scratch buffers without mutating prior returned arrays
    const snapshotPos = new Float32Array(geom.positions);
    world.carveSphere(0, -1.2, 0, 2.0, 4);
    const rebuilt = world.buildChunkGeometry(topChunkIdx);
    expect(rebuilt.positions).not.toBe(geom.positions);
    expect(geom.positions).toEqual(snapshotPos);
  });

  it("generates inward-facing pit wall normals on all 4 cardinal walls when a hole is carved", () => {
    const world = new VoxelWorld();
    world.carveSphere(0, -1.8, 0, 2.3, 4);
    world.carveSphere(0, -0.2, 0, 2.3, 4);

    // Check precomputed flat-shaded normals on the center top 3D chunk after carving a crater at (0, 0)
    const centerTopChunkIdx = world.getChunkIndexAtWorld(0, -0.5, 0);
    const topGeom = world.buildChunkGeometry(centerTopChunkIdx);
    const normals = topGeom.normals;

    let hasPosX = false;
    let hasNegX = false;
    let hasPosZ = false;
    let hasNegZ = false;
    for (let i = 0; i < topGeom.positions.length; i += 3) {
      const px = topGeom.positions[i] ?? 0;
      const py = topGeom.positions[i + 1] ?? 0;
      const pz = topGeom.positions[i + 2] ?? 0;
      const nx = normals[i] ?? 0;
      const nz = normals[i + 2] ?? 0;
      if (py < -0.3) {
        // Wall on -X side of crater must point toward +X (into the pit)
        if (px < -0.8 && nx > 0.35) hasPosX = true;
        // Wall on +X side of crater must point toward -X
        if (px > 0.8 && nx < -0.35) hasNegX = true;
        // Wall on -Z side of crater must point toward +Z
        if (pz < -0.8 && nz > 0.35) hasPosZ = true;
        // Wall on +Z side of crater must point toward -Z
        if (pz > 0.8 && nz < -0.35) hasNegZ = true;
      }
    }

    expect(hasPosX).toBe(true);
    expect(hasNegX).toBe(true);
    expect(hasPosZ).toBe(true);
    expect(hasNegZ).toBe(true);
  });

  it("keeps the 811 sign, shed terminal, charger pad, and walkway on solid ground even when blasting pit edges", () => {
    const world = new VoxelWorld();
    expect(DIG_HALF_EXTENT).toBe(10.8);
    // Blast right along all 4 edges of the diggable zone with max dynamite radius
    for (let t = -DIG_HALF_EXTENT; t <= DIG_HALF_EXTENT; t += 1.6) {
      world.carveSphere(-DIG_HALF_EXTENT, -0.5, t, DYNAMITE_BLAST_RADIUS, 99, true);
      world.carveSphere(DIG_HALF_EXTENT, -0.5, t, DYNAMITE_BLAST_RADIUS, 99, true);
      world.carveSphere(t, -0.5, -DIG_HALF_EXTENT, DYNAMITE_BLAST_RADIUS, 99, true);
      world.carveSphere(t, -0.5, DIG_HALF_EXTENT, DYNAMITE_BLAST_RADIUS, 99, true);
    }

    expect(world.isInsideDigZone(SIGN_811_POS.x, SIGN_811_POS.z)).toBe(false);
    expect(world.sampleDensity(SIGN_811_POS.x, -0.25, SIGN_811_POS.z)).toBeGreaterThan(0);
    expect(world.sampleDensity(SHED_TERMINAL_POS.x, -0.25, SHED_TERMINAL_POS.z)).toBeGreaterThan(0);
    expect(world.sampleDensity(CHARGER_PAD_POS.x, -0.25, CHARGER_PAD_POS.z)).toBeGreaterThan(0);
    // Walkable perimeter strip outside North/East/South edges stays solid
    expect(world.sampleDensity(DIG_HALF_EXTENT + 1.1, -0.25, 0)).toBeGreaterThan(0);
    expect(world.sampleDensity(0, -0.25, DIG_HALF_EXTENT + 1.1)).toBeGreaterThan(0);
    expect(world.sampleDensity(0, -0.25, -(DIG_HALF_EXTENT + 1.1))).toBeGreaterThan(0);
  });

  it("returns expected strata across all depths", () => {
    expect(getStratumAtDepth(0).id).toBe("topsoil");
    expect(getStratumAtDepth(7).id).toBe("clay");
    expect(getStratumAtDepth(15).id).toBe("limestone");
    expect(getStratumAtDepth(22).id).toBe("basalt");
    expect(getStratumAtDepth(30).id).toBe("deep-cavern");
    expect(getStratumAtDepth(999).id).toBe("deep-cavern");
  });

  it("raycasts right at maxDistance (3.70m) and provides zero-copy buildChunkGeometryView", () => {
    const world = new VoxelWorld();
    const out = {
      point: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 0, z: 0 },
      distance: 0,
      depth: 0,
      stratum: getStratumAtDepth(0),
      insideDigZone: false,
      isBedrock: false,
    };
    const hit = world.raycastTerrainInto(0, 3.68, 0, 0, -1, 0, 3.7, out);
    expect(hit).toBe(true);
    expect(out.distance).toBeGreaterThan(3.55);
    expect(out.distance).toBeLessThanOrEqual(3.7);
    expect(out.insideDigZone).toBe(true);

    const topChunk = world.chunkCount - 1;
    const copied = world.buildChunkGeometry(topChunk);
    const viewed = world.buildChunkGeometryView(topChunk);
    expect(viewed.triangleCount).toBe(copied.triangleCount);
    expect(viewed.positions).toEqual(copied.positions);
    expect(viewed.normals).toEqual(copied.normals);
    expect(viewed.colors).toEqual(copied.colors);
  });

  it("partitions terrain into 3D chunks for localized dirtying, watertight flat-lawn coverage, and markAllChunksDirty()", () => {
    const world = new VoxelWorld();
    // 3x3 XZ columns x 7 vertical slices = 63 3D chunks
    expect(world.chunkCount).toBe(63);
    expect(world.consumeDirtyChunks().length).toBe(63);
    expect(world.consumeDirtyChunks().length).toBe(0);

    // Total triangles across all 63 chunks on the flat initial lawn must equal exact interior grid quads * 2 (28 * 28 * 2 = 1568)
    let totalFlatTriangles = 0;
    for (let c = 0; c < world.chunkCount; c += 1) {
      totalFlatTriangles += world.buildChunkGeometryView(c).triangleCount;
    }
    expect(totalFlatTriangles).toBe(28 * 28 * 2);

    // Small scoop at (0, -0.5, 0) dirties only a localized subset of 3D chunks (far fewer than all 9 top chunks)
    const scoop = world.carveSphere(0, -0.5, 0, 1.12, 1);
    expect(scoop.dirtyChunks.length).toBeGreaterThan(0);
    expect(scoop.dirtyChunks.length).toBeLessThanOrEqual(4);
    world.consumeDirtyChunks();

    // markAllChunksDirty marks all 63 chunks for full WebGL context-restore rebuild
    world.markAllChunksDirty();
    expect(world.hasDirtyChunks()).toBe(true);
    expect(world.consumeDirtyChunks().length).toBe(63);
    expect(world.hasDirtyChunks()).toBe(false);
  });

  it("supports batched consumeDirtyChunks(maxCount) and accurate hasDirtyChunks() tracking", () => {
    const world = new VoxelWorld();
    expect(world.hasDirtyChunks()).toBe(true);

    // Zero / negative maxCount consumes nothing and preserves dirty state
    expect(world.consumeDirtyChunks(0)).toEqual([]);
    expect(world.consumeDirtyChunks(-4)).toEqual([]);
    expect(world.hasDirtyChunks()).toBe(true);

    // Drain all 63 chunks in batches of 9 (7 batches)
    const seen = new Set<number>();
    let batches = 0;
    while (world.hasDirtyChunks()) {
      const batch = world.consumeDirtyChunks(9);
      expect(batch.length).toBeGreaterThan(0);
      expect(batch.length).toBeLessThanOrEqual(9);
      for (const idx of batch) {
        expect(seen.has(idx)).toBe(false);
        seen.add(idx);
      }
      batches += 1;
    }

    expect(batches).toBe(7);
    expect(seen.size).toBe(63);
    expect(world.hasDirtyChunks()).toBe(false);
    expect(world.consumeDirtyChunks(9)).toEqual([]);
  });
});
