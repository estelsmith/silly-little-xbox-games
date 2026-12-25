import { describe, expect, it } from "vitest";
import {
  BRAWL_DECK_Y,
  BRAWL_RIGHT,
  BRAWL_SEC,
  DIG_BELL_SEC,
  DIG_HELPED_SEC,
  DIG_HOLD_SEC,
  DIG_MOORING_X,
  DIG_SEC,
  DIG_SPOTS,
  GOOSE_STUN_SEC,
  HOLED_WATER_PER_SEC,
  LEG_SEC,
  PULL_FILL_WATER,
  PULL_METER_SEC,
  SAIL_LEG_FACTOR,
  STILT_HP,
  WREN_HOLD_SEC,
} from "../config.ts";
import { STEP_SEC } from "../contracts.ts";
import type {
  BrawlState,
  CaptainIntent,
  DigState,
  DuelState,
  Fighter,
  GameState,
  SailingState,
  SimEvent,
} from "../contracts.ts";
import { brawlOutcome, countStanding, createBrawl, stepBrawl } from "./brawl.ts";
import {
  canCastOff,
  chestWorth,
  createDig,
  digGroundY,
  gooseInReach,
  nearestGoodSpot,
  spotInReach,
  stepDig,
} from "./dig.ts";
import { isFinaleWon, setFinaleStage, stepFinale } from "./finale.ts";
import { raftFrameFor } from "./frames.ts";
import { createWalker, navCell } from "./nav.ts";
import { createPose, visitNode } from "./poses.ts";
import { createStartingRaft, damagePart, partAt, placePart } from "./raft.ts";
import { hookTarget, stepSailing } from "./sailing.ts";
import { neutralIntent } from "./testBots.ts";
import { countHoles, leakPerSec, stepWater } from "./water.ts";
import { applyCommand, contextPrompt, createGameState, stepGame } from "./voyage.ts";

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

function voyage(seed = 5): GameState {
  const state = createGameState(seed, "blustery");
  applyCommand(state, { type: "newRun", seed, difficulty: "blustery" }, []);
  return state;
}

describe("water", () => {
  it("leaks by damage, float kind and how low the raft sits", () => {
    const raft = createStartingRaft();
    expect(leakPerSec(raft)).toBe(0);
    damagePart(raft, partAt(raft, 3, 0)?.id ?? 0, 20, []);
    expect(leakPerSec(raft)).toBeCloseTo(0.6);
    damagePart(raft, partAt(raft, 3, 0)?.id ?? 0, 20, []);
    expect(leakPerSec(raft)).toBeCloseTo(HOLED_WATER_PER_SEC);
    expect(countHoles(raft)).toBe(1);
    const tub = placePart(raft, "bathtub", 7, 0);
    damagePart(raft, tub.id, 999, []);
    expect(leakPerSec(raft)).toBeCloseTo(HOLED_WATER_PER_SEC * 2.2);
    for (let row = 1; row < 6; row += 1) {
      for (let col = 7; col < 9; col += 1) {
        placePart(raft, "doubleBass", col, row);
      }
    }
    expect(leakPerSec(raft)).toBeCloseTo(HOLED_WATER_PER_SEC * 2.2 * 1.25);
  });

  it("rises to 100 and no further, and not at all in god mode", () => {
    const state = voyage();
    damagePart(state.run.raft, 1, 999, []);
    state.run.water = 99.9;
    stepWater(state, 1, []);
    expect(state.run.water).toBe(100);
    state.run.water = 50;
    state.godMode = true;
    stepWater(state, 1, []);
    expect(state.run.water).toBe(50);
  });
});

function setSail(seed = 5): { state: GameState; sailing: SailingState } {
  const state = voyage(seed);
  applyCommand(state, { type: "castOff" }, []);
  applyCommand(state, { type: "chooseNode", index: 0 }, []);
  const { sailing } = state;
  if (!sailing) {
    throw new Error("not sailing");
  }
  return { state, sailing };
}

describe("sailing", () => {
  it("takes 25 seconds, or less with a manned sail", () => {
    const plain = setSail();
    play(plain.state, LEG_SEC - 0.1);
    expect(plain.state.phase).toBe("sailing");
    play(plain.state, 0.2);
    expect(plain.state.phase).not.toBe("sailing");
    const quick = setSail();
    placePart(quick.state.run.raft, "bedsheetSail", 4, 2);
    const [, second] = quick.state.run.crew;
    if (second) {
      Object.assign(second, { species: "otter" });
    }
    play(quick.state, 8);
    const before = quick.sailing.remainingSec;
    play(quick.state, 1);
    expect(before - quick.sailing.remainingSec).toBeCloseTo(1 / SAIL_LEG_FACTOR);
  });

  it("floats junk past and hooks it aboard", () => {
    const { state, sailing } = setSail();
    play(state, 1.6);
    expect(sailing.flotsam.filter((item) => item.active)).toHaveLength(1);
    expect(hookTarget(state)).toBe(-1);
    const missed = play(state, 0.3, { firePressed: true });
    expect(missed.map((event) => event.type)).toEqual(["hookThrown", "hookMissed"]);
    play(state, 8);
    expect(hookTarget(state)).toBeGreaterThanOrEqual(0);
    expect(contextPrompt(state)).toBe("hook");
    const { scrap, grub } = state.run;
    const out = play(state, STEP_SEC, { firePressed: true });
    play(state, 1, {}, out);
    expect(out.map((event) => event.type)).toEqual(["hookThrown", "hookCaught", "gained"]);
    expect(state.run.scrap + state.run.grub).toBeGreaterThan(scrap + grub);
    expect(state.captain.hook.active).toBe(false);
  });

  it("never runs out of slots, and lets missed junk go", () => {
    const { state, sailing } = setSail();
    sailing.remainingSec = 1000;
    play(state, 60);
    expect(sailing.flotsam.filter((item) => item.active).length).toBeGreaterThan(2);
    expect(sailing.flotsam.every((item) => !item.active || item.x > -60)).toBe(true);
  });

  it("does nothing without a leg", () => {
    const state = voyage();
    const out: SimEvent[] = [];
    stepSailing(state, neutralIntent(), STEP_SEC, out);
    expect(hookTarget(state)).toBe(-1);
    expect(out).toEqual([]);
  });
});

function scuffle(danger = 1): { state: GameState; brawl: BrawlState; me: Fighter } {
  const state = voyage();
  visitNode(state, 0, { kind: "fight", danger, rival: "stoats", oddity: null }, []);
  state.phase = "brawl";
  state.brawl = createBrawl(state);
  const [me] = state.brawl.fighters;
  if (!me) {
    throw new Error("no captain");
  }
  return { state, brawl: state.brawl, me };
}

describe("brawls", () => {
  it("hops with the same button as everywhere else", () => {
    const { state } = scuffle();
    play(state, STEP_SEC, { usePressed: true });
    expect(state.captain.hopSec).toBeGreaterThan(0);
  });

  it("line up the captain, a few crew and two foes plus the danger", () => {
    const { brawl } = scuffle(3);
    expect(countStanding(brawl, "ours")).toBe(3);
    expect(countStanding(brawl, "theirs")).toBe(5);
    expect(brawl.fighters.every((fighter) => fighter.x < BRAWL_RIGHT)).toBe(true);
    const { state } = scuffle();
    for (const fighter of state.brawl?.fighters.filter((each) => each.crewId >= 0) ?? []) {
      const member = state.run.crew.find((each) => each.id === fighter.crewId);
      expect(fighter.species).toBe(member?.species);
    }
  });

  it("tap to swing, hold to wind up", () => {
    const { state, brawl, me } = scuffle();
    const foe = brawl.fighters.find((fighter) => fighter.side === "theirs");
    if (!foe) {
      throw new Error("no foe");
    }
    brawl.fighters.splice(0, brawl.fighters.length, me, foe);
    foe.x = me.x + 45;
    me.attackSec = 0;
    const full = foe.hp;
    const step = (intent: Partial<CaptainIntent>, times = 1): void => {
      for (let i = 0; i < times; i += 1) {
        foe.attackSec = 9;
        stepBrawl(state, { ...neutralIntent(), ...intent }, STEP_SEC, []);
      }
    };
    step({ workPressed: true, workHeld: true });
    expect(foe.hp).toBe(full);
    step({});
    expect(foe.hp).toBe(full - 12);
    foe.x = me.x + 45;
    step({}, 30);
    step({ workHeld: true }, 50);
    expect(foe.hp).toBe(full - 37);
    expect(foe.stunSec).toBeGreaterThan(0);
    expect(foe.vx).toBeGreaterThan(100);
  });

  it("knocks people over the side, except crabs", () => {
    const { state, brawl, me } = scuffle();
    const foe = brawl.fighters.find((fighter) => fighter.side === "theirs");
    if (!foe) {
      throw new Error("no foe");
    }
    foe.x = BRAWL_RIGHT - 10;
    foe.hp = 500;
    me.x = foe.x - 40;
    me.attackSec = 0;
    const out: SimEvent[] = [];
    for (let i = 0; i < 90 && !foe.out; i += 1) {
      stepBrawl(state, { ...neutralIntent(), workHeld: true }, STEP_SEC, out);
    }
    expect(foe.splashed).toBe(true);
    expect(out.some((event) => event.type === "splash" && event.y > BRAWL_DECK_Y)).toBe(true);
    const crab: Fighter = { ...me, isCaptain: false, crewId: 99, species: "crab", x: 640, vx: 0 };
    const brute = brawl.fighters.find((fighter) => fighter.side === "theirs" && !fighter.out);
    if (!brute) {
      throw new Error("no brute");
    }
    Object.assign(brute, { x: 660, attackSec: 0.01, hp: 500 });
    brawl.fighters.splice(0, brawl.fighters.length, crab, brute);
    crab.attackSec = 9;
    stepBrawl(state, neutralIntent(), STEP_SEC, out);
    expect(crab.hp).toBeLessThan(100);
    expect(crab.vx).toBe(0);
  });

  it("lets a hop dodge a blow, but not two in a row", () => {
    const { state, brawl, me } = scuffle();
    const foe = brawl.fighters.find((fighter) => fighter.side === "theirs");
    if (!foe) {
      throw new Error("no foe");
    }
    brawl.fighters.splice(0, brawl.fighters.length, me, foe);
    foe.x = me.x + 45;
    foe.attackSec = 0.1;
    stepBrawl(state, { ...neutralIntent(), hopPressed: true }, STEP_SEC, []);
    expect(me.lift).toBeGreaterThan(0);
    for (let i = 0; i < 12; i += 1) {
      stepBrawl(state, { ...neutralIntent(), hopPressed: true }, STEP_SEC, []);
    }
    expect(me.hp).toBe(100);
    for (let i = 0; i < 80; i += 1) {
      stepBrawl(state, neutralIntent(), STEP_SEC, []);
    }
    expect(me.hp).toBeLessThan(100);
    expect(me.lift).toBe(0);
  });

  it("is decided by who is standing, then by the clock", () => {
    const { brawl, me } = scuffle();
    expect(brawlOutcome(brawl)).toBeNull();
    brawl.remainingSec = 0;
    expect(brawlOutcome(brawl)).toBe("lost");
    const [first] = brawl.fighters.filter((fighter) => fighter.side === "theirs");
    if (first) {
      first.out = true;
    }
    expect(brawlOutcome(brawl)).toBe("won");
    me.out = true;
    expect(brawlOutcome(brawl)).toBe("lost");
    for (const fighter of brawl.fighters) {
      fighter.out = fighter.side === "theirs";
    }
    expect(brawlOutcome(brawl)).toBe("won");
  });

  it("ends the fight when won, and costs 20 water when lost", () => {
    const won = scuffle();
    for (const fighter of won.brawl.fighters) {
      fighter.out = fighter.side === "theirs";
    }
    const out = play(won.state, STEP_SEC);
    expect(won.state.phase).toBe("chart");
    expect(won.state.run.tally.brawlsWon).toBe(1);
    expect(out.some((event) => event.type === "surrendered")).toBe(true);
    const lost = scuffle();
    lost.me.out = true;
    play(lost.state, STEP_SEC);
    expect(lost.state.phase).toBe("fight");
    expect(lost.state.run.water).toBe(20);
    expect(lost.state.duel).not.toBeNull();
    const sunk = scuffle();
    sunk.state.run.water = 90;
    sunk.me.out = true;
    play(sunk.state, STEP_SEC);
    expect(sunk.state.phase).toBe("harbour");
    expect(sunk.state.run.corks).toBe(2);
  });

  it("always ends by 45 seconds", () => {
    const { state } = scuffle();
    for (const fighter of state.brawl?.fighters ?? []) {
      fighter.hp = 1e6;
    }
    play(state, BRAWL_SEC + 0.1);
    expect(state.phase).not.toBe("brawl");
  });
});

function digging(danger = 1, seed = 5): { state: GameState; dig: DigState } {
  const state = voyage(seed);
  visitNode(state, 0, { kind: "dig", danger, rival: null, oddity: null }, []);
  if (!state.dig) {
    throw new Error("no dig");
  }
  return { state, dig: state.dig };
}

describe("digs", () => {
  it("lay out climbable ground and spaced mounds on every seed", () => {
    const { run } = voyage();
    for (let i = 0; i < 100; i += 1) {
      const dig = createDig(run);
      expect(dig.ground.slice(0, 4)).toEqual([0, 0, 0, 0]);
      dig.ground.forEach((height, tile) => {
        expect(height).toBeGreaterThanOrEqual(0);
        expect(Math.abs(height - (dig.ground[tile - 1] ?? height))).toBeLessThanOrEqual(2);
      });
      expect(dig.spots).toHaveLength(DIG_SPOTS);
      expect(dig.spots.filter((spot) => spot.good)).toHaveLength(3);
      dig.spots.slice(1).forEach((spot, index) => {
        expect(spot.x - (dig.spots[index]?.x ?? 0)).toBeGreaterThanOrEqual(220);
      });
    }
  });

  it("joins the ground up smoothly", () => {
    const { dig } = digging();
    for (let x = 1; x < 1919; x += 1) {
      expect(Math.abs(digGroundY(dig, x + 1) - digGroundY(dig, x))).toBeLessThanOrEqual(2.01);
    }
  });

  it("digs faster with help, and pays on the beach", () => {
    for (const [helped, seconds] of [
      [true, DIG_HELPED_SEC],
      [false, DIG_HOLD_SEC],
    ] as const) {
      const { state, dig } = digging();
      dig.nextFruitSec = 999;
      dig.geese.length = 0;
      const index = nearestGoodSpot(dig);
      const spot = dig.spots[index];
      if (!spot) {
        throw new Error("no spot");
      }
      dig.captainX = spot.x;
      dig.helperX.fill(helped ? spot.x - 40 : 0);
      if (!helped) {
        dig.helperX.length = 0;
      }
      expect(spotInReach(dig)).toBe(index);
      expect(contextPrompt(state)).toBe("dig");
      play(state, seconds - 0.1, { workHeld: true });
      expect(spot.dug).toBe(false);
      play(state, 0.2, { workHeld: true });
      expect(spot.dug).toBe(true);
      expect(dig.carried).toBe(1);
      const { pips } = state.run;
      dig.captainX = DIG_MOORING_X - 10;
      play(state, STEP_SEC);
      expect(dig.banked).toBe(1);
      expect(state.run.pips).toBe(pips + chestWorth(state.run).pips);
      play(state, STEP_SEC, { usePressed: true });
      expect(state.phase).toBe("chart");
    }
  });

  it("finds a boot in a bad mound", () => {
    const { state, dig } = digging();
    const bad = dig.spots.find((spot) => !spot.good);
    dig.captainX = bad?.x ?? 0;
    dig.geese.length = 0;
    dig.nextFruitSec = 99;
    const out = play(state, DIG_HOLD_SEC, { workHeld: true });
    expect(out).toContainEqual({ type: "chestDug", good: false, x: bad?.x });
    expect(state.run.scrap).toBe(26);
  });

  it("slows with a load and on steep steps", () => {
    const { state, dig } = digging();
    dig.geese.length = 0;
    dig.nextFruitSec = 99;
    dig.ground.fill(0);
    dig.captainX = 900;
    stepDig(state, { ...neutralIntent(), moveX: 1 }, STEP_SEC, []);
    const free = dig.captainVx;
    dig.carried = 3;
    stepDig(state, { ...neutralIntent(), moveX: 1 }, STEP_SEC, []);
    expect(dig.captainVx).toBeLessThan(free * 0.6);
    dig.carried = 0;
    dig.ground.fill(2, 16);
    dig.captainX = 16 * 64 - 10;
    stepDig(state, { ...neutralIntent(), moveX: 1 }, STEP_SEC, []);
    expect(dig.captainVx).toBeCloseTo(free * 0.6);
    dig.dizzySec = 1;
    stepDig(state, { ...neutralIntent(), moveX: 1, workHeld: true }, STEP_SEC, []);
    expect(dig.captainVx).toBe(0);
  });

  it("lets a goose steal a chest, and gives it back for a shout", () => {
    const { state, dig } = digging();
    const [goose] = dig.geese;
    if (!goose) {
      throw new Error("no goose");
    }
    dig.nextFruitSec = 99;
    dig.geese.length = 1;
    dig.captainX = 800;
    dig.carried = 1;
    goose.x = 1000;
    play(state, 1.5);
    expect(goose.hasChest).toBe(true);
    expect(dig.carried).toBe(0);
    dig.captainX = goose.x - 20;
    expect(gooseInReach(dig)).toBe(goose);
    play(state, STEP_SEC, { workPressed: true, workHeld: true });
    expect(goose.stunSec).toBeCloseTo(GOOSE_STUN_SEC, 1);
    expect(dig.carried).toBe(1);
    goose.stunSec = 0;
    goose.x = dig.captainX + 40;
    play(state, STEP_SEC, { hopPressed: true });
    play(state, 0.2);
    expect(dig.carried).toBe(1);
    dig.carried = 0;
    goose.x = 1500;
    play(state, 6);
    expect(goose.x).toBeLessThan(1500);
  });

  it("drops fruit on dawdlers", () => {
    const { state, dig } = digging();
    dig.geese.length = 0;
    dig.captainX = 700;
    let dazed = false;
    for (let i = 0; i < 45 / STEP_SEC && !dazed; i += 1) {
      play(state, STEP_SEC);
      dazed = dig.dizzySec > 0;
    }
    expect(dazed).toBe(true);
  });

  it("rings the bell, then keeps half of what is still in your arms", () => {
    const { state, dig } = digging();
    dig.geese.length = 0;
    dig.captainX = 900;
    dig.carried = 3;
    const out = play(state, DIG_SEC - DIG_BELL_SEC + 0.1);
    expect(out.filter((event) => event.type === "tideBell")).toHaveLength(1);
    play(state, DIG_BELL_SEC, {}, out);
    expect(state.phase).toBe("chart");
    expect(out).toContainEqual({ type: "chestBanked", count: 1 });
    expect(out.filter((event) => event.type === "wentSoggy")).toHaveLength(2);
    expect(state.run.tally.chestsBanked).toBe(1);
  });

  it("says so when a goose makes off with a chest", () => {
    const { state, dig } = digging();
    dig.nextFruitSec = 99;
    dig.geese.length = 1;
    dig.captainX = 800;
    dig.carried = 1;
    Object.assign(dig.geese[0] ?? {}, { x: 1000 });
    const out = play(state, 1.5);
    expect(out.filter((event) => event.type === "chestStolen")).toHaveLength(1);
  });

  it("cannot be left by accident with the button that hops", () => {
    const { state, dig } = digging();
    dig.geese.length = 0;
    dig.nextFruitSec = 99;
    // Fresh off the raft, a player presses the button that chose this island once more.
    expect(canCastOff(dig)).toBe(false);
    play(state, STEP_SEC, { usePressed: true });
    expect(state.phase).toBe("dig");
    expect(state.captain.hopSec).toBeGreaterThan(0);
    play(state, 1);
    play(state, 1.5, { moveX: 1 });
    expect(dig.hasLanded).toBe(true);
    play(state, 2.5, { moveX: -1 });
    expect(canCastOff(dig)).toBe(true);
    // Still walking: that is a hop. Standing still: that is goodbye.
    play(state, STEP_SEC, { moveX: -1, usePressed: true });
    expect(state.phase).toBe("dig");
    play(state, STEP_SEC, { usePressed: true });
    expect(state.phase).toBe("chart");
  });

  it("sends more geese to dangerous islands, and pays more", () => {
    const calm = digging(1);
    const wild = digging(3);
    expect(calm.dig.geese).toHaveLength(2);
    expect(wild.dig.geese).toHaveLength(3);
    expect(chestWorth(wild.state.run).pips).toBeGreaterThan(chestWorth(calm.state.run).pips);
  });
});

function finale(): { state: GameState; duel: DuelState } {
  const state = voyage();
  visitNode(state, 9, { kind: "finale", danger: 3, rival: "wrens", oddity: null }, []);
  if (!state.duel) {
    throw new Error("no finale");
  }
  return { state, duel: state.duel };
}

describe("the finale", () => {
  it("runs through all three stages to a win", () => {
    const { state, duel } = finale();
    const out: SimEvent[] = [];
    expect(duel.targets.map((target) => target.kind)).toEqual(["stilt", "stilt", "stilt"]);
    play(state, 6, {}, out);
    expect(out.some((event) => event.type === "shotFired" && event.owner === "rival")).toBe(true);
    for (const target of duel.targets) {
      target.hp = 0;
    }
    play(state, STEP_SEC, {}, out);
    expect(state.run.finaleStage).toBe(1);
    expect(duel.targets).toHaveLength(0);
    state.godMode = true;
    play(state, 2, {}, out);
    expect(out).toContainEqual({ type: "boardersIncoming", count: 2 });
    play(state, WREN_HOLD_SEC, {}, out);
    expect(state.run.finaleStage).toBe(2);
    expect(duel.boarders.every((boarder) => !boarder.active)).toBe(true);
    expect(isFinaleWon(state)).toBe(false);
    for (const target of duel.targets) {
      target.hp = 0;
    }
    play(state, STEP_SEC, {}, out);
    expect(state.phase).toBe("result");
    expect(state.result?.outcome).toBe("won");
    expect(out.filter((event) => event.type === "finaleStage")).toHaveLength(2);
  });

  it("lets the captain off the gun for the Tidying, which has nothing to shoot at", () => {
    const { state } = finale();
    state.godMode = true;
    const gun = state.run.raft.parts.find((part) => part.kind === "lobber");
    if (!gun) {
      throw new Error("no gun");
    }
    state.captain.walker = createWalker(navCell(gun.col, gun.row));
    play(state, STEP_SEC);
    play(state, STEP_SEC, { usePressed: true });
    expect(state.captain.stationPartId).toBe(gun.id);
    setFinaleStage(state, 1, []);
    play(state, STEP_SEC);
    expect(state.captain.stationPartId).toBe(-1);
    expect(contextPrompt(state)).not.toBe("man");
    play(state, STEP_SEC, { usePressed: true });
    expect(state.captain.stationPartId).toBe(-1);
    setFinaleStage(state, 2, []);
    play(state, 1);
    play(state, STEP_SEC, { usePressed: true });
    expect(state.captain.stationPartId).toBe(gun.id);
  });

  it("moves on early after eight knockouts", () => {
    const { state, duel } = finale();
    setFinaleStage(state, 1, []);
    duel.boardersKnockedOut = 8;
    play(state, STEP_SEC);
    expect(state.run.finaleStage).toBe(2);
  });

  it("floods the raft when the pull fills, and keeps the broken pins (I12)", () => {
    const { state, duel } = finale();
    setFinaleStage(state, 2, []);
    state.run.crew.length = 0;
    const pin = duel.targets[1];
    if (pin) {
      pin.hp = 0;
    }
    duel.stageSec = PULL_METER_SEC - STEP_SEC;
    duel.throwerSec.fill(999);
    const out = play(state, 2 * STEP_SEC);
    expect(out.some((event) => event.type === "pullFilled")).toBe(true);
    expect(state.run.water).toBeCloseTo(PULL_FILL_WATER);
    expect(duel.stageSec).toBeLessThan(0.1);
    expect(duel.targets[1]?.hp).toBe(0);
    expect(state.run.finaleTargetHp[1]).toBe(0);
  });

  it("starts where it left off after a wash-up (I12)", () => {
    const { state, duel } = finale();
    const [first] = duel.targets;
    if (first) {
      first.hp = 0;
    }
    play(state, STEP_SEC);
    // Well over the brim: the crew may already be bailing.
    state.run.water = 110;
    play(state, STEP_SEC);
    expect(state.phase).toBe("harbour");
    expect(state.harbour?.washedUp).toBe(true);
    expect(state.run.columnIndex).toBe(9);
    applyCommand(state, { type: "castOff" }, []);
    applyCommand(state, { type: "chooseNode", index: 0 }, []);
    play(state, LEG_SEC + 0.1);
    expect(state.phase).toBe("finale");
    expect(state.duel?.targets.map((target) => target.hp)).toEqual([0, STILT_HP, STILT_HP]);
  });

  it("refuses nonsense stages", () => {
    const { state } = finale();
    for (const stage of [-1, 3, 0.5, Number.NaN]) {
      expect(setFinaleStage(state, stage, [])).toBe(false);
    }
    const fight = createPose("fight");
    expect(setFinaleStage(fight, 1, [])).toBe(false);
    expect(isFinaleWon(voyage())).toBe(false);
    stepFinale(voyage(), neutralIntent(), STEP_SEC, []);
  });
});

describe("raft frames", () => {
  it("sit the raft where each phase wants it", () => {
    const frame = { x: 0, y: 0, scale: 1, tiltRad: 1 };
    expect(raftFrameFor(createPose("sailing"), frame)).toEqual({
      x: 640,
      y: 560,
      scale: 1,
      tiltRad: 0,
    });
    expect(raftFrameFor(createPose("finale1"), frame).x).toBe(300);
    expect(raftFrameFor(createPose("dig"), frame).x).toBeLessThan(DIG_MOORING_X);
    expect(raftFrameFor(createPose("brawl"), frame).scale).toBeLessThan(1);
  });

  it("report hops in world coordinates", () => {
    const state = createPose("fight");
    state.captain.stationPartId = -1;
    state.captain.walker.cell = navCell(5, 2);
    const out: SimEvent[] = [];
    stepGame(state, { ...neutralIntent(), usePressed: true }, STEP_SEC, out);
    const puff = out.find((event) => event.type === "popped");
    expect(puff?.type === "popped" && puff.x).toBeCloseTo(300 + 0.5 * 64 * 0.75);
    expect(puff?.type === "popped" && puff.y).toBeCloseTo(560 - 2 * 64 * 0.75);
  });
});
