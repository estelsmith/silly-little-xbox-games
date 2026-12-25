import {
  CHUNK_COUNT,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  CHUNKS_X,
  CHUNKS_Z,
  GRID_X,
  GRID_Y,
  GRID_Z,
  VOXEL_SIZE,
  WORLD_SIZE_X,
  WORLD_SIZE_Y,
  WORLD_SIZE_Z,
} from "./constants.ts";
import {
  VoxelMaterial,
  type CarveSphereResult,
  type GridCoord,
  type Vec3,
  type VoxelRaycastHit,
  type VoxelWorldSnapshot,
} from "./types.ts";

export const PaletteId = {
  AsphaltDark: 0,
  AsphaltWet: 1,
  Gravel: 2,
  Grass: 3,
  WaterDeep: 4,
  WaterPool: 5,
  GlassCyan: 6,
  TimberDark: 7,
  TimberWarm: 8,
  BrickTerracotta: 9,
  BrickDark: 10,
  ConcreteWhite: 11,
  ConcreteGrey: 12,
  SteelDark: 13,
  SteelLight: 14,
  ContainerRed: 15,
  ContainerOlive: 16,
  ContainerBlue: 17,
  YardStripe: 18,
  FoliagePine: 19,
  FoliageHedge: 20,
  TrimCream: 21,
  TrimSlate: 22,
  StoneSeawall: 23,
} as const;

export type PaletteId = (typeof PaletteId)[keyof typeof PaletteId];

const PALETTE_RGB: readonly (readonly [number, number, number])[] = [
  [0.23, 0.25, 0.28], // 0 AsphaltDark
  [0.34, 0.36, 0.39], // 1 AsphaltWet
  [0.44, 0.39, 0.31], // 2 Gravel
  [0.31, 0.43, 0.24], // 3 Grass
  [0.12, 0.27, 0.38], // 4 WaterDeep
  [0.2, 0.58, 0.7], // 5 WaterPool
  [0.66, 0.82, 0.86], // 6 GlassCyan
  [0.36, 0.27, 0.19], // 7 TimberDark
  [0.64, 0.46, 0.28], // 8 TimberWarm
  [0.62, 0.26, 0.13], // 9 BrickTerracotta
  [0.48, 0.19, 0.09], // 10 BrickDark
  [0.9, 0.87, 0.82], // 11 ConcreteWhite
  [0.56, 0.57, 0.58], // 12 ConcreteGrey
  [0.24, 0.28, 0.33], // 13 SteelDark
  [0.52, 0.56, 0.6], // 14 SteelLight
  [0.72, 0.19, 0.16], // 15 ContainerRed
  [0.34, 0.43, 0.26], // 16 ContainerOlive
  [0.18, 0.36, 0.54], // 17 ContainerBlue
  [0.93, 0.78, 0.14], // 18 YardStripe
  [0.18, 0.31, 0.18], // 19 FoliagePine
  [0.25, 0.44, 0.22], // 20 FoliageHedge
  [0.82, 0.75, 0.63], // 21 TrimCream
  [0.25, 0.36, 0.46], // 22 TrimSlate
  [0.45, 0.46, 0.44], // 23 StoneSeawall
];

const FALLBACK_RGB: readonly [number, number, number] = [0.6, 0.6, 0.6];
const STRIDE_Y = GRID_X * GRID_Z;
const TOTAL_VOXELS = GRID_X * GRID_Y * GRID_Z;
const MAX_REPORTED_BROKEN_POSITIONS = 32;
const MAX_CARVE_RADIUS = 24;

const EMPTY_CARVE_RESULT: CarveSphereResult = Object.freeze({
  brokenCount: 0,
  dominantMaterial: VoxelMaterial.Air,
  dominantRgb: FALLBACK_RGB,
  brokenPositions: Object.freeze([]),
});

const NO_HIT: VoxelRaycastHit = Object.freeze({
  hit: false,
  point: { x: 0, y: 0, z: 0 },
  normal: { x: 0, y: 1, z: 0 },
  gx: 0,
  gy: 0,
  gz: 0,
  material: VoxelMaterial.Air,
  distance: 0,
});

export function getPaletteRgb(paletteId: number): readonly [number, number, number] {
  return PALETTE_RGB[paletteId] ?? FALLBACK_RGB;
}

export function getMaterialHardness(mat: VoxelMaterial): number {
  switch (mat) {
    case VoxelMaterial.Air:
      return 0;
    case VoxelMaterial.Glass:
    case VoxelMaterial.Foliage:
      return 1;
    case VoxelMaterial.Wood:
      return 2;
    case VoxelMaterial.Brick:
    case VoxelMaterial.Trim:
      return 3;
    case VoxelMaterial.Concrete:
      return 4;
    case VoxelMaterial.Steel:
      return 5;
    case VoxelMaterial.Ground:
    case VoxelMaterial.Water:
      return 99;
  }
}

export function getChunkIndex(chunkX: number, chunkZ: number): number {
  return chunkZ * CHUNKS_X + chunkX;
}

export function getChunkCoords(chunkIndex: number): {
  readonly chunkX: number;
  readonly chunkZ: number;
} {
  const chunkZ = Math.floor(chunkIndex / CHUNKS_X);
  const chunkX = chunkIndex - chunkZ * CHUNKS_X;
  return { chunkX, chunkZ };
}

export interface HollowBoxOptions {
  readonly roof?: boolean;
  readonly floor?: boolean;
  readonly roofMat?: VoxelMaterial;
  readonly roofPalette?: number;
  readonly floorMat?: VoxelMaterial;
  readonly floorPalette?: number;
}

export class VoxelWorld {
  readonly materials: Uint8Array = new Uint8Array(TOTAL_VOXELS);
  readonly paletteIds: Uint8Array = new Uint8Array(TOTAL_VOXELS);
  readonly dirtyChunks: Uint8Array = new Uint8Array(CHUNK_COUNT);

  clear(): void {
    this.materials.fill(VoxelMaterial.Air);
    this.paletteIds.fill(0);
    this.markAllChunksDirty();
  }

  isInBounds(gx: number, gy: number, gz: number): boolean {
    return gx >= 0 && gx < GRID_X && gy >= 0 && gy < GRID_Y && gz >= 0 && gz < GRID_Z;
  }

  worldToGrid(wx: number, wy: number, wz: number): GridCoord {
    return {
      gx: Math.floor(wx / VOXEL_SIZE),
      gy: Math.floor(wy / VOXEL_SIZE),
      gz: Math.floor(wz / VOXEL_SIZE),
    };
  }

  gridToWorldCenter(gx: number, gy: number, gz: number): Vec3 {
    return {
      x: (gx + 0.5) * VOXEL_SIZE,
      y: (gy + 0.5) * VOXEL_SIZE,
      z: (gz + 0.5) * VOXEL_SIZE,
    };
  }

  private voxelIndex(gx: number, gy: number, gz: number): number {
    return gy * STRIDE_Y + gz * GRID_X + gx;
  }

  getMaterial(gx: number, gy: number, gz: number): VoxelMaterial {
    if (!this.isInBounds(gx, gy, gz)) {
      return VoxelMaterial.Air;
    }
    return (this.materials[this.voxelIndex(gx, gy, gz)] ?? VoxelMaterial.Air) as VoxelMaterial;
  }

  getPaletteId(gx: number, gy: number, gz: number): number {
    if (!this.isInBounds(gx, gy, gz)) {
      return 0;
    }
    return this.paletteIds[this.voxelIndex(gx, gy, gz)] ?? 0;
  }

  getVoxelRgb(gx: number, gy: number, gz: number): readonly [number, number, number] {
    return getPaletteRgb(this.getPaletteId(gx, gy, gz));
  }

  isBlocking(gx: number, gy: number, gz: number): boolean {
    if (gy < 0) {
      return true;
    }
    if (gy >= GRID_Y) {
      return false;
    }
    if (gx < 0 || gx >= GRID_X || gz < 0 || gz >= GRID_Z) {
      return true;
    }
    const mat = this.getMaterial(gx, gy, gz);
    return mat !== VoxelMaterial.Air && mat !== VoxelMaterial.Water;
  }

  setVoxel(gx: number, gy: number, gz: number, mat: VoxelMaterial, paletteId = 0): boolean {
    if (!this.isInBounds(gx, gy, gz)) {
      return false;
    }
    const idx = this.voxelIndex(gx, gy, gz);
    const prevMat = this.materials[idx];
    const prevPal = this.paletteIds[idx];
    if (prevMat === mat && prevPal === paletteId) {
      return false;
    }
    this.materials[idx] = mat;
    this.paletteIds[idx] = paletteId;
    this.markVoxelChunkDirty(gx, gz);
    return true;
  }

  private markVoxelChunkDirty(gx: number, gz: number): void {
    const cx = Math.floor(gx / CHUNK_SIZE_X);
    const cz = Math.floor(gz / CHUNK_SIZE_Z);
    this.dirtyChunks[getChunkIndex(cx, cz)] = 1;

    // Mark adjacent chunks when editing a boundary voxel so neighbor face-culling & AO stay seamless.
    const localX = gx - cx * CHUNK_SIZE_X;
    const localZ = gz - cz * CHUNK_SIZE_Z;
    if (localX === 0 && cx > 0) {
      this.dirtyChunks[getChunkIndex(cx - 1, cz)] = 1;
    } else if (localX === CHUNK_SIZE_X - 1 && cx + 1 < CHUNKS_X) {
      this.dirtyChunks[getChunkIndex(cx + 1, cz)] = 1;
    }
    if (localZ === 0 && cz > 0) {
      this.dirtyChunks[getChunkIndex(cx, cz - 1)] = 1;
    } else if (localZ === CHUNK_SIZE_Z - 1 && cz + 1 < CHUNKS_Z) {
      this.dirtyChunks[getChunkIndex(cx, cz + 1)] = 1;
    }
  }

  fillBox(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    mat: VoxelMaterial,
    paletteId = 0,
  ): void {
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(GRID_X - 1, Math.max(x0, x1));
    const minY = Math.max(0, Math.min(y0, y1));
    const maxY = Math.min(GRID_Y - 1, Math.max(y0, y1));
    const minZ = Math.max(0, Math.min(z0, z1));
    const maxZ = Math.min(GRID_Z - 1, Math.max(z0, z1));

    for (let gy = minY; gy <= maxY; gy += 1) {
      for (let gz = minZ; gz <= maxZ; gz += 1) {
        for (let gx = minX; gx <= maxX; gx += 1) {
          this.setVoxel(gx, gy, gz, mat, paletteId);
        }
      }
    }
  }

  hollowBox(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    mat: VoxelMaterial,
    paletteId = 0,
    options?: HollowBoxOptions,
  ): void {
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(GRID_X - 1, Math.max(x0, x1));
    const minY = Math.max(0, Math.min(y0, y1));
    const maxY = Math.min(GRID_Y - 1, Math.max(y0, y1));
    const minZ = Math.max(0, Math.min(z0, z1));
    const maxZ = Math.min(GRID_Z - 1, Math.max(z0, z1));

    const includeRoof = options?.roof ?? true;
    const includeFloor = options?.floor ?? false;
    const roofMat = options?.roofMat ?? mat;
    const roofPalette = options?.roofPalette ?? paletteId;
    const floorMat = options?.floorMat ?? mat;
    const floorPalette = options?.floorPalette ?? paletteId;

    for (let gy = minY; gy <= maxY; gy += 1) {
      for (let gz = minZ; gz <= maxZ; gz += 1) {
        for (let gx = minX; gx <= maxX; gx += 1) {
          const onWall = gx === minX || gx === maxX || gz === minZ || gz === maxZ;
          if (gy === maxY && includeRoof) {
            this.setVoxel(gx, gy, gz, roofMat, roofPalette);
          } else if (gy === minY && includeFloor) {
            this.setVoxel(gx, gy, gz, floorMat, floorPalette);
          } else if (onWall) {
            this.setVoxel(gx, gy, gz, mat, paletteId);
          }
        }
      }
    }
  }

  carveSphere(worldPos: Vec3, radius: number, maxHardness: number): CarveSphereResult {
    if (
      !Number.isFinite(radius) ||
      radius <= 0 ||
      !Number.isFinite(worldPos.x) ||
      !Number.isFinite(worldPos.y) ||
      !Number.isFinite(worldPos.z) ||
      Number.isNaN(maxHardness) ||
      maxHardness <= 0
    ) {
      return EMPTY_CARVE_RESULT;
    }
    const clampedRadius = Math.min(MAX_CARVE_RADIUS, Math.max(0.1, radius));
    const rSq = clampedRadius * clampedRadius;

    const minGx = Math.max(0, Math.floor((worldPos.x - clampedRadius) / VOXEL_SIZE));
    const maxGx = Math.min(GRID_X - 1, Math.floor((worldPos.x + clampedRadius) / VOXEL_SIZE));
    // Never carve bedrock ground layer (gy === 0) so players and vehicles cannot fall out of bounds.
    const minGy = Math.max(1, Math.floor((worldPos.y - clampedRadius) / VOXEL_SIZE));
    const maxGy = Math.min(GRID_Y - 1, Math.floor((worldPos.y + clampedRadius) / VOXEL_SIZE));
    const minGz = Math.max(0, Math.floor((worldPos.z - clampedRadius) / VOXEL_SIZE));
    const maxGz = Math.min(GRID_Z - 1, Math.floor((worldPos.z + clampedRadius) / VOXEL_SIZE));

    let brokenCount = 0;
    const matCounts = new Int32Array(12);
    const palCounts = new Int32Array(PALETTE_RGB.length);
    const brokenPositions: Vec3[] = [];

    for (let gy = minGy; gy <= maxGy; gy += 1) {
      const cy = (gy + 0.5) * VOXEL_SIZE;
      const dy = cy - worldPos.y;
      const dySq = dy * dy;
      if (dySq > rSq) {
        continue;
      }
      for (let gz = minGz; gz <= maxGz; gz += 1) {
        const cz = (gz + 0.5) * VOXEL_SIZE;
        const dz = cz - worldPos.z;
        const dyzSq = dySq + dz * dz;
        if (dyzSq > rSq) {
          continue;
        }
        for (let gx = minGx; gx <= maxGx; gx += 1) {
          const cx = (gx + 0.5) * VOXEL_SIZE;
          const dx = cx - worldPos.x;
          if (dx * dx + dyzSq > rSq) {
            continue;
          }
          const idx = this.voxelIndex(gx, gy, gz);
          const mat = (this.materials[idx] ?? VoxelMaterial.Air) as VoxelMaterial;
          if (
            mat === VoxelMaterial.Air ||
            mat === VoxelMaterial.Ground ||
            mat === VoxelMaterial.Water
          ) {
            continue;
          }
          if (getMaterialHardness(mat) > maxHardness) {
            continue;
          }
          const pal = this.paletteIds[idx] ?? 0;
          this.materials[idx] = VoxelMaterial.Air;
          this.paletteIds[idx] = 0;
          this.markVoxelChunkDirty(gx, gz);

          brokenCount += 1;
          matCounts[mat] = (matCounts[mat] ?? 0) + 1;
          if (pal < palCounts.length) {
            palCounts[pal] = (palCounts[pal] ?? 0) + 1;
          }
          if (brokenPositions.length < MAX_REPORTED_BROKEN_POSITIONS) {
            brokenPositions.push({ x: cx, y: cy, z: cz });
          }
        }
      }
    }

    let dominantMaterial: VoxelMaterial = VoxelMaterial.Air;
    let bestMatCount = 0;
    for (let m = 1; m < matCounts.length; m += 1) {
      const count = matCounts[m] ?? 0;
      if (count > bestMatCount) {
        bestMatCount = count;
        dominantMaterial = m as VoxelMaterial;
      }
    }

    let dominantPal = 0;
    let bestPalCount = 0;
    for (let p = 0; p < palCounts.length; p += 1) {
      const count = palCounts[p] ?? 0;
      if (count > bestPalCount) {
        bestPalCount = count;
        dominantPal = p;
      }
    }

    return {
      brokenCount,
      dominantMaterial,
      dominantRgb: brokenCount > 0 ? getPaletteRgb(dominantPal) : FALLBACK_RGB,
      brokenPositions,
    };
  }

  raycast(origin: Vec3, dir: Vec3, maxDist: number, ignoreWater = true): VoxelRaycastHit {
    const dirLen = Math.hypot(dir.x, dir.y, dir.z);
    if (
      !Number.isFinite(dirLen) ||
      dirLen <= 1e-6 ||
      !Number.isFinite(maxDist) ||
      maxDist <= 0 ||
      !Number.isFinite(origin.x) ||
      !Number.isFinite(origin.y) ||
      !Number.isFinite(origin.z)
    ) {
      return NO_HIT;
    }
    const dx = dir.x / dirLen;
    const dy = dir.y / dirLen;
    const dz = dir.z / dirLen;

    // Intersect ray with world AABB [0, WORLD_SIZE_*] so rays starting outside can enter cleanly.
    let tStart = 0;
    let tEnd = maxDist;
    let entryNormalX = 0;
    let entryNormalY = 0;
    let entryNormalZ = 0;

    // X slab
    if (Math.abs(dx) < 1e-8) {
      if (origin.x < 0 || origin.x > WORLD_SIZE_X) {
        return NO_HIT;
      }
    } else {
      let t1 = (0 - origin.x) / dx;
      let t2 = (WORLD_SIZE_X - origin.x) / dx;
      let nSign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        nSign = 1;
      }
      if (t1 > tStart) {
        tStart = t1;
        entryNormalX = nSign;
        entryNormalY = 0;
        entryNormalZ = 0;
      }
      if (t2 < tEnd) {
        tEnd = t2;
      }
      if (tStart > tEnd) {
        return NO_HIT;
      }
    }

    // Y slab
    if (Math.abs(dy) < 1e-8) {
      if (origin.y < 0 || origin.y > WORLD_SIZE_Y) {
        return NO_HIT;
      }
    } else {
      let t1 = (0 - origin.y) / dy;
      let t2 = (WORLD_SIZE_Y - origin.y) / dy;
      let nSign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        nSign = 1;
      }
      if (t1 > tStart) {
        tStart = t1;
        entryNormalX = 0;
        entryNormalY = nSign;
        entryNormalZ = 0;
      }
      if (t2 < tEnd) {
        tEnd = t2;
      }
      if (tStart > tEnd) {
        return NO_HIT;
      }
    }

    // Z slab
    if (Math.abs(dz) < 1e-8) {
      if (origin.z < 0 || origin.z > WORLD_SIZE_Z) {
        return NO_HIT;
      }
    } else {
      let t1 = (0 - origin.z) / dz;
      let t2 = (WORLD_SIZE_Z - origin.z) / dz;
      let nSign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        nSign = 1;
      }
      if (t1 > tStart) {
        tStart = t1;
        entryNormalX = 0;
        entryNormalY = 0;
        entryNormalZ = nSign;
      }
      if (t2 < tEnd) {
        tEnd = t2;
      }
      if (tStart > tEnd) {
        return NO_HIT;
      }
    }

    const startOffset = tStart > 0 ? tStart + 1e-4 : 0;
    if (startOffset > tEnd) {
      return NO_HIT;
    }

    const sx = origin.x + dx * startOffset;
    const sy = origin.y + dy * startOffset;
    const sz = origin.z + dz * startOffset;

    let gx = Math.min(GRID_X - 1, Math.max(0, Math.floor(sx / VOXEL_SIZE)));
    let gy = Math.min(GRID_Y - 1, Math.max(0, Math.floor(sy / VOXEL_SIZE)));
    let gz = Math.min(GRID_Z - 1, Math.max(0, Math.floor(sz / VOXEL_SIZE)));

    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

    const tDeltaX = stepX !== 0 ? Math.abs(VOXEL_SIZE / dx) : Number.POSITIVE_INFINITY;
    const tDeltaY = stepY !== 0 ? Math.abs(VOXEL_SIZE / dy) : Number.POSITIVE_INFINITY;
    const tDeltaZ = stepZ !== 0 ? Math.abs(VOXEL_SIZE / dz) : Number.POSITIVE_INFINITY;

    let tMaxX =
      stepX > 0
        ? ((gx + 1) * VOXEL_SIZE - sx) / dx
        : stepX < 0
          ? (gx * VOXEL_SIZE - sx) / dx
          : Number.POSITIVE_INFINITY;
    let tMaxY =
      stepY > 0
        ? ((gy + 1) * VOXEL_SIZE - sy) / dy
        : stepY < 0
          ? (gy * VOXEL_SIZE - sy) / dy
          : Number.POSITIVE_INFINITY;
    let tMaxZ =
      stepZ > 0
        ? ((gz + 1) * VOXEL_SIZE - sz) / dz
        : stepZ < 0
          ? (gz * VOXEL_SIZE - sz) / dz
          : Number.POSITIVE_INFINITY;

    let tCurrent = startOffset;
    let nx = entryNormalX;
    let ny = entryNormalY;
    let nz = entryNormalZ;

    const maxSteps = GRID_X + GRID_Y + GRID_Z + 8;
    for (let step = 0; step < maxSteps; step += 1) {
      if (!this.isInBounds(gx, gy, gz)) {
        return NO_HIT;
      }
      const mat = this.getMaterial(gx, gy, gz);
      const isHitMat = mat !== VoxelMaterial.Air && (!ignoreWater || mat !== VoxelMaterial.Water);
      if (isHitMat) {
        return {
          hit: true,
          point: {
            x: origin.x + dx * tCurrent,
            y: origin.y + dy * tCurrent,
            z: origin.z + dz * tCurrent,
          },
          normal: { x: nx, y: ny, z: nz },
          gx,
          gy,
          gz,
          material: mat,
          distance: tCurrent,
        };
      }

      if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
        tCurrent = startOffset + tMaxX;
        tMaxX += tDeltaX;
        gx += stepX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY <= tMaxZ) {
        tCurrent = startOffset + tMaxY;
        tMaxY += tDeltaY;
        gy += stepY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        tCurrent = startOffset + tMaxZ;
        tMaxZ += tDeltaZ;
        gz += stepZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }

      if (tCurrent > tEnd) {
        return NO_HIT;
      }
    }

    return NO_HIT;
  }

  getColumnTopSurface(
    gx: number,
    gz: number,
  ): { readonly material: VoxelMaterial; readonly paletteId: number; readonly topGy: number } {
    if (gx < 0 || gx >= GRID_X || gz < 0 || gz >= GRID_Z) {
      return { material: VoxelMaterial.Air, paletteId: 0, topGy: -1 };
    }
    for (let gy = GRID_Y - 1; gy >= 0; gy -= 1) {
      const idx = this.voxelIndex(gx, gy, gz);
      const mat = (this.materials[idx] ?? VoxelMaterial.Air) as VoxelMaterial;
      if (mat !== VoxelMaterial.Air) {
        return {
          material: mat,
          paletteId: this.paletteIds[idx] ?? 0,
          topGy: gy,
        };
      }
    }
    return { material: VoxelMaterial.Air, paletteId: 0, topGy: -1 };
  }

  hasDirtyChunks(): boolean {
    for (let i = 0; i < CHUNK_COUNT; i += 1) {
      if ((this.dirtyChunks[i] ?? 0) !== 0) {
        return true;
      }
    }
    return false;
  }

  consumeDirtyChunks(maxCount = CHUNK_COUNT): number[] {
    const limit = Math.max(0, Math.min(CHUNK_COUNT, maxCount));
    const result: number[] = [];
    for (let i = 0; i < CHUNK_COUNT && result.length < limit; i += 1) {
      if ((this.dirtyChunks[i] ?? 0) !== 0) {
        this.dirtyChunks[i] = 0;
        result.push(i);
      }
    }
    return result;
  }

  markAllChunksDirty(): void {
    this.dirtyChunks.fill(1);
  }

  cloneSnapshot(): VoxelWorldSnapshot {
    return {
      materials: new Uint8Array(this.materials),
      paletteIds: new Uint8Array(this.paletteIds),
    };
  }

  restoreSnapshot(snapshot: VoxelWorldSnapshot): void {
    if (snapshot.materials.length !== TOTAL_VOXELS || snapshot.paletteIds.length !== TOTAL_VOXELS) {
      return;
    }
    this.materials.set(snapshot.materials);
    this.paletteIds.set(snapshot.paletteIds);
    this.markAllChunksDirty();
  }
}
