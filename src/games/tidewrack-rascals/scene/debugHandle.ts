/** What the debug panel and the browser tests may see and do. */
import type { GameDebugHandle } from "../../../shared/debug.ts";
import { DIFFICULTY, PART_ORDER, REGION_COLUMNS, WHISTLE_MULT } from "../config.ts";
import type {
  DeviceKind,
  DifficultyId,
  GameCommand,
  GameSettings,
  GameState,
  PartKind,
  Point,
  RunState,
  SimEvent,
  WhistleId,
} from "../contracts.ts";
import { countBoarders, spawnBoarders } from "../simulation/boarding.ts";
import { regionIndex } from "../simulation/duel.ts";
import { setFinaleStage } from "../simulation/finale.ts";
import { walkerWorld } from "../simulation/frames.ts";
import { formatJobReason } from "../simulation/jobs.ts";
import { POSE_IDS, type PoseId } from "../simulation/poses.ts";
import { checkPlacement, damagePart, placePart, validateParts } from "../simulation/raft.ts";
import { endRun, skipLeg, winEncounter } from "../simulation/voyage.ts";
import { countHoles } from "../simulation/water.ts";
import { sanitizeRun } from "../storage.ts";
import type { StallId } from "../ui/harbourScreen.ts";
import type { UiRoot } from "../ui/uiRoot.ts";
import type { WorldView } from "../world/worldView.ts";

export interface TidewrackDebugBridge {
  getGame(): GameState;
  isPaused(): boolean;
  isPanelPaused(): boolean;
  isSimFrozen(): boolean;
  setSimFrozen(frozen: boolean): void;
  setPaused(paused: boolean): void;
  setPanelPaused(paused: boolean): void;
  stepFrames(count: number): void;
  showPose(pose: PoseId): void;
  startGame(seed: number, difficulty?: DifficultyId): void;
  command(command: GameCommand): boolean;
  /** Changes the game by hand, then lets everyone hear and see what came of it. */
  change<T>(edit: (state: GameState, out: SimEvent[]) => T): T;
  getDevice(): DeviceKind;
  setDevice(device: DeviceKind | null): void;
  getSettings(): GameSettings;
  setSettings(settings: GameSettings): void;
  getWorld(): WorldView | null;
  getUi(): UiRoot | null;
}

const MOST = 9999;
const MAX_STEPS = 3600;
const STALLS: readonly StallId[] = ["pay", "hire", "junk", "larder", "cast"];

type Args = Readonly<Record<string, unknown>>;

function asArgs(value: unknown): Args | null {
  return typeof value === "object" && value !== null ? (value as Args) : null;
}

function isWhole(value: unknown, least: number, most: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= least && value <= most;
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}

function isPart(value: unknown): value is PartKind {
  return isOneOf(value, PART_ORDER);
}

function isWhistle(value: unknown): value is WhistleId {
  return isOneOf(value, Object.keys(WHISTLE_MULT) as WhistleId[]);
}

function isDifficulty(value: unknown): value is DifficultyId {
  return isOneOf(value, Object.keys(DIFFICULTY) as DifficultyId[]);
}

/** Rebuilds a command field by field, or null when it is not one. */
function parseCommand(value: unknown): GameCommand | null {
  const raw = asArgs(value);
  if (!raw) {
    return null;
  }
  const { type, seed, difficulty, run, index, option, whistle, overlay } = raw;
  const { kind, col, row, partId, full, amount, direction } = raw;
  switch (type) {
    case "leaveOddity":
    case "closeOverlay":
    case "undoBuild":
    case "repairAll":
    case "castOff":
    case "toTitle":
      return { type };
    case "newRun":
      return isWhole(seed, 0, 0xffff_ffff) && isDifficulty(difficulty)
        ? { type, seed, difficulty }
        : null;
    case "continueRun": {
      const safe = sanitizeRun(run);
      return safe && { type, run: safe };
    }
    case "chooseNode":
    case "hire":
      return isWhole(index, 0, 9) ? { type, index } : null;
    case "chooseOddity":
      return isWhole(option, 0, 9) ? { type, option } : null;
    case "whistle":
      return isWhistle(whistle) ? { type, whistle } : null;
    case "openOverlay":
      return overlay === "build" || overlay === "crew" ? { type, overlay } : null;
    case "place":
      return isPart(kind) && isWhole(col, 0, 99) && isWhole(row, 0, 99)
        ? { type, kind, col, row }
        : null;
    case "dismantle":
      return isWhole(partId, 0, MOST) ? { type, partId } : null;
    case "payCrew":
      return typeof full === "boolean" ? { type, full } : null;
    case "buyGrub":
      return isWhole(amount, 1, MOST) ? { type, amount } : null;
    case "trade":
      return direction === "pipsToScrap" || direction === "scrapToPips"
        ? { type, direction }
        : null;
    default:
      return null;
  }
}

/** The current settings with whatever valid parts `value` has, or null if it has none. */
function mergeSettings(now: GameSettings, value: unknown): GameSettings | null {
  const raw = asArgs(value);
  if (!raw) {
    return null;
  }
  const { music, sfx, shake, wobble, difficulty } = raw;
  const patch: Partial<GameSettings> = {
    ...(isWhole(music, 0, 10) && { music }),
    ...(isWhole(sfx, 0, 10) && { sfx }),
    ...(typeof shake === "boolean" && { shake }),
    ...(typeof wobble === "boolean" && { wobble }),
    ...(isDifficulty(difficulty) && { difficulty }),
  };
  return Object.keys(patch).length > 0 ? { ...now, ...patch } : null;
}

/** The same voyage, standing at the first column of a region. */
function runAtRegion(run: RunState, region: number): RunState {
  const moved = structuredClone(run);
  moved.columnIndex = (region - 1) * REGION_COLUMNS;
  moved.chosenNode = 0;
  moved.finaleStage = 0;
  moved.chart.forEach((column, at) => {
    column.nodes.forEach((node, index) => {
      node.status = at >= moved.columnIndex ? "ahead" : index === 0 ? "done" : "passed";
    });
  });
  return moved;
}

function captainPoint(state: GameState): Point {
  const { brawl, captain, dig } = state;
  const at = walkerWorld(state, captain.walker, { x: 0, y: 0 });
  if (dig) {
    at.x = dig.captainX;
  } else if (brawl) {
    at.x = brawl.fighters.find((fighter) => fighter.isCaptain)?.x ?? at.x;
  }
  return at;
}

function describe(bridge: TidewrackDebugBridge): Record<string, unknown> {
  const state = bridge.getGame();
  const { captain, dig, duel, phase, result, run, sailing } = state;
  const { x, y } = captainPoint(state);
  return {
    phase,
    overlay: state.overlay,
    region: regionIndex(run) + 1,
    columnIndex: run.columnIndex,
    nodeCount: run.chart[run.columnIndex]?.nodes.length ?? 0,
    isPaused: bridge.isPaused(),
    isGameOver: phase === "result",
    isSimFrozen: bridge.isSimFrozen(),
    isDebugPanelPaused: bridge.isPanelPaused(),
    isGodMode: state.godMode,
    outcome: result?.outcome ?? null,
    score: result?.score ?? null,
    water: run.water,
    corks: run.corks,
    pips: run.pips,
    scrap: run.scrap,
    grub: run.grub,
    whistle: run.whistle,
    crew: run.crew.map((member) => ({
      id: member.id,
      species: member.species,
      job: member.assignment.job,
      reason: formatJobReason(member.assignment.job, member.assignment.reason),
      belly: member.belly,
      cheer: member.cheer,
      soggy: member.soggySec > 0,
    })),
    partCount: run.raft.parts.length,
    holedCount: countHoles(run.raft),
    raftProblem: validateParts(run.raft.parts),
    captain: { cell: captain.walker.cell, x, y, station: captain.stationPartId },
    nerve: duel?.nerve ?? null,
    boarders: duel ? countBoarders(duel) : 0,
    finaleStage: run.finaleStage,
    digCarried: dig?.carried ?? 0,
    digBanked: dig?.banked ?? 0,
    legRemaining: sailing?.remainingSec ?? 0,
    hint: state.hint,
    device: bridge.getDevice(),
    focus: bridge.getUi()?.getFocus() ?? 0,
    counts: bridge.getWorld()?.getCounts() ?? {},
  };
}

export function createTidewrackDebugHandle(bridge: TidewrackDebugBridge): GameDebugHandle {
  const amount = (
    id: "pips" | "scrap" | "grub" | "corks" | "water",
    label: string,
    max: number,
  ): GameDebugHandle["controls"][number] => ({
    kind: "number",
    id,
    label,
    min: 0,
    max,
    get: () => Math.round(bridge.getGame().run[id]),
    set: (value) => {
      bridge.change(({ run }) => {
        run[id] = Math.round(value);
      });
    },
  });
  const finish = (outcome: "won" | "lost") => (): void => {
    bridge.setPaused(false);
    bridge.change((state, out) => {
      endRun(state, outcome, out);
    });
  };

  return {
    gameId: "tidewrack-rascals",
    title: "Tidewrack Rascals",
    controls: [
      {
        kind: "toggle",
        id: "freezeSim",
        label: "Freeze simulation",
        get: () => bridge.isSimFrozen(),
        set: (value) => {
          bridge.setSimFrozen(value);
        },
      },
      {
        kind: "action",
        id: "stepFrame",
        label: "Step one frame",
        run: () => {
          bridge.stepFrames(1);
        },
      },
      {
        kind: "action",
        id: "togglePause",
        label: "Pause or resume",
        run: () => {
          bridge.setPaused(!bridge.isPaused());
        },
      },
      {
        kind: "toggle",
        id: "godMode",
        label: "Unsinkable raft",
        get: () => bridge.getGame().godMode,
        set: (value) => {
          bridge.change((state) => {
            state.godMode = value;
          });
        },
      },
      {
        kind: "action",
        id: "resetRun",
        label: "Reset voyage (seed 1)",
        run: () => {
          bridge.startGame(1, "blustery");
        },
      },
      { kind: "action", id: "triggerGameOver", label: "Sink", run: finish("lost") },
      { kind: "action", id: "triggerVictory", label: "Win", run: finish("won") },
      {
        kind: "number",
        id: "region",
        label: "Go to region",
        min: 1,
        max: 3,
        step: 1,
        presets: [1, 2, 3],
        get: () => regionIndex(bridge.getGame().run) + 1,
        set: (value) => {
          const run = runAtRegion(bridge.getGame().run, Math.round(value));
          bridge.command({ type: "continueRun", run });
        },
      },
      amount("water", "Water", 100),
      amount("pips", "Pips", 999),
      amount("scrap", "Scrap", 999),
      amount("grub", "Grub", 999),
      amount("corks", "Lucky Corks", 9),
      {
        kind: "action",
        id: "winEncounter",
        label: "Win this encounter",
        run: () => {
          bridge.change(winEncounter);
        },
      },
      {
        kind: "action",
        id: "skipLeg",
        label: "Arrive now",
        run: () => {
          bridge.change(skipLeg);
        },
      },
    ],
    actions: {
      startGame: (seed) => {
        if (!isWhole(seed, 0, 0xffff_ffff)) {
          return false;
        }
        bridge.startGame(seed);
        return true;
      },
      showPose: (pose) => {
        if (!isOneOf(pose, POSE_IDS)) {
          return false;
        }
        bridge.showPose(pose);
        return true;
      },
      stepFrames: (count) => {
        if (!isWhole(count, 1, MAX_STEPS)) {
          return false;
        }
        bridge.stepFrames(count);
        return true;
      },
      setInputMode: (mode) => {
        if (mode !== null && mode !== "gamepad" && mode !== "keyboardMouse") {
          return false;
        }
        bridge.setDevice(mode);
        return true;
      },
      setSeed: (seed) =>
        isWhole(seed, 0, 0xffff_ffff) &&
        bridge.change(({ run }) => {
          run.rng.value = seed;
          return true;
        }),
      command: (value) => {
        const command = parseCommand(value);
        return command !== null && bridge.command(command);
      },
      whistle: (whistle) => isWhistle(whistle) && bridge.command({ type: "whistle", whistle }),
      placePart: (kind, col, row) =>
        isPart(kind) &&
        isWhole(col, 0, 99) &&
        isWhole(row, 0, 99) &&
        bridge.change(({ run }, out) => {
          if (checkPlacement(run.raft, kind, col, row) !== null) {
            return false;
          }
          const { id } = placePart(run.raft, kind, col, row);
          out.push({ type: "partChanged", partId: id, kind, change: "placed" });
          return true;
        }),
      damagePart: (index, hp) =>
        isWhole(index, 0, MOST) &&
        isNumber(hp) &&
        hp > 0 &&
        bridge.change(({ run }, out) => {
          const part = run.raft.parts[index];
          if (!part) {
            return false;
          }
          damagePart(run.raft, part.id, hp, out);
          return true;
        }),
      setNerve: (nerve) =>
        isNumber(nerve) &&
        bridge.change(({ duel }) => {
          if (!duel) {
            return false;
          }
          duel.nerve = Math.min(duel.nerveMax, Math.max(0, nerve));
          return true;
        }),
      spawnBoarders: (count) =>
        isWhole(count, 1, 6) &&
        bridge.change((state, out) => state.duel !== null && spawnBoarders(state, count, out) > 0),
      setFinaleStage: (stage) =>
        isWhole(stage, 0, 2) && bridge.change((state, out) => setFinaleStage(state, stage, out)),
      setFocus: (index) => {
        const ui = bridge.getUi();
        if (!ui || !isWhole(index, 0, 99)) {
          return false;
        }
        ui.setFocus(index);
        return true;
      },
      setBuildCursor: (kind, col, row) => {
        const ui = bridge.getUi();
        if (!ui || !isPart(kind) || !isWhole(col, 0, 9) || !isWhole(row, 0, 5)) {
          return false;
        }
        ui.setBuildCursor(kind, col, row);
        return true;
      },
      openStall: (stall) => {
        const ui = bridge.getUi();
        if (!ui || (stall !== null && !isOneOf(stall, STALLS))) {
          return false;
        }
        ui.openStall(stall);
        return true;
      },
      setSettings: (value) => {
        const settings = mergeSettings(bridge.getSettings(), value);
        if (!settings) {
          return false;
        }
        bridge.setSettings(settings);
        return true;
      },
      clearVfx: () => {
        bridge.getWorld()?.clearVfx();
        bridge.getUi()?.clearNotices();
        return true;
      },
    },
    onPanelOpenChange: (open) => {
      bridge.setPanelPaused(open);
    },
    getState: () => describe(bridge),
  };
}
