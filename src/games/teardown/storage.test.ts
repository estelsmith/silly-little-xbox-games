import { describe, expect, it } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import { STORAGE_KEY } from "./constants.ts";
import {
  createDefaultTeardownSave,
  loadTeardownSave,
  recordMissionCompletion,
  saveTeardownSave,
} from "./storage.ts";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe("teardown storage", () => {
  it("returns clean defaults when storage is null, empty, or corrupted", () => {
    expect(loadTeardownSave(null)).toEqual(createDefaultTeardownSave());

    const mem = createMemoryStorage();
    expect(loadTeardownSave(mem)).toEqual(createDefaultTeardownSave());

    mem.setItem(STORAGE_KEY, "{not valid json");
    expect(loadTeardownSave(mem)).toEqual(createDefaultTeardownSave());

    mem.setItem(STORAGE_KEY, JSON.stringify({ version: 1, missions: "bad" }));
    expect(loadTeardownSave(mem)).toEqual(createDefaultTeardownSave());
  });

  it("sanitizes out-of-range values and persists monotonic mission completion records", () => {
    const mem = createMemoryStorage();
    mem.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        missions: {
          "lee-chemicals": {
            completed: false,
            bestStars: 99,
            bestTimeRemaining: -5,
            bestScore: 2450.9,
          },
          "west-point-marina": "invalid",
        },
        totalDemolishedVoxels: -12,
        relaxedTimer: 1,
      }),
    );

    const loaded = loadTeardownSave(mem);
    expect(loaded.missions["lee-chemicals"]).toEqual({
      completed: true,
      bestStars: 3,
      bestTimeRemaining: 0,
      bestScore: 2450,
    });
    expect(loaded.missions["west-point-marina"].completed).toBe(false);
    expect(loaded.totalDemolishedVoxels).toBe(0);
    expect(loaded.relaxedTimer).toBe(true);

    // Record completion on Marina and verify round-trip
    const first = recordMissionCompletion(loaded, "west-point-marina", 2, 18.46, 3200, 140);
    expect(first.missions["west-point-marina"]).toEqual({
      completed: true,
      bestStars: 2,
      bestTimeRemaining: 18.5,
      bestScore: 3200,
    });
    expect(first.totalDemolishedVoxels).toBe(140);
    expect(first.relaxedTimer).toBe(true);

    // Lower subsequent run keeps best metrics while still accumulating demolished voxels
    const second = recordMissionCompletion(first, "west-point-marina", 1, 5.2, 1500, 60);
    expect(second.missions["west-point-marina"]).toEqual({
      completed: true,
      bestStars: 2,
      bestTimeRemaining: 18.5,
      bestScore: 3200,
    });
    expect(second.totalDemolishedVoxels).toBe(200);

    saveTeardownSave(second, mem);
    expect(loadTeardownSave(mem)).toEqual(second);
  });
});
