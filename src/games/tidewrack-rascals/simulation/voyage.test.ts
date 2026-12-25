import { describe, expect, it } from "vitest";
import {
  CHART_COLUMNS,
  GRUB_PRICE,
  HINT_SEC,
  MAX_UNDO,
  PARTS,
  PAY_PER_CREW,
  REGIONS,
  REGION_COLUMNS,
  SCORE_CORK,
  SCORE_CREW,
  SCORE_ENCOUNTER,
  SCORE_REGION,
  SCORE_WIN,
  START_GRUB,
  START_PIPS,
  START_SCRAP,
  TRADE_PIPS,
  TRADE_PIPS_GIVES_SCRAP,
  TRADE_SCRAP,
  TRADE_SCRAP_GIVES_PIPS,
} from "../config.ts";
import { STEP_SEC } from "../contracts.ts";
import type {
  CaptainIntent,
  CommandProblem,
  GameCommand,
  GameState,
  OddityId,
  SimEvent,
} from "../contracts.ts";
import { createChart, expectedColumnKind } from "./chart.ts";
import {
  headlineFor,
  refundFor,
  regionsFinished,
  repairCost,
  runNames,
  scoreRun,
  suggestedPart,
} from "./economy.ts";
import { ODDITIES, canAffordOddity } from "./oddities.ts";
import { POSE_IDS, createPose, outfitForRegion, visitNode } from "./poses.ts";
import { damagePart, partAt, placePart, raftStats, validateParts } from "./raft.ts";
import { neutralIntent } from "./testBots.ts";
import {
  applyCommand,
  contextPrompt,
  createGameState,
  endRun,
  skipLeg,
  stepGame,
  winEncounter,
} from "./voyage.ts";

function voyage(seed = 5): GameState {
  const state = createGameState(seed, "blustery");
  applyCommand(state, { type: "newRun", seed, difficulty: "blustery" }, []);
  return state;
}

function harbour(seed = 5): GameState {
  const state = voyage(seed);
  visitNode(state, 2, { kind: "harbour", danger: 0, rival: null, oddity: null }, []);
  return state;
}

function play(
  state: GameState,
  seconds: number,
  intent: Partial<CaptainIntent> = {},
  out: SimEvent[] = [],
): SimEvent[] {
  for (let i = 0; i < Math.round(seconds / STEP_SEC); i += 1) {
    stepGame(state, { ...neutralIntent(), ...intent }, STEP_SEC, out);
  }
  return out;
}

/** Runs a command that must be refused, and checks that nothing else changed. */
function refusal(state: GameState, command: GameCommand): CommandProblem | null {
  const before = structuredClone(state);
  const out: SimEvent[] = [];
  expect(applyCommand(state, command, out)).toBe(false);
  expect(state).toEqual(before);
  expect(out).toHaveLength(1);
  const [event] = out;
  return event?.type === "refused" ? event.problem : null;
}

function accept(state: GameState, command: GameCommand): SimEvent[] {
  const out: SimEvent[] = [];
  expect(applyCommand(state, command, out)).toBe(true);
  return out;
}

describe("the chart", () => {
  it("always runs encounter, encounter, harbour, three times, then the finale", () => {
    for (let seed = 0; seed < 300; seed += 1) {
      const chart = createChart({ value: seed });
      expect(chart).toHaveLength(CHART_COLUMNS);
      chart.forEach((column, index) => {
        const kinds = column.nodes.map((node) => node.kind);
        const expected = expectedColumnKind(index);
        if (expected === "encounter") {
          expect(kinds.length).toBeGreaterThanOrEqual(2);
          expect(new Set(kinds).size).toBeGreaterThanOrEqual(2);
          expect(kinds.every((kind) => kind !== "harbour" && kind !== "finale")).toBe(true);
        } else {
          expect(kinds).toEqual([expected]);
        }
        for (const node of column.nodes) {
          expect(node.rival !== null).toBe(node.kind === "fight" || node.kind === "finale");
          expect(node.oddity !== null).toBe(node.kind === "oddity");
          expect(node.danger).toBeLessThanOrEqual(column.region === 0 ? 2 : 3);
        }
      });
      const ids = chart.flatMap((column) => column.nodes.map((node) => node.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("is the same for the same seed", () => {
    expect(createChart({ value: 77 })).toEqual(createChart({ value: 77 }));
    expect(createChart({ value: 77 })).not.toEqual(createChart({ value: 78 }));
  });
});

describe("starting and leaving", () => {
  it("starts at a harbour with the plan's purse and two crew", () => {
    const state = voyage();
    expect(state.phase).toBe("harbour");
    expect(state.run).toMatchObject({ pips: START_PIPS, scrap: START_SCRAP, grub: START_GRUB });
    expect(state.run.crew.map((member) => member.species)[0]).toBe("puffin");
    expect(validateParts(state.run.raft.parts)).toBeNull();
    accept(state, { type: "toTitle" });
    expect(state.phase).toBe("title");
  });

  it("is fully decided by its seed", () => {
    const first = voyage(9);
    const second = voyage(9);
    for (const state of [first, second]) {
      accept(state, { type: "castOff" });
      accept(state, { type: "chooseNode", index: 0 });
      play(state, 40, { workHeld: true });
    }
    expect(first).toEqual(second);
  });

  it("carries on from a saved run without sharing its objects", () => {
    const { run } = voyage();
    const state = createGameState(1, "breezy");
    accept(state, { type: "continueRun", run });
    expect(state.phase).toBe("chart");
    expect(state.run).toEqual(run);
    expect(state.run).not.toBe(run);
    state.run.pips += 1;
    expect(run.pips).toBe(START_PIPS);
  });

  it("refuses commands that belong elsewhere", () => {
    const title = createGameState(1, "blustery");
    const wrong: readonly GameCommand[] = [
      { type: "chooseNode", index: 0 },
      { type: "leaveOddity" },
      { type: "whistle", whistle: "repel" },
      { type: "openOverlay", overlay: "build" },
      { type: "openOverlay", overlay: "crew" },
      { type: "closeOverlay" },
      { type: "dismantle", partId: 1 },
      { type: "undoBuild" },
      { type: "payCrew", full: true },
      { type: "hire", index: 0 },
      { type: "buyGrub", amount: 1 },
      { type: "trade", direction: "pipsToScrap" },
      { type: "repairAll" },
      { type: "castOff" },
    ];
    for (const command of wrong) {
      expect(refusal(title, command)).toBe("wrongPhase");
    }
    expect(refusal(title, { type: "place", kind: "barrel", col: 0, row: 0 })).toBe("wrongPhase");
    expect(refusal(title, { type: "chooseOddity", option: 0 })).toBe("cannotAfford");
    const chart = createPose("chart");
    expect(refusal(chart, { type: "chooseNode", index: 9 })).toBe("wrongPhase");
  });
});

describe("harbours", () => {
  it("want the crew paid before anything else", () => {
    const state = harbour();
    state.run.pips = 40;
    expect(refusal(state, { type: "castOff" })).toBe("payFirst");
    expect(refusal(state, { type: "hire", index: 0 })).toBe("payFirst");
    const cheer = state.run.crew.map((member) => member.cheer);
    accept(state, { type: "payCrew", full: true });
    expect(state.run.pips).toBe(40 - 2 * PAY_PER_CREW);
    state.run.crew.forEach((member, index) => {
      expect(member.cheer).toBeGreaterThan(cheer[index] ?? 0);
    });
    expect(refusal(state, { type: "payCrew", full: true })).toBe("alreadyPaid");
  });

  it("allow short pay, at a price in cheer", () => {
    const state = harbour();
    state.run.pips = 3;
    expect(refusal(state, { type: "payCrew", full: true })).toBe("notEnoughPips");
    const cheer = state.run.crew.map((member) => member.cheer);
    accept(state, { type: "payCrew", full: false });
    expect(state.run.pips).toBe(0);
    expect(state.harbour?.shareOut).toBe("short");
    state.run.crew.forEach((member, index) => {
      expect(member.cheer).toBeLessThan(cheer[index] ?? 0);
    });
  });

  it("offer three different hands, and hire into empty berths only", () => {
    const state = harbour();
    const candidates = state.harbour?.candidates ?? [];
    expect(candidates).toHaveLength(3);
    expect(new Set(candidates.map((candidate) => candidate.species)).size).toBe(3);
    const aboard = state.run.crew.map((member) => member.species);
    expect(aboard).not.toContain(candidates[0]?.species);
    state.run.pips = 200;
    accept(state, { type: "payCrew", full: true });
    const { pips } = state.run;
    accept(state, { type: "hire", index: 1 });
    expect(state.run.pips).toBe(pips - REGIONS[0].recruitPips);
    expect(state.run.crew[2]).toMatchObject({ id: 3, name: candidates[1]?.name });
    expect(refusal(state, { type: "hire", index: 0 })).toBe("noBerth");
    expect(refusal(state, { type: "hire", index: 1 })).toBe("nobodyWaiting");
    expect(refusal(state, { type: "hire", index: 7 })).toBe("nobodyWaiting");
    state.run.crew.length = 2;
    state.run.pips = 1;
    expect(refusal(state, { type: "hire", index: 0 })).toBe("notEnoughPips");
  });

  it("sell grub and swap goods", () => {
    const state = harbour();
    state.run.pips = 30;
    state.run.scrap = 30;
    const { grub } = state.run;
    accept(state, { type: "buyGrub", amount: 3 });
    expect(state.run).toMatchObject({ grub: grub + 3, pips: 30 - 3 * GRUB_PRICE });
    for (const amount of [0, -4, 1.5, Number.NaN]) {
      expect(refusal(state, { type: "buyGrub", amount })).toBe("wrongPhase");
    }
    expect(refusal(state, { type: "buyGrub", amount: 1000 })).toBe("notEnoughPips");
    const { pips } = state.run;
    accept(state, { type: "trade", direction: "pipsToScrap" });
    expect(state.run.scrap).toBe(30 + TRADE_PIPS_GIVES_SCRAP);
    accept(state, { type: "trade", direction: "scrapToPips" });
    expect(state.run.pips).toBe(pips - TRADE_PIPS + TRADE_SCRAP_GIVES_PIPS);
    expect(state.run.scrap).toBe(30 + TRADE_PIPS_GIVES_SCRAP - TRADE_SCRAP);
    // Swapping there and back is never a way to make money.
    expect(TRADE_SCRAP_GIVES_PIPS / TRADE_SCRAP).toBeLessThan(TRADE_PIPS / TRADE_PIPS_GIVES_SCRAP);
    state.run.pips = 0;
    state.run.scrap = 0;
    expect(refusal(state, { type: "trade", direction: "pipsToScrap" })).toBe("notEnoughPips");
    expect(refusal(state, { type: "trade", direction: "scrapToPips" })).toBe("notEnoughScrap");
  });

  it("repair holes first, as far as the scrap goes", () => {
    const state = harbour();
    const { run } = state;
    const { raft } = run;
    expect(refusal(state, { type: "repairAll" })).toBe("nothingToRepair");
    const float = partAt(raft, 3, 0);
    const deck = partAt(raft, 4, 1);
    if (!float || !deck) {
      throw new Error("odd raft");
    }
    damagePart(raft, deck.id, 25, []);
    damagePart(raft, float.id, 999, []);
    const cost = repairCost(raft);
    expect(cost).toBeGreaterThan(1);
    run.scrap = 0;
    expect(refusal(state, { type: "repairAll" })).toBe("notEnoughScrap");
    run.scrap = 1;
    accept(state, { type: "repairAll" });
    expect(run.scrap).toBe(0);
    expect(float.holed).toBe(false);
    expect(float.hp).toBeGreaterThan(0);
    expect(deck.hp).toBeLessThan(PARTS.doorDeck.hp);
    run.scrap = 100;
    accept(state, { type: "repairAll" });
    expect(run.scrap).toBe(100 - cost + 1);
    expect(repairCost(raft)).toBe(0);
  });

  it("hand out names nobody else has", () => {
    const names = runNames(12);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThanOrEqual(11);
  });
});

describe("building", () => {
  function yard(): GameState {
    const state = harbour();
    state.run.pips = 200;
    state.run.scrap = 200;
    accept(state, { type: "openOverlay", overlay: "build" });
    return state;
  }

  it("charges for parts and gives fresh ones back in full", () => {
    const state = yard();
    const { run } = state;
    accept(state, { type: "place", kind: "bathtub", col: 7, row: 0 });
    expect(run.scrap).toBe(200 - PARTS.bathtub.scrap);
    const tub = partAt(run.raft, 7, 0);
    accept(state, { type: "dismantle", partId: tub?.id ?? 0 });
    expect(run).toMatchObject({ pips: 200, scrap: 200 });
    const lamp = placePart(run.raft, "lobber", 4, 2);
    expect(refundFor(lamp, false).scrap).toBeLessThan(PARTS.lobber.scrap);
    expect(refundFor(lamp, true).scrap).toBe(PARTS.lobber.scrap);
  });

  it("undoes both ways, newest first, and only so far back", () => {
    const state = yard();
    const { run, build } = state;
    const before = structuredClone(run.raft.parts);
    accept(state, { type: "place", kind: "barrel", col: 2, row: 0 });
    accept(state, { type: "place", kind: "doorDeck", col: 2, row: 1 });
    accept(state, { type: "place", kind: "barrel", col: 1, row: 0 });
    const between = partAt(run.raft, 2, 0)?.id ?? 0;
    accept(state, { type: "dismantle", partId: partAt(run.raft, 2, 1)?.id ?? 0 });
    expect(refusal(state, { type: "dismantle", partId: between })).toBe("notConnected");
    accept(state, { type: "undoBuild" });
    expect(partAt(run.raft, 2, 1)?.kind).toBe("doorDeck");
    accept(state, { type: "undoBuild" });
    accept(state, { type: "undoBuild" });
    accept(state, { type: "undoBuild" });
    expect(run.raft.parts).toEqual(before);
    expect(run).toMatchObject({ pips: 200, scrap: 200 });
    expect(refusal(state, { type: "undoBuild" })).toBe("nothingToUndo");
    for (let i = 0; i < MAX_UNDO; i += 1) {
      accept(state, { type: "place", kind: "barrel", col: 2, row: 0 });
      accept(state, { type: "dismantle", partId: partAt(run.raft, 2, 0)?.id ?? 0 });
    }
    expect(build.undo).toHaveLength(MAX_UNDO);
  });

  it("refuses an undo that no longer fits or cannot be afforded", () => {
    const state = yard();
    const { run } = state;
    accept(state, { type: "place", kind: "barrel", col: 2, row: 0 });
    placePart(run.raft, "barrel", 1, 0);
    expect(refusal(state, { type: "undoBuild" })).toBe("notConnected");
    const other = yard();
    const float = placePart(other.run.raft, "bathtub", 7, 0);
    accept(other, { type: "dismantle", partId: float.id });
    other.run.scrap = 0;
    expect(refusal(other, { type: "undoBuild" })).toBe("cannotAfford");
    other.run.scrap = 200;
    placePart(other.run.raft, "barrel", 7, 0);
    expect(refusal(other, { type: "undoBuild" })).toBe("overlap");
  });

  it("refuses bad spots, empty purses and evictions", () => {
    const state = yard();
    const { run } = state;
    expect(refusal(state, { type: "place", kind: "barrel", col: 99, row: 0 })).toBe("outOfBounds");
    expect(refusal(state, { type: "dismantle", partId: 999 })).toBe("outOfBounds");
    run.scrap = 0;
    expect(refusal(state, { type: "place", kind: "barrel", col: 2, row: 0 })).toBe("cannotAfford");
    outfitForRegion(state, 1);
    const wardrobes = run.raft.parts.filter((part) => part.kind === "wardrobe");
    run.crew.length = raftStats(run.raft).berths;
    expect(refusal(state, { type: "dismantle", partId: wardrobes[1]?.id ?? 0 })).toBe("noBerth");
    accept(state, { type: "closeOverlay" });
    expect(refusal(state, { type: "place", kind: "barrel", col: 2, row: 0 })).toBe("wrongPhase");
  });

  it("works while sailing, and never opens two overlays", () => {
    const state = createPose("sailing");
    accept(state, { type: "openOverlay", overlay: "build" });
    expect(refusal(state, { type: "openOverlay", overlay: "crew" })).toBe("wrongPhase");
    accept(state, { type: "closeOverlay" });
    accept(state, { type: "openOverlay", overlay: "crew" });
    expect(refusal(createPose("fight"), { type: "openOverlay", overlay: "build" })).toBe(
      "wrongPhase",
    );
  });

  it("suggests what the raft lacks", () => {
    const state = harbour();
    const { run } = state;
    const first = suggestedPart(state);
    expect(PARTS[first]).toBeDefined();
    for (let col = 3; col < 8; col += 1) {
      placePart(run.raft, "doubleBass", col, 5);
    }
    expect(suggestedPart(state)).toBe("bathtub");
    const roomy = harbour();
    for (let col = 0; col < 3; col += 1) {
      placePart(roomy.run.raft, "bathtub", col, 0);
    }
    accept(roomy, { type: "payCrew", full: false });
    roomy.run.pips = 100;
    accept(roomy, { type: "hire", index: 0 });
    expect(suggestedPart(roomy)).toBe("wardrobe");
    placePart(roomy.run.raft, "wardrobe", 0, 2);
    expect(suggestedPart(roomy)).toBe("manglePump");
    placePart(roomy.run.raft, "manglePump", 1, 2);
    expect(suggestedPart(roomy)).toBe("bedsheetSail");
    placePart(roomy.run.raft, "bedsheetSail", 2, 2);
    expect(suggestedPart(roomy)).toBe("pianoLid");
    roomy.run.columnIndex = 5;
    expect(["lobber", "lamp"]).toContain(suggestedPart(roomy));
  });
});

describe("oddities", () => {
  const open = (id: OddityId, seed = 5): GameState => {
    const state = voyage(seed);
    visitNode(state, 0, { kind: "oddity", danger: 1, rival: null, oddity: id }, []);
    return state;
  };

  it("resolve every option, and only once", () => {
    for (const id of Object.keys(ODDITIES) as OddityId[]) {
      const texts = new Set<string>();
      for (let option = 0; option < 3; option += 1) {
        for (let seed = 0; seed < 12; seed += 1) {
          const state = open(id, seed);
          const { water } = state.run;
          accept(state, { type: "chooseOddity", option });
          texts.add(state.oddity?.outcomeText ?? "");
          expect(state.run.water).toBeGreaterThanOrEqual(water);
          expect(Math.min(state.run.pips, state.run.scrap, state.run.grub)).toBeGreaterThanOrEqual(
            0,
          );
          expect(refusal(state, { type: "chooseOddity", option: 0 })).toBe("cannotAfford");
          accept(state, { type: "leaveOddity" });
          expect(state.phase).toBe("chart");
        }
      }
      expect(texts.size).toBeGreaterThanOrEqual(3);
      expect(texts).not.toContain("");
    }
  });

  it("grey out what cannot be paid for", () => {
    const state = open("gooseToll");
    state.run.pips = 0;
    expect([0, 1, 2, 3].map((option) => canAffordOddity(state, option))).toEqual([
      true,
      false,
      true,
      false,
    ]);
    expect(refusal(state, { type: "chooseOddity", option: 1 })).toBe("cannotAfford");
    expect(canAffordOddity(voyage(), 0)).toBe(false);
  });

  it("never sink the raft by themselves", () => {
    for (let seed = 0; seed < 20; seed += 1) {
      const state = open("gooseToll", seed);
      state.run.water = 94;
      accept(state, { type: "chooseOddity", option: 2 });
      expect(state.run.water).toBeLessThanOrEqual(95);
    }
  });

  it("take the free way out if you just leave", () => {
    const state = open("gooseToll");
    const cheer = state.run.crew[0]?.cheer ?? 0;
    accept(state, { type: "leaveOddity" });
    expect(state.run.crew[0]?.cheer).toBeLessThan(cheer);
    expect(state.run.columnIndex).toBe(1);
  });
});

describe("hints", () => {
  it("show each once, then get out of the way", () => {
    const state = voyage();
    accept(state, { type: "castOff" });
    accept(state, { type: "chooseNode", index: 0 });
    const out = play(state, 2.1);
    expect(out).toContainEqual({ type: "hintShown", hint: "hook" });
    expect(state.hint).toBe("hook");
    play(state, HINT_SEC + 0.1, {}, out);
    expect(state.hint).toBe("build");
    accept(state, { type: "openOverlay", overlay: "build" });
    expect(state.hint).toBeNull();
    accept(state, { type: "closeOverlay" });
    play(state, 5, {}, out);
    const shown = out.flatMap((event) => (event.type === "hintShown" ? [event.hint] : []));
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("clear as soon as the thing is done", () => {
    const state = voyage();
    visitNode(state, 0, { kind: "fight", danger: 1, rival: "stoats", oddity: null }, []);
    play(state, 0.6);
    expect(state.hint).toBe("station");
    const gun = partAt(state.run.raft, 6, 2);
    state.captain.stationPartId = gun?.id ?? -1;
    play(state, STEP_SEC);
    expect(state.hint).toBeNull();
    const float = partAt(state.run.raft, 4, 0);
    damagePart(state.run.raft, float?.id ?? 0, 999, []);
    play(state, STEP_SEC);
    expect(state.hint).toBe("patch");
    state.run.hintsSeen = ["patch", "station", "hook", "build", "whistle"];
    if (state.duel) {
      state.hint = null;
      state.duel.nerve = 40;
    }
    play(state, STEP_SEC);
    expect(state.hint).toBe("grapnel");
    const dig = voyage();
    visitNode(dig, 0, { kind: "dig", danger: 1, rival: null, oddity: null }, []);
    play(dig, 0.6);
    expect(dig.hint).toBe("dig");
    const [spot] = dig.dig?.spots ?? [];
    if (spot) {
      spot.progress = 0.1;
    }
    play(dig, STEP_SEC);
    expect(dig.hint).toBeNull();
  });
});

describe("the end", () => {
  it("adds the score up as the card says", () => {
    const { run } = voyage();
    run.pips = 40;
    run.tally.encounters = 4;
    run.columnIndex = REGION_COLUMNS * 2;
    run.corks = 2;
    const base = 40 + 4 * SCORE_ENCOUNTER + 2 * SCORE_REGION + 2 * SCORE_CREW;
    expect(regionsFinished(run)).toBe(2);
    expect(scoreRun(run, false)).toBe(base);
    expect(scoreRun(run, true)).toBe(base + SCORE_WIN + 2 * SCORE_CORK);
  });

  it("prints a headline for every ending", () => {
    const { run } = voyage();
    const headlines = [headlineFor(run, true)];
    run.tally.corksSpent = 1;
    headlines.push(headlineFor(run, true), headlineFor(run, false));
    for (const part of run.raft.parts) {
      part.holed = part.row === 0;
    }
    headlines.push(headlineFor(run, false));
    run.columnIndex = CHART_COLUMNS - 1;
    headlines.push(headlineFor(run, false));
    expect(new Set(headlines).size).toBe(5);
  });

  it("explains how the raft went down", () => {
    const state = voyage();
    endRun(state, "lost", []);
    expect(state.result?.cause).toContain("Filled to the brim");
    const holed = voyage();
    damagePart(holed.run.raft, 1, 999, []);
    holed.run.columnIndex = 9;
    endRun(holed, "lost", []);
    expect(holed.result?.cause).toMatch(/1 hole and no Corks/);
  });

  it("lets the debug panel win or skip anything", () => {
    for (const pose of ["fight", "brawl", "dig", "oddity"] as const) {
      const state = createPose(pose);
      const { columnIndex } = state.run;
      expect(winEncounter(state, [])).toBe(true);
      expect(state.phase).toBe("chart");
      expect(state.run.columnIndex).toBe(columnIndex + 1);
    }
    const finale = createPose("finale2");
    expect(winEncounter(finale, [])).toBe(true);
    expect(finale.result?.outcome).toBe("won");
    expect(winEncounter(finale, [])).toBe(false);
    expect(skipLeg(finale, [])).toBe(false);
    const leg = createPose("sailing");
    expect(skipLeg(leg, [])).toBe(true);
    expect(leg.phase).not.toBe("sailing");
  });
});

describe("poses", () => {
  it.each(POSE_IDS)("%s is what it says and can be played on", (pose) => {
    const state = createPose(pose);
    expect(createPose(pose)).toEqual(state);
    const phases: Partial<Record<typeof pose, string>> = {
      build: "sailing",
      crewCards: "sailing",
      boarders: "fight",
      finale1: "finale",
      finale2: "finale",
      finale3: "finale",
      won: "result",
      lost: "result",
    };
    expect(state.phase).toBe(phases[pose] ?? pose);
    expect(validateParts(state.run.raft.parts)).toBeNull();
    expect(contextPrompt(state)).toBeDefined();
    expect(() => play(state, 10, { workHeld: true, moveX: 1 })).not.toThrow();
  });

  it("show what they are there to show", () => {
    expect(createPose("boarders").duel?.boarders.filter((b) => b.active)).toHaveLength(6);
    const fight = createPose("fight");
    expect(fight.captain.work).toBe("station");
    expect(fight.run.raft.parts.some((part) => part.holed)).toBe(true);
    expect(fight.run.raft.parts.some((part) => part.jamSec > 0)).toBe(true);
    expect(fight.duel?.shots.some((shot) => shot.active && shot.owner === "rival")).toBe(true);
    expect(createPose("finale3").duel?.targets[1]?.hp).toBe(0);
    expect(createPose("won").result?.outcome).toBe("won");
    expect(createPose("lost").result?.outcome).toBe("lost");
  });
});
