import { describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "./helpers/memoryStorage.ts";
import {
  createHighScoreStore,
  getSafeStorage,
  readStorageJson,
  sanitizeFloat,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../src/shared/storage.ts";

describe("shared storage utilities", () => {
  it("limits stored decimals and falls back on anything that is not a finite number", () => {
    expect(sanitizeFloat(0.4, 0, 1, 0.5)).toBe(0.4);
    expect(sanitizeFloat(-3, 0, 1, 0.5)).toBe(0);
    expect(sanitizeFloat(7, 0, 1, 0.5)).toBe(1);
    for (const bad of [Number.NaN, Infinity, -Infinity, "0.4", null, undefined, {}]) {
      expect(sanitizeFloat(bad, 0, 1, 0.5)).toBe(0.5);
    }
  });

  it("reads and writes JSON safely with custom storage", () => {
    const storage = createMemoryStorage();
    expect(readStorageJson("missing", storage)).toBeNull();
    expect(writeStorageJson("rec", { bestScore: 4200 }, storage)).toBe(true);
    expect(readStorageJson("rec", storage)).toEqual({ bestScore: 4200 });

    storage.setItem("bad-json", "{invalid");
    expect(readStorageJson("bad-json", storage)).toBeNull();
  });

  it("handles null and throwing storage instances gracefully", () => {
    expect(readStorageJson("k", null)).toBeNull();
    expect(writeStorageJson("k", { ok: true }, null)).toBe(false);

    const throwing: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota exceeded");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readStorageJson("k", throwing)).toBeNull();
    expect(writeStorageJson("k", { a: 1 }, throwing)).toBe(false);
  });

  it("resolves default window.localStorage safely and catches restricted access", () => {
    // In Node without window, safely returns null / false
    expect(getSafeStorage()).toBeNull();
    expect(readStorageJson("any")).toBeNull();
    expect(writeStorageJson("any", {})).toBe(false);

    const mockStorage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: mockStorage });
    try {
      expect(getSafeStorage()).toBe(mockStorage);
      expect(writeStorageJson("shared-storage-test-key", { ok: 1 })).toBe(true);
      expect(readStorageJson("shared-storage-test-key")).toEqual({ ok: 1 });
      mockStorage.removeItem("shared-storage-test-key");
      expect(readStorageJson("shared-storage-test-key")).toBeNull();

      const blockedWindow = {};
      Object.defineProperty(blockedWindow, "localStorage", {
        configurable: true,
        get: () => {
          throw new Error("SecurityError");
        },
      });
      vi.stubGlobal("window", blockedWindow);
      expect(getSafeStorage()).toBeNull();
      expect(readStorageJson("any")).toBeNull();
      expect(writeStorageJson("any", {})).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("sanitizes finite integers with configurable lower bound", () => {
    expect(sanitizeMinInt(42.9)).toBe(42);
    expect(sanitizeMinInt(-5)).toBe(0);
    expect(sanitizeMinInt(-5, 1)).toBe(1);
    expect(sanitizeMinInt(Number.NaN, 1)).toBe(1);
    expect(sanitizeMinInt(Number.POSITIVE_INFINITY, 0)).toBe(0);
    expect(sanitizeMinInt("100", 0)).toBe(0);
    expect(sanitizeMinInt(null, 3)).toBe(3);
  });

  it("persists monotonic high-score records and skips redundant writes", () => {
    const storage = createMemoryStorage();
    const setSpy = vi.spyOn(storage, "setItem");
    const store = createHighScoreStore("test:records:v1", { bestScore: 0, bestLevel: 1 });

    expect(store.load(storage)).toEqual({ bestScore: 0, bestLevel: 1 });
    expect(store.save({ bestScore: 500, bestLevel: 3 }, storage)).toEqual({
      bestScore: 500,
      bestLevel: 3,
    });
    expect(setSpy).toHaveBeenCalledTimes(1);

    // Lower candidate does not regress stored bests or rewrite storage
    expect(store.save({ bestScore: 100, bestLevel: 1 }, storage)).toEqual({
      bestScore: 500,
      bestLevel: 3,
    });
    expect(setSpy).toHaveBeenCalledTimes(1);

    // Partial improvement updates only the higher field and writes
    expect(store.save({ bestScore: 200, bestLevel: 5 }, storage)).toEqual({
      bestScore: 500,
      bestLevel: 5,
    });
    expect(setSpy).toHaveBeenCalledTimes(2);
  });
});
