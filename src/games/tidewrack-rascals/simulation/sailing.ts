/** A sailing leg: the clock, drifting junk and the boat-hook. */
import { nextRandom } from "../../../shared/gameMath.ts";
import {
  APTITUDE,
  APTITUDE_BONUS,
  FLOTSAM_EVERY_SEC,
  FLOTSAM_FIRST_SEC,
  FLOTSAM_GIVES,
  FLOTSAM_SLOTS,
  FLOTSAM_SPEED,
  HOOK_BACK_SEC,
  HOOK_OUT_SEC,
  HOOK_RANGE,
  LEG_SEC,
  SAIL_LEG_FACTOR,
} from "../config.ts";
import { VIEW_W } from "../contracts.ts";
import type {
  CaptainIntent,
  Flotsam,
  FlotsamKind,
  GameState,
  RunState,
  SailingState,
  SimEvent,
} from "../contracts.ts";
import { isAtWork } from "./crew.ts";
import { WATERLINE_Y, walkerWorld } from "./frames.ts";
import { pickOne } from "./rng.ts";

const SPAWN_X = VIEW_W + 60;
const GONE_X = -60;
const FLOTSAM_KINDS: readonly [FlotsamKind, ...FlotsamKind[]] = [
  "crate",
  "plank",
  "plank",
  "fruit",
];
const FLOTSAM_NAMES: Readonly<Record<FlotsamKind, string>> = {
  crate: "a soggy crate",
  plank: "a good plank",
  fruit: "windfall fruit",
};
const CAPTAIN_REACH_UP = 40;

export function createSailing(_run: RunState): SailingState {
  return {
    totalSec: LEG_SEC,
    remainingSec: LEG_SEC,
    nextFlotsamSec: FLOTSAM_FIRST_SEC,
    flotsam: Array.from({ length: FLOTSAM_SLOTS }, () => ({
      active: false,
      kind: "crate" as const,
      x: 0,
      y: 0,
      hooked: false,
    })),
  };
}

/** Manned sails, counting an otter's as half as much again. */
function sailPower(state: GameState): number {
  let power = 0;
  for (const member of state.run.crew) {
    if (member.assignment.job === "sails" && isAtWork(member)) {
      power += APTITUDE[member.species] === "sails" ? APTITUDE_BONUS : 1;
    }
  }
  return power;
}

function stepFlotsam(state: GameState, sailing: SailingState, dtSec: number): void {
  const { rng } = state.run;
  sailing.nextFlotsamSec -= dtSec;
  if (sailing.nextFlotsamSec <= 0) {
    sailing.nextFlotsamSec += FLOTSAM_EVERY_SEC;
    const slot = sailing.flotsam.find((item) => !item.active);
    if (slot) {
      slot.active = true;
      slot.kind = pickOne(rng, FLOTSAM_KINDS);
      slot.x = SPAWN_X;
      slot.y = WATERLINE_Y + nextRandom(rng) * 14;
      slot.hooked = false;
    }
  }
  for (const item of sailing.flotsam) {
    if (item.active && !item.hooked) {
      item.x -= FLOTSAM_SPEED * dtSec;
      item.active = item.x > GONE_X;
    }
  }
}

const hand = { x: 0, y: 0 };

/** Index of the nearest floating thing within hook range of the captain, or -1. */
export function hookTarget(state: GameState): number {
  const { sailing } = state;
  if (!sailing) {
    return -1;
  }
  walkerWorld(state, state.captain.walker, hand);
  let best = -1;
  let bestDistance = HOOK_RANGE;
  sailing.flotsam.forEach((item, index) => {
    const distance = Math.hypot(item.x - hand.x, item.y - hand.y);
    if (item.active && !item.hooked && distance <= bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

function landCatch(state: GameState, item: Flotsam, out: SimEvent[]): void {
  item.active = false;
  item.hooked = false;
  const { scrap, grub } = FLOTSAM_GIVES[item.kind];
  state.run.scrap += scrap;
  state.run.grub += grub;
  out.push({ type: "gained", pips: 0, scrap, grub, cause: FLOTSAM_NAMES[item.kind] });
}

function stepHook(
  state: GameState,
  sailing: SailingState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  const { captain } = state;
  const { hook } = captain;
  if (!hook.active) {
    if (!intent.firePressed || captain.soggySec > 0) {
      return;
    }
    hook.active = true;
    hook.returning = false;
    hook.t = 0;
    hook.flotsamIndex = hookTarget(state);
    walkerWorld(state, captain.walker, hand);
    out.push({ type: "hookThrown", x: hand.x, y: hand.y - CAPTAIN_REACH_UP });
    const target = sailing.flotsam[hook.flotsamIndex];
    if (target) {
      target.hooked = true;
      captain.walker.facing = target.x >= hand.x ? 1 : -1;
    }
    return;
  }
  const item = sailing.flotsam[hook.flotsamIndex];
  if (!hook.returning) {
    hook.t += dtSec / HOOK_OUT_SEC;
    if (hook.t >= 1) {
      hook.t = 1;
      hook.returning = true;
      if (item) {
        out.push({ type: "hookCaught", x: item.x, y: item.y });
      } else {
        walkerWorld(state, captain.walker, hand);
        out.push({ type: "hookMissed", x: hand.x + captain.walker.facing * 120, y: WATERLINE_Y });
      }
    }
    return;
  }
  const before = hook.t;
  hook.t = Math.max(0, hook.t - dtSec / HOOK_BACK_SEC);
  if (item) {
    // Close the same share of the remaining distance that the line just shortened by.
    walkerWorld(state, captain.walker, hand);
    const pull = before > 0 ? 1 - hook.t / before : 1;
    item.x += (hand.x - item.x) * pull;
    item.y += (hand.y - CAPTAIN_REACH_UP - item.y) * pull;
  }
  if (hook.t <= 0) {
    hook.active = false;
    hook.returning = false;
    hook.flotsamIndex = -1;
    if (item) {
      landCatch(state, item, out);
    }
  }
}

export function stepSailing(
  state: GameState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  const { sailing } = state;
  if (!sailing) {
    return;
  }
  const speed = 1 / Math.pow(SAIL_LEG_FACTOR, sailPower(state));
  sailing.remainingSec = Math.max(0, sailing.remainingSec - dtSec * speed);
  stepFlotsam(state, sailing, dtSec);
  stepHook(state, sailing, intent, dtSec, out);
}
