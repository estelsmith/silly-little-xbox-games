/** The steered captain on the raft: walking, stations, aiming and hands-on work. */
import {
  AIM_DEG_PER_SEC,
  AIM_MAX_DEG,
  AIM_MIN_DEG,
  AIM_START_DEG,
  AIM_TURN_DEG_PER_SEC,
  BAIL_PER_SEC,
  CAPTAIN_GRIT,
  FREE_PATCH_CAP,
  PARTS,
  PATCH_CAPTAIN,
  POP_SEC,
  SWING_DAMAGE,
  SWING_SEC,
} from "../config.ts";
import type {
  Boarder,
  CaptainIntent,
  CaptainState,
  GameState,
  PlacedPart,
  SimEvent,
} from "../contracts.ts";
import { hurtBoarder, partDistance } from "./boarding.ts";
import { clockTicked, isRaftPhase } from "./crew.ts";
import {
  cellDistance,
  createWalker,
  getNavGrid,
  nearestSafeCell,
  popWalkerTo,
  stepCaptainWalker,
  walkerOrigin,
  workCellFor,
} from "./nav.ts";
import type { NavGrid } from "./nav.ts";
import { findPart, isGun, needsPatch, partWorks, patchPart } from "./raft.ts";

const MOVE_DEADZONE = 0.35;
const STATION_HOP_SEC = 0.2;
const PATCH_TICK_SEC = 0.5;

/** Hands off everything. */
export function neutralIntent(): CaptainIntent {
  return {
    moveX: 0,
    moveY: 0,
    aimDeg: null,
    usePressed: false,
    workHeld: false,
    workPressed: false,
    specialPressed: false,
    hopPressed: false,
    backHeld: false,
    fireHeld: false,
    firePressed: false,
  };
}

export function createCaptain(cell: number): CaptainState {
  return {
    walker: createWalker(cell),
    stationPartId: -1,
    aimDeg: AIM_START_DEG,
    grit: CAPTAIN_GRIT,
    soggySec: 0,
    hopSec: 0,
    hopCooldownSec: 0,
    swingSec: 0,
    swingChargeSec: 0,
    work: "none",
    workPartId: -1,
    hook: { active: false, t: 0, returning: false, flotsamIndex: -1 },
  };
}

/** Rested, dry and hands free, standing somewhere safe on the current raft. */
export function readyCaptain(state: GameState): void {
  const { captain } = state;
  const nav = getNavGrid(state.run.raft);
  const cell = walkerOrigin(captain.walker);
  const facing = captain.walker.facing;
  const { aimDeg } = captain;
  Object.assign(
    captain,
    createCaptain(
      nav.reachable[cell] === 1 && nav.stand[cell] === 1 ? cell : nearestSafeCell(nav, cell),
    ),
  );
  captain.aimDeg = aimDeg;
  captain.walker.facing = facing;
  captain.walker.navVersion = nav.version;
}

/** Boarder within swinging reach, or null. */
function boarderInReach(state: GameState): Boarder | null {
  if (!state.duel) {
    return null;
  }
  for (const boarder of state.duel.boarders) {
    if (boarder.active && cellDistance(boarder.walker.cell, state.captain.walker.cell) <= 1) {
      return boarder;
    }
  }
  return null;
}

/** Holed floats before everything else, then whatever is worst. */
function patchNeed(part: PlacedPart): number {
  return part.holed ? -1 : part.hp / PARTS[part.kind].hp;
}

/** The part a held Work button would mend. Sticks with the current one until it is done. */
function partInReach(state: GameState, nav: NavGrid): PlacedPart | null {
  const { captain, run } = state;
  let best: PlacedPart | null = null;
  for (const part of run.raft.parts) {
    if (!needsPatch(part)) {
      continue;
    }
    const cell = workCellFor(run.raft, nav, part);
    if (cell < 0 || cellDistance(cell, captain.walker.cell) > 1) {
      continue;
    }
    if (part.id === captain.workPartId) {
      return part;
    }
    if (!best || patchNeed(part) < patchNeed(best)) {
      best = part;
    }
  }
  return best;
}

/** What holding Work would do right now. */
export function captainWorkChoice(state: GameState): "swing" | "patch" | "bail" | "none" {
  if (!isRaftPhase(state.phase) || state.captain.soggySec > 0) {
    return "none";
  }
  if (boarderInReach(state)) {
    return "swing";
  }
  if (partInReach(state, getNavGrid(state.run.raft))) {
    return "patch";
  }
  return state.run.water > 0 ? "bail" : "none";
}

/** The Tidying is all brooms and elbows: with nothing to aim at, no gun fires. */
function hasNothingToShoot(state: GameState): boolean {
  return state.phase === "sailing" || state.duel?.targets.length === 0;
}

/** Nearest gun within one cell that is jammed (or, if not, ready to be manned). */
export function gunInReach(state: GameState, jammed: boolean): PlacedPart | null {
  if (!jammed && hasNothingToShoot(state)) {
    return null;
  }
  const { cell } = state.captain.walker;
  let best: PlacedPart | null = null;
  let bestDistance = 2;
  for (const part of state.run.raft.parts) {
    if (!isGun(part.kind) || !partWorks(part) || part.jamSec > 0 !== jammed) {
      continue;
    }
    const distance = partDistance(part, cell);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = part;
    }
  }
  return best;
}

function pressUse(state: GameState, nav: NavGrid, out: SimEvent[]): void {
  const { captain } = state;
  const jammed = gunInReach(state, true);
  if (jammed) {
    jammed.jamSec = 0;
    out.push({ type: "patchTick", partId: jammed.id, byCaptain: true });
    return;
  }
  if (captain.stationPartId >= 0) {
    captain.stationPartId = -1;
    return;
  }
  const gun = gunInReach(state, false);
  if (gun) {
    const cell = workCellFor(state.run.raft, nav, gun);
    if (captain.walker.cell !== cell || captain.walker.nextCell >= 0) {
      popWalkerTo(captain.walker, nav, cell, STATION_HOP_SEC, out);
    }
    captain.stationPartId = gun.id;
    captain.walker.facing = 1;
  }
}

function aim(captain: CaptainState, intent: CaptainIntent, dtSec: number): void {
  let next = captain.aimDeg;
  if (intent.aimDeg !== null) {
    const turn = AIM_TURN_DEG_PER_SEC * dtSec;
    next += Math.min(turn, Math.max(-turn, intent.aimDeg - next));
  } else if (Math.abs(intent.moveY) > MOVE_DEADZONE) {
    next -= intent.moveY * AIM_DEG_PER_SEC * dtSec;
  }
  captain.aimDeg = Math.min(AIM_MAX_DEG, Math.max(AIM_MIN_DEG, next));
}

/** Does the held Work button's job. True while the captain's paws are busy. */
function labour(state: GameState, nav: NavGrid, dtSec: number, out: SimEvent[]): boolean {
  const { captain, run } = state;
  const boarder = boarderInReach(state);
  if (boarder) {
    captain.work = "swing";
    captain.workPartId = -1;
    if (captain.swingSec <= 0) {
      captain.swingSec = SWING_SEC;
      captain.walker.facing = boarder.walker.cell >= captain.walker.cell ? 1 : -1;
      hurtBoarder(state, boarder, SWING_DAMAGE, out);
    }
    return true;
  }
  const part = partInReach(state, nav);
  if (part) {
    captain.work = "patch";
    captain.workPartId = part.id;
    patchPart(run.raft, part.id, PATCH_CAPTAIN * dtSec, FREE_PATCH_CAP, out);
    if (clockTicked(state.phaseSec, dtSec, PATCH_TICK_SEC)) {
      out.push({ type: "patchTick", partId: part.id, byCaptain: true });
    }
    return true;
  }
  if (run.water > 0) {
    captain.work = "bail";
    captain.workPartId = -1;
    run.water = Math.max(0, run.water - BAIL_PER_SEC * dtSec);
    return true;
  }
  return false;
}

/** The captain's station, once it is known to be usable. */
function checkStation(state: GameState): void {
  const { captain } = state;
  if (captain.stationPartId >= 0) {
    const part = findPart(state.run.raft, captain.stationPartId);
    if (!part || !partWorks(part) || hasNothingToShoot(state)) {
      captain.stationPartId = -1;
    }
  }
}

export function stepCaptain(
  state: GameState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  const { captain } = state;
  const nav = getNavGrid(state.run.raft);
  captain.swingSec = Math.max(0, captain.swingSec - dtSec);
  if (captain.soggySec > 0) {
    captain.soggySec -= dtSec;
    if (captain.soggySec <= 0) {
      captain.soggySec = 0;
      captain.grit = CAPTAIN_GRIT;
      const home = nearestSafeCell(nav, captain.walker.cell);
      popWalkerTo(captain.walker, nav, home, POP_SEC, out);
      out.push({ type: "fishedOut", crewId: -1 });
    }
    return;
  }
  checkStation(state);
  if (intent.usePressed) {
    pressUse(state, nav, out);
  } else if (intent.hopPressed) {
    captain.stationPartId = -1;
  }
  const atStation = captain.stationPartId >= 0;
  if (atStation) {
    aim(captain, intent, dtSec);
  }
  const steering = Math.max(Math.abs(intent.moveX), Math.abs(intent.moveY)) >= MOVE_DEADZONE;
  if (intent.workHeld && (atStation || !steering) && captain.walker.popSec <= 0) {
    if (labour(state, nav, dtSec, out)) {
      stepCaptainWalker(captain.walker, nav, 0, 0, dtSec, out);
      return;
    }
  }
  captain.workPartId = -1;
  captain.work = atStation ? "station" : "none";
  stepCaptainWalker(
    captain.walker,
    nav,
    atStation ? 0 : intent.moveX,
    atStation ? 0 : intent.moveY,
    dtSec,
    out,
  );
}
