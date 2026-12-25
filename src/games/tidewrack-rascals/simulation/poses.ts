/** Fixed showcase states for screenshots, tests and visual review. Every one can be stepped. */
import { STEP_SEC } from "../contracts.ts";
import type {
  CaptainIntent,
  ChartNode,
  GameState,
  PartKind,
  RivalId,
  SimEvent,
} from "../contracts.ts";
import { spawnBoarders } from "./boarding.ts";
import { createBrawl } from "./brawl.ts";
import { createCrewMember } from "./crew.ts";
import { setFinaleStage } from "./finale.ts";
import { getNavGrid, navCell } from "./nav.ts";
import { damagePart, isGun, placePart } from "./raft.ts";
import { fireRivalShot } from "./shots.ts";
import { applyCommand, createGameState, endRun, skipLeg, stepGame } from "./voyage.ts";

export type PoseId =
  | "title"
  | "chart"
  | "sailing"
  | "build"
  | "crewCards"
  | "fight"
  | "boarders"
  | "brawl"
  | "dig"
  | "oddity"
  | "harbour"
  | "finale1"
  | "finale2"
  | "finale3"
  | "won"
  | "lost";

const POSE_SEED = 11;

/** Parts a typical raft gains by each region, as [kind, col, row]. */
const TYPICAL_PARTS: readonly (readonly (readonly [PartKind, number, number])[])[] = [
  [],
  [
    ["barrel", 2, 0],
    ["barrel", 7, 0],
    ["doorDeck", 2, 1],
    ["doorDeck", 7, 1],
    ["lobber", 7, 2],
    ["wardrobe", 2, 2],
  ],
  [
    ["barrel", 1, 0],
    ["barrel", 8, 0],
    ["doorDeck", 1, 1],
    ["doorDeck", 8, 1],
    ["lobber", 8, 2],
    ["manglePump", 4, 2],
  ],
];
const TYPICAL_CREW = [
  ["Mossop", "toad", "humsConstantly"],
  ["Wanda Spoke", "hedgehog", "terriblyPolite"],
] as const;

/** Gives the current run the raft and crew most players have by `region`, 0..2. */
export function outfitForRegion(state: GameState, region: number): void {
  const { run } = state;
  for (const extras of TYPICAL_PARTS.slice(0, region + 1)) {
    for (const [kind, col, row] of extras) {
      placePart(run.raft, kind, col, row);
    }
  }
  const { anchor } = getNavGrid(run.raft);
  for (const [name, species, trait] of TYPICAL_CREW.slice(0, region)) {
    run.crew.push(createCrewMember(run.nextCrewId, name, species, trait, anchor));
    run.nextCrewId += 1;
  }
}

/** Sends the run straight to a one-node column of the wanted kind and skips the leg there. */
export function visitNode(
  state: GameState,
  column: number,
  node: Pick<ChartNode, "kind" | "danger" | "rival" | "oddity">,
  out: SimEvent[],
): void {
  const { run } = state;
  run.columnIndex = column;
  run.chart[column]?.nodes.splice(0, 3, { ...node, id: "visit", status: "ahead" });
  state.phase = "chart";
  applyCommand(state, { type: "chooseNode", index: 0 }, out);
  skipLeg(state, out);
}

const STILL: CaptainIntent = {
  moveX: 0,
  moveY: 0,
  aimDeg: null,
  usePressed: false,
  workHeld: false,
  workPressed: false,
  specialPressed: false,
  hopPressed: false,
  backHeld: false,
  fireHeld: false,
  firePressed: false,
};

function run(state: GameState, seconds: number, out: SimEvent[]): void {
  for (let i = 0; i < seconds / STEP_SEC; i += 1) {
    stepGame(state, STILL, STEP_SEC, out);
  }
}

function startVoyage(region: number, out: SimEvent[]): GameState {
  const state = createGameState(POSE_SEED, "blustery");
  applyCommand(state, { type: "newRun", seed: POSE_SEED, difficulty: "blustery" }, out);
  outfitForRegion(state, region);
  // Hints would cover the picture.
  state.run.hintsSeen = ["hook", "build", "patch", "station", "whistle", "grapnel", "dig"];
  return state;
}

function startFight(region: number, danger: number, rival: RivalId, out: SimEvent[]): GameState {
  const state = startVoyage(region, out);
  visitNode(state, region * 3, { kind: "fight", danger, rival, oddity: null }, out);
  return state;
}

function takeNearestGun(state: GameState): void {
  const gun = state.run.raft.parts.find((part) => isGun(part.kind) && part.jamSec <= 0);
  if (gun) {
    state.captain.stationPartId = gun.id;
    state.captain.walker.cell = navCell(gun.col, gun.row);
    state.captain.work = "station";
    state.captain.aimDeg = 34;
  }
}

function fightPose(out: SimEvent[]): GameState {
  const state = startFight(1, 2, "hushmoths", out);
  takeNearestGun(state);
  run(state, 3, out);
  const { raft } = state.run;
  for (const part of raft.parts) {
    part.hp = Math.max(part.hp, 1);
    part.holed = false;
  }
  const float = raft.parts.find((part) => part.kind === "barrel" && part.col === 5);
  const gun = raft.parts.filter((part) => isGun(part.kind))[1];
  if (float) {
    damagePart(raft, float.id, 999, out);
  }
  if (gun) {
    gun.jamSec = 5;
  }
  state.run.water = 34;
  if (state.duel) {
    state.duel.nerve = state.duel.nerveMax * 0.62;
    fireRivalShot(state, state.duel, 802, 375, "fruit", 14, out);
    const shot = state.duel.shots.find((item) => item.active && item.ageSec === 0);
    if (shot) {
      // Three quarters of the way over, so its landing marker shows.
      while (shot.ageSec < shot.flightSec * 0.7) {
        run(state, STEP_SEC, out);
      }
    }
  }
  return state;
}

function finalePose(stage: number, out: SimEvent[]): GameState {
  const state = startVoyage(2, out);
  visitNode(state, 9, { kind: "finale", danger: 3, rival: "wrens", oddity: null }, out);
  if (stage > 0) {
    setFinaleStage(state, stage, out);
  } else {
    takeNearestGun(state);
  }
  run(state, 4, out);
  if (stage === 2 && state.duel) {
    takeNearestGun(state);
    state.duel.stageSec = 48;
    const pin = state.duel.targets[1];
    if (pin) {
      pin.hp = 0;
    }
  }
  state.run.water = 22;
  return state;
}

const BUILDERS: Readonly<Record<PoseId, (out: SimEvent[]) => GameState>> = {
  title: () => createGameState(POSE_SEED, "blustery"),
  chart: (out) => {
    const state = startVoyage(1, out);
    state.run.columnIndex = 4;
    for (const column of state.run.chart.slice(0, 4)) {
      column.nodes.forEach((node, index) => {
        node.status = index === 0 ? "done" : "passed";
      });
    }
    applyCommand(state, { type: "castOff" }, out);
    return state;
  },
  sailing: (out) => {
    const state = startVoyage(1, out);
    placePart(state.run.raft, "bedsheetSail", 4, 2);
    state.phase = "chart";
    applyCommand(state, { type: "chooseNode", index: 0 }, out);
    run(state, 9, out);
    return state;
  },
  build: (out) => {
    const state = BUILDERS.sailing(out);
    applyCommand(state, { type: "openOverlay", overlay: "build" }, out);
    return state;
  },
  crewCards: (out) => {
    const state = BUILDERS.sailing(out);
    applyCommand(state, { type: "openOverlay", overlay: "crew" }, out);
    return state;
  },
  fight: fightPose,
  boarders: (out) => {
    const state = startFight(1, 2, "stoats", out);
    run(state, 1, out);
    spawnBoarders(state, 6, out);
    run(state, 1.2, out);
    return state;
  },
  brawl: (out) => {
    const state = startFight(1, 2, "stoats", out);
    state.phase = "brawl";
    state.brawl = createBrawl(state);
    run(state, 1.5, out);
    return state;
  },
  dig: (out) => {
    const state = startVoyage(1, out);
    visitNode(state, 3, { kind: "dig", danger: 2, rival: null, oddity: null }, out);
    const { dig } = state;
    if (dig) {
      // Everyone on the flat of a step rather than half way over its edge.
      dig.captainX = 928;
      dig.helperX.splice(0, 2, 880, 848);
      dig.carried = 2;
      dig.remainingSec = 31;
      for (const spot of dig.spots.slice(0, 2)) {
        spot.dug = true;
        spot.progress = 1;
      }
    }
    return state;
  },
  oddity: (out) => {
    const state = startVoyage(1, out);
    const node = { kind: "oddity", danger: 1, rival: null, oddity: "gooseToll" } as const;
    visitNode(state, 3, node, out);
    return state;
  },
  harbour: (out) => {
    const state = startVoyage(1, out);
    state.run.pips = 68;
    state.run.scrap = 47;
    visitNode(state, 5, { kind: "harbour", danger: 0, rival: null, oddity: null }, out);
    applyCommand(state, { type: "payCrew", full: true }, out);
    return state;
  },
  finale1: (out) => finalePose(0, out),
  finale2: (out) => finalePose(1, out),
  finale3: (out) => finalePose(2, out),
  won: (out) => {
    const state = finalePose(2, out);
    state.run.pips = 142;
    state.run.tally.encounters = 6;
    endRun(state, "won", out);
    return state;
  },
  lost: (out) => {
    const state = fightPose(out);
    state.run.pips = 37;
    state.run.tally.encounters = 2;
    state.run.corks = 0;
    state.run.water = 100;
    endRun(state, "lost", out);
    return state;
  },
};

export const POSE_IDS: readonly PoseId[] = Object.keys(BUILDERS) as PoseId[];

export function createPose(pose: PoseId): GameState {
  return BUILDERS[pose]([]);
}
