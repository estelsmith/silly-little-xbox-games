import type { StorageLike } from "../../src/shared/storage.ts";

export interface MemoryStorage extends StorageLike {
  /** Raw contents, for seeding saves or checking exactly what was written. */
  readonly store: Map<string, string>;
  /** Number of `setItem` calls so far. */
  readonly writes: number;
}

/** In-memory `localStorage` stand-in for save/load tests. */
export function createMemoryStorage(initial: Readonly<Record<string, string>> = {}): MemoryStorage {
  const store = new Map<string, string>(Object.entries(initial));
  let writes = 0;
  return {
    store,
    get writes() {
      return writes;
    },
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      writes += 1;
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}
