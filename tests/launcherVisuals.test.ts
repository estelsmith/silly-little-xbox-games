import {
  Actor,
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
import { clampProgress, drawXboxLoadingScreen, XboxLoader } from "../src/launcher/xboxLoader.ts";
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

  it("reports real asset progress immediately and completes onAfterLoad with no artificial delay", async () => {
    const ctx = createMockContext2D();
    const { engine } = createFakeEngine();
    const pendingResources = [
      { data: null, isLoaded: false, load: () => Promise.resolve(null) },
      { data: null, isLoaded: false, load: () => Promise.resolve(null) },
    ];
    const loader = new XboxLoader(pendingResources);
    loader.onInitialize(engine);
    expect(loader.canvas.quality).toBe(2);
    expect(loader.canvas.smoothing).toBe(true);
    await loader.onBeforeLoad();

    expect(loader.displayProgress).toBe(0);

    const flagDirtySpy = vi.spyOn(loader.canvas, "flagDirty");
    loader.markResourceComplete();
    loader.onUpdate(engine, 16);
    expect(flagDirtySpy).toHaveBeenCalledOnce();
    expect(loader.displayProgress).toBe(0.5);

    loader.markResourceComplete();
    expect(loader.displayProgress).toBe(1);

    expect(() => {
      loader.onDraw(ctx);
      drawXboxLoadingScreen(ctx, 1280, 720, 0, 0);
      drawXboxLoadingScreen(ctx, 1280, 720, 0.5, 0.75);
      drawXboxLoadingScreen(ctx, 1280, 720, 1, 1.5);
    }).not.toThrow();

    // onAfterLoad resolves immediately on the microtask queue without any setTimeout delay
    vi.useFakeTimers();
    try {
      let finished = false;
      const donePromise = loader.onAfterLoad().then(() => {
        finished = true;
      });
      await Promise.resolve();
      expect(finished).toBe(true);
      await donePromise;
    } finally {
      vi.useRealTimers();
    }

    // onAfterLoad shrinks the loader canvas to release startup memory and can still redraw lazily
    expect(loader.canvas.width).toBe(1);
    expect(loader.canvas.height).toBe(1);
    expect(() => {
      loader.onDraw(ctx);
    }).not.toThrow();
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

    // Deactivating clears startup splash actors/canvases and removes listeners cleanly
    expect(splash.actors.length).toBeGreaterThan(0);
    splash.onDeactivate();
    expect(splash.actors).toHaveLength(0);
    // All world queries are flushed immediately so removed splash actors are not retained
    for (const system of splash.world.systemManager.systems) {
      const q = (
        system as unknown as { readonly query?: { readonly entities: readonly unknown[] } }
      ).query;
      if (q) {
        expect(q.entities).toHaveLength(0);
      }
    }

    // Re-activating lazily rebuilds visuals so confirm & pulse animations continue working
    splash.onActivate({ engine } as SceneActivationContext<unknown>);
    expect(splash.actors).toHaveLength(3);
    input.setJustPressed({ confirm: true });
    splash.onPreUpdate(engine, 16);
    expect(onStart).toHaveBeenCalledTimes(2);
    splash.onDeactivate();
    expect(splash.actors).toHaveLength(0);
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

    // Deactivate releases launcher visuals/actors and re-activate lazily rebuilds them
    launcher.onDeactivate();
    expect(launcher.actors).toHaveLength(0);
    launcher.onActivate();
    expect(launcher.actors.length).toBeGreaterThan(0);
    expect(
      launcher.actors.find((actor) => actor.name === "launcher-card-focus-overlay"),
    ).toBeDefined();
    launcher.onPreUpdate(engine);
    expect(onBeforeLaunch).toHaveBeenCalledTimes(2);
  });

  it("shows a controller-dismissible error banner and plays back sound when onLaunchGame rejects", async () => {
    const input = createControllableInput({ gamepadConnected: false });
    const sounds = new UiSoundPlayer(() => null);
    const playBackSpy = vi.spyOn(sounds, "playBack");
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
      .mockRejectedValueOnce(new Error("Offline chunk error"))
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

    const banner = launcher.actors.find((actor) => actor.name === "launcher-error-banner");
    expect(banner).toBeDefined();
    expect(banner?.graphics.isVisible).toBe(false);

    input.setJustPressed({ confirm: true });
    launcher.onPreUpdate(engine);
    expect(onLaunchGame).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    await Promise.resolve();

    expect(playBackSpy).toHaveBeenCalledOnce();
    expect(banner?.graphics.isVisible).toBe(true);

    // Pressing cancel (B) dismisses the banner without launching
    input.setJustPressed({ cancel: true });
    launcher.onPreUpdate(engine);
    expect(banner?.graphics.isVisible).toBe(false);
    expect(onLaunchGame).toHaveBeenCalledTimes(1);
    expect(playBackSpy).toHaveBeenCalledTimes(2);

    // Confirm launches cleanly afterward
    input.setJustPressed({ confirm: true });
    launcher.onPreUpdate(engine);
    expect(onLaunchGame).toHaveBeenCalledTimes(2);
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

  it("blocks navigation, hover, and clicks while a launch is in-flight, updates selection on card click, and resets lock if launch resolves without deactivating", async () => {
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

    const resolveQueue: (() => void)[] = [];
    const launchedIds: string[] = [];
    const onLaunchGame = vi.fn((game: GameModule) => {
      launchedIds.push(game.id);
      return new Promise<void>((resolve) => {
        resolveQueue.push(resolve);
      });
    });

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

    const cardActors = launcher.actors.filter((actor) => actor.z === 1 || actor.z === 3);
    expect(cardActors).toHaveLength(2);
    const card0 = cardActors[0];
    const card1 = cardActors[1];
    expect(card0?.z).toBe(3);
    expect(card1?.z).toBe(1);

    // Clicking unselected card1 updates its selection visuals immediately and starts launching game-beta
    card1?.emit("pointerdown", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    card1?.emit("pointerup", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);

    expect(card1?.z).toBe(3);
    expect(card0?.z).toBe(1);
    expect(launchedIds).toEqual(["game-beta"]);

    // While in-flight, directional input, hover, and card clicks are all ignored
    input.setJustPressed({ left: true });
    launcher.onPreUpdate(engine);
    expect(card1?.z).toBe(3);

    card0?.emit("pointerenter", {} as never);
    expect(card1?.z).toBe(3);

    card0?.emit("pointerdown", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    card0?.emit("pointerup", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    expect(launchedIds).toEqual(["game-beta"]);

    // When launch resolves without deactivating LauncherScene (e.g., stale generation), lock clears
    resolveQueue.shift()?.();
    await Promise.resolve();
    await Promise.resolve();

    input.setJustPressed({ left: true });
    launcher.onPreUpdate(engine);
    expect(card0?.z).toBe(3);
    expect(card1?.z).toBe(1);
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

  it("renders multi-line wrapped descriptions on compact 2-row launcher cards", () => {
    const fourGames: readonly GameModule[] = [
      {
        id: "g1",
        title: "Game One",
        description:
          "First full multi-line game description covering co-op combat, reloads, perks, and boss encounters.",
        previewImage: "data:image/svg+xml,<svg/>",
        createScene: () => new Scene(),
      },
      {
        id: "g2",
        title: "Game Two",
        description: "Second game description with plenty of helpful gameplay details for players.",
        previewImage: "data:image/svg+xml,<svg/>",
        createScene: () => new Scene(),
      },
      {
        id: "g3",
        title: "Game Three",
        description: "Third game description spanning multiple lines across the compact card.",
        previewImage: "data:image/svg+xml,<svg/>",
        createScene: () => new Scene(),
      },
      {
        id: "g4",
        title: "Game Four",
        description: "Fourth game description rendered on the second row of the launcher grid.",
        previewImage: "data:image/svg+xml,<svg/>",
        createScene: () => new Scene(),
      },
    ];
    const input = createControllableInput({ gamepadConnected: false });
    const sounds = new UiSoundPlayer(() => null);
    const previewImages = new Map<string, ImageSource>(
      fourGames.map((game) => [
        game.id,
        {
          isLoaded: true,
          toSprite: () => new Rectangle({ width: 320, height: 180 }),
        } as unknown as ImageSource,
      ]),
    );
    const launcher = new LauncherScene(fourGames, input.reader, previewImages, sounds);
    const { engine } = createFakeEngine();
    launcher.onInitialize(engine);
    launcher.onActivate();

    const firstCardActor = launcher.actors.find((actor) => actor.z === 3);
    expect(firstCardActor).toBeDefined();
    const drawnLines: string[] = [];
    const baseCtx = createMockContext2D();
    const recordingCtx = new Proxy(baseCtx as unknown as Record<string, unknown>, {
      get(target, prop) {
        if (prop === "measureText") {
          return (text: string) => ({
            width: text.length * 7,
            actualBoundingBoxAscent: 12,
            actualBoundingBoxDescent: 4,
          });
        }
        if (prop === "fillText") {
          return (text: string) => {
            drawnLines.push(text);
          };
        }
        return target[prop as string];
      },
    }) as unknown as CanvasRenderingContext2D;

    const graphic = firstCardActor?.graphics.current;
    expect(graphic).toBeInstanceOf(Canvas);
    if (graphic instanceof Canvas) {
      graphic.execute(recordingCtx);
    }

    // Expect title line + 2–3 wrapped description lines with full text preserved (no 1-line cutoff)
    const descLines = drawnLines.filter((line) => line !== "Game One");
    expect(descLines.length).toBeGreaterThanOrEqual(2);
    expect(descLines.length).toBeLessThanOrEqual(3);
    expect(descLines.join(" ")).toContain("boss encounters.");
  });

  it("uses a 3-row vertical scrolling viewport for 10+ games with full-height cards, scroll chevrons, and offscreen pointer gating", () => {
    const elevenGames: readonly GameModule[] = Array.from({ length: 11 }, (_, idx) => ({
      id: `game-${String(idx + 1)}`,
      title: `Title ${String(idx + 1)}`,
      description:
        "Bullet-hell dungeon action with dodge rolls, flipped tables, blanks, chests, shops, and Chamber bosses.",
      previewImage: "data:image/svg+xml,<svg/>",
      createScene: () => new Scene(),
    }));
    const input = createControllableInput({ gamepadConnected: false });
    const sounds = new UiSoundPlayer(() => null);
    const onLaunchGame = vi.fn().mockResolvedValue(undefined);
    const previewImages = new Map<string, ImageSource>(
      elevenGames.map((game) => [
        game.id,
        {
          isLoaded: true,
          toSprite: () => new Rectangle({ width: 320, height: 180 }),
        } as unknown as ImageSource,
      ]),
    );
    const launcher = new LauncherScene(
      elevenGames,
      input.reader,
      previewImages,
      sounds,
      undefined,
      onLaunchGame,
    );
    const { engine } = createFakeEngine();
    launcher.onInitialize(engine);
    launcher.onActivate();

    const cardActors = launcher.actors.filter((actor) => actor.z === 1 || actor.z === 3);
    expect(cardActors).toHaveLength(11);

    // Rows 1..3 (indices 0..8) are visible at crisp full 3x3 height (~150px) inside safe bounds
    for (let i = 0; i < 9; i += 1) {
      const card = cardActors[i];
      expect(card).toBeDefined();
      expect(card?.graphics.isVisible).toBe(true);
      expect(card?.height).toBeGreaterThanOrEqual(148);
      expect((card?.pos.y ?? 0) - (card?.height ?? 0) / 2).toBeGreaterThanOrEqual(112);
      expect((card?.pos.y ?? 0) + (card?.height ?? 0) / 2).toBeLessThanOrEqual(654);
      const previewChild = card?.children[0];
      expect(previewChild).toBeInstanceOf(Actor);
      if (previewChild instanceof Actor) {
        expect(previewChild.graphics.isVisible).toBe(true);
      }
    }

    // Row 4 (indices 9..10) starts hidden & parked offscreen
    for (let i = 9; i < 11; i += 1) {
      const card = cardActors[i];
      expect(card?.graphics.isVisible).toBe(false);
      expect(card?.pos.y).toBeLessThan(-1000);
      const previewChild = card?.children[0];
      if (previewChild instanceof Actor) {
        expect(previewChild.graphics.isVisible).toBe(false);
      }
    }

    // Offscreen pointer gating: hovering or clicking hidden card 9 does NOT change selection or launch
    const hiddenCard = cardActors[9];
    hiddenCard?.emit("pointerenter", {} as never);
    hiddenCard?.emit("pointerdown", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    hiddenCard?.emit("pointerup", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    expect(cardActors[0]?.z).toBe(3);
    expect(onLaunchGame).not.toHaveBeenCalled();

    // Render pagination indicator canvas at top scroll (down chevron active)
    const indicatorActor = launcher.actors.find(
      (actor) => actor.name === "launcher-pagination-indicator",
    );
    expect(indicatorActor).toBeDefined();
    const indicatorGraphic = indicatorActor?.graphics.current;
    expect(indicatorGraphic).toBeInstanceOf(Canvas);
    if (indicatorGraphic instanceof Canvas) {
      expect(() => {
        indicatorGraphic.execute(createMockContext2D());
      }).not.toThrow();
    }

    // Navigate down 3 rows (0 -> 3 -> 6 -> 9) to scroll viewport to Row 2..4
    for (let step = 0; step < 3; step += 1) {
      input.setJustPressed({ down: true });
      launcher.onPreUpdate(engine);
    }

    // Now Row 1 (0..2) is hidden offscreen, and Row 2..4 (3..10) are visible
    for (let i = 0; i < 3; i += 1) {
      expect(cardActors[i]?.graphics.isVisible).toBe(false);
      expect(cardActors[i]?.pos.y).toBeLessThan(-1000);
    }
    for (let i = 3; i < 11; i += 1) {
      const card = cardActors[i];
      expect(card?.graphics.isVisible).toBe(true);
      expect((card?.pos.y ?? 0) - (card?.height ?? 0) / 2).toBeGreaterThanOrEqual(112);
      expect((card?.pos.y ?? 0) + (card?.height ?? 0) / 2).toBeLessThanOrEqual(654);
    }
    expect(cardActors[9]?.z).toBe(3);

    // Render pagination indicator canvas at bottom scroll (up chevron active)
    if (indicatorGraphic instanceof Canvas) {
      expect(() => {
        indicatorGraphic.execute(createMockContext2D());
      }).not.toThrow();
    }

    // Move right to card 10 (11th game) and click to launch
    input.setJustPressed({ right: true });
    launcher.onPreUpdate(engine);
    expect(cardActors[10]?.z).toBe(3);
    cardActors[10]?.emit("pointerdown", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    cardActors[10]?.emit("pointerup", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    expect(onLaunchGame).toHaveBeenCalledWith(elevenGames[10], engine);

    // Mouse wheel scrolls up to reveal Row 1 and back down to reveal Row 4, cleaning up on deactivate
    const wheelListeners: ((e: WheelEvent) => void)[] = [];
    const origWindow = globalThis.window;
    const mockWin = {
      addEventListener: vi.fn((type: string, cb: (e: WheelEvent) => void) => {
        if (type === "wheel") wheelListeners.push(cb);
      }),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(globalThis, "window", { configurable: true, value: mockWin });
    try {
      launcher.onDeactivate();
      launcher.onActivate();
      expect(mockWin.addEventListener).toHaveBeenCalledWith("wheel", expect.any(Function), {
        passive: true,
      });
      const wheelCards = launcher.actors.filter((actor) => actor.z === 1 || actor.z === 3);
      // On card 10 (row 3), wheel up reveals row 0 (card 0)
      wheelListeners[0]?.({ deltaY: -120 } as WheelEvent);
      expect(wheelCards[0]?.graphics.isVisible).toBe(true);
      // Wheel down reveals row 3 (card 10) again
      wheelListeners[0]?.({ deltaY: 120 } as WheelEvent);
      expect(wheelCards[10]?.graphics.isVisible).toBe(true);
      launcher.onDeactivate();
      expect(mockWin.removeEventListener).toHaveBeenCalledWith("wheel", expect.any(Function));
    } finally {
      Object.defineProperty(globalThis, "window", { configurable: true, value: origWindow });
    }

    // Deactivating and re-activating resets scroll offset cleanly back to row 0
    launcher.onActivate();
    input.setJustPressed({ up: true });
    launcher.onPreUpdate(engine);
    // Focus stays valid and visible after rebuild
    const rebuiltCards = launcher.actors.filter((actor) => actor.z === 1 || actor.z === 3);
    expect(rebuiltCards.some((card) => card.z === 3 && card.graphics.isVisible)).toBe(true);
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
