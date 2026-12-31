import { nextRandom } from "../../../shared/gameMath.ts";

export function randomInt(rng: { value: number }, maxExclusive: number): number {
  return Math.floor(nextRandom(rng) * maxExclusive);
}

export function pickOne<T>(rng: { value: number }, items: readonly [T, ...T[]]): T {
  return items[randomInt(rng, items.length)] ?? items[0];
}

/** Uniform in [min, max). */
export function randomBetween(rng: { value: number }, min: number, max: number): number {
  return min + (max - min) * nextRandom(rng);
}

/** Fisher-Yates, in place. */
export function shuffle<T>(rng: { value: number }, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = randomInt(rng, i + 1);
    const a = items[i];
    const b = items[j];
    if (a !== undefined && b !== undefined) {
      items[i] = b;
      items[j] = a;
    }
  }
  return items;
}
