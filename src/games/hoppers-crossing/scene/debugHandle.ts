import type { Actor } from "excalibur";
import type { GameDebugHandle } from "../../../shared/debug.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import { LaneObjectComponent, type TurtleDiveState } from "../components/laneObjectComponent.ts";
import {
  CROC_JAW_OPEN_END_SEC,
  CROC_JAW_OPEN_START_SEC,
  GRID_COLS,
  GRID_ROWS,
  MAX_LIVES,
  START_COL,
  TURTLE_DIVE_SUBMERGED_RATIO,
  TURTLE_DIVE_SURFACE_RATIO,
  TURTLE_DIVE_WARNING_RATIO,
  getColCenterX,
  getRowCenterY,
  type BayState,
  type FacingDirection,
} from "../config.ts";
import { facingToRadians, syncFrogGraphic } from "../entities/frogEntity.ts";
import { syncLaneObjectGraphic } from "../entities/laneObjectEntity.ts";
import type { HoppersMatchState } from "../state/matchState.ts";

export interface HoppersDebugSceneBridge {
  readonly state: HoppersMatchState;
  getFrog(): Actor | null;
  getLaneActors(): readonly Actor[];
  setSimFrozen(frozen: boolean): void;
  setDebugPanelPaused(paused: boolean): void;
  stepSimulationFrame(dtMs?: number): void;
  setLevel(level: number): void;
  fillNextBay(): boolean;
  spawnDebugFly(): boolean;
  spawnDebugBayCroc(): boolean;
  spawnDebugLadyFrog(): boolean;
  spawnDebugFloatingText(x: number, y: number, text: string, colorHex?: string): void;
  setPaused(paused: boolean): void;
  triggerGameOver(): void;
  restartMatch(): void;
}

function isBayState(value: unknown): value is BayState {
  return value === "empty" || value === "filled" || value === "fly" || value === "croc";
}

function isFacingDirection(value: unknown): value is FacingDirection {
  return value === "up" || value === "down" || value === "left" || value === "right";
}

function isTurtleDiveState(value: unknown): value is TurtleDiveState {
  return value === "surface" || value === "warning" || value === "submerged";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function createHoppersDebugHandle(bridge: HoppersDebugSceneBridge): GameDebugHandle {
  return {
    gameId: "hoppers-crossing",
    title: "Hopper's Crossing",
    onPanelOpenChange: (open) => {
      bridge.setDebugPanelPaused(open);
    },
    getState: () => {
      const frog = bridge.getFrog();
      const frogComp = frog?.has(FrogComponent) ? frog.get(FrogComponent) : null;
      let vehicleCount = 0;
      let platformCount = 0;
      let predatorCount = 0;
      let ladyFrogActive = false;

      for (const actor of bridge.getLaneActors()) {
        if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
        const comp = actor.get(LaneObjectComponent);
        if (!comp.active) continue;
        if (comp.category === "vehicle") vehicleCount += 1;
        else if (comp.category === "log" || comp.category === "turtle") platformCount += 1;
        else if (comp.category === "croc" || comp.category === "snake") predatorCount += 1;
        else if (!comp.collected) ladyFrogActive = true;
      }

      return {
        score: Math.floor(bridge.state.score),
        bestScore: Math.floor(bridge.state.bestScore),
        level: bridge.state.level,
        lives: bridge.state.lives,
        timeRemainingSec: Math.round(bridge.state.timeRemainingSec * 10) / 10,
        baysFilled: bridge.state.baysFilledThisLevel,
        totalBaysFilled: bridge.state.totalBaysFilled,
        bays: [...bridge.state.bays],
        carryingLadyFrog: bridge.state.carryingLadyFrog,
        ladyFrogActive,
        vehicleCount,
        platformCount,
        predatorCount,
        frogRow: frogComp?.row ?? 12,
        frogCol: frogComp?.col ?? START_COL,
        frogX: frog ? Math.round(frog.pos.x) : 0,
        frogY: frog ? Math.round(frog.pos.y) : 0,
        isPaused: bridge.state.isPaused,
        isGameOver: bridge.state.isGameOver,
        isSimFrozen: bridge.state.isSimFrozen,
        isDebugPanelPaused: bridge.state.isDebugPanelPaused,
        isGodMode: bridge.state.isGodMode,
      };
    },
    controls: [
      {
        kind: "toggle",
        id: "freezeSim",
        label: "Freeze Simulation (no Pause UI)",
        get: () => bridge.state.isSimFrozen,
        set: (value) => {
          bridge.setSimFrozen(value);
        },
      },
      {
        kind: "action",
        id: "stepFrame",
        label: "Step 1 Frame (16ms)",
        run: () => {
          bridge.stepSimulationFrame(16);
        },
      },
      {
        kind: "toggle",
        id: "godMode",
        label: "God Mode (Invincible)",
        get: () => bridge.state.isGodMode,
        set: (value) => {
          bridge.state.isGodMode = value;
        },
      },
      {
        kind: "number",
        id: "level",
        label: "Crossing Level",
        min: 1,
        max: 4,
        step: 1,
        presets: [1, 2, 3, 4],
        get: () => bridge.state.level,
        set: (value) => {
          bridge.setLevel(Math.max(1, Math.min(4, Math.round(value))));
        },
      },
      {
        kind: "number",
        id: "lives",
        label: "Lives Remaining",
        min: 1,
        max: MAX_LIVES,
        step: 1,
        presets: [1, 3, 5],
        get: () => bridge.state.lives,
        set: (value) => {
          bridge.state.lives = Math.max(1, Math.min(MAX_LIVES, Math.round(value)));
        },
      },
      {
        kind: "action",
        id: "fillNextBay",
        label: "Fill Next Home Bay",
        run: () => {
          bridge.fillNextBay();
        },
      },
      {
        kind: "action",
        id: "spawnFly",
        label: "Spawn Bonus Fly in Bay",
        run: () => {
          bridge.spawnDebugFly();
        },
      },
      {
        kind: "action",
        id: "spawnLadyFrog",
        label: "Spawn Lady Frog on Log",
        run: () => {
          bridge.spawnDebugLadyFrog();
        },
      },
      {
        kind: "action",
        id: "spawnBayCroc",
        label: "Spawn Bay Crocodile",
        run: () => {
          bridge.spawnDebugBayCroc();
        },
      },
      {
        kind: "action",
        id: "togglePause",
        label: "Toggle Pause Screen",
        run: () => {
          if (!bridge.state.isGameOver) {
            bridge.setPaused(!bridge.state.isPaused);
          }
        },
      },
      {
        kind: "action",
        id: "triggerGameOver",
        label: "Trigger Game Over",
        run: () => {
          bridge.triggerGameOver();
        },
      },
      {
        kind: "action",
        id: "resetMatch",
        label: "Reset Run",
        run: () => {
          bridge.restartMatch();
        },
      },
    ],
    actions: {
      setFrogState: (
        col: unknown,
        row: unknown,
        facing?: unknown,
        carryingLady?: unknown,
        exactX?: unknown,
      ) => {
        const frog = bridge.getFrog();
        if (!frog || !isFiniteNumber(col) || !isFiniteNumber(row)) {
          return;
        }
        const safeCol = Math.max(0, Math.min(GRID_COLS - 1, Math.round(col)));
        const safeRow = Math.max(0, Math.min(GRID_ROWS - 1, Math.round(row)));
        const comp = frog.get(FrogComponent);
        const x = isFiniteNumber(exactX) ? exactX : getColCenterX(safeCol);
        const y = getRowCenterY(safeRow);

        comp.col = safeCol;
        comp.row = safeRow;
        comp.prevX = x;
        comp.prevY = y;
        comp.isHopping = false;
        comp.hopElapsedSec = 0;
        comp.hopTargetPlatform = null;
        comp.hopTargetSlotOffsetX = 0;
        comp.justLanded = false;
        comp.justLandedOnPlatform = false;
        comp.bufferedDirection = null;
        comp.lastCarrierVx = 0;
        if (isFacingDirection(facing)) {
          comp.facing = facing;
        }
        if (typeof carryingLady === "boolean") {
          bridge.state.carryingLadyFrog = carryingLady;
        }

        frog.pos.setTo(x, y);
        frog.scale.setTo(1, 1);
        frog.rotation = facingToRadians(comp.facing);
        frog.graphics.isVisible = true;
        syncFrogGraphic(frog, comp, bridge.state.carryingLadyFrog);
      },
      setScore: (score: unknown) => {
        if (isFiniteNumber(score)) {
          bridge.state.score = Math.max(0, Math.floor(score));
          if (bridge.state.score > bridge.state.bestScore) {
            bridge.state.bestScore = bridge.state.score;
          }
        }
      },
      setTimeRemaining: (sec: unknown) => {
        if (isFiniteNumber(sec)) {
          bridge.state.timeRemainingSec = Math.max(
            0,
            Math.min(bridge.state.roundTimeLimitSec, sec),
          );
        }
      },
      setBayState: (index: unknown, next: unknown) => {
        if (isFiniteNumber(index) && isBayState(next)) {
          bridge.state.setBayState(Math.floor(index), next);
        }
      },
      setTurtleDiveState: (row: unknown, groupIndex: unknown, diveState: unknown) => {
        if (!isFiniteNumber(row) || !isFiniteNumber(groupIndex) || !isTurtleDiveState(diveState)) {
          return;
        }
        const turtles = bridge.getLaneActors().filter((a) => {
          if (a.isKilled || !a.has(LaneObjectComponent)) return false;
          const comp = a.get(LaneObjectComponent);
          return comp.active && comp.category === "turtle" && comp.row === row;
        });
        const target = turtles[Math.floor(groupIndex)];
        if (target) {
          const comp = target.get(LaneObjectComponent);
          comp.canDive = diveState !== "surface" || comp.canDive;
          comp.diveState = diveState;
          if (diveState === "surface") {
            comp.divePhaseSec = comp.diveCycleSec * (TURTLE_DIVE_SURFACE_RATIO * 0.5);
          } else if (diveState === "warning") {
            comp.divePhaseSec =
              comp.diveCycleSec * ((TURTLE_DIVE_SURFACE_RATIO + TURTLE_DIVE_WARNING_RATIO) * 0.5);
          } else {
            comp.divePhaseSec =
              comp.diveCycleSec * ((TURTLE_DIVE_WARNING_RATIO + TURTLE_DIVE_SUBMERGED_RATIO) * 0.5);
          }
          syncLaneObjectGraphic(target, comp);
        }
      },
      setCrocJawsOpen: (open: unknown) => {
        if (typeof open !== "boolean") return;
        for (const actor of bridge.getLaneActors()) {
          if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
          const comp = actor.get(LaneObjectComponent);
          if (comp.active && comp.category === "croc") {
            comp.jawsOpen = open;
            comp.jawPhaseSec = open
              ? (CROC_JAW_OPEN_START_SEC + CROC_JAW_OPEN_END_SEC) * 0.5
              : CROC_JAW_OPEN_START_SEC * 0.25;
            syncLaneObjectGraphic(actor, comp);
          }
        }
      },
      setBanner: (text: unknown, colorHex?: unknown) => {
        if (typeof text === "string") {
          bridge.state.showBanner(
            text,
            typeof colorHex === "string" ? colorHex : "#4ade80",
            text.length > 0 ? 3.0 : 0,
          );
        }
      },
      setWaterScroll: (px: unknown) => {
        if (isFiniteNumber(px)) {
          bridge.state.waterScrollPx = px;
          bridge.state.elapsedSec = 0;
        }
      },
      spawnFloatingText: (x: unknown, y: unknown, text: unknown, colorHex?: unknown) => {
        if (isFiniteNumber(x) && isFiniteNumber(y) && typeof text === "string") {
          bridge.spawnDebugFloatingText(
            x,
            y,
            text,
            typeof colorHex === "string" ? colorHex : "#fde047",
          );
        }
      },
    },
  };
}
