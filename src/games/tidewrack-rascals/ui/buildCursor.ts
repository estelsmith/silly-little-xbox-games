import { PARTS } from "../config.ts";
import {
  type CommandProblem,
  GRID_COLS,
  GRID_ROWS,
  type PartKind,
  type RaftState,
} from "../contracts.ts";
import { checkPlacement } from "../simulation/raft.ts";

export interface BuildCursor {
  kind: PartKind;
  col: number;
  row: number;
}

/** Keeps the whole footprint on the grid. */
export function clampCursor(kind: PartKind, col: number, row: number): BuildCursor {
  const { w, h } = PARTS[kind];
  return {
    kind,
    col: Math.min(GRID_COLS - w, Math.max(0, col)),
    row: Math.min(GRID_ROWS - h, Math.max(0, row)),
  };
}

function fits(raft: RaftState, kind: PartKind, col: number, row: number): boolean {
  return checkPlacement(raft, kind, col, row) === null;
}

/**
 * One press of a direction. Jumps over cells where the part cannot go, so a pad never has to
 * hunt; `free` visits every cell. Always answers, even when nowhere that way is valid.
 */
export function moveBuildCursor(
  raft: RaftState,
  cursor: Readonly<BuildCursor>,
  dx: number,
  dy: number,
  free: boolean,
): BuildCursor {
  const { kind } = cursor;
  const next = clampCursor(kind, cursor.col + dx, cursor.row + dy);
  const moved = next.col !== cursor.col || next.row !== cursor.row;
  if (free || (moved && fits(raft, kind, next.col, next.row))) {
    return next;
  }
  const { w, h } = PARTS[kind];
  const lastCol = GRID_COLS - w;
  const lastRow = GRID_ROWS - h;
  for (
    let col = next.col + dx, row = next.row + dy;
    moved && col >= 0 && col <= lastCol && row >= 0 && row <= lastRow;
    col += dx, row += dy
  ) {
    if (fits(raft, kind, col, row)) {
      return { kind, col, row };
    }
  }
  let best: BuildCursor | null = null;
  let bestCost = Infinity;
  for (let row = 0; row <= lastRow; row += 1) {
    for (let col = 0; col <= lastCol; col += 1) {
      const along = (col - cursor.col) * dx + (row - cursor.row) * dy;
      const across = Math.abs((col - cursor.col) * dy) + Math.abs((row - cursor.row) * dx);
      const cost = along + across * 2;
      // Rows then columns are visited lowest first, so ties go the right way by themselves.
      if (along > 0 && cost < bestCost && fits(raft, kind, col, row)) {
        best = { kind, col, row };
        bestCost = cost;
      }
    }
  }
  return best ?? next;
}

/** Valid cell nearest to the given one, or the cell itself when the part fits nowhere. */
export function snapToValid(
  raft: RaftState,
  kind: PartKind,
  col: number,
  row: number,
): BuildCursor {
  const home = clampCursor(kind, col, row);
  const { w, h } = PARTS[kind];
  let best = home;
  let bestDistance = Infinity;
  for (let y = 0; y <= GRID_ROWS - h; y += 1) {
    for (let x = 0; x <= GRID_COLS - w; x += 1) {
      const distance = Math.abs(x - home.col) + Math.abs(y - home.row);
      if (distance < bestDistance && fits(raft, kind, x, y)) {
        best = { kind, col: x, row: y };
        bestDistance = distance;
      }
    }
  }
  return best;
}

export const PROBLEM_TEXT: Readonly<Record<CommandProblem, string>> = {
  outOfBounds: "Nothing there to work with",
  overlap: "Something is already there",
  floatsGoInWater: "Floats go in the water, bottom row",
  onlyFloatsInWater: "Only floats belong in the water",
  needsSupport: "It needs something solid underneath",
  notConnected: "It has to touch the rest of the raft",
  tooHeavy: "Too heavy. Add a float first",
  unreachable: "Nobody could climb to it",
  lastOfKind: "It is the last one, and you need it",
  tooManySails: "Two sails is plenty",
  cannotAfford: "You cannot pay for that yet",
  wrongPhase: "Not now",
  alreadyPaid: "Nothing is owed. Everybody is content",
  nobodyWaiting: "Nobody here is after a berth",
  notEnoughPips: "Not enough pips",
  notEnoughScrap: "Not enough scrap",
  noBerth: "There is no berth free for them",
  payFirst: "Settle the share-out first",
  nothingToUndo: "Nothing left to undo",
  nothingToRepair: "Not a scratch on it",
  notSeaworthy: "That would not float",
};
