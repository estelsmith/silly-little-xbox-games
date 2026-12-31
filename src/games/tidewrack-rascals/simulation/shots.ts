/** Every shot in the air, for duels and the finale alike. */
import { nextRandom } from "../../../shared/gameMath.ts";
import {
  BASS_DAMAGE,
  BASS_RELOAD,
  BEAM_HALF_WIDTH,
  CAPTAIN_DAMAGE,
  CAPTAIN_RELOAD,
  CREW_ACCURACY,
  CREW_AT_GUNS,
  CREW_DAMAGE,
  CREW_RELOAD,
  DAZE_CHANCE,
  DAZE_SEC,
  ESCALATE_AFTER_SEC,
  ESCALATE_EVERY_SEC,
  ESCALATE_STEP,
  GRAVITY,
  GUN_BREAK_NERVE,
  GUST_ACCEL,
  JAM_SEC,
  LAUNCH_SPEED,
  PUFFIN_ACCURACY,
  RIVAL_ACCURACY,
  RIVAL_FLIGHT_SEC,
  RIVAL_FLOAT_BIAS,
  RIVAL_GUN_MEND_SEC,
  SHOT_SLOTS,
  TWIST_ACCURACY,
} from "../config.ts";
import type {
  CaptainIntent,
  CrewMember,
  DuelState,
  DuelTarget,
  GameState,
  PartKind,
  PlacedPart,
  RaftFrame,
  Shot,
  ShotKind,
  SimEvent,
} from "../contracts.ts";
import { clampAim, flightSeconds, gunMuzzle, solveLaunchDeg } from "./ballistics.ts";
import { partDistance } from "./boarding.ts";
import { dazeCrew, isAtWork, workSpeed } from "./crew.ts";
import { WATERLINE_Y, duelRaftFrame, partWorld } from "./frames.ts";
import { damagePart, findPart, isFloat, isGun, partWorks } from "./raft.ts";
import { randomBetween, randomInt } from "./rng.ts";

const DEG = Math.PI / 180;
const EDGE_X = 1400;
const MISS_MIN = 90;
const MISS_MAX = 150;
const RIVAL_X = 930;

export function createShotSlots(): Shot[] {
  return Array.from({ length: SHOT_SLOTS }, () => ({
    active: false,
    owner: "captain" as const,
    kind: "fruit" as const,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    ageSec: 0,
    flightSec: 0,
    landX: 0,
    landY: 0,
    willHit: false,
    targetId: -1,
    damage: 0,
  }));
}

/** A free slot, or the oldest shot when all are busy. */
function claimShot(shots: readonly Shot[]): Shot | null {
  let oldest: Shot | null = null;
  for (const shot of shots) {
    if (!shot.active) {
      return shot;
    }
    if (!oldest || shot.ageSec > oldest.ageSec) {
      oldest = shot;
    }
  }
  return oldest;
}

/** Seconds a crew member needs to reload; the captain is quicker. */
export function gunReloadSec(kind: PartKind): number {
  return kind === "doubleBass" ? BASS_RELOAD : CREW_RELOAD;
}

/** Long fights hurt more and more, for both sides. */
export function escalation(duel: DuelState): number {
  if (duel.isFinale || duel.elapsedSec <= ESCALATE_AFTER_SEC) {
    return 1;
  }
  const steps = Math.ceil((duel.elapsedSec - ESCALATE_AFTER_SEC) / ESCALATE_EVERY_SEC);
  return 1 + ESCALATE_STEP * steps;
}

function inBeam(duel: DuelState, x: number): boolean {
  return duel.beamX >= 0 && Math.abs(duel.beamX - x) < BEAM_HALF_WIDTH;
}

/** Change to a side's accuracy from the beam and the wind. */
function twist(duel: DuelState, targetX: number): number {
  return (inBeam(duel, targetX) ? TWIST_ACCURACY : 0) - (duel.gustSec > 0 ? TWIST_ACCURACY : 0);
}

const frame: RaftFrame = duelRaftFrame({ x: 0, y: 0, scale: 1, tiltRad: 0 });
const muzzle = { x: 0, y: 0 };
const spot = { x: 0, y: 0 };

/** World position a gun fires from during a duel or the finale. */
export function duelMuzzle(
  gun: PlacedPart,
  out: { x: number; y: number },
): {
  x: number;
  y: number;
} {
  return gunMuzzle(frame, gun, out);
}

function shoot(
  state: GameState,
  duel: DuelState,
  gun: PlacedPart,
  owner: "captain" | "crew",
  deg: number,
  out: SimEvent[],
): Shot | null {
  const shot = claimShot(duel.shots);
  if (!shot) {
    return null;
  }
  const heavy = gun.kind === "doubleBass";
  gunMuzzle(frame, gun, muzzle);
  const base = heavy ? BASS_DAMAGE : owner === "captain" ? CAPTAIN_DAMAGE : CREW_DAMAGE;
  shot.active = true;
  shot.owner = owner;
  shot.kind = heavy ? "bigFruit" : "fruit";
  shot.x = muzzle.x;
  shot.y = muzzle.y;
  shot.vx = LAUNCH_SPEED * Math.cos(deg * DEG);
  shot.vy = -LAUNCH_SPEED * Math.sin(deg * DEG);
  shot.ageSec = 0;
  shot.flightSec = 0;
  shot.landX = 0;
  shot.landY = 0;
  shot.willHit = false;
  shot.targetId = -1;
  shot.damage = base * escalation(duel);
  gun.reloadSec = gunReloadSec(gun.kind);
  state.run.tally.shotsFired += 1;
  out.push({ type: "shotFired", owner, heavy, x: muzzle.x, y: muzzle.y });
  return shot;
}

/** Index of a target for the crew: sometimes a gun, usually the hull; in the finale, anything. */
function crewTarget(state: GameState, duel: DuelState): number {
  const wantsGun = nextRandom(state.run.rng) < CREW_AT_GUNS;
  let candidates = 0;
  let chosen = -1;
  duel.targets.forEach((target, index) => {
    const wanted = duel.isFinale || (wantsGun ? target.kind === "gun" : target.kind === "hull");
    if (target.hp > 0 && wanted) {
      candidates += 1;
      if (randomInt(state.run.rng, candidates) === 0) {
        chosen = index;
      }
    }
  });
  return chosen >= 0 ? chosen : duel.targets.findIndex((target) => target.hp > 0);
}

function fireCrewGun(
  state: GameState,
  duel: DuelState,
  member: CrewMember,
  gun: PlacedPart,
  out: SimEvent[],
): void {
  const { rng } = state.run;
  const index = crewTarget(state, duel);
  const target = duel.targets[index];
  if (!target) {
    return;
  }
  const accuracy =
    CREW_ACCURACY + (member.species === "puffin" ? PUFFIN_ACCURACY : 0) + twist(duel, RIVAL_X);
  const willHit = nextRandom(rng) < accuracy;
  const side = nextRandom(rng) < 0.5 ? -1 : 1;
  const landX = target.x + (willHit ? 0 : side * randomBetween(rng, MISS_MIN, MISS_MAX));
  const landY = willHit ? target.y : WATERLINE_Y;
  gunMuzzle(frame, gun, muzzle);
  const dx = Math.max(1, landX - muzzle.x);
  const deg = clampAim(solveLaunchDeg(dx, muzzle.y - landY) ?? 45);
  const shot = shoot(state, duel, gun, "crew", deg, out);
  if (shot) {
    shot.flightSec = flightSeconds(dx, deg);
    shot.landX = landX;
    shot.landY = landY;
    shot.willHit = willHit;
    shot.targetId = index;
  }
}

/** Reloads and fires manned guns. Gun reload only runs down while somebody is on it. */
export function stepGuns(
  state: GameState,
  duel: DuelState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  const { captain, run } = state;
  for (const part of run.raft.parts) {
    if (part.jamSec > 0) {
      part.jamSec = Math.max(0, part.jamSec - dtSec);
    }
  }
  const station = captain.stationPartId >= 0 ? findPart(run.raft, captain.stationPartId) : null;
  if (station && partWorks(station) && captain.work === "station") {
    const rate = CREW_RELOAD / CAPTAIN_RELOAD;
    station.reloadSec = Math.max(0, station.reloadSec - dtSec * rate);
    const ready = station.jamSec <= 0 && station.reloadSec <= 0 && captain.walker.popSec <= 0;
    if (ready && (intent.fireHeld || intent.firePressed)) {
      shoot(state, duel, station, "captain", captain.aimDeg, out);
    }
  }
  for (const member of run.crew) {
    if (member.assignment.job !== "guns" || !isAtWork(member)) {
      continue;
    }
    const gun = findPart(run.raft, member.assignment.partId);
    if (!gun || !partWorks(gun) || gun.jamSec > 0 || gun === station) {
      continue;
    }
    const speed = workSpeed(member, "guns", captain.walker.cell);
    gun.reloadSec = Math.max(0, gun.reloadSec - dtSec * speed);
    if (gun.reloadSec <= 0) {
      fireCrewGun(state, duel, member, gun, out);
    }
  }
}

function pickPlayerPart(state: GameState, floatsOnly: boolean): PlacedPart | null {
  let seen = 0;
  let chosen: PlacedPart | null = null;
  for (const part of state.run.raft.parts) {
    if (!floatsOnly || isFloat(part.kind)) {
      seen += 1;
      if (randomInt(state.run.rng, seen) === 0) {
        chosen = part;
      }
    }
  }
  return chosen;
}

function pickPlayerGun(state: GameState): PlacedPart | null {
  let seen = 0;
  let chosen: PlacedPart | null = null;
  for (const part of state.run.raft.parts) {
    if (isGun(part.kind)) {
      seen += 1;
      if (randomInt(state.run.rng, seen) === 0) {
        chosen = part;
      }
    }
  }
  return chosen;
}

/** Lobs something at our raft from (x, y). The landing place is fixed when it is fired. */
export function fireRivalShot(
  state: GameState,
  duel: DuelState,
  x: number,
  y: number,
  kind: ShotKind,
  damage: number,
  out: SimEvent[],
): void {
  const { rng } = state.run;
  const paperwork = kind === "paperwork";
  const part = paperwork
    ? pickPlayerGun(state)
    : pickPlayerPart(state, nextRandom(rng) < RIVAL_FLOAT_BIAS);
  const shot = claimShot(duel.shots);
  if (!part || !shot) {
    return;
  }
  const willHit = nextRandom(rng) < RIVAL_ACCURACY + twist(duel, frame.x);
  partWorld(state, part, spot);
  const side = nextRandom(rng) < 0.5 ? -1 : 1;
  const landX = spot.x + (willHit ? 0 : side * randomBetween(rng, MISS_MIN, MISS_MAX));
  const landY = willHit ? spot.y : WATERLINE_Y;
  shot.active = true;
  shot.owner = "rival";
  shot.kind = kind;
  shot.x = x;
  shot.y = y;
  shot.vx = (landX - x) / RIVAL_FLIGHT_SEC;
  shot.vy = (landY - y) / RIVAL_FLIGHT_SEC - (GRAVITY * RIVAL_FLIGHT_SEC) / 2;
  shot.ageSec = 0;
  shot.flightSec = RIVAL_FLIGHT_SEC;
  shot.landX = landX;
  shot.landY = landY;
  shot.willHit = willHit;
  shot.targetId = part.id;
  shot.damage = damage * escalation(duel);
  out.push({ type: "shotFired", owner: "rival", heavy: kind === "barrel", x, y });
}

/** Applies a hit to the rival side. */
export function hitTarget(
  duel: DuelState,
  target: DuelTarget,
  damage: number,
  heavy: boolean,
  x: number,
  y: number,
  out: SimEvent[],
): void {
  if (target.kind !== "hull" && target.hp > 0) {
    target.hp = Math.max(0, target.hp - damage);
    if (target.kind === "gun" && target.hp <= 0) {
      duel.nerve -= GUN_BREAK_NERVE;
      target.reloadSec = RIVAL_GUN_MEND_SEC;
    }
  }
  if (!duel.isFinale) {
    duel.nerve = Math.max(0, duel.nerve - damage);
  }
  out.push({ type: "shotLanded", surface: "rival", heavy, damage, x, y });
}

function splash(shot: Shot, x: number, y: number, out: SimEvent[]): void {
  shot.active = false;
  const heavy = shot.kind === "bigFruit" || shot.kind === "barrel";
  out.push({ type: "shotLanded", surface: "water", heavy, damage: 0, x, y });
}

function contains(target: DuelTarget, x: number, y: number): boolean {
  return Math.abs(x - target.x) <= target.w / 2 && Math.abs(y - target.y) <= target.h / 2;
}

/** Guns stand in front of the hull, so test everything else first. */
function targetAt(duel: DuelState, x: number, y: number): DuelTarget | null {
  let hull: DuelTarget | null = null;
  for (const target of duel.targets) {
    if (contains(target, x, y)) {
      if (target.kind === "hull") {
        hull = target;
      } else if (target.hp > 0) {
        return target;
      }
    }
  }
  return hull;
}

function landCrewShot(duel: DuelState, shot: Shot, out: SimEvent[]): void {
  const target = duel.targets[shot.targetId];
  if (!shot.willHit || !target) {
    splash(shot, shot.landX, shot.landY, out);
    return;
  }
  shot.active = false;
  const heavy = shot.kind === "bigFruit";
  hitTarget(duel, target, shot.damage, heavy, shot.landX, shot.landY, out);
}

function dazeNearby(state: GameState, part: PlacedPart, out: SimEvent[]): void {
  for (const member of state.run.crew) {
    if (
      member.soggySec <= 0 &&
      partDistance(part, member.walker.cell) <= 1 &&
      nextRandom(state.run.rng) < DAZE_CHANCE
    ) {
      dazeCrew(member, DAZE_SEC, out);
    }
  }
}

function landRivalShot(state: GameState, shot: Shot, out: SimEvent[]): void {
  const { raft } = state.run;
  const part = shot.willHit ? findPart(raft, shot.targetId) : null;
  if (!part) {
    splash(shot, shot.landX, WATERLINE_Y, out);
    return;
  }
  shot.active = false;
  const { landX: x, landY: y, damage } = shot;
  const surface = part.kind === "pianoLid" ? "piano" : "wood";
  out.push({ type: "shotLanded", surface, heavy: shot.kind === "barrel", damage, x, y });
  dazeNearby(state, part, out);
  if (shot.kind === "paperwork" && isGun(part.kind)) {
    part.jamSec = JAM_SEC;
    out.push({ type: "gunJammed", partId: part.id });
  }
  if (!state.godMode) {
    const wasHoled = part.holed;
    damagePart(raft, part.id, damage, out);
    if (part.holed && !wasHoled) {
      state.run.tally.floatsHoled += 1;
    }
  }
}

export function stepShots(state: GameState, duel: DuelState, dtSec: number, out: SimEvent[]): void {
  for (const shot of duel.shots) {
    if (!shot.active) {
      continue;
    }
    shot.ageSec += dtSec;
    if (shot.owner === "captain" && duel.gustSec > 0) {
      shot.vx += GUST_ACCEL * duel.gustDir * dtSec;
    }
    shot.x += shot.vx * dtSec;
    shot.y += shot.vy * dtSec + (GRAVITY * dtSec * dtSec) / 2;
    shot.vy += GRAVITY * dtSec;
    if (shot.owner === "captain") {
      const target = targetAt(duel, shot.x, shot.y);
      if (target) {
        shot.active = false;
        hitTarget(duel, target, shot.damage, shot.kind === "bigFruit", shot.x, shot.y, out);
      } else if (shot.y > WATERLINE_Y || shot.x > EDGE_X) {
        splash(shot, shot.x, WATERLINE_Y, out);
      }
    } else if (shot.ageSec >= shot.flightSec) {
      if (shot.owner === "crew") {
        landCrewShot(duel, shot, out);
      } else {
        landRivalShot(state, shot, out);
      }
    }
  }
}

export function countShots(duel: DuelState): number {
  let count = 0;
  for (const shot of duel.shots) {
    count += shot.active ? 1 : 0;
  }
  return count;
}
