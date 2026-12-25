/** Leaks. Bailing lives with whoever is doing it. */
import {
  BATHTUB_LEAK_FACTOR,
  HOLED_WATER_PER_SEC,
  LEAKY_BELOW,
  LEAKY_WATER_PER_SEC,
  LOW_MARGIN,
  LOW_MARGIN_FACTOR,
  PARTS,
} from "../config.ts";
import type { GameState, RaftState, SimEvent } from "../contracts.ts";
import { escalation } from "./shots.ts";

export function leakPerSec(raft: RaftState): number {
  let leak = 0;
  let buoyancy = 0;
  let weight = 0;
  for (const part of raft.parts) {
    const spec = PARTS[part.kind];
    buoyancy += spec.buoyancy;
    weight += spec.weight;
    if (spec.partClass !== "float") {
      continue;
    }
    const rate = part.holed
      ? HOLED_WATER_PER_SEC
      : part.hp < spec.hp * LEAKY_BELOW
        ? LEAKY_WATER_PER_SEC
        : 0;
    leak += rate * (part.kind === "bathtub" ? BATHTUB_LEAK_FACTOR : 1);
  }
  return buoyancy - weight < buoyancy * LOW_MARGIN ? leak * LOW_MARGIN_FACTOR : leak;
}

export function countHoles(raft: RaftState): number {
  let holes = 0;
  for (const part of raft.parts) {
    holes += part.holed ? 1 : 0;
  }
  return holes;
}

/** Raises the water. `out` is unused today but keeps every step function alike. */
export function stepWater(state: GameState, dtSec: number, _out: SimEvent[]): void {
  if (state.godMode) {
    return;
  }
  const { duel, run } = state;
  // Long fights strain the holes as well as the guns.
  const strain = duel ? escalation(duel) : 1;
  run.water = Math.min(100, Math.max(0, run.water + leakPerSec(run.raft) * strain * dtSec));
}
