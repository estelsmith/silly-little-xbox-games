/** Boarders on our raft: landing, chasing, biting, and being bashed off again. */
import {
  BOARDER_CHEW_PER_SEC,
  BOARDER_KO_NERVE,
  BOARDER_SLOTS,
  BOARDER_WALK,
  CAPTAIN_SOGGY_SEC,
  CREW_BLOW,
  CREW_BLOW_SEC,
  JOB_THINK_SEC,
  PARTS,
  RIVAL_BLOW,
  RIVAL_BLOW_SEC,
  RIVAL_HP,
} from "../config.ts";
import { GRID_COLS, NAV_ROWS } from "../contracts.ts";
import type {
  Boarder,
  CrewMember,
  DuelState,
  GameState,
  PlacedPart,
  SimEvent,
  Walker,
} from "../contracts.ts";
import { isFit, soakCrew, workSpeed } from "./crew.ts";
import { walkerWorld } from "./frames.ts";
import {
  cellDistance,
  computeNavField,
  createNavField,
  createWalker,
  getNavGrid,
  navCell,
  navCol,
  navRow,
  sendWalker,
  stepWalker,
  stopWalker,
  walkerOrigin,
} from "./nav.ts";
import type { NavGrid } from "./nav.ts";
import { damagePart } from "./raft.ts";

export function createBoarderSlots(): Boarder[] {
  return Array.from({ length: BOARDER_SLOTS }, () => ({
    active: false,
    id: 0,
    rival: "stoats" as const,
    hp: 0,
    attackSec: 0,
    dizzySec: 0,
    thinkSec: 0,
    walker: createWalker(0),
  }));
}

/** The `skip`-th best landing spot: nearest the rival, then lowest. */
function landingCell(nav: NavGrid, skip: number): number {
  let left = skip;
  let last = nav.anchor;
  for (let col = GRID_COLS; col >= -1; col -= 1) {
    for (let row = 0; row < NAV_ROWS; row += 1) {
      const cell = navCell(col, row);
      if (nav.stand[cell] === 1 && nav.reachable[cell] === 1) {
        if (left === 0) {
          return cell;
        }
        left -= 1;
        last = cell;
      }
    }
  }
  return last;
}

const point = { x: 0, y: 0 };

/** Lands up to `count` rivals on the raft. Returns how many found room. */
export function spawnBoarders(state: GameState, count: number, out: SimEvent[]): number {
  const { duel } = state;
  if (!duel) {
    return 0;
  }
  const nav = getNavGrid(state.run.raft);
  let landed = 0;
  for (const boarder of duel.boarders) {
    if (landed >= count) {
      break;
    }
    if (boarder.active) {
      continue;
    }
    boarder.active = true;
    boarder.id = duel.nextBoarderId;
    boarder.rival = duel.rival;
    boarder.hp = RIVAL_HP[duel.rival];
    boarder.attackSec = RIVAL_BLOW_SEC;
    boarder.dizzySec = 0;
    boarder.thinkSec = 0;
    boarder.walker = createWalker(landingCell(nav, landed));
    boarder.walker.navVersion = nav.version;
    boarder.walker.facing = -1;
    duel.nextBoarderId += 1;
    landed += 1;
  }
  if (landed > 0) {
    out.push({ type: "boardersIncoming", count: landed });
  }
  return landed;
}

export function countBoarders(duel: DuelState): number {
  let count = 0;
  for (const boarder of duel.boarders) {
    count += boarder.active ? 1 : 0;
  }
  return count;
}

export function hurtBoarder(
  state: GameState,
  boarder: Boarder,
  damage: number,
  out: SimEvent[],
): void {
  const { duel } = state;
  if (!duel || !boarder.active) {
    return;
  }
  boarder.hp -= damage;
  walkerWorld(state, boarder.walker, point);
  const knockedOut = boarder.hp <= 0;
  out.push({ type: "blow", heavy: false, x: point.x, y: point.y, knockedOut });
  if (knockedOut) {
    boarder.active = false;
    duel.boardersKnockedOut += 1;
    out.push({ type: "splash", x: point.x, y: point.y });
    if (!duel.isFinale) {
      duel.nerve = Math.max(0, duel.nerve - BOARDER_KO_NERVE);
    }
  }
}

function hurtCaptain(state: GameState, damage: number, out: SimEvent[]): void {
  const { captain } = state;
  captain.grit = Math.max(0, captain.grit - damage);
  walkerWorld(state, captain.walker, point);
  const knockedOut = captain.grit <= 0;
  out.push({ type: "blow", heavy: false, x: point.x, y: point.y, knockedOut });
  if (knockedOut) {
    captain.soggySec = CAPTAIN_SOGGY_SEC;
    captain.stationPartId = -1;
    captain.work = "none";
    captain.workPartId = -1;
    state.run.tally.timesSoggy += 1;
    out.push({ type: "wentSoggy", crewId: -1, x: point.x, y: point.y });
  }
}

function hurtCrew(state: GameState, member: CrewMember, damage: number, out: SimEvent[]): void {
  member.grit = Math.max(0, member.grit - damage);
  walkerWorld(state, member.walker, point);
  const knockedOut = member.grit <= 0;
  out.push({ type: "blow", heavy: false, x: point.x, y: point.y, knockedOut });
  if (knockedOut) {
    soakCrew(state, member, out);
  }
}

const field = createNavField();

/** Chebyshev distance from a cell to the nearest cell of a part. */
export function partDistance(part: PlacedPart, cell: number): number {
  const { w, h } = PARTS[part.kind];
  const col = navCol(cell);
  const row = navRow(cell);
  const dx = Math.max(part.col - col, 0, col - (part.col + w - 1));
  const dy = Math.max(part.row - row, 0, row - (part.row + h - 1));
  return Math.max(dx, dy);
}

/** With nobody to chase, a boarder takes the raft apart instead. */
function chewRaft(state: GameState, boarder: Boarder, dtSec: number, out: SimEvent[]): void {
  if (state.godMode) {
    return;
  }
  for (const part of state.run.raft.parts) {
    if (part.hp > 0 && partDistance(part, boarder.walker.cell) <= 1) {
      damagePart(state.run.raft, part.id, BOARDER_CHEW_PER_SEC * dtSec, out);
      return;
    }
  }
}

function nearestAnimalCell(state: GameState): number {
  const { captain, run } = state;
  let best = -1;
  let bestCost = Infinity;
  const consider = (walker: Walker): void => {
    const cell = walkerOrigin(walker);
    const cost = field.cost[cell] ?? Infinity;
    if (cost < bestCost) {
      bestCost = cost;
      best = cell;
    }
  };
  if (captain.soggySec <= 0) {
    consider(captain.walker);
  }
  for (const member of run.crew) {
    if (member.soggySec <= 0) {
      consider(member.walker);
    }
  }
  return best;
}

/** Bites whoever is within a cell, captain first. False when nobody is. */
function biteSomebody(state: GameState, boarder: Boarder, out: SimEvent[]): boolean {
  const { captain, run } = state;
  const cell = boarder.walker.cell;
  if (captain.soggySec <= 0 && cellDistance(captain.walker.cell, cell) <= 1) {
    if (boarder.attackSec <= 0) {
      boarder.attackSec = RIVAL_BLOW_SEC;
      hurtCaptain(state, RIVAL_BLOW, out);
    }
    return true;
  }
  for (const member of run.crew) {
    if (member.soggySec <= 0 && cellDistance(member.walker.cell, cell) <= 1) {
      if (boarder.attackSec <= 0) {
        boarder.attackSec = RIVAL_BLOW_SEC;
        hurtCrew(state, member, RIVAL_BLOW, out);
      }
      return true;
    }
  }
  return false;
}

function stepBoarder(
  state: GameState,
  nav: NavGrid,
  boarder: Boarder,
  dt: number,
  out: SimEvent[],
): void {
  boarder.attackSec = Math.max(0, boarder.attackSec - dt);
  boarder.thinkSec -= dt;
  if (boarder.dizzySec > 0) {
    boarder.dizzySec -= dt;
    return;
  }
  if (biteSomebody(state, boarder, out)) {
    stopWalker(boarder.walker);
  } else if (boarder.thinkSec <= 0) {
    boarder.thinkSec = JOB_THINK_SEC;
    computeNavField(nav, walkerOrigin(boarder.walker), field);
    const prey = nearestAnimalCell(state);
    if (prey >= 0) {
      sendWalker(boarder.walker, nav, field, prey);
    } else {
      stopWalker(boarder.walker);
    }
  }
  stepWalker(boarder.walker, nav, BOARDER_WALK, dt, out);
  if (boarder.walker.path.length === 0 && boarder.walker.nextCell < 0 && !anyoneAboard(state)) {
    chewRaft(state, boarder, dt, out);
  }
}

function anyoneAboard(state: GameState): boolean {
  return state.captain.soggySec <= 0 || state.run.crew.some((member) => member.soggySec <= 0);
}

/** Damage of a crew blow, including the first polite one. */
export function crewBlow(member: CrewMember): number {
  if (member.trait === "terriblyPolite" && !member.bowed) {
    member.bowed = true;
    return CREW_BLOW * 2;
  }
  return CREW_BLOW;
}

/** Crew on the `bash` job, plus anybody being bitten who is free to hit back. */
function stepBashers(state: GameState, duel: DuelState, dtSec: number, out: SimEvent[]): void {
  for (const member of state.run.crew) {
    member.attackSec = Math.max(0, member.attackSec - dtSec);
    if (member.assignment.job !== "bash" || !isFit(member) || member.attackSec > 0) {
      continue;
    }
    for (const boarder of duel.boarders) {
      if (boarder.active && cellDistance(boarder.walker.cell, member.walker.cell) <= 1) {
        member.attackSec = CREW_BLOW_SEC / workSpeed(member, "bash", state.captain.walker.cell);
        hurtBoarder(state, boarder, crewBlow(member), out);
        break;
      }
    }
  }
}

export function stepBoarders(state: GameState, dtSec: number, out: SimEvent[]): void {
  const { duel } = state;
  if (!duel) {
    return;
  }
  const nav = getNavGrid(state.run.raft);
  for (const boarder of duel.boarders) {
    if (boarder.active) {
      stepBoarder(state, nav, boarder, dtSec, out);
    }
  }
  stepBashers(state, duel, dtSec, out);
}
