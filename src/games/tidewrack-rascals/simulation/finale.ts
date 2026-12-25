/** Dame Hester Quillfeather and The Long Spoon, in three stages that remember their progress. */
import {
  BOARDER_SLOTS,
  DIFFICULTY,
  FINALE_DAMAGE,
  PIN_HP,
  PULL_FILL_WATER,
  PULL_METER_SEC,
  RIVAL_RELOAD,
  STILT_HP,
  WREN_HOLD_SEC,
  WREN_KO_GOAL,
  WREN_WAVE_SEC,
  WREN_WAVE_SIZE,
} from "../config.ts";
import type {
  CaptainIntent,
  DuelState,
  DuelTarget,
  GameState,
  RunState,
  SimEvent,
} from "../contracts.ts";
import { countBoarders, spawnBoarders, stepBoarders } from "./boarding.ts";
import { createDuelState } from "./duel.ts";
import { fireRivalShot, stepGuns, stepShots } from "./shots.ts";

const STAGE_STILTS = 0;
const STAGE_TIDYING = 1;
const STAGE_PULL = 2;
const LAST_STAGE = STAGE_PULL;
const HESTER_X = 1000;
const HESTER_Y = 250;
const STILTS: readonly (readonly [number, number])[] = [
  [860, 470],
  [960, 470],
  [1060, 470],
];
const PINS: readonly (readonly [number, number])[] = [
  [820, 420],
  [900, 340],
  [980, 420],
  [1060, 340],
];

/** Full hit points for a stage's targets. */
export function finaleTargetHp(stage: number): number[] {
  if (stage === STAGE_STILTS) {
    return STILTS.map(() => STILT_HP);
  }
  return stage === STAGE_PULL ? PINS.map(() => PIN_HP) : [];
}

function stageTargets(run: RunState): DuelTarget[] {
  const stilts = run.finaleStage === STAGE_STILTS;
  const places = stilts ? STILTS : run.finaleStage === STAGE_PULL ? PINS : [];
  const maxHp = stilts ? STILT_HP : PIN_HP;
  return places.map(([x, y], index) => ({
    kind: stilts ? "stilt" : "winchPin",
    x,
    y,
    w: stilts ? 44 : 40,
    h: stilts ? 150 : 40,
    hp: Math.min(maxHp, run.finaleTargetHp[index] ?? maxHp),
    maxHp,
    reloadSec: 0,
  }));
}

export function createFinale(run: RunState): DuelState {
  const duel = createDuelState("wrens", 3, 1, stageTargets(run), 2);
  duel.nextWaveSec = 1;
  return duel;
}

/** Jumps to a stage with fresh targets. Also used by the debug panel. */
export function setFinaleStage(state: GameState, stage: number, out: SimEvent[]): boolean {
  const { duel, run } = state;
  if (!duel?.isFinale || stage < 0 || stage > LAST_STAGE || !Number.isInteger(stage)) {
    return false;
  }
  run.finaleStage = stage;
  run.finaleTargetHp = finaleTargetHp(stage);
  duel.targets.length = 0;
  duel.targets.push(...stageTargets(run));
  duel.stageSec = 0;
  duel.nextWaveSec = 1;
  duel.boardersKnockedOut = 0;
  for (const shot of duel.shots) {
    shot.active = false;
  }
  if (stage !== STAGE_TIDYING) {
    for (const boarder of duel.boarders) {
      boarder.active = false;
    }
  }
  out.push({ type: "finaleStage", stage });
  return true;
}

function stepThrowers(
  state: GameState,
  duel: DuelState,
  throwers: number,
  dtSec: number,
  out: SimEvent[],
): void {
  const damage = FINALE_DAMAGE * DIFFICULTY[state.run.difficulty].damage;
  for (let i = 0; i < throwers; i += 1) {
    const left = (duel.throwerSec[i] ?? RIVAL_RELOAD) - dtSec;
    duel.throwerSec[i] = left > 0 ? left : RIVAL_RELOAD;
    if (left <= 0) {
      fireRivalShot(state, duel, HESTER_X, HESTER_Y, "barrel", damage, out);
    }
  }
}

function targetsLeft(duel: DuelState): number {
  let left = 0;
  for (const target of duel.targets) {
    left += target.hp > 0 ? 1 : 0;
  }
  return left;
}

function rememberTargets(run: RunState, duel: DuelState): void {
  duel.targets.forEach((target, index) => {
    run.finaleTargetHp[index] = target.hp;
  });
}

export function isFinaleWon(state: GameState): boolean {
  return (
    state.duel !== null && state.run.finaleStage === STAGE_PULL && targetsLeft(state.duel) === 0
  );
}

function stepTidying(state: GameState, duel: DuelState, dtSec: number, out: SimEvent[]): void {
  duel.nextWaveSec -= dtSec;
  if (duel.nextWaveSec <= 0) {
    duel.nextWaveSec += WREN_WAVE_SEC;
    spawnBoarders(state, Math.min(WREN_WAVE_SIZE, BOARDER_SLOTS - countBoarders(duel)), out);
  }
  if (duel.stageSec >= WREN_HOLD_SEC || duel.boardersKnockedOut >= WREN_KO_GOAL) {
    setFinaleStage(state, STAGE_PULL, out);
  }
}

function stepPull(state: GameState, duel: DuelState, out: SimEvent[]): void {
  if (duel.stageSec >= PULL_METER_SEC) {
    duel.stageSec = 0;
    if (!state.godMode) {
      state.run.water = Math.min(100, state.run.water + PULL_FILL_WATER);
    }
    out.push({ type: "pullFilled" });
  }
}

export function stepFinale(
  state: GameState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  const { duel, run } = state;
  if (!duel) {
    return;
  }
  duel.elapsedSec += dtSec;
  duel.stageSec += dtSec;
  const stage = run.finaleStage;
  if (stage !== STAGE_TIDYING) {
    stepGuns(state, duel, intent, dtSec, out);
    stepThrowers(state, duel, stage === STAGE_STILTS ? 2 : 1, dtSec, out);
  }
  stepShots(state, duel, dtSec, out);
  rememberTargets(run, duel);
  stepBoarders(state, dtSec, out);
  if (stage === STAGE_STILTS && targetsLeft(duel) === 0) {
    setFinaleStage(state, STAGE_TIDYING, out);
  } else if (stage === STAGE_TIDYING) {
    stepTidying(state, duel, dtSec, out);
  } else if (stage === STAGE_PULL) {
    stepPull(state, duel, out);
  }
}
