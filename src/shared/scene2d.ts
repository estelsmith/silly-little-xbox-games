/** Helpers the 2D Excalibur game scenes share. */
import type { Camera, Engine, Entity } from "excalibur";
import type { DebugControl } from "./debug.ts";
import { isLiveActor } from "./poolable.ts";

/** Shows or hides the mouse pointer. A scene has no engine until Excalibur first activates it. */
export function setCanvasCursor(engine: Engine | undefined, cursor: "none" | "default"): void {
  if (engine) {
    engine.canvas.style.cursor = cursor;
  }
}

/** Puts the camera at its home position, thrown off at random while a shake is running. */
export function shakeCameraAround(
  camera: Camera,
  homeX: number,
  homeY: number,
  magnitude: number,
  remainingSec: number,
): void {
  if (remainingSec > 0 && magnitude > 0) {
    camera.pos.setTo(
      homeX + (Math.random() * 2 - 1) * magnitude,
      homeY + (Math.random() * 2 - 1) * magnitude,
    );
  } else {
    camera.pos.setTo(homeX, homeY);
  }
}

/**
 * Moves and turns every live actor by its own velocity. Excalibur does this itself in a running
 * game; a scene that is stepped by hand, frame by frame, has to ask for it.
 */
export function advanceActorMotion(entities: readonly Entity[], dtSec: number): void {
  for (const entity of entities) {
    if (!isLiveActor(entity)) {
      continue;
    }
    if (entity.vel.x !== 0 || entity.vel.y !== 0) {
      entity.pos.x += entity.vel.x * dtSec;
      entity.pos.y += entity.vel.y * dtSec;
    }
    if (entity.angularVelocity !== 0) {
      entity.rotation += entity.angularVelocity * dtSec;
    }
  }
}

/** The part of a 2D game's debug bridge that the shared debug controls use. */
export interface MatchDebugTarget {
  readonly state: {
    readonly isSimFrozen: boolean;
    readonly isPaused: boolean;
    readonly isGameOver: boolean;
    isGodMode: boolean;
  };
  setSimFrozen(frozen: boolean): void;
  stepSimulationFrame(dtMs: number): void;
  setPaused(paused: boolean): void;
  triggerGameOver(): void;
  restartMatch(): void;
}

/** The debug panel's first controls: freeze the simulation, step one frame, god mode. */
export function createSimulationDebugControls(target: MatchDebugTarget): readonly DebugControl[] {
  return [
    {
      kind: "toggle",
      id: "freezeSim",
      label: "Freeze Simulation (no Pause UI)",
      get: () => target.state.isSimFrozen,
      set: (value) => {
        target.setSimFrozen(value);
      },
    },
    {
      kind: "action",
      id: "stepFrame",
      label: "Step 1 Frame (16ms)",
      run: () => {
        target.stepSimulationFrame(16);
      },
    },
    {
      kind: "toggle",
      id: "godMode",
      label: "God Mode (Invincible)",
      get: () => target.state.isGodMode,
      set: (value) => {
        target.state.isGodMode = value;
      },
    },
  ];
}

/** The debug panel's last controls: pause, game over, start again. */
export function createMatchDebugControls(
  target: MatchDebugTarget,
  resetLabel: string,
): readonly DebugControl[] {
  return [
    {
      kind: "action",
      id: "togglePause",
      label: "Toggle Pause Screen",
      run: () => {
        if (!target.state.isGameOver) {
          target.setPaused(!target.state.isPaused);
        }
      },
    },
    {
      kind: "action",
      id: "triggerGameOver",
      label: "Trigger Game Over",
      run: () => {
        target.triggerGameOver();
      },
    },
    {
      kind: "action",
      id: "resetMatch",
      label: resetLabel,
      run: () => {
        target.restartMatch();
      },
    },
  ];
}
