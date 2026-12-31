/** A gun duel with one rival raft, including its twists. */
import { nextRandom } from "../../../shared/gameMath.ts";
import {
  BOARDER_SLOTS,
  DANGER_DAMAGE,
  DANGER_NERVE,
  DIFFICULTY,
  DIM_EVERY_SEC,
  DIM_SEC,
  FIRST_DIM_SEC,
  FIRST_GUST_SEC,
  GRAPNEL_BELOW,
  GUST_EVERY_SEC,
  GUST_SEC,
  GUST_WARN_SEC,
  PAPERWORK_CHANCE,
  PAPERWORK_DAMAGE,
  REGIONS,
  RETREAT_AFTER_SEC,
  RIVAL_GUN_HP,
  RIVAL_RELOAD,
  RIVAL_RELOAD_JITTER,
  STOAT_DAMAGE,
  STOAT_FIRST_WAVE_SEC,
  STOAT_WAVE_SEC,
  STOAT_WAVE_SIZE,
  WEARY_AFTER_SEC,
  WEARY_NERVE_PER_SEC,
} from "../config.ts";
import type { RegionSpec } from "../config.ts";
import type {
  CaptainIntent,
  ChartNode,
  DuelState,
  DuelTarget,
  GameState,
  RivalId,
  RunState,
  SimEvent,
} from "../contracts.ts";
import { countBoarders, createBoarderSlots, spawnBoarders, stepBoarders } from "./boarding.ts";
import { partWorks } from "./raft.ts";
import { randomBetween } from "./rng.ts";
import { createShotSlots, fireRivalShot, stepGuns, stepShots } from "./shots.ts";

export { flightSeconds, gunMuzzle, solveLaunchDeg } from "./ballistics.ts";
export { duelRaftFrame } from "./frames.ts";

const HULL_X = 930;
const BEAM_CENTRE = 640;
const BEAM_SWING = 620;
const BEAM_RATE = 0.45;

/** 0..2, for the region the current column is in. The finale counts as the last. */
export function regionIndex(run: RunState): number {
  return Math.min(REGIONS.length - 1, Math.floor(run.columnIndex / 3));
}

export function regionSpec(run: RunState): RegionSpec {
  return REGIONS[regionIndex(run)] ?? REGIONS[0];
}

/** Everything a duel and the finale have in common. */
export function createDuelState(
  rival: RivalId,
  danger: number,
  nerve: number,
  targets: DuelTarget[],
  throwers: number,
): DuelState {
  return {
    rival,
    danger,
    isFinale: throwers > 0,
    elapsedSec: 0,
    nerve,
    nerveMax: nerve,
    targets,
    shots: createShotSlots(),
    boarders: createBoarderSlots(),
    nextBoarderId: 1,
    nextWaveSec: STOAT_FIRST_WAVE_SEC,
    boardersKnockedOut: 0,
    dimSec: 0,
    nextDimSec: FIRST_DIM_SEC,
    beamX: -1,
    gustWarnSec: 0,
    gustSec: 0,
    gustDir: 1,
    nextGustSec: FIRST_GUST_SEC,
    retreatHoldSec: 0,
    brawlUsed: false,
    grapnelAnnounced: false,
    throwerSec: Array.from({ length: throwers }, (_, index) => RIVAL_RELOAD * (0.5 + index / 2)),
    stageSec: 0,
  };
}

export function createDuel(run: RunState, node: ChartNode): DuelState {
  const region = regionSpec(run);
  const rival = node.rival ?? region.rivals[0] ?? "gulls";
  const guns = Math.max(1, region.rivalGuns - (rival === "stoats" ? 1 : 0));
  const targets: DuelTarget[] = [
    { kind: "hull", x: HULL_X, y: 480, w: 330, h: 150, hp: 1, maxHp: 1, reloadSec: 0 },
  ];
  for (let i = 0; i < guns; i += 1) {
    targets.push({
      kind: "gun",
      x: 830 + 90 * i,
      y: 385,
      w: 56,
      h: 56,
      hp: RIVAL_GUN_HP,
      maxHp: RIVAL_GUN_HP,
      reloadSec: (RIVAL_RELOAD * (i + 1)) / guns,
    });
  }
  const nerve = Math.round(region.nerve * (DANGER_NERVE[node.danger] ?? 1));
  return createDuelState(rival, node.danger, nerve, targets, 0);
}

function rivalDamage(state: GameState, duel: DuelState): number {
  return (
    regionSpec(state.run).rivalDamage *
    (DANGER_DAMAGE[duel.danger] ?? 1) *
    DIFFICULTY[state.run.difficulty].damage *
    (duel.rival === "stoats" ? STOAT_DAMAGE : 1)
  );
}

function stepRivalGuns(state: GameState, duel: DuelState, dtSec: number, out: SimEvent[]): void {
  const { rng } = state.run;
  for (const target of duel.targets) {
    if (target.kind !== "gun") {
      continue;
    }
    target.reloadSec -= dtSec;
    if (target.reloadSec > 0) {
      continue;
    }
    if (target.hp <= 0) {
      target.hp = target.maxHp;
      target.reloadSec = RIVAL_RELOAD;
      continue;
    }
    target.reloadSec = RIVAL_RELOAD + randomBetween(rng, -RIVAL_RELOAD_JITTER, RIVAL_RELOAD_JITTER);
    const paperwork = duel.rival === "gulls" && nextRandom(rng) < PAPERWORK_CHANCE;
    const damage = paperwork ? PAPERWORK_DAMAGE : rivalDamage(state, duel);
    fireRivalShot(
      state,
      duel,
      target.x - target.w / 2,
      target.y - 10,
      paperwork ? "paperwork" : "fruit",
      damage,
      out,
    );
  }
}

function hasWorkingLamp(state: GameState): boolean {
  return state.run.raft.parts.some((part) => part.kind === "lamp" && partWorks(part));
}

function stepTwists(state: GameState, duel: DuelState, dtSec: number, out: SimEvent[]): void {
  const region = regionSpec(state.run).id;
  if (region === "lights") {
    duel.beamX = BEAM_CENTRE + BEAM_SWING * Math.sin(BEAM_RATE * duel.elapsedSec);
  }
  if (region === "steps") {
    stepGusts(state, duel, dtSec, out);
  }
  duel.dimSec = Math.max(0, duel.dimSec - dtSec);
  if (duel.rival === "hushmoths") {
    duel.nextDimSec -= dtSec;
    if (duel.nextDimSec <= 0) {
      duel.nextDimSec += DIM_EVERY_SEC;
      if (!hasWorkingLamp(state)) {
        duel.dimSec = DIM_SEC;
        out.push({ type: "dimmed", seconds: DIM_SEC });
      }
    }
  }
}

function stepGusts(state: GameState, duel: DuelState, dtSec: number, out: SimEvent[]): void {
  if (duel.gustSec > 0) {
    duel.gustSec = Math.max(0, duel.gustSec - dtSec);
  }
  if (duel.gustWarnSec > 0) {
    duel.gustWarnSec -= dtSec;
    if (duel.gustWarnSec <= 0) {
      duel.gustWarnSec = 0;
      duel.gustSec = GUST_SEC;
      out.push({ type: "gust", dir: duel.gustDir });
    }
  }
  duel.nextGustSec -= dtSec;
  if (duel.nextGustSec <= 0) {
    duel.nextGustSec += GUST_EVERY_SEC;
    duel.gustWarnSec = GUST_WARN_SEC;
    duel.gustDir = nextRandom(state.run.rng) < 0.5 ? -1 : 1;
    out.push({ type: "gustWarning", dir: duel.gustDir });
  }
}

function stepWaves(state: GameState, duel: DuelState, dtSec: number, out: SimEvent[]): void {
  if (duel.rival !== "stoats") {
    return;
  }
  duel.nextWaveSec -= dtSec;
  if (duel.nextWaveSec <= 0) {
    duel.nextWaveSec += STOAT_WAVE_SEC;
    spawnBoarders(state, Math.min(STOAT_WAVE_SIZE, BOARDER_SLOTS - countBoarders(duel)), out);
  }
}

/** The rival is shaky enough to board, and we have not tried it yet. */
export function canGrapnel(state: GameState): boolean {
  const { duel, captain } = state;
  return (
    state.phase === "fight" &&
    duel !== null &&
    !duel.brawlUsed &&
    captain.soggySec <= 0 &&
    duel.nerve > 0 &&
    duel.nerve < duel.nerveMax * GRAPNEL_BELOW
  );
}

export function stepDuel(
  state: GameState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  const { duel } = state;
  if (!duel || duel.nerve <= 0) {
    return;
  }
  duel.elapsedSec += dtSec;
  stepTwists(state, duel, dtSec, out);
  stepGuns(state, duel, intent, dtSec, out);
  stepRivalGuns(state, duel, dtSec, out);
  stepShots(state, duel, dtSec, out);
  stepWaves(state, duel, dtSec, out);
  stepBoarders(state, dtSec, out);
  if (duel.elapsedSec > WEARY_AFTER_SEC) {
    duel.nerve = Math.max(0, duel.nerve - WEARY_NERVE_PER_SEC * dtSec);
  }
  if (!duel.grapnelAnnounced && canGrapnel(state)) {
    duel.grapnelAnnounced = true;
    out.push({ type: "grapnelReady" });
  }
  duel.retreatHoldSec =
    intent.backHeld && duel.elapsedSec >= RETREAT_AFTER_SEC ? duel.retreatHoldSec + dtSec : 0;
  if (duel.nerve <= 0) {
    out.push({ type: "surrendered", rival: duel.rival });
  }
}
