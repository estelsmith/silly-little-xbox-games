/** Ray and segment tests against axis-aligned boxes, shared by the games' collision code. */

/** Components smaller than this count as "parallel to the slab" unless the caller says otherwise. */
const PARALLEL_EPSILON = 1e-8;

export interface MutableNormal {
  x: number;
  y: number;
  z: number;
}

/**
 * Distance along a ray to an axis-aligned box, or `null` when it misses within `maxDist`.
 *
 * The distance is in multiples of the direction's length, so pass a unit direction to get metres.
 * A ray that starts inside the box returns 0. A `NaN` anywhere counts as a miss.
 * `outNormal`, when given, receives the face that was hit (all zero when the ray starts inside) and
 * is left alone on a miss. A ray through an edge reports the x face before y, and y before z.
 */
export function rayBoxDistance(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  maxDist: number,
  parallelEpsilon = PARALLEL_EPSILON,
  outNormal: MutableNormal | null = null,
): number | null {
  let tMin = 0;
  let tMax = maxDist;
  let hitAxis = -1;
  let hitSign = 0;

  if (Math.abs(dx) < parallelEpsilon) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inverse = 1 / dx;
    const a = (minX - ox) * inverse;
    const b = (maxX - ox) * inverse;
    const near = a > b ? b : a;
    if (near > tMin) {
      hitAxis = 0;
      hitSign = a > b ? 1 : -1;
    }
    tMin = Math.max(tMin, near);
    tMax = Math.min(tMax, a > b ? a : b);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < parallelEpsilon) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inverse = 1 / dy;
    const a = (minY - oy) * inverse;
    const b = (maxY - oy) * inverse;
    const near = a > b ? b : a;
    if (near > tMin) {
      hitAxis = 1;
      hitSign = a > b ? 1 : -1;
    }
    tMin = Math.max(tMin, near);
    tMax = Math.min(tMax, a > b ? a : b);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < parallelEpsilon) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const inverse = 1 / dz;
    const a = (minZ - oz) * inverse;
    const b = (maxZ - oz) * inverse;
    const near = a > b ? b : a;
    if (near > tMin) {
      hitAxis = 2;
      hitSign = a > b ? 1 : -1;
    }
    tMin = Math.max(tMin, near);
    tMax = Math.min(tMax, a > b ? a : b);
    if (tMin > tMax) return null;
  }

  if (!(tMin <= maxDist)) {
    return null;
  }
  if (outNormal) {
    outNormal.x = hitAxis === 0 ? hitSign : 0;
    outNormal.y = hitAxis === 1 ? hitSign : 0;
    outNormal.z = hitAxis === 2 ? hitSign : 0;
  }
  return tMin;
}

/** The same test on a flat map: distance along a 2D ray to a rectangle, or `null` for a miss. */
export function rayRectDistance(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  maxDist: number,
): number | null {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < PARALLEL_EPSILON) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inverse = 1 / dx;
    const a = (minX - ox) * inverse;
    const b = (maxX - ox) * inverse;
    tMin = Math.max(tMin, Math.min(a, b));
    tMax = Math.min(tMax, Math.max(a, b));
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < PARALLEL_EPSILON) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inverse = 1 / dy;
    const a = (minY - oy) * inverse;
    const b = (maxY - oy) * inverse;
    tMin = Math.max(tMin, Math.min(a, b));
    tMax = Math.min(tMax, Math.max(a, b));
    if (tMin > tMax) return null;
  }

  return tMin <= maxDist ? tMin : null;
}

/** Whether the straight line between two points on a flat map touches a rectangle. */
export function segmentTouchesRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): boolean {
  return rayRectDistance(x1, y1, x2 - x1, y2 - y1, minX, maxX, minY, maxY, 1) !== null;
}
