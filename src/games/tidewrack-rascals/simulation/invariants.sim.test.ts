/** The anti-softlock rules from the plan, one block each: whatever happens, the game goes on. */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { nextRandom } from "../../../shared/gameMath.ts";
import {
  BRAWL_SEC,
  CHART_COLUMNS,
  DIFFICULTY,
  DIG_SEC,
  PARTS,
  PULL_METER_SEC,
  REGION_COLUMNS,
  RETREAT_AFTER_SEC,
  RETREAT_HOLD_SEC,
  STEP_LIMIT_SEC,
} from "../config.ts";
import { GRID_COLS, GRID_ROWS, STEP_SEC } from "../contracts.ts";
import type {
  CaptainIntent,
  GameState,
  PartKind,
  RaftState,
  RivalId,
  SimEvent,
  WhistleId,
} from "../contracts.ts";
import { sanitizeRun } from "../storage.ts";
import { spawnBoarders } from "./boarding.ts";
import { createChart, expectedColumnKind } from "./chart.ts";
import { setFinaleStage } from "./finale.ts";
import { computeNavField, createNavField, getNavGrid, isWalking, workCellFor } from "./nav.ts";
import { ODDITIES } from "./oddities.ts";
import { POSE_IDS, createPose, outfitForRegion, visitNode } from "./poses.ts";
import {
  checkPlacement,
  checkRemoval,
  createStartingRaft,
  damagePart,
  ensureSeaworthy,
  isFloat,
  isGun,
  placePart,
  raftStats,
  removePart,
  validateParts,
} from "./raft.ts";
import { randomInt } from "./rng.ts";
import { CARELESS, COMPETENT, GOOD, IDLE, neutralIntent, playVoyage } from "./testBots.ts";
import type { BotRun, BotSkill } from "./testBots.ts";
import { applyCommand, createGameState, skipLeg, stepGame } from "./voyage.ts";

const KINDS = Object.keys(PARTS) as PartKind[];
const isDeck = (kind: PartKind): boolean => PARTS[kind].partClass === "deck";
const WHISTLES: readonly WhistleId[] = ["steady", "allHands", "shipshape", "takeFive", "repel"];

function voyage(seed = 5): GameState {
  const state = createGameState(seed, "blustery");
  applyCommand(state, { type: "newRun", seed, difficulty: "blustery" }, []);
  return state;
}

function play(state: GameState, seconds: number, intent = neutralIntent()): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / STEP_SEC); i += 1) {
    stepGame(state, intent, STEP_SEC, out);
  }
  return out;
}

/** Follows a voyage step by step and complains the moment a rule is broken. */
class Referee {
  private column = 0;
  private corks: number;
  private water = 0;
  swamped = 0;

  constructor(state: GameState) {
    this.corks = state.run.corks;
  }

  watch(state: GameState, events: readonly SimEvent[]): void {
    const { run } = state;
    const swampings = events.filter((event) => event.type === "swamped").length;
    this.swamped += swampings;
    if (run.columnIndex < this.column || run.columnIndex > this.column + 1) {
      throw new Error(`column jumped from ${String(this.column)} to ${String(run.columnIndex)}`);
    }
    // I3: a Cork goes only with a swamping, one at a time.
    const lastOne = state.result?.outcome === "lost";
    if (this.corks - run.corks !== swampings - (lastOne ? 1 : 0)) {
      throw new Error("a Cork went missing");
    }
    if (lastOne && (swampings !== 1 || run.corks !== 0)) {
      throw new Error("lost with Corks to spare");
    }
    if (![run.pips, run.scrap, run.grub, run.water].every((n) => Number.isFinite(n) && n >= 0)) {
      throw new Error("a number went bad");
    }
    this.column = run.columnIndex;
    this.corks = run.corks;
    this.water = Math.max(this.water, run.water);
  }

  get highWater(): number {
    return this.water;
  }
}

/** Presses anything, whenever, and picks any legal choice in the menus. */
function randomIntent(rng: { value: number }, intent: CaptainIntent): void {
  const maybe = (chance: number): boolean => nextRandom(rng) < chance;
  if (maybe(0.05)) {
    intent.moveX = randomInt(rng, 3) - 1;
    intent.moveY = randomInt(rng, 3) - 1;
    intent.aimDeg = maybe(0.5) ? nextRandom(rng) * 120 - 20 : null;
    intent.workHeld = maybe(0.4);
    intent.fireHeld = maybe(0.4);
    intent.backHeld = maybe(0.05);
  }
  intent.usePressed = maybe(0.02);
  intent.workPressed = maybe(0.05);
  intent.specialPressed = maybe(0.02);
  intent.hopPressed = maybe(0.03);
  intent.firePressed = maybe(0.05);
}

function randomMenus(state: GameState, rng: { value: number }): void {
  const { run } = state;
  const roll = (max: number): number => randomInt(rng, max);
  switch (state.phase) {
    case "chart":
      applyCommand(
        state,
        { type: "chooseNode", index: roll(run.chart[run.columnIndex]?.nodes.length ?? 0) },
        [],
      );
      // Most legs are skipped, to spend the time where the danger is.
      if (nextRandom(rng) < 0.7) {
        skipLeg(state, []);
      }
      return;
    case "oddity":
      applyCommand(state, { type: "chooseOddity", option: roll(4) }, []);
      applyCommand(state, { type: "leaveOddity" }, []);
      return;
    case "harbour": {
      applyCommand(state, { type: "payCrew", full: roll(2) === 0 }, []);
      applyCommand(state, { type: "payCrew", full: false }, []);
      applyCommand(state, { type: "hire", index: roll(4) }, []);
      applyCommand(state, { type: "openOverlay", overlay: "build" }, []);
      for (let i = 0; i < 12; i += 1) {
        const kind = KINDS[roll(KINDS.length)] ?? "barrel";
        applyCommand(state, { type: "place", kind, col: roll(GRID_COLS), row: roll(4) }, []);
        applyCommand(state, { type: "dismantle", partId: roll(run.raft.nextPartId + 1) }, []);
      }
      applyCommand(state, { type: "undoBuild" }, []);
      applyCommand(state, { type: "closeOverlay" }, []);
      applyCommand(state, { type: "castOff" }, []);
      return;
    }
    default:
  }
}

/** These tests are long and never pause, so let the test runner breathe between them. */
async function breathe(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

afterEach(breathe);

describe("I1 forward progress", () => {
  // 200 seeds, 25 at a time, at the longest step the game allows.
  it.each([0, 25, 50, 75, 100, 125, 150, 175])(
    "lets a player pressing anything at all reach the end, from seed %i",
    (first) => {
      const outcomes = new Set<string>();
      for (let seed = first; seed < first + 25; seed += 1) {
        const state = voyage(seed);
        const referee = new Referee(state);
        const rng = { value: seed + 1000 };
        const intent = neutralIntent();
        const events: SimEvent[] = [];
        let steps = 0;
        while (state.phase !== "result" && steps < 60 * 60 * 20) {
          events.length = 0;
          randomMenus(state, rng);
          randomIntent(rng, intent);
          if (nextRandom(rng) < 0.002) {
            const whistle = WHISTLES[randomInt(rng, WHISTLES.length)] ?? "steady";
            applyCommand(state, { type: "whistle", whistle }, events);
          }
          stepGame(state, intent, STEP_LIMIT_SEC, events);
          referee.watch(state, events);
          steps += 1;
        }
        expect(state.phase, `seed ${String(seed)}`).toBe("result");
        outcomes.add(state.result?.outcome ?? "none");
      }
      expect(outcomes.has("lost")).toBe(true);
    },
    120_000,
  );

  it("moves on a column however an encounter ends", () => {
    const start = (kind: "fight" | "dig" | "oddity"): GameState => {
      const state = voyage();
      const rival = kind === "fight" ? "gulls" : null;
      visitNode(state, 3, { kind, danger: 1, rival, oddity: null }, []);
      return state;
    };
    const won = start("fight");
    if (won.duel) {
      won.duel.nerve = 0;
    }
    const fled = start("fight");
    const swamped = start("fight");
    swamped.run.water = 101;
    const dug = start("dig");
    if (dug.dig) {
      dug.dig.remainingSec = STEP_SEC / 2;
    }
    const left = start("oddity");
    applyCommand(left, { type: "leaveOddity" }, []);
    if (fled.duel) {
      fled.duel.elapsedSec = RETREAT_AFTER_SEC;
      fled.duel.retreatHoldSec = RETREAT_HOLD_SEC;
      fled.run.scrap = 10;
    }
    for (const state of [won, fled, swamped, dug, left]) {
      stepGame(state, { ...neutralIntent(), backHeld: true }, STEP_SEC, []);
      expect(state.run.columnIndex).toBe(4);
      expect(["chart", "harbour"]).toContain(state.phase);
    }
  });
});

describe("I2 a gentle option", () => {
  it("is in every encounter column, with a fight and a dig in every region", () => {
    for (let seed = 0; seed < 500; seed += 1) {
      const chart = createChart({ value: seed });
      chart.forEach((column, index) => {
        if (expectedColumnKind(index) === "encounter") {
          expect(column.nodes.some((node) => node.danger === 1)).toBe(true);
        }
      });
      for (let region = 0; region < 3; region += 1) {
        const kinds = chart
          .slice(region * REGION_COLUMNS, (region + 1) * REGION_COLUMNS)
          .flatMap((column) => column.nodes.map((node) => node.kind));
        expect(kinds).toContain("fight");
        expect(kinds).toContain("dig");
      }
    }
  });
});

describe("I3 only Corks end the game", () => {
  it("spends one per swamping, and loses only when there are none", () => {
    const state = voyage();
    const { corks } = DIFFICULTY.blustery;
    for (let spent = 1; spent <= corks; spent += 1) {
      state.run.water = 0;
      visitNode(state, spent, { kind: "fight", danger: 1, rival: "gulls", oddity: null }, []);
      state.run.water = 101;
      play(state, STEP_SEC);
      expect(state.phase).toBe("harbour");
      expect(state.run).toMatchObject({ corks: corks - spent, water: 0 });
      expect(state.run.tally.corksSpent).toBe(spent);
      expect(state.run.raft.parts.some((part) => part.holed || part.wrecked)).toBe(false);
    }
    visitNode(state, 5, { kind: "fight", danger: 1, rival: "gulls", oddity: null }, []);
    state.run.water = 101;
    play(state, STEP_SEC);
    expect(state.result?.outcome).toBe("lost");
  });

  it("covers sinking on the way to a harbour too", () => {
    const state = voyage();
    state.run.columnIndex = 2;
    applyCommand(state, { type: "castOff" }, []);
    state.run.columnIndex = 2;
    applyCommand(state, { type: "chooseNode", index: 0 }, []);
    state.run.water = 101;
    play(state, STEP_SEC);
    expect(state.phase).toBe("harbour");
    expect(state.harbour).toMatchObject({ washedUp: false, shareOut: "due" });
    applyCommand(state, { type: "payCrew", full: false }, []);
    applyCommand(state, { type: "castOff" }, []);
    expect(state.run.columnIndex).toBe(3);
  });
});

/** Builds at random with every legal part, then breaks things at random. */
function randomRaft(rng: { value: number }, tries: number): RaftState {
  const raft = createStartingRaft();
  for (let i = 0; i < tries; i += 1) {
    const kind = KINDS[randomInt(rng, KINDS.length)] ?? "barrel";
    const col = randomInt(rng, GRID_COLS);
    const row = randomInt(rng, GRID_ROWS);
    if (checkPlacement(raft, kind, col, row) === null) {
      placePart(raft, kind, col, row);
    }
    if (nextRandom(rng) < 0.1) {
      const part = raft.parts[randomInt(rng, raft.parts.length)];
      if (part && checkRemoval(raft, part.id) === null) {
        removePart(raft, part.id);
      }
    }
  }
  return raft;
}

function batter(raft: RaftState, rng: { value: number }, hits: number): void {
  for (let i = 0; i < hits; i += 1) {
    const part = raft.parts[randomInt(rng, raft.parts.length)];
    if (part) {
      damagePart(raft, part.id, 10 + nextRandom(rng) * 60, []);
    }
  }
}

describe("I4 always seaworthy", () => {
  it("after ensureSeaworthy, whatever is left of the raft", () => {
    const rng = { value: 4 };
    for (let round = 0; round < 400; round += 1) {
      const raft = randomRaft(rng, 40);
      const kept = raft.parts.filter(() => nextRandom(rng) < 0.5);
      raft.parts.splice(0, raft.parts.length, ...(round === 0 ? [] : kept));
      ensureSeaworthy(raft);
      expect(raft.parts.some((part) => isFloat(part.kind))).toBe(true);
      expect(raft.parts.some((part) => isDeck(part.kind))).toBe(true);
      expect(raft.parts.some((part) => isGun(part.kind))).toBe(true);
      const { buoyancy, weight } = raftStats(raft);
      expect(buoyancy).toBeGreaterThanOrEqual(weight);
      expect(validateParts(raft.parts)).toBeNull();
    }
  });
});

describe("I5 the last of a kind", () => {
  it("cannot be broken up or destroyed", () => {
    const rng = { value: 55 };
    for (let round = 0; round < 60; round += 1) {
      const raft = randomRaft(rng, 30);
      batter(raft, rng, 400);
      for (const isKind of [isFloat, isDeck, isGun]) {
        const left = raft.parts.filter((part) => isKind(part.kind));
        expect(left.length).toBeGreaterThan(0);
        const [last] = left;
        if (left.length === 1 && last) {
          expect(checkRemoval(raft, last.id)).toBe("lastOfKind");
        }
      }
    }
  });
});

describe("I6 every part can be reached", () => {
  it("for any raft, however battered", () => {
    const rng = { value: 6 };
    const field = createNavField();
    for (let round = 0; round < 300; round += 1) {
      const raft = randomRaft(rng, 60);
      batter(raft, rng, randomInt(rng, 40));
      const nav = getNavGrid(raft);
      computeNavField(nav, nav.anchor, field);
      for (const part of raft.parts) {
        const cell = workCellFor(raft, nav, part);
        expect(Number.isFinite(field.cost[cell]), `${part.kind} in round ${String(round)}`).toBe(
          true,
        );
      }
    }
  });
});

describe("I7 nobody stuck", () => {
  it("while the raft is shot from under captain, crew and boarders alike", () => {
    const field = createNavField();
    for (let seed = 0; seed < 25; seed += 1) {
      const rng = { value: seed + 70 };
      const state = voyage(seed);
      outfitForRegion(state, 2);
      visitNode(state, 6, { kind: "fight", danger: 3, rival: "stoats", oddity: null }, []);
      state.godMode = true;
      const intent = neutralIntent();
      const stuckFor = new Map<object, number>();
      for (let i = 0; i < 40 / STEP_SEC && state.duel; i += 1) {
        const { duel, run, captain } = state;
        duel.nerve = duel.nerveMax;
        if (i % 45 === 0) {
          batter(run.raft, rng, 1);
          spawnBoarders(state, 2, []);
        }
        if (i % 200 === 0) {
          const kind = KINDS[randomInt(rng, KINDS.length)] ?? "barrel";
          const col = randomInt(rng, GRID_COLS);
          const row = randomInt(rng, 5);
          if (checkPlacement(run.raft, kind, col, row) === null) {
            placePart(run.raft, kind, col, row);
          }
        }
        randomIntent(rng, intent);
        intent.backHeld = false;
        intent.specialPressed = false;
        stepGame(state, intent, STEP_SEC, []);
        const nav = getNavGrid(run.raft);
        computeNavField(nav, nav.anchor, field);
        const walkers = [
          ...(captain.soggySec > 0 ? [] : [captain.walker]),
          ...run.crew.filter((member) => member.soggySec <= 0).map((member) => member.walker),
          ...duel.boarders.filter((boarder) => boarder.active).map((boarder) => boarder.walker),
        ];
        for (const walker of walkers) {
          const fine = Number.isFinite(field.cost[walker.cell]) || isWalking(walker);
          const stuck = fine ? 0 : (stuckFor.get(walker) ?? 0) + STEP_SEC;
          stuckFor.set(walker, stuck);
          expect(stuck).toBeLessThan(3);
        }
      }
    }
  }, 60_000);
});

describe("I8 hunger never kills", () => {
  it("in ten minutes with an empty larder, and the crew fish for their tea", () => {
    const state = voyage();
    applyCommand(state, { type: "castOff" }, []);
    applyCommand(state, { type: "chooseNode", index: 0 }, []);
    const { run } = state;
    run.grub = 0;
    for (const member of run.crew) {
      member.belly = 0;
    }
    for (let i = 0; i < 600 / STEP_SEC; i += 1) {
      if (state.sailing) {
        state.sailing.remainingSec = 1000;
      }
      stepGame(state, neutralIntent(), STEP_SEC, []);
    }
    expect(run.crew).toHaveLength(2);
    expect(state.phase).toBe("sailing");
    expect(run.tally.mealsEaten).toBeGreaterThan(5);
  });

  it("lands one grub each per 20 idle seconds while there is none", () => {
    const state = voyage();
    applyCommand(state, { type: "castOff" }, []);
    applyCommand(state, { type: "chooseNode", index: 0 }, []);
    state.run.grub = 0;
    let caught = 0;
    for (let i = 0; i < 100 / STEP_SEC; i += 1) {
      if (state.sailing) {
        state.sailing.remainingSec = 1000;
      }
      stepGame(state, neutralIntent(), STEP_SEC, []);
      caught += state.run.grub;
      state.run.grub = 0;
      for (const member of state.run.crew) {
        member.belly = 100;
      }
    }
    // Two crew for 100 seconds, less a moment to settle down.
    expect(caught).toBeGreaterThanOrEqual(8);
    expect(caught).toBeLessThanOrEqual(10);
  });
});

describe("I9 poverty never blocks", () => {
  it("lets the penniless hire, pay and leave every harbour", () => {
    for (let seed = 0; seed < 40; seed += 1) {
      for (const column of [2, 5, 8]) {
        const state = voyage(seed);
        Object.assign(state.run, { pips: 0, scrap: 0, grub: 0 });
        visitNode(state, column, { kind: "harbour", danger: 0, rival: null, oddity: null }, []);
        Object.assign(state.run, { pips: 0, scrap: 0 });
        expect(applyCommand(state, { type: "payCrew", full: false }, [])).toBe(true);
        const candidates = state.harbour?.candidates ?? [];
        expect(candidates.filter((candidate) => candidate.free)).toHaveLength(1);
        expect(applyCommand(state, { type: "hire", index: 0 }, [])).toBe(true);
        expect(state.harbour?.candidates.some((candidate) => candidate.free)).toBe(false);
        expect(applyCommand(state, { type: "castOff" }, [])).toBe(true);
        expect(state.run.columnIndex).toBe(column + 1);
      }
    }
  });
});

describe("I10 fights end", () => {
  it("within 300 seconds when the captain does nothing", () => {
    const rivals: readonly RivalId[] = ["gulls", "stoats", "hushmoths", "wrens"];
    for (let region = 0; region < 3; region += 1) {
      for (const rival of rivals) {
        for (const danger of [1, 3]) {
          for (let seed = 0; seed < 6; seed += 1) {
            const state = voyage(seed);
            outfitForRegion(state, region);
            visitNode(state, region * 3, { kind: "fight", danger, rival, oddity: null }, []);
            let seconds = 0;
            while (state.phase === "fight" && seconds <= 300) {
              // Every other fight has no Water, so that only the rival can give in.
              if (seed % 2 === 0) {
                state.run.water = 0;
              }
              stepGame(state, neutralIntent(), STEP_SEC, []);
              seconds += STEP_SEC;
            }
            expect(seconds, `${rival} ${String(region)} ${String(danger)}`).toBeLessThan(300);
          }
        }
      }
    }
  }, 60_000);

  it("lets you run from 15 seconds on, and not before", () => {
    const state = voyage();
    visitNode(state, 0, { kind: "fight", danger: 1, rival: "gulls", oddity: null }, []);
    const { scrap } = state.run;
    const flee = { ...neutralIntent(), backHeld: true };
    play(state, RETREAT_AFTER_SEC - 0.1, flee);
    expect(state.phase).toBe("fight");
    play(state, RETREAT_HOLD_SEC + 0.3, flee);
    expect(state.phase).toBe("chart");
    expect(state.run.columnIndex).toBe(1);
    expect(state.run.scrap).toBeLessThan(scrap);
  });

  it("stops brawls at 45 seconds and digs when the tide comes in", () => {
    const brawl = createPose("brawl");
    for (const fighter of brawl.brawl?.fighters ?? []) {
      fighter.hp = 1e9;
    }
    play(brawl, BRAWL_SEC);
    expect(brawl.phase).not.toBe("brawl");
    const dig = createPose("dig");
    play(dig, DIG_SEC);
    expect(dig.phase).toBe("chart");
  });
});

describe("I11 a free option", () => {
  it("comes first on every oddity", () => {
    for (const { options } of Object.values(ODDITIES)) {
      expect(options).toHaveLength(3);
      expect(options[0]).toMatchObject({ free: true, odds: 1 });
      expect(options.slice(1).every((option) => !option.free)).toBe(true);
    }
  });

  it("works with empty pockets", () => {
    for (const oddity of ["wardrobeGuest", "gooseToll", "lonelyKeeper", "notBees"] as const) {
      const state = voyage();
      visitNode(state, 0, { kind: "oddity", danger: 1, rival: null, oddity }, []);
      Object.assign(state.run, { pips: 0, scrap: 0, grub: 0 });
      expect(applyCommand(state, { type: "chooseOddity", option: 0 }, [])).toBe(true);
      expect(applyCommand(state, { type: "leaveOddity" }, [])).toBe(true);
    }
  });
});

describe("I12 the finale keeps your progress", () => {
  it("through a filled meter and a wash-up", () => {
    const state = createPose("finale3");
    const { duel } = state;
    if (!duel) {
      throw new Error("no finale");
    }
    state.run.crew.length = 0;
    duel.throwerSec.fill(999);
    duel.stageSec = PULL_METER_SEC - STEP_SEC;
    const broken = duel.targets.map((target) => target.hp <= 0);
    expect(broken).toContain(true);
    play(state, 0.1);
    expect(duel.targets.map((target) => target.hp <= 0)).toEqual(broken);
    state.run.water = 101;
    play(state, STEP_SEC);
    expect(state.phase).toBe("harbour");
    applyCommand(state, { type: "castOff" }, []);
    applyCommand(state, { type: "chooseNode", index: 0 }, []);
    skipLeg(state, []);
    expect(state.phase).toBe("finale");
    expect(state.run.finaleStage).toBe(2);
    expect(state.duel?.targets.map((target) => target.hp <= 0)).toEqual(broken);
  });

  it("through saving and loading", () => {
    const state = createPose("finale3");
    play(state, 0.1);
    const loaded = sanitizeRun(JSON.parse(JSON.stringify(state.run)));
    expect(loaded?.finaleStage).toBe(2);
    expect(loaded?.finaleTargetHp).toEqual(state.run.finaleTargetHp);
    expect(loaded?.finaleTargetHp).toContain(0);
    const early = createPose("finale1");
    expect(setFinaleStage(early, 1, [])).toBe(true);
    expect(sanitizeRun(early.run)?.finaleStage).toBe(1);
  });
});

describe("I13 saves are safe", () => {
  // The tampering fuzz lives in storage.test.ts, next to the code it attacks.
  it("from any pose, at any moment, and play on from there", () => {
    for (const pose of POSE_IDS) {
      const state = createPose(pose);
      play(state, 2);
      const run = sanitizeRun(JSON.parse(JSON.stringify(state.run)));
      if (state.run.columnIndex >= CHART_COLUMNS) {
        continue;
      }
      if (!run) {
        throw new Error(`${pose} did not survive`);
      }
      const next = createGameState(1, "breezy");
      applyCommand(next, { type: "continueRun", run }, []);
      expect(applyCommand(next, { type: "chooseNode", index: 0 }, [])).toBe(true);
      play(next, 60);
      expect(Number.isFinite(next.run.water)).toBe(true);
    }
  });
});

describe("I14 overlays pause", () => {
  it("everything, for as long as they are open", () => {
    for (const pose of ["build", "crewCards"] as const) {
      const state = createPose(pose);
      const before = structuredClone(state);
      const wild: CaptainIntent = {
        moveX: 1,
        moveY: 1,
        aimDeg: 60,
        usePressed: true,
        workHeld: true,
        workPressed: true,
        specialPressed: true,
        hopPressed: true,
        backHeld: true,
        fireHeld: true,
        firePressed: true,
      };
      expect(play(state, 5, wild)).toEqual([]);
      expect(state).toEqual(before);
    }
  });

  it("keeps an undo list only while the overlay's phase lasts", () => {
    const state = createPose("build");
    state.run.scrap = 50;
    applyCommand(state, { type: "place", kind: "barrel", col: 1, row: 0 }, []);
    expect(state.build.undo).toHaveLength(1);
    applyCommand(state, { type: "closeOverlay" }, []);
    skipLeg(state, []);
    expect(state.build).toEqual({ undo: [], fresh: [] });
  });
});

describe("whole voyages", () => {
  const SEEDS = 16;
  const runs = new Map<BotSkill, BotRun[]>();

  beforeAll(async () => {
    for (const skill of [GOOD, COMPETENT, CARELESS, IDLE]) {
      await breathe();
      const results: BotRun[] = [];
      for (let seed = 0; seed < SEEDS; seed += 1) {
        const referee = new Referee(voyage(seed));
        const run = playVoyage(skill, seed, "blustery", (state, events) => {
          referee.watch(state, events);
        });
        results.push(run);
      }
      runs.set(skill, results);
    }
  }, 240_000);

  const winRate = (skill: BotSkill): number =>
    (runs.get(skill) ?? []).filter((run) => run.outcome === "won").length / SEEDS;

  it("all reach an ending", () => {
    for (const results of runs.values()) {
      expect(results).toHaveLength(SEEDS);
      expect(results.every((run) => run.outcome !== "unfinished")).toBe(true);
    }
  });

  it("reward playing well, and can be lost by playing badly", () => {
    expect(winRate(GOOD)).toBeGreaterThanOrEqual(0.95);
    expect(winRate(COMPETENT)).toBeGreaterThanOrEqual(0.9);
    expect(winRate(CARELESS)).toBeLessThan(winRate(COMPETENT));
    expect(winRate(CARELESS)).toBeGreaterThan(0.4);
    expect(winRate(IDLE)).toBeLessThan(0.4);
  });

  it("can be won after losing a Cork or two", () => {
    const comebacks = (runs.get(CARELESS) ?? []).filter(
      (run) => run.outcome === "won" && run.corksSpent > 0,
    );
    expect(comebacks.length).toBeGreaterThan(0);
  });
});
