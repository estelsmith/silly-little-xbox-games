import { beforeEach, describe, expect, it } from "vitest";
import { DIFFICULTY } from "./config.ts";
import { STEP_SEC } from "./contracts.ts";
import type { GameState, RunState } from "./contracts.ts";
import type { StorageLike } from "../../shared/storage.ts";
import {
  clearRun,
  loadRecords,
  loadRun,
  loadSettings,
  sanitizeRun,
  saveRecords,
  saveRun,
  saveSettings,
} from "./storage.ts";
import { createPose } from "./simulation/poses.ts";
import { validateParts } from "./simulation/raft.ts";
import { nextRandom, randomInt } from "./simulation/rng.ts";
import { neutralIntent } from "./simulation/testBots.ts";
import { applyCommand, createGameState, stepGame } from "./simulation/voyage.ts";

const RUN_KEY = "silly-little-xbox-games:tidewrack-rascals:run:v1";
const SETTINGS_KEY = "silly-little-xbox-games:tidewrack-rascals:settings:v1";

function createStorage(): StorageLike & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

const BROKEN: StorageLike = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

/** A run as it stands at the first harbour, the usual moment to save. */
function savedRun(): RunState {
  const { run } = createPose("harbour");
  run.chart.forEach((column, index) => {
    for (const node of column.nodes) {
      node.status = index < run.columnIndex ? "passed" : "ahead";
    }
  });
  return run;
}

type Mutable = Record<string, unknown>;

/** A saved run as loose JSON, ready to be tampered with. */
function loose(): Mutable {
  return JSON.parse(JSON.stringify(savedRun())) as Mutable;
}

/** Continues a run and pushes through every phase it meets for a while. */
function playOn(run: RunState, seconds: number): GameState {
  const state = createGameState(1, "blustery");
  applyCommand(state, { type: "continueRun", run }, []);
  for (let i = 0; i < seconds / STEP_SEC; i += 1) {
    if (i % 30 === 0) {
      applyCommand(state, { type: "chooseNode", index: 0 }, []);
      applyCommand(state, { type: "leaveOddity" }, []);
      applyCommand(state, { type: "payCrew", full: false }, []);
      applyCommand(state, { type: "castOff" }, []);
    }
    stepGame(state, neutralIntent(), STEP_SEC, []);
  }
  return state;
}

describe("the saved voyage", () => {
  let storage = createStorage();

  beforeEach(() => {
    storage = createStorage();
  });

  it("comes back as it was, back on its feet", () => {
    const run = savedRun();
    run.finaleStage = 2;
    run.finaleTargetHp = [80, 0, 33, 80];
    expect(saveRun(run, storage)).toBe(true);
    const loaded = loadRun(storage);
    expect(loaded).toMatchObject({
      seed: run.seed,
      rng: run.rng,
      pips: run.pips,
      scrap: run.scrap,
      corks: run.corks,
      columnIndex: run.columnIndex,
      finaleStage: 2,
      finaleTargetHp: [80, 0, 33, 80],
      hintsSeen: run.hintsSeen,
      tally: run.tally,
    });
    expect(loaded?.raft.parts).toEqual(run.raft.parts);
    expect(loaded?.chart).toEqual(run.chart);
    expect(loaded?.crew.map(({ id, name, cheer }) => ({ id, name, cheer }))).toEqual(
      run.crew.map(({ id, name, cheer }) => ({ id, name, cheer })),
    );
    clearRun(storage);
    expect(loadRun(storage)).toBeNull();
  });

  it("copes with no storage at all", () => {
    expect(saveRun(savedRun(), BROKEN)).toBe(false);
    expect(loadRun(BROKEN)).toBeNull();
    expect(loadRun(null)).toBeNull();
    expect(() => {
      clearRun(BROKEN);
      clearRun(null);
      clearRun();
    }).not.toThrow();
    storage.setItem(RUN_KEY, "{not json");
    expect(loadRun(storage)).toBeNull();
  });

  it("rejects saves that make no sense", () => {
    const spoil: readonly ((run: Mutable) => void)[] = [
      (run) => (run["columnIndex"] = 10),
      (run) => (run["columnIndex"] = 1.5),
      (run) => (run["difficulty"] = "stormy"),
      (run) => (run["rng"] = null),
      (run) => (run["rng"] = { value: -1 }),
      (run) => (run["chart"] = []),
      (run) => (run["chart"] = Array.from({ length: 10 }, () => ({ nodes: [] }))),
      (run) => (run["chart"] = Array.from({ length: 10 }, () => ({ nodes: [null] }))),
      (run) => (run["chart"] = Array.from({ length: 10 }, () => ({ nodes: [{ kind: "fight" }] }))),
      (run) => (run["raft"] = []),
      (run) => (run["raft"] = { parts: [{ id: 1, kind: "anvil", col: 0, row: 0 }] }),
      (run) => (run["raft"] = { parts: [{ id: 1, kind: "barrel", col: 44, row: 0 }] }),
      (run) => (run["raft"] = { parts: [{ id: 1, kind: "lobber", col: 4, row: 3 }] }),
      (run) => {
        const part = { id: 1, kind: "barrel", col: 4, row: 0 };
        run["raft"] = { parts: [part, { ...part, col: 5 }] };
      },
      (run) => (run["crew"] = "everyone"),
      (run) => (run["crew"] = [{ id: 1, name: "X", species: "stoat", trait: "superstitious" }]),
      (run) => (run["crew"] = [{ id: 1, name: "", species: "crab", trait: "superstitious" }]),
      (run) => {
        const crab = { id: 1, name: "X", species: "crab", trait: "superstitious" };
        run["crew"] = [crab, crab];
      },
    ];
    for (const change of spoil) {
      const run = loose();
      expect(sanitizeRun(run)).not.toBeNull();
      change(run);
      expect(sanitizeRun(run)).toBeNull();
    }
    for (const junk of [null, undefined, 4, "run", [], {}]) {
      expect(sanitizeRun(junk)).toBeNull();
    }
  });

  it("remembers a wash-up, and reads saves from before that was written down", () => {
    const run = savedRun();
    run.isAshore = true;
    expect(sanitizeRun(structuredClone(run))?.isAshore).toBe(true);
    const { isAshore, ...old } = structuredClone(run);
    expect(isAshore).toBe(true);
    expect(sanitizeRun(old)?.isAshore).toBe(false);
  });

  it("trims silly numbers back to sense", () => {
    const run = loose();
    Object.assign(run, {
      pips: -40,
      scrap: 1e99,
      grub: "lots",
      corks: 99,
      water: 100,
      whistle: "yodel",
      finaleStage: 7,
      finaleTargetHp: [1e9],
      hintsSeen: ["hook", "hook", "nonsense"],
      tally: null,
      elapsedSec: null,
    });
    expect(sanitizeRun(run)).toMatchObject({
      pips: 0,
      scrap: 1_000_000,
      grub: 0,
      corks: DIFFICULTY.blustery.corks,
      water: 99,
      whistle: "steady",
      finaleStage: 2,
      hintsSeen: ["hook"],
      elapsedSec: 0,
    });
  });

  it("survives any tampering (I13)", () => {
    const rng = { value: 99 };
    const junk: readonly unknown[] = [null, -1, 0, 1, 7, 1e12, 0.5, "x", "fight", true, [], {}];
    let accepted = 0;
    for (let round = 0; round < 400; round += 1) {
      const run = loose();
      for (let change = 0; change <= randomInt(rng, 3); change += 1) {
        let target: unknown = run;
        for (let depth = 0; depth < 6; depth += 1) {
          const object = target as Mutable;
          const keys = Object.keys(object);
          const key = keys[randomInt(rng, keys.length)];
          if (key === undefined) {
            break;
          }
          const inner = object[key];
          if (typeof inner !== "object" || inner === null || nextRandom(rng) < 0.12) {
            if (nextRandom(rng) < 0.2) {
              Reflect.deleteProperty(object, key);
            } else {
              object[key] = junk[randomInt(rng, junk.length)];
            }
            break;
          }
          target = inner;
        }
      }
      const clean = sanitizeRun(run);
      if (!clean) {
        continue;
      }
      accepted += 1;
      expect(validateParts(clean.raft.parts)).toBeNull();
      const again: unknown = JSON.parse(JSON.stringify(clean));
      expect(sanitizeRun(again)).toEqual(clean);
      if (accepted % 5 === 0) {
        const { run: after } = playOn(clean, 60);
        expect(Number.isFinite(after.water + after.pips + after.scrap + after.grub)).toBe(true);
      }
    }
    expect(accepted).toBeGreaterThan(100);
  });
});

describe("settings and records", () => {
  it("default, round-trip and clamp", () => {
    const storage = createStorage();
    const defaults = loadSettings(storage);
    expect(defaults).toEqual({
      music: 6,
      sfx: 8,
      shake: true,
      wobble: true,
      difficulty: "blustery",
    });
    const mine = { music: 0, sfx: 10, shake: false, wobble: false, difficulty: "barmy" } as const;
    saveSettings(mine, storage);
    expect(loadSettings(storage)).toEqual(mine);
    storage.setItem(SETTINGS_KEY, JSON.stringify({ music: 400, sfx: null, difficulty: "x" }));
    expect(loadSettings(storage)).toEqual({ ...defaults, music: 10 });
    storage.setItem(SETTINGS_KEY, "[1]");
    expect(loadSettings(storage)).toEqual(defaults);
    expect(loadSettings(BROKEN)).toEqual(defaults);
  });

  it("keep the best of each record", () => {
    const storage = createStorage();
    expect(loadRecords(storage)).toEqual({ bestScore: 0, voyagesWon: 0 });
    saveRecords({ bestScore: 400, voyagesWon: 1 }, storage);
    expect(saveRecords({ bestScore: 90, voyagesWon: 2 }, storage)).toEqual({
      bestScore: 400,
      voyagesWon: 2,
    });
    expect(loadRecords(storage)).toEqual({ bestScore: 400, voyagesWon: 2 });
  });
});
