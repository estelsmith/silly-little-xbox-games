import {
  BEDROCK_DEPTH,
  CHUNK_HEIGHT_CELLS,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  DIG_HALF_EXTENT,
  getStratumAtDepth,
  GRID_X,
  GRID_Y,
  GRID_Z,
  PIT_CARVE_MARGIN,
  SURFACE_Y_INDEX,
  VOXEL_SIZE,
  type StratumDef,
} from "./config.ts";

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MutableVec3 {
  x: number;
  y: number;
  z: number;
}

export interface TerrainRaycastHit {
  readonly point: Vec3;
  readonly normal: Vec3;
  readonly distance: number;
  readonly depth: number;
  readonly stratum: StratumDef;
  readonly insideDigZone: boolean;
  readonly isBedrock: boolean;
}

export interface MutableTerrainRaycastHit {
  point: MutableVec3;
  normal: MutableVec3;
  distance: number;
  depth: number;
  stratum: StratumDef;
  insideDigZone: boolean;
  isBedrock: boolean;
}

export interface CarveResult {
  readonly dugVolume: number;
  readonly blockedByHardness: boolean;
  readonly requiredHardness: number;
  readonly hitBedrock: boolean;
  readonly outsideDigZone: boolean;
  readonly stratum: StratumDef;
  readonly dirtyChunks: readonly number[];
}

export interface ChunkGeometry {
  readonly chunkIndex: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  readonly colors: Float32Array;
  readonly triangleCount: number;
}

const CELL_CORNER_OFFSETS: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
];

const CELL_EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

const HALF_GRID_X_WORLD = ((GRID_X - 1) * VOXEL_SIZE) / 2;
const HALF_GRID_Z_WORLD = ((GRID_Z - 1) * VOXEL_SIZE) / 2;
const CELLS_X = GRID_X - 1;
const CELLS_Z = GRID_Z - 1;
const MAX_CELL_Y = GRID_Y - 1;
const CHUNKS_X = Math.ceil(CELLS_X / CHUNK_SIZE_X);
const CHUNKS_Y = Math.ceil(MAX_CELL_Y / CHUNK_HEIGHT_CELLS);
const CHUNKS_Z = Math.ceil(CELLS_Z / CHUNK_SIZE_Z);
const CHUNKS_XZ = CHUNKS_X * CHUNKS_Z;
const CHUNK_COUNT = CHUNKS_XZ * CHUNKS_Y;
const STRIDE_Y = GRID_X * GRID_Z;
const EMPTY_INDICES = new Uint32Array(0);

function growFloat32(buf: Float32Array, needed: number): Float32Array<ArrayBuffer> {
  let nextLen = Math.max(1024, buf.length);
  while (nextLen < needed) {
    nextLen *= 2;
  }
  const next = new Float32Array(nextLen);
  next.set(buf);
  return next;
}

function cellNoiseHash(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  h = h ^ (h >> 16);
  return ((h >>> 0) % 1000) / 1000;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function writeTerrainVertexColor(
  wx: number,
  wy: number,
  wz: number,
  cx: number,
  cy: number,
  cz: number,
  outColors: Float32Array,
  offset: number,
): void {
  const depth = Math.max(0, -wy);
  const noise = cellNoiseHash(cx, cy, cz);

  // Surface backyard lawn with subtle mowing stripes and chalk dig-zone tint
  if (depth < 0.24) {
    const stripe = Math.floor((wx + 20) / 1.7) % 2 === 0 ? 0.035 : -0.025;
    const edgeDist = Math.max(Math.abs(wx), Math.abs(wz));
    const isChalkLine = Math.abs(edgeDist - DIG_HALF_EXTENT) < 0.16;
    if (isChalkLine) {
      outColors[offset] = 0.86;
      outColors[offset + 1] = 0.88;
      outColors[offset + 2] = 0.72;
      return;
    }
    outColors[offset] = clamp(0.24 + stripe + (noise - 0.5) * 0.05, 0.08, 0.95);
    outColors[offset + 1] = clamp(0.56 + stripe + (noise - 0.5) * 0.07, 0.15, 0.95);
    outColors[offset + 2] = clamp(0.18 + (noise - 0.5) * 0.04, 0.06, 0.9);
    return;
  }

  const stratum = getStratumAtDepth(depth);
  const mix = noise * 0.58;
  let r = lerp(stratum.color.r, stratum.accentColor.r, mix);
  let g = lerp(stratum.color.g, stratum.accentColor.g, mix);
  let b = lerp(stratum.color.b, stratum.accentColor.b, mix);

  // Grass-root rim right under the lawn lip
  if (depth < 0.65) {
    const grassBlend = clamp(1 - (depth - 0.24) / 0.41, 0, 1);
    r = lerp(r, 0.25, grassBlend * 0.45);
    g = lerp(g, 0.44, grassBlend * 0.45);
    b = lerp(b, 0.16, grassBlend * 0.45);
  }

  // Distinct depth-strata banding + rock grain for strong 3D depth perception in tunnels
  const band = Math.sin(depth * 2.8 + (wx + wz) * 0.4) * 0.085;
  const grain = (noise - 0.5) * 0.11;
  const bedrockTint = depth >= BEDROCK_DEPTH - 0.8 ? 0.68 : 1.0;

  outColors[offset] = clamp((r + band + grain) * bedrockTint, 0.05, 0.98);
  outColors[offset + 1] = clamp((g + band * 0.9 + grain) * bedrockTint, 0.05, 0.98);
  outColors[offset + 2] = clamp((b + band * 0.8 + grain) * bedrockTint, 0.05, 0.98);
}

export class VoxelWorld {
  readonly gridX = GRID_X;
  readonly gridY = GRID_Y;
  readonly gridZ = GRID_Z;
  readonly voxelSize = VOXEL_SIZE;
  readonly chunkCount = CHUNK_COUNT;

  private readonly density: Float32Array;
  private readonly dirtyChunks = new Uint8Array(CHUNK_COUNT);
  private dirtyFlag = false;
  // Reusable growable scratch buffers for zero-churn Surface Nets chunk meshing & raycasting
  private readonly scratchCellToVert: Int32Array;
  private readonly scratchCornerVals = new Float32Array(8);
  private readonly scratchRaycastGrad: MutableVec3 = { x: 0, y: -1, z: 0 };
  private scratchSmoothPositions = new Float32Array(1024 * 3);
  private scratchSmoothColors = new Float32Array(1024 * 3);
  private scratchFlatPositions = new Float32Array(4096 * 3);
  private scratchFlatNormals = new Float32Array(4096 * 3);
  private scratchFlatColors = new Float32Array(4096 * 3);

  constructor() {
    this.density = new Float32Array(GRID_X * GRID_Y * GRID_Z);
    this.scratchCellToVert = new Int32Array(
      (CHUNK_SIZE_X + 1) * (CHUNK_SIZE_Z + 1) * (CHUNK_HEIGHT_CELLS + 1),
    );
    this.reset();
  }

  reset(): void {
    for (let iy = 0; iy < GRID_Y; iy += 1) {
      // Zero crossing sits cleanly at iy = SURFACE_Y_INDEX (world y = 0)
      const val = clamp(SURFACE_Y_INDEX - iy, -1.5, 1.5);
      for (let iz = 0; iz < GRID_Z; iz += 1) {
        for (let ix = 0; ix < GRID_X; ix += 1) {
          this.density[this.indexOf(ix, iy, iz)] = val;
        }
      }
    }
    this.markAllChunksDirty();
  }

  markAllChunksDirty(): void {
    this.dirtyChunks.fill(1);
    this.dirtyFlag = true;
  }

  getChunkIndexAtWorld(wx: number, wy: number, wz: number): number {
    const gx = clamp(Math.floor(this.worldToGridX(wx)), 0, CELLS_X - 1);
    const gy = clamp(Math.floor(this.worldToGridY(wy)), 0, MAX_CELL_Y - 1);
    const gz = clamp(Math.floor(this.worldToGridZ(wz)), 0, CELLS_Z - 1);
    const cx = Math.floor(gx / CHUNK_SIZE_X);
    const cy = Math.floor(gy / CHUNK_HEIGHT_CELLS);
    const cz = Math.floor(gz / CHUNK_SIZE_Z);
    return cx + CHUNKS_X * (cz + CHUNKS_Z * cy);
  }

  getChunkWorldBounds(chunkIndex: number): {
    readonly minX: number;
    readonly minY: number;
    readonly minZ: number;
    readonly maxX: number;
    readonly maxY: number;
    readonly maxZ: number;
  } {
    const chunkY = Math.floor(chunkIndex / CHUNKS_XZ);
    const rem = chunkIndex - chunkY * CHUNKS_XZ;
    const chunkZ = Math.floor(rem / CHUNKS_X);
    const chunkX = rem - chunkZ * CHUNKS_X;

    const startX = chunkX * CHUNK_SIZE_X;
    const endX = Math.min(CELLS_X - 1, startX + CHUNK_SIZE_X - 1);
    const startY = chunkY * CHUNK_HEIGHT_CELLS;
    const endY = Math.min(MAX_CELL_Y - 1, startY + CHUNK_HEIGHT_CELLS - 1);
    const startZ = chunkZ * CHUNK_SIZE_Z;
    const endZ = Math.min(CELLS_Z - 1, startZ + CHUNK_SIZE_Z - 1);

    const vertMinX = Math.max(0, startX - 1);
    const vertMinY = Math.max(0, startY - 1);
    const vertMinZ = Math.max(0, startZ - 1);

    return {
      minX: this.gridToWorldX(vertMinX),
      minY: this.gridToWorldY(vertMinY),
      minZ: this.gridToWorldZ(vertMinZ),
      maxX: this.gridToWorldX(endX + 1),
      maxY: this.gridToWorldY(endY + 1),
      maxZ: this.gridToWorldZ(endZ + 1),
    };
  }

  indexOf(ix: number, iy: number, iz: number): number {
    return ix + GRID_X * (iz + GRID_Z * iy);
  }

  gridToWorldX(gx: number): number {
    return gx * VOXEL_SIZE - HALF_GRID_X_WORLD;
  }

  gridToWorldY(gy: number): number {
    return (gy - SURFACE_Y_INDEX) * VOXEL_SIZE;
  }

  gridToWorldZ(gz: number): number {
    return gz * VOXEL_SIZE - HALF_GRID_Z_WORLD;
  }

  worldToGridX(wx: number): number {
    return (wx + HALF_GRID_X_WORLD) / VOXEL_SIZE;
  }

  worldToGridY(wy: number): number {
    return wy / VOXEL_SIZE + SURFACE_Y_INDEX;
  }

  worldToGridZ(wz: number): number {
    return (wz + HALF_GRID_Z_WORLD) / VOXEL_SIZE;
  }

  isInsideDigZone(wx: number, wz: number): boolean {
    return Math.abs(wx) <= DIG_HALF_EXTENT && Math.abs(wz) <= DIG_HALF_EXTENT;
  }

  getDensityAtGrid(ix: number, iy: number, iz: number): number {
    if (iy >= GRID_Y) {
      return -1.5;
    }
    if (iy < 0) {
      return 1.5;
    }
    const cx = clamp(ix, 0, GRID_X - 1);
    const cz = clamp(iz, 0, GRID_Z - 1);
    return this.density[this.indexOf(cx, iy, cz)] ?? 1.5;
  }

  sampleDensity(wx: number, wy: number, wz: number): number {
    // Above the highest voxel layer is open sky
    const gy = this.worldToGridY(wy);
    if (gy >= GRID_Y - 1) {
      return -1.5;
    }
    // Below bottom of world is impenetrable bedrock
    if (gy <= 0) {
      return 1.5;
    }

    // Outside the voxel pit footprint, terrain is flat solid backyard ground at y = 0
    const gx = this.worldToGridX(wx);
    const gz = this.worldToGridZ(wz);
    if (gx < 0 || gx >= GRID_X - 1 || gz < 0 || gz >= GRID_Z - 1) {
      return clamp(-wy / VOXEL_SIZE, -1.5, 1.5);
    }

    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const z0 = Math.floor(gz);
    const tx = gx - x0;
    const ty = gy - y0;
    const tz = gz - z0;

    const density = this.density;
    const baseIdx = x0 + GRID_X * (z0 + GRID_Z * y0);
    const c000 = density[baseIdx] ?? 1.5;
    const c100 = density[baseIdx + 1] ?? 1.5;
    const c010 = density[baseIdx + STRIDE_Y] ?? 1.5;
    const c110 = density[baseIdx + STRIDE_Y + 1] ?? 1.5;
    const c001 = density[baseIdx + GRID_X] ?? 1.5;
    const c101 = density[baseIdx + GRID_X + 1] ?? 1.5;
    const c011 = density[baseIdx + STRIDE_Y + GRID_X] ?? 1.5;
    const c111 = density[baseIdx + STRIDE_Y + GRID_X + 1] ?? 1.5;

    const x00 = lerp(c000, c100, tx);
    const x10 = lerp(c010, c110, tx);
    const x01 = lerp(c001, c101, tx);
    const x11 = lerp(c011, c111, tx);

    const y0v = lerp(x00, x10, ty);
    const y1v = lerp(x01, x11, ty);

    return lerp(y0v, y1v, tz);
  }

  sampleGradientInto(wx: number, wy: number, wz: number, out: MutableVec3): void {
    const eps = 0.22;
    const dx = this.sampleDensity(wx + eps, wy, wz) - this.sampleDensity(wx - eps, wy, wz);
    const dy = this.sampleDensity(wx, wy + eps, wz) - this.sampleDensity(wx, wy - eps, wz);
    const dz = this.sampleDensity(wx, wy, wz + eps) - this.sampleDensity(wx, wy, wz - eps);
    const lenSq = dx * dx + dy * dy + dz * dz;
    if (lenSq < 1e-10) {
      out.x = 0;
      out.y = -1;
      out.z = 0;
      return;
    }
    const invLen = 1 / Math.sqrt(lenSq);
    out.x = dx * invLen;
    out.y = dy * invLen;
    out.z = dz * invLen;
  }

  sampleGradient(wx: number, wy: number, wz: number): Vec3 {
    const out: MutableVec3 = { x: 0, y: -1, z: 0 };
    this.sampleGradientInto(wx, wy, wz, out);
    return out;
  }

  raycastTerrainInto(
    originX: number,
    originY: number,
    originZ: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    maxDistance: number,
    out: MutableTerrainRaycastHit,
  ): boolean {
    const dirLen = Math.hypot(dirX, dirY, dirZ);
    if (dirLen < 1e-6 || maxDistance <= 0) {
      return false;
    }
    const dx = dirX / dirLen;
    const dy = dirY / dirLen;
    const dz = dirZ / dirLen;

    const step = 0.14;
    let prevT = 0;
    let prevD = this.sampleDensity(originX, originY, originZ);

    while (prevT < maxDistance) {
      const clampedT = Math.min(prevT + step, maxDistance);
      const px = originX + dx * clampedT;
      const py = originY + dy * clampedT;
      const pz = originZ + dz * clampedT;
      const d = this.sampleDensity(px, py, pz);

      if (d > 0 && prevD <= 0) {
        // Refine zero-crossing with 5 binary search iterations
        let lo = prevT;
        let hi = clampedT;
        for (let iter = 0; iter < 5; iter += 1) {
          const mid = (lo + hi) * 0.5;
          const md = this.sampleDensity(originX + dx * mid, originY + dy * mid, originZ + dz * mid);
          if (md > 0) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        const hitT = (lo + hi) * 0.5;
        const hx = originX + dx * hitT;
        const hy = originY + dy * hitT;
        const hz = originZ + dz * hitT;
        const grad = this.scratchRaycastGrad;
        this.sampleGradientInto(hx, hy, hz, grad);
        const depth = Math.max(0, -hy);
        out.point.x = hx;
        out.point.y = hy;
        out.point.z = hz;
        out.normal.x = -grad.x;
        out.normal.y = -grad.y;
        out.normal.z = -grad.z;
        out.distance = hitT;
        out.depth = depth;
        out.stratum = getStratumAtDepth(depth);
        out.insideDigZone = this.isInsideDigZone(hx, hz);
        out.isBedrock = depth >= BEDROCK_DEPTH;
        return true;
      }

      prevT = clampedT;
      prevD = d;
    }

    return false;
  }

  raycastTerrain(origin: Vec3, direction: Vec3, maxDistance: number): TerrainRaycastHit | null {
    const out: MutableTerrainRaycastHit = {
      point: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
      distance: 0,
      depth: 0,
      stratum: getStratumAtDepth(0),
      insideDigZone: false,
      isBedrock: false,
    };
    const hit = this.raycastTerrainInto(
      origin.x,
      origin.y,
      origin.z,
      direction.x,
      direction.y,
      direction.z,
      maxDistance,
      out,
    );
    return hit ? out : null;
  }

  carveSphere(
    wx: number,
    wy: number,
    wz: number,
    radius: number,
    maxHardness: number,
    ignoreHardness = false,
  ): CarveResult {
    const centerDepth = Math.max(0, -wy);
    const centerStratum = getStratumAtDepth(centerDepth);

    if (!this.isInsideDigZone(wx, wz)) {
      return {
        dugVolume: 0,
        blockedByHardness: false,
        requiredHardness: centerStratum.hardness,
        hitBedrock: false,
        outsideDigZone: true,
        stratum: centerStratum,
        dirtyChunks: [],
      };
    }

    if (centerDepth >= BEDROCK_DEPTH) {
      return {
        dugVolume: 0,
        blockedByHardness: false,
        requiredHardness: centerStratum.hardness,
        hitBedrock: true,
        outsideDigZone: false,
        stratum: centerStratum,
        dirtyChunks: [],
      };
    }

    if (!ignoreHardness && centerStratum.hardness > maxHardness) {
      return {
        dugVolume: 0,
        blockedByHardness: true,
        requiredHardness: centerStratum.hardness,
        hitBedrock: false,
        outsideDigZone: false,
        stratum: centerStratum,
        dirtyChunks: [],
      };
    }

    const rCells = Math.ceil((radius + VOXEL_SIZE) / VOXEL_SIZE);
    const gxCenter = this.worldToGridX(wx);
    const gyCenter = this.worldToGridY(wy);
    const gzCenter = this.worldToGridZ(wz);

    // Keep outer 1-voxel perimeter wall intact so tunnels stay cleanly bounded
    const minIx = clamp(Math.floor(gxCenter - rCells), 1, GRID_X - 2);
    const maxIx = clamp(Math.ceil(gxCenter + rCells), 1, GRID_X - 2);
    const minIy = clamp(Math.floor(gyCenter - rCells), 1, GRID_Y - 2);
    const maxIy = clamp(Math.ceil(gyCenter + rCells), 1, GRID_Y - 2);
    const minIz = clamp(Math.floor(gzCenter - rCells), 1, GRID_Z - 2);
    const maxIz = clamp(Math.ceil(gzCenter + rCells), 1, GRID_Z - 2);

    let dugVolume = 0;
    let hitBedrock = false;
    let blockedByHardness = false;
    let highestBlockedHardness = centerStratum.hardness;
    let modMinIx = GRID_X;
    let modMaxIx = -1;
    let modMinIy = GRID_Y;
    let modMaxIy = -1;
    let modMinIz = GRID_Z;
    let modMaxIz = -1;

    for (let iy = minIy; iy <= maxIy; iy += 1) {
      const py = this.gridToWorldY(iy);
      const depth = Math.max(0, -py);
      if (depth >= BEDROCK_DEPTH) {
        hitBedrock = true;
        continue;
      }
      const stratum = getStratumAtDepth(depth);
      if (!ignoreHardness && stratum.hardness > maxHardness) {
        blockedByHardness = true;
        highestBlockedHardness = Math.max(highestBlockedHardness, stratum.hardness);
        continue;
      }

      const maxDist = radius + VOXEL_SIZE * 0.45;
      const maxDistSq = maxDist * maxDist;
      const dy = py - wy;
      const dySq = dy * dy;

      for (let iz = minIz; iz <= maxIz; iz += 1) {
        const pz = this.gridToWorldZ(iz);
        if (Math.abs(pz) > DIG_HALF_EXTENT + PIT_CARVE_MARGIN) {
          continue;
        }
        const dz = pz - wz;
        const dyzSq = dySq + dz * dz;
        if (dyzSq >= maxDistSq) {
          continue;
        }
        for (let ix = minIx; ix <= maxIx; ix += 1) {
          const px = this.gridToWorldX(ix);
          if (Math.abs(px) > DIG_HALF_EXTENT + PIT_CARVE_MARGIN) {
            continue;
          }

          const dx = px - wx;
          const distSq = dx * dx + dyzSq;
          if (distSq >= maxDistSq) {
            continue;
          }
          const dist = Math.sqrt(distSq);

          const idx = this.indexOf(ix, iy, iz);
          const oldVal = this.density[idx] ?? 0;
          // Signed distance to carved sphere: negative inside sphere, positive outside
          const sphereVal = (dist - radius) / VOXEL_SIZE;
          const clampedNext = clamp(Math.min(oldVal, sphereVal), -1.5, 1.5);
          if (clampedNext < oldVal - 1e-4) {
            this.density[idx] = clampedNext;
            if (oldVal > 0) {
              dugVolume += Math.max(0, Math.min(oldVal, oldVal - clampedNext));
            }
            if (ix < modMinIx) modMinIx = ix;
            if (ix > modMaxIx) modMaxIx = ix;
            if (iy < modMinIy) modMinIy = iy;
            if (iy > modMaxIy) modMaxIy = iy;
            if (iz < modMinIz) modMinIz = iz;
            if (iz > modMaxIz) modMaxIz = iz;
          }
        }
      }
    }

    const dirtyChunks: number[] = [];
    if (modMaxIx >= modMinIx) {
      const minCx = clamp(Math.floor(Math.max(0, modMinIx - 1) / CHUNK_SIZE_X), 0, CHUNKS_X - 1);
      const maxCx = clamp(
        Math.floor(Math.min(CELLS_X - 1, modMaxIx + 1) / CHUNK_SIZE_X),
        0,
        CHUNKS_X - 1,
      );
      const minCy = clamp(
        Math.floor(Math.max(0, modMinIy - 1) / CHUNK_HEIGHT_CELLS),
        0,
        CHUNKS_Y - 1,
      );
      const maxCy = clamp(
        Math.floor(Math.min(MAX_CELL_Y - 1, modMaxIy + 1) / CHUNK_HEIGHT_CELLS),
        0,
        CHUNKS_Y - 1,
      );
      const minCz = clamp(Math.floor(Math.max(0, modMinIz - 1) / CHUNK_SIZE_Z), 0, CHUNKS_Z - 1);
      const maxCz = clamp(
        Math.floor(Math.min(CELLS_Z - 1, modMaxIz + 1) / CHUNK_SIZE_Z),
        0,
        CHUNKS_Z - 1,
      );
      for (let cy = minCy; cy <= maxCy; cy += 1) {
        for (let cz = minCz; cz <= maxCz; cz += 1) {
          for (let cx = minCx; cx <= maxCx; cx += 1) {
            const cIdx = cx + CHUNKS_X * (cz + CHUNKS_Z * cy);
            this.dirtyChunks[cIdx] = 1;
            dirtyChunks.push(cIdx);
          }
        }
      }
      this.dirtyFlag = true;
    }

    return {
      dugVolume,
      blockedByHardness: dugVolume === 0 && blockedByHardness,
      requiredHardness: highestBlockedHardness,
      hitBedrock: dugVolume === 0 && hitBedrock,
      outsideDigZone: false,
      stratum: centerStratum,
      dirtyChunks,
    };
  }

  hasDirtyChunks(): boolean {
    return this.dirtyFlag;
  }

  consumeDirtyChunks(maxCount = CHUNK_COUNT): number[] {
    if (!this.dirtyFlag) {
      return [];
    }
    const limit = Number.isFinite(maxCount) ? Math.max(0, Math.floor(maxCount)) : CHUNK_COUNT;
    if (limit === 0) {
      return [];
    }
    const out: number[] = [];
    let remainingDirty = false;
    for (let c = 0; c < CHUNK_COUNT; c += 1) {
      if (this.dirtyChunks[c] !== 0) {
        if (out.length < limit) {
          this.dirtyChunks[c] = 0;
          out.push(c);
        } else {
          remainingDirty = true;
          break;
        }
      }
    }
    this.dirtyFlag = remainingDirty;
    return out;
  }

  exportDensityBytes(): Uint8Array {
    const bytes = new Uint8Array(this.density.length);
    for (let i = 0; i < this.density.length; i += 1) {
      const val = this.density[i] ?? 0;
      const normalized = clamp((val + 1.5) / 3.0, 0, 1);
      bytes[i] = Math.round(normalized * 255);
    }
    return bytes;
  }

  importDensityBytes(bytes: Uint8Array): boolean {
    if (bytes.length !== this.density.length) {
      return false;
    }
    for (let i = 0; i < this.density.length; i += 1) {
      const b = bytes[i] ?? 0;
      this.density[i] = (b / 255) * 3.0 - 1.5;
    }
    this.markAllChunksDirty();
    return true;
  }

  /**
   * Builds watertight, single-pass flat-shaded Surface Nets mesh geometry for a vertical chunk.
   * Precomputes exact Babylon.js left-handed outward face normals so callers can upload directly
   * without calling ComputeNormals() or convertToFlatShadedMesh().
   */
  buildChunkGeometry(chunkIndex: number): ChunkGeometry {
    return this.buildChunkGeometryInternal(chunkIndex, true);
  }

  /**
   * Zero-copy scratch-backed view of chunk geometry (`subarray`) intended for
   * synchronous GPU upload followed by `clearCachedData()`. Invalidated on the next call.
   */
  buildChunkGeometryView(chunkIndex: number): ChunkGeometry {
    return this.buildChunkGeometryInternal(chunkIndex, false);
  }

  private buildChunkGeometryInternal(chunkIndex: number, copyBuffers: boolean): ChunkGeometry {
    const chunkY = Math.floor(chunkIndex / CHUNKS_XZ);
    const rem = chunkIndex - chunkY * CHUNKS_XZ;
    const chunkZ = Math.floor(rem / CHUNKS_X);
    const chunkX = rem - chunkZ * CHUNKS_X;

    const startX = chunkX * CHUNK_SIZE_X;
    const endX = Math.min(CELLS_X - 1, startX + CHUNK_SIZE_X - 1);
    const startY = chunkY * CHUNK_HEIGHT_CELLS;
    const endY = Math.min(MAX_CELL_Y - 1, startY + CHUNK_HEIGHT_CELLS - 1);
    const startZ = chunkZ * CHUNK_SIZE_Z;
    const endZ = Math.min(CELLS_Z - 1, startZ + CHUNK_SIZE_Z - 1);

    const vertMinX = Math.max(0, startX - 1);
    const vertMinY = Math.max(0, startY - 1);
    const vertMinZ = Math.max(0, startZ - 1);
    const vertSpanX = endX - vertMinX + 1;
    const vertSpanY = endY - vertMinY + 1;
    const vertSpanZ = endZ - vertMinZ + 1;

    const activeCells = vertSpanX * vertSpanZ * vertSpanY;
    const cellToVert = this.scratchCellToVert;
    cellToVert.fill(-1, 0, activeCells);

    const cellKey = (cx: number, cy: number, cz: number): number =>
      cx - vertMinX + vertSpanX * (cz - vertMinZ + vertSpanZ * (cy - vertMinY));

    const density = this.density;
    const cornerVals = this.scratchCornerVals;
    let smoothPositions = this.scratchSmoothPositions;
    let smoothColors = this.scratchSmoothColors;
    let smoothLen = 0;

    // 1. Place one smooth vertex inside every sign-changing voxel cell needed by this 3D chunk
    for (let cy = vertMinY; cy <= endY; cy += 1) {
      const rowY = cy * STRIDE_Y;
      for (let cz = vertMinZ; cz <= endZ; cz += 1) {
        const rowYZ = rowY + cz * GRID_X;
        for (let cx = vertMinX; cx <= endX; cx += 1) {
          const baseIdx = rowYZ + cx;
          const d0 = density[baseIdx] ?? 1.5;
          const d1 = density[baseIdx + 1] ?? 1.5;
          const d2 = density[baseIdx + STRIDE_Y] ?? 1.5;
          const d3 = density[baseIdx + STRIDE_Y + 1] ?? 1.5;
          const d4 = density[baseIdx + GRID_X] ?? 1.5;
          const d5 = density[baseIdx + GRID_X + 1] ?? 1.5;
          const d6 = density[baseIdx + STRIDE_Y + GRID_X] ?? 1.5;
          const d7 = density[baseIdx + STRIDE_Y + GRID_X + 1] ?? 1.5;

          const mask =
            (d0 > 0 ? 1 : 0) |
            (d1 > 0 ? 2 : 0) |
            (d2 > 0 ? 4 : 0) |
            (d3 > 0 ? 8 : 0) |
            (d4 > 0 ? 16 : 0) |
            (d5 > 0 ? 32 : 0) |
            (d6 > 0 ? 64 : 0) |
            (d7 > 0 ? 128 : 0);

          if (mask === 0 || mask === 255) {
            continue;
          }

          cornerVals[0] = d0;
          cornerVals[1] = d1;
          cornerVals[2] = d2;
          cornerVals[3] = d3;
          cornerVals[4] = d4;
          cornerVals[5] = d5;
          cornerVals[6] = d6;
          cornerVals[7] = d7;

          let sumX = 0;
          let sumY = 0;
          let sumZ = 0;
          let crossings = 0;

          for (const edge of CELL_EDGES) {
            const a = edge[0];
            const b = edge[1];
            const da = cornerVals[a] ?? 0;
            const db = cornerVals[b] ?? 0;
            if (da > 0 === db > 0) {
              continue;
            }
            const oa = CELL_CORNER_OFFSETS[a];
            const ob = CELL_CORNER_OFFSETS[b];
            if (!oa || !ob) continue;
            const denom = da - db;
            const t = Math.abs(denom) > 1e-6 ? clamp(da / denom, 0, 1) : 0.5;
            sumX += oa[0] + (ob[0] - oa[0]) * t;
            sumY += oa[1] + (ob[1] - oa[1]) * t;
            sumZ += oa[2] + (ob[2] - oa[2]) * t;
            crossings += 1;
          }

          if (crossings === 0) {
            continue;
          }

          const vx = this.gridToWorldX(cx + sumX / crossings);
          const vy = this.gridToWorldY(cy + sumY / crossings);
          const vz = this.gridToWorldZ(cz + sumZ / crossings);

          if (smoothLen + 3 > smoothPositions.length) {
            smoothPositions = growFloat32(smoothPositions, smoothLen + 3);
            smoothColors = growFloat32(smoothColors, smoothLen + 3);
            this.scratchSmoothPositions = smoothPositions;
            this.scratchSmoothColors = smoothColors;
          }

          const vertIndex = smoothLen / 3;
          smoothPositions[smoothLen] = vx;
          smoothPositions[smoothLen + 1] = vy;
          smoothPositions[smoothLen + 2] = vz;

          writeTerrainVertexColor(vx, vy, vz, cx, cy, cz, smoothColors, smoothLen);
          smoothLen += 3;
          cellToVert[cellKey(cx, cy, cz)] = vertIndex;
        }
      }
    }

    let flatPositions = this.scratchFlatPositions;
    let flatNormals = this.scratchFlatNormals;
    let flatColors = this.scratchFlatColors;
    let flatLen = 0;

    const emitFlatTriangle = (i0: number, i1: number, i2: number): void => {
      const p0 = i0 * 3;
      const p1 = i1 * 3;
      const p2 = i2 * 3;

      const x0 = smoothPositions[p0] ?? 0;
      const y0 = smoothPositions[p0 + 1] ?? 0;
      const z0 = smoothPositions[p0 + 2] ?? 0;
      const x1 = smoothPositions[p1] ?? 0;
      const y1 = smoothPositions[p1 + 1] ?? 0;
      const z1 = smoothPositions[p1 + 2] ?? 0;
      const x2 = smoothPositions[p2] ?? 0;
      const y2 = smoothPositions[p2 + 1] ?? 0;
      const z2 = smoothPositions[p2 + 2] ?? 0;

      // Exact Babylon.js left-handed face normal: normalize(cross(p0 - p1, p2 - p1))
      const ax = x0 - x1;
      const ay = y0 - y1;
      const az = z0 - z1;
      const bx = x2 - x1;
      const by = y2 - y1;
      const bz = z2 - z1;
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      const lenSq = nx * nx + ny * ny + nz * nz;
      if (lenSq > 1e-12) {
        const inv = 1 / Math.sqrt(lenSq);
        nx *= inv;
        ny *= inv;
        nz *= inv;
      } else {
        nx = 0;
        ny = 1;
        nz = 0;
      }

      if (flatLen + 9 > flatPositions.length) {
        flatPositions = growFloat32(flatPositions, flatLen + 9);
        flatNormals = growFloat32(flatNormals, flatLen + 9);
        flatColors = growFloat32(flatColors, flatLen + 9);
        this.scratchFlatPositions = flatPositions;
        this.scratchFlatNormals = flatNormals;
        this.scratchFlatColors = flatColors;
      }

      const o = flatLen;
      flatPositions[o] = x0;
      flatPositions[o + 1] = y0;
      flatPositions[o + 2] = z0;
      flatPositions[o + 3] = x1;
      flatPositions[o + 4] = y1;
      flatPositions[o + 5] = z1;
      flatPositions[o + 6] = x2;
      flatPositions[o + 7] = y2;
      flatPositions[o + 8] = z2;

      flatNormals[o] = nx;
      flatNormals[o + 1] = ny;
      flatNormals[o + 2] = nz;
      flatNormals[o + 3] = nx;
      flatNormals[o + 4] = ny;
      flatNormals[o + 5] = nz;
      flatNormals[o + 6] = nx;
      flatNormals[o + 7] = ny;
      flatNormals[o + 8] = nz;

      flatColors[o] = smoothColors[p0] ?? 1;
      flatColors[o + 1] = smoothColors[p0 + 1] ?? 1;
      flatColors[o + 2] = smoothColors[p0 + 2] ?? 1;
      flatColors[o + 3] = smoothColors[p1] ?? 1;
      flatColors[o + 4] = smoothColors[p1 + 1] ?? 1;
      flatColors[o + 5] = smoothColors[p1 + 2] ?? 1;
      flatColors[o + 6] = smoothColors[p2] ?? 1;
      flatColors[o + 7] = smoothColors[p2 + 1] ?? 1;
      flatColors[o + 8] = smoothColors[p2 + 2] ?? 1;

      flatLen = o + 9;
    };

    const emitQuad = (v0: number, v1: number, v2: number, v3: number, flip: boolean): void => {
      if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
        return;
      }
      if (!flip) {
        emitFlatTriangle(v0, v1, v2);
        emitFlatTriangle(v0, v2, v3);
      } else {
        emitFlatTriangle(v0, v2, v1);
        emitFlatTriangle(v0, v3, v2);
      }
    };

    // 2. Emit watertight flat-shaded quads for every sign-changing interior grid edge owned by this 3D chunk
    for (let iy = startY; iy <= endY; iy += 1) {
      const rowY = iy * STRIDE_Y;
      for (let iz = startZ; iz <= endZ; iz += 1) {
        const rowYZ = rowY + iz * GRID_X;
        for (let ix = startX; ix <= endX; ix += 1) {
          const baseIdx = rowYZ + ix;
          const d0 = density[baseIdx] ?? 1.5;
          const solid0 = d0 > 0;

          // Y-edge: (ix, iy, iz) -> (ix, iy + 1, iz)
          if (ix > 0 && ix < CELLS_X && iz > 0 && iz < CELLS_Z && iy < MAX_CELL_Y) {
            const dY = density[baseIdx + STRIDE_Y] ?? 1.5;
            const solidY = dY > 0;
            if (solid0 !== solidY) {
              const c0 = cellToVert[cellKey(ix - 1, iy, iz - 1)] ?? -1;
              const c1 = cellToVert[cellKey(ix, iy, iz - 1)] ?? -1;
              const c2 = cellToVert[cellKey(ix, iy, iz)] ?? -1;
              const c3 = cellToVert[cellKey(ix - 1, iy, iz)] ?? -1;
              // solid0 -> outward +Y (flip = false); solidY -> outward -Y (flip = true)
              emitQuad(c0, c1, c2, c3, !solid0);
            }
          }

          // X-edge: (ix, iy, iz) -> (ix + 1, iy, iz)
          if (ix < CELLS_X && iy > 0 && iz > 0 && iz < CELLS_Z) {
            const dX = density[baseIdx + 1] ?? 1.5;
            const solidX = dX > 0;
            if (solid0 !== solidX) {
              const c0 = cellToVert[cellKey(ix, iy - 1, iz - 1)] ?? -1;
              const c1 = cellToVert[cellKey(ix, iy, iz - 1)] ?? -1;
              const c2 = cellToVert[cellKey(ix, iy, iz)] ?? -1;
              const c3 = cellToVert[cellKey(ix, iy - 1, iz)] ?? -1;
              // solid0 -> outward +X (flip = true); solidX -> outward -X (flip = false)
              emitQuad(c0, c1, c2, c3, solid0);
            }
          }

          // Z-edge: (ix, iy, iz) -> (ix, iy, iz + 1)
          if (iz < CELLS_Z && ix > 0 && ix < CELLS_X && iy > 0) {
            const dZ = density[baseIdx + GRID_X] ?? 1.5;
            const solidZ = dZ > 0;
            if (solid0 !== solidZ) {
              const c0 = cellToVert[cellKey(ix - 1, iy - 1, iz)] ?? -1;
              const c1 = cellToVert[cellKey(ix, iy - 1, iz)] ?? -1;
              const c2 = cellToVert[cellKey(ix, iy, iz)] ?? -1;
              const c3 = cellToVert[cellKey(ix - 1, iy, iz)] ?? -1;
              // solid0 -> outward +Z (flip = true); solidZ -> outward -Z (flip = false)
              emitQuad(c0, c1, c2, c3, solid0);
            }
          }
        }
      }
    }

    return {
      chunkIndex,
      positions: copyBuffers ? flatPositions.slice(0, flatLen) : flatPositions.subarray(0, flatLen),
      normals: copyBuffers ? flatNormals.slice(0, flatLen) : flatNormals.subarray(0, flatLen),
      indices: EMPTY_INDICES,
      colors: copyBuffers ? flatColors.slice(0, flatLen) : flatColors.subarray(0, flatLen),
      triangleCount: flatLen / 9,
    };
  }
}
