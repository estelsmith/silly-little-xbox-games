import { clampFinite } from "./gameMath.ts";

/**
 * Minimal subset of Web Storage (`localStorage` / in-memory test doubles) used for
 * safe client-side game persistence.
 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Safely resolves `window.localStorage`, returning `null` in headless environments
 * or when browser privacy policies block storage access.
 */
export function getSafeStorage(): StorageLike | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Safely reads and JSON-parses a stored value, returning `null` when storage is
 * unavailable, the key is missing, or the stored string is malformed JSON.
 */
export function readStorageJson(key: string, storage?: StorageLike | null): unknown {
  const resolved = storage === undefined ? getSafeStorage() : storage;
  if (!resolved) {
    return null;
  }
  try {
    const raw = resolved.getItem(key);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/**
 * Safely JSON-serializes and writes a value to storage, returning `false` if storage
 * is unavailable or throws (e.g., quota exceeded / private browsing mode).
 */
export function writeStorageJson(
  key: string,
  value: unknown,
  storage?: StorageLike | null,
): boolean {
  const resolved = storage === undefined ? getSafeStorage() : storage;
  if (!resolved) {
    return false;
  }
  try {
    resolved.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Normalizes an unknown value into a finite integer clamped to at least `min`.
 */
export function sanitizeMinInt(value: unknown, min = 0): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.floor(value))
    : min;
}

/**
 * Limits a stored number to `min..max`, or returns `fallback` when it is not a finite number.
 */
export function sanitizeFloat(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" ? clampFinite(value, min, max, fallback) : fallback;
}

export interface HighScoreStore<T extends { [K in keyof T]: number }> {
  load(storage?: StorageLike | null): T;
  save(candidate: T, storage?: StorageLike | null): T;
}

/**
 * Creates a monotonic high-score / record persistence store that sanitizes stored
 * integer fields with configured minimums and skips redundant storage writes when
 * no record improved.
 */
export function createHighScoreStore<T extends { [K in keyof T]: number }>(
  storageKey: string,
  defaults: T,
): HighScoreStore<T> {
  const keys = Object.keys(defaults) as (keyof T & string)[];

  const load = (storage?: StorageLike | null): T => {
    const parsed = readStorageJson(storageKey, storage) as Partial<Record<string, unknown>> | null;
    if (!parsed || typeof parsed !== "object") {
      return { ...defaults };
    }
    const result: Record<string, number> = {};
    for (const key of keys) {
      const min = defaults[key];
      result[key] = sanitizeMinInt(parsed[key], min);
    }
    return result as T;
  };

  const save = (candidate: T, storage?: StorageLike | null): T => {
    const existing = load(storage);
    const next: Record<string, number> = {};
    let changed = false;
    for (const key of keys) {
      const min = defaults[key];
      const sanitized = sanitizeMinInt(candidate[key], min);
      const best = Math.max(existing[key], sanitized);
      next[key] = best;
      if (best !== existing[key]) {
        changed = true;
      }
    }
    if (!changed) {
      return existing;
    }
    writeStorageJson(storageKey, next, storage);
    return next as T;
  };

  return { load, save };
}
