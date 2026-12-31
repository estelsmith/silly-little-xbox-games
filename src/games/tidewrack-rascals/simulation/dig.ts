/** A dig island: five suspicious mounds, two geese and a tide with an appointment. */
import { nextRandom } from "../../../shared/gameMath.ts";
import {
  DANGER_LOOT,
  DIG_BELL_SEC,
  DIG_BOOT_SCRAP,
  DIG_CARRY_SLOW,
  DIG_CHEST_GRUB,
  DIG_DAZE_SEC,
  DIG_GOOD_SPOTS,
  DIG_HELPED_SEC,
  DIG_HELPER_REACH,
  DIG_HOLD_SEC,
  DIG_MOORING_X,
  DIG_REACH,
  DIG_SEC,
  DIG_SPOTS,
  DIG_TILES,
  DIG_WORLD_W,
  FRUIT_EVERY_SEC,
  FRUIT_WARN_SEC,
  GOOSE_REACH,
  GOOSE_SIGHT,
  GOOSE_SPEED,
  GOOSE_STUN_SEC,
} from "../config.ts";
import { CELL } from "../contracts.ts";
import type {
  CaptainIntent,
  ChartNode,
  DigState,
  GameState,
  Goose,
  RunState,
  SimEvent,
} from "../contracts.ts";
import { startHop, stepHop } from "./brawl.ts";
import { regionSpec } from "./duel.ts";
import { randomBetween, randomInt, shuffle } from "./rng.ts";

const BEACH_Y = 600;
const HALF_TILE = 32;
const FLAT_TILES = 4;
const MAX_HEIGHT = 6;
const HELPERS = 2;
const SMOOTH_PX = 16;
const CLIMB_SLOW = 0.6;
const CAPTAIN_SPEED = 200;
const HELPER_SPEED = 215;
const HELPER_GAP = 46;
const SPOT_FIRST_X = 420;
const SPOT_ZONE = 300;
const SPOT_JITTER = 40;
const FRUIT_SLOTS = 3;
const FRUIT_DROP = 320;
const FRUIT_SPEED = 620;
const FRUIT_HIT = 34;
const PATROL_SPEED = 45;
const PATROL_REACH = 130;
const TOUCH = 30;
/** Past here the captain has clearly gone ashore. */
const INLAND_X = DIG_MOORING_X + 60;
const MOVE_DEADZONE = 0.2;

export function currentNode(run: RunState): ChartNode | null {
  return run.chart[run.columnIndex]?.nodes[run.chosenNode] ?? null;
}

function rollGround(rng: { value: number }): number[] {
  const ground: number[] = [];
  let height = 0;
  for (let tile = 0; tile < DIG_TILES; tile += 1) {
    if (tile >= FLAT_TILES) {
      height = Math.min(MAX_HEIGHT, Math.max(0, height + randomInt(rng, 5) - 2));
    }
    ground.push(height);
  }
  return ground;
}

export function createDig(run: RunState): DigState {
  const { rng } = run;
  const good = shuffle(
    rng,
    Array.from({ length: DIG_SPOTS }, (_, index) => index < DIG_GOOD_SPOTS),
  );
  const helpers = [...run.crew].sort((a, b) => b.cheer - a.cheer || a.id - b.id).slice(0, HELPERS);
  const geese = 1 + Math.max(1, Math.min(2, currentNode(run)?.danger ?? 1));
  return {
    remainingSec: DIG_SEC,
    ground: rollGround(rng),
    captainX: 140,
    captainVx: 0,
    hasLanded: false,
    helperIds: helpers.map((member) => member.id),
    helperX: helpers.map((_, index) => 140 - HELPER_GAP * (index + 1)),
    spots: good.map((isGood, index) => ({
      x: SPOT_FIRST_X + SPOT_ZONE * index + randomBetween(rng, -SPOT_JITTER, SPOT_JITTER),
      good: isGood,
      progress: 0,
      dug: false,
    })),
    carried: 0,
    banked: 0,
    dizzySec: 0,
    geese: Array.from({ length: geese }, (_, index) => ({
      x: gooseHome(index),
      facing: -1 as const,
      stunSec: 0,
      hasChest: false,
    })),
    fruit: Array.from({ length: FRUIT_SLOTS }, () => ({ x: 0, y: 0, warnSec: 0, active: false })),
    nextFruitSec: FRUIT_EVERY_SEC,
  };
}

function gooseHome(index: number): number {
  return 780 + 460 * index;
}

function tileHeight(dig: DigState, tile: number): number {
  return dig.ground[Math.min(DIG_TILES - 1, Math.max(0, tile))] ?? 0;
}

/** World y of the ground, eased across tile borders so nobody teleports up a step. */
export function digGroundY(dig: DigState, x: number): number {
  const tile = Math.floor(x / CELL);
  const inside = x - tile * CELL;
  let height = tileHeight(dig, tile);
  if (inside < SMOOTH_PX) {
    const share = 0.5 + inside / (2 * SMOOTH_PX);
    height = tileHeight(dig, tile - 1) * (1 - share) + height * share;
  } else if (inside > CELL - SMOOTH_PX) {
    const share = 0.5 + (CELL - inside) / (2 * SMOOTH_PX);
    height = tileHeight(dig, tile + 1) * (1 - share) + height * share;
  }
  return BEACH_Y - HALF_TILE * height;
}

export function nearestGoodSpot(dig: DigState): number {
  let best = -1;
  let bestDistance = Infinity;
  dig.spots.forEach((spot, index) => {
    const distance = Math.abs(spot.x - dig.captainX);
    if (spot.good && !spot.dug && distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

/** Undug mound within reach, or -1. */
export function spotInReach(dig: DigState): number {
  return dig.spots.findIndex((spot) => !spot.dug && Math.abs(spot.x - dig.captainX) <= DIG_REACH);
}

export function gooseInReach(dig: DigState): Goose | null {
  return (
    dig.geese.find(
      (goose) => goose.stunSec <= 0 && Math.abs(goose.x - dig.captainX) <= GOOSE_REACH,
    ) ?? null
  );
}

/** Coins, wood and dinner for one chest at this node. */
export function chestWorth(run: RunState): { pips: number; scrap: number; grub: number } {
  const region = regionSpec(run);
  const bonus = DANGER_LOOT[currentNode(run)?.danger ?? 1] ?? 1;
  return {
    pips: Math.round((region.digPips / 2) * bonus),
    scrap: Math.round((region.digScrap / 2) * bonus),
    grub: DIG_CHEST_GRUB,
  };
}

/** Moves `count` carried chests to safety and pays for them. */
export function bankChests(state: GameState, count: number, out: SimEvent[]): void {
  const { dig, run } = state;
  if (!dig || count <= 0) {
    return;
  }
  const worth = chestWorth(run);
  dig.carried = 0;
  dig.banked += count;
  run.tally.chestsBanked += count;
  run.pips += worth.pips * count;
  run.scrap += worth.scrap * count;
  run.grub += worth.grub * count;
  out.push({ type: "chestBanked", count });
  out.push({
    type: "gained",
    pips: worth.pips * count,
    scrap: worth.scrap * count,
    grub: worth.grub * count,
    cause: count === 1 ? "a buried chest" : `${String(count)} buried chests`,
  });
}

function stepCaptainWalk(dig: DigState, moveX: number, dtSec: number): void {
  const pushing = Math.abs(moveX) > MOVE_DEADZONE && dig.dizzySec <= 0;
  if (!pushing) {
    dig.captainVx = 0;
    return;
  }
  const dir = moveX > 0 ? 1 : -1;
  const tile = Math.floor(dig.captainX / CELL);
  const ahead = Math.floor((dig.captainX + dir * HALF_TILE) / CELL);
  const steep = ahead !== tile && tileHeight(dig, ahead) - tileHeight(dig, tile) >= 2;
  const load = Math.max(0.2, 1 - DIG_CARRY_SLOW * dig.carried);
  dig.captainVx =
    Math.max(-1, Math.min(1, moveX)) * CAPTAIN_SPEED * load * (steep ? CLIMB_SLOW : 1);
  dig.captainX = Math.min(DIG_WORLD_W - 30, Math.max(30, dig.captainX + dig.captainVx * dtSec));
}

function stepHelpers(dig: DigState, dtSec: number): void {
  for (let i = 0; i < dig.helperX.length; i += 1) {
    const x = dig.helperX[i] ?? 0;
    const lag = dig.captainX - x;
    const gap = HELPER_GAP * (i + 1);
    if (Math.abs(lag) > gap) {
      const step = Math.min(HELPER_SPEED * dtSec, Math.abs(lag) - gap);
      dig.helperX[i] = x + Math.sign(lag) * step;
    }
  }
}

function hasHelperNear(dig: DigState): boolean {
  return dig.helperX.some((x) => Math.abs(x - dig.captainX) <= DIG_HELPER_REACH);
}

function shoo(dig: DigState, goose: Goose): void {
  goose.stunSec = GOOSE_STUN_SEC;
  if (goose.hasChest) {
    goose.hasChest = false;
    dig.carried += 1;
  }
}

function labour(
  state: GameState,
  dig: DigState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  if (dig.dizzySec > 0) {
    return;
  }
  const goose = intent.workPressed ? gooseInReach(dig) : null;
  if (goose) {
    shoo(dig, goose);
    out.push({
      type: "blow",
      heavy: false,
      x: goose.x,
      y: digGroundY(dig, goose.x) - 20,
      knockedOut: false,
    });
    return;
  }
  const spot = intent.workHeld ? dig.spots[spotInReach(dig)] : undefined;
  if (!spot) {
    return;
  }
  dig.captainVx = 0;
  spot.progress += dtSec / (hasHelperNear(dig) ? DIG_HELPED_SEC : DIG_HOLD_SEC);
  if (spot.progress < 1) {
    return;
  }
  spot.progress = 1;
  spot.dug = true;
  out.push({ type: "chestDug", good: spot.good, x: spot.x });
  if (spot.good) {
    dig.carried += 1;
  } else {
    state.run.scrap += DIG_BOOT_SCRAP;
    out.push({ type: "gained", pips: 0, scrap: DIG_BOOT_SCRAP, grub: 0, cause: "an old boot" });
  }
}

function stepGoose(
  state: GameState,
  dig: DigState,
  goose: Goose,
  home: number,
  dtSec: number,
  out: SimEvent[],
): void {
  if (goose.stunSec > 0) {
    goose.stunSec = Math.max(0, goose.stunSec - dtSec);
    return;
  }
  const gap = dig.captainX - goose.x;
  if (goose.hasChest) {
    // Off towards the far end with it, but never quite as fast as an annoyed otter.
    goose.facing = 1;
    goose.x = Math.min(DIG_WORLD_W - 40, goose.x + GOOSE_SPEED * dtSec);
    return;
  }
  const tempted = dig.carried > 0 && Math.abs(gap) <= GOOSE_SIGHT && dig.captainX > DIG_MOORING_X;
  if (!tempted) {
    if (Math.abs(goose.x - home) > PATROL_REACH) {
      goose.facing = goose.x > home ? -1 : 1;
    }
    goose.x += goose.facing * PATROL_SPEED * dtSec;
    return;
  }
  goose.facing = gap >= 0 ? 1 : -1;
  goose.x += goose.facing * Math.min(GOOSE_SPEED * dtSec, Math.abs(gap));
  if (Math.abs(dig.captainX - goose.x) <= TOUCH && state.captain.hopSec <= 0) {
    goose.hasChest = true;
    dig.carried -= 1;
    out.push({ type: "chestStolen" });
  }
}

function stepFruit(state: GameState, dig: DigState, dtSec: number, out: SimEvent[]): void {
  dig.nextFruitSec -= dtSec;
  if (dig.nextFruitSec <= 0) {
    dig.nextFruitSec += FRUIT_EVERY_SEC;
    const slot = dig.captainX > DIG_MOORING_X ? dig.fruit.find((item) => !item.active) : undefined;
    if (slot) {
      slot.active = true;
      slot.warnSec = FRUIT_WARN_SEC;
      slot.x =
        dig.captainX + dig.captainVx * FRUIT_WARN_SEC + randomBetween(state.run.rng, -50, 50);
      slot.y = digGroundY(dig, slot.x) - FRUIT_DROP;
    }
  }
  for (const item of dig.fruit) {
    if (!item.active) {
      continue;
    }
    if (item.warnSec > 0) {
      item.warnSec = Math.max(0, item.warnSec - dtSec);
      continue;
    }
    item.y += FRUIT_SPEED * dtSec;
    if (item.y >= digGroundY(dig, item.x)) {
      item.active = false;
      const hit = Math.abs(item.x - dig.captainX) <= FRUIT_HIT && state.captain.hopSec <= 0;
      if (hit) {
        dig.dizzySec = DIG_DAZE_SEC;
      }
      out.push({ type: "blow", heavy: hit, x: item.x, y: item.y, knockedOut: false });
    }
  }
}

/** Back at the raft after a look around, so Use casts off. */
export function canCastOff(dig: DigState): boolean {
  return dig.hasLanded && dig.captainX <= DIG_MOORING_X;
}

/** Use only casts off from a standstill. On the move it is a hop, here as everywhere. */
function wantsCastOff(dig: DigState, intent: CaptainIntent): boolean {
  return intent.usePressed && canCastOff(dig) && Math.abs(intent.moveX) <= MOVE_DEADZONE;
}

/** Safe on the raft, or out of time. */
export function isDigOver(state: GameState, intent: CaptainIntent): boolean {
  const { dig } = state;
  return dig !== null && (dig.remainingSec <= 0 || wantsCastOff(dig, intent));
}

export function stepDig(
  state: GameState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  const { captain, dig } = state;
  if (!dig) {
    return;
  }
  const before = dig.remainingSec;
  dig.remainingSec = Math.max(0, before - dtSec);
  if (before > DIG_BELL_SEC && dig.remainingSec <= DIG_BELL_SEC) {
    out.push({ type: "tideBell" });
  }
  stepHop(captain, dtSec);
  dig.dizzySec = Math.max(0, dig.dizzySec - dtSec);
  const hops = intent.hopPressed || (intent.usePressed && !wantsCastOff(dig, intent));
  if (hops && captain.hopCooldownSec <= 0 && dig.dizzySec <= 0) {
    startHop(captain);
  }
  const digging = intent.workHeld && spotInReach(dig) >= 0;
  stepCaptainWalk(dig, digging ? 0 : intent.moveX, dtSec);
  dig.hasLanded ||= dig.captainX > INLAND_X;
  stepHelpers(dig, dtSec);
  labour(state, dig, intent, dtSec, out);
  dig.geese.forEach((goose, index) => {
    stepGoose(state, dig, goose, gooseHome(index), dtSec, out);
  });
  stepFruit(state, dig, dtSec, out);
  if (dig.carried > 0 && dig.captainX <= DIG_MOORING_X) {
    bankChests(state, dig.carried, out);
  }
}

/** What the player should be told the tide is worth: half of anything still carried. */
export function tideHaul(dig: DigState): number {
  return Math.floor(dig.carried / 2);
}

/** A small, tasteful chance for spoon collectors. */
export function findsSpoons(run: RunState): boolean {
  return nextRandom(run.rng) < 0.2;
}
