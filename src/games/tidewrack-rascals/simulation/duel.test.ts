import { describe, expect, it } from "vitest";
import {
  AIM_MAX_DEG,
  AIM_MIN_DEG,
  AIM_START_DEG,
  BOARDER_SLOTS,
  CAPTAIN_DAMAGE,
  CAPTAIN_RELOAD,
  CAPTAIN_SOGGY_SEC,
  CREW_RELOAD,
  DIM_SEC,
  GRAVITY,
  GUN_BREAK_NERVE,
  JAM_SEC,
  LAUNCH_SPEED,
  RETREAT_HOLD_SEC,
  RIVAL_GUN_MEND_SEC,
  SHOT_SLOTS,
  STOAT_FIRST_WAVE_SEC,
  WEARY_AFTER_SEC,
  WEARY_NERVE_PER_SEC,
} from "../config.ts";
import { STEP_SEC } from "../contracts.ts";
import type {
  CaptainIntent,
  DuelState,
  GameState,
  PlacedPart,
  RivalId,
  SimEvent,
} from "../contracts.ts";
import { hurtBoarder, spawnBoarders, stepBoarders } from "./boarding.ts";
import { captainWorkChoice, stepCaptain } from "./captain.ts";
import {
  createDuel,
  duelRaftFrame,
  flightSeconds,
  gunMuzzle,
  solveLaunchDeg,
  stepDuel,
} from "./duel.ts";
import { getNavGrid, navCell } from "./nav.ts";
import { visitNode } from "./poses.ts";
import { damagePart, partAt, placePart } from "./raft.ts";
import { countShots, escalation, fireRivalShot, hitTarget } from "./shots.ts";
import { neutralIntent } from "./testBots.ts";
import { applyCommand, contextPrompt, createGameState, stepGame } from "./voyage.ts";

interface Fight {
  readonly state: GameState;
  readonly duel: DuelState;
  readonly gun: PlacedPart;
  readonly out: SimEvent[];
}

function startFight(rival: RivalId = "gulls", region = 0, danger = 1, seed = 4): Fight {
  const state = createGameState(seed, "blustery");
  const out: SimEvent[] = [];
  applyCommand(state, { type: "newRun", seed, difficulty: "blustery" }, out);
  visitNode(state, region * 3, { kind: "fight", danger, rival, oddity: null }, out);
  out.length = 0;
  const gun = partAt(state.run.raft, 6, 2);
  if (!state.duel || !gun) {
    throw new Error("no fight");
  }
  return { state, duel: state.duel, gun, out };
}

/** Just us and the captain: nobody shoots back. */
function quiet(fight: Fight): Fight {
  fight.state.run.crew.length = 0;
  for (const target of fight.duel.targets) {
    target.reloadSec = 1e6;
  }
  return fight;
}

function play(fight: Fight, seconds: number, intent: Partial<CaptainIntent> = {}): void {
  for (let i = 0; i < Math.round(seconds / STEP_SEC); i += 1) {
    stepGame(fight.state, { ...neutralIntent(), ...intent }, STEP_SEC, fight.out);
  }
}

function takeGun(fight: Fight): void {
  fight.state.captain.walker.cell = navCell(5, 2);
  play(fight, STEP_SEC, { usePressed: true });
  play(fight, 0.25);
}

function count(out: readonly SimEvent[], type: SimEvent["type"]): number {
  return out.filter((event) => event.type === type).length;
}

describe("ballistics", () => {
  it("solves the low arc that really passes through the target", () => {
    for (const [dx, rise] of [
      [530, 60],
      [840, -40],
      [300, 200],
    ] as const) {
      const deg = solveLaunchDeg(dx, rise) ?? 0;
      const t = flightSeconds(dx, deg);
      const y = LAUNCH_SPEED * Math.sin((deg * Math.PI) / 180) * t - (GRAVITY * t * t) / 2;
      expect(y).toBeCloseTo(rise, 5);
      expect(deg).toBeLessThan(46);
    }
    expect(solveLaunchDeg(2000, 0)).toBeNull();
    expect(solveLaunchDeg(-5, 0)).toBeNull();
  });

  it("reaches the hull from the far left of the raft", () => {
    const frame = duelRaftFrame({ x: 0, y: 0, scale: 1, tiltRad: 0 });
    expect(frame).toEqual({ x: 300, y: 560, scale: 0.75, tiltRad: 0 });
    const { state } = startFight();
    const gun = placePart(state.run.raft, "lobber", 4, 2);
    const muzzle = gunMuzzle(frame, { ...gun, col: 0 }, { x: 0, y: 0 });
    const wide = gunMuzzle(frame, { ...gun, col: 0, kind: "doubleBass" }, { x: 0, y: 0 });
    expect(wide.x).toBeGreaterThan(muzzle.x);
    const deg = solveLaunchDeg(930 - muzzle.x, muzzle.y - 480);
    expect(deg).toBeGreaterThan(AIM_MIN_DEG);
    expect(deg).toBeLessThan(AIM_MAX_DEG);
  });
});

describe("the captain at a gun", () => {
  it("takes it, aims it, fires it and leaves", () => {
    const fight = quiet(startFight());
    const { state, gun, out } = fight;
    expect(contextPrompt(state)).toBe("none");
    takeGun(fight);
    expect(state.captain.stationPartId).toBe(gun.id);
    expect(state.captain.walker.cell).toBe(navCell(6, 2));
    expect(contextPrompt(state)).toBe("station");
    play(fight, 0.5, { moveY: -1 });
    expect(state.captain.aimDeg).toBeCloseTo(AIM_START_DEG + 30);
    play(fight, 1, { aimDeg: 2 });
    expect(state.captain.aimDeg).toBe(AIM_MIN_DEG);
    play(fight, 1, { fireHeld: true });
    expect(count(out, "shotFired")).toBe(1);
    play(fight, CAPTAIN_RELOAD, { fireHeld: true });
    expect(count(out, "shotFired")).toBe(2);
    expect(state.captain.walker.cell).toBe(navCell(6, 2));
    play(fight, STEP_SEC, { hopPressed: true });
    expect(state.captain.stationPartId).toBe(-1);
    takeGun(fight);
    play(fight, STEP_SEC, { usePressed: true });
    expect(state.captain.stationPartId).toBe(-1);
  });

  it("hits what it is pointed at, guns before hull", () => {
    const fight = quiet(startFight());
    const { duel, gun } = fight;
    takeGun(fight);
    const rivalGun = duel.targets[1];
    const muzzle = gunMuzzle(duelRaftFrame({ x: 0, y: 0, scale: 1, tiltRad: 0 }), gun, {
      x: 0,
      y: 0,
    });
    const at = (x: number, y: number): number => solveLaunchDeg(x - muzzle.x, muzzle.y - y) ?? 0;
    play(fight, 1, { aimDeg: at(930, 480) });
    play(fight, STEP_SEC, { firePressed: true });
    play(fight, 2);
    expect(duel.nerve).toBe(duel.nerveMax - CAPTAIN_DAMAGE);
    play(fight, CAPTAIN_RELOAD, { aimDeg: at(830, 385) });
    play(fight, STEP_SEC, { firePressed: true });
    play(fight, 2);
    expect(rivalGun?.hp).toBe(40 - CAPTAIN_DAMAGE);
    expect(duel.nerve).toBe(duel.nerveMax - 2 * CAPTAIN_DAMAGE);
  });

  it("splashes a shot that misses", () => {
    const fight = quiet(startFight());
    takeGun(fight);
    play(fight, 1, { aimDeg: 60 });
    play(fight, STEP_SEC, { firePressed: true });
    play(fight, 4);
    expect(fight.out.some((e) => e.type === "shotLanded" && e.surface === "water")).toBe(true);
    expect(fight.duel.nerve).toBe(fight.duel.nerveMax);
    expect(countShots(fight.duel)).toBe(0);
  });

  it("pushes the crew off the gun and gives it back", () => {
    const fight = startFight();
    for (const target of fight.duel.targets) {
      target.reloadSec = 1e6;
    }
    play(fight, 3);
    const gunner = fight.state.run.crew.find((member) => member.assignment.job === "guns");
    expect(gunner).toBeDefined();
    takeGun(fight);
    play(fight, 1);
    expect(gunner?.assignment.job).not.toBe("guns");
    play(fight, STEP_SEC, { usePressed: true });
    play(fight, 3);
    expect(fight.state.run.crew.some((member) => member.assignment.job === "guns")).toBe(true);
  });

  it("clears a jam, and cannot fire until it does", () => {
    const fight = quiet(startFight());
    const { gun, state } = fight;
    takeGun(fight);
    gun.jamSec = JAM_SEC;
    expect(contextPrompt(state)).toBe("unjam");
    play(fight, 0.5, { firePressed: true });
    expect(count(fight.out, "shotFired")).toBe(0);
    play(fight, STEP_SEC, { usePressed: true });
    expect(gun.jamSec).toBe(0);
    expect(state.captain.stationPartId).toBe(gun.id);
    gun.jamSec = 0.5;
    play(fight, 1);
    expect(gun.jamSec).toBe(0);
  });

  it("loses the station when the gun breaks", () => {
    const fight = quiet(startFight());
    takeGun(fight);
    damagePart(fight.state.run.raft, fight.gun.id, 999, []);
    expect(fight.gun.wrecked).toBe(true);
    play(fight, STEP_SEC);
    expect(fight.state.captain.stationPartId).toBe(-1);
    play(fight, STEP_SEC, { usePressed: true });
    expect(fight.state.captain.stationPartId).toBe(-1);
  });

  it("fires bigger fruit, less often, from a double bass", () => {
    const fight = quiet(startFight());
    const { state, duel } = fight;
    const bass = placePart(state.run.raft, "doubleBass", 4, 2);
    state.captain.walker.cell = navCell(4, 2);
    play(fight, STEP_SEC, { usePressed: true });
    expect(state.captain.stationPartId).toBe(bass.id);
    play(fight, 0.5, { fireHeld: true });
    expect(duel.shots.find((shot) => shot.active)?.kind).toBe("bigFruit");
    expect(bass.reloadSec).toBeGreaterThan(CREW_RELOAD);
  });
});

describe("the captain's other jobs", () => {
  it("swings, then patches, then bails, whichever is needed first", () => {
    const fight = quiet(startFight());
    const { state, out } = fight;
    const { raft } = state.run;
    const float = partAt(raft, 5, 0);
    const worse = partAt(raft, 4, 1);
    state.captain.walker.cell = navCell(5, 2);
    expect(captainWorkChoice(state)).toBe("none");
    state.run.water = 10;
    expect(captainWorkChoice(state)).toBe("bail");
    play(fight, 1, { workHeld: true });
    expect(state.run.water).toBeLessThan(9);
    damagePart(raft, float?.id ?? 0, 999, []);
    damagePart(raft, worse?.id ?? 0, 15, []);
    expect(captainWorkChoice(state)).toBe("patch");
    play(fight, 0.5, { workHeld: true });
    expect(state.captain.workPartId).toBe(float?.id);
    expect(contextPrompt(state)).toBe("patch");
    play(fight, 4, { workHeld: true });
    expect(float?.hp).toBeCloseTo(18);
    expect(worse?.hp).toBeCloseTo(12);
    expect(out.some((event) => event.type === "patchTick" && event.byCaptain)).toBe(true);
    spawnBoarders(state, 1, out);
    expect(captainWorkChoice(state)).toBe("swing");
    expect(contextPrompt(state)).toBe("swing");
    play(fight, 0.3, { workHeld: true });
    expect(state.captain.work).toBe("swing");
    expect(count(out, "blow")).toBeGreaterThan(0);
  });

  it("walks rather than works while a direction is held", () => {
    const fight = quiet(startFight());
    fight.state.captain.walker.cell = navCell(4, 2);
    fight.state.run.water = 10;
    play(fight, 0.5, { workHeld: true, moveX: 1 });
    expect(fight.state.captain.work).toBe("none");
    expect(fight.state.captain.walker.cell).toBe(navCell(5, 2));
  });

  it("goes for a swim at zero grit, and comes back", () => {
    const fight = quiet(startFight());
    const { state, out } = fight;
    takeGun(fight);
    state.captain.grit = 1;
    spawnBoarders(state, 1, out);
    play(fight, 2);
    expect(state.captain.soggySec).toBeGreaterThan(0);
    expect(state.captain.stationPartId).toBe(-1);
    expect(captainWorkChoice(state)).toBe("none");
    expect(contextPrompt(state)).toBe("none");
    stepCaptain(state, neutralIntent(), CAPTAIN_SOGGY_SEC, out);
    expect(state.captain.soggySec).toBe(0);
    expect(state.captain.grit).toBe(100);
    expect(out.some((event) => event.type === "fishedOut" && event.crewId === -1)).toBe(true);
  });
});

describe("rival fire", () => {
  function shootUntilHit(fight: Fight, kind: "fruit" | "paperwork" | "barrel"): void {
    for (let i = 0; i < 40; i += 1) {
      const before = fight.out.length;
      fireRivalShot(fight.state, fight.duel, 802, 375, kind, 4, fight.out);
      play(fight, 1.6);
      const landed = fight.out
        .slice(before)
        .some((event) => event.type === "shotLanded" && event.surface !== "water");
      if (landed) {
        return;
      }
    }
    throw new Error("never hit");
  }

  it("arcs over slowly enough to be seen coming", () => {
    const fight = quiet(startFight());
    fireRivalShot(fight.state, fight.duel, 802, 375, "fruit", 4, fight.out);
    const shot = fight.duel.shots.find((item) => item.active);
    expect(shot?.flightSec).toBeGreaterThan(0.9);
    const { landX = 0, landY = 0 } = shot ?? {};
    play(fight, (shot?.flightSec ?? 0) - 2 * STEP_SEC);
    expect(Math.abs((shot?.x ?? 0) - landX)).toBeLessThan(30);
    expect(Math.abs((shot?.y ?? 0) - landY)).toBeLessThan(40);
  });

  it("hurts parts, dazes neighbours and jams guns with paperwork", () => {
    const fight = startFight("gulls", 0, 1, 9);
    for (const target of fight.duel.targets) {
      target.reloadSec = 1e6;
    }
    shootUntilHit(fight, "fruit");
    expect(fight.state.run.raft.parts.some((part) => part.hp % 1 === 0 && part.hp > 0)).toBe(true);
    shootUntilHit(fight, "paperwork");
    expect(count(fight.out, "gunJammed")).toBe(1);
    for (let i = 0; i < 12; i += 1) {
      shootUntilHit(fight, "barrel");
    }
    expect(fight.out.some((event) => event.type === "jobChanged" && event.job === "idle")).toBe(
      true,
    );
  });

  it("splashes when its target has already gone", () => {
    const fight = quiet(startFight());
    const { state, duel, out } = fight;
    for (let i = 0; i < 6; i += 1) {
      fireRivalShot(state, duel, 802, 375, "fruit", 30, out);
    }
    state.run.raft.parts.length = 4;
    state.run.raft.version += 1;
    for (const shot of duel.shots) {
      shot.targetId = 77;
    }
    play(fight, 2);
    expect(out.every((event) => event.type !== "shotLanded" || event.surface === "water")).toBe(
      true,
    );
  });

  it("does nothing to the raft in god mode", () => {
    const fight = quiet(startFight());
    fight.state.godMode = true;
    const before = JSON.stringify(fight.state.run.raft.parts.map((part) => part.hp));
    for (let i = 0; i < 10; i += 1) {
      fireRivalShot(fight.state, fight.duel, 802, 375, "fruit", 30, fight.out);
      play(fight, 1.6);
    }
    expect(JSON.stringify(fight.state.run.raft.parts.map((part) => part.hp))).toBe(before);
    expect(fight.state.run.water).toBe(0);
  });

  it("recycles the oldest shot when the sky is full", () => {
    const fight = quiet(startFight());
    for (let i = 0; i < SHOT_SLOTS + 5; i += 1) {
      fireRivalShot(fight.state, fight.duel, 802, 375, "fruit", 1, fight.out);
    }
    expect(countShots(fight.duel)).toBe(SHOT_SLOTS);
  });

  it("silences a broken gun for a while", () => {
    const fight = quiet(startFight());
    const { duel, out } = fight;
    const gun = duel.targets[1];
    if (!gun) {
      throw new Error("no gun");
    }
    hitTarget(duel, gun, 40, false, gun.x, gun.y, out);
    expect(gun.hp).toBe(0);
    expect(duel.nerve).toBe(duel.nerveMax - 40 - GUN_BREAK_NERVE);
    play(fight, RIVAL_GUN_MEND_SEC - 1);
    expect(count(out, "shotFired")).toBe(0);
    play(fight, 7);
    expect(gun.hp).toBe(gun.maxHp);
    expect(count(out, "shotFired")).toBe(1);
  });
});

describe("twists", () => {
  it("sweeps a beam in the second region only", () => {
    const lit = quiet(startFight("stoats", 1));
    play(lit, 2);
    expect(lit.duel.beamX).toBeGreaterThan(640);
    const dark = quiet(startFight("gulls", 0));
    play(dark, 2);
    expect(dark.duel.beamX).toBe(-1);
  });

  it("warns before every gust, and the wind moves the captain's shots", () => {
    const fight = quiet(startFight("gulls", 2));
    play(fight, 12.1);
    expect(count(fight.out, "gustWarning")).toBe(1);
    expect(count(fight.out, "gust")).toBe(0);
    play(fight, 2);
    expect(count(fight.out, "gust")).toBe(1);
    expect(fight.duel.gustSec).toBeGreaterThan(0);
    takeGun(fight);
    play(fight, STEP_SEC, { firePressed: true });
    const shot = fight.duel.shots.find((item) => item.active);
    const before = shot?.vx ?? 0;
    play(fight, 0.3);
    expect(Math.sign((shot?.vx ?? 0) - before)).toBe(fight.duel.gustDir);
  });

  it("lets hushmoths hide the markers, unless there is a lamp", () => {
    const fight = quiet(startFight("hushmoths", 1));
    play(fight, 14.1);
    expect(fight.duel.dimSec).toBeGreaterThan(DIM_SEC - 0.5);
    expect(count(fight.out, "dimmed")).toBe(1);
    const lamplit = quiet(startFight("hushmoths", 1));
    placePart(lamplit.state.run.raft, "lamp", 4, 2);
    play(lamplit, 14.1);
    expect(lamplit.duel.dimSec).toBe(0);
  });

  it("gives stoats one gun fewer, never none", () => {
    const { state } = startFight();
    const guns = (columnIndex: number, rival: RivalId): number => {
      state.run.columnIndex = columnIndex;
      const node = {
        id: "x",
        kind: "fight",
        danger: 1,
        rival,
        oddity: null,
        status: "ahead",
      } as const;
      return createDuel(state.run, node).targets.length - 1;
    };
    expect([guns(0, "stoats"), guns(3, "stoats"), guns(3, "hushmoths"), guns(6, "gulls")]).toEqual([
      1, 1, 2, 3,
    ]);
  });

  it("raises the stakes for everyone after a minute and a half", () => {
    const { duel } = startFight();
    expect(escalation(duel)).toBe(1);
    duel.elapsedSec = 91;
    expect(escalation(duel)).toBe(1.25);
    duel.elapsedSec = 121;
    expect(escalation(duel)).toBe(1.75);
  });
});

describe("boarders", () => {
  it("arrive from the rival side, chase, bite and can be knocked off", () => {
    const fight = startFight("stoats");
    const { state, duel, out } = fight;
    play(fight, STOAT_FIRST_WAVE_SEC + 0.1);
    expect(out).toContainEqual({ type: "boardersIncoming", count: 2 });
    const [first] = duel.boarders;
    expect(first?.active).toBe(true);
    const nerve = duel.nerve;
    if (first) {
      hurtBoarder(state, first, 999, out);
      hurtBoarder(state, first, 999, out);
    }
    expect(duel.nerve).toBe(nerve - 15);
    expect(duel.boardersKnockedOut).toBe(1);
    play(fight, 8);
    expect(out.some((event) => event.type === "blow")).toBe(true);
  });

  it("never crowd past six", () => {
    const { state, duel, out } = startFight("stoats");
    expect(spawnBoarders(state, 4, out)).toBe(4);
    expect(spawnBoarders(state, 4, out)).toBe(BOARDER_SLOTS - 4);
    expect(spawnBoarders(state, 4, out)).toBe(0);
    expect(new Set(duel.boarders.map((boarder) => boarder.id)).size).toBe(BOARDER_SLOTS);
    state.duel = null;
    expect(spawnBoarders(state, 1, out)).toBe(0);
    stepBoarders(state, 1, out);
  });

  it("are seen off by the crew, politely at first", () => {
    const fight = startFight("stoats");
    const { state, out } = fight;
    for (const member of state.run.crew) {
      Object.assign(member, { trait: "terriblyPolite", species: "hedgehog" });
    }
    spawnBoarders(state, 2, out);
    play(fight, 12);
    expect(fight.duel.boardersKnockedOut).toBeGreaterThanOrEqual(2);
    expect(state.run.crew.some((member) => member.bowed)).toBe(true);
  });

  it("take the raft apart when there is nobody left to chase", () => {
    const fight = quiet(startFight("stoats"));
    const { state, out } = fight;
    state.captain.soggySec = 30;
    spawnBoarders(state, 1, out);
    const total = (): number => state.run.raft.parts.reduce((sum, part) => sum + part.hp, 0);
    const before = total();
    play(fight, 2);
    expect(total()).toBeLessThan(before);
    state.godMode = true;
    const held = total();
    play(fight, 1);
    expect(total()).toBe(held);
  });

  it("stay put while dizzy", () => {
    const { state, duel, out } = startFight("stoats");
    spawnBoarders(state, 1, out);
    const [boarder] = duel.boarders;
    if (!boarder) {
      throw new Error("no boarder");
    }
    boarder.dizzySec = 1;
    const { cell } = boarder.walker;
    for (let i = 0; i < 50; i += 1) {
      stepBoarders(state, STEP_SEC, out);
    }
    expect(boarder.walker.cell).toBe(cell);
    expect(getNavGrid(state.run.raft).reachable[cell]).toBe(1);
  });
});

describe("leaving a fight", () => {
  it("needs fifteen seconds and a two second hold", () => {
    const fight = quiet(startFight());
    const { state } = fight;
    state.run.scrap = 40;
    play(fight, 10, { backHeld: true });
    expect(state.phase).toBe("fight");
    play(fight, 4.5);
    play(fight, 1, { backHeld: true });
    play(fight, STEP_SEC);
    expect(fight.duel.retreatHoldSec).toBe(0);
    play(fight, RETREAT_HOLD_SEC + 0.1, { backHeld: true });
    expect(state.phase).toBe("chart");
    expect(state.run.scrap).toBe(30);
    expect(state.run.columnIndex).toBe(1);
    expect(state.run.tally.fightsWon).toBe(0);
  });

  it("announces the grapnel once, under half nerve", () => {
    const fight = quiet(startFight());
    const { state, duel, out } = fight;
    play(fight, 0.2, { specialPressed: true });
    expect(state.phase).toBe("fight");
    duel.nerve = duel.nerveMax * 0.45;
    play(fight, 1);
    expect(count(out, "grapnelReady")).toBe(1);
    expect(contextPrompt(state)).toBe("grapnel");
    play(fight, STEP_SEC, { specialPressed: true });
    expect(state.phase).toBe("brawl");
    expect(contextPrompt(state)).toBe("swing");
  });

  it("does not run without a duel, or past a surrender", () => {
    const { state, duel, out } = startFight();
    duel.nerve = 0;
    stepDuel(state, neutralIntent(), STEP_SEC, out);
    expect(duel.elapsedSec).toBe(0);
    state.duel = null;
    stepDuel(state, neutralIntent(), STEP_SEC, out);
    expect(out).toEqual([]);
  });
});

describe("very long fights", () => {
  it("wear the rival down even when nobody can shoot", () => {
    const fight = quiet(startFight("gulls", 2, 3));
    fight.duel.elapsedSec = WEARY_AFTER_SEC - 1;
    play(fight, 0.9);
    expect(fight.duel.nerve).toBe(fight.duel.nerveMax);
    play(fight, 1.1);
    expect(fight.duel.nerve).toBeCloseTo(fight.duel.nerveMax - WEARY_NERVE_PER_SEC, 0);
    expect(WEARY_AFTER_SEC + fight.duel.nerveMax / WEARY_NERVE_PER_SEC).toBeLessThan(300);
  });

  it("strain the leaks as well as the guns", () => {
    const fight = quiet(startFight());
    const { duel, state } = fight;
    damagePart(state.run.raft, 1, 999, []);
    play(fight, STEP_SEC);
    const calm = state.run.water;
    duel.elapsedSec = 200;
    state.run.water = 0;
    play(fight, STEP_SEC);
    expect(state.run.water / calm).toBeCloseTo(escalation(duel));
    expect(escalation(duel)).toBeGreaterThan(1);
  });
});
