import { describe, expect, it } from "vitest";
import { rayBoxDistance, rayRectDistance, segmentTouchesRect } from "../src/shared/rayMath.ts";

type Vec = readonly [number, number, number];

/** A box from (1, 1, 1) to (3, 4, 5). */
function castAtBox(
  from: Vec,
  dir: Vec,
  maxDist = 100,
  normal?: { x: number; y: number; z: number },
) {
  return rayBoxDistance(...from, ...dir, 1, 3, 1, 4, 1, 5, maxDist, undefined, normal);
}

describe("rayBoxDistance", () => {
  it.each<[string, Vec, Vec, number, Vec]>([
    ["-x", [0, 2, 2], [1, 0, 0], 1, [-1, 0, 0]],
    ["+x", [5, 2, 2], [-1, 0, 0], 2, [1, 0, 0]],
    ["-y", [2, 0, 2], [0, 1, 0], 1, [0, -1, 0]],
    ["+y", [2, 10, 2], [0, -1, 0], 6, [0, 1, 0]],
    ["-z", [2, 2, -3], [0, 0, 1], 4, [0, 0, -1]],
    ["+z", [2, 2, 6], [0, 0, -1], 1, [0, 0, 1]],
  ])("hits the %s face and reports its normal", (_face, from, dir, distance, expected) => {
    const normal = { x: 9, y: 9, z: 9 };
    expect(castAtBox(from, dir, 100, normal)).toBe(distance);
    expect(normal).toEqual({ x: expected[0], y: expected[1], z: expected[2] });
  });

  it("misses a box beside, behind or beyond reach, and leaves the normal alone", () => {
    const normal = { x: 9, y: 9, z: 9 };
    expect(castAtBox([0, 9, 2], [1, 0, 0], 100, normal)).toBeNull();
    expect(castAtBox([0, 2, 9], [1, 0, 0], 100, normal)).toBeNull();
    expect(castAtBox([9, 2, 2], [1, 0, 0], 100, normal)).toBeNull();
    expect(castAtBox([0, 2, 2], [1, 0, 0], 0.5, normal)).toBeNull();
    expect(castAtBox([0, 0, 0], [1, 0.1, 0], 100, normal)).toBeNull();
    expect(normal).toEqual({ x: 9, y: 9, z: 9 });
  });

  it("returns 0 and no face from inside the box", () => {
    const normal = { x: 9, y: 9, z: 9 };
    expect(castAtBox([2, 2, 2], [0, 0, 1], 100, normal)).toBe(0);
    expect(normal).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("counts a touch at exactly the longest distance, and nothing with a negative one", () => {
    expect(castAtBox([0, 2, 2], [1, 0, 0], 1)).toBe(1);
    expect(castAtBox([2, 2, 2], [1, 0, 0], -0.1)).toBeNull();
  });

  it("gives an edge to x before y before z", () => {
    const normal = { x: 0, y: 0, z: 0 };
    castAtBox([0, 0, 2], [1, 1, 0], 100, normal);
    expect(normal).toEqual({ x: -1, y: 0, z: 0 });
    castAtBox([2, 0, 0], [0, 1, 1], 100, normal);
    expect(normal).toEqual({ x: 0, y: -1, z: 0 });
  });

  it("lets the caller decide what counts as parallel", () => {
    const cast = (epsilon?: number) =>
      rayBoxDistance(2, 2, 0, 1e-7, 0, 1, 1, 3, 1, 4, 1, 5, 100, epsilon);
    expect(cast()).toBe(1);
    expect(cast(1e-6)).toBe(1);
    const grazing = (epsilon?: number) =>
      rayBoxDistance(1 - 1e-9, 2, 0, 1e-7, 0, 1, 1, 3, 1, 4, 1, 5, 100, epsilon);
    expect(grazing()).toBe(1);
    expect(grazing(1e-6)).toBeNull();
  });

  it("misses when a number is NaN", () => {
    expect(castAtBox([Number.NaN, 2, 2], [1, 0, 0])).toBeNull();
    expect(castAtBox([0, 2, 2], [Number.NaN, 0, 0])).toBeNull();
  });
});

describe("rayRectDistance", () => {
  const cast = (x: number, y: number, dx: number, dy: number, maxDist = 100) =>
    rayRectDistance(x, y, dx, dy, 1, 3, 1, 4, maxDist);

  it("agrees with the 3D test on a flat map", () => {
    expect(cast(0, 2, 1, 0)).toBe(1);
    expect(cast(2, 10, 0, -1)).toBe(6);
    expect(cast(2, 2, 1, 0)).toBe(0);
    expect(cast(0, 0, 1, 1)).toBe(1);
    expect(cast(0, 9, 1, 0)).toBeNull();
    expect(cast(9, 2, 0, 1)).toBeNull();
    expect(cast(0, 0, 1, 0.1)).toBeNull();
    expect(cast(0, 2, 1, 0, 0.5)).toBeNull();
    expect(cast(Number.NaN, 2, 1, 0)).toBeNull();
  });
});

describe("segmentTouchesRect", () => {
  const touches = (x1: number, y1: number, x2: number, y2: number) =>
    segmentTouchesRect(x1, y1, x2, y2, 1, 3, 1, 4);

  it("covers crossing, ending inside, touching an edge and stopping short", () => {
    expect(touches(0, 2, 5, 2)).toBe(true);
    expect(touches(0, 2, 2, 2)).toBe(true);
    expect(touches(2, 2, 2, 2)).toBe(true);
    expect(touches(1, 0, 1, 9)).toBe(true);
    expect(touches(0, 2, 0.9, 2)).toBe(false);
    expect(touches(0, 0, 0, 9)).toBe(false);
    expect(touches(0, 0, 0.5, 9)).toBe(false);
  });
});
