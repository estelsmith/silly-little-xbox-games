import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import {
  ARENA_OBSTACLES,
  BRAZIER_PLACEMENTS,
  DEFAULT_DIFFICULTY_SLIDERS,
  IMP_RADIUS,
  KNIGHT_RADIUS,
  PALETTE,
  SENTINEL_SHRINE_POS,
  SLIDERS_STORAGE_KEY,
  STORAGE_KEY,
  TOTAL_WAVES,
  WAVE_SPAWNS,
  ZONE_1_MAX_Z,
  ZONE_3_MIN_Z,
} from "./constants.ts";
import { getZoneHalfWidthAtZ } from "./simGeometry.ts";
import {
  DEFAULT_RECORDS,
  loadDifficultySliders,
  loadHellbreakerRecords,
  saveDifficultySliders,
  saveHellbreakerRun,
} from "./storage.ts";
import type { DifficultySliders, EnemyKind } from "./types.ts";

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

describe("hellbreaker records storage", () => {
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
        bestWave: 5,
        fastestClearSec: 42.36,
        totalParries: 9.4,
      }),
    });
    expect(loadHellbreakerRecords(stored)).toEqual({
      bestScore: 1450,
      bestWave: 5,
      fastestClearSec: 42.4,
      totalParries: 9,
    });

    const tinyTime = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        bestScore: 500,
        bestWave: 5,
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
      { score: 1800, wave: 5, victory: true, elapsedSec: 95.44, parries: 4 },
      storage,
    );
    expect(firstWin).toEqual({
      bestScore: 1800,
      bestWave: 5,
      fastestClearSec: 95.4,
      totalParries: 4,
    });

    const slowerWin = saveHellbreakerRun(
      { score: 2100, wave: 5, victory: true, elapsedSec: 112.8, parries: 6 },
      storage,
    );
    expect(slowerWin).toEqual({
      bestScore: 2100,
      bestWave: 5,
      fastestClearSec: 95.4,
      totalParries: 10,
    });

    const fasterWin = saveHellbreakerRun(
      { score: 1950, wave: 5, victory: true, elapsedSec: 74.16, parries: 5 },
      storage,
    );
    expect(fasterWin).toEqual({
      bestScore: 2100,
      bestWave: 5,
      fastestClearSec: 74.2,
      totalParries: 15,
    });

    const zeroTimeWin = saveHellbreakerRun(
      { score: 500, wave: 5, victory: true, elapsedSec: 0, parries: 0 },
      storage,
    );
    expect(zeroTimeWin).toEqual(fasterWin);
  });

  it("skips redundant writes when no record field changes", () => {
    const storage = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        bestScore: 1200,
        bestWave: 5,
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
      bestWave: 5,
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

describe("hellbreaker difficulty sliders storage", () => {
  it("returns default sliders when storage is empty, null, or malformed", () => {
    expect(loadDifficultySliders(null)).toEqual(DEFAULT_DIFFICULTY_SLIDERS);
    expect(loadDifficultySliders(createMemoryStorage())).toEqual(DEFAULT_DIFFICULTY_SLIDERS);
    expect(
      loadDifficultySliders(createMemoryStorage({ [SLIDERS_STORAGE_KEY]: "{bad-json" })),
    ).toEqual(DEFAULT_DIFFICULTY_SLIDERS);
    expect(loadDifficultySliders(createMemoryStorage({ [SLIDERS_STORAGE_KEY]: "[1,2]" }))).toEqual(
      DEFAULT_DIFFICULTY_SLIDERS,
    );
    expect(
      loadDifficultySliders(createMemoryStorage({ [SLIDERS_STORAGE_KEY]: '"nightmare"' })),
    ).toEqual(DEFAULT_DIFFICULTY_SLIDERS);
  });

  it("clamps, snaps, and validates out-of-range or invalid slider fields on load", () => {
    const dirty = createMemoryStorage({
      [SLIDERS_STORAGE_KEY]: JSON.stringify({
        preset: "nonexistent-preset",
        gameSpeed: 9.9,
        parryWindowTier: 0,
        projectileSpeedTier: 8,
        dazeDurationScale: 0.1,
        damageToPlayerScale: 1.38,
        damageToDemonsScale: "fast",
      }),
    });

    expect(loadDifficultySliders(dirty)).toEqual({
      preset: "hurt-me-plenty",
      gameSpeed: 1.5,
      parryWindowTier: 1,
      projectileSpeedTier: 5,
      dazeDurationScale: 0.5,
      damageToPlayerScale: 1.5,
      damageToDemonsScale: 1.0,
    });

    const nonFinite = createMemoryStorage({
      [SLIDERS_STORAGE_KEY]: JSON.stringify({
        preset: "custom",
        gameSpeed: null,
        parryWindowTier: "three",
        projectileSpeedTier: null,
        dazeDurationScale: 1.24,
        damageToPlayerScale: 99,
        damageToDemonsScale: -5,
      }),
    });
    expect(loadDifficultySliders(nonFinite)).toEqual({
      preset: "custom",
      gameSpeed: 1.0,
      parryWindowTier: 3,
      projectileSpeedTier: 3,
      dazeDurationScale: 1.2,
      damageToPlayerScale: 5.0,
      damageToDemonsScale: 0.5,
    });
  });

  it("persists updated sliders, skips redundant writes, and handles storage failures safely", () => {
    const storage = createMemoryStorage();
    const nightmare: DifficultySliders = {
      preset: "nightmare",
      gameSpeed: 1.2,
      parryWindowTier: 1,
      projectileSpeedTier: 5,
      dazeDurationScale: 0.8,
      damageToPlayerScale: 2.5,
      damageToDemonsScale: 0.9,
    };

    const saved = saveDifficultySliders(nightmare, storage);
    expect(saved).toEqual(nightmare);
    expect(loadDifficultySliders(storage)).toEqual(nightmare);

    // Saving identical sliders skips redundant setItem
    const setItemSpy = vi.spyOn(storage, "setItem");
    const unchanged = saveDifficultySliders(nightmare, storage);
    expect(unchanged).toEqual(nightmare);
    expect(setItemSpy).not.toHaveBeenCalled();

    // Resetting back to defaults writes cleanly
    const reset = saveDifficultySliders(DEFAULT_DIFFICULTY_SLIDERS, storage);
    expect(reset).toEqual(DEFAULT_DIFFICULTY_SLIDERS);
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    // Null and throwing storage never throw
    expect(saveDifficultySliders(nightmare, null)).toEqual(nightmare);
    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error("Denied");
      },
      setItem: () => {
        throw new Error("Quota");
      },
      removeItem: () => {
        throw new Error("Denied");
      },
    };
    expect(saveDifficultySliders(nightmare, throwingStorage)).toEqual(nightmare);
  });
});

describe("hellbreaker arena, palette & 5-wave constants", () => {
  const ENEMY_RADIUS_MAP: Readonly<Record<EnemyKind, number>> = {
    "imp-stalker": IMP_RADIUS,
    "shield-soldier-metal": 0.75,
    "shield-soldier-energy": 0.75,
    "hell-knight": KNIGHT_RADIUS,
    mancubus: 1.15,
    "leader-demon": 1.05,
    "vagary-champion": 1.65,
    "hell-titan": 2.8,
  };

  it("keeps all 20 3-zone obstacles, battlements, step-ledges, shrine, braziers, and 5 wave spawns valid without overlap", () => {
    expect(ARENA_OBSTACLES).toHaveLength(20);
    expect(BRAZIER_PLACEMENTS).toHaveLength(14);
    expect(TOTAL_WAVES).toBe(5);
    expect(WAVE_SPAWNS).toHaveLength(TOTAL_WAVES);

    // Orthogonal palette tokens
    expect(PALETTE.parryGreenCore).toBe("#7CFF9E");
    expect(PALETTE.superheatWhite).toBe("#FFF0C2");
    expect(PALETTE.plasmaBlue).toBe("#5CD2EB");
    expect(PALETTE.acidChartreuse).toBe("#D8E035");
    expect(PALETTE.moraleGold).toBe("#FFD166");
    expect(PALETTE.dazeViolet).toBe("#B25CFF");
    expect(PALETTE.bossCrimson).toBe("#E6353B");

    const destructibles = ARENA_OBSTACLES.filter((o) => o.destructible);
    const battlements = ARENA_OBSTACLES.filter((o) => o.kind === "battlement");
    const ledges = ARENA_OBSTACLES.filter((o) => o.kind === "ledge");
    const pillars = ARENA_OBSTACLES.filter((o) => o.kind === "pillar");
    expect(destructibles).toHaveLength(4);
    expect(battlements).toHaveLength(4);
    expect(ledges).toHaveLength(4);
    expect(pillars).toHaveLength(8);

    for (const obs of ARENA_OBSTACLES) {
      const zoneHalfW = getZoneHalfWidthAtZ(obs.z);
      expect(Math.abs(obs.x) + obs.halfW).toBeLessThan(zoneHalfW);
      expect(obs.z - obs.halfD).toBeGreaterThan(ZONE_3_MIN_Z);
      expect(obs.z + obs.halfD).toBeLessThan(ZONE_1_MAX_Z);
      // Sentinel Shrine must stay unobstructed
      const shrineOverlapsX = Math.abs(SENTINEL_SHRINE_POS.x - obs.x) < obs.halfW + 1.4;
      const shrineOverlapsZ = Math.abs(SENTINEL_SHRINE_POS.z - obs.z) < obs.halfD + 1.4;
      expect(shrineOverlapsX && shrineOverlapsZ).toBe(false);
    }

    for (const brazier of BRAZIER_PLACEMENTS) {
      expect(Math.abs(brazier.x)).toBeLessThan(getZoneHalfWidthAtZ(brazier.z));
      expect(brazier.z).toBeGreaterThan(ZONE_3_MIN_Z);
      expect(brazier.z).toBeLessThan(ZONE_1_MAX_Z);
    }

    const seenKinds = new Set<EnemyKind>();
    for (const wave of WAVE_SPAWNS) {
      expect(wave.length).toBeGreaterThan(0);
      for (const spawn of wave) {
        seenKinds.add(spawn.kind);
        const radius = ENEMY_RADIUS_MAP[spawn.kind];
        expect(Math.abs(spawn.x) + radius).toBeLessThan(getZoneHalfWidthAtZ(spawn.z));
        expect(spawn.z - radius).toBeGreaterThan(ZONE_3_MIN_Z);
        expect(spawn.z + radius).toBeLessThan(ZONE_1_MAX_Z);
        for (const obs of ARENA_OBSTACLES) {
          const overlapsX = Math.abs(spawn.x - obs.x) < obs.halfW + radius;
          const overlapsZ = Math.abs(spawn.z - obs.z) < obs.halfD + radius;
          expect(overlapsX && overlapsZ).toBe(false);
        }
      }
    }
    expect(seenKinds.size).toBe(8);
  });
});
