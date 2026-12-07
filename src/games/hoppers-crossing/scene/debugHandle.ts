import type { Actor } from "excalibur";
import type { GameDebugHandle } from "../../../shared/debug.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import { LaneObjectComponent, type TurtleDiveState } from "../components/laneObjectComponent.ts";
import {
  GRID_COLS,
  GRID_ROWS,
  MAX_LIVES,
  getColCenterX,
  getRowCenterY,
  type BayState,
  type FacingDirection,
} from "../config.ts";
import { getFrogGraphic } from "../entities/crossingGraphics.ts";
import { facingToRadians } from "../entities/frogEntity.ts";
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

const VALID_BAY_STATES: readonly BayState[] = ["empty", "filled", "fly", "croc"];
const VALID_FACING: readonly FacingDirection[] = ["up", "down", "left", "right"];
const VALID_DIVE_STATES: readonly TurtleDiveState[] = ["surface", "warning", "submerged"];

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
        frogCol: frogComp?.col ?? 7,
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
        if (!frog || typeof col !== "number" || typeof row !== "number") {
          return;
        }
        const safeCol = Math.max(0, Math.min(GRID_COLS - 1, Math.round(col)));
        const safeRow = Math.max(0, Math.min(GRID_ROWS - 1, Math.round(row)));
        const comp = frog.get(FrogComponent);
        const x = typeof exactX === "number" ? exactX : getColCenterX(safeCol);
        const y = getRowCenterY(safeRow);

        comp.col = safeCol;
        comp.row = safeRow;
        comp.isHopping = false;
        comp.hopElapsedSec = 0;
        comp.bufferedDirection = null;
        if (typeof facing === "string" && VALID_FACING.includes(facing as FacingDirection)) {
          comp.facing = facing as FacingDirection;
        }
        if (typeof carryingLady === "boolean") {
          bridge.state.carryingLadyFrog = carryingLady;
          comp.carryingLadyFrog = carryingLady;
        }

        frog.pos.setTo(x, y);
        frog.scale.setTo(1, 1);
        frog.rotation = facingToRadians(comp.facing);
        frog.graphics.isVisible = true;
        frog.graphics.use(getFrogGraphic(false, comp.carryingLadyFrog));
      },
      setScore: (score: unknown) => {
        if (typeof score === "number" && Number.isFinite(score)) {
          bridge.state.score = Math.max(0, Math.floor(score));
          if (bridge.state.score > bridge.state.bestScore) {
            bridge.state.bestScore = bridge.state.score;
          }
        }
      },
      setTimeRemaining: (sec: unknown) => {
        if (typeof sec === "number" && Number.isFinite(sec)) {
          bridge.state.timeRemainingSec = Math.max(
            0,
            Math.min(bridge.state.roundTimeLimitSec, sec),
          );
        }
      },
      setBayState: (index: unknown, next: unknown) => {
        if (
          typeof index === "number" &&
          typeof next === "string" &&
          VALID_BAY_STATES.includes(next as BayState)
        ) {
          bridge.state.setBayState(Math.floor(index), next as BayState);
        }
      },
      setTurtleDiveState: (row: unknown, groupIndex: unknown, diveState: unknown) => {
        if (
          typeof row !== "number" ||
          typeof groupIndex !== "number" ||
          typeof diveState !== "string" ||
          !VALID_DIVE_STATES.includes(diveState as TurtleDiveState)
        ) {
          return;
        }
        const turtles = bridge
          .getLaneActors()
          .filter(
            (a) =>
              !a.isKilled &&
              a.has(LaneObjectComponent) &&
              a.get(LaneObjectComponent).category === "turtle" &&
              a.get(LaneObjectComponent).row === row,
          );
        const target = turtles[Math.floor(groupIndex)];
        if (target) {
          const comp = target.get(LaneObjectComponent);
          comp.canDive = diveState !== "surface" || comp.canDive;
          comp.diveState = diveState as TurtleDiveState;
          if (diveState === "surface") {
            comp.divePhaseSec = comp.diveCycleSec * 0.2;
          } else if (diveState === "warning") {
            comp.divePhaseSec = comp.diveCycleSec * 0.64;
          } else {
            comp.divePhaseSec = comp.diveCycleSec * 0.82;
          }
          syncLaneObjectGraphic(target, comp);
        }
      },
      setCrocJawsOpen: (open: unknown) => {
        if (typeof open !== "boolean") return;
        for (const actor of bridge.getLaneActors()) {
          if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
          const comp = actor.get(LaneObjectComponent);
          if (comp.category === "croc") {
            comp.jawsOpen = open;
            comp.jawPhaseSec = open ? 2.2 : 0.4;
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
        if (typeof px === "number" && Number.isFinite(px)) {
          bridge.state.waterScrollPx = px;
          bridge.state.elapsedSec = 0;
        }
      },
      spawnFloatingText: (x: unknown, y: unknown, text: unknown, colorHex?: unknown) => {
        if (typeof x === "number" && typeof y === "number" && typeof text === "string") {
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
