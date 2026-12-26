import { describe, expect, it } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import { STORAGE_KEY } from "./constants.ts";
import { DEFAULT_PROGRESS, loadProgress, recordMissionResult, saveProgress } from "./storage.ts";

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

describe("storage", () => {
  it("returns defaults safely when storage is null, empty, or malformed", () => {
    expect(loadProgress(null)).toEqual(DEFAULT_PROGRESS);

    const mem = createMemoryStorage();
    expect(loadProgress(mem)).toEqual(DEFAULT_PROGRESS);

    mem.setItem(STORAGE_KEY, "{not-valid-json");
    expect(loadProgress(mem)).toEqual(DEFAULT_PROGRESS);

    mem.setItem(STORAGE_KEY, JSON.stringify("not-an-object"));
    expect(loadProgress(mem)).toEqual(DEFAULT_PROGRESS);

    // Invalid/negative field values sanitize cleanly
    mem.setItem(
      STORAGE_KEY,
      JSON.stringify({
        bestScore: -999,
        bestRank: "Z",
        totalKills: Number.NaN,
        missionsCompleted: 3.9,
        selectedClass: "unknown-class",
        selectedOperation: "nonexistent-op",
      }),
    );
    expect(loadProgress(mem)).toEqual({
      bestScore: 0,
      bestRank: null,
      totalKills: 0,
      missionsCompleted: 3,
      selectedClass: "strike",
      selectedOperation: "sludge-valley",
    });

    // Legacy saved JSON without selectedOperation defaults safely to "sludge-valley"
    mem.setItem(
      STORAGE_KEY,
      JSON.stringify({
        bestScore: 1800,
        bestRank: "A",
        totalKills: 50,
        missionsCompleted: 1,
        selectedClass: "medic",
      }),
    );
    expect(loadProgress(mem)).toEqual({
      bestScore: 1800,
      bestRank: "A",
      totalKills: 50,
      missionsCompleted: 1,
      selectedClass: "medic",
      selectedOperation: "sludge-valley",
    });
  });

  it("saves and reloads valid progress including selectedOperation and ignores null storage writes", () => {
    const mem = createMemoryStorage();
    const saved = {
      bestScore: 4450,
      bestRank: "S" as const,
      totalKills: 120,
      missionsCompleted: 2,
      selectedClass: "operator" as const,
      selectedOperation: "red-tide" as const,
    };

    saveProgress(null, saved);
    saveProgress(mem, saved);
    expect(loadProgress(mem)).toEqual(saved);
  });

  it("records mission results, upgrades rank monotonically on victory, and preserves selectedOperation", () => {
    // Defeat accumulates kills and score, updates class & operation, does not set rank or missionsCompleted
    const afterDefeat = recordMissionResult(DEFAULT_PROGRESS, {
      victory: false,
      score: 1200,
      rank: "C",
      kills: 24,
      classId: "medic",
      operationId: "slob-blitz",
    });
    expect(afterDefeat).toEqual({
      bestScore: 1200,
      bestRank: null,
      totalKills: 24,
      missionsCompleted: 0,
      selectedClass: "medic",
      selectedOperation: "slob-blitz",
    });

    // First victory with B rank (omitting operationId preserves previous selection)
    const afterWinB = recordMissionResult(afterDefeat, {
      victory: true,
      score: 2600,
      rank: "B",
      kills: 40,
      classId: "defender",
    });
    expect(afterWinB).toEqual({
      bestScore: 2600,
      bestRank: "B",
      totalKills: 64,
      missionsCompleted: 1,
      selectedClass: "defender",
      selectedOperation: "slob-blitz",
    });

    // Lower rank victory does not downgrade bestRank or bestScore
    const afterWinC = recordMissionResult(afterWinB, {
      victory: true,
      score: 1500,
      rank: "C",
      kills: 15,
      classId: "strike",
      operationId: "red-tide",
    });
    expect(afterWinC.bestRank).toBe("B");
    expect(afterWinC.bestScore).toBe(2600);
    expect(afterWinC.totalKills).toBe(79);
    expect(afterWinC.missionsCompleted).toBe(2);
    expect(afterWinC.selectedOperation).toBe("red-tide");

    // Higher S rank upgrades bestRank and bestScore
    const afterWinS = recordMissionResult(afterWinC, {
      victory: true,
      score: 5100,
      rank: "S",
      kills: 60,
      classId: "operator",
    });
    expect(afterWinS.bestRank).toBe("S");
    expect(afterWinS.bestScore).toBe(5100);
    expect(afterWinS.missionsCompleted).toBe(3);
    expect(afterWinS.selectedOperation).toBe("red-tide");
  });
});
