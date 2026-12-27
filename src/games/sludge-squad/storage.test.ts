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
        audioMuted: "yes",
        lookSensitivity: "ultra",
        invertY: 1,
      }),
    );
    expect(loadProgress(mem)).toEqual({
      bestScore: 0,
      bestRank: null,
      totalKills: 0,
      missionsCompleted: 3,
      selectedClass: "strike",
      selectedOperation: "sludge-valley",
      audioMuted: false,
      lookSensitivity: "medium",
      invertY: false,
    });

    // Legacy saved JSON without selectedOperation or settings defaults safely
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
      audioMuted: false,
      lookSensitivity: "medium",
      invertY: false,
    });
  });

  it("saves and reloads valid progress including settings and ignores null storage writes", () => {
    const mem = createMemoryStorage();
    const saved = {
      bestScore: 4450,
      bestRank: "S" as const,
      totalKills: 120,
      missionsCompleted: 2,
      selectedClass: "operator" as const,
      selectedOperation: "red-tide" as const,
      audioMuted: true,
      lookSensitivity: "high" as const,
      invertY: true,
    };

    saveProgress(null, saved);
    saveProgress(mem, saved);
    expect(loadProgress(mem)).toEqual(saved);

    const lowSens = {
      ...saved,
      audioMuted: false,
      lookSensitivity: "low" as const,
      invertY: false,
    };
    saveProgress(mem, lowSens);
    expect(loadProgress(mem)).toEqual(lowSens);
  });

  it("records mission results, upgrades rank monotonically on victory, and preserves selectedOperation and settings", () => {
    const withCustomSettings = {
      ...DEFAULT_PROGRESS,
      audioMuted: true,
      lookSensitivity: "high" as const,
      invertY: true,
    };

    // Defeat accumulates kills and score, updates class & operation, does not set rank or missionsCompleted
    const afterDefeat = recordMissionResult(withCustomSettings, {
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
      audioMuted: true,
      lookSensitivity: "high",
      invertY: true,
    });

    // First victory with B rank (omitting operationId preserves previous selection & settings)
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
      audioMuted: true,
      lookSensitivity: "high",
      invertY: true,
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
    expect(afterWinC.audioMuted).toBe(true);
    expect(afterWinC.lookSensitivity).toBe("high");
    expect(afterWinC.invertY).toBe(true);

    // Higher S rank upgrades bestRank and bestScore and keeps settings defaults for legacy progress objects
    const legacyProgress = {
      bestScore: 1000,
      bestRank: "C" as const,
      totalKills: 10,
      missionsCompleted: 1,
      selectedClass: "strike" as const,
    };
    const afterWinS = recordMissionResult(legacyProgress, {
      victory: true,
      score: 5100,
      rank: "S",
      kills: 60,
      classId: "operator",
    });
    expect(afterWinS.bestRank).toBe("S");
    expect(afterWinS.bestScore).toBe(5100);
    expect(afterWinS.missionsCompleted).toBe(2);
    expect(afterWinS.selectedOperation).toBe("sludge-valley");
    expect(afterWinS.audioMuted).toBe(false);
    expect(afterWinS.lookSensitivity).toBe("medium");
    expect(afterWinS.invertY).toBe(false);
  });
});
