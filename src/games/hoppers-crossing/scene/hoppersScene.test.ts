import { Canvas, Label, type Engine, type ExcaliburGraphicsContext } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../../tests/helpers/canvasMock.ts";
import { DebugRegistry } from "../../../shared/debug.ts";
import { createEmptyActionMap, type InputAction, type InputReader } from "../../../shared/input.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import { LaneObjectComponent } from "../components/laneObjectComponent.ts";
import { CROSSING_HEIGHT, CROSSING_WIDTH, HOME_BAY_COUNT, SCORE_LEVEL_CLEAR } from "../config.ts";
import { createHoppersCrossingScene } from "../index.ts";
import { HoppersCrossingScene } from "./hoppersScene.ts";

function createTestInput(): {
  readonly reader: InputReader;
  setJustPressed(actions: Partial<Record<InputAction, boolean>>): void;
  clear(): void;
} {
  let justPressed = createEmptyActionMap();
  const reader: InputReader = {
    getSnapshot: () => ({
      held: createEmptyActionMap(),
      justPressed: { ...justPressed },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    }),
    isHeld: () => false,
    justPressed: (action) => justPressed[action],
    rumble: vi.fn(),
  };

  return {
    reader,
    setJustPressed(actions): void {
      justPressed = { ...createEmptyActionMap(), ...actions };
    },
    clear(): void {
      justPressed = createEmptyActionMap();
    },
  };
}

function createFakeEngine(): {
  readonly engine: Engine;
  readonly canvasStyle: { cursor: string };
} {
  const canvasStyle = { cursor: "default" };
  const engine = {
    drawWidth: 1280,
    drawHeight: 720,
    canvas: { style: canvasStyle },
  } as unknown as Engine;
  return { engine, canvasStyle };
}

describe("HoppersCrossingScene lifecycle, overlays & debug handle", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("initializes, draws backdrop/frame, handles pause & game over navigation, and cleans up on deactivate", () => {
    const input = createTestInput();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const uiSounds = {
      playMove: vi.fn(),
      playConfirm: vi.fn(),
      playBack: vi.fn(),
    };

    const createdScene = createHoppersCrossingScene({
      input: input.reader,
      returnToLauncher,
      debug,
      getAudioContext: () => null,
      uiSounds,
    });
    expect(createdScene).toBeInstanceOf(HoppersCrossingScene);
    if (!(createdScene instanceof HoppersCrossingScene)) {
      return;
    }
    const scene = createdScene;

    const { engine, canvasStyle } = createFakeEngine();
    Object.defineProperty(scene, "engine", { configurable: true, value: engine });

    scene.onInitialize(engine);
    scene.onActivate();

    expect(debug.getActive()?.gameId).toBe("hoppers-crossing");
    expect(canvasStyle.cursor).toBe("none");

    // Draw full-bleed backdrop entity cleanly (no side curtain mask panels)
    const drawRectangle = vi.fn();
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      drawRectangle,
      drawCircle: vi.fn(),
      drawLine: vi.fn(),
      opacity: 1,
    } as unknown as ExcaliburGraphicsContext;
    const backdrop = scene.actors.find((a) => a.name === "hoppers-backdrop");
    expect(backdrop).toBeDefined();
    expect(scene.actors.find((a) => a.name === "hoppers-frame-mask")).toBeUndefined();
    const backdropCanvas = backdrop?.graphics.current;
    expect(backdropCanvas).toBeInstanceOf(Canvas);
    if (backdropCanvas instanceof Canvas) {
      const noop = (): void => {};
      const stub2d = new Proxy<Record<string, unknown>>(
        {},
        { get: () => noop },
      ) as unknown as CanvasRenderingContext2D;
      backdropCanvas.execute(stub2d);
    }
    backdrop?.graphics.onPreDraw?.(fakeCtx, 16);
    backdrop?.graphics.onPostDraw?.(fakeCtx, 16);
    expect(drawRectangle).toHaveBeenCalled();

    // Minimal floating HUD: lives icons sit in the bottom-right, no side panel controls/scoring guide
    const livesHud = scene.actors.find((a) => a.name === "hoppers-lives-hud");
    expect(livesHud).toBeDefined();
    expect(livesHud?.pos.x ?? 0).toBeGreaterThan(1000);
    expect(livesHud?.pos.y ?? 0).toBeGreaterThan(660);

    // Pause guide canvases are lazily allocated only once the Pause overlay is opened
    const pauseControlsActor = scene.actors.find((a) => a.name === "pause-controls-card");
    expect(pauseControlsActor).toBeDefined();
    expect(pauseControlsActor?.graphics.current).toBeUndefined();

    // Pause via Escape/Menu -> lazily builds Xbox-only controls card -> right moves focus -> cancel resumes
    input.setJustPressed({ pause: true });
    scene.onPreUpdate();
    expect(debug.getState()?.isPaused).toBe(true);
    expect(canvasStyle.cursor).toBe("default");

    const pauseCanvas = pauseControlsActor?.graphics.current;
    expect(pauseCanvas).toBeInstanceOf(Canvas);
    if (pauseCanvas instanceof Canvas) {
      const drawnText: string[] = [];
      const noop = (): void => {};
      const recordingCtx = new Proxy<Record<string, unknown>>(
        {},
        {
          get: (_target, prop) => {
            if (prop === "fillText") {
              return (text: string) => {
                drawnText.push(text);
              };
            }
            if (prop === "measureText") {
              return (text: string) => ({ width: text.length * 8 });
            }
            return noop;
          },
        },
      ) as unknown as CanvasRenderingContext2D;
      pauseCanvas.execute(recordingCtx);
      const joined = drawnText.join(" ");
      expect(joined).toContain("Hop (4 Directions)");
      expect(joined).toContain("Pause / Resume");
      expect(joined).not.toMatch(/Keyboard|WASD|Arrows|Esc|Enter/i);
    }

    input.setJustPressed({ right: true });
    scene.onPreUpdate();
    expect(uiSounds.playMove).toHaveBeenCalled();

    input.setJustPressed({ cancel: true });
    scene.onPreUpdate();
    expect(debug.getState()?.isPaused).toBe(false);
    expect(canvasStyle.cursor).toBe("none");

    // Pause -> focus Launcher -> Confirm calls returnToLauncher
    input.setJustPressed({ pause: true });
    scene.onPreUpdate();
    input.setJustPressed({ right: true });
    scene.onPreUpdate();
    input.setJustPressed({ confirm: true });
    scene.onPreUpdate();
    expect(returnToLauncher).toHaveBeenCalledOnce();

    // Trigger Game Over -> title reads "SQUISHED!", buttons read "Retry" and "Launcher"
    expect(debug.invoke("triggerGameOver")).toBe(true);
    expect(debug.getState()?.isGameOver).toBe(true);
    const gameOverTitle = scene.actors.find(
      (a): a is Label => a instanceof Label && a.pos.y === 178,
    );
    expect(gameOverTitle?.text).toBe("SQUISHED!");
    const visibleButtonLabels = scene.actors
      .filter((a) => a.pos.y === 520)
      .flatMap((a) => a.children)
      .filter((child): child is Label => child instanceof Label)
      .map((label) => label.text);
    expect(visibleButtonLabels).toEqual(["Retry", "Launcher"]);
    input.setJustPressed({ confirm: true });
    scene.onPreUpdate();
    expect(debug.getState()?.isGameOver).toBe(false);
    expect(debug.getState()?.lives).toBe(3);

    // Game Over -> right -> confirm returns to launcher
    debug.invoke("triggerGameOver");
    input.setJustPressed({ right: true });
    scene.onPreUpdate();
    input.setJustPressed({ confirm: true });
    scene.onPreUpdate();
    expect(returnToLauncher).toHaveBeenCalledTimes(2);

    // Deactivate detaches cached backdrop/sprite canvases for GC, and re-activation restores cleanly
    const frogActor = scene.actors.find((a) => a.name === "hoppers-player-frog");
    expect(frogActor).toBeDefined();
    expect(frogActor?.graphics.current).toBeInstanceOf(Canvas);

    scene.onDeactivate();
    expect(debug.getActive()).toBeNull();
    expect(canvasStyle.cursor).toBe("default");
    expect(backdrop?.graphics.current).toBeUndefined();
    expect(backdrop?.graphics.localBounds.width).toBe(CROSSING_WIDTH);
    expect(backdrop?.graphics.localBounds.height).toBe(CROSSING_HEIGHT);
    expect(frogActor?.graphics.current).toBeUndefined();
    expect(frogActor?.get(FrogComponent).lastGraphicMask).toBe(-1);

    const parkedLaneActors = scene.actors.filter((a) => a.has(LaneObjectComponent));
    expect(parkedLaneActors.length).toBeGreaterThan(0);
    for (const laneActor of parkedLaneActors) {
      expect(laneActor.graphics.current).toBeUndefined();
      expect(laneActor.get(LaneObjectComponent).lastGraphicKey).toBe("");
    }

    scene.onActivate();
    expect(debug.getActive()?.gameId).toBe("hoppers-crossing");
    expect(Number(debug.getState()?.vehicleCount)).toBeGreaterThanOrEqual(10);
    expect(frogActor?.graphics.current).toBeInstanceOf(Canvas);
    const activeLaneActors = scene.actors.filter(
      (a) => a.has(LaneObjectComponent) && a.get(LaneObjectComponent).active,
    );
    expect(activeLaneActors.length).toBeGreaterThan(0);
    for (const laneActor of activeLaneActors) {
      expect(laneActor.graphics.current).toBeInstanceOf(Canvas);
    }

    // First frame onPreDraw re-attaches backdrop canvas BEFORE draw runs
    backdrop?.graphics.onPreDraw?.(fakeCtx, 16);
    const level1Canvas = backdrop?.graphics.current;
    expect(level1Canvas).toBeInstanceOf(Canvas);

    // Switching biome level updates backdrop graphic during onPreDraw (no 1-frame stale biome)
    expect(debug.invoke("level", 2)).toBe(true);
    backdrop?.graphics.onPreDraw?.(fakeCtx, 16);
    const level2Canvas = backdrop?.graphics.current;
    expect(level2Canvas).toBeInstanceOf(Canvas);
    expect(level2Canvas).not.toBe(level1Canvas);

    scene.onDeactivate();
  });

  it("clears buffered hop on pause, triggers level clear on 5th debug bay, clears freeze timers on setLevel, and caps snake patrol speed", () => {
    const input = createTestInput();
    const debug = new DebugRegistry();
    const scene = new HoppersCrossingScene({
      input: input.reader,
      returnToLauncher: vi.fn(),
      debug,
      getAudioContext: () => null,
    });

    const { engine } = createFakeEngine();
    Object.defineProperty(scene, "engine", { configurable: true, value: engine });

    scene.onInitialize(engine);
    scene.onActivate();

    const frogActor = scene.actors.find((a) => a.name === "hoppers-player-frog");
    expect(frogActor).toBeDefined();
    const frogComp = frogActor?.get(FrogComponent);
    expect(frogComp).toBeDefined();

    // Pausing clears any buffered hop direction so it doesn't fire unexpectedly after unpause
    if (frogComp) {
      frogComp.bufferedDirection = "right";
    }
    expect(debug.invoke("togglePause")).toBe(true);
    expect(debug.getState()?.isPaused).toBe(true);
    expect(frogComp?.bufferedDirection).toBeNull();
    expect(debug.invoke("togglePause")).toBe(true);
    expect(debug.getState()?.isPaused).toBe(false);

    // Filling all 5 bays via debug fillNextBay triggers level clear (+1000) and advances level
    for (let i = 0; i < HOME_BAY_COUNT - 1; i += 1) {
      expect(debug.invoke("fillNextBay")).toBe(true);
    }
    expect(debug.getState()?.baysFilled).toBe(HOME_BAY_COUNT - 1);
    expect(debug.getState()?.level).toBe(1);
    expect(frogActor?.graphics.isVisible).toBe(true);

    expect(debug.invoke("fillNextBay")).toBe(true);
    expect(debug.getState()?.baysFilled).toBe(HOME_BAY_COUNT);
    expect(debug.getState()?.score).toBe(SCORE_LEVEL_CLEAR);
    expect(frogActor?.graphics.isVisible).toBe(false);

    // Stepping past LEVEL_CLEAR_FREEZE_SEC advances from level 1 -> level 2 cleanly
    for (let i = 0; i < 120; i += 1) {
      expect(debug.invoke("stepFrame")).toBe(true);
    }
    expect(debug.getState()?.level).toBe(2);
    expect(debug.getState()?.baysFilled).toBe(0);
    expect(frogActor?.graphics.isVisible).toBe(true);

    // Jumping levels via debug setLevel while in level-clear freeze clears freeze timer (no double-advance)
    for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
      expect(debug.invoke("fillNextBay")).toBe(true);
    }
    expect(debug.invoke("level", 3)).toBe(true);
    expect(debug.getState()?.level).toBe(3);
    for (let i = 0; i < 120; i += 1) {
      expect(debug.invoke("stepFrame")).toBe(true);
    }
    expect(debug.getState()?.level).toBe(3);

    // High-level snake patrol speed is capped at 92 px/s (advance through many levels via fillNextBay)
    for (let advance = 0; advance < 10; advance += 1) {
      for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
        debug.invoke("fillNextBay");
      }
      for (let i = 0; i < 120; i += 1) {
        debug.invoke("stepFrame");
      }
    }
    expect(Number(debug.getState()?.level)).toBeGreaterThanOrEqual(12);
    const snakeActor = scene.actors.find(
      (a) =>
        a.has(LaneObjectComponent) &&
        a.get(LaneObjectComponent).active &&
        a.get(LaneObjectComponent).category === "snake",
    );
    expect(snakeActor).toBeDefined();
    expect(snakeActor?.get(LaneObjectComponent).patrolSpeedPx).toBe(92);

    scene.onDeactivate();
  });

  it("supports all debug handle controls and scriptable E2E actions", () => {
    const input = createTestInput();
    const debug = new DebugRegistry();
    const scene = new HoppersCrossingScene({
      input: input.reader,
      returnToLauncher: vi.fn(),
      debug,
      getAudioContext: () => null,
    });

    const { engine } = createFakeEngine();
    Object.defineProperty(scene, "engine", { configurable: true, value: engine });

    scene.onInitialize(engine);
    scene.onActivate();

    expect(debug.invoke("freezeSim", true)).toBe(true);
    expect(debug.getState()?.isSimFrozen).toBe(true);

    expect(debug.invoke("godMode", true)).toBe(true);
    expect(debug.getState()?.isGodMode).toBe(true);

    expect(debug.invoke("level", 2)).toBe(true);
    expect(debug.getState()?.level).toBe(2);
    expect(Number(debug.getState()?.predatorCount)).toBeGreaterThanOrEqual(2);

    expect(debug.invoke("lives", 5)).toBe(true);
    expect(debug.getState()?.lives).toBe(5);

    expect(debug.invoke("fillNextBay")).toBe(true);
    expect(debug.getState()?.baysFilled).toBe(1);

    expect(debug.invoke("spawnFly")).toBe(true);
    expect((debug.getState()?.bays as string[])[1]).toBe("fly");

    expect(debug.invoke("spawnBayCroc")).toBe(true);
    expect((debug.getState()?.bays as string[])[2]).toBe("croc");

    expect(debug.invoke("spawnLadyFrog")).toBe(true);
    expect(debug.getState()?.ladyFrogActive).toBe(true);

    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();
    actions?.setFrogState?.(5, 6, "left", true);
    actions?.setScore?.(4250);
    actions?.setTimeRemaining?.(12.5);
    actions?.setBayState?.(2, "fly");
    actions?.setTurtleDiveState?.(5, 0, "warning");
    actions?.setCrocJawsOpen?.(true);
    actions?.setBanner?.("GOLDEN BAYOU", "#facc15");
    actions?.setWaterScroll?.(40);
    actions?.spawnFloatingText?.(640, 200, "FLY +200!", "#fde047");
    // Non-finite debug inputs are ignored safely
    actions?.setFrogState?.(Number.NaN, 6);
    actions?.setBayState?.(Number.NaN, "fly");
    actions?.setTurtleDiveState?.(Number.NaN, 0, "warning");
    actions?.spawnFloatingText?.(Number.NaN, 200, "BAD");

    expect(debug.invoke("stepFrame")).toBe(true);
    const snapshot = debug.getState();
    expect(snapshot?.score).toBe(4250);
    expect(snapshot?.frogCol).toBe(5);
    expect(snapshot?.frogRow).toBe(6);
    expect(snapshot?.carryingLadyFrog).toBe(true);

    // Panel open pauses sim cleanly
    debug.getActive()?.onPanelOpenChange?.(true);
    expect(debug.getState()?.isDebugPanelPaused).toBe(true);
    scene.onPreUpdate();
    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.isDebugPanelPaused).toBe(false);

    expect(debug.invoke("togglePause")).toBe(true);
    expect(debug.getState()?.isPaused).toBe(true);

    expect(debug.invoke("resetMatch")).toBe(true);
    expect(debug.getState()?.level).toBe(1);
    expect(debug.getState()?.score).toBe(0);
    expect(debug.getState()?.isPaused).toBe(false);

    scene.onDeactivate();
  });
});
