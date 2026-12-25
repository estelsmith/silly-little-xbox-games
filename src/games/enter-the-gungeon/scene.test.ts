import {
  Canvas,
  Scene,
  vec,
  type Engine,
  type ExcaliburGraphicsContext,
  type SceneActivationContext,
} from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../tests/helpers/canvasMock.ts";
import { DebugRegistry } from "../../shared/debug.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputReader,
  type InputSnapshot,
  type RumbleOptions,
} from "../../shared/input.ts";
import type { UiSoundEffects } from "../../shared/types.ts";
import {
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_PROJECTILES,
  MAX_FLOOR_CASINGS,
  MAX_ROOM_PICKUPS,
} from "./constants.ts";
import { createEnterTheGungeonScene } from "./index.ts";

interface ControllableInput {
  readonly reader: InputReader;
  readonly rumbleSpy: ReturnType<typeof vi.fn>;
  setState(
    next: Partial<{
      held: Partial<Record<InputAction, boolean>>;
      justPressed: Partial<Record<InputAction, boolean>>;
      moveX: number;
      moveY: number;
      aimX: number;
      aimY: number;
      gamepadConnected: boolean;
    }>,
  ): void;
  clearEdges(): void;
}

function createControllableInput(): ControllableInput {
  let held = createEmptyActionMap();
  let justPressed = createEmptyActionMap();
  let moveX = 0;
  let moveY = 0;
  let aimX = 0;
  let aimY = 0;
  let gamepadConnected = false;

  const rumbleSpy = vi.fn((_opts?: RumbleOptions) => {});

  const reader: InputReader = {
    getSnapshot: (): InputSnapshot => ({
      held: { ...held },
      justPressed: { ...justPressed },
      moveX,
      moveY,
      aimX,
      aimY,
      gamepadConnected,
    }),
    isHeld: (action: InputAction) => held[action],
    justPressed: (action: InputAction) => justPressed[action],
    rumble: rumbleSpy,
  };

  return {
    reader,
    rumbleSpy,
    setState(next) {
      if (next.held !== undefined) {
        held = { ...createEmptyActionMap(), ...next.held };
      }
      if (next.justPressed !== undefined) {
        justPressed = { ...createEmptyActionMap(), ...next.justPressed };
      }
      if (next.moveX !== undefined) moveX = next.moveX;
      if (next.moveY !== undefined) moveY = next.moveY;
      if (next.aimX !== undefined) aimX = next.aimX;
      if (next.aimY !== undefined) aimY = next.aimY;
      if (next.gamepadConnected !== undefined) gamepadConnected = next.gamepadConnected;
    },
    clearEdges() {
      justPressed = createEmptyActionMap();
    },
  };
}

function createFakeEngine(): {
  readonly engine: Engine;
  readonly canvasStyle: { cursor: string };
  readonly setPointerWorldPos: (x: number, y: number) => void;
} {
  const canvasStyle = { cursor: "default" };
  const primary = { lastWorldPos: vec(640, 360) };
  const engine = {
    drawWidth: 1280,
    drawHeight: 720,
    canvas: { style: canvasStyle },
    input: {
      pointers: {
        primary,
      },
    },
    stats: { currFrame: { actors: { killed: 0 } } },
  } as unknown as Engine;

  return {
    engine,
    canvasStyle,
    setPointerWorldPos(x: number, y: number) {
      primary.lastWorldPos = vec(x, y);
    },
  };
}

function createMockGraphicsContext(): ExcaliburGraphicsContext {
  const noop = (): void => {};
  return {
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
    drawCircle: noop,
    drawLine: noop,
    drawRectangle: noop,
  } as unknown as ExcaliburGraphicsContext;
}

function createMock2DContext(): CanvasRenderingContext2D {
  const noop = (): void => {};
  const fakeGrad = { addColorStop: noop };
  return new Proxy<Record<string, unknown>>(
    {},
    {
      get: (_target, prop) => {
        if (prop === "measureText") {
          return (text: string) => ({
            width: text.length * 8,
            actualBoundingBoxAscent: 10,
            actualBoundingBoxDescent: 3,
          });
        }
        if (prop === "createLinearGradient" || prop === "createRadialGradient") {
          return () => fakeGrad;
        }
        return noop;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

interface UiSoundsSpy extends UiSoundEffects {
  readonly playMoveSpy: ReturnType<typeof vi.fn>;
  readonly playConfirmSpy: ReturnType<typeof vi.fn>;
  readonly playBackSpy: ReturnType<typeof vi.fn>;
}

function createUiSoundsSpy(): UiSoundsSpy {
  const playMoveSpy = vi.fn();
  const playConfirmSpy = vi.fn();
  const playBackSpy = vi.fn();
  return {
    playMove: () => {
      playMoveSpy();
    },
    playConfirm: () => {
      playConfirmSpy();
    },
    playBack: () => {
      playBackSpy();
    },
    playMoveSpy,
    playConfirmSpy,
    playBackSpy,
  };
}

function mountScene(): {
  readonly scene: Scene;
  readonly engine: Engine;
  readonly canvasStyle: { cursor: string };
  readonly setPointerWorldPos: (x: number, y: number) => void;
  readonly input: ControllableInput;
  readonly debug: DebugRegistry;
  readonly returnToLauncher: ReturnType<typeof vi.fn>;
  readonly uiSounds: UiSoundsSpy;
} {
  const input = createControllableInput();
  const debug = new DebugRegistry();
  const returnToLauncher = vi.fn();
  const uiSounds = createUiSoundsSpy();
  const scene = createEnterTheGungeonScene({
    input: input.reader,
    returnToLauncher,
    debug,
    uiSounds,
    getAudioContext: () => null,
  });
  const { engine, canvasStyle, setPointerWorldPos } = createFakeEngine();
  Object.defineProperty(scene, "engine", { configurable: true, value: engine });
  scene.onInitialize(engine);
  scene.onActivate({ engine } as SceneActivationContext<unknown>);
  return {
    scene,
    engine,
    canvasStyle,
    setPointerWorldPos,
    input,
    debug,
    returnToLauncher,
    uiSounds,
  };
}

describe("EnterTheGungeonScene integration & lifecycle", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("activates in Breach character select, cycles Gungeoneers, starts a run, and handles return-to-launcher", () => {
    const { scene, engine, canvasStyle, input, debug, returnToLauncher } = mountScene();

    expect(debug.getActive()?.gameId).toBe("enter-the-gungeon");
    expect(debug.getState()?.phase).toBe("select");
    expect(debug.getState()?.gungeoneer).toBe("marine");
    expect(canvasStyle.cursor).toBe("default");

    // Cycle right -> hunter, left -> marine, left -> pilot
    input.setState({ justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gungeoneer).toBe("hunter");

    input.setState({ justPressed: { left: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gungeoneer).toBe("marine");

    // Cancel from Breach returns to launcher
    input.setState({ justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(returnToLauncher).toHaveBeenCalledOnce();

    // Confirm descends into Chamber 1 playing state with cursor hidden
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");
    expect(debug.getState()?.chamber).toBe(1);
    expect(canvasStyle.cursor).toBe("none");

    scene.onDeactivate({ engine } as SceneActivationContext);
    expect(debug.getActive()).toBeNull();
    expect(canvasStyle.cursor).toBe("default");
  });

  it("enforces 1-frame post-start action guard, supports twin-stick + mouse aim, firing, reloading, dodge roll, blank, weapon swap, and rumble", () => {
    const { scene, engine, setPointerWorldPos, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startGame?.("convict", 1337);
    expect(debug.getState()?.phase).toBe("playing");
    expect(debug.getState()?.gungeoneer).toBe("convict");

    // 1-frame guard suppresses firing & blank on immediate first frame after start
    input.setState({
      held: { triggerRight: true },
      justPressed: { actionTertiary: true, triggerLeft: true },
    });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.bulletCount).toBe(0);
    expect(debug.getState()?.blanks).toBe(2);
    expect(debug.getState()?.isRolling).toBe(false);

    // Frame 2: Right-stick aim updates aimAngle and persists when stick returns to neutral
    input.setState({
      held: {},
      justPressed: {},
      aimX: 0,
      aimY: 1,
    });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.aimAngle).toBeCloseTo(Math.PI / 2, 2);

    // Neutral stick preserves previous gamepad aim angle when pointer has not moved
    input.setState({ aimX: 0, aimY: 0 });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.aimAngle).toBeCloseTo(Math.PI / 2, 2);

    // Moving mouse pointer > 1.5px switches to mouse aim
    const px = Number(debug.getState()?.playerX ?? 480);
    const py = Number(debug.getState()?.playerY ?? 280);
    setPointerWorldPos(px + 120, py);
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.aimAngle).toBeCloseTo(0, 2);

    // Fire gun -> spawns bullets and triggers gamepad rumble
    input.setState({ held: { triggerRight: true }, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(Number(debug.getState()?.bulletCount ?? 0)).toBeGreaterThan(0);
    expect(input.rumbleSpy).toHaveBeenCalled();

    // Reload
    input.setState({ held: {}, justPressed: { actionSecondary: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.isReloading).toBe(true);

    // Swap weapon (Convict has budget-revolver + sawed-off)
    const firstGun = debug.getState()?.activeGun;
    input.setState({ held: {}, justPressed: { bumperRight: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.activeGun).not.toBe(firstGun);

    input.setState({ held: {}, justPressed: { bumperLeft: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.activeGun).toBe(firstGun);

    // Trigger Blank -> decrements blanks and emits rumble
    const blanksBefore = Number(debug.getState()?.blanks ?? 2);
    input.setState({ held: {}, justPressed: { actionTertiary: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.blanks).toBe(blanksBefore - 1);

    // Dodge roll via LT (triggerLeft)
    input.setState({ held: {}, moveX: 1, moveY: 0, justPressed: { triggerLeft: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.isRolling).toBe(true);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("handles full map overlay, pause/resume/return-to-launcher, debug panel pause preservation, and terminal phases", () => {
    const { scene, engine, canvasStyle, input, debug, returnToLauncher } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startRun?.("marine", 4242);
    expect(debug.getState()?.phase).toBe("playing");

    // Open Full Map via D-Pad Up -> cursor restores to default
    input.setState({ justPressed: { dpadUp: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("map");
    expect(canvasStyle.cursor).toBe("default");

    // Navigate & close Full Map via cancel
    input.setState({ justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");
    expect(canvasStyle.cursor).toBe("none");

    // Pause via Menu/Esc -> cursor visible -> Resume via confirm
    input.setState({ justPressed: { pause: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("paused");
    expect(debug.getState()?.isPaused).toBe(true);
    expect(canvasStyle.cursor).toBe("default");

    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");
    expect(canvasStyle.cursor).toBe("none");

    // Debug panel pause is preserved across resetRun and cleared on onDeactivate
    debug.getActive()?.onPanelOpenChange?.(true);
    expect(debug.getState()?.isDebugPanelPaused).toBe(true);
    expect(canvasStyle.cursor).toBe("default");
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    debug.invoke("resetRun");
    expect(debug.getState()?.isDebugPanelPaused).toBe(true);

    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.isDebugPanelPaused).toBe(false);

    // Pause -> ArrowRight + Enter returns to launcher
    input.setState({ justPressed: { pause: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(returnToLauncher).toHaveBeenCalledOnce();

    // Game Over -> confirm restarts run
    actions?.triggerGameOver?.("Bullet King");
    expect(debug.getState()?.isGameOver).toBe(true);
    expect(canvasStyle.cursor).toBe("default");
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    // Victory -> confirm restarts run
    actions?.triggerVictory?.();
    expect(debug.getState()?.isVictory).toBe(true);
    expect(canvasStyle.cursor).toBe("default");
    input.setState({ justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { left: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    scene.onDeactivate({ engine } as SceneActivationContext);
    expect(debug.getActive()).toBeNull();
  });

  it("exercises all GameDebugHandle controls, actions, room teleports, boss fights, and Canvas/onPostDraw rendering", () => {
    const { scene, engine, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    // Breach select action + startRun control
    actions?.selectGungeoneer?.("pilot");
    expect(debug.getState()?.gungeoneer).toBe("pilot");
    expect(debug.invoke("startRun")).toBe(true);
    expect(debug.getState()?.phase).toBe("playing");

    // Controls: freezeSim, stepFrame, godMode, chamber
    expect(debug.invoke("freezeSim", true)).toBe(true);
    expect(debug.getState()?.isSimFrozen).toBe(true);
    expect(debug.invoke("stepFrame")).toBe(true);
    expect(debug.invoke("godMode", true)).toBe(true);
    expect(debug.getState()?.isGodMode).toBe(true);
    expect(debug.invoke("chamber", 2)).toBe(true);
    expect(debug.getState()?.chamber).toBe(2);

    // Room teleports & combat/chest/shop/boss helpers
    expect(debug.invoke("enterCombatRoom")).toBe(true);
    expect(debug.getState()?.roomKind).toBe("combat");
    expect(debug.invoke("flipNearestTable")).toBe(true);
    expect(debug.invoke("triggerBlank")).toBe(true);
    expect(debug.invoke("clearBullets")).toBe(true);
    expect(debug.invoke("clearRoom")).toBe(true);
    expect(debug.getState()?.roomCleared).toBe(true);

    expect(debug.invoke("enterChestRoom")).toBe(true);
    expect(debug.getState()?.roomKind).toBe("chest");

    expect(debug.invoke("enterShopRoom")).toBe(true);
    expect(debug.getState()?.roomKind).toBe("shop");

    expect(debug.invoke("enterBossRoom")).toBe(true);
    expect(debug.getState()?.roomKind).toBe("boss");
    expect(debug.getState()?.bossAlive).toBe(true);

    // Parameterized actions
    actions?.setChamber?.(3);
    expect(debug.getState()?.chamber).toBe(3);
    actions?.enterBossRoom?.();
    actions?.spawnBoss?.();
    actions?.spawnEnemy?.("bullet-kin", 360, 260);
    actions?.giveWeapon?.("ak-47");
    expect(debug.getState()?.activeGun).toBe("ak-47");
    actions?.givePassive?.("fat-bullets");
    actions?.setPlayerPos?.(420, 300);
    actions?.setAimAngle?.(0.5);
    actions?.setResources?.({ halfHearts: 4, armor: 2, blanks: 3, keys: 4, casings: 99 });
    expect(debug.getState()?.casings).toBe(99);
    expect(debug.getState()?.keys).toBe(4);
    expect(debug.getState()?.armor).toBe(2);

    actions?.setInputMode?.("gamepad");
    actions?.setInputMode?.("keyboard");
    actions?.setInputMode?.("auto");
    actions?.setGamepadMode?.(true);
    actions?.setGamepadMode?.(null);

    actions?.teleportToKind?.("entry");
    expect(debug.getState()?.roomKind).toBe("entry");
    actions?.teleportToRoom?.("shop");
    expect(debug.getState()?.roomKind).toBe("shop");
    actions?.teleportToRoom?.(0);
    expect(debug.getState()?.roomId).toBe(0);
    expect(actions?.teleportToKind?.("invalid")).toBe(false);
    expect(actions?.teleportToRoom?.("invalid")).toBe(false);
    expect(actions?.teleportToRoom?.(9999)).toBe(false);

    // Map, Pause, Toggle, Step
    actions?.openMap?.(true);
    expect(debug.getState()?.phase).toBe("map");
    actions?.openMap?.(false);
    expect(debug.getState()?.phase).toBe("playing");
    actions?.setPaused?.(true);
    expect(debug.getState()?.isPaused).toBe(true);
    actions?.togglePause?.();
    expect(debug.getState()?.isPaused).toBe(false);
    actions?.freezeSim?.(false);
    expect(debug.getState()?.isSimFrozen).toBe(false);
    actions?.stepFrame?.(16);

    // Execute every Canvas graphic & onPostDraw callback in the scene to verify zero draw exceptions
    const ctx2d = createMock2DContext();
    const exCtx = createMockGraphicsContext();
    for (const actor of scene.actors) {
      const graphic = actor.graphics.current;
      if (graphic instanceof Canvas) {
        expect(() => {
          graphic.execute(ctx2d);
        }).not.toThrow();
      }
      if (actor.graphics.onPostDraw) {
        expect(() => {
          actor.graphics.onPostDraw?.(exCtx, 16);
        }).not.toThrow();
      }
    }

    // Complete disposal & clean re-activation
    scene.onDeactivate({ engine } as SceneActivationContext);
    expect(scene.actors).toHaveLength(0);
    for (const system of scene.world.systemManager.systems) {
      const q = (
        system as unknown as { readonly query?: { readonly entities: readonly unknown[] } }
      ).query;
      if (q) {
        expect(q.entities).toHaveLength(0);
      }
    }

    // Re-activating rebuilds cleanly without leaking state
    scene.onActivate({ engine } as SceneActivationContext<unknown>);
    expect(scene.actors.length).toBeGreaterThan(0);
    expect(debug.getActive()?.gameId).toBe("enter-the-gungeon");
    expect(debug.getState()?.phase).toBe("select");
    expect(debug.getState()?.isGodMode).toBe(false);
    expect(debug.getState()?.enemyCount).toBe(0);
    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("handles Xbox Menu unpause, Breach/Victory no-duplicate back sound, Breach button focus, Full Map focus, and D-Pad movement isolation", () => {
    const { scene, engine, input, debug, returnToLauncher, uiSounds } = mountScene();
    const actions = debug.getActive()?.actions;

    // Breach: pressing cancel returns to launcher WITHOUT duplicating uiSounds.playBack()
    input.setState({ justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(returnToLauncher).toHaveBeenCalledTimes(1);
    expect(uiSounds.playBackSpy).not.toHaveBeenCalled();

    // Breach: Down focuses Launcher button, Confirm returns to launcher; Left resets focus to Descend
    input.setState({ justPressed: { down: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(returnToLauncher).toHaveBeenCalledTimes(2);

    input.setState({ justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    // Advance past 1-frame guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Subtle right-stick deflection (post-SharedInput deadzone) updates aim without double-deadzone lag
    input.setState({ aimX: 0, aimY: 0.12 });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.aimAngle).toBeCloseTo(Math.PI / 2, 2);

    // Xbox D-Pad weapon-swap (dpadRight + right held, moveX = 0) does NOT twitch player position
    const xBeforeSwap = Number(debug.getState()?.playerX ?? 0);
    input.setState({
      held: { dpadRight: true, right: true },
      justPressed: { dpadRight: true, right: true },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
    });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.playerX).toBe(xBeforeSwap);

    // Xbox Gamepad Menu button (`pause` without `cancel`) both pauses AND resumes cleanly
    input.setState({ held: {}, justPressed: { pause: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("paused");
    input.setState({ held: {}, justPressed: { pause: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    // Full Map in Entry (only 1 visited room): confirm closes cleanly instead of self-warping
    input.setState({ held: {}, justPressed: { dpadUp: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("map");
    input.setState({ held: {}, justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    // Victory: cancel returns to launcher WITHOUT duplicate uiSounds.playBack()
    const playBackBeforeVictory = uiSounds.playBackSpy.mock.calls.length;
    actions?.triggerVictory?.();
    input.setState({ held: {}, justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(returnToLauncher).toHaveBeenCalledTimes(3);
    expect(uiSounds.playBackSpy.mock.calls.length).toBe(playBackBeforeVictory);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("lazily allocates and releases Breach, Boss Intro, and Full Map modal canvases across phases (H2)", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;
    const ctx2d = createMock2DContext();

    const findActor = (name: string) => {
      const found = scene.actors.find((actor) => actor.name === name);
      if (!found) {
        throw new Error(`Expected actor ${name} to exist`);
      }
      return found;
    };

    const selectModalNames = [
      "gungeon-select-header",
      "gungeon-select-card-marine",
      "gungeon-select-card-pilot",
      "gungeon-select-card-convict",
      "gungeon-select-card-hunter",
      "gungeon-select-hints",
    ];

    // In Breach select phase: Breach canvases are attached and draw cleanly; Boss Intro & Map are detached
    expect(debug.getState()?.phase).toBe("select");
    for (const name of selectModalNames) {
      const graphic = findActor(name).graphics.current;
      expect(graphic).toBeInstanceOf(Canvas);
      expect(() => {
        (graphic as Canvas).execute(ctx2d);
      }).not.toThrow();
    }
    expect(findActor("gungeon-boss-intro-ribbon").graphics.current).toBeUndefined();
    expect(findActor("gungeon-map-modal").graphics.current).toBeUndefined();

    // Enter playing phase: all hidden modal canvases are released (detached)
    actions?.startRun?.("marine", 1337);
    expect(debug.getState()?.phase).toBe("playing");
    for (const name of selectModalNames) {
      expect(findActor(name).graphics.current).toBeUndefined();
    }
    expect(findActor("gungeon-boss-intro-ribbon").graphics.current).toBeUndefined();
    expect(findActor("gungeon-map-modal").graphics.current).toBeUndefined();

    // Open Full Map: map modal canvas builds lazily and executes cleanly; closing releases it
    actions?.openMap?.(true);
    expect(debug.getState()?.phase).toBe("map");
    const mapGraphic = findActor("gungeon-map-modal").graphics.current;
    expect(mapGraphic).toBeInstanceOf(Canvas);
    expect(() => {
      (mapGraphic as Canvas).execute(ctx2d);
    }).not.toThrow();

    actions?.openMap?.(false);
    expect(debug.getState()?.phase).toBe("playing");
    expect(findActor("gungeon-map-modal").graphics.current).toBeUndefined();

    // Trigger Boss Intro by walking through the boss door from the adjacent room
    const sim = (
      scene as unknown as {
        readonly sim: {
          readonly floor: {
            readonly rooms: readonly {
              readonly id: number;
              readonly kind: string;
              readonly width: number;
              readonly height: number;
              readonly doors: readonly { readonly dir: string; readonly targetRoomId: number }[];
            }[];
          };
        };
      }
    ).sim;
    const bossRoom = sim.floor.rooms.find((r) => r.kind === "boss");
    if (!bossRoom) {
      throw new Error("Expected boss room");
    }
    const neighbor = sim.floor.rooms.find((r) =>
      r.doors.some((d) => d.targetRoomId === bossRoom.id),
    );
    if (!neighbor) {
      throw new Error("Expected neighbor of boss room");
    }
    const doorToBoss = neighbor.doors.find((d) => d.targetRoomId === bossRoom.id);
    if (!doorToBoss) {
      throw new Error("Expected door to boss room");
    }

    actions?.teleportToRoom?.(neighbor.id);
    actions?.clearRoom?.();
    const doorX =
      doorToBoss.dir === "west"
        ? 44
        : doorToBoss.dir === "east"
          ? neighbor.width - 44
          : neighbor.width * 0.5;
    const doorY =
      doorToBoss.dir === "north"
        ? 60
        : doorToBoss.dir === "south"
          ? neighbor.height - 44
          : (64 + (neighbor.height - 48)) * 0.5;
    actions?.setPlayerPos?.(doorX, doorY);

    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("boss-intro");

    const bossRibbonGraphic = findActor("gungeon-boss-intro-ribbon").graphics.current;
    expect(bossRibbonGraphic).toBeInstanceOf(Canvas);
    expect(() => {
      (bossRibbonGraphic as Canvas).execute(ctx2d);
    }).not.toThrow();

    // Skipping boss intro returns to playing and releases boss ribbon canvas
    input.setState({ held: {}, justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");
    expect(findActor("gungeon-boss-intro-ribbon").graphics.current).toBeUndefined();

    // Re-activating rebuilds Breach canvases cleanly
    scene.onDeactivate({ engine } as SceneActivationContext);
    scene.onActivate({ engine } as SceneActivationContext<unknown>);
    expect(debug.getState()?.phase).toBe("select");
    for (const name of selectModalNames) {
      const graphic = findActor(name).graphics.current;
      expect(graphic).toBeInstanceOf(Canvas);
      expect(() => {
        (graphic as Canvas).execute(ctx2d);
      }).not.toThrow();
    }

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("ignores mouse movement during Pause and Map menus so gamepad aim does not snap on resume (M4)", () => {
    const { scene, engine, setPointerWorldPos, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startRun?.("marine", 1337);
    // Advance past 1-frame guard & establish baseline pointer position
    input.setState({ held: {}, justPressed: {}, aimX: 0, aimY: 1 });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.aimAngle).toBeCloseTo(Math.PI / 2, 2);

    // Return right stick to neutral
    input.setState({ held: {}, justPressed: {}, aimX: 0, aimY: 0 });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.aimAngle).toBeCloseTo(Math.PI / 2, 2);

    // Pause, move mouse far away, then resume with gamepad confirm
    input.setState({ held: {}, justPressed: { pause: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("paused");

    setPointerWorldPos(100, 100);
    scene.onPreUpdate(engine, 16);

    input.setState({ held: {}, justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    // First resumed frame with neutral stick must preserve gamepad aim (not snap to (100, 100))
    input.setState({ held: {}, justPressed: {}, aimX: 0, aimY: 0 });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.aimAngle).toBeCloseTo(Math.PI / 2, 2);

    // Same for Full Map: open map, move mouse far away, close via cancel, verify gamepad aim preserved
    input.setState({ held: {}, justPressed: { dpadUp: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("map");

    setPointerWorldPos(900, 120);
    scene.onPreUpdate(engine, 16);

    input.setState({ held: {}, justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    input.setState({ held: {}, justPressed: {}, aimX: 0, aimY: 0 });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.aimAngle).toBeCloseTo(Math.PI / 2, 2);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("guards against non-finite deltaMs, pointer coordinates, and input axes, and handles rapid deactivate/reactivate cleanly (M1 & M4)", () => {
    const { scene, engine, canvasStyle, setPointerWorldPos, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startRun?.("marine", 1337);
    input.setState({ held: {}, justPressed: {}, aimX: 1, aimY: 0 });
    scene.onPreUpdate(engine, 16);

    // Feed non-finite dt, pointer world pos, move/aim axes, and stepFrame
    setPointerWorldPos(Number.NaN, Number.POSITIVE_INFINITY);
    input.setState({
      held: {},
      justPressed: {},
      moveX: Number.NaN,
      moveY: Number.POSITIVE_INFINITY,
      aimX: Number.NaN,
      aimY: Number.NEGATIVE_INFINITY,
    });
    scene.onPreUpdate(engine, Number.NaN);
    scene.onPreUpdate(engine, Number.POSITIVE_INFINITY);
    scene.onPreUpdate(engine, -100);
    actions?.stepFrame?.(Number.NaN);

    const state = debug.getState();
    expect(Number.isFinite(Number(state?.playerX))).toBe(true);
    expect(Number.isFinite(Number(state?.playerY))).toBe(true);
    expect(Number.isFinite(Number(state?.aimAngle))).toBe(true);

    // Rapid deactivate -> reactivate -> deactivate leaves clean scene & default cursor
    scene.onDeactivate({ engine } as SceneActivationContext);
    scene.onActivate({ engine } as SceneActivationContext<unknown>);
    scene.onDeactivate({ engine } as SceneActivationContext);
    expect(scene.actors).toHaveLength(0);
    expect(debug.getActive()).toBeNull();
    expect(canvasStyle.cursor).toBe("default");
  });

  it("reuses the room Canvas across same-sized room updates with deterministic redraws and reallocates only on dimension changes (H1)", () => {
    const { scene, engine, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startRun?.("marine", 1337);
    const roomActor = scene.actors.find((actor) => actor.name === "gungeon-world-room");
    expect(roomActor).toBeDefined();
    const entryCanvas = roomActor?.graphics.current;
    expect(entryCanvas).toBeInstanceOf(Canvas);

    // Record draw calls across two executions of the same room canvas to verify deterministic RNG
    const recordCrackCalls = (canvas: Canvas): number[] => {
      const coords: number[] = [];
      const noop = (): void => {};
      const fakeGrad = { addColorStop: noop };
      const trackingCtx = new Proxy<Record<string, unknown>>(
        {},
        {
          get: (_target, prop) => {
            if (prop === "moveTo" || prop === "lineTo") {
              return (x: number, y: number) => {
                coords.push(Math.round(x * 100), Math.round(y * 100));
              };
            }
            if (prop === "createLinearGradient" || prop === "createRadialGradient") {
              return () => fakeGrad;
            }
            return noop;
          },
        },
      ) as unknown as CanvasRenderingContext2D;
      canvas.execute(trackingCtx);
      return coords;
    };

    const firstPass = recordCrackCalls(entryCanvas as Canvas);
    const secondPass = recordCrackCalls(entryCanvas as Canvas);
    expect(firstPass.length).toBeGreaterThan(0);
    expect(secondPass).toEqual(firstPass);

    // Same-sized room transitions & lock/clear updates must reuse the exact same Canvas instance
    expect(debug.invoke("enterCombatRoom")).toBe(true);
    expect(roomActor?.graphics.current).toBe(entryCanvas);
    expect(debug.invoke("clearRoom")).toBe(true);
    expect(roomActor?.graphics.current).toBe(entryCanvas);
    expect(debug.invoke("enterShopRoom")).toBe(true);
    expect(roomActor?.graphics.current).toBe(entryCanvas);

    // Entering the larger Boss Room reallocates a Canvas sized for the boss arena,
    // then unlocking the elevator reuses that Boss Room Canvas
    expect(debug.invoke("enterBossRoom")).toBe(true);
    const bossCanvas = roomActor?.graphics.current;
    expect(bossCanvas).toBeInstanceOf(Canvas);
    expect(bossCanvas).not.toBe(entryCanvas);
    expect(debug.invoke("clearRoom")).toBe(true);
    expect(roomActor?.graphics.current).toBe(bossCanvas);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("matches entity renderer pools to simulation caps, renders fresh casings at full opacity before late fade-out, and syncs shop prices with sim.getEffectiveShopPrice (C1, H5, M3)", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startRun?.("marine", 1337);

    // C1: Renderer pools match exported simulation cap constants
    expect(scene.actors.filter((a) => a.name.startsWith("gungeon-projectile-"))).toHaveLength(
      MAX_ACTIVE_PROJECTILES,
    );
    expect(scene.actors.filter((a) => a.name.startsWith("gungeon-enemy-"))).toHaveLength(
      MAX_ACTIVE_ENEMIES,
    );
    expect(scene.actors.filter((a) => a.name.startsWith("gungeon-pickup-"))).toHaveLength(
      MAX_ROOM_PICKUPS,
    );
    expect(scene.actors.filter((a) => a.name.startsWith("gungeon-casing-"))).toHaveLength(
      MAX_FLOOR_CASINGS,
    );

    // Advance past 1-frame start guard, then fire to eject a shell casing
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    input.setState({ held: { triggerRight: true }, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    const casingActor = scene.actors.find((a) => a.name === "gungeon-casing-0");
    expect(casingActor).toBeDefined();
    expect(casingActor?.graphics.isVisible).toBe(true);
    expect(casingActor?.graphics.opacity).toBe(1);

    // Advance casing age into late fade window and verify smooth fade-out
    const sim = (
      scene as unknown as {
        readonly sim: {
          readonly casings: { lifeSec: number }[];
          readonly getCurrentRoom: () => {
            readonly shopItems: readonly { readonly price: number; readonly purchased: boolean }[];
          };
          readonly getEffectiveShopPrice: (item: { readonly price: number }) => number;
        };
      }
    ).sim;
    expect(sim.casings.length).toBeGreaterThan(0);
    if (sim.casings[0]) {
      sim.casings[0].lifeSec = 11;
    }
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(casingActor?.graphics.opacity).toBeLessThan(1);
    expect(casingActor?.graphics.opacity).toBeGreaterThan(0.25);

    if (sim.casings[0]) {
      sim.casings[0].lifeSec = 15;
    }
    scene.onPreUpdate(engine, 16);
    expect(casingActor?.graphics.opacity).toBeCloseTo(0.25, 3);

    // M3: Shop price strip draws exact effective prices (single 20% discount in Chamber 2 with passive)
    actions?.givePassive?.("disarming-personality");
    actions?.setChamber?.(2);
    expect(debug.invoke("enterShopRoom")).toBe(true);
    scene.onPreUpdate(engine, 16);

    const shopActor = scene.actors.find((a) => a.name === "gungeon-shop-prices");
    expect(shopActor?.graphics.isVisible).toBe(true);
    const drawnPrices: string[] = [];
    const noop = (): void => {};
    const priceCtx = new Proxy<Record<string, unknown>>(
      {},
      {
        get: (_target, prop) => {
          if (prop === "fillText") {
            return (text: string) => {
              drawnPrices.push(text);
            };
          }
          return noop;
        },
      },
    ) as unknown as CanvasRenderingContext2D;
    expect(shopActor?.graphics.current).toBeInstanceOf(Canvas);
    (shopActor?.graphics.current as Canvas).execute(priceCtx);

    const expectedPrices = sim
      .getCurrentRoom()
      .shopItems.filter((item) => !item.purchased)
      .map((item) => String(sim.getEffectiveShopPrice(item)));
    expect(drawnPrices).toEqual(expectedPrices);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });
});
