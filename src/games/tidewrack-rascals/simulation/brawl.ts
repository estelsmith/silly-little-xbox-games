/** A flat scuffle on the rival's deck. Splashing people is the polite way to win. */
import {
  APTITUDE,
  BRAWL_CAPTAIN_SPEED,
  BRAWL_CREW_MAX,
  BRAWL_CREW_SPEED,
  BRAWL_DECK_Y,
  BRAWL_FOE_BLOW,
  BRAWL_FOE_HP,
  BRAWL_FOE_SPEED,
  BRAWL_LEFT,
  BRAWL_REACH,
  BRAWL_RIGHT,
  BRAWL_SEC,
  BRAWL_STAND_OFF,
  BRAWL_WINDUP_SEC,
  CREW_BLOW_SEC,
  HEAVY_CHARGE_SEC,
  HEAVY_DAMAGE,
  HEAVY_TARGETS,
  HOP_COOLDOWN_SEC,
  HOP_GRAVITY,
  HOP_SAFE_SEC,
  HOP_SPEED,
  KNOCKBACK_DECAY,
  KNOCKBACK_HEAVY,
  KNOCKBACK_HEDGEHOG,
  KNOCKBACK_TAP,
  RIVAL_BLOW_SEC,
  RIVAL_HP,
  SWING_DAMAGE,
  SWING_SEC,
} from "../config.ts";
import type {
  BrawlState,
  CaptainIntent,
  CaptainState,
  CrewMember,
  Fighter,
  FighterSide,
  GameState,
  SimEvent,
} from "../contracts.ts";
import { crewBlow } from "./boarding.ts";
import { regionIndex } from "./duel.ts";
import { workSpeed } from "./crew.ts";

const CAPTAIN_X = 380;
const CREW_GAP = 40;
const FOE_X = 760;
const FOE_GAP = 60;
const MOVE_DEADZONE = 0.2;

function createFighter(side: FighterSide, x: number, hp: number): Fighter {
  return {
    side,
    isCaptain: false,
    crewId: -1,
    species: null,
    rival: null,
    x,
    vx: 0,
    lift: 0,
    vLift: 0,
    hp,
    facing: side === "ours" ? 1 : -1,
    attackSec: BRAWL_WINDUP_SEC,
    stunSec: 0,
    out: false,
    splashed: false,
  };
}

function isBasher(member: CrewMember): number {
  return APTITUDE[member.species] === "bash" ? 1 : 0;
}

/** Bashers first, then whoever has the most grit left. */
function boardingParty(crew: readonly CrewMember[]): CrewMember[] {
  return crew
    .filter((member) => member.soggySec <= 0)
    .sort((a, b) => isBasher(b) - isBasher(a) || b.grit - a.grit || a.id - b.id)
    .slice(0, BRAWL_CREW_MAX);
}

export function createBrawl(state: GameState): BrawlState {
  const { captain, duel, run } = state;
  const rival = duel?.rival ?? "stoats";
  const fighters: Fighter[] = [
    { ...createFighter("ours", CAPTAIN_X, captain.grit), isCaptain: true, species: "otter" },
  ];
  boardingParty(run.crew).forEach((member, index) => {
    fighters.push({
      ...createFighter("ours", CAPTAIN_X - CREW_GAP * (index + 1), member.grit),
      crewId: member.id,
      species: member.species,
    });
  });
  const foes = 2 + (duel?.danger ?? 1);
  const hp = RIVAL_HP[rival] * (BRAWL_FOE_HP[regionIndex(run)] ?? 1);
  for (let i = 0; i < foes; i += 1) {
    fighters.push({
      ...createFighter("theirs", Math.min(FOE_X + FOE_GAP * i, BRAWL_RIGHT - 20), hp),
      rival,
    });
  }
  return { remainingSec: BRAWL_SEC, fighters, chargeSec: 0 };
}

export function countStanding(brawl: BrawlState, side: FighterSide): number {
  let count = 0;
  for (const fighter of brawl.fighters) {
    count += fighter.side === side && !fighter.out ? 1 : 0;
  }
  return count;
}

/** Null while the scuffle is still going. */
export function brawlOutcome(brawl: BrawlState): "won" | "lost" | null {
  const theirs = countStanding(brawl, "theirs");
  if (theirs === 0) {
    return "won";
  }
  if (brawl.fighters.some((fighter) => fighter.isCaptain && fighter.out)) {
    return "lost";
  }
  if (brawl.remainingSec > 0) {
    return null;
  }
  return countStanding(brawl, "ours") > theirs ? "won" : "lost";
}

function strike(
  target: Fighter,
  fromX: number,
  damage: number,
  knockback: number,
  heavy: boolean,
  out: SimEvent[],
): void {
  target.hp -= damage;
  const away = target.x >= fromX ? 1 : -1;
  if (target.species !== "crab") {
    target.vx = away * knockback;
  }
  if (heavy) {
    target.stunSec = Math.max(target.stunSec, 0.4);
  }
  const knockedOut = target.hp <= 0;
  target.out = knockedOut;
  out.push({
    type: "blow",
    heavy,
    x: target.x,
    y: BRAWL_DECK_Y - 28 - target.lift,
    knockedOut,
  });
}

function nearestFoe(brawl: BrawlState, fighter: Fighter): Fighter | null {
  let best: Fighter | null = null;
  let bestDistance = Infinity;
  for (const other of brawl.fighters) {
    if (other.side === fighter.side || other.out) {
      continue;
    }
    const distance = Math.abs(other.x - fighter.x);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = other;
    }
  }
  return best;
}

/** Nearest standing foe within the ladle's reach that this swing has not hit yet. */
function swingTarget(brawl: BrawlState, captain: Fighter, hit: Fighter | null): Fighter | null {
  let nearest: Fighter | null = null;
  let nearestDistance = Infinity;
  for (const other of brawl.fighters) {
    const ahead = (other.x - captain.x) * captain.facing;
    if (
      other.side === "theirs" &&
      !other.out &&
      other !== hit &&
      ahead >= -BRAWL_REACH / 3 &&
      ahead <= BRAWL_REACH &&
      Math.abs(ahead) < nearestDistance
    ) {
      nearestDistance = Math.abs(ahead);
      nearest = other;
    }
  }
  return nearest;
}

/** The ladle: one target for a tap, a couple for a wind-up. */
function swing(brawl: BrawlState, captain: Fighter, heavy: boolean, out: SimEvent[]): void {
  captain.attackSec = SWING_SEC;
  let hit: Fighter | null = null;
  for (let i = 0; i < (heavy ? HEAVY_TARGETS : 1); i += 1) {
    hit = swingTarget(brawl, captain, hit);
    if (!hit) {
      return;
    }
    if (heavy) {
      strike(hit, captain.x, HEAVY_DAMAGE, KNOCKBACK_HEAVY, true, out);
    } else {
      strike(hit, captain.x, SWING_DAMAGE, KNOCKBACK_TAP, false, out);
    }
  }
}

function stepCaptainFighter(
  state: GameState,
  brawl: BrawlState,
  fighter: Fighter,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  const { captain } = state;
  fighter.attackSec = Math.max(0, fighter.attackSec - dtSec);
  if (fighter.stunSec > 0) {
    brawl.chargeSec = 0;
    return;
  }
  if (Math.abs(intent.moveX) > MOVE_DEADZONE) {
    fighter.facing = intent.moveX > 0 ? 1 : -1;
    fighter.x += Math.max(-1, Math.min(1, intent.moveX)) * BRAWL_CAPTAIN_SPEED * dtSec;
  }
  if ((intent.hopPressed || intent.usePressed) && captain.hopCooldownSec <= 0) {
    startHop(captain);
    fighter.vLift = HOP_SPEED;
  }
  if (intent.workHeld || intent.workPressed) {
    brawl.chargeSec += dtSec;
  }
  const released = brawl.chargeSec > 0 && !intent.workHeld;
  const wound = brawl.chargeSec >= HEAVY_CHARGE_SEC;
  if ((released || wound) && fighter.attackSec <= 0) {
    swing(brawl, fighter, wound, out);
    brawl.chargeSec = 0;
  }
  captain.swingChargeSec = brawl.chargeSec;
}

export function startHop(captain: CaptainState): void {
  captain.hopSec = HOP_SAFE_SEC;
  captain.hopCooldownSec = HOP_COOLDOWN_SEC;
}

export function stepHop(captain: CaptainState, dtSec: number): void {
  captain.hopSec = Math.max(0, captain.hopSec - dtSec);
  captain.hopCooldownSec = Math.max(0, captain.hopCooldownSec - dtSec);
}

function memberFor(state: GameState, fighter: Fighter): CrewMember | null {
  return state.run.crew.find((member) => member.id === fighter.crewId) ?? null;
}

/** Walk up, wind up, strike. The same for both sides. */
function stepBrain(
  state: GameState,
  brawl: BrawlState,
  fighter: Fighter,
  dtSec: number,
  out: SimEvent[],
): void {
  const foe = fighter.stunSec > 0 ? null : nearestFoe(brawl, fighter);
  if (!foe) {
    return;
  }
  const gap = foe.x - fighter.x;
  fighter.facing = gap >= 0 ? 1 : -1;
  if (Math.abs(gap) > BRAWL_STAND_OFF) {
    const speed = fighter.side === "ours" ? BRAWL_CREW_SPEED : BRAWL_FOE_SPEED;
    fighter.x += fighter.facing * Math.min(speed * dtSec, Math.abs(gap) - BRAWL_STAND_OFF);
  }
  if (Math.abs(gap) > BRAWL_REACH) {
    // Nobody in reach: the next blow needs its full wind-up again.
    fighter.attackSec = Math.max(BRAWL_WINDUP_SEC, fighter.attackSec - dtSec);
    return;
  }
  fighter.attackSec -= dtSec;
  if (fighter.attackSec > 0) {
    return;
  }
  if (fighter.side === "theirs") {
    fighter.attackSec = RIVAL_BLOW_SEC;
    if (foe.isCaptain && state.captain.hopSec > 0) {
      return;
    }
    strike(foe, fighter.x, BRAWL_FOE_BLOW, KNOCKBACK_TAP, false, out);
    return;
  }
  const member = memberFor(state, fighter);
  const speed = member ? workSpeed(member, "bash", member.walker.cell) : 1;
  fighter.attackSec = CREW_BLOW_SEC / speed;
  const push = fighter.species === "hedgehog" ? KNOCKBACK_HEDGEHOG : KNOCKBACK_TAP;
  strike(foe, fighter.x, member ? crewBlow(member) : SWING_DAMAGE, push, false, out);
}

function stepBody(fighter: Fighter, dtSec: number, out: SimEvent[]): void {
  fighter.stunSec = Math.max(0, fighter.stunSec - dtSec);
  fighter.x += fighter.vx * dtSec;
  const slow = KNOCKBACK_DECAY * dtSec;
  fighter.vx = Math.abs(fighter.vx) <= slow ? 0 : fighter.vx - Math.sign(fighter.vx) * slow;
  if (fighter.vLift !== 0 || fighter.lift > 0) {
    fighter.lift += fighter.vLift * dtSec;
    fighter.vLift -= HOP_GRAVITY * dtSec;
    if (fighter.lift <= 0) {
      fighter.lift = 0;
      fighter.vLift = 0;
    }
  }
  if (fighter.isCaptain && Math.abs(fighter.vx) < 1) {
    // Only a shove can send the captain over: walking stops at the rail.
    fighter.x = Math.min(BRAWL_RIGHT - 8, Math.max(BRAWL_LEFT + 8, fighter.x));
  }
  if (fighter.x < BRAWL_LEFT || fighter.x > BRAWL_RIGHT) {
    fighter.out = true;
    fighter.splashed = true;
    out.push({ type: "splash", x: fighter.x, y: BRAWL_DECK_Y + 60 });
  }
}

export function stepBrawl(
  state: GameState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  const { brawl } = state;
  if (!brawl) {
    return;
  }
  brawl.remainingSec = Math.max(0, brawl.remainingSec - dtSec);
  stepHop(state.captain, dtSec);
  for (const fighter of brawl.fighters) {
    if (fighter.out) {
      continue;
    }
    if (fighter.isCaptain) {
      stepCaptainFighter(state, brawl, fighter, intent, dtSec, out);
    } else {
      stepBrain(state, brawl, fighter, dtSec, out);
    }
    stepBody(fighter, dtSec, out);
  }
}
