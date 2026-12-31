/**
 * Small number helpers that several games need: clamping, easing, angles and seeded random numbers.
 *
 * The clamps differ only in what they do with a number that is not finite, and that difference
 * matters: pick the one whose answer for `NaN` is the one the caller wants.
 */

const TWO_PI = Math.PI * 2;
/** Past this many radians an angle is reduced in one step instead of turn by turn. */
const FAR_ANGLE_RAD = 10_000;
const UINT32_RANGE = 4_294_967_296;

/** Limits `value` to `min..max`. `NaN` stays `NaN`; an infinity becomes the nearer limit. */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Limits `value` to `min..max`, and turns `NaN` or either infinity into `fallback`. */
export function clampFinite(value: number, min: number, max: number, fallback = min): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

/** Limits `value` to `0..1`. `NaN` stays `NaN`. */
export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Limits `value` to `0..1`, and turns `NaN` or either infinity into `fallback`. */
export function clamp01Finite(value: number, fallback = 0): number {
  return clampFinite(value, 0, 1, fallback);
}

/** Rounds a colour channel to a whole number in `0..255`. `NaN` becomes 0. */
export function clampByte(value: number): number {
  if (value <= 0) {
    return 0;
  }
  return value >= 255 ? 255 : (value + 0.5) | 0;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** `value` when it is a finite number, otherwise `fallback`. */
export function finiteNumber(value: unknown, fallback: number): number {
  return isFiniteNumber(value) ? value : fallback;
}

export function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/** Blends from `a` to `b`. `t` is not limited, so values outside `0..1` overshoot. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** The smooth S-curve through (0, 0) and (1, 1), flat outside `0..1`. */
export function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** The smooth S-curve from 0 at `edge0` to 1 at `edge1`. The edges must differ. */
export function smoothstep(edge0: number, edge1: number, value: number): number {
  return smoothstep01((value - edge0) / (edge1 - edge0));
}

/**
 * Turns an angle in radians into the same heading in `-PI..PI` (both ends allowed).
 * An angle that is not finite becomes 0: it has no heading, and subtracting whole turns from
 * `Infinity` would never end.
 */
export function wrapAngle(angle: number): number {
  if (!Number.isFinite(angle)) {
    return 0;
  }
  let wrapped = Math.abs(angle) > FAR_ANGLE_RAD ? angle % TWO_PI : angle;
  while (wrapped > Math.PI) {
    wrapped -= TWO_PI;
  }
  while (wrapped < -Math.PI) {
    wrapped += TWO_PI;
  }
  return wrapped;
}

/**
 * The unit direction a first-person player looks along. Yaw 0 faces +z and turns towards +x;
 * a positive pitch looks down.
 */
export function lookDirection(
  yaw: number,
  pitch: number,
): { readonly x: number; readonly y: number; readonly z: number } {
  const cosPitch = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cosPitch,
    y: -Math.sin(pitch),
    z: Math.cos(yaw) * cosPitch,
  };
}

/** The state of a `nextRandom` sequence, for a game that saves it or shares it between systems. */
export interface RandomState {
  value: number;
}

/** Steps a mulberry32 sequence and returns its next number in `0..1` (1 excluded). */
export function nextRandom(state: RandomState): number {
  state.value = (state.value + 0x6d2b79f5) >>> 0;
  let mixed = state.value;
  mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
  return ((mixed ^ (mixed >>> 14)) >>> 0) / UINT32_RANGE;
}

/** A mulberry32 sequence: the same seed always gives the same numbers in `0..1` (1 excluded). */
export function createSeededRandom(seed: number): () => number {
  const state: RandomState = { value: seed >>> 0 };
  return () => nextRandom(state);
}

/**
 * Steps the simpler 32-bit linear congruential sequence several simulations are built on.
 * Keep the result as the next state, and divide it by 2^32 (`randomFromLcg`) for `0..1`.
 */
export function nextLcgState(state: number): number {
  return (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
}

/** The number in `0..1` (1 excluded) that belongs to a `nextLcgState` state. */
export function randomFromLcg(state: number): number {
  return state / UINT32_RANGE;
}

/** A `nextLcgState` sequence as a function. It is not the same sequence as `createSeededRandom`. */
export function createLcgRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = nextLcgState(state);
    return randomFromLcg(state);
  };
}
