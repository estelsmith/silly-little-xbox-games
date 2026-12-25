/** Seeded randomness. Every random choice in the simulation goes through `run.rng`. */

/** mulberry32: advances the state and returns a number in [0, 1). */
export function nextRandom(rng: { value: number }): number {
  rng.value = (rng.value + 0x6d2b79f5) >>> 0;
  let mixed = rng.value;
  mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
}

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
