/** Crew needs, thinking, walking and every job except firing guns and bashing boarders. */
import {
  APTITUDE,
  APTITUDE_BONUS,
  BAIL_PER_SEC,
  BELLY_PER_SEC,
  CHEER_GLUM,
  CHEER_HAPPY,
  CREW_GRIT,
  CREW_SOGGY_SEC,
  CREW_WALK,
  FISHING_SEC,
  FREE_PATCH_CAP,
  HUNGRY_FACE_BELOW,
  JOB_THINK_SEC,
  JOB_UNMET_SEC,
  MEAL_GALLEY,
  MEAL_RAW,
  PATCH_CREW,
  POP_SEC,
  SAFETY_BAIL_OFF,
  SAFETY_BAIL_ON,
  START_BELLY,
  START_CHEER,
} from "../config.ts";
import type {
  CrewMember,
  FaceId,
  GameState,
  JobAssignment,
  JobId,
  PhaseId,
  RunState,
  SimEvent,
  SpeciesId,
  TraitId,
  Walker,
} from "../contracts.ts";
import { chooseJob, collectJobSlots, idleAssignment } from "./jobs.ts";
import type { JobContext, JobSlot } from "./jobs.ts";
import {
  cellDistance,
  computeNavField,
  createNavField,
  createWalker,
  getNavGrid,
  isWalking,
  nearestFreeCell,
  nearestSafeCell,
  popWalkerTo,
  sendWalker,
  stepWalker,
  stopWalker,
  walkerOrigin,
} from "./nav.ts";
import type { NavGrid } from "./nav.ts";
import { patchPart } from "./raft.ts";
import { walkerWorld } from "./frames.ts";

export const TRAIT_TEXT: Readonly<
  Record<TraitId, { readonly name: string; readonly effect: string }>
> = {
  humsConstantly: { name: "Hums Constantly", effect: "Others +2 Cheer a leg, itself -1" },
  collectsSpoons: { name: "Collects Spoons", effect: "Sometimes finds 2 scrap on a dig" },
  terriblyPolite: { name: "Terribly Polite", effect: "Bows first. First blow does double" },
  thinksItsCaptain: { name: "Thinks It's Captain", effect: "Works faster when you are not near" },
  superstitious: { name: "Superstitious", effect: "+5 Cheer on odd legs, -3 on even" },
  turnipFriend: { name: "Best Friends With a Turnip", effect: "Never loses Cheer" },
};

const STAGGER_SEC = 0.083;
const EAT_SEC = 2;
const SONG_SEC = 4;
const SONG_SELF = 6;
const SONG_OTHERS = 2;
const SONG_REACH = 3;
const PUMP_FACTOR = 2;
const PATCH_TICK_SEC = 0.5;
const EMPTY_BELLY_SEC = 10;
const EMPTY_BELLY_SPEED = 0.6;
const HAPPY_SPEED = 1.1;
const GLUM_SPEED = 0.8;
const BOSSY_SPEED = 1.1;
const BOSSY_CELLS = 4;
const SOGGY_CHEER = -8;
const UNMET_WORTH = 40;
/** Long enough that the minimum hold time no longer applies. Finite, because runs are saved. */
const LONG_HELD = 999;

export function createCrewMember(
  id: number,
  name: string,
  species: SpeciesId,
  trait: TraitId,
  cell: number,
): CrewMember {
  return {
    id,
    name,
    species,
    trait,
    belly: START_BELLY,
    cheer: START_CHEER,
    grit: CREW_GRIT,
    soggySec: 0,
    dizzySec: 0,
    attackSec: 0,
    thinkSec: 0,
    workSec: 0,
    bowed: false,
    walker: createWalker(cell),
    assignment: idleAssignment(),
  };
}

export function workSpeed(member: CrewMember, job: JobId, captainCell: number): number {
  let speed = APTITUDE[member.species] === job ? APTITUDE_BONUS : 1;
  if (member.cheer > CHEER_HAPPY) {
    speed *= HAPPY_SPEED;
  } else if (member.cheer < CHEER_GLUM) {
    speed *= GLUM_SPEED;
  }
  if (member.belly <= 0) {
    speed *= EMPTY_BELLY_SPEED;
  }
  if (
    member.trait === "thinksItsCaptain" &&
    cellDistance(member.walker.cell, captainCell) > BOSSY_CELLS
  ) {
    speed *= BOSSY_SPEED;
  }
  return speed;
}

export function changeCheer(
  member: CrewMember,
  amount: number,
  cause: string,
  out: SimEvent[],
): void {
  if (amount < 0 && member.trait === "turnipFriend") {
    return;
  }
  const before = member.cheer;
  member.cheer = Math.min(100, Math.max(0, before + amount));
  if (member.cheer !== before) {
    out.push({ type: "cheerChanged", crewId: member.id, amount, cause });
  }
}

export function crewFace(member: CrewMember): FaceId {
  if (member.dizzySec > 0 || member.soggySec > 0) {
    return "dizzy";
  }
  if (member.belly < HUNGRY_FACE_BELOW) {
    return "hungry";
  }
  return member.cheer < CHEER_GLUM ? "glum" : "fine";
}

/** On the raft and able to work. */
export function isFit(member: CrewMember): boolean {
  return member.soggySec <= 0 && member.dizzySec <= 0;
}

/** Settled at the place its job is done from. */
export function isAtWork(member: CrewMember): boolean {
  return (
    isFit(member) && member.assignment.cell === member.walker.cell && !isWalking(member.walker)
  );
}

export function isRaftPhase(phase: PhaseId): boolean {
  return phase === "sailing" || phase === "fight" || phase === "finale";
}

function takeJob(member: CrewMember, next: JobAssignment, out: SimEvent[]): void {
  if (next.slotKey !== member.assignment.slotKey) {
    member.workSec = 0;
    out.push({ type: "jobChanged", crewId: member.id, job: next.job });
  }
  member.assignment = next;
}

function dropJob(member: CrewMember, out: SimEvent[]): void {
  if (member.assignment.job !== "idle") {
    takeJob(member, idleAssignment(), out);
  }
  stopWalker(member.walker);
}

const splashPoint = { x: 0, y: 0 };

/** Over the side. Back in `CREW_SOGGY_SEC`, damp and cross. */
export function soakCrew(state: GameState, member: CrewMember, out: SimEvent[]): void {
  if (member.soggySec > 0) {
    return;
  }
  walkerWorld(state, member.walker, splashPoint);
  member.soggySec = CREW_SOGGY_SEC;
  member.dizzySec = 0;
  state.run.tally.timesSoggy += 1;
  dropJob(member, out);
  out.push({ type: "wentSoggy", crewId: member.id, x: splashPoint.x, y: splashPoint.y });
  changeCheer(member, SOGGY_CHEER, "wet socks", out);
}

/** Knocks a member silly for a moment. */
export function dazeCrew(member: CrewMember, seconds: number, out: SimEvent[]): void {
  if (member.soggySec <= 0) {
    member.dizzySec = Math.max(member.dizzySec, seconds);
    dropJob(member, out);
  }
}

/** A new whistle is obeyed at once, one member after another. */
export function wakeCrew(crew: readonly CrewMember[]): void {
  let delay = 0;
  for (const member of crew) {
    member.thinkSec = delay;
    member.assignment.heldSec = LONG_HELD;
    delay += STAGGER_SEC;
  }
}

const taken = new Set<number>();

/** Fresh start for a leg, fight or finale: dry, steady, spread out and with nothing assigned. */
export function readyCrew(state: GameState): void {
  const nav = getNavGrid(state.run.raft);
  taken.clear();
  taken.add(walkerOrigin(state.captain.walker));
  state.run.crew.forEach((member, index) => {
    member.soggySec = 0;
    member.dizzySec = 0;
    member.attackSec = 0;
    member.workSec = 0;
    member.grit = CREW_GRIT;
    member.bowed = false;
    member.thinkSec = index * STAGGER_SEC;
    member.assignment = idleAssignment();
    const cell = walkerOrigin(member.walker);
    const facing = member.walker.facing;
    member.walker = createWalker(
      canRest(nav, cell) && !taken.has(cell) ? cell : nearestFreeCell(nav, cell, taken),
    );
    taken.add(member.walker.cell);
    member.walker.facing = facing;
    member.walker.navVersion = nav.version;
  });
}

const field = createNavField();
const slots: JobSlot[] = [];
const claimed = new Set<string>();

function jobContext(state: GameState, nav: NavGrid): JobContext {
  const { captain } = state;
  return {
    run: state.run,
    phase: state.phase,
    nav,
    duel: state.duel,
    captainPartId: captain.stationPartId >= 0 ? captain.stationPartId : captain.workPartId,
    captainHurt: captain.grit < 50 && captain.soggySec <= 0,
  };
}

function claimOthers(crew: readonly CrewMember[], except: CrewMember | null): void {
  claimed.clear();
  for (const other of crew) {
    if (other !== except && other.assignment.job !== "idle") {
      claimed.add(other.assignment.slotKey);
    }
  }
}

function canRest(nav: NavGrid, cell: number): boolean {
  return nav.reachable[cell] === 1 && nav.stand[cell] === 1;
}

/** Where a walker will end up if nothing changes. */
function destination(walker: Walker): number {
  return walker.path[walker.path.length - 1] ?? walkerOrigin(walker);
}

/** Nothing to do: stand somewhere nobody else is, so that everybody can be seen. */
function rest(run: RunState, member: CrewMember, nav: NavGrid): void {
  taken.clear();
  for (const other of run.crew) {
    if (other !== member && other.soggySec <= 0) {
      taken.add(destination(other.walker));
    }
  }
  const spot = destination(member.walker);
  if (!canRest(nav, spot) || taken.has(spot)) {
    sendWalker(member.walker, nav, field, nearestFreeCell(nav, spot, taken));
  }
}

function headForWork(member: CrewMember, nav: NavGrid): void {
  const { walker, assignment } = member;
  if (assignment.cell < 0) {
    stopWalker(walker);
    return;
  }
  if (destination(walker) !== assignment.cell) {
    sendWalker(walker, nav, field, assignment.cell);
  }
}

function think(state: GameState, nav: NavGrid, member: CrewMember, out: SimEvent[]): void {
  const { run } = state;
  const wasIdle = member.assignment.job === "idle";
  computeNavField(nav, walkerOrigin(member.walker), field);
  if (!(member.assignment.reason.code === "waterSafety" && run.water > SAFETY_BAIL_OFF)) {
    collectJobSlots(jobContext(state, nav), slots);
    claimOthers(run.crew, member);
    takeJob(member, chooseJob(member, slots, claimed, field, run.whistle), out);
  }
  if (member.assignment.job !== "idle") {
    headForWork(member, nav);
    return;
  }
  if (!wasIdle) {
    stopWalker(member.walker);
  }
  rest(run, member, nav);
}

/** With the water this high somebody always bails, whatever was whistled. */
function enforceSafety(state: GameState, nav: NavGrid, out: SimEvent[]): void {
  const { run } = state;
  if (run.water < SAFETY_BAIL_ON) {
    return;
  }
  for (const member of run.crew) {
    if (member.assignment.job === "bail") {
      return;
    }
  }
  if (!run.crew.some(isFit)) {
    return;
  }
  collectJobSlots(jobContext(state, nav), slots);
  let volunteer: CrewMember | null = null;
  let station: JobSlot | null = null;
  let shortest = Infinity;
  for (const member of run.crew) {
    if (!isFit(member)) {
      continue;
    }
    computeNavField(nav, walkerOrigin(member.walker), field);
    for (const slot of slots) {
      const distance = slot.job === "bail" ? (field.cost[slot.cell] ?? Infinity) : Infinity;
      if (distance < shortest) {
        shortest = distance;
        volunteer = member;
        station = slot;
      }
    }
  }
  if (volunteer && station) {
    const { slotKey, partId, cell, urgency } = station;
    const reason = { code: "waterSafety", value: Math.round(run.water) } as const;
    takeJob(
      volunteer,
      { job: "bail", slotKey, partId, cell, score: urgency, reason, heldSec: 0 },
      out,
    );
    computeNavField(nav, walkerOrigin(volunteer.walker), field);
    headForWork(volunteer, nav);
  }
}

/** Flags important work nobody has got to, so the HUD can say "no paws free". */
function watchUnmet(state: GameState, nav: NavGrid): void {
  const { run } = state;
  collectJobSlots(jobContext(state, nav), slots);
  claimOthers(run.crew, null);
  let unmet: JobId | null = null;
  let worst = UNMET_WORTH;
  for (const slot of slots) {
    const worth = slot.base + slot.urgency;
    if (worth >= worst && slot.cell >= 0 && !claimed.has(slot.slotKey)) {
      worst = worth;
      unmet = slot.job;
    }
  }
  const spare = run.crew.some((member) => isFit(member) && member.assignment.job === "idle");
  if (unmet === null || spare) {
    state.unmetSec = 0;
    state.unmetJob = null;
    return;
  }
  state.unmetSec += JOB_THINK_SEC;
  if (state.unmetSec >= JOB_UNMET_SEC) {
    state.unmetJob = unmet;
  }
}

/** True once every `every` seconds of a running clock. */
export function clockTicked(clockSec: number, dtSec: number, every: number): boolean {
  return Math.floor(clockSec / every) > Math.floor((clockSec - dtSec) / every);
}

function sing(state: GameState, singer: CrewMember, out: SimEvent[]): void {
  changeCheer(singer, SONG_SELF, "a good sing-song", out);
  for (const other of state.run.crew) {
    if (
      other !== singer &&
      other.soggySec <= 0 &&
      cellDistance(other.walker.cell, singer.walker.cell) <= SONG_REACH
    ) {
      changeCheer(other, SONG_OTHERS, `${singer.name} singing`, out);
    }
  }
}

function finishTask(member: CrewMember): void {
  member.workSec = 0;
  member.assignment.heldSec = LONG_HELD;
  member.thinkSec = 0;
}

function work(state: GameState, member: CrewMember, dtSec: number, out: SimEvent[]): void {
  const { run, captain } = state;
  const { assignment } = member;
  member.workSec += dtSec;
  const speed = workSpeed(member, assignment.job, captain.walker.cell);
  switch (assignment.job) {
    case "patch":
      patchPart(run.raft, assignment.partId, PATCH_CREW * speed * dtSec, FREE_PATCH_CAP, out);
      if (clockTicked(member.workSec, dtSec, PATCH_TICK_SEC)) {
        out.push({ type: "patchTick", partId: assignment.partId, byCaptain: false });
      }
      return;
    case "bail": {
      const pump = assignment.partId >= 0 ? PUMP_FACTOR : 1;
      run.water = Math.max(0, run.water - BAIL_PER_SEC * speed * pump * dtSec);
      return;
    }
    case "eat":
      if (member.workSec >= EAT_SEC) {
        if (run.grub > 0) {
          run.grub -= 1;
          run.tally.mealsEaten += 1;
          const meal = assignment.partId >= 0 ? MEAL_GALLEY : MEAL_RAW;
          member.belly = Math.min(100, member.belly + meal);
          out.push({ type: "ate", crewId: member.id });
        }
        finishTask(member);
      }
      return;
    case "sing":
      if (member.workSec >= SONG_SEC) {
        sing(state, member, out);
        finishTask(member);
      }
      return;
    default:
  }
}

function fish(state: GameState, member: CrewMember, dtSec: number, out: SimEvent[]): void {
  if (state.run.grub > 0 && member.workSec <= 0) {
    return;
  }
  member.workSec += dtSec;
  if (member.workSec >= FISHING_SEC) {
    member.workSec = 0;
    state.run.grub += 1;
    out.push({ type: "gained", pips: 0, scrap: 0, grub: 1, cause: `${member.name} caught lunch` });
  }
}

function stepNeeds(state: GameState, dtSec: number, out: SimEvent[]): void {
  const { run } = state;
  const cheerFalls = clockTicked(run.elapsedSec, dtSec, EMPTY_BELLY_SEC);
  for (const member of run.crew) {
    member.belly = Math.max(0, member.belly - BELLY_PER_SEC * dtSec);
    if (cheerFalls && member.belly <= 0) {
      changeCheer(member, -1, "an empty belly", out);
    }
  }
}

function climbBackAboard(member: CrewMember, nav: NavGrid, out: SimEvent[]): void {
  member.soggySec = 0;
  member.grit = CREW_GRIT;
  member.thinkSec = POP_SEC;
  popWalkerTo(member.walker, nav, nearestSafeCell(nav, member.walker.cell), POP_SEC, out);
  out.push({ type: "fishedOut", crewId: member.id });
}

export function stepCrew(state: GameState, dtSec: number, out: SimEvent[]): void {
  stepNeeds(state, dtSec, out);
  if (!isRaftPhase(state.phase)) {
    return;
  }
  const { run } = state;
  const nav = getNavGrid(run.raft);
  enforceSafety(state, nav, out);
  for (const member of run.crew) {
    if (member.soggySec > 0) {
      member.soggySec -= dtSec;
      if (member.soggySec <= 0) {
        climbBackAboard(member, nav, out);
      }
      continue;
    }
    stepWalker(member.walker, nav, CREW_WALK, dtSec, out);
    if (member.dizzySec > 0) {
      member.dizzySec = Math.max(0, member.dizzySec - dtSec);
      continue;
    }
    member.assignment.heldSec += dtSec;
    member.thinkSec -= dtSec;
    if (member.thinkSec <= 0) {
      member.thinkSec += JOB_THINK_SEC;
      think(state, nav, member, out);
    }
    if (member.assignment.job === "idle") {
      if (!isWalking(member.walker)) {
        fish(state, member, dtSec, out);
      }
    } else if (isAtWork(member)) {
      work(state, member, dtSec, out);
    } else {
      member.workSec = 0;
    }
  }
  if (clockTicked(state.phaseSec, dtSec, JOB_THINK_SEC)) {
    watchUnmet(state, nav);
  }
}
