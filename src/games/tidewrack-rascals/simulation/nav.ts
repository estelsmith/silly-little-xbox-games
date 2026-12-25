/**
 * Climbing and pathing. Animals clamber over anything, so every legal raft is walkable.
 * Cells cover the build grid plus one column each side and one row on top.
 */
import {
  CAPTAIN_CLAMBER_FACTOR,
  CAPTAIN_DROP_FACTOR,
  CAPTAIN_WALK,
  CLAMBER_FACTOR,
  PARTS,
  POP_AFTER_SEC,
  POP_SEC,
  WADE_FACTOR,
} from "../config.ts";
import { CELL, GRID_COLS, GRID_ROWS, NAV_COLS, NAV_ROWS } from "../contracts.ts";
import type { PlacedPart, Point, RaftState, SimEvent, Walker } from "../contracts.ts";
import { bearsLoad, occupancy } from "./raft.ts";

export interface NavGrid {
  readonly version: number;
  /** 1 where a float or deck fills the cell. */
  readonly solid: Uint8Array;
  /** 1 where an actor can hang on or stand. */
  readonly hold: Uint8Array;
  readonly stand: Uint8Array;
  readonly reachable: Uint8Array;
  /** Topmost, then rightmost standable cell, or -1 on an empty raft. Never sealed in. */
  readonly anchor: number;
}

export interface NavField {
  /** In walking cells; Infinity when unreachable. */
  readonly cost: Float64Array;
  readonly prev: Int16Array;
}

const NAV_CELLS = NAV_COLS * NAV_ROWS;
const CLIMB_COST = 1 / CLAMBER_FACTOR;
const MOVE_DEADZONE = 0.35;

export function navCell(col: number, row: number): number {
  return row * NAV_COLS + col + 1;
}

export function navCol(cell: number): number {
  return (cell % NAV_COLS) - 1;
}

export function navRow(cell: number): number {
  return Math.floor(cell / NAV_COLS);
}

function insideNav(col: number, row: number): boolean {
  return col >= -1 && col <= GRID_COLS && row >= 0 && row < NAV_ROWS;
}

export function buildNavGrid(raft: RaftState): NavGrid {
  const cells = occupancy(raft.parts);
  const partIn = (col: number, row: number): PlacedPart | null =>
    col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS
      ? null
      : (cells[row * GRID_COLS + col] ?? null);
  const bearerIn = (col: number, row: number): boolean => {
    const part = partIn(col, row);
    return part !== null && bearsLoad(part.kind);
  };
  const roomIn = (col: number, row: number): boolean => partIn(col, row)?.kind === "wardrobe";

  const solid = new Uint8Array(NAV_CELLS);
  const hold = new Uint8Array(NAV_CELLS);
  const stand = new Uint8Array(NAV_CELLS);
  let anchor = -1;
  for (let row = 0; row < NAV_ROWS; row += 1) {
    for (let col = -1; col <= GRID_COLS; col += 1) {
      const cell = navCell(col, row);
      const room = roomIn(col, row);
      if (bearerIn(col, row) && !room) {
        solid[cell] = 1;
        continue;
      }
      if (room || touchesBearer(bearerIn, col, row)) {
        hold[cell] = 1;
      }
      if (room || (row >= 1 && bearerIn(col, row - 1))) {
        stand[cell] = 1;
        anchor = cell;
      }
    }
  }
  return {
    version: raft.version,
    solid,
    hold,
    stand,
    reachable: floodReachable(hold, anchor),
    anchor,
  };
}

function touchesBearer(
  bearerIn: (col: number, row: number) => boolean,
  col: number,
  row: number,
): boolean {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if ((dx !== 0 || dy !== 0) && bearerIn(col + dx, row + dy)) {
        return true;
      }
    }
  }
  return false;
}

function floodReachable(hold: Uint8Array, anchor: number): Uint8Array {
  const reachable = new Uint8Array(NAV_CELLS);
  if (anchor < 0) {
    return reachable;
  }
  const stack = [anchor];
  reachable[anchor] = 1;
  for (let cell = stack.pop(); cell !== undefined; cell = stack.pop()) {
    for (let side = 0; side < 4; side += 1) {
      const next = neighbour(cell, side);
      if (next >= 0 && hold[next] === 1 && reachable[next] === 0) {
        reachable[next] = 1;
        stack.push(next);
      }
    }
  }
  return reachable;
}

/** Side 0..3 = left, right, down, up. Returns -1 off the grid. */
function neighbour(cell: number, side: number): number {
  const col = cell % NAV_COLS;
  if (side === 0) {
    return col > 0 ? cell - 1 : -1;
  }
  if (side === 1) {
    return col < NAV_COLS - 1 ? cell + 1 : -1;
  }
  const next = side === 2 ? cell - NAV_COLS : cell + NAV_COLS;
  return next >= 0 && next < NAV_CELLS ? next : -1;
}

const gridCache = new WeakMap<RaftState, NavGrid>();

/** Cached per raft object until its version changes. */
export function getNavGrid(raft: RaftState): NavGrid {
  const cached = gridCache.get(raft);
  if (cached?.version === raft.version) {
    return cached;
  }
  const built = buildNavGrid(raft);
  gridCache.set(raft, built);
  return built;
}

export function createNavField(): NavField {
  return { cost: new Float64Array(NAV_CELLS), prev: new Int16Array(NAV_CELLS) };
}

function isLevelMove(nav: NavGrid, from: number, to: number): boolean {
  return Math.abs(from - to) === 1 && nav.stand[from] === 1 && nav.stand[to] === 1;
}

function moveCost(nav: NavGrid, from: number, to: number): number {
  if (isLevelMove(nav, from, to)) {
    return 1;
  }
  const wading = to < NAV_COLS && nav.stand[to] !== 1;
  return wading ? CLIMB_COST * WADE_FACTOR : CLIMB_COST;
}

const settled = new Uint8Array(NAV_CELLS);

/** Plain Dijkstra with a linear scan: 84 cells need nothing cleverer. Ties go to the lowest cell. */
export function computeNavField(nav: NavGrid, source: number, out: NavField): void {
  const { cost, prev } = out;
  cost.fill(Infinity);
  prev.fill(-1);
  settled.fill(0);
  if (source < 0 || source >= NAV_CELLS) {
    return;
  }
  cost[source] = 0;
  for (;;) {
    let cell = -1;
    let best = Infinity;
    for (let i = 0; i < NAV_CELLS; i += 1) {
      const value = cost[i] ?? Infinity;
      if (value < best && settled[i] === 0) {
        best = value;
        cell = i;
      }
    }
    if (cell < 0) {
      return;
    }
    settled[cell] = 1;
    for (let side = 0; side < 4; side += 1) {
      const next = neighbour(cell, side);
      if (next < 0 || nav.hold[next] !== 1) {
        continue;
      }
      const total = best + moveCost(nav, cell, next);
      if (total < (cost[next] ?? Infinity)) {
        cost[next] = total;
        prev[next] = cell;
      }
    }
  }
}

/** Writes the cells from just after the source up to `target`. False when unreachable. */
export function tracePath(field: NavField, target: number, out: number[]): boolean {
  out.length = 0;
  if (!Number.isFinite(field.cost[target] ?? Infinity)) {
    return false;
  }
  for (let cell = target; (field.prev[cell] ?? -1) >= 0; cell = field.prev[cell] ?? -1) {
    out.push(cell);
  }
  out.reverse();
  return true;
}

/** Where to stand to use or mend a part, or -1. Buried barrels are mended from the deck above. */
export function workCellFor(_raft: RaftState, nav: NavGrid, part: PlacedPart): number {
  const spec = PARTS[part.kind];
  if (spec.partClass === "room" || spec.partClass === "fixture") {
    const cell = navCell(part.col, part.row);
    return nav.reachable[cell] === 1 ? cell : -1;
  }
  for (let dx = 0; dx < spec.w; dx += 1) {
    for (let row = part.row + spec.h; row < NAV_ROWS; row += 1) {
      const cell = navCell(part.col + dx, row);
      if (nav.reachable[cell] === 1) {
        return cell;
      }
    }
  }
  return -1;
}

/** Chebyshev distance in cells. */
export function cellDistance(a: number, b: number): number {
  return Math.max(Math.abs(navCol(a) - navCol(b)), Math.abs(navRow(a) - navRow(b)));
}

/** Nearest reachable cell with something underfoot; ties go up, then left. */
export function nearestSafeCell(nav: NavGrid, fromCell: number): number {
  let best = nav.anchor;
  let bestScore = Infinity;
  for (let row = NAV_ROWS - 1; row >= 0; row -= 1) {
    for (let col = -1; col <= GRID_COLS; col += 1) {
      const cell = navCell(col, row);
      if (nav.stand[cell] === 1 && nav.reachable[cell] === 1) {
        const distance = cellDistance(cell, fromCell);
        if (distance < bestScore) {
          bestScore = distance;
          best = cell;
        }
      }
    }
  }
  return Math.max(0, best);
}

/**
 * A place of one's own near `fromCell`: on a deck if there is one, else inside or on top of
 * something. Only a raft with no room at all makes animals share.
 */
export function nearestFreeCell(
  nav: NavGrid,
  fromCell: number,
  taken: ReadonlySet<number>,
): number {
  let best = -1;
  let bestScore = Infinity;
  for (let cell = 0; cell < NAV_CELLS; cell += 1) {
    if (nav.stand[cell] !== 1 || nav.reachable[cell] !== 1 || taken.has(cell)) {
      continue;
    }
    const onDeck = nav.solid[cell - NAV_COLS] === 1;
    const score = cellDistance(cell, fromCell) + (onDeck ? 0 : NAV_COLS);
    if (score < bestScore) {
      bestScore = score;
      best = cell;
    }
  }
  return best >= 0 ? best : nearestSafeCell(nav, fromCell);
}

export function createWalker(cell: number): Walker {
  return {
    cell,
    nextCell: -1,
    t: 0,
    path: [],
    pathPos: 0,
    navVersion: -1,
    stuckSec: 0,
    popSec: 0,
    popFromX: 0,
    popFromY: 0,
    facing: 1,
  };
}

/** The cell a new path should start from: the one being entered, if moving. */
export function walkerOrigin(walker: Walker): number {
  return walker.nextCell >= 0 ? walker.nextCell : walker.cell;
}

function cellX(cell: number): number {
  return (navCol(cell) + 0.5) * CELL;
}

function cellY(cell: number): number {
  return -navRow(cell) * CELL;
}

const HOP_HEIGHT = 40;

/** Raft-local position of the actor's feet: middle of the cell, on its bottom edge. */
export function walkerLocal(walker: Walker, out: Point): Point {
  out.x = cellX(walker.cell);
  out.y = cellY(walker.cell);
  if (walker.popSec > 0) {
    const back = Math.min(1, walker.popSec / POP_SEC);
    out.x += (walker.popFromX - out.x) * back;
    out.y += (walker.popFromY - out.y) * back - 4 * HOP_HEIGHT * back * (1 - back);
  } else if (walker.nextCell >= 0) {
    out.x += (cellX(walker.nextCell) - out.x) * walker.t;
    out.y += (cellY(walker.nextCell) - out.y) * walker.t;
  }
  return out;
}

/** Points the walker at `target`. `field` must start from `walkerOrigin(walker)`. */
export function sendWalker(walker: Walker, nav: NavGrid, field: NavField, target: number): boolean {
  walker.pathPos = 0;
  if (nav.reachable[walker.cell] === 1 && nav.reachable[walkerOrigin(walker)] === 1) {
    // Otherwise the next step still has to notice the change and hop to safety.
    walker.navVersion = nav.version;
  }
  return tracePath(field, target, walker.path);
}

export function stopWalker(walker: Walker): void {
  walker.path.length = 0;
  walker.pathPos = 0;
}

export function isWalking(walker: Walker): boolean {
  return walker.nextCell >= 0 || walker.popSec > 0 || walker.pathPos < walker.path.length;
}

const scratchPoint: Point = { x: 0, y: 0 };

/** Hops the actor to `cell` in a puff of paper. */
export function popWalkerTo(
  walker: Walker,
  nav: NavGrid,
  cell: number,
  seconds: number,
  out: SimEvent[],
): void {
  walkerLocal(walker, scratchPoint);
  walker.popFromX = scratchPoint.x;
  walker.popFromY = scratchPoint.y;
  walker.cell = cell;
  walker.nextCell = -1;
  walker.t = 0;
  walker.stuckSec = 0;
  walker.popSec = seconds;
  walker.navVersion = nav.version;
  stopWalker(walker);
  out.push({ type: "popped", x: scratchPoint.x, y: scratchPoint.y });
}

function popToSafety(walker: Walker, nav: NavGrid, out: SimEvent[]): void {
  popWalkerTo(walker, nav, nearestSafeCell(nav, walker.cell), POP_SEC, out);
}

/** Shared start of every step. True when the actor may move this step. */
function readyToMove(walker: Walker, nav: NavGrid, dtSec: number, out: SimEvent[]): boolean {
  if (walker.popSec > 0) {
    walker.popSec = Math.max(0, walker.popSec - dtSec);
    if (walker.navVersion === nav.version) {
      return false;
    }
  }
  if (walker.navVersion !== nav.version) {
    walker.navVersion = nav.version;
    stopWalker(walker);
    const lostNext = walker.nextCell >= 0 && nav.reachable[walker.nextCell] !== 1;
    if (nav.reachable[walker.cell] !== 1 || lostNext) {
      popToSafety(walker, nav, out);
      return false;
    }
  }
  return true;
}

function faceTowards(walker: Walker, to: number): void {
  const step = navCol(to) - navCol(walker.cell);
  if (step !== 0) {
    walker.facing = step > 0 ? 1 : -1;
  }
}

/** How fast the captain takes a step that is not along a deck. */
function captainFactor(walker: Walker): number {
  const down = navRow(walker.nextCell) < navRow(walker.cell);
  return down ? CAPTAIN_DROP_FACTOR : CAPTAIN_CLAMBER_FACTOR;
}

/**
 * Moves towards `nextCell` with a budget in cells and returns what is left over,
 * so walking stays continuous across cell borders.
 */
function advance(walker: Walker, nav: NavGrid, budget: number, clamber: number): number {
  const factor = isLevelMove(nav, walker.cell, walker.nextCell) ? 1 : clamber;
  const needed = (1 - walker.t) / factor;
  if (budget < needed) {
    walker.t += budget * factor;
    return 0;
  }
  walker.cell = walker.nextCell;
  walker.nextCell = -1;
  walker.t = 0;
  walker.stuckSec = 0;
  return budget - needed;
}

export function stepWalker(
  walker: Walker,
  nav: NavGrid,
  speed: number,
  dtSec: number,
  out: SimEvent[],
): void {
  if (!readyToMove(walker, nav, dtSec, out)) {
    return;
  }
  if (!isWalking(walker)) {
    walker.stuckSec = 0;
    return;
  }
  walker.stuckSec += dtSec;
  let budget = (speed / CELL) * dtSec;
  while (budget > 0) {
    if (walker.nextCell < 0) {
      const next = walker.path[walker.pathPos];
      if (next === undefined) {
        break;
      }
      if (nav.hold[next] !== 1) {
        stopWalker(walker);
        break;
      }
      walker.pathPos += 1;
      faceTowards(walker, next);
      walker.nextCell = next;
    }
    budget = advance(walker, nav, budget, CLAMBER_FACTOR);
  }
  if (walker.stuckSec >= POP_AFTER_SEC) {
    popToSafety(walker, nav, out);
  }
}

/** Scanning down from an open ledge: is there somewhere to stand before the water? */
function ledgeHasFloor(nav: NavGrid, col: number, row: number): boolean {
  for (let r = row; r >= 1; r -= 1) {
    const cell = navCell(col, r);
    if (nav.stand[cell] === 1) {
      return true;
    }
    if (nav.hold[cell] !== 1) {
      return false;
    }
  }
  return false;
}

/** Where a steered captain goes next from `cell`, or -1 to stay put. */
export function chooseCaptainStep(
  nav: NavGrid,
  cell: number,
  moveX: number,
  moveY: number,
): number {
  const col = navCol(cell);
  const row = navRow(cell);
  if (Math.max(Math.abs(moveX), Math.abs(moveY)) < MOVE_DEADZONE) {
    return -1;
  }
  const upCell = row + 1 < NAV_ROWS ? navCell(col, row + 1) : -1;
  const canUp = upCell >= 0 && nav.hold[upCell] === 1;
  // Row 0 is water: the captain never wades by choice.
  const downCell = row - 1 >= 1 ? navCell(col, row - 1) : -1;
  const canDown = downCell >= 0 && nav.hold[downCell] === 1;
  if (Math.abs(moveY) > Math.abs(moveX)) {
    if (moveY < 0) {
      return canUp ? upCell : -1;
    }
    return canDown ? downCell : -1;
  }
  const sideCol = col + (moveX > 0 ? 1 : -1);
  if (!insideNav(sideCol, row)) {
    return -1;
  }
  const side = navCell(sideCol, row);
  if (nav.stand[side] === 1) {
    return side;
  }
  if (nav.solid[side] === 1) {
    return canUp ? upCell : -1;
  }
  if (nav.stand[cell] !== 1 && canDown) {
    return downCell;
  }
  return nav.hold[side] === 1 && ledgeHasFloor(nav, sideCol, row) ? side : -1;
}

/**
 * With the stick let go the captain stops at once along a deck, but never in thin air: a climb or
 * a drop is finished, and with nothing beside to hang on to, the drop goes on to the floor.
 */
function settleCaptain(walker: Walker, nav: NavGrid, dtSec: number): void {
  let budget = (CAPTAIN_WALK / CELL) * dtSec;
  while (budget > 0) {
    if (walker.nextCell < 0) {
      if (!isInThinAir(nav, walker.cell)) {
        return;
      }
      walker.nextCell = walker.cell - NAV_COLS;
    } else if (isLevelMove(nav, walker.cell, walker.nextCell)) {
      return;
    }
    budget = advance(walker, nav, budget, captainFactor(walker));
  }
}

function isInThinAir(nav: NavGrid, cell: number): boolean {
  const col = navCol(cell);
  const row = navRow(cell);
  if (nav.stand[cell] === 1 || row < 2 || !ledgeHasFloor(nav, col, row)) {
    return false;
  }
  for (const side of [col - 1, col + 1]) {
    const beside = navCell(side, row);
    if (insideNav(side, row) && (nav.solid[beside] === 1 || nav.stand[beside] === 1)) {
      return false;
    }
  }
  return true;
}

export function stepCaptainWalker(
  walker: Walker,
  nav: NavGrid,
  moveX: number,
  moveY: number,
  dtSec: number,
  out: SimEvent[],
): void {
  if (!readyToMove(walker, nav, dtSec, out)) {
    return;
  }
  if (Math.max(Math.abs(moveX), Math.abs(moveY)) < MOVE_DEADZONE) {
    settleCaptain(walker, nav, dtSec);
    return;
  }
  if (Math.abs(moveX) >= Math.abs(moveY)) {
    walker.facing = moveX > 0 ? 1 : -1;
  }
  let budget = (CAPTAIN_WALK / CELL) * dtSec;
  while (budget > 0) {
    const wanted = chooseCaptainStep(nav, walker.cell, moveX, moveY);
    if (walker.nextCell < 0) {
      if (wanted < 0) {
        return;
      }
      walker.nextCell = wanted;
    } else if (wanted !== walker.nextCell) {
      const wantedAhead = chooseCaptainStep(nav, walker.nextCell, moveX, moveY);
      if (wantedAhead === walker.cell || (wanted >= 0 && walker.t < 0.5)) {
        const back = walker.cell;
        walker.cell = walker.nextCell;
        walker.nextCell = back;
        walker.t = 1 - walker.t;
      }
    }
    budget = advance(walker, nav, budget, captainFactor(walker));
  }
}
