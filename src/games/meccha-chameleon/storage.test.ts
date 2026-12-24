import { describe, expect, it } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import { STORAGE_KEY } from "./constants.ts";
import {
  createDefaultHighScoreRecord,
  loadHighScores,
  makeStageRoleKey,
  recordRoundResult,
  saveHighScores,
} from "./storage.ts";

function createMemoryStorage(): StorageLike & { readonly store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe("storage", () => {
  it("returns default record when storage is null, empty, or malformed", () => {
    expect(loadHighScores(null)).toEqual(createDefaultHighScoreRecord());

    const mem = createMemoryStorage();
    expect(loadHighScores(mem)).toEqual(createDefaultHighScoreRecord());

    mem.setItem(STORAGE_KEY, "{not valid json");
    expect(loadHighScores(mem)).toEqual(createDefaultHighScoreRecord());

    mem.setItem(STORAGE_KEY, JSON.stringify("primitive"));
    expect(loadHighScores(mem)).toEqual(createDefaultHighScoreRecord());
  });

  it("sanitizes corrupted negative/NaN/overflow numeric fields on load", () => {
    const mem = createMemoryStorage();
    mem.setItem(
      STORAGE_KEY,
      JSON.stringify({
        bestScoreByStageRole: {
          "party-mansion:hider": 1820.9,
          "barn-studio:seeker": -50,
          "": 999,
        },
        roundsPlayed: -4,
        bestCamoPercent: 185,
      }),
    );

    const loaded = loadHighScores(mem);
    expect(loaded.bestScoreByStageRole).toEqual({ "party-mansion:hider": 1820 });
    expect(loaded.roundsPlayed).toBe(0);
    expect(loaded.bestCamoPercent).toBe(100);
  });

  it("persists high scores, increments roundsPlayed, and reports isNewBest accurately", () => {
    const mem = createMemoryStorage();
    const initial = loadHighScores(mem);

    const first = recordRoundResult(initial, "party-mansion", "hider", 1540, 91, mem);
    expect(first.isNewBest).toBe(true);
    expect(first.updated.roundsPlayed).toBe(1);
    expect(first.updated.bestCamoPercent).toBe(91);
    expect(first.updated.bestScoreByStageRole[makeStageRoleKey("party-mansion", "hider")]).toBe(
      1540,
    );

    // Lower score does not overwrite best, still increments roundsPlayed
    const second = recordRoundResult(first.updated, "party-mansion", "hider", 1200, 96, mem);
    expect(second.isNewBest).toBe(false);
    expect(second.updated.roundsPlayed).toBe(2);
    expect(second.updated.bestCamoPercent).toBe(96);
    expect(second.updated.bestScoreByStageRole["party-mansion:hider"]).toBe(1540);

    // Reload from storage matches exactly
    expect(loadHighScores(mem)).toEqual(second.updated);
  });

  it("tolerates throwing storage without crashing", () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {},
    };
    expect(() => {
      saveHighScores(createDefaultHighScoreRecord(), broken);
    }).not.toThrow();
    expect(loadHighScores(broken)).toEqual(createDefaultHighScoreRecord());
  });
});
