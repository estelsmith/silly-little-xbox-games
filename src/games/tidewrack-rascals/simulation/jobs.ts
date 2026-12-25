/** What needs doing on the raft, how much each crew member wants to do it, and why. */
import {
  APTITUDE,
  APTITUDE_BONUS,
  EAT_BELOW,
  JOB_DISTANCE_COST,
  JOB_MIN_HOLD_SEC,
  JOB_SWITCH_MARGIN,
  PARTS,
  WHISTLE_MULT,
} from "../config.ts";
import { GRID_COLS, NAV_COLS, NAV_ROWS } from "../contracts.ts";
import type {
  CrewMember,
  DuelState,
  JobAssignment,
  JobId,
  JobReason,
  JobReasonCode,
  PhaseId,
  PlacedPart,
  RunState,
  WhistleId,
} from "../contracts.ts";
import { navCell, walkerOrigin, workCellFor } from "./nav.ts";
import type { NavField, NavGrid } from "./nav.ts";
import { isFloat, isGun, needsPatch, partWorks } from "./raft.ts";

type WorkId = Exclude<JobId, "idle">;

export interface JobSlot {
  readonly job: WorkId;
  readonly slotKey: string;
  readonly partId: number;
  readonly cell: number;
  readonly base: number;
  readonly urgency: number;
  readonly reason: JobReason;
  /** Only this member may take it (eating, singing), or -1 for anyone. */
  readonly crewId: number;
}

export interface JobContext {
  readonly run: RunState;
  readonly phase: PhaseId;
  readonly nav: NavGrid;
  readonly duel: DuelState | null;
  /** Station or part the captain is working on, else -1. */
  readonly captainPartId: number;
  readonly captainHurt: boolean;
}

const BASE_GUNS = 50;
const BASE_PATCH = 40;
const BASE_BASH = 60;
const BASE_SAILS = 30;
/** Enough to make a pump worth crossing the raft for: it bails for two. */
const BASE_PUMP = 10;
const URGENT_WAVERING = 10;
const URGENT_HOLE = 30;
const URGENT_CAPTAIN = 20;
const WAVERING_BELOW = 0.3;
const BAIL_ABOVE = 5;
const HUNGRY_AIM = 60;
const HUNGRY_WEIGHT = 1.5;
const SING_BELOW = 50;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type MutableReason = Mutable<JobReason>;
type MutableSlot = Omit<Mutable<JobSlot>, "reason"> & { reason: MutableReason };

function percent(part: PlacedPart): number {
  return Math.round((part.hp / PARTS[part.kind].hp) * 100);
}

/** Refills `out` in place, reusing its slot objects, so thinking makes no garbage. */
class SlotWriter {
  private count = 0;
  private out: JobSlot[] = [];

  begin(out: JobSlot[]): void {
    this.out = out;
    this.count = 0;
  }

  add(
    job: WorkId,
    slotKey: string,
    partId: number,
    cell: number,
    base: number,
    urgency: number,
    code: JobReasonCode,
    value: number,
    crewId = -1,
  ): void {
    const reused: MutableSlot | undefined = this.out[this.count];
    if (reused) {
      reused.job = job;
      reused.slotKey = slotKey;
      reused.partId = partId;
      reused.cell = cell;
      reused.base = base;
      reused.urgency = urgency;
      reused.reason.code = code;
      reused.reason.value = value;
      reused.crewId = crewId;
    } else {
      const reason: JobReason = { code, value };
      this.out.push({ job, slotKey, partId, cell, base, urgency, reason, crewId });
    }
    this.count += 1;
  }

  finish(): void {
    this.out.length = this.count;
  }
}

const writer = new SlotWriter();

function addPartSlots(ctx: JobContext, gunsWanted: boolean): void {
  const { run, nav, duel, captainPartId } = ctx;
  for (const part of run.raft.parts) {
    if (part.id === captainPartId) {
      continue;
    }
    if (needsPatch(part)) {
      const holedFloat = part.holed && isFloat(part.kind);
      writer.add(
        "patch",
        `patch:${String(part.id)}`,
        part.id,
        workCellFor(run.raft, nav, part),
        BASE_PATCH,
        holedFloat ? URGENT_HOLE : 0,
        holedFloat ? "floatHoled" : "partHurt",
        percent(part),
      );
    }
    if (!partWorks(part)) {
      continue;
    }
    if (gunsWanted && duel && isGun(part.kind) && part.jamSec <= 0) {
      const wavering = !duel.isFinale && duel.nerve < duel.nerveMax * WAVERING_BELOW;
      writer.add(
        "guns",
        `guns:${String(part.id)}`,
        part.id,
        workCellFor(run.raft, nav, part),
        BASE_GUNS,
        wavering ? URGENT_WAVERING : 0,
        wavering ? "enemyWavering" : "gunsReady",
        0,
      );
    }
    if (part.kind === "bedsheetSail" && ctx.phase === "sailing") {
      writer.add(
        "sails",
        `sails:${String(part.id)}`,
        part.id,
        workCellFor(run.raft, nav, part),
        BASE_SAILS,
        0,
        "sailing",
        0,
      );
    }
  }
}

function raftMiddle(raft: RunState["raft"]): number {
  let left = GRID_COLS;
  let right = 0;
  for (const part of raft.parts) {
    if (isFloat(part.kind)) {
      left = Math.min(left, part.col);
      right = Math.max(right, part.col + PARTS[part.kind].w);
    }
  }
  return (left + right - 1) / 2;
}

/** The lowest reachable place to stand nearest the middle, other than `except`. */
function bailCell(nav: NavGrid, middle: number, except: number): number {
  for (let row = 0; row < NAV_ROWS; row += 1) {
    let best = -1;
    let bestDistance = Infinity;
    for (let col = -1; col < NAV_COLS - 1; col += 1) {
      const cell = navCell(col, row);
      if (cell === except || nav.stand[cell] !== 1 || nav.reachable[cell] !== 1) {
        continue;
      }
      const distance = Math.abs(col - middle);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = cell;
      }
    }
    if (best >= 0) {
      return best;
    }
  }
  return -1;
}

function addBailSlots(ctx: JobContext): void {
  const { run, nav } = ctx;
  if (run.water <= BAIL_ABOVE) {
    return;
  }
  const shown = Math.round(run.water);
  for (const part of run.raft.parts) {
    if (part.kind === "manglePump" && partWorks(part)) {
      const cell = workCellFor(run.raft, nav, part);
      writer.add(
        "bail",
        `bail:${String(part.id)}`,
        part.id,
        cell,
        BASE_PUMP,
        run.water,
        "waterHigh",
        shown,
      );
    }
  }
  const middle = raftMiddle(run.raft);
  const first = bailCell(nav, middle, -1);
  const second = bailCell(nav, middle, first);
  writer.add("bail", "bail:a", -1, first, 0, run.water, "waterHigh", shown);
  writer.add("bail", "bail:b", -1, second, 0, run.water, "waterHigh", shown);
}

function addNeedSlots(ctx: JobContext): void {
  const { run, nav } = ctx;
  for (const member of run.crew) {
    const ownCell = walkerOrigin(member.walker);
    if (member.belly < EAT_BELOW && run.grub > 0) {
      const urgency = (HUNGRY_AIM - member.belly) * HUNGRY_WEIGHT;
      const shown = Math.round(member.belly);
      let galleys = 0;
      for (const part of run.raft.parts) {
        if (part.kind === "galley" && partWorks(part)) {
          galleys += 1;
          const cell = workCellFor(run.raft, nav, part);
          const key = `eat:${String(part.id)}`;
          writer.add("eat", key, part.id, cell, 0, urgency, "hungry", shown, member.id);
        }
      }
      if (galleys === 0) {
        const key = `eat:self${String(member.id)}`;
        writer.add("eat", key, -1, ownCell, 0, urgency, "hungry", shown, member.id);
      }
    }
    if (member.cheer < SING_BELOW) {
      const urgency = SING_BELOW - member.cheer;
      const shown = Math.round(member.cheer);
      writer.add("sing", "sing", -1, ownCell, 0, urgency, "glum", shown, member.id);
    }
  }
}

export function collectJobSlots(ctx: JobContext, out: JobSlot[]): void {
  const { duel, phase } = ctx;
  const gunsWanted =
    phase === "fight" || (phase === "finale" && ctx.run.finaleStage !== 1 && duel !== null);
  writer.begin(out);
  addPartSlots(ctx, gunsWanted);
  addBailSlots(ctx);
  if (duel && (phase === "fight" || phase === "finale")) {
    for (const boarder of duel.boarders) {
      if (boarder.active) {
        writer.add(
          "bash",
          `bash:${String(boarder.id)}`,
          -1,
          walkerOrigin(boarder.walker),
          BASE_BASH,
          ctx.captainHurt ? URGENT_CAPTAIN : 0,
          ctx.captainHurt ? "captainHit" : "boarders",
          0,
        );
      }
    }
  }
  addNeedSlots(ctx);
  writer.finish();
}

export function scoreSlot(
  member: CrewMember,
  slot: JobSlot,
  whistle: WhistleId,
  distanceCells: number,
): number {
  const aptitude = APTITUDE[member.species] === slot.job ? APTITUDE_BONUS : 1;
  return (
    (slot.base + slot.urgency) * WHISTLE_MULT[whistle][slot.job] * aptitude -
    JOB_DISTANCE_COST * distanceCells
  );
}

export function idleAssignment(): JobAssignment {
  return {
    job: "idle",
    slotKey: "idle",
    partId: -1,
    cell: -1,
    score: 0,
    reason: { code: "nothingToDo", value: 0 },
    heldSec: 0,
  };
}

function slotDistance(slot: JobSlot, field: NavField): number {
  return slot.cell < 0 ? Infinity : (field.cost[slot.cell] ?? Infinity);
}

/** `claimed` holds other members' slot keys; `field` starts from this member. */
export function chooseJob(
  member: CrewMember,
  slots: readonly JobSlot[],
  claimed: ReadonlySet<string>,
  field: NavField,
  whistle: WhistleId,
): JobAssignment {
  const current = member.assignment;
  let best: JobSlot | null = null;
  let bestScore = 0;
  let steady: JobSlot | null = null;
  let steadyScore = 0;
  let kept: JobSlot | null = null;
  let keptScore = 0;
  for (const slot of slots) {
    if ((slot.crewId >= 0 && slot.crewId !== member.id) || claimed.has(slot.slotKey)) {
      continue;
    }
    const distance = slotDistance(slot, field);
    if (!Number.isFinite(distance)) {
      continue;
    }
    const score = scoreSlot(member, slot, whistle, distance);
    if (score > bestScore) {
      best = slot;
      bestScore = score;
    }
    const calm = scoreSlot(member, slot, "steady", distance);
    if (calm > steadyScore) {
      steady = slot;
      steadyScore = calm;
    }
    if (slot.slotKey === current.slotKey) {
      kept = slot;
      keptScore = score;
    }
  }
  const keepsGoing =
    kept !== null &&
    (current.heldSec < JOB_MIN_HOLD_SEC ||
      (keptScore > 0 && bestScore < keptScore * JOB_SWITCH_MARGIN));
  const chosen = keepsGoing ? kept : best;
  if (!chosen) {
    return idleAssignment();
  }
  const whistled = whistle !== "steady" && steady?.job !== chosen.job;
  return {
    job: chosen.job,
    slotKey: chosen.slotKey,
    partId: chosen.partId,
    cell: chosen.cell,
    score: keepsGoing ? keptScore : bestScore,
    reason: whistled ? { code: "whistle", value: 0 } : { ...chosen.reason },
    heldSec: chosen.slotKey === current.slotKey ? current.heldSec : 0,
  };
}

const JOB_LEAD: Readonly<Record<JobId, string>> = {
  guns: "On the gun",
  patch: "Patching",
  bail: "Bailing",
  bash: "Bashing",
  sails: "On the sail",
  eat: "Eating",
  sing: "Singing",
  idle: "Idle",
};

function reasonText(reason: JobReason): string {
  const value = String(Math.round(reason.value));
  switch (reason.code) {
    case "gunsReady":
      return "it was just sitting there";
    case "enemyWavering":
      return "they are nearly done";
    case "partHurt":
      return `that part is down to ${value}%`;
    case "floatHoled":
      return "that float has a hole";
    case "waterHigh":
      return `the water is at ${value}`;
    case "waterSafety":
      return `water at ${value}, somebody must`;
    case "boarders":
      return "we have visitors";
    case "captainHit":
      return "the captain needs help";
    case "sailing":
      return "it gets us there sooner";
    case "hungry":
      return `belly is down to ${value}`;
    case "glum":
      return `cheer is down to ${value}`;
    case "whistle":
      return "you whistled for it";
    case "nothingToDo":
      return "nothing needs doing";
  }
}

/** One sentence under 48 characters for the crew card. */
export function formatJobReason(job: JobId, reason: JobReason): string {
  return `${JOB_LEAD[job]}: ${reasonText(reason)}`;
}
