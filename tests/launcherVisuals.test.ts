import {
  Canvas,
  EventEmitter,
  PointerButton,
  PointerType,
  Rectangle,
  Scene,
  type Engine,
  type ImageSource,
  type SceneActivationContext,
} from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  drawInputStatusPill,
  drawXboxBackdrop,
  drawXboxControllerEmblem,
  drawXboxWordmark,
  getShowcasePanelRect,
} from "../src/launcher/brandArt.ts";
import { LauncherScene } from "../src/launcher/launcherScene.ts";
import { SplashScene } from "../src/launcher/splashScene.ts";
import {
  clampProgress,
  computeDisplayProgress,
  DEFAULT_MIN_LOADING_MS,
  drawXboxLoadingScreen,
  XboxLoader,
} from "../src/launcher/xboxLoader.ts";
import { UiSoundPlayer } from "../src/shared/audio.ts";
import {
  formatBuildStampLines,
  formatBuildTimestamp,
  getWebBuildInfo,
} from "../src/shared/buildInfo.ts";
import type { HostBuildInfo } from "../src/shared/hostBridge.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputReader,
  type InputSnapshot,
} from "../src/shared/input.ts";
import type { GameModule } from "../src/shared/types.ts";
import { traceRoundedRect } from "../src/shared/ui.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

function createMockContext2D(): CanvasRenderingContext2D {
  const noop = (): void => {};
  const fakeGradient = { addColorStop: noop };
  return new Proxy<Record<string, unknown>>(
    {},
    {
      get: (_target, prop) => {
        if (prop === "measureText") {
          return (text: string) => ({
            width: text.length * 10,
            actualBoundingBoxAscent: 12,
            actualBoundingBoxDescent: 4,
          });
        }
        if (prop === "createLinearGradient" || prop === "createRadialGradient") {
          return () => fakeGradient;
        }
        return noop;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

function createControllableInput(
  initial: Partial<{
    gamepadConnected: boolean;
    justPressed: Partial<Record<InputAction, boolean>>;
  }> = {},
): {
  readonly reader: InputReader;
  setGamepadConnected(connected: boolean): void;
  setJustPressed(actions: Partial<Record<InputAction, boolean>>): void;
} {
  let gamepadConnected = initial.gamepadConnected ?? false;
  let justPressed = { ...createEmptyActionMap(), ...initial.justPressed };

  const reader: InputReader = {
    getSnapshot: (): InputSnapshot => ({
      held: createEmptyActionMap(),
      justPressed: { ...justPressed },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected,
    }),
    isHeld: () => false,
    justPressed: (action: InputAction) => justPressed[action],
  };

  return {
    reader,
    setGamepadConnected(connected: boolean): void {
      gamepadConnected = connected;
    },
    setJustPressed(actions: Partial<Record<InputAction, boolean>>): void {
      justPressed = { ...createEmptyActionMap(), ...actions };
    },
  };
}

function createFakeEngine(): {
  readonly engine: Engine;
  readonly pointers: EventEmitter<{ down: unknown; up: unknown }>;
  readonly goToScene: ReturnType<typeof vi.fn>;
} {
  const pointers = new EventEmitter<{ down: unknown; up: unknown }>();
  const goToScene = vi.fn().mockResolvedValue(undefined);
  const engine = {
    drawWidth: 1280,
    drawHeight: 720,
    screen: {
      resolution: { width: 1280, height: 720 },
    },
    input: {
      pointers: {
        primary: pointers,
      },
    },
    goToScene,
  } as unknown as Engine;
  return { engine, pointers, goToScene };
}

describe("Xbox brand artwork & loading screen", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("clamps loader progress cleanly across edge cases", () => {
    expect(clampProgress(0)).toBe(0);
    expect(clampProgress(0.45)).toBe(0.45);
    expect(clampProgress(1)).toBe(1);
    expect(clampProgress(-0.5)).toBe(0);
    expect(clampProgress(2.5)).toBe(1);
    expect(clampProgress(Number.NaN)).toBe(0);
    expect(clampProgress(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("paces display progress smoothly across the 2.5s minimum duration without exceeding actual progress", () => {
    expect(DEFAULT_MIN_LOADING_MS).toBe(2_500);
    expect(computeDisplayProgress(1, 0, 2.5)).toBe(0);
    const midProgress = computeDisplayProgress(1, 1.25, 2.5);
    expect(midProgress).toBeGreaterThan(0.4);
    expect(midProgress).toBeLessThan(0.8);
    // Never exceeds actual loaded progress even if elapsed time is further along
    expect(computeDisplayProgress(0.25, 2.25, 2.5)).toBe(0.25);
    expect(computeDisplayProgress(1, 2.5, 2.5)).toBe(1);
    expect(computeDisplayProgress(0.8, 0, 0)).toBe(0.8);
  });

  it("draws Xbox brand primitives without throwing", () => {
    const ctx = createMockContext2D();

    expect(() => {
      traceRoundedRect(ctx, 10, 10, 120, 60, 12);
      drawXboxBackdrop(ctx, 1280, 720, {
        secondaryGlowX: 640,
        secondaryGlowY: 360,
      });
      drawXboxControllerEmblem(ctx, 320, 320, 1.2, { showAura: true, tileFrame: true });
      drawXboxWordmark(ctx, 480, 220);
      drawXboxWordmark(ctx, 480, 220, { subtitle: "CUSTOM SUBTITLE" });
      drawInputStatusPill(ctx, 260, 42, false);
      drawInputStatusPill(ctx, 260, 42, true);
    }).not.toThrow();

    expect(getShowcasePanelRect(1280, 720)).toEqual({
      x: 170,
      y: 121,
      width: 940,
      height: 356,
    });
  });

  it("renders XboxLoader across 0%, 50%, and 100% progress and marks canvas dirty on update", async () => {
    const ctx = createMockContext2D();
    const { engine } = createFakeEngine();
    const loader = new XboxLoader([], 2_500);
    loader.onInitialize(engine);
    expect(loader.canvas.quality).toBe(2);
    expect(loader.canvas.smoothing).toBe(true);
    await loader.onBeforeLoad();

    expect(loader.displayProgress).toBe(0);

    const flagDirtySpy = vi.spyOn(loader.canvas, "flagDirty");
    loader.onUpdate(engine, 1_250);
    expect(flagDirtySpy).toHaveBeenCalledOnce();
    expect(loader.displayProgress).toBeGreaterThan(0.4);
    expect(loader.displayProgress).toBeLessThan(1);

    loader.onUpdate(engine, 1_250);
    expect(loader.displayProgress).toBe(1);

    expect(() => {
      loader.onDraw(ctx);
      drawXboxLoadingScreen(ctx, 1280, 720, 0, 0);
      drawXboxLoadingScreen(ctx, 1280, 720, 0.5, 0.75);
      drawXboxLoadingScreen(ctx, 1280, 720, 1, 1.5);
    }).not.toThrow();
  });

  it("enforces the minimum loading duration in onAfterLoad", async () => {
    vi.useFakeTimers();
    try {
      const loader = new XboxLoader([], 2_500);
      await loader.onBeforeLoad();

      let finished = false;
      const donePromise = loader.onAfterLoad().then(() => {
        finished = true;
      });

      await vi.advanceTimersByTimeAsync(2_400);
      expect(finished).toBe(false);

      await vi.advanceTimersByTimeAsync(300);
      await donePromise;
      expect(finished).toBe(true);

      // P10: minDurationMs === 0 skips COMPLETE_HOLD_MS immediately
      const zeroLoader = new XboxLoader([], 0);
      await zeroLoader.onBeforeLoad();
      let zeroFinished = false;
      const zeroDone = zeroLoader.onAfterLoad().then(() => {
        zeroFinished = true;
      });
      await Promise.resolve();
      expect(zeroFinished).toBe(true);
      await zeroDone;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("SplashScene lifecycle & input handling", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("initializes Xbox visuals, responds to confirm/pointer, and cleans up pointer listeners", () => {
    const input = createControllableInput({ gamepadConnected: false });
    const sounds = new UiSoundPlayer(() => null);
    const onStart = vi.fn();
    const splash = new SplashScene(input.reader, sounds, onStart);
    const { engine, pointers } = createFakeEngine();

    splash.onInitialize(engine);
    splash.onActivate({ engine } as SceneActivationContext<unknown>);

    // Stray pointerup without pointerdown does not start
    pointers.emit("up", {});
    expect(onStart).not.toHaveBeenCalled();

    // C13: Non-primary mouse button (right-click) does not start SplashScene
    pointers.emit("down", { button: PointerButton.Right, pointerType: PointerType.Mouse });
    pointers.emit("up", { button: PointerButton.Right, pointerType: PointerType.Mouse });
    expect(onStart).not.toHaveBeenCalled();

    // M5: Re-activating without prior deactivate closes old subscriptions instead of leaking duplicates
    splash.onActivate({ engine } as SceneActivationContext<unknown>);

    // Update with gamepad toggling does not throw or trigger start
    splash.onPreUpdate(engine, 16);
    input.setGamepadConnected(true);
    splash.onPreUpdate(engine, 16);
    expect(onStart).not.toHaveBeenCalled();

    // Matched pointerdown -> pointerup starts once
    pointers.emit("down", { button: PointerButton.Left, pointerType: PointerType.Mouse });
    pointers.emit("up", { button: PointerButton.Left, pointerType: PointerType.Mouse });
    expect(onStart).toHaveBeenCalledOnce();

    // Deactivating removes listeners cleanly
    splash.onDeactivate();
    splash.onActivate({ engine } as SceneActivationContext<unknown>);
    input.setJustPressed({ confirm: true });
    splash.onPreUpdate(engine, 16);
    expect(onStart).toHaveBeenCalledTimes(2);
    splash.onDeactivate();
  });
});

describe("LauncherScene navigation & selection", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  const testGames: readonly GameModule[] = [
    {
      id: "game-alpha",
      title: "Alpha",
      description: "First arcade title for launcher tests.",
      previewImage: "data:image/svg+xml,<svg/>",
      createScene: () => new Scene(),
    },
    {
      id: "game-beta",
      title: "Beta",
      description: "Second arcade title for launcher tests.",
      previewImage: "data:image/svg+xml,<svg/>",
      createScene: () => new Scene(),
    },
  ];

  it("navigates between cards with directional input and launches the focused game on confirm", () => {
    const input = createControllableInput({ gamepadConnected: false });
    const sounds = new UiSoundPlayer(() => null);
    const onBeforeLaunch = vi.fn();
    const previewImages = new Map<string, ImageSource>(
      testGames.map((game) => [
        game.id,
        {
          isLoaded: true,
          toSprite: () => new Rectangle({ width: 320, height: 180 }),
        } as unknown as ImageSource,
      ]),
    );
    const launcher = new LauncherScene(
      testGames,
      input.reader,
      previewImages,
      sounds,
      onBeforeLaunch,
    );
    const { engine, goToScene } = createFakeEngine();

    launcher.onInitialize(engine);
    launcher.onActivate();

    // Move selection right from index 0 -> 1
    input.setJustPressed({ right: true });
    launcher.onPreUpdate(engine);

    // Toggle gamepad connection and press confirm to launch game-beta
    input.setGamepadConnected(true);
    input.setJustPressed({ confirm: true });
    launcher.onPreUpdate(engine);

    expect(onBeforeLaunch).toHaveBeenCalledOnce();
    expect(goToScene).toHaveBeenCalledWith("game-beta");

    // C7: Repeated confirm while launch is in-flight does not double-launch
    launcher.onPreUpdate(engine);
    expect(onBeforeLaunch).toHaveBeenCalledOnce();
    expect(goToScene).toHaveBeenCalledOnce();

    // Deactivate + activate resets launch guard
    launcher.onDeactivate();
    launcher.onActivate();
    launcher.onPreUpdate(engine);
    expect(onBeforeLaunch).toHaveBeenCalledTimes(2);
  });

  it("recovers launcher selection guard if onLaunchGame rejects", async () => {
    const input = createControllableInput({ gamepadConnected: false });
    const sounds = new UiSoundPlayer(() => null);
    const previewImages = new Map<string, ImageSource>(
      testGames.map((game) => [
        game.id,
        {
          isLoaded: true,
          toSprite: () => new Rectangle({ width: 320, height: 180 }),
        } as unknown as ImageSource,
      ]),
    );
    const onLaunchGame = vi
      .fn()
      .mockRejectedValueOnce(new Error("Launch failed"))
      .mockResolvedValueOnce(undefined);
    const launcher = new LauncherScene(
      testGames,
      input.reader,
      previewImages,
      sounds,
      undefined,
      onLaunchGame,
    );
    const { engine } = createFakeEngine();
    launcher.onInitialize(engine);
    launcher.onActivate();

    input.setJustPressed({ confirm: true });
    launcher.onPreUpdate(engine);
    expect(onLaunchGame).toHaveBeenCalledTimes(1);

    // Wait for rejection handler to clear isLaunching
    await Promise.resolve();
    await Promise.resolve();

    launcher.onPreUpdate(engine);
    expect(onLaunchGame).toHaveBeenCalledTimes(2);
  });

  it("renders launcher game cards without numbered ARCADE slot labels", () => {
    const input = createControllableInput({ gamepadConnected: false });
    const sounds = new UiSoundPlayer(() => null);
    const previewImages = new Map<string, ImageSource>(
      testGames.map((game) => [
        game.id,
        {
          isLoaded: true,
          toSprite: () => new Rectangle({ width: 320, height: 180 }),
        } as unknown as ImageSource,
      ]),
    );
    const launcher = new LauncherScene(testGames, input.reader, previewImages, sounds);
    const { engine } = createFakeEngine();
    launcher.onInitialize(engine);
    launcher.onActivate();

    const drawnText: string[] = [];
    const baseCtx = createMockContext2D();
    const recordingCtx = new Proxy(baseCtx as unknown as Record<string, unknown>, {
      get(target, prop) {
        if (prop === "fillText") {
          return (text: string) => {
            drawnText.push(text);
          };
        }
        return target[prop as string];
      },
    }) as unknown as CanvasRenderingContext2D;

    for (const actor of launcher.actors) {
      const graphic = actor.graphics.current;
      if (graphic instanceof Canvas) {
        graphic.execute(recordingCtx);
      }
    }

    const joined = drawnText.join("");
    expect(joined).toContain("Alpha");
    expect(joined).toContain("Beta");
    expect(joined).not.toMatch(/ARCADE\s*0?\d/i);
  });

  it("formats web and UWP build stamps and updates the launcher watermark when host-info arrives", () => {
    expect(formatBuildTimestamp("2026-12-06T11:33:00Z", true)).toBe("2026-12-06 11:33am");
    expect(formatBuildTimestamp("2026-12-06T00:05:00Z", true)).toBe("2026-12-06 12:05am");
    expect(formatBuildTimestamp("2026-12-06T12:00:00Z", true)).toBe("2026-12-06 12:00pm");
    expect(formatBuildTimestamp("2026-12-06T23:45:00Z", true)).toBe("2026-12-06 11:45pm");
    expect(formatBuildTimestamp("not-a-date", true)).toBe("");
    expect(formatBuildTimestamp("", true)).toBe("");

    const defaultInfo = getWebBuildInfo();
    expect(defaultInfo.gitHash.length).toBeGreaterThan(0);

    const webOnly = formatBuildStampLines({
      gitHash: "a1b2c3d",
      buildTimeUtc: "2026-12-06T11:33:00Z",
      useUtc: true,
    });
    expect(webOnly).toEqual(["a1b2c3d · 2026-12-06 11:33am"]);

    const withHost = formatBuildStampLines(
      {
        gitHash: "e4f5g6h",
        buildTimeUtc: "2026-12-06T11:45:00Z",
        useUtc: true,
      },
      {
        version: "1.0.1",
        gitHash: "a1b2c3d",
        buildTimeUtc: "2026-12-06T11:33:00Z",
      },
    );
    expect(withHost).toEqual([
      "web  e4f5g6h · 2026-12-06 11:45am",
      "uwp  v1.0.1 · a1b2c3d · 2026-12-06 11:33am",
    ]);

    // LauncherScene renders bottom-right stamp actor and re-flags dirty when host info arrives
    const input = createControllableInput();
    const sounds = new UiSoundPlayer(() => null);
    let currentHost: HostBuildInfo | null = null;
    const previewImages = new Map<string, ImageSource>(
      testGames.map((game) => [
        game.id,
        {
          isLoaded: true,
          toSprite: () => new Rectangle({ width: 320, height: 180 }),
        } as unknown as ImageSource,
      ]),
    );
    const launcher = new LauncherScene(
      testGames,
      input.reader,
      previewImages,
      sounds,
      undefined,
      undefined,
      () => currentHost,
      { gitHash: "e4f5g6h", buildTimeUtc: "2026-12-06T11:45:00Z", useUtc: true },
    );
    const { engine } = createFakeEngine();
    launcher.onInitialize(engine);
    launcher.onActivate();

    const stampActor = launcher.actors.find((a) => a.name === "launcher-build-info");
    expect(stampActor).toBeDefined();
    expect(stampActor?.pos.x ?? 0).toBeGreaterThan(800);
    expect(stampActor?.pos.y ?? 0).toBeGreaterThan(650);

    const canvas = stampActor?.graphics.current;
    expect(canvas).toBeInstanceOf(Canvas);
    if (canvas instanceof Canvas) {
      canvas.flagDirty();
      canvas.rasterize();
      const dirtySpy = vi.spyOn(canvas, "flagDirty");
      launcher.onPreUpdate(engine);
      expect(dirtySpy).not.toHaveBeenCalled();

      currentHost = {
        version: "1.0.1",
        gitHash: "a1b2c3d",
        buildTimeUtc: "2026-12-06T11:33:00Z",
      };
      launcher.onPreUpdate(engine);
      expect(dirtySpy).toHaveBeenCalledOnce();
      canvas.rasterize();
    }
  });
});
