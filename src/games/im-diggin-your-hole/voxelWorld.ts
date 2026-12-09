import {
  BEDROCK_DEPTH,
  CHUNK_HEIGHT_CELLS,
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
const MAX_CELL_Y = GRID_Y - 1;
const CHUNK_COUNT = Math.ceil(MAX_CELL_Y / CHUNK_HEIGHT_CELLS);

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

function pushTerrainVertexColor(
  wx: number,
  wy: number,
  wz: number,
  cx: number,
  cy: number,
  cz: number,
  outColors: number[],
): void {
  const depth = Math.max(0, -wy);
  const noise = cellNoiseHash(cx, cy, cz);

  // Surface backyard lawn with subtle mowing stripes and chalk dig-zone tint
  if (depth < 0.24) {
    const stripe = Math.floor((wx + 20) / 1.7) % 2 === 0 ? 0.035 : -0.025;
    const edgeDist = Math.max(Math.abs(wx), Math.abs(wz));
    const isChalkLine = Math.abs(edgeDist - DIG_HALF_EXTENT) < 0.16;
    if (isChalkLine) {
      outColors.push(0.86, 0.88, 0.72, 1);
      return;
    }
    outColors.push(
      clamp(0.24 + stripe + (noise - 0.5) * 0.05, 0.08, 0.95),
      clamp(0.56 + stripe + (noise - 0.5) * 0.07, 0.15, 0.95),
      clamp(0.18 + (noise - 0.5) * 0.04, 0.06, 0.9),
      1,
    );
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

  outColors.push(
    clamp((r + band + grain) * bedrockTint, 0.05, 0.98),
    clamp((g + band * 0.9 + grain) * bedrockTint, 0.05, 0.98),
    clamp((b + band * 0.8 + grain) * bedrockTint, 0.05, 0.98),
    1,
  );
}

export class VoxelWorld {
  readonly gridX = GRID_X;
  readonly gridY = GRID_Y;
  readonly gridZ = GRID_Z;
  readonly voxelSize = VOXEL_SIZE;
  readonly chunkCount = CHUNK_COUNT;

  private readonly density: Float32Array;
  private readonly dirtyChunks = new Set<number>();
  // Reusable scratch buffers for zero-churn Surface Nets chunk meshing & raycasting
  private readonly scratchCellToVert: Int32Array;
  private readonly scratchCornerVals = new Float32Array(8);
  private readonly scratchRaycastGrad: MutableVec3 = { x: 0, y: -1, z: 0 };

  constructor() {
    this.density = new Float32Array(GRID_X * GRID_Y * GRID_Z);
    this.scratchCellToVert = new Int32Array((GRID_X - 1) * (GRID_Z - 1) * (CHUNK_HEIGHT_CELLS + 2));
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
    this.dirtyChunks.clear();
    for (let c = 0; c < CHUNK_COUNT; c += 1) {
      this.dirtyChunks.add(c);
    }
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

    const c000 = this.getDensityAtGrid(x0, y0, z0);
    const c100 = this.getDensityAtGrid(x0 + 1, y0, z0);
    const c010 = this.getDensityAtGrid(x0, y0 + 1, z0);
    const c110 = this.getDensityAtGrid(x0 + 1, y0 + 1, z0);
    const c001 = this.getDensityAtGrid(x0, y0, z0 + 1);
    const c101 = this.getDensityAtGrid(x0 + 1, y0, z0 + 1);
    const c011 = this.getDensityAtGrid(x0, y0 + 1, z0 + 1);
    const c111 = this.getDensityAtGrid(x0 + 1, y0 + 1, z0 + 1);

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

    for (let t = step; t <= maxDistance + step * 0.5; t += step) {
      const clampedT = Math.min(t, maxDistance);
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
    const touchedChunks = new Set<number>();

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
            // Mark affected vertical chunks dirty (neighbor cells iy-1 and iy)
            const cA = clamp(Math.floor(iy / CHUNK_HEIGHT_CELLS), 0, CHUNK_COUNT - 1);
            const cB = clamp(
              Math.floor(Math.max(0, iy - 1) / CHUNK_HEIGHT_CELLS),
              0,
              CHUNK_COUNT - 1,
            );
            const cC = clamp(
              Math.floor(Math.min(MAX_CELL_Y - 1, iy + 1) / CHUNK_HEIGHT_CELLS),
              0,
              CHUNK_COUNT - 1,
            );
            touchedChunks.add(cA);
            touchedChunks.add(cB);
            touchedChunks.add(cC);
            this.dirtyChunks.add(cA);
            this.dirtyChunks.add(cB);
            this.dirtyChunks.add(cC);
          }
        }
      }
    }

    return {
      dugVolume,
      blockedByHardness: dugVolume === 0 && blockedByHardness,
      requiredHardness: highestBlockedHardness,
      hitBedrock: dugVolume === 0 && hitBedrock,
      outsideDigZone: false,
      stratum: centerStratum,
      dirtyChunks: Array.from(touchedChunks).sort((a, b) => a - b),
    };
  }

  consumeDirtyChunks(): number[] {
    const out = Array.from(this.dirtyChunks).sort((a, b) => a - b);
    this.dirtyChunks.clear();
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
    this.dirtyChunks.clear();
    for (let c = 0; c < CHUNK_COUNT; c += 1) {
      this.dirtyChunks.add(c);
    }
    return true;
  }

  /**
   * Builds watertight, single-pass flat-shaded Surface Nets mesh geometry for a vertical chunk.
   * Precomputes exact Babylon.js left-handed outward face normals so callers can upload directly
   * without calling ComputeNormals() or convertToFlatShadedMesh().
   */
  buildChunkGeometry(chunkIndex: number): ChunkGeometry {
    const startY = chunkIndex * CHUNK_HEIGHT_CELLS;
    const endY = Math.min(MAX_CELL_Y - 1, startY + CHUNK_HEIGHT_CELLS - 1);
    const vertMinY = Math.max(0, startY - 1);
    const vertSpanY = endY - vertMinY + 1;

    const cellsX = GRID_X - 1;
    const cellsZ = GRID_Z - 1;
    const activeCells = cellsX * cellsZ * vertSpanY;
    const cellToVert = this.scratchCellToVert;
    cellToVert.fill(-1, 0, activeCells);

    const cellKey = (cx: number, cy: number, cz: number): number =>
      cx + cellsX * (cz + cellsZ * (cy - vertMinY));

    const smoothPositions: number[] = [];
    const smoothColors: number[] = [];
    const cornerVals = this.scratchCornerVals;

    // 1. Place one smooth vertex inside every sign-changing voxel cell
    for (let cy = vertMinY; cy <= endY; cy += 1) {
      for (let cz = 0; cz < cellsZ; cz += 1) {
        for (let cx = 0; cx < cellsX; cx += 1) {
          let mask = 0;
          for (let i = 0; i < 8; i += 1) {
            const off = CELL_CORNER_OFFSETS[i];
            if (!off) continue;
            const d = this.getDensityAtGrid(cx + off[0], cy + off[1], cz + off[2]);
            cornerVals[i] = d;
            if (d > 0) {
              mask |= 1 << i;
            }
          }

          if (mask === 0 || mask === 255) {
            continue;
          }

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

          const vertIndex = smoothPositions.length / 3;
          smoothPositions.push(vx, vy, vz);

          pushTerrainVertexColor(vx, vy, vz, cx, cy, cz, smoothColors);
          cellToVert[cellKey(cx, cy, cz)] = vertIndex;
        }
      }
    }

    const flatPositions: number[] = [];
    const flatNormals: number[] = [];
    const flatColors: number[] = [];
    const flatIndices: number[] = [];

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

      const base = flatPositions.length / 3;
      flatPositions.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
      flatNormals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);

      const c0 = i0 * 4;
      const c1 = i1 * 4;
      const c2 = i2 * 4;
      flatColors.push(
        smoothColors[c0] ?? 1,
        smoothColors[c0 + 1] ?? 1,
        smoothColors[c0 + 2] ?? 1,
        1,
        smoothColors[c1] ?? 1,
        smoothColors[c1 + 1] ?? 1,
        smoothColors[c1 + 2] ?? 1,
        1,
        smoothColors[c2] ?? 1,
        smoothColors[c2 + 1] ?? 1,
        smoothColors[c2 + 2] ?? 1,
        1,
      );
      flatIndices.push(base, base + 1, base + 2);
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

    // 2. Emit watertight flat-shaded quads for every sign-changing interior grid edge owned by this chunk
    for (let iy = startY; iy <= endY; iy += 1) {
      for (let iz = 0; iz < GRID_Z; iz += 1) {
        for (let ix = 0; ix < GRID_X; ix += 1) {
          const d0 = this.getDensityAtGrid(ix, iy, iz);
          const solid0 = d0 > 0;

          // Y-edge: (ix, iy, iz) -> (ix, iy + 1, iz)
          if (ix > 0 && ix < cellsX && iz > 0 && iz < cellsZ && iy < MAX_CELL_Y) {
            const dY = this.getDensityAtGrid(ix, iy + 1, iz);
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
          if (ix < cellsX && iy > 0 && iz > 0 && iz < cellsZ) {
            const dX = this.getDensityAtGrid(ix + 1, iy, iz);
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
          if (iz < cellsZ && ix > 0 && ix < cellsX && iy > 0) {
            const dZ = this.getDensityAtGrid(ix, iy, iz + 1);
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
      positions: new Float32Array(flatPositions),
      normals: new Float32Array(flatNormals),
      indices: new Uint32Array(flatIndices),
      colors: new Float32Array(flatColors),
      triangleCount: flatIndices.length / 3,
    };
  }
}
