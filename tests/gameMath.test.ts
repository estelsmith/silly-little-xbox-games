import { describe, expect, it } from "vitest";
import {
  clamp,
  clamp01,
  clamp01Finite,
  clampByte,
  clampFinite,
  createLcgRandom,
  createSeededRandom,
  finiteNumber,
  finiteOrZero,
  isFiniteNumber,
  lerp,
  lookDirection,
  nextLcgState,
  nextRandom,
  randomFromLcg,
  smoothstep,
  smoothstep01,
  wrapAngle,
} from "../src/shared/gameMath.ts";

const NOT_FINITE = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];

describe("clamping", () => {
  it("limits finite numbers the same way in every version", () => {
    for (const limit of [clamp, clampFinite]) {
      expect(limit(5, 0, 10)).toBe(5);
      expect(limit(-5, 0, 10)).toBe(0);
      expect(limit(15, 0, 10)).toBe(10);
    }
    for (const limit of [clamp01, clamp01Finite]) {
      expect([limit(-1), limit(0.25), limit(2)]).toEqual([0, 0.25, 1]);
    }
  });

  it("keeps NaN and limits infinities in the plain versions", () => {
    expect(clamp(Number.NaN, 0, 10)).toBeNaN();
    expect(clamp(Number.POSITIVE_INFINITY, 0, 10)).toBe(10);
    expect(clamp(Number.NEGATIVE_INFINITY, 0, 10)).toBe(0);
    expect(clamp01(Number.NaN)).toBeNaN();
    expect(clamp01(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it("replaces anything that is not finite in the finite versions", () => {
    for (const value of NOT_FINITE) {
      expect(clampFinite(value, 2, 10)).toBe(2);
      expect(clampFinite(value, 2, 10, 7)).toBe(7);
      expect(clamp01Finite(value)).toBe(0);
      expect(clamp01Finite(value, 1)).toBe(1);
      expect(finiteOrZero(value)).toBe(0);
    }
  });

  it("rounds colour channels and stays inside a byte", () => {
    expect([-3, 0, 0.49, 0.5, 127.5, 254.6, 300].map(clampByte)).toEqual([
      0, 0, 0, 1, 128, 255, 255,
    ]);
    expect(clampByte(Number.NaN)).toBe(0);
  });
});

describe("finite numbers", () => {
  it("tells a usable number from everything else", () => {
    expect(isFiniteNumber(0)).toBe(true);
    for (const value of [...NOT_FINITE, "1", null, undefined, {}]) {
      expect(isFiniteNumber(value)).toBe(false);
      expect(finiteNumber(value, 4)).toBe(4);
    }
    expect(finiteNumber(-2, 4)).toBe(-2);
    expect(finiteOrZero(-2)).toBe(-2);
  });
});

describe("blending", () => {
  it("lerps past both ends", () => {
    expect(lerp(10, 20, 0.5)).toBe(15);
    expect(lerp(10, 20, 1.5)).toBe(25);
  });

  it("eases between the edges and is flat outside them", () => {
    expect([-1, 0, 0.25, 0.5, 1, 2].map(smoothstep01)).toEqual([0, 0, 0.15625, 0.5, 1, 1]);
    expect(smoothstep(10, 20, 12.5)).toBe(0.15625);
    expect(smoothstep(20, 10, 12.5)).toBe(0.84375);
  });
});

describe("wrapAngle", () => {
  it("leaves angles alone that are already within half a turn", () => {
    for (const angle of [0, 1, -1, Math.PI, -Math.PI]) {
      expect(wrapAngle(angle)).toBe(angle);
    }
  });

  it("takes whole turns off, however many there are", () => {
    expect(wrapAngle(Math.PI + 0.5)).toBeCloseTo(-Math.PI + 0.5, 12);
    expect(wrapAngle(-Math.PI - 0.5)).toBeCloseTo(Math.PI - 0.5, 12);
    expect(wrapAngle(1 + Math.PI * 2 * 1000)).toBeCloseTo(1, 9);
    expect(wrapAngle(1 + Math.PI * 2 * 100_000)).toBeCloseTo(1, 6);
  });

  // The copies this replaced took one turn off at a time, which never ends for these.
  it.each([...NOT_FINITE, 1e300, -1e300, Number.MAX_VALUE])(
    "comes back at once for %s",
    (angle) => {
      const wrapped = wrapAngle(angle);
      expect(Math.abs(wrapped)).toBeLessThanOrEqual(Math.PI);
      if (!Number.isFinite(angle)) {
        expect(wrapped).toBe(0);
      }
    },
  );
});

describe("lookDirection", () => {
  it("faces +z, turns towards +x and looks down for a positive pitch", () => {
    expect(lookDirection(0, 0)).toEqual({ x: 0, y: -0, z: 1 });
    expect(lookDirection(Math.PI / 2, 0).x).toBe(1);
    const down = lookDirection(Math.PI / 2, Math.PI / 4);
    expect(down.x).toBeCloseTo(Math.SQRT1_2, 12);
    expect(down.y).toBeCloseTo(-Math.SQRT1_2, 12);
  });
});

describe("seeded random numbers", () => {
  // Levels, textures and saved runs are built from these exact sequences.
  it("gives the mulberry32 sequence for a seed", () => {
    const random = createSeededRandom(42);
    expect([random(), random(), random()]).toEqual([
      0.6011037519201636, 0.44829055899754167, 0.8524657934904099,
    ]);
  });

  it("treats a seed as an unsigned 32-bit number", () => {
    expect(createSeededRandom(-1)()).toBe(createSeededRandom(0xffffffff)());
    expect(createSeededRandom(2 ** 32 + 7)()).toBe(createSeededRandom(7)());
  });

  it("carries on from a saved state", () => {
    const state = { value: 42 };
    const random = createSeededRandom(42);
    random();
    nextRandom(state);
    const restored = { value: state.value };
    expect(nextRandom(restored)).toBe(random());
  });

  it("gives the linear congruential sequence, from signed and unsigned states alike", () => {
    const first = nextLcgState(1);
    expect(first).toBe(1_015_568_748);
    expect(nextLcgState(first)).toBe(1_586_005_467);
    expect(nextLcgState(nextLcgState(first) | 0)).toBe(nextLcgState(nextLcgState(first)));
    expect(randomFromLcg(2 ** 31)).toBe(0.5);
    const random = createLcgRandom(1);
    expect([random(), random()]).toEqual([first, nextLcgState(first)].map(randomFromLcg));
  });
});
