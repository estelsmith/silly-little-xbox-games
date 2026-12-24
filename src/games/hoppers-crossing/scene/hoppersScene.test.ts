import { Canvas, Label, Rectangle, type Engine, type ExcaliburGraphicsContext } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../../tests/helpers/canvasMock.ts";
import { DebugRegistry } from "../../../shared/debug.ts";
import { createEmptyActionMap, type InputAction, type InputReader } from "../../../shared/input.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import { LaneObjectComponent } from "../components/laneObjectComponent.ts";
import { HOME_BAY_COUNT, SCORE_LEVEL_CLEAR } from "../config.ts";
import { HEDGE_STRIP_HEIGHT } from "../entities/crossingBackdropEntity.ts";
import { createHoppersCrossingScene } from "../index.ts";
import { CrossingRulesSystem } from "../systems/crossingRulesSystem.ts";
import { FrogControlSystem } from "../systems/frogControlSystem.ts";
import { LaneMotionSystem } from "../systems/laneMotionSystem.ts";
import { VfxSystem } from "../systems/vfxSystem.ts";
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
    stats: { currFrame: { actors: { killed: 0 } } },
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
    expect(backdropCanvas?.height).toBe(HEDGE_STRIP_HEIGHT);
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
    const pauseTipsActor = scene.actors.find((a) => a.name === "pause-tips-card");
    expect(pauseControlsActor).toBeDefined();
    expect(pauseTipsActor).toBeDefined();
    expect(pauseControlsActor?.graphics.current).toBeUndefined();
    expect(pauseTipsActor?.graphics.current).toBeUndefined();

    // Pause via Escape/Menu -> lazily builds Xbox-only controls card -> right moves focus -> cancel resumes
    input.setJustPressed({ pause: true });
    scene.onPreUpdate();
    expect(debug.getState()?.isPaused).toBe(true);
    expect(canvasStyle.cursor).toBe("default");

    const pauseCanvas = pauseControlsActor?.graphics.current;
    expect(pauseCanvas).toBeInstanceOf(Canvas);
    expect(pauseTipsActor?.graphics.current).toBeInstanceOf(Canvas);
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
    // Resuming releases pause guide card canvases so ~12.8 MB of hidden surfaces aren't pinned mid-match
    expect(pauseControlsActor?.graphics.current).toBeUndefined();
    expect(pauseTipsActor?.graphics.current).toBeUndefined();

    // Pause -> rebuilds cards -> focus Launcher -> Confirm calls returnToLauncher
    input.setJustPressed({ pause: true });
    scene.onPreUpdate();
    expect(pauseControlsActor?.graphics.current).toBeInstanceOf(Canvas);
    expect(pauseTipsActor?.graphics.current).toBeInstanceOf(Canvas);
    input.setJustPressed({ right: true });
    scene.onPreUpdate();
    input.setJustPressed({ confirm: true });
    scene.onPreUpdate();
    expect(returnToLauncher).toHaveBeenCalledOnce();

    // Trigger Game Over -> releases pause guide cards -> title reads "SQUISHED!", buttons read "Retry" and "Launcher"
    expect(debug.invoke("triggerGameOver")).toBe(true);
    expect(debug.getState()?.isGameOver).toBe(true);
    expect(pauseControlsActor?.graphics.current).toBeUndefined();
    expect(pauseTipsActor?.graphics.current).toBeUndefined();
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
    expect(scene.actors).toHaveLength(0);
    expect(backdrop?.graphics.current).toBeUndefined();
    expect(frogActor?.graphics.current).toBeUndefined();
    expect(pauseControlsActor?.graphics.current).toBeUndefined();
    expect(pauseTipsActor?.graphics.current).toBeUndefined();

    scene.onActivate();
    expect(debug.getActive()?.gameId).toBe("hoppers-crossing");
    expect(Number(debug.getState()?.vehicleCount)).toBeGreaterThanOrEqual(10);
    const backdropAfter = scene.actors.find((a) => a.name === "hoppers-backdrop");
    const frogAfter = scene.actors.find((a) => a.name === "hoppers-player-frog");
    expect(backdropAfter).toBeDefined();
    expect(backdropAfter).not.toBe(backdrop);
    expect(frogAfter).toBeDefined();
    expect(frogAfter?.graphics.current).toBeInstanceOf(Canvas);
    const activeLaneActors = scene.actors.filter(
      (a) => a.has(LaneObjectComponent) && a.get(LaneObjectComponent).active,
    );
    expect(activeLaneActors.length).toBeGreaterThan(0);
    for (const laneActor of activeLaneActors) {
      expect(laneActor.graphics.current).toBeInstanceOf(Canvas);
    }

    // First frame onPreDraw re-attaches backdrop canvas BEFORE draw runs
    backdropAfter?.graphics.onPreDraw?.(fakeCtx, 16);
    const level1Canvas = backdropAfter?.graphics.current;
    expect(level1Canvas).toBeInstanceOf(Canvas);

    // Switching biome level updates backdrop graphic during onPreDraw (no 1-frame stale biome)
    expect(debug.invoke("level", 2)).toBe(true);
    backdropAfter?.graphics.onPreDraw?.(fakeCtx, 16);
    const level2Canvas = backdropAfter?.graphics.current;
    expect(level2Canvas).toBeInstanceOf(Canvas);
    expect(level2Canvas).not.toBe(level1Canvas);

    // Re-opening Pause after re-activation rebuilds both pause guide cards cleanly
    input.setJustPressed({ pause: true });
    scene.onPreUpdate();
    const pauseControlsAfter = scene.actors.find((a) => a.name === "pause-controls-card");
    const pauseTipsAfter = scene.actors.find((a) => a.name === "pause-tips-card");
    expect(pauseControlsAfter?.graphics.current).toBeInstanceOf(Canvas);
    expect(pauseTipsAfter?.graphics.current).toBeInstanceOf(Canvas);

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
    const pauseControlsBeforeReset = scene.actors.find((a) => a.name === "pause-controls-card");
    const pauseTipsBeforeReset = scene.actors.find((a) => a.name === "pause-tips-card");
    expect(pauseControlsBeforeReset?.graphics.current).toBeInstanceOf(Canvas);
    expect(pauseTipsBeforeReset?.graphics.current).toBeInstanceOf(Canvas);

    expect(debug.invoke("resetMatch")).toBe(true);
    expect(debug.getState()?.level).toBe(1);
    expect(debug.getState()?.score).toBe(0);
    expect(debug.getState()?.isPaused).toBe(false);
    expect(pauseControlsBeforeReset?.graphics.current).toBeUndefined();
    expect(pauseTipsBeforeReset?.graphics.current).toBeUndefined();

    scene.onDeactivate();
  });

  it("scales countdown bar without mutating Rectangle width and preserves debug-panel pause across Reset Run", () => {
    vi.useFakeTimers();
    try {
      const input = createTestInput();
      const debug = new DebugRegistry();
      const fakeGain = () => ({
        gain: { value: 1, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      const fakeOsc = () => ({
        type: "sine",
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      });
      const createOscillator = vi.fn(fakeOsc);
      const fakeAudioCtx = {
        state: "running",
        currentTime: 0,
        destination: {},
        createOscillator,
        createGain: vi.fn(fakeGain),
        resume: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as AudioContext;

      const scene = new HoppersCrossingScene({
        input: input.reader,
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => fakeAudioCtx,
      });

      const { engine, canvasStyle } = createFakeEngine();
      Object.defineProperty(scene, "engine", { configurable: true, value: engine });

      scene.onInitialize(engine);
      scene.onActivate();

      const gameSystems = scene.world.systemManager.systems.filter(
        (system) =>
          system instanceof LaneMotionSystem ||
          system instanceof FrogControlSystem ||
          system instanceof CrossingRulesSystem ||
          system instanceof VfxSystem,
      );
      expect(gameSystems).toHaveLength(4);

      // Countdown bar scales via Actor.scale while keeping fixed Rectangle width (no GPU texture upload churn)
      const timeFillActor = scene.actors.find((a) => a.name === "hoppers-time-fill");
      expect(timeFillActor).toBeDefined();
      const timeFillRect = timeFillActor?.graphics.current;
      expect(timeFillRect).toBeInstanceOf(Rectangle);
      const fixedWidth = timeFillRect instanceof Rectangle ? timeFillRect.width : -1;
      expect(fixedWidth).toBe(168);
      expect(timeFillActor?.scale.x).toBeCloseTo(1, 5);
      expect(timeFillActor?.graphics.isVisible).toBe(true);

      const actions = debug.getActive()?.actions;
      actions?.setTimeRemaining?.(15);
      scene.onPostUpdate();
      expect(timeFillRect instanceof Rectangle ? timeFillRect.width : -1).toBe(fixedWidth);
      expect(timeFillActor?.scale.x).toBeCloseTo(0.5, 5);
      expect(timeFillActor?.graphics.isVisible).toBe(true);

      actions?.setTimeRemaining?.(0);
      scene.onPostUpdate();
      expect(timeFillRect instanceof Rectangle ? timeFillRect.width : -1).toBe(fixedWidth);
      expect(timeFillActor?.graphics.isVisible).toBe(false);

      // Verify onPostUpdate syncs HUD & camera shake on the same frame as ECS updates (zero 1-frame lag)
      const scoreLabel = scene.actors.find(
        (a): a is Label => a instanceof Label && a.pos.x === 1280 - 34 && a.pos.y === 30,
      );
      expect(scoreLabel).toBeDefined();
      actions?.setScore?.(1234);
      scene.onPreUpdate();
      expect(scoreLabel?.text).toBe("0");
      scene.onPostUpdate();
      expect(scoreLabel?.text).toBe("1,234");

      // Open Debug Panel -> pauses sim, shows cursor, stops audio
      debug.getActive()?.onPanelOpenChange?.(true);
      expect(debug.getState()?.isDebugPanelPaused).toBe(true);
      expect(canvasStyle.cursor).toBe("default");

      // Reset Run while Debug Panel is open preserves debug-panel pause, cursor, stopped audio, and restores full countdown bar
      actions?.setScore?.(2500);
      expect(debug.invoke("resetMatch")).toBe(true);
      expect(debug.getState()?.score).toBe(0);
      expect(debug.getState()?.level).toBe(1);
      expect(debug.getState()?.isDebugPanelPaused).toBe(true);
      expect(canvasStyle.cursor).toBe("default");
      expect(timeFillActor?.graphics.isVisible).toBe(true);
      expect(timeFillActor?.scale.x).toBeCloseTo(1, 5);

      const oscCountWhileDebugPaused = createOscillator.mock.calls.length;
      vi.advanceTimersByTime(200);
      expect(createOscillator.mock.calls.length).toBe(oscCountWhileDebugPaused);

      // Simulation remains frozen during normal update while debug panel stays open
      const laneBefore = scene.actors.find(
        (a) => a.has(LaneObjectComponent) && a.get(LaneObjectComponent).active,
      );
      const laneXBefore = laneBefore?.pos.x ?? 0;
      const timeBefore = debug.getState()?.timeRemainingSec;
      scene.onPreUpdate();
      for (const system of gameSystems) {
        system.onUpdate(50);
      }
      expect(laneBefore?.pos.x).toBe(laneXBefore);
      expect(debug.getState()?.timeRemainingSec).toBe(timeBefore);

      // Closing Debug Panel unfreezes cleanly, hides cursor, and resumes audio
      debug.getActive()?.onPanelOpenChange?.(false);
      expect(debug.getState()?.isDebugPanelPaused).toBe(false);
      expect(canvasStyle.cursor).toBe("none");
      vi.advanceTimersByTime(200);
      expect(createOscillator.mock.calls.length).toBeGreaterThan(oscCountWhileDebugPaused);
      for (const system of gameSystems) {
        system.onUpdate(50);
      }
      expect(laneBefore?.pos.x).not.toBe(laneXBefore);

      // Deactivating while Debug Panel is open resets isDebugPanelPaused so re-activation starts unfrozen
      debug.getActive()?.onPanelOpenChange?.(true);
      expect(debug.getState()?.isDebugPanelPaused).toBe(true);
      scene.onDeactivate();

      scene.onActivate();
      expect(debug.getState()?.isDebugPanelPaused).toBe(false);
      expect(canvasStyle.cursor).toBe("none");

      // fillNextBay fills the final unfilled bay even when a transient fly occupies it
      for (let i = 0; i < HOME_BAY_COUNT - 1; i += 1) {
        expect(debug.invoke("fillNextBay")).toBe(true);
      }
      expect(debug.invoke("spawnFly")).toBe(true);
      expect(debug.invoke("fillNextBay")).toBe(true);
      expect(debug.getState()?.baysFilled).toBe(HOME_BAY_COUNT);

      scene.onDeactivate();
    } finally {
      vi.useRealTimers();
    }
  });
});
