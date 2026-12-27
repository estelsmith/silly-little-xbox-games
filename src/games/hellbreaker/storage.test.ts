import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import {
  ARENA_HALF_SIZE,
  ARENA_OBSTACLES,
  BRAZIER_PLACEMENTS,
  IMP_RADIUS,
  KNIGHT_RADIUS,
  PALETTE,
  STORAGE_KEY,
  TOTAL_WAVES,
  WAVE_SPAWNS,
} from "./constants.ts";
import { DEFAULT_RECORDS, loadHellbreakerRecords, saveHellbreakerRun } from "./storage.ts";

function createMemoryStorage(initial?: Record<string, string>): StorageLike {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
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

describe("hellbreaker storage", () => {
  it("returns default records when storage is empty or unavailable", () => {
    expect(loadHellbreakerRecords(null)).toEqual(DEFAULT_RECORDS);
    expect(loadHellbreakerRecords(createMemoryStorage())).toEqual(DEFAULT_RECORDS);
  });

  it("falls back safely on corrupt JSON, arrays, primitives, and invalid field types", () => {
    const corrupt = createMemoryStorage({ [STORAGE_KEY]: "{not-valid-json" });
    expect(loadHellbreakerRecords(corrupt)).toEqual(DEFAULT_RECORDS);

    const arrayStored = createMemoryStorage({ [STORAGE_KEY]: "[1,2,3]" });
    expect(loadHellbreakerRecords(arrayStored)).toEqual(DEFAULT_RECORDS);

    const primitiveStored = createMemoryStorage({ [STORAGE_KEY]: '"bad"' });
    expect(loadHellbreakerRecords(primitiveStored)).toEqual(DEFAULT_RECORDS);

    const mixedFields = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        bestScore: -120,
        bestWave: 2.9,
        fastestClearSec: Number.NaN,
        totalParries: "7",
      }),
    });
    expect(loadHellbreakerRecords(mixedFields)).toEqual({
      bestScore: 0,
      bestWave: 2,
      fastestClearSec: 0,
      totalParries: 0,
    });
  });

  it("sanitizes fractional and ultra-small positive clear times cleanly", () => {
    const stored = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        bestScore: 1450.8,
        bestWave: 3,
        fastestClearSec: 42.36,
        totalParries: 9.4,
      }),
    });
    expect(loadHellbreakerRecords(stored)).toEqual({
      bestScore: 1450,
      bestWave: 3,
      fastestClearSec: 42.4,
      totalParries: 9,
    });

    const tinyTime = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        bestScore: 500,
        bestWave: 3,
        fastestClearSec: 0.02,
        totalParries: 1,
      }),
    });
    expect(loadHellbreakerRecords(tinyTime).fastestClearSec).toBe(0.1);
  });

  it("tracks monotonic best score/wave, cumulative parries, and ignores non-victory clear time", () => {
    const storage = createMemoryStorage();

    const defeatRun = saveHellbreakerRun(
      { score: 650, wave: 2, victory: false, elapsedSec: 31.5, parries: 3 },
      storage,
    );
    expect(defeatRun).toEqual({
      bestScore: 650,
      bestWave: 2,
      fastestClearSec: 0,
      totalParries: 3,
    });

    const lowerDefeat = saveHellbreakerRun(
      { score: 300, wave: 1, victory: false, elapsedSec: 12.0, parries: 2 },
      storage,
    );
    expect(lowerDefeat).toEqual({
      bestScore: 650,
      bestWave: 2,
      fastestClearSec: 0,
      totalParries: 5,
    });
    expect(loadHellbreakerRecords(storage)).toEqual(lowerDefeat);
  });

  it("records and minimizes fastestClearSec only on victory runs", () => {
    const storage = createMemoryStorage();

    const firstWin = saveHellbreakerRun(
      { score: 1800, wave: 3, victory: true, elapsedSec: 95.44, parries: 4 },
      storage,
    );
    expect(firstWin).toEqual({
      bestScore: 1800,
      bestWave: 3,
      fastestClearSec: 95.4,
      totalParries: 4,
    });

    // Slower win keeps faster clear time while accumulating parries and updating score
    const slowerWin = saveHellbreakerRun(
      { score: 2100, wave: 3, victory: true, elapsedSec: 112.8, parries: 6 },
      storage,
    );
    expect(slowerWin).toEqual({
      bestScore: 2100,
      bestWave: 3,
      fastestClearSec: 95.4,
      totalParries: 10,
    });

    // Faster win lowers fastestClearSec
    const fasterWin = saveHellbreakerRun(
      { score: 1950, wave: 3, victory: true, elapsedSec: 74.16, parries: 5 },
      storage,
    );
    expect(fasterWin).toEqual({
      bestScore: 2100,
      bestWave: 3,
      fastestClearSec: 74.2,
      totalParries: 15,
    });

    // Zero or negative elapsedSec on victory does not overwrite existing clear time
    const zeroTimeWin = saveHellbreakerRun(
      { score: 500, wave: 3, victory: true, elapsedSec: 0, parries: 0 },
      storage,
    );
    expect(zeroTimeWin).toEqual(fasterWin);
  });

  it("skips redundant writes when no record field changes", () => {
    const storage = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        bestScore: 1200,
        bestWave: 3,
        fastestClearSec: 80,
        totalParries: 6,
      }),
    });
    const setItemSpy = vi.spyOn(storage, "setItem");

    const unchanged = saveHellbreakerRun(
      { score: 400, wave: 1, victory: false, elapsedSec: 25, parries: 0 },
      storage,
    );

    expect(unchanged).toEqual({
      bestScore: 1200,
      bestWave: 3,
      fastestClearSec: 80,
      totalParries: 6,
    });
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("never throws when storage is null or setItem/getItem throw quota errors", () => {
    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };

    expect(loadHellbreakerRecords(throwingStorage)).toEqual(DEFAULT_RECORDS);
    expect(
      saveHellbreakerRun(
        { score: 900, wave: 2, victory: true, elapsedSec: 63.2, parries: 2 },
        throwingStorage,
      ),
    ).toEqual({
      bestScore: 900,
      bestWave: 2,
      fastestClearSec: 63.2,
      totalParries: 2,
    });

    expect(
      saveHellbreakerRun({ score: 500, wave: 1, victory: false, elapsedSec: 20, parries: 1 }, null),
    ).toEqual({
      bestScore: 500,
      bestWave: 1,
      fastestClearSec: 0,
      totalParries: 1,
    });
  });
});

describe("hellbreaker arena & wave constants", () => {
  it("keeps all obstacles, braziers, and wave spawns within arena bounds without overlap", () => {
    expect(ARENA_OBSTACLES).toHaveLength(8);
    expect(BRAZIER_PLACEMENTS).toHaveLength(8);
    expect(WAVE_SPAWNS).toHaveLength(TOTAL_WAVES);
    expect(PALETTE.parryGreenCore).toBe("#7CFF9E");

    for (const obs of ARENA_OBSTACLES) {
      expect(Math.abs(obs.x) + obs.halfW).toBeLessThan(ARENA_HALF_SIZE);
      expect(Math.abs(obs.z) + obs.halfD).toBeLessThan(ARENA_HALF_SIZE);
    }

    for (const brazier of BRAZIER_PLACEMENTS) {
      expect(Math.abs(brazier.x)).toBeLessThan(ARENA_HALF_SIZE);
      expect(Math.abs(brazier.z)).toBeLessThan(ARENA_HALF_SIZE);
    }

    for (const wave of WAVE_SPAWNS) {
      expect(wave.length).toBeGreaterThan(0);
      for (const spawn of wave) {
        const radius = spawn.kind === "hell-knight" ? KNIGHT_RADIUS : IMP_RADIUS;
        expect(Math.abs(spawn.x) + radius).toBeLessThan(ARENA_HALF_SIZE);
        expect(Math.abs(spawn.z) + radius).toBeLessThan(ARENA_HALF_SIZE);
        for (const obs of ARENA_OBSTACLES) {
          const overlapsX = Math.abs(spawn.x - obs.x) < obs.halfW + radius;
          const overlapsZ = Math.abs(spawn.z - obs.z) < obs.halfD + radius;
          expect(overlapsX && overlapsZ).toBe(false);
        }
      }
    }
  });
});
