import { ARENA_HALF_SIZE, ARENA_OBSTACLES, MANTLE_MAX_HEIGHT } from "./constants.ts";
import type { ArenaObstacle, Vec3 } from "./types.ts";

const TWO_PI = Math.PI * 2;
const SUPPORT_HEIGHT_TOLERANCE = 0.15;
const SUPPORT_FOOT_RADIUS_FACTOR = 0.75;
const MANTLE_MIN_RISE = 0.25;
const MANTLE_REACH_PAD = 0.65;
const MANTLE_DIR_MIN_DOT = 0.35;
const BARRICADE_HIT_PAD = 0.12;
const STANDING_CLEARANCE_EPS = 0.05;
const ENEMY_CYLINDER_RADIUS_PAD = 0.14;
const HEADSHOT_HEIGHT_RATIO = 0.75;

export interface CylinderRayHit {
  readonly dist: number;
  readonly headshot: boolean;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function finiteOrZero(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

export function normalizeAngle(rad: number): number {
  if (!Number.isFinite(rad)) {
    return 0;
  }
  let a = rad % TWO_PI;
  if (a > Math.PI) {
    a -= TWO_PI;
  } else if (a < -Math.PI) {
    a += TWO_PI;
  }
  return a === 0 ? 0 : a;
}

export function getLookDirection(yaw: number, pitch: number): Vec3 {
  const cosPitch = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cosPitch,
    y: -Math.sin(pitch),
    z: Math.cos(yaw) * cosPitch,
  };
}

export function getSupportFloorY(
  x: number,
  z: number,
  currentY: number,
  radius: number,
  brokenObstacleIds: ReadonlySet<string>,
): number {
  let floorY = 0;
  const footRad = Math.max(0, radius * SUPPORT_FOOT_RADIUS_FACTOR);
  const footRadSq = footRad * footRad;

  for (let i = 0; i < ARENA_OBSTACLES.length; i += 1) {
    const obs = ARENA_OBSTACLES[i];
    if (!obs || !obs.mantleable || brokenObstacleIds.has(obs.id)) {
      continue;
    }
    if (obs.height <= floorY || currentY + SUPPORT_HEIGHT_TOLERANCE < obs.height) {
      continue;
    }
    const closestX = clamp(x, obs.x - obs.halfW, obs.x + obs.halfW);
    const closestZ = clamp(z, obs.z - obs.halfD, obs.z + obs.halfD);
    const dx = x - closestX;
    const dz = z - closestZ;
    if (dx * dx + dz * dz <= footRadSq) {
      floorY = obs.height;
    }
  }

  return floorY;
}

export function findMantleTarget(
  x: number,
  y: number,
  z: number,
  moveDirX: number,
  moveDirZ: number,
  radius: number,
  brokenObstacleIds: ReadonlySet<string>,
): ArenaObstacle | null {
  const moveLenSq = moveDirX * moveDirX + moveDirZ * moveDirZ;
  if (moveLenSq < 1e-6) {
    return null;
  }
  const invMoveLen = 1 / Math.sqrt(moveLenSq);
  const mx = moveDirX * invMoveLen;
  const mz = moveDirZ * invMoveLen;

  const maxReach = Math.max(0, radius) + MANTLE_REACH_PAD;
  const maxReachSq = maxReach * maxReach;

  let best: ArenaObstacle | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestRise = Number.POSITIVE_INFINITY;

  for (let i = 0; i < ARENA_OBSTACLES.length; i += 1) {
    const obs = ARENA_OBSTACLES[i];
    if (!obs || !obs.mantleable || brokenObstacleIds.has(obs.id)) {
      continue;
    }
    const rise = obs.height - y;
    if (rise <= MANTLE_MIN_RISE || rise > MANTLE_MAX_HEIGHT + 0.05) {
      continue;
    }

    const closestX = clamp(x, obs.x - obs.halfW, obs.x + obs.halfW);
    const closestZ = clamp(z, obs.z - obs.halfD, obs.z + obs.halfD);
    const dx = closestX - x;
    const dz = closestZ - z;
    const distSq = dx * dx + dz * dz;
    if (distSq > maxReachSq) {
      continue;
    }

    if (distSq > 1e-6) {
      const invDist = 1 / Math.sqrt(distSq);
      const dot = dx * invDist * mx + dz * invDist * mz;
      if (dot < MANTLE_DIR_MIN_DOT) {
        continue;
      }
    } else {
      const cx = obs.x - x;
      const cz = obs.z - z;
      const centerLenSq = cx * cx + cz * cz;
      if (centerLenSq > 1e-6) {
        const invCenterLen = 1 / Math.sqrt(centerLenSq);
        const dot = cx * invCenterLen * mx + cz * invCenterLen * mz;
        if (dot < 0) {
          continue;
        }
      }
    }

    if (distSq < bestDistSq - 1e-5 || (Math.abs(distSq - bestDistSq) <= 1e-5 && rise < bestRise)) {
      best = obs;
      bestDistSq = distSq;
      bestRise = rise;
    }
  }

  return best;
}

export function findDestructibleBarricadeHit(
  x: number,
  z: number,
  radius: number,
  brokenObstacleIds: ReadonlySet<string>,
): ArenaObstacle | null {
  const hitRad = Math.max(0, radius) + BARRICADE_HIT_PAD;
  const hitRadSq = hitRad * hitRad;

  let best: ArenaObstacle | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;

  for (let i = 0; i < ARENA_OBSTACLES.length; i += 1) {
    const obs = ARENA_OBSTACLES[i];
    if (!obs || !obs.destructible || brokenObstacleIds.has(obs.id)) {
      continue;
    }
    const closestX = clamp(x, obs.x - obs.halfW, obs.x + obs.halfW);
    const closestZ = clamp(z, obs.z - obs.halfD, obs.z + obs.halfD);
    const dx = x - closestX;
    const dz = z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq <= hitRadSq && distSq < bestDistSq) {
      best = obs;
      bestDistSq = distSq;
    }
  }

  return best;
}

export function resolveCircleArenaAndObstacles(
  x: number,
  z: number,
  y: number,
  radius: number,
  out: { x: number; z: number },
  brokenObstacleIds?: ReadonlySet<string>,
): void {
  let rx = x;
  let rz = z;
  const r = Math.max(0, radius);
  const rSq = r * r;

  for (let i = 0; i < ARENA_OBSTACLES.length; i += 1) {
    const obs = ARENA_OBSTACLES[i];
    if (!obs || brokenObstacleIds?.has(obs.id)) {
      continue;
    }
    if (y >= obs.height - STANDING_CLEARANCE_EPS) {
      continue;
    }

    const minX = obs.x - obs.halfW;
    const maxX = obs.x + obs.halfW;
    const minZ = obs.z - obs.halfD;
    const maxZ = obs.z + obs.halfD;

    const closestX = clamp(rx, minX, maxX);
    const closestZ = clamp(rz, minZ, maxZ);
    const dx = rx - closestX;
    const dz = rz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < rSq) {
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = r - dist;
        rx += (dx / dist) * push;
        rz += (dz / dist) * push;
      } else {
        const penLeft = Math.abs(rx - minX);
        const penRight = Math.abs(maxX - rx);
        const penBack = Math.abs(rz - minZ);
        const penFront = Math.abs(maxZ - rz);
        const minPen = Math.min(penLeft, penRight, penBack, penFront);
        if (minPen === penLeft) {
          rx = minX - r;
        } else if (minPen === penRight) {
          rx = maxX + r;
        } else if (minPen === penBack) {
          rz = minZ - r;
        } else {
          rz = maxZ + r;
        }
      }
    }
  }

  const limit = Math.max(0, ARENA_HALF_SIZE - r);
  out.x = clamp(rx, -limit, limit);
  out.z = clamp(rz, -limit, limit);
}

export function pointHitsObstacle(
  x: number,
  y: number,
  z: number,
  pad: number,
  brokenObstacleIds?: ReadonlySet<string>,
): boolean {
  for (let i = 0; i < ARENA_OBSTACLES.length; i += 1) {
    const obs = ARENA_OBSTACLES[i];
    if (!obs || brokenObstacleIds?.has(obs.id)) {
      continue;
    }
    if (y < 0 || y > obs.height) {
      continue;
    }
    if (
      x >= obs.x - obs.halfW - pad &&
      x <= obs.x + obs.halfW + pad &&
      z >= obs.z - obs.halfD - pad &&
      z <= obs.z + obs.halfD + pad
    ) {
      return true;
    }
  }
  return false;
}

function raycastAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  maxDist: number,
): number | null {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

export function raycastObstacleDistance(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  brokenObstacleIds?: ReadonlySet<string>,
): number {
  if (maxDist <= 0) {
    return 0;
  }
  let closest = maxDist;

  for (let i = 0; i < ARENA_OBSTACLES.length; i += 1) {
    const obs = ARENA_OBSTACLES[i];
    if (!obs || brokenObstacleIds?.has(obs.id)) {
      continue;
    }
    const t = raycastAabb(
      origin.x,
      origin.y,
      origin.z,
      dir.x,
      dir.y,
      dir.z,
      obs.x - obs.halfW,
      0,
      obs.z - obs.halfD,
      obs.x + obs.halfW,
      obs.height,
      obs.z + obs.halfD,
      closest,
    );
    if (t !== null && t < closest) {
      closest = t;
    }
  }

  return closest;
}

export function raycastEnemyCylinder(
  origin: Vec3,
  dir: Vec3,
  enemy: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly radius: number;
    readonly height: number;
  },
  maxDist: number,
): CylinderRayHit | null {
  if (maxDist < 0) {
    return null;
  }

  const rx = origin.x - enemy.x;
  const rz = origin.z - enemy.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  const r = enemy.radius + ENEMY_CYLINDER_RADIUS_PAD;
  const headThresholdY = enemy.y + enemy.height * HEADSHOT_HEIGHT_RATIO;

  if (a < 1e-8) {
    if (rx * rx + rz * rz > r * r) {
      return null;
    }
    if (origin.y >= enemy.y && origin.y <= enemy.y + enemy.height) {
      return { dist: 0, headshot: origin.y >= headThresholdY };
    }
    if (origin.y > enemy.y + enemy.height && dir.y < -1e-8) {
      const tTop = (enemy.y + enemy.height - origin.y) / dir.y;
      if (tTop >= 0 && tTop <= maxDist) {
        return { dist: tTop, headshot: true };
      }
    } else if (origin.y < enemy.y && dir.y > 1e-8) {
      const tBot = (enemy.y - origin.y) / dir.y;
      if (tBot >= 0 && tBot <= maxDist) {
        return { dist: tBot, headshot: false };
      }
    }
    return null;
  }

  const b = 2 * (rx * dir.x + rz * dir.z);
  const c = rx * rx + rz * rz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) {
    return null;
  }

  const sqrtDisc = Math.sqrt(disc);
  const t0 = (-b - sqrtDisc) / (2 * a);
  const t1 = (-b + sqrtDisc) / (2 * a);
  const t = t0 >= 0 ? t0 : t1;
  if (t < 0 || t > maxDist) {
    return null;
  }

  const hitY = origin.y + dir.y * t;
  if (hitY < enemy.y - 0.1 || hitY > enemy.y + enemy.height + 0.15) {
    return null;
  }

  return {
    dist: t,
    headshot: hitY >= headThresholdY,
  };
}

export function computeStereoPan(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  sourceX: number,
  sourceZ: number,
): number {
  const dx = sourceX - listenerX;
  const dz = sourceZ - listenerZ;
  const dist = Math.max(1, Math.hypot(dx, dz));
  const rightX = Math.cos(listenerYaw);
  const rightZ = -Math.sin(listenerYaw);
  return clamp((dx * rightX + dz * rightZ) / dist, -1, 1);
}
