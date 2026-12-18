import { describe, expect, it } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import {
  computeNightScore,
  loadNightRecords,
  NIGHT_RECORDS_STORAGE_KEY,
  saveNightRecord,
} from "./scoring.ts";

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe("night-of-the-shape scoring & persistence", () => {
  it("awards S rank BOOGEYMAN for spotless stealth, environmental, and sabotage runs", () => {
    const score = computeNightScore({
      nightId: 1,
      totalTargets: 12,
      stealthKills: 12,
      environmentalKills: 3,
      fuseBoxesSabotaged: 2,
      chasesTriggered: 0,
      bodiesDiscovered: 0,
      elapsedNightSec: 85,
      parTimeSec: 185,
    });
    expect(score.baseScore).toBe(1200);
    expect(score.stealthBonus).toBe(1800);
    expect(score.environmentalBonus).toBe(750);
    expect(score.sabotageBonus).toBe(300);
    expect(score.ghostBonus).toBe(500);
    expect(score.alertPenalty).toBe(0);
    expect(score.rank).toBe("S");
    expect(score.rankTitle).toBe("BOOGEYMAN");
    expect(score.totalScore).toBeGreaterThan(4500);
  });

  it("awards A, B, and C ranks appropriately and floors net bonus at zero", () => {
    const rankA = computeNightScore({
      nightId: 1,
      totalTargets: 12,
      stealthKills: 8,
      environmentalKills: 1,
      fuseBoxesSabotaged: 1,
      chasesTriggered: 1,
      bodiesDiscovered: 0,
      elapsedNightSec: 150,
      parTimeSec: 185,
    });
    expect(rankA.rank).toBe("A");
    expect(rankA.rankTitle).toBe("THE SHAPE");

    const rankB = computeNightScore({
      nightId: 2,
      totalTargets: 12,
      stealthKills: 5,
      environmentalKills: 0,
      fuseBoxesSabotaged: 0,
      chasesTriggered: 2,
      bodiesDiscovered: 1,
      elapsedNightSec: 170,
      parTimeSec: 170,
    });
    expect(rankB.rank).toBe("B");
    expect(rankB.rankTitle).toBe("STALKER");

    const rankC = computeNightScore({
      nightId: 3,
      totalTargets: 12,
      stealthKills: 0,
      environmentalKills: 0,
      fuseBoxesSabotaged: 0,
      chasesTriggered: 12,
      bodiesDiscovered: 6,
      elapsedNightSec: 320,
      parTimeSec: 160,
    });
    expect(rankC.rank).toBe("C");
    expect(rankC.rankTitle).toBe("PROWLER");
    expect(rankC.totalScore).toBe(1200); // Never dips below base target completion score
  });

  it("persists per-night best scores, ranks, and fastest times cleanly", () => {
    const storage = createMemoryStorage();
    expect(loadNightRecords(storage)).toEqual({});

    const first = saveNightRecord(1, 2950, "A", 142, storage);
    expect(first.isNewRecord).toBe(true);
    expect(first.records[1]).toEqual({ bestScore: 2950, bestRank: "A", bestTimeSec: 142 });

    // Lower score but faster time keeps best score/rank while recording fastest time
    const second = saveNightRecord(1, 2200, "B", 118, storage);
    expect(second.isNewRecord).toBe(false);
    expect(second.records[1]).toEqual({ bestScore: 2950, bestRank: "A", bestTimeSec: 118 });

    // Higher score upgrades rank & marks new record
    const third = saveNightRecord(1, 3900, "S", 130, storage);
    expect(third.isNewRecord).toBe(true);
    expect(third.records[1]).toEqual({ bestScore: 3900, bestRank: "S", bestTimeSec: 118 });

    // Separate night record persists independently
    saveNightRecord(3, 3100, "A", 155, storage);
    const reloaded = loadNightRecords(storage);
    expect(reloaded[1]?.bestRank).toBe("S");
    expect(reloaded[3]?.bestScore).toBe(3100);
  });

  it("ignores corrupted storage payloads and sanitizes non-finite save inputs gracefully", () => {
    const storage = createMemoryStorage();
    storage.setItem(
      NIGHT_RECORDS_STORAGE_KEY,
      JSON.stringify({ "1": { bestScore: -5, bestRank: "Z", bestTimeSec: 10 }, "2": "bad" }),
    );
    expect(loadNightRecords(storage)).toEqual({});

    const sanitized = saveNightRecord(1, Number.NaN, "C", Number.POSITIVE_INFINITY, storage);
    expect(sanitized.records[1]).toEqual({ bestScore: 0, bestRank: "C", bestTimeSec: 0 });
  });
});
