/** Raft building rules: support, connection, buoyancy, damage and repair. */
import {
  FREE_PATCH_CAP,
  BASE_BERTHS,
  MAX_SAILS,
  PARTS,
  SEAL_HP,
  STARTING_RAFT,
} from "../config.ts";
import { CELL, GRID_COLS, GRID_ROWS } from "../contracts.ts";
import type {
  PartKind,
  PlacedPart,
  Point,
  RaftFrame,
  RaftProblem,
  RaftState,
  RaftStats,
  SimEvent,
} from "../contracts.ts";
import { buildNavGrid, navCell, workCellFor } from "./nav.ts";

export function isFloat(kind: PartKind): boolean {
  return PARTS[kind].partClass === "float";
}

export function isGun(kind: PartKind): boolean {
  return kind === "lobber" || kind === "doubleBass";
}

/** Floats, decks and rooms carry weight; fixtures only stand on things. */
export function bearsLoad(kind: PartKind): boolean {
  return PARTS[kind].partClass !== "fixture";
}

export function findPart(raft: RaftState, partId: number): PlacedPart | null {
  for (const part of raft.parts) {
    if (part.id === partId) {
      return part;
    }
  }
  return null;
}

/** True when the part does its job: not holed, wrecked or jammed. */
export function partWorks(part: PlacedPart): boolean {
  return !part.wrecked && !part.holed && part.hp > 0;
}

/** Damaged enough that free patching helps. */
export function needsPatch(part: PlacedPart): boolean {
  return part.holed || part.wrecked || part.hp < patchCap(part, FREE_PATCH_CAP);
}

/** Fragile parts still get enough free patching to work again. */
function patchCap(part: PlacedPart, capRatio: number): number {
  const maxHp = PARTS[part.kind].hp;
  return Math.min(maxHp, Math.max(maxHp * capRatio, SEAL_HP));
}

function createPart(id: number, kind: PartKind, col: number, row: number): PlacedPart {
  return {
    id,
    kind,
    col,
    row,
    hp: PARTS[kind].hp,
    holed: false,
    wrecked: false,
    reloadSec: 0,
    jamSec: 0,
  };
}

export function createStartingRaft(): RaftState {
  const parts = STARTING_RAFT.map(([kind, col, row], index) =>
    createPart(index + 1, kind, col, row),
  );
  return { parts, nextPartId: parts.length + 1, version: 1 };
}

function insideGrid(part: PlacedPart): boolean {
  const spec = PARTS[part.kind];
  return (
    part.col >= 0 &&
    part.row >= 0 &&
    part.col + spec.w <= GRID_COLS &&
    part.row + spec.h <= GRID_ROWS
  );
}

/** Which part fills each cell, indexed by row * GRID_COLS + col. */
export function occupancy(parts: readonly PlacedPart[]): (PlacedPart | null)[] {
  const cells = new Array<PlacedPart | null>(GRID_COLS * GRID_ROWS).fill(null);
  for (const part of parts) {
    const spec = PARTS[part.kind];
    for (let dy = 0; dy < spec.h; dy += 1) {
      for (let dx = 0; dx < spec.w; dx += 1) {
        const col = part.col + dx;
        const row = part.row + dy;
        if (col >= 0 && col < GRID_COLS && row >= 0 && row < GRID_ROWS) {
          cells[row * GRID_COLS + col] = part;
        }
      }
    }
  }
  return cells;
}

export function partAt(raft: RaftState, col: number, row: number): PlacedPart | null {
  for (const part of raft.parts) {
    const spec = PARTS[part.kind];
    if (col >= part.col && col < part.col + spec.w && row >= part.row && row < part.row + spec.h) {
      return part;
    }
  }
  return null;
}

export function raftStats(raft: RaftState): RaftStats {
  const stats: RaftStats = { buoyancy: 0, weight: 0, berths: BASE_BERTHS, guns: 0, sails: 0 };
  for (const part of raft.parts) {
    const spec = PARTS[part.kind];
    stats.buoyancy += spec.buoyancy;
    stats.weight += spec.weight;
    stats.berths += part.kind === "wardrobe" ? 1 : 0;
    stats.guns += isGun(part.kind) ? 1 : 0;
    stats.sails += part.kind === "bedsheetSail" ? 1 : 0;
  }
  return stats;
}

function hasSupport(cells: readonly (PlacedPart | null)[], part: PlacedPart): boolean {
  const { w } = PARTS[part.kind];
  for (let dx = 0; dx < w; dx += 1) {
    const below = cells[(part.row - 1) * GRID_COLS + part.col + dx];
    if (!below || !bearsLoad(below.kind)) {
      return false;
    }
  }
  return true;
}

/** Ids of the load-bearing parts joined to `start` through touching sides. */
function connectedFrom(cells: readonly (PlacedPart | null)[], start: PlacedPart): Set<number> {
  const seen = new Set<number>([start.id]);
  const queue: PlacedPart[] = [start];
  for (let part = queue.pop(); part; part = queue.pop()) {
    const { w, h } = PARTS[part.kind];
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        const col = part.col + dx;
        const row = part.row + dy;
        for (const [stepCol, stepRow] of SIDES) {
          const nextCol = col + stepCol;
          const nextRow = row + stepRow;
          if (nextCol < 0 || nextCol >= GRID_COLS || nextRow < 0 || nextRow >= GRID_ROWS) {
            continue;
          }
          const next = cells[nextRow * GRID_COLS + nextCol];
          if (next && bearsLoad(next.kind) && !seen.has(next.id)) {
            seen.add(next.id);
            queue.push(next);
          }
        }
      }
    }
  }
  return seen;
}

const SIDES: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** First broken rule, in the order a player would want to hear about them. */
export function validateParts(parts: readonly PlacedPart[]): RaftProblem | null {
  let cellCount = 0;
  for (const part of parts) {
    if (!insideGrid(part)) {
      return "outOfBounds";
    }
    cellCount += PARTS[part.kind].w * PARTS[part.kind].h;
  }
  const cells = occupancy(parts);
  if (cells.reduce((count, cell) => count + (cell ? 1 : 0), 0) !== cellCount) {
    return "overlap";
  }
  let firstFloat: PlacedPart | null = null;
  let bearers = 0;
  let sails = 0;
  let margin = 0;
  for (const part of parts) {
    const spec = PARTS[part.kind];
    if (spec.partClass === "float") {
      if (part.row !== 0) {
        return "floatsGoInWater";
      }
      firstFloat ??= part;
    } else if (part.row === 0) {
      return "onlyFloatsInWater";
    }
    bearers += bearsLoad(part.kind) ? 1 : 0;
    sails += part.kind === "bedsheetSail" ? 1 : 0;
    margin += spec.buoyancy - spec.weight;
  }
  for (const part of parts) {
    if (!bearsLoad(part.kind) && !hasSupport(cells, part)) {
      return "needsSupport";
    }
  }
  if (!firstFloat) {
    return parts.length === 0 ? null : "notConnected";
  }
  if (connectedFrom(cells, firstFloat).size !== bearers) {
    return "notConnected";
  }
  if (margin < 0) {
    return "tooHeavy";
  }
  if (sails > MAX_SAILS) {
    return "tooManySails";
  }
  return everythingReachable(parts) ? null : "unreachable";
}

function everythingReachable(parts: readonly PlacedPart[]): boolean {
  const raft: RaftState = { parts: [...parts], nextPartId: 0, version: 0 };
  const nav = buildNavGrid(raft);
  for (const part of parts) {
    if (workCellFor(raft, nav, part) < 0) {
      return false;
    }
    const spec = PARTS[part.kind];
    if (spec.partClass !== "room" && spec.partClass !== "fixture") {
      continue;
    }
    for (let dy = 0; dy < spec.h; dy += 1) {
      for (let dx = 0; dx < spec.w; dx += 1) {
        if (nav.reachable[navCell(part.col + dx, part.row + dy)] !== 1) {
          return false;
        }
      }
    }
  }
  return true;
}

export function checkPlacement(
  raft: RaftState,
  kind: PartKind,
  col: number,
  row: number,
): RaftProblem | null {
  return validateParts([...raft.parts, createPart(raft.nextPartId, kind, col, row)]);
}

/** The caller has already run `checkPlacement`. */
export function placePart(raft: RaftState, kind: PartKind, col: number, row: number): PlacedPart {
  const part = createPart(raft.nextPartId, kind, col, row);
  raft.nextPartId += 1;
  raft.parts.push(part);
  raft.version += 1;
  return part;
}

function isLastOfKind(raft: RaftState, part: PlacedPart): boolean {
  const spec = PARTS[part.kind];
  const gun = isGun(part.kind);
  if (spec.partClass !== "float" && spec.partClass !== "deck" && !gun) {
    return false;
  }
  return !raft.parts.some(
    (other) =>
      other.id !== part.id &&
      (gun ? isGun(other.kind) : PARTS[other.kind].partClass === spec.partClass),
  );
}

export function checkRemoval(raft: RaftState, partId: number): RaftProblem | null {
  const part = findPart(raft, partId);
  if (!part) {
    return "outOfBounds";
  }
  if (isLastOfKind(raft, part)) {
    return "lastOfKind";
  }
  return validateParts(raft.parts.filter((other) => other.id !== partId));
}

/** Parts that would fall off if `partId` were removed. */
export function dependentsOf(raft: RaftState, partId: number): readonly number[] {
  const rest = raft.parts.filter((part) => part.id !== partId);
  if (rest.length === raft.parts.length) {
    return [];
  }
  const cells = occupancy(rest);
  let kept = new Set<number>();
  for (const part of rest) {
    if (isFloat(part.kind) && !kept.has(part.id)) {
      const group = connectedFrom(cells, part);
      if (group.size > kept.size) {
        kept = group;
      }
    }
  }
  const lost: number[] = [];
  for (const part of rest) {
    if (bearsLoad(part.kind)) {
      if (!kept.has(part.id)) {
        lost.push(part.id);
      }
      continue;
    }
    for (let dx = 0; dx < PARTS[part.kind].w; dx += 1) {
      const below = cells[(part.row - 1) * GRID_COLS + part.col + dx];
      if (!below || !kept.has(below.id)) {
        lost.push(part.id);
        break;
      }
    }
  }
  return lost;
}

export function removePart(raft: RaftState, partId: number): void {
  const index = raft.parts.findIndex((part) => part.id === partId);
  if (index >= 0) {
    raft.parts.splice(index, 1);
    raft.version += 1;
  }
}

export function damagePart(raft: RaftState, partId: number, amount: number, out: SimEvent[]): void {
  const part = findPart(raft, partId);
  if (!part || part.hp <= 0 || amount <= 0) {
    return;
  }
  part.hp = Math.max(0, part.hp - amount);
  if (part.hp > 0) {
    return;
  }
  if (isFloat(part.kind)) {
    part.holed = true;
    out.push({ type: "partChanged", partId, kind: part.kind, change: "holed" });
  } else if (checkRemoval(raft, partId) === null) {
    removePart(raft, partId);
    out.push({ type: "partChanged", partId, kind: part.kind, change: "destroyed" });
  } else {
    part.wrecked = true;
    out.push({ type: "partChanged", partId, kind: part.kind, change: "wrecked" });
  }
}

export function patchPart(
  raft: RaftState,
  partId: number,
  amount: number,
  capRatio: number,
  out: SimEvent[],
): void {
  const part = findPart(raft, partId);
  if (!part) {
    return;
  }
  const cap = patchCap(part, capRatio);
  if (part.hp < cap) {
    part.hp = Math.min(cap, part.hp + amount);
  }
  if ((part.holed || part.wrecked) && part.hp >= SEAL_HP) {
    part.holed = false;
    part.wrecked = false;
    out.push({ type: "partChanged", partId, kind: part.kind, change: "sealed" });
  }
}

/** Middle columns first, so donated parts look like somebody meant them. */
const DONATION_COLS: readonly number[] = [4, 5, 3, 6, 2, 7, 1, 8, 0, 9];
const MAX_DONATIONS = 30;

function donate(raft: RaftState, kind: PartKind): boolean {
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (const col of DONATION_COLS) {
      const problem = checkPlacement(raft, kind, col, row);
      // Being short of buoyancy is fine here: the next donation is a barrel.
      if (problem === null || problem === "tooHeavy") {
        placePart(raft, kind, col, row);
        return true;
      }
    }
  }
  return false;
}

function missingKind(raft: RaftState): PartKind | null {
  const stats = raftStats(raft);
  if (stats.buoyancy < stats.weight || !raft.parts.some((part) => isFloat(part.kind))) {
    return "barrel";
  }
  if (!raft.parts.some((part) => PARTS[part.kind].partClass === "deck")) {
    return "doorDeck";
  }
  return stats.guns === 0 ? "lobber" : null;
}

/** Tops the raft up to the legal minimum and returns what was donated. */
export function ensureSeaworthy(raft: RaftState): readonly PartKind[] {
  const donated: PartKind[] = [];
  while (donated.length < MAX_DONATIONS) {
    const kind = missingKind(raft);
    if (kind === null) {
      if (validateParts(raft.parts) === null) {
        return donated;
      }
      break;
    }
    if (!donate(raft, kind)) {
      break;
    }
    donated.push(kind);
  }
  raft.parts.length = 0;
  for (const [kind, col, row] of STARTING_RAFT) {
    placePart(raft, kind, col, row);
  }
  return STARTING_RAFT.map(([kind]) => kind);
}

const RAFT_CENTRE_X = (GRID_COLS * CELL) / 2;

export function raftToWorld(
  frame: Readonly<RaftFrame>,
  localX: number,
  localY: number,
  out: Point,
): Point {
  const dx = (localX - RAFT_CENTRE_X) * frame.scale;
  const dy = localY * frame.scale;
  const cos = Math.cos(frame.tiltRad);
  const sin = Math.sin(frame.tiltRad);
  out.x = frame.x + dx * cos - dy * sin;
  out.y = frame.y + dx * sin + dy * cos;
  return out;
}

export function worldToRaft(
  frame: Readonly<RaftFrame>,
  worldX: number,
  worldY: number,
  out: Point,
): Point {
  const dx = worldX - frame.x;
  const dy = worldY - frame.y;
  const cos = Math.cos(frame.tiltRad);
  const sin = Math.sin(frame.tiltRad);
  out.x = (dx * cos + dy * sin) / frame.scale + RAFT_CENTRE_X;
  out.y = (dy * cos - dx * sin) / frame.scale;
  return out;
}
