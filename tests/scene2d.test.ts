import { Actor, type Camera, type Engine, Scene, vec } from "excalibur";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { DebugControl } from "../src/shared/debug.ts";
import {
  advanceActorMotion,
  createMatchDebugControls,
  createSimulationDebugControls,
  type MatchDebugTarget,
  setCanvasCursor,
  shakeCameraAround,
} from "../src/shared/scene2d.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

let restoreCanvas: () => void;

beforeAll(() => {
  restoreCanvas = installCanvasMock();
});

afterAll(() => {
  restoreCanvas();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("setCanvasCursor", () => {
  it("sets the cursor, and does nothing before the scene has an engine", () => {
    const engine = { canvas: { style: { cursor: "" } } } as unknown as Engine;
    setCanvasCursor(engine, "none");
    expect(engine.canvas.style.cursor).toBe("none");
    expect(() => {
      setCanvasCursor(undefined, "none");
    }).not.toThrow();
  });
});

describe("shakeCameraAround", () => {
  it("throws the camera off by at most the magnitude, then brings it home", () => {
    const camera = { pos: vec(0, 0) } as Camera;
    vi.spyOn(Math, "random").mockReturnValueOnce(1).mockReturnValueOnce(0.25);
    shakeCameraAround(camera, 100, 50, 8, 0.2);
    expect([camera.pos.x, camera.pos.y]).toEqual([108, 46]);
    shakeCameraAround(camera, 100, 50, 8, 0);
    expect([camera.pos.x, camera.pos.y]).toEqual([100, 50]);
    camera.pos.setTo(0, 0);
    shakeCameraAround(camera, 100, 50, 0, 1);
    expect([camera.pos.x, camera.pos.y]).toEqual([100, 50]);
  });
});

describe("advanceActorMotion", () => {
  it("moves and turns live actors only", () => {
    const mover = new Actor({ pos: vec(10, 20), vel: vec(100, -50) });
    mover.angularVelocity = 2;
    const dead = new Actor({ pos: vec(1, 1), vel: vec(100, 100) });
    new Scene().add(dead);
    dead.kill();
    advanceActorMotion([mover, dead], 0.5);
    expect([mover.pos.x, mover.pos.y, mover.rotation]).toEqual([60, -5, 1]);
    expect([dead.pos.x, dead.pos.y]).toEqual([1, 1]);
  });
});

describe("shared debug controls", () => {
  function createTarget() {
    const flag = (value: boolean): boolean => value;
    return {
      state: {
        isSimFrozen: flag(false),
        isPaused: flag(false),
        isGameOver: flag(false),
        isGodMode: flag(false),
      },
      setSimFrozen: vi.fn(),
      stepSimulationFrame: vi.fn(),
      setPaused: vi.fn(),
      triggerGameOver: vi.fn(),
      restartMatch: vi.fn(),
    } satisfies MatchDebugTarget;
  }

  function use(controls: readonly DebugControl[], id: string, value = true): void {
    const control = controls.find((candidate) => candidate.id === id);
    if (control?.kind === "toggle") {
      control.set(value);
    } else if (control?.kind === "action") {
      control.run();
    } else {
      throw new Error(`No control "${id}"`);
    }
  }

  it("freezes, steps and switches god mode", () => {
    const target = createTarget();
    const controls = createSimulationDebugControls(target);
    expect(controls.map(({ id }) => id)).toEqual(["freezeSim", "stepFrame", "godMode"]);
    use(controls, "freezeSim");
    expect(target.setSimFrozen).toHaveBeenCalledWith(true);
    use(controls, "stepFrame");
    expect(target.stepSimulationFrame).toHaveBeenCalledWith(16);
    use(controls, "godMode");
    expect(target.state.isGodMode).toBe(true);
    target.state.isSimFrozen = true;
    const toggles = controls.map((control) => (control.kind === "toggle" ? control.get() : null));
    expect(toggles).toEqual([true, null, true]);
  });

  it("pauses, ends and restarts the match, but never pauses a finished one", () => {
    const target = createTarget();
    const controls = createMatchDebugControls(target, "Reset Run");
    expect(controls.map(({ label }) => label)).toEqual([
      "Toggle Pause Screen",
      "Trigger Game Over",
      "Reset Run",
    ]);
    use(controls, "togglePause");
    target.state.isPaused = true;
    use(controls, "togglePause");
    expect(target.setPaused.mock.calls).toEqual([[true], [false]]);
    target.state.isGameOver = true;
    use(controls, "togglePause");
    expect(target.setPaused).toHaveBeenCalledTimes(2);
    use(controls, "triggerGameOver");
    use(controls, "resetMatch");
    expect(target.triggerGameOver).toHaveBeenCalledOnce();
    expect(target.restartMatch).toHaveBeenCalledOnce();
  });
});
