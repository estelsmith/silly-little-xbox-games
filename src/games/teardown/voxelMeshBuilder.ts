import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
  GRID_X,
  GRID_Y,
  GRID_Z,
  VOXEL_SIZE,
} from "./constants.ts";
import { VoxelMaterial } from "./types.ts";
import { getPaletteRgb, type VoxelWorld } from "./voxelWorld.ts";

export interface RawMeshBuffers {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colors: Float32Array;
  readonly triangleCount: number;
}

export interface ChunkGeometryBuffers {
  readonly opaque: RawMeshBuffers;
  readonly glass: RawMeshBuffers;
}

export interface ChunkWorldBounds {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

interface FaceSpec {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  // Tangent axes for neighbor ambient occlusion sampling on this face plane
  readonly ux: number;
  readonly uy: number;
  readonly uz: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  // 4 corners in [0|1] voxel-local coordinates ordered so cross(v0 - v1, v2 - v1) == +N (Babylon LH front face)
  readonly c0: readonly [number, number, number];
  readonly c1: readonly [number, number, number];
  readonly c2: readonly [number, number, number];
  readonly c3: readonly [number, number, number];
  readonly shade: number;
}

const FACES: readonly FaceSpec[] = [
  // +Y (top)
  {
    nx: 0,
    ny: 1,
    nz: 0,
    ux: 1,
    uy: 0,
    uz: 0,
    vx: 0,
    vy: 0,
    vz: 1,
    c0: [0, 1, 0],
    c1: [1, 1, 0],
    c2: [1, 1, 1],
    c3: [0, 1, 1],
    shade: 1.04,
  },
  // -Y (bottom)
  {
    nx: 0,
    ny: -1,
    nz: 0,
    ux: 1,
    uy: 0,
    uz: 0,
    vx: 0,
    vy: 0,
    vz: -1,
    c0: [0, 0, 1],
    c1: [1, 0, 1],
    c2: [1, 0, 0],
    c3: [0, 0, 0],
    shade: 0.74,
  },
  // +X (east)
  {
    nx: 1,
    ny: 0,
    nz: 0,
    ux: 0,
    uy: 1,
    uz: 0,
    vx: 0,
    vy: 0,
    vz: -1,
    c0: [1, 0, 1],
    c1: [1, 1, 1],
    c2: [1, 1, 0],
    c3: [1, 0, 0],
    shade: 0.96,
  },
  // -X (west)
  {
    nx: -1,
    ny: 0,
    nz: 0,
    ux: 0,
    uy: 1,
    uz: 0,
    vx: 0,
    vy: 0,
    vz: 1,
    c0: [0, 0, 0],
    c1: [0, 1, 0],
    c2: [0, 1, 1],
    c3: [0, 0, 1],
    shade: 0.9,
  },
  // +Z (south)
  {
    nx: 0,
    ny: 0,
    nz: 1,
    ux: 0,
    uy: 1,
    uz: 0,
    vx: 1,
    vy: 0,
    vz: 0,
    c0: [0, 0, 1],
    c1: [0, 1, 1],
    c2: [1, 1, 1],
    c3: [1, 0, 1],
    shade: 0.94,
  },
  // -Z (north)
  {
    nx: 0,
    ny: 0,
    nz: -1,
    ux: 0,
    uy: 1,
    uz: 0,
    vx: -1,
    vy: 0,
    vz: 0,
    c0: [1, 0, 0],
    c1: [1, 1, 0],
    c2: [0, 1, 0],
    c3: [0, 0, 0],
    shade: 0.88,
  },
];

// Corner (su, sv) tangent offsets matching c0..c3 across every face
const CORNER_SIGNS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

// 4-level baked neighbor ambient occlusion (0..3 occluders)
const AO_LEVELS: readonly [number, number, number, number] = [1.0, 0.86, 0.72, 0.58];

const STRIDE_Y = GRID_X * GRID_Z;

function isOpaqueMaterial(mat: number): boolean {
  return mat !== VoxelMaterial.Air && mat !== VoxelMaterial.Water && mat !== VoxelMaterial.Glass;
}

function voxelMottleHash(gx: number, gy: number, gz: number): number {
  let h = (gx * 374761393 + gy * 668265263 + gz * 2147483647) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  h = h ^ (h >> 16);
  // Deterministic range [-1, +1]
  return ((h >>> 0) % 1001) / 500 - 1;
}

function clampColor(v: number): number {
  if (v < 0.03) return 0.03;
  if (v > 1.0) return 1.0;
  return v;
}

class MeshBufferAccumulator {
  private positions: Float32Array;
  private normals: Float32Array;
  private colors: Float32Array;
  private floatLen = 0;

  constructor(initialCapacityFloats: number) {
    this.positions = new Float32Array(initialCapacityFloats);
    this.normals = new Float32Array(initialCapacityFloats);
    this.colors = new Float32Array(initialCapacityFloats);
  }

  private ensureCapacity(extraFloats: number): void {
    const needed = this.floatLen + extraFloats;
    if (needed <= this.positions.length) {
      return;
    }
    let nextLen = Math.max(1024, this.positions.length);
    while (nextLen < needed) {
      nextLen *= 2;
    }
    const nextPos = new Float32Array(nextLen);
    const nextNorm = new Float32Array(nextLen);
    const nextCol = new Float32Array(nextLen);
    nextPos.set(this.positions.subarray(0, this.floatLen));
    nextNorm.set(this.normals.subarray(0, this.floatLen));
    nextCol.set(this.colors.subarray(0, this.floatLen));
    this.positions = nextPos;
    this.normals = nextNorm;
    this.colors = nextCol;
  }

  emitQuad(
    wx: number,
    wy: number,
    wz: number,
    face: FaceSpec,
    r: number,
    g: number,
    b: number,
    ao0: number,
    ao1: number,
    ao2: number,
    ao3: number,
  ): void {
    // 2 triangles * 3 vertices * 3 floats = 18 floats
    this.ensureCapacity(18);

    const p0x = wx + face.c0[0] * VOXEL_SIZE;
    const p0y = wy + face.c0[1] * VOXEL_SIZE;
    const p0z = wz + face.c0[2] * VOXEL_SIZE;
    const p1x = wx + face.c1[0] * VOXEL_SIZE;
    const p1y = wy + face.c1[1] * VOXEL_SIZE;
    const p1z = wz + face.c1[2] * VOXEL_SIZE;
    const p2x = wx + face.c2[0] * VOXEL_SIZE;
    const p2y = wy + face.c2[1] * VOXEL_SIZE;
    const p2z = wz + face.c2[2] * VOXEL_SIZE;
    const p3x = wx + face.c3[0] * VOXEL_SIZE;
    const p3y = wy + face.c3[1] * VOXEL_SIZE;
    const p3z = wz + face.c3[2] * VOXEL_SIZE;

    const pos = this.positions;
    const norm = this.normals;
    const col = this.colors;
    const o = this.floatLen;
    const nx = face.nx;
    const ny = face.ny;
    const nz = face.nz;

    const c0r = clampColor(r * ao0);
    const c0g = clampColor(g * ao0);
    const c0b = clampColor(b * ao0);
    const c1r = clampColor(r * ao1);
    const c1g = clampColor(g * ao1);
    const c1b = clampColor(b * ao1);
    const c2r = clampColor(r * ao2);
    const c2g = clampColor(g * ao2);
    const c2b = clampColor(b * ao2);
    const c3r = clampColor(r * ao3);
    const c3g = clampColor(g * ao3);
    const c3b = clampColor(b * ao3);

    // Flip quad diagonal when opposing AO corners benefit from smoother interpolation
    const flipDiag = ao0 + ao2 < ao1 + ao3;

    if (!flipDiag) {
      // Triangle 1: (c0, c1, c2)
      pos[o] = p0x;
      pos[o + 1] = p0y;
      pos[o + 2] = p0z;
      pos[o + 3] = p1x;
      pos[o + 4] = p1y;
      pos[o + 5] = p1z;
      pos[o + 6] = p2x;
      pos[o + 7] = p2y;
      pos[o + 8] = p2z;
      // Triangle 2: (c0, c2, c3)
      pos[o + 9] = p0x;
      pos[o + 10] = p0y;
      pos[o + 11] = p0z;
      pos[o + 12] = p2x;
      pos[o + 13] = p2y;
      pos[o + 14] = p2z;
      pos[o + 15] = p3x;
      pos[o + 16] = p3y;
      pos[o + 17] = p3z;

      col[o] = c0r;
      col[o + 1] = c0g;
      col[o + 2] = c0b;
      col[o + 3] = c1r;
      col[o + 4] = c1g;
      col[o + 5] = c1b;
      col[o + 6] = c2r;
      col[o + 7] = c2g;
      col[o + 8] = c2b;

      col[o + 9] = c0r;
      col[o + 10] = c0g;
      col[o + 11] = c0b;
      col[o + 12] = c2r;
      col[o + 13] = c2g;
      col[o + 14] = c2b;
      col[o + 15] = c3r;
      col[o + 16] = c3g;
      col[o + 17] = c3b;
    } else {
      // Triangle 1: (c1, c2, c3)
      pos[o] = p1x;
      pos[o + 1] = p1y;
      pos[o + 2] = p1z;
      pos[o + 3] = p2x;
      pos[o + 4] = p2y;
      pos[o + 5] = p2z;
      pos[o + 6] = p3x;
      pos[o + 7] = p3y;
      pos[o + 8] = p3z;
      // Triangle 2: (c1, c3, c0)
      pos[o + 9] = p1x;
      pos[o + 10] = p1y;
      pos[o + 11] = p1z;
      pos[o + 12] = p3x;
      pos[o + 13] = p3y;
      pos[o + 14] = p3z;
      pos[o + 15] = p0x;
      pos[o + 16] = p0y;
      pos[o + 17] = p0z;

      col[o] = c1r;
      col[o + 1] = c1g;
      col[o + 2] = c1b;
      col[o + 3] = c2r;
      col[o + 4] = c2g;
      col[o + 5] = c2b;
      col[o + 6] = c3r;
      col[o + 7] = c3g;
      col[o + 8] = c3b;

      col[o + 9] = c1r;
      col[o + 10] = c1g;
      col[o + 11] = c1b;
      col[o + 12] = c3r;
      col[o + 13] = c3g;
      col[o + 14] = c3b;
      col[o + 15] = c0r;
      col[o + 16] = c0g;
      col[o + 17] = c0b;
    }

    for (let i = 0; i < 18; i += 3) {
      norm[o + i] = nx;
      norm[o + i + 1] = ny;
      norm[o + i + 2] = nz;
    }

    this.floatLen = o + 18;
  }

  toBuffers(): RawMeshBuffers {
    if (this.floatLen === 0) {
      return {
        positions: new Float32Array(0),
        normals: new Float32Array(0),
        colors: new Float32Array(0),
        triangleCount: 0,
      };
    }
    return {
      positions: this.positions.slice(0, this.floatLen),
      normals: this.normals.slice(0, this.floatLen),
      colors: this.colors.slice(0, this.floatLen),
      triangleCount: this.floatLen / 9,
    };
  }
}

function sampleOpaque(materials: Uint8Array, gx: number, gy: number, gz: number): boolean {
  if (gx < 0 || gx >= GRID_X || gy < 0 || gy >= GRID_Y || gz < 0 || gz >= GRID_Z) {
    return false;
  }
  const mat = materials[gy * STRIDE_Y + gz * GRID_X + gx] ?? VoxelMaterial.Air;
  return isOpaqueMaterial(mat);
}

function computeCornerAo(
  materials: Uint8Array,
  bx: number,
  by: number,
  bz: number,
  face: FaceSpec,
  su: number,
  sv: number,
): number {
  const s1 = sampleOpaque(materials, bx + su * face.ux, by + su * face.uy, bz + su * face.uz);
  const s2 = sampleOpaque(materials, bx + sv * face.vx, by + sv * face.vy, bz + sv * face.vz);
  if (s1 && s2) {
    return AO_LEVELS[3];
  }
  const corner = sampleOpaque(
    materials,
    bx + su * face.ux + sv * face.vx,
    by + su * face.uy + sv * face.vy,
    bz + su * face.uz + sv * face.vz,
  );
  const occ = (s1 ? 1 : 0) + (s2 ? 1 : 0) + (corner ? 1 : 0);
  return AO_LEVELS[occ as 0 | 1 | 2 | 3];
}

export function getChunkWorldBounds(chunkX: number, chunkZ: number): ChunkWorldBounds {
  const minX = chunkX * CHUNK_SIZE_X * VOXEL_SIZE;
  const minZ = chunkZ * CHUNK_SIZE_Z * VOXEL_SIZE;
  return {
    minX,
    minY: 0,
    minZ,
    maxX: Math.min(GRID_X, (chunkX + 1) * CHUNK_SIZE_X) * VOXEL_SIZE,
    maxY: CHUNK_SIZE_Y * VOXEL_SIZE,
    maxZ: Math.min(GRID_Z, (chunkZ + 1) * CHUNK_SIZE_Z) * VOXEL_SIZE,
  };
}

export function buildChunkGeometry(
  world: VoxelWorld,
  chunkX: number,
  chunkZ: number,
): ChunkGeometryBuffers {
  const startX = chunkX * CHUNK_SIZE_X;
  const endX = Math.min(GRID_X, startX + CHUNK_SIZE_X);
  const startZ = chunkZ * CHUNK_SIZE_Z;
  const endZ = Math.min(GRID_Z, startZ + CHUNK_SIZE_Z);

  const materials = world.materials;
  const paletteIds = world.paletteIds;
  const opaque = new MeshBufferAccumulator(4096);
  const glass = new MeshBufferAccumulator(512);

  for (let gy = 0; gy < GRID_Y; gy += 1) {
    const rowY = gy * STRIDE_Y;
    const wy = gy * VOXEL_SIZE;
    for (let gz = startZ; gz < endZ; gz += 1) {
      const rowYZ = rowY + gz * GRID_X;
      const wz = gz * VOXEL_SIZE;
      for (let gx = startX; gx < endX; gx += 1) {
        const idx = rowYZ + gx;
        const mat = (materials[idx] ?? VoxelMaterial.Air) as VoxelMaterial;
        if (mat === VoxelMaterial.Air || mat === VoxelMaterial.Water) {
          continue;
        }

        const palId = paletteIds[idx] ?? 0;
        const baseRgb = getPaletteRgb(palId);
        // Deterministic ±6% per-voxel luminance mottling + subtle masonry course contrast on brick
        const mottle = 1 + voxelMottleHash(gx, gy, gz) * 0.06;
        const brickCourse = mat === VoxelMaterial.Brick ? ((gy & 1) === 0 ? 1.025 : 0.975) : 1.0;
        const baseMod = mottle * brickCourse;
        const wx = gx * VOXEL_SIZE;

        if (mat === VoxelMaterial.Glass) {
          for (let f = 0; f < FACES.length; f += 1) {
            const face = FACES[f];
            if (!face) continue;
            const ngx = gx + face.nx;
            const ngy = gy + face.ny;
            const ngz = gz + face.nz;
            if (ngy < 0) continue;
            const nMat =
              ngx >= 0 && ngx < GRID_X && ngy < GRID_Y && ngz >= 0 && ngz < GRID_Z
                ? ((materials[ngy * STRIDE_Y + ngz * GRID_X + ngx] ??
                    VoxelMaterial.Air) as VoxelMaterial)
                : VoxelMaterial.Air;
            // Glass faces only render against Air or Water so adjacent panes merge cleanly
            if (nMat !== VoxelMaterial.Air && nMat !== VoxelMaterial.Water) {
              continue;
            }
            const mod = baseMod * face.shade;
            glass.emitQuad(
              wx,
              wy,
              wz,
              face,
              baseRgb[0] * mod,
              baseRgb[1] * mod,
              baseRgb[2] * mod,
              1,
              1,
              1,
              1,
            );
          }
          continue;
        }

        // Opaque voxel
        for (let f = 0; f < FACES.length; f += 1) {
          const face = FACES[f];
          if (!face) continue;
          const ngx = gx + face.nx;
          const ngy = gy + face.ny;
          const ngz = gz + face.nz;
          // Skip bottom face of bedrock layer (never visible)
          if (ngy < 0) {
            continue;
          }
          const nMat =
            ngx >= 0 && ngx < GRID_X && ngy < GRID_Y && ngz >= 0 && ngz < GRID_Z
              ? ((materials[ngy * STRIDE_Y + ngz * GRID_X + ngx] ??
                  VoxelMaterial.Air) as VoxelMaterial)
              : VoxelMaterial.Air;
          if (isOpaqueMaterial(nMat)) {
            continue;
          }

          const s0 = CORNER_SIGNS[0] as readonly [number, number];
          const s1 = CORNER_SIGNS[1] as readonly [number, number];
          const s2 = CORNER_SIGNS[2] as readonly [number, number];
          const s3 = CORNER_SIGNS[3] as readonly [number, number];

          const ao0 = computeCornerAo(materials, ngx, ngy, ngz, face, s0[0], s0[1]);
          const ao1 = computeCornerAo(materials, ngx, ngy, ngz, face, s1[0], s1[1]);
          const ao2 = computeCornerAo(materials, ngx, ngy, ngz, face, s2[0], s2[1]);
          const ao3 = computeCornerAo(materials, ngx, ngy, ngz, face, s3[0], s3[1]);

          const mod = baseMod * face.shade;
          opaque.emitQuad(
            wx,
            wy,
            wz,
            face,
            baseRgb[0] * mod,
            baseRgb[1] * mod,
            baseRgb[2] * mod,
            ao0,
            ao1,
            ao2,
            ao3,
          );
        }
      }
    }
  }

  return {
    opaque: opaque.toBuffers(),
    glass: glass.toBuffers(),
  };
}
