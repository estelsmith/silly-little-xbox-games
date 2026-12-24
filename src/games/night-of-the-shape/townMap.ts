import {
  ENV_KILL_SEDAN_RANGE,
  ENV_KILL_WALL_RANGE,
  TOWN_HALF_SIZE,
  TOWN_HOUSES,
  TOWN_PROPS,
  TOWN_WAYPOINTS,
  type WaypointSpec,
} from "./config.ts";

export type EnvironmentalKillAnchor =
  | {
      readonly kind: "sedan-slam";
      readonly hoodX: number;
      readonly hoodZ: number;
      readonly killerX: number;
      readonly killerZ: number;
      readonly killerYaw: number;
      readonly carYaw: number;
      readonly hoodY: number;
    }
  | {
      readonly kind: "wall-pin";
      readonly wallX: number;
      readonly wallZ: number;
      readonly normalX: number;
      readonly normalZ: number;
    };

export type MapCollider =
  | {
      readonly id: string;
      readonly kind: "box";
      readonly minX: number;
      readonly maxX: number;
      readonly minZ: number;
      readonly maxZ: number;
      readonly blocksSight: boolean;
      readonly blocksCamera: boolean;
    }
  | {
      readonly id: string;
      readonly kind: "circle";
      readonly x: number;
      readonly z: number;
      readonly radius: number;
      readonly blocksSight: boolean;
      readonly blocksCamera: boolean;
    };

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

export interface ResolveMovementResult {
  readonly x: number;
  readonly z: number;
  readonly collided: boolean;
}

export interface MutableResolveMovementResult {
  x: number;
  z: number;
  collided: boolean;
}

export function buildTownColliders(): readonly MapCollider[] {
  const colliders: MapCollider[] = [];

  for (const house of TOWN_HOUSES) {
    if (house.enterable) {
      // Hollow 6-wall perimeter with 1.9m open front & back doorways (x in [-0.95, +0.95])
      // Front and side walls have open see-through peeking windows (blocksSight: false)
      const wallT = 0.34;
      const doorHalf = 0.95;
      const hx = house.halfX;
      const hz = house.halfZ;
      const frontIsNorth = Math.cos(house.yaw) >= 0;
      const northBlocksSight = !frontIsNorth;
      const southBlocksSight = frontIsNorth;

      // North wall split around center doorway
      colliders.push(
        {
          id: `${house.id}-wall-nl`,
          kind: "box",
          minX: house.x - hx,
          maxX: house.x - doorHalf,
          minZ: house.z + hz - wallT,
          maxZ: house.z + hz,
          blocksSight: northBlocksSight,
          blocksCamera: true,
        },
        {
          id: `${house.id}-wall-nr`,
          kind: "box",
          minX: house.x + doorHalf,
          maxX: house.x + hx,
          minZ: house.z + hz - wallT,
          maxZ: house.z + hz,
          blocksSight: northBlocksSight,
          blocksCamera: true,
        },
        // South wall split around center doorway
        {
          id: `${house.id}-wall-sl`,
          kind: "box",
          minX: house.x - hx,
          maxX: house.x - doorHalf,
          minZ: house.z - hz,
          maxZ: house.z - hz + wallT,
          blocksSight: southBlocksSight,
          blocksCamera: true,
        },
        {
          id: `${house.id}-wall-sr`,
          kind: "box",
          minX: house.x + doorHalf,
          maxX: house.x + hx,
          minZ: house.z - hz,
          maxZ: house.z - hz + wallT,
          blocksSight: southBlocksSight,
          blocksCamera: true,
        },
        // West & East walls (open side peeking windows -> blocksSight: false)
        {
          id: `${house.id}-wall-w`,
          kind: "box",
          minX: house.x - hx,
          maxX: house.x - hx + wallT,
          minZ: house.z - hz,
          maxZ: house.z + hz,
          blocksSight: false,
          blocksCamera: true,
        },
        {
          id: `${house.id}-wall-e`,
          kind: "box",
          minX: house.x + hx - wallT,
          maxX: house.x + hx,
          minZ: house.z - hz,
          maxZ: house.z + hz,
          blocksSight: false,
          blocksCamera: true,
        },
      );

      // Compact interior sofa & kitchen counter colliders tucked against walls
      const dir = frontIsNorth ? 1 : -1;
      const counterCx = house.x + dir * 2.65;
      const counterCz = house.z - dir * 2.52;
      const sofaCx = house.x - dir * 3.42;
      const sofaCz = house.z - dir * 0.1;
      colliders.push(
        {
          id: `${house.id}-furniture-counter`,
          kind: "box",
          minX: counterCx - 1.12,
          maxX: counterCx + 1.12,
          minZ: counterCz - 0.34,
          maxZ: counterCz + 0.34,
          blocksSight: false,
          blocksCamera: false,
        },
        {
          id: `${house.id}-furniture-sofa`,
          kind: "box",
          minX: sofaCx - 0.44,
          maxX: sofaCx + 0.44,
          minZ: sofaCz - 1.08,
          maxZ: sofaCz + 1.08,
          blocksSight: false,
          blocksCamera: false,
        },
      );
      continue;
    }

    colliders.push({
      id: house.id,
      kind: "box",
      minX: house.x - house.halfX,
      maxX: house.x + house.halfX,
      minZ: house.z - house.halfZ,
      maxZ: house.z + house.halfZ,
      blocksSight: true,
      blocksCamera: true,
    });
  }

  for (const prop of TOWN_PROPS) {
    if (!prop.collider) {
      continue;
    }
    const blocksSight = prop.collider.blocksSight ?? false;
    if (prop.collider.kind === "box") {
      colliders.push({
        id: prop.id,
        kind: "box",
        minX: prop.x - prop.collider.halfX,
        maxX: prop.x + prop.collider.halfX,
        minZ: prop.z - prop.collider.halfZ,
        maxZ: prop.z + prop.collider.halfZ,
        blocksSight,
        blocksCamera: false,
      });
    } else {
      colliders.push({
        id: prop.id,
        kind: "circle",
        x: prop.x,
        z: prop.z,
        radius: prop.collider.radius,
        blocksSight,
        blocksCamera: false,
      });
    }
  }

  return colliders;
}

export function getWaypointById(id: number): WaypointSpec {
  const found = TOWN_WAYPOINTS[id];
  if (found) {
    return found;
  }
  const fallback = TOWN_WAYPOINTS[0];
  if (!fallback) {
    return { id: 0, x: 0, z: 0, idleSec: 2, label: "Origin" };
  }
  return fallback;
}

export function resolveCircleMovement(
  x: number,
  z: number,
  radius: number,
  colliders: readonly MapCollider[],
  boundHalfSize = TOWN_HALF_SIZE - 1.2,
  out?: MutableResolveMovementResult,
): ResolveMovementResult {
  let outX = x;
  let outZ = z;
  let collided = false;

  const limit = Math.max(2, boundHalfSize - radius);
  if (outX < -limit) {
    outX = -limit;
    collided = true;
  } else if (outX > limit) {
    outX = limit;
    collided = true;
  }
  if (outZ < -limit) {
    outZ = -limit;
    collided = true;
  } else if (outZ > limit) {
    outZ = limit;
    collided = true;
  }

  // Two passes stabilize corner contacts between adjacent obstacles
  for (let pass = 0; pass < 2; pass += 1) {
    for (const col of colliders) {
      if (col.kind === "box") {
        const nearestX = Math.max(col.minX, Math.min(col.maxX, outX));
        const nearestZ = Math.max(col.minZ, Math.min(col.maxZ, outZ));
        const dx = outX - nearestX;
        const dz = outZ - nearestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          collided = true;
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            outX += (dx / dist) * push;
            outZ += (dz / dist) * push;
          } else {
            // Center is inside box; push out via shortest face
            const penLeft = outX - col.minX;
            const penRight = col.maxX - outX;
            const penBottom = outZ - col.minZ;
            const penTop = col.maxZ - outZ;
            const minPen = Math.min(penLeft, penRight, penBottom, penTop);
            if (minPen === penLeft) outX = col.minX - radius;
            else if (minPen === penRight) outX = col.maxX + radius;
            else if (minPen === penBottom) outZ = col.minZ - radius;
            else outZ = col.maxZ + radius;
          }
        }
      } else {
        const dx = outX - col.x;
        const dz = outZ - col.z;
        const minDist = radius + col.radius;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          collided = true;
          const dist = Math.sqrt(distSq);
          if (dist > 1e-6) {
            const push = minDist - dist;
            outX += (dx / dist) * push;
            outZ += (dz / dist) * push;
          } else {
            outX += minDist;
          }
        }
      }
    }
  }

  outX = Math.max(-limit, Math.min(limit, outX));
  outZ = Math.max(-limit, Math.min(limit, outZ));
  if (out) {
    out.x = outX;
    out.z = outZ;
    out.collided = collided;
    return out;
  }
  return { x: outX, z: outZ, collided };
}

function segmentIntersectsAabb(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): number | null {
  const dx = x2 - x1;
  const dz = z2 - z1;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < minX || x1 > maxX) {
      return null;
    }
  } else {
    let t1 = (minX - x1) / dx;
    let t2 = (maxX - x1) / dx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) {
      return null;
    }
  }

  if (Math.abs(dz) < 1e-8) {
    if (z1 < minZ || z1 > maxZ) {
      return null;
    }
  } else {
    let t1 = (minZ - z1) / dz;
    let t2 = (maxZ - z1) / dz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) {
      return null;
    }
  }

  return tMin;
}

export function hasLineOfSight(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  colliders: readonly MapCollider[],
): boolean {
  for (const col of colliders) {
    if (!col.blocksSight || col.kind !== "box") {
      continue;
    }
    const hitT = segmentIntersectsAabb(x1, z1, x2, z2, col.minX, col.maxX, col.minZ, col.maxZ);
    if (hitT !== null && hitT > 0.001 && hitT < 0.999) {
      return false;
    }
  }
  return true;
}

export function hasPhysicalLineOfClearance(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  colliders: readonly MapCollider[],
): boolean {
  for (const col of colliders) {
    if (col.kind !== "box" || (!col.blocksSight && !col.blocksCamera)) {
      continue;
    }
    const hitT = segmentIntersectsAabb(x1, z1, x2, z2, col.minX, col.maxX, col.minZ, col.maxZ);
    if (hitT !== null) {
      return false;
    }
  }
  return true;
}

const CAMERA_WALL_PAD = 0.35;
const CAMERA_SHOULDER_PAD = 0.38;
const CAMERA_COLLISION_MIN_DIST = 0.22;
const MIN_WALL_PIN_SPAN = 1.2;
const WALL_PIN_CORNER_INSET = 0.55;
const CLEARANCE_SCRATCH: MutableResolveMovementResult = { x: 0, z: 0, collided: false };

const CANDIDATE_STEER_DIRS: readonly { readonly cos: number; readonly sin: number }[] = [
  0.55, -0.55, 1.1, -1.1, 1.7, -1.7,
].map((ang) => ({ cos: Math.cos(ang), sin: Math.sin(ang) }));

export function clampCameraSegment(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  colliders: readonly MapCollider[],
  pad = CAMERA_SHOULDER_PAD,
  out: { x: number; z: number } = { x: toX, z: toZ },
): Vec2 {
  let bestT = 1;
  for (const col of colliders) {
    if (!col.blocksCamera || col.kind !== "box") {
      continue;
    }
    const hitT = segmentIntersectsAabb(
      fromX,
      fromZ,
      toX,
      toZ,
      col.minX - pad,
      col.maxX + pad,
      col.minZ - pad,
      col.maxZ + pad,
    );
    if (hitT !== null && hitT < bestT) {
      bestT = hitT;
    }
  }
  const safeT = Math.max(0, bestT);
  out.x = fromX + (toX - fromX) * safeT;
  out.z = fromZ + (toZ - fromZ) * safeT;
  return out;
}

export function clampCameraDistance(
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  maxDistance: number,
  colliders: readonly MapCollider[],
  minDistance = 1.15,
): number {
  const endX = originX + dirX * maxDistance;
  const endZ = originZ + dirZ * maxDistance;
  let bestT = 1;

  for (const col of colliders) {
    if (!col.blocksCamera || col.kind !== "box") {
      continue;
    }
    // Pad slightly so camera near plane stays off building walls
    const hitT = segmentIntersectsAabb(
      originX,
      originZ,
      endX,
      endZ,
      col.minX - CAMERA_WALL_PAD,
      col.maxX + CAMERA_WALL_PAD,
      col.minZ - CAMERA_WALL_PAD,
      col.maxZ + CAMERA_WALL_PAD,
    );
    if (hitT !== null && hitT < bestT) {
      if (hitT <= 0.001) {
        return CAMERA_COLLISION_MIN_DIST;
      }
      bestT = hitT;
    }
  }

  // Also clamp against town perimeter
  const edge = TOWN_HALF_SIZE - 0.8;
  if (Math.abs(endX) > edge && Math.abs(dirX) > 1e-6) {
    const targetX = dirX > 0 ? edge : -edge;
    const t = (targetX - originX) / (dirX * maxDistance);
    if (t > 0 && t < bestT) bestT = t;
  }
  if (Math.abs(endZ) > edge && Math.abs(dirZ) > 1e-6) {
    const targetZ = dirZ > 0 ? edge : -edge;
    const t = (targetZ - originZ) / (dirZ * maxDistance);
    if (t > 0 && t < bestT) bestT = t;
  }

  // Respect actual collider hits so walls closer than minDistance never clip the camera behind geometry
  if (bestT < 1) {
    return Math.max(CAMERA_COLLISION_MIN_DIST, maxDistance * bestT);
  }
  return Math.max(minDistance, maxDistance);
}

function isSteerSegmentObstructed(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  hardPad: number,
  softPad: number,
  colliders: readonly MapCollider[],
  boundHalfSize = TOWN_HALF_SIZE - 1.2,
): boolean {
  const limit = Math.max(2, boundHalfSize - hardPad);
  if (x2 < -limit || x2 > limit || z2 < -limit || z2 > limit) {
    return true;
  }

  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;

  for (const col of colliders) {
    if (col.kind === "box") {
      // Continuous hard-pad segment test catches thin 0.34m walls and 0.50m fences without overshoot
      const hardHit = segmentIntersectsAabb(
        x1,
        z1,
        x2,
        z2,
        col.minX - hardPad,
        col.maxX + hardPad,
        col.minZ - hardPad,
        col.maxZ + hardPad,
      );
      if (hardHit !== null) {
        return true;
      }
      // Soft-pad early avoidance only triggers when approaching a collider (hitT > 0.001)
      if (softPad > hardPad) {
        const softHit = segmentIntersectsAabb(
          x1,
          z1,
          x2,
          z2,
          col.minX - softPad,
          col.maxX + softPad,
          col.minZ - softPad,
          col.maxZ + softPad,
        );
        if (softHit !== null && softHit > 0.001) {
          return true;
        }
      }
    } else {
      let t = 0;
      if (lenSq > 1e-8) {
        t = ((col.x - x1) * dx + (col.z - z1) * dz) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const closestX = x1 + dx * t;
      const closestZ = z1 + dz * t;
      const cdx = closestX - col.x;
      const cdz = closestZ - col.z;
      const distSq = cdx * cdx + cdz * cdz;
      const pad = t > 0.001 ? softPad : hardPad;
      const minDist = col.radius + pad;
      if (distSq < minDist * minDist) {
        return true;
      }
    }
  }

  return false;
}

export function steerAroundObstacles(
  x: number,
  z: number,
  desiredDirX: number,
  desiredDirZ: number,
  lookAhead: number,
  colliders: readonly MapCollider[],
  out: { x: number; z: number } = { x: 0, z: 0 },
): Vec2 {
  const mag = Math.hypot(desiredDirX, desiredDirZ);
  if (mag < 1e-6) {
    out.x = 0;
    out.z = 0;
    return out;
  }
  const nx = desiredDirX / mag;
  const nz = desiredDirZ / mag;

  const probeX = x + nx * lookAhead;
  const probeZ = z + nz * lookAhead;

  if (!isSteerSegmentObstructed(x, z, probeX, probeZ, 0.42, 0.56, colliders)) {
    out.x = nx;
    out.z = nz;
    return out;
  }

  // Test left and right angled feelers via continuous segment checks and pick the first clear direction
  for (const dir of CANDIDATE_STEER_DIRS) {
    const cx = nx * dir.cos - nz * dir.sin;
    const cz = nx * dir.sin + nz * dir.cos;
    const testX = x + cx * lookAhead;
    const testZ = z + cz * lookAhead;
    if (!isSteerSegmentObstructed(x, z, testX, testZ, 0.42, 0.5, colliders)) {
      out.x = cx;
      out.z = cz;
      return out;
    }
  }

  out.x = nx;
  out.z = nz;
  return out;
}

export function isPointInsideEnterableHouse(x: number, z: number): boolean {
  for (const house of TOWN_HOUSES) {
    if (!house.enterable) continue;
    if (Math.abs(x - house.x) < house.halfX - 0.32 && Math.abs(z - house.z) < house.halfZ - 0.32) {
      return true;
    }
  }
  return false;
}

export function findEnvironmentalKillAnchor(
  victimX: number,
  victimZ: number,
  colliders: readonly MapCollider[],
): EnvironmentalKillAnchor | null {
  // 1. Prioritize parked retro-sedan hood slam when ambushing near a station wagon
  let bestSedanDist = ENV_KILL_SEDAN_RANGE;
  let bestSedan: EnvironmentalKillAnchor | null = null;
  for (const prop of TOWN_PROPS) {
    if (prop.modelId !== "retro-sedan") continue;
    const fwdX = Math.sin(prop.yaw);
    const fwdZ = Math.cos(prop.yaw);
    const rightX = Math.cos(prop.yaw);
    const rightZ = -Math.sin(prop.yaw);
    // Front hood center sits +1.42m forward along car yaw
    const hoodX = prop.x + fwdX * 1.42;
    const hoodZ = prop.z + fwdZ * 1.42;
    const distToCar = Math.hypot(victimX - prop.x, victimZ - prop.z);
    const distToHood = Math.hypot(victimX - hoodX, victimZ - hoodZ);
    const effectiveDist = Math.min(distToHood, distToCar - 0.55);
    if (effectiveDist < bestSedanDist) {
      // Pick whichever side of the hood is closest to the victim
      const sideDot = (victimX - hoodX) * rightX + (victimZ - hoodZ) * rightZ;
      const sideSign = sideDot >= 0 ? 1 : -1;
      const killerX = hoodX + rightX * (sideSign * 1.38);
      const killerZ = hoodZ + rightZ * (sideSign * 1.38);
      const killerYaw = Math.atan2(hoodX - killerX, hoodZ - killerZ);
      bestSedanDist = effectiveDist;
      bestSedan = {
        kind: "sedan-slam",
        hoodX,
        hoodZ,
        killerX,
        killerZ,
        killerYaw,
        carYaw: prop.yaw,
        hoodY: 0.98,
      };
    }
  }
  if (bestSedan) {
    return bestSedan;
  }

  // 2. Otherwise check nearby house walls (both exterior facades & enterable interior walls!)
  let bestWallDist = ENV_KILL_WALL_RANGE;
  let bestWall: EnvironmentalKillAnchor | null = null;
  for (const col of colliders) {
    if (col.kind !== "box" || !col.id.startsWith("house-") || col.id.includes("-furniture-")) {
      continue;
    }
    const nearestX = Math.max(col.minX, Math.min(col.maxX, victimX));
    const nearestZ = Math.max(col.minZ, Math.min(col.maxZ, victimZ));
    const dx = victimX - nearestX;
    const dz = victimZ - nearestZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.02 || dist >= bestWallDist) {
      continue;
    }
    // Snap normal cleanly to the closest flat wall face (±X or ±Z) and verify face width + corner inset
    let normalX = 0;
    let normalZ = 0;
    let wallX: number;
    let wallZ: number;
    if (Math.abs(dx) >= Math.abs(dz)) {
      if (col.maxZ - col.minZ < MIN_WALL_PIN_SPAN) {
        continue;
      }
      normalX = dx >= 0 ? 1 : -1;
      wallX = normalX > 0 ? col.maxX : col.minX;
      wallZ = Math.max(
        col.minZ + WALL_PIN_CORNER_INSET,
        Math.min(col.maxZ - WALL_PIN_CORNER_INSET, nearestZ),
      );
    } else {
      if (col.maxX - col.minX < MIN_WALL_PIN_SPAN) {
        continue;
      }
      normalZ = dz >= 0 ? 1 : -1;
      wallX = Math.max(
        col.minX + WALL_PIN_CORNER_INSET,
        Math.min(col.maxX - WALL_PIN_CORNER_INSET, nearestX),
      );
      wallZ = normalZ > 0 ? col.maxZ : col.minZ;
    }
    const clampedDist = Math.hypot(victimX - wallX, victimZ - wallZ);
    if (clampedDist >= bestWallDist) {
      continue;
    }
    // Ensure there's clear room in front of the wall for The Shape to stand (~1.35m)
    const testX = wallX + normalX * 1.3;
    const testZ = wallZ + normalZ * 1.3;
    const clearance = resolveCircleMovement(
      testX,
      testZ,
      0.44,
      colliders,
      TOWN_HALF_SIZE - 1.2,
      CLEARANCE_SCRATCH,
    );
    if (clearance.collided) {
      continue;
    }
    bestWallDist = clampedDist;
    bestWall = {
      kind: "wall-pin",
      wallX,
      wallZ,
      normalX,
      normalZ,
    };
  }

  return bestWall;
}
