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
  type InputBinding,
  type InputReader,
  type InputSnapshot,
  type RumbleOptions,
} from "../../shared/input.ts";
import type { UiSoundEffects } from "../../shared/types.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import { GungeonAudio } from "./audio.ts";
import { getBiomePalette } from "./biomeArt.ts";
import {
  BREACH_CHAR_SPOTS,
  BREACH_KEEP_DOOR_POS,
  BREACH_ROOM_WIDTH,
  BREACH_UNLOCK_STAND_POS,
} from "./breach.ts";
import { BREACH_UNLOCK_CATALOG } from "./catalog.ts";
import {
  CAMERA_AIM_LEAD_MAX,
  CAMERA_ZOOM_BOSS,
  CAMERA_ZOOM_STANDARD,
  DROP_HOLD_SEC,
  EMPTY_THROW_CHARGE_SEC,
  GUN_WHEEL_HOLD_SEC,
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_PROJECTILES,
  MAX_FLOOR_CASINGS,
  MAX_ROOM_PICKUPS,
} from "./constants.ts";
import { createEnterTheGungeonScene } from "./index.ts";
import { DEFAULT_GUNGEON_RECORDS, loadGungeonRecords, saveGungeonRecords } from "./storage.ts";
import type { BossEncounterId, ChamberNumber, EnemyState } from "./types.ts";

interface ControllableInput {
  readonly reader: InputReader;
  readonly rumbleSpy: ReturnType<typeof vi.fn>;
  readonly setMouseRightAsTriggerLeftSpy: ReturnType<typeof vi.fn>;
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
  const setMouseRightAsTriggerLeftSpy = vi.fn((_enabled: boolean) => {});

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
    setMouseRightAsTriggerLeft: setMouseRightAsTriggerLeftSpy,
  };

  return {
    reader,
    rumbleSpy,
    setMouseRightAsTriggerLeftSpy,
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

interface ChannelUpdate {
  held?: Partial<Record<InputAction, boolean>>;
  justPressed?: Partial<Record<InputAction, boolean>>;
  moveX?: number;
  moveY?: number;
  aimX?: number;
  aimY?: number;
  gamepadConnected?: boolean;
}

interface DualChannelControllableInput {
  readonly reader: InputReader;
  readonly rumbleSpy: ReturnType<typeof vi.fn>;
  readonly setMouseRightAsTriggerLeftSpy: ReturnType<typeof vi.fn>;
  setKeyboard(next: ChannelUpdate): void;
  setGamepad(next: ChannelUpdate): void;
  setConnectedGamepads(indices: readonly number[]): void;
  resetAll(): void;
}

function createDualChannelInput(): DualChannelControllableInput {
  const makeSnapshot = (): InputSnapshot => ({
    held: createEmptyActionMap(),
    justPressed: createEmptyActionMap(),
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    gamepadConnected: false,
  });

  let kbSnap = makeSnapshot();
  let gpSnap = makeSnapshot();
  let connectedIndices: readonly number[] = [];

  const rumbleSpy = vi.fn((_opts?: RumbleOptions) => {});
  const setMouseRightAsTriggerLeftSpy = vi.fn((_enabled: boolean) => {});

  const mergeSnapshots = (): InputSnapshot => {
    const held = createEmptyActionMap();
    const justPressed = createEmptyActionMap();
    for (const key of Object.keys(held) as InputAction[]) {
      held[key] = kbSnap.held[key] || (gpSnap.gamepadConnected && gpSnap.held[key]);
      justPressed[key] =
        kbSnap.justPressed[key] || (gpSnap.gamepadConnected && gpSnap.justPressed[key]);
    }
    return {
      held,
      justPressed,
      moveX: Math.abs(gpSnap.moveX) > 0.01 ? gpSnap.moveX : kbSnap.moveX,
      moveY: Math.abs(gpSnap.moveY) > 0.01 ? gpSnap.moveY : kbSnap.moveY,
      aimX: gpSnap.aimX,
      aimY: gpSnap.aimY,
      gamepadConnected: gpSnap.gamepadConnected || connectedIndices.length > 0,
    };
  };

  const applyUpdate = (cur: InputSnapshot, next: ChannelUpdate): InputSnapshot => ({
    held: next.held !== undefined ? { ...createEmptyActionMap(), ...next.held } : { ...cur.held },
    justPressed:
      next.justPressed !== undefined
        ? { ...createEmptyActionMap(), ...next.justPressed }
        : { ...cur.justPressed },
    moveX: next.moveX ?? cur.moveX,
    moveY: next.moveY ?? cur.moveY,
    aimX: next.aimX ?? cur.aimX,
    aimY: next.aimY ?? cur.aimY,
    gamepadConnected: next.gamepadConnected ?? cur.gamepadConnected,
  });

  const reader: InputReader = {
    getSnapshot: mergeSnapshots,
    getChannelSnapshot: (binding: InputBinding): InputSnapshot => {
      if (binding.kind === "keyboard-mouse") {
        return kbSnap;
      }
      if (binding.index === 0) {
        return gpSnap;
      }
      return makeSnapshot();
    },
    getConnectedGamepadIndices: () => connectedIndices,
    isHeld: (action: InputAction) => mergeSnapshots().held[action],
    justPressed: (action: InputAction) => mergeSnapshots().justPressed[action],
    rumble: rumbleSpy,
    setMouseRightAsTriggerLeft: setMouseRightAsTriggerLeftSpy,
  };

  return {
    reader,
    rumbleSpy,
    setMouseRightAsTriggerLeftSpy,
    setKeyboard(next) {
      kbSnap = applyUpdate(kbSnap, next);
    },
    setGamepad(next) {
      gpSnap = applyUpdate(gpSnap, next);
    },
    setConnectedGamepads(indices) {
      connectedIndices = [...indices];
      gpSnap = { ...gpSnap, gamepadConnected: indices.length > 0 };
    },
    resetAll() {
      kbSnap = makeSnapshot();
      gpSnap = { ...makeSnapshot(), gamepadConnected: connectedIndices.length > 0 };
    },
  };
}

interface FakeWindowHarness {
  readonly dispatch: (type: string, event: Record<string, unknown>) => void;
  readonly getListenerCount: (type?: string) => number;
  readonly storageMap: Map<string, string>;
  readonly restore: () => void;
}

function installFakeWindowAndStorage(): FakeWindowHarness {
  const originalWindow = (globalThis as Record<string, unknown>)["window"];
  const originalLocalStorage = (globalThis as Record<string, unknown>)["localStorage"];
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const storageMap = new Map<string, string>();

  const fakeStorage: Storage = {
    get length() {
      return storageMap.size;
    },
    clear() {
      storageMap.clear();
    },
    getItem(key: string) {
      return storageMap.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(storageMap.keys())[index] ?? null;
    },
    removeItem(key: string) {
      storageMap.delete(key);
    },
    setItem(key: string, value: string) {
      storageMap.set(key, value);
    },
  };

  const fakeWindow = {
    localStorage: fakeStorage,
    addEventListener(type: string, fn: (event: unknown) => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (event: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
  };

  Object.defineProperty(globalThis, "window", { configurable: true, value: fakeWindow });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: fakeStorage });

  return {
    dispatch(type, event) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of set) {
        fn(event);
      }
    },
    getListenerCount(type?: string) {
      if (type !== undefined) {
        return listeners.get(type)?.size ?? 0;
      }
      let total = 0;
      for (const set of listeners.values()) {
        total += set.size;
      }
      return total;
    },
    storageMap,
    restore() {
      Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: originalLocalStorage,
      });
    },
  };
}

function createFakeEngine(): {
  readonly engine: Engine;
  readonly canvasStyle: { cursor: string };
  readonly setPointerWorldPos: (x: number, y: number) => void;
  readonly setPointerScreenPos: (x: number, y: number) => void;
} {
  const canvasStyle = { cursor: "default" };
  const primary = { lastWorldPos: vec(640, 360), lastScreenPos: vec(640, 360) };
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
      primary.lastScreenPos = vec(x, y);
    },
    setPointerScreenPos(x: number, y: number) {
      primary.lastScreenPos = vec(x, y);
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

function mountScene(customInput?: InputReader): {
  readonly scene: Scene;
  readonly engine: Engine;
  readonly canvasStyle: { cursor: string };
  readonly setPointerWorldPos: (x: number, y: number) => void;
  readonly setPointerScreenPos: (x: number, y: number) => void;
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
    input: customInput ?? input.reader,
    returnToLauncher,
    debug,
    uiSounds,
    getAudioContext: () => null,
  });
  const { engine, canvasStyle, setPointerWorldPos, setPointerScreenPos } = createFakeEngine();
  Object.defineProperty(scene, "engine", { configurable: true, value: engine });
  scene.onInitialize(engine);
  scene.onActivate({ engine } as SceneActivationContext<unknown>);
  return {
    scene,
    engine,
    canvasStyle,
    setPointerWorldPos,
    setPointerScreenPos,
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

    // Advance past 1-frame onActivate post-transition guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Cycle right -> hunter, left -> marine
    input.setState({ justPressed: { dpadRight: true, right: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gungeoneer).toBe("hunter");

    input.setState({ justPressed: { dpadLeft: true, left: true } });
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

    // Advance past brief Blank hitstop before starting Dodge Roll
    input.setState({ held: {}, justPressed: {} });
    for (let i = 0; i < 4; i += 1) {
      scene.onPreUpdate(engine, 16);
    }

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

    // Advance past 1-frame post-start guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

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

    // Advance past 1-frame post-map-close guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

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

    // Advance past 1-frame post-resetRun guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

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

    // Advance past 1-frame post-restart guard before triggering Victory
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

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

    // Advance past 1-frame onActivate guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Breach: pressing cancel returns to launcher WITHOUT duplicating uiSounds.playBack()
    input.setState({ justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(returnToLauncher).toHaveBeenCalledTimes(1);
    expect(uiSounds.playBackSpy).not.toHaveBeenCalled();

    // Breach: D-Pad Down focuses Launcher button, Confirm returns to launcher; D-Pad Right resets focus to Descend
    input.setState({ justPressed: { dpadDown: true, down: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(returnToLauncher).toHaveBeenCalledTimes(2);

    input.setState({ justPressed: { dpadRight: true, right: true } });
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

    // Advance past 1-frame post-unpause guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Full Map in Entry (only 1 visited room): confirm closes cleanly instead of self-warping
    input.setState({ held: {}, justPressed: { dpadUp: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("map");
    input.setState({ held: {}, justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    // Advance past 1-frame post-map-close guard before triggering Victory
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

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
      "gungeon-select-inspect",
      "gungeon-select-hints",
    ];

    // In Walkable Breach select phase: Breach HUD canvases are attached and draw cleanly; Boss Intro, Map, Wheel & Ammonomicon are detached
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
    expect(findActor("gungeon-gun-wheel-panel").graphics.current).toBeUndefined();
    expect(findActor("gungeon-ammonomicon-book").graphics.current).toBeUndefined();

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

  it("bounds entity renderer pools to simulation caps, renders fresh and fading casings cleanly, and syncs shop prices with sim.getEffectiveShopPrice (C1, H5, M3)", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;
    const exCtx = createMockGraphicsContext();

    actions?.startRun?.("marine", 1337);

    // C1: Renderer pools stay bounded by exported simulation cap constants (supports both lazy-grow pools and batched renderers)
    expect(
      scene.actors.filter((a) => a.name.startsWith("gungeon-projectile-")).length,
    ).toBeLessThanOrEqual(MAX_ACTIVE_PROJECTILES);
    expect(
      scene.actors.filter((a) => a.name.startsWith("gungeon-enemy-")).length,
    ).toBeLessThanOrEqual(MAX_ACTIVE_ENEMIES);
    expect(
      scene.actors.filter((a) => a.name.startsWith("gungeon-pickup-")).length,
    ).toBeLessThanOrEqual(MAX_ROOM_PICKUPS);
    expect(
      scene.actors.filter((a) => a.name.startsWith("gungeon-casing-")).length,
    ).toBeLessThanOrEqual(MAX_FLOOR_CASINGS);

    // Advance past 1-frame start guard, then fire to eject a shell casing
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    input.setState({ held: { triggerRight: true }, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    const runAllPostDraws = (): void => {
      for (const actor of scene.actors) {
        if (actor.graphics.onPostDraw) {
          expect(() => {
            actor.graphics.onPostDraw?.(exCtx, 16);
          }).not.toThrow();
        }
      }
    };

    const casingActor = scene.actors.find((a) => a.name === "gungeon-casing-0");
    if (casingActor) {
      expect(casingActor.graphics.isVisible).toBe(true);
      expect(casingActor.graphics.opacity).toBe(1);
    } else {
      runAllPostDraws();
    }

    // Advance casing age into late fade window and verify smooth fade-out / clean batched draw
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
    if (casingActor) {
      expect(casingActor.graphics.opacity).toBeLessThan(1);
      expect(casingActor.graphics.opacity).toBeGreaterThan(0.25);
    } else {
      runAllPostDraws();
    }

    if (sim.casings[0]) {
      sim.casings[0].lifeSec = 15;
    }
    scene.onPreUpdate(engine, 16);
    if (casingActor) {
      expect(casingActor.graphics.opacity).toBeCloseTo(0.25, 3);
    } else {
      runAllPostDraws();
    }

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

  it("wires Active Item inputs (dpadLeft, stickLeft vs Shift, Pilot dpadDown cycling), new debug actions, and telemetry", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;
    const ctx2d = createMock2DContext();

    // Start as Pilot (starts with trusty-lockpicks and 2 active item slots)
    actions?.startRun?.("pilot", 1337);
    expect(debug.getState()?.activeItem).toBe("trusty-lockpicks");

    // Advance past 1-frame start guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Give a second active item (molotov) and weapon so we can test Pilot 2-slot cycling & Shift isolation
    actions?.giveWeapon?.("ak-47");
    actions?.giveActiveItem?.("molotov");
    expect(debug.getState()?.activeItem).toBe("molotov");

    // D-Pad Down cycles Pilot's 2 active item slots instead of opening map
    input.setState({ held: {}, justPressed: { dpadDown: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");
    expect(debug.getState()?.activeItem).toBe("trusty-lockpicks");

    // Cycle back to molotov
    input.setState({ held: {}, justPressed: { dpadDown: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.activeItem).toBe("molotov");

    // KBM Shift sets BOTH bumperLeft + stickLeft -> must swap weapon, NOT trigger active item
    const gunBeforeShift = debug.getState()?.activeGun;
    input.setState({ held: {}, justPressed: { bumperLeft: true, stickLeft: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.activeGun).not.toBe(gunBeforeShift);
    expect(debug.getState()?.activeItemCharge).toBe(debug.getState()?.activeItemMaxCharge);

    // D-Pad Left triggers Active Item (molotov drains charge and emits rumble)
    input.rumbleSpy.mockClear();
    input.setState({ held: {}, justPressed: { dpadLeft: true } });
    scene.onPreUpdate(engine, 16);
    expect(Number(debug.getState()?.activeItemCharge)).toBe(0);
    expect(input.rumbleSpy).toHaveBeenCalled();

    // Xbox L3 (stickLeft alone without bumperLeft) also triggers Active Item
    actions?.giveActiveItem?.("potion-of-lead-skin");
    actions?.useActiveItem?.();
    input.setState({ held: {}, justPressed: { stickLeft: true } });
    scene.onPreUpdate(engine, 16);

    // Debug actions: triggerBossIntro (all 3 boss kinds), hide boss HUD during intro, skip via pause/Esc/cancel, spawnBreakable, spawnHazard, Bello strike, savedHearts, secretWall
    actions?.enterBossRoom?.();
    const bossNameActor = scene.actors.find((a) => a.name === "gungeon-hud-boss-name");
    const bossFrameActor = scene.actors.find((a) => a.name === "gungeon-hud-boss-frame");
    const bossFillActor = scene.actors.find((a) => a.name === "gungeon-hud-boss-fill");
    expect(bossNameActor?.graphics.isVisible).toBe(true);
    expect(bossFrameActor?.graphics.isVisible).toBe(true);
    expect(bossFillActor?.graphics.isVisible).toBe(true);
    expect(bossNameActor?.graphics.current).toBeInstanceOf(Canvas);
    (bossNameActor?.graphics.current as Canvas).execute(ctx2d);

    actions?.triggerBossIntro?.("bullet-king");
    expect(debug.getState()?.phase).toBe("boss-intro");
    expect(bossNameActor?.graphics.isVisible).toBe(false);
    expect(bossFrameActor?.graphics.isVisible).toBe(false);
    expect(bossFillActor?.graphics.isVisible).toBe(false);
    const bossRibbon = scene.actors.find((a) => a.name === "gungeon-boss-intro-ribbon");
    expect(bossRibbon?.graphics.current).toBeInstanceOf(Canvas);
    (bossRibbon?.graphics.current as Canvas).execute(ctx2d);

    // Pressing Esc (pause + cancel) skips Boss Intro cleanly instead of opening Pause
    input.setState({ held: {}, justPressed: { pause: true, cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");
    expect(bossNameActor?.graphics.isVisible).toBe(true);
    expect(bossFrameActor?.graphics.isVisible).toBe(true);

    // Advance past 1-frame skip guard, then verify Xbox Start (pause alone) also skips Boss Intro
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    actions?.setGamepadMode?.(true);
    actions?.triggerBossIntro?.("trigger-smiley");
    (bossRibbon?.graphics.current as Canvas).execute(ctx2d);
    input.setState({ held: {}, justPressed: { pause: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    actions?.triggerBossIntro?.("gatling-gull");
    (bossRibbon?.graphics.current as Canvas).execute(ctx2d);

    // Cancel skips Boss Intro cleanly
    input.setState({ held: {}, justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    actions?.spawnBreakable?.("barrel-explosive", 320, 260);
    actions?.spawnBreakable?.("barrel-water", 380, 260);
    actions?.spawnBreakable?.("barrel-poison", 440, 260);
    actions?.spawnBreakable?.("crate", 500, 260);
    actions?.spawnBreakable?.("pot", 560, 260);
    actions?.spawnHazard?.("fire", 320, 300, 60);
    actions?.spawnHazard?.("water", 400, 300, 54);
    actions?.spawnHazard?.("poison", 480, 300, 54);
    actions?.spawnHazard?.("missile-target", 560, 300, 40);
    actions?.setSavedHearts?.(4);
    expect(debug.getState()?.savedHalfHearts).toBe(4);

    actions?.openSecretWall?.();
    actions?.enterShopRoom?.();
    actions?.triggerBelloStrike?.();
    expect(Number(debug.getState()?.belloStrikes)).toBeGreaterThanOrEqual(1);

    const telemetry = actions?.getTelemetry?.() as {
      readonly activeActors: number;
      readonly decalsCount: number;
      readonly summonSigilCount: number;
      readonly roomRedraws: number;
      readonly audioLoadedClips: number;
      readonly audioTotalClips: number;
      readonly cameraZoom: number;
      readonly chamber: ChamberNumber;
      readonly bossEncounter: BossEncounterId;
      readonly corpsesCount: number;
      readonly activeBeamsCount: number;
    };
    expect(telemetry.activeActors).toBeGreaterThan(0);
    expect(telemetry.roomRedraws).toBeGreaterThanOrEqual(1);
    expect(telemetry.audioTotalClips).toBe(AUDIO_ASSET_LIST.length);
    expect(Number(debug.getState()?.audioTotalClips)).toBe(AUDIO_ASSET_LIST.length);
    expect(telemetry.cameraZoom).toBeCloseTo(1.32, 2);
    expect(telemetry.chamber).toBe(1);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("applies tight dynamic camera zoom (1.34 Breach / 1.55 standard / 1.32 shop & boss / 1 on deactivate) and full 5-chamber adaptive audio mood transitions", () => {
    const { scene, engine, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    const getAudioMood = (): string =>
      (scene as unknown as { readonly audio: { readonly currentMood: string } }).audio.currentMood;

    // Walkable Breach select -> 1.34x full-bleed zoom & breach mood
    expect(scene.camera.zoom).toBeCloseTo(1.34, 2);
    expect(getAudioMood()).toBe("breach");

    // Start run in Chamber 1 Entry room -> 1.55x zoom & chamber-1 mood
    actions?.startRun?.("marine", 1337);
    expect(scene.camera.zoom).toBeCloseTo(CAMERA_ZOOM_STANDARD, 2);
    expect(getAudioMood()).toBe("chamber-1");

    // Combat room -> 1.55x zoom & chamber-1 mood
    actions?.enterCombatRoom?.();
    expect(scene.camera.zoom).toBeCloseTo(CAMERA_ZOOM_STANDARD, 2);
    expect(getAudioMood()).toBe("chamber-1");

    // Shop room -> 1.32x framing zoom & shop mood
    actions?.enterShopRoom?.();
    expect(scene.camera.zoom).toBeCloseTo(1.32, 2);
    expect(getAudioMood()).toBe("shop");

    // Boss room -> 1.32x zoom & boss mood
    actions?.enterBossRoom?.();
    expect(scene.camera.zoom).toBeCloseTo(CAMERA_ZOOM_BOSS, 2);
    expect(getAudioMood()).toBe("boss");

    // Clearing boss room transitions music back to Chamber 1 exploration mood
    actions?.clearRoom?.();
    expect(getAudioMood()).toBe("chamber-1");

    // Chambers 2-5 moods + High Dragun dedicated "dragun" boss mood
    actions?.setChamber?.(2);
    expect(getAudioMood()).toBe("chamber-2");
    actions?.setChamber?.(3);
    expect(getAudioMood()).toBe("chamber-3");
    actions?.setChamber?.(4);
    expect(getAudioMood()).toBe("chamber-4");
    actions?.setChamber?.(5);
    expect(getAudioMood()).toBe("chamber-5");
    actions?.enterBossRoom?.();
    expect(scene.camera.zoom).toBeCloseTo(CAMERA_ZOOM_BOSS, 2);
    expect(getAudioMood()).toBe("dragun");

    // Pause / Game Over / Victory -> silent mood
    actions?.setPaused?.(true);
    expect(getAudioMood()).toBe("silent");
    actions?.setPaused?.(false);

    actions?.triggerGameOver?.("High Dragun");
    expect(getAudioMood()).toBe("silent");

    actions?.triggerVictory?.();
    expect(getAudioMood()).toBe("silent");

    // Deactivate resets camera zoom to 1
    scene.onDeactivate({ engine } as SceneActivationContext);
    expect(scene.camera.zoom).toBe(1);
  });

  it("lazily allocates and releases mode-aware KBM/Xbox Pause cards, Ammonomicon scrolls, and renders all HUD & Chamber 1-5 visual states cleanly", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;
    const ctx2d = createMock2DContext();
    const exCtx = createMockGraphicsContext();

    const executeAllSceneGraphics = (): void => {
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
    };

    const findActor = (name: string) => {
      const found = scene.actors.find((actor) => actor.name === name);
      if (!found) {
        throw new Error(`Expected actor ${name} to exist`);
      }
      return found;
    };

    const captureTexts = (canvas: Canvas): string[] => {
      const drawn: string[] = [];
      const noop = (): void => {};
      const fakeGrad = { addColorStop: noop };
      const trackingCtx = new Proxy<Record<string, unknown>>(
        {},
        {
          get: (_target, prop) => {
            if (prop === "fillText") {
              return (text: string) => {
                drawn.push(text);
              };
            }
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
      canvas.execute(trackingCtx);
      return drawn;
    };

    // Execute Walkable Breach courtyard + floating inspect card in both KBM & Xbox modes
    actions?.selectGungeoneer?.("hunter");
    actions?.setGamepadMode?.(false);
    executeAllSceneGraphics();
    const inspectCanvas = findActor("gungeon-select-inspect").graphics.current;
    expect(inspectCanvas).toBeInstanceOf(Canvas);
    const hunterInspectTexts = captureTexts(inspectCanvas as Canvas);
    expect(hunterInspectTexts).toContain("THE HUNTER");
    expect(hunterInspectTexts).toContain("Junior II");
    expect(hunterInspectTexts).toContain("3 Hearts");
    actions?.setGamepadMode?.(true);
    executeAllSceneGraphics();

    // Start as Hunter (spawns Junior II Corgi companion!)
    actions?.startRun?.("hunter", 2026);
    expect(findActor("gungeon-select-header").graphics.current).toBeUndefined();
    expect(findActor("gungeon-select-inspect").graphics.current).toBeUndefined();
    expect(findActor("pause-controls-card").graphics.current).toBeUndefined();
    expect(findActor("pause-tips-card").graphics.current).toBeUndefined();
    expect(findActor("gungeon-ammonomicon-scroll").graphics.current).toBeUndefined();

    // Pause in KBM mode -> cards lazily built -> toggle Xbox mode -> cards rebuilt -> resume -> cards detached
    actions?.setGamepadMode?.(false);
    actions?.setPaused?.(true);
    const kbmControls = findActor("pause-controls-card").graphics.current;
    const kbmTips = findActor("pause-tips-card").graphics.current;
    expect(kbmControls).toBeInstanceOf(Canvas);
    expect(kbmTips).toBeInstanceOf(Canvas);
    (kbmControls as Canvas).execute(ctx2d);
    (kbmTips as Canvas).execute(ctx2d);

    actions?.setGamepadMode?.(true);
    const xboxControls = findActor("pause-controls-card").graphics.current;
    const xboxTips = findActor("pause-tips-card").graphics.current;
    expect(xboxControls).toBeInstanceOf(Canvas);
    expect(xboxControls).not.toBe(kbmControls);
    (xboxControls as Canvas).execute(ctx2d);
    (xboxTips as Canvas).execute(ctx2d);

    actions?.setPaused?.(false);
    expect(findActor("pause-controls-card").graphics.current).toBeUndefined();
    expect(findActor("pause-tips-card").graphics.current).toBeUndefined();

    // Rich HUD stress: 7+ passives (overflow), extra guns (stacked tabs), junk, blanks overflow, active item, boss HP lag
    actions?.giveWeapon?.("ak-47");
    actions?.giveWeapon?.("rpg-launcher");
    actions?.giveWeapon?.("shotgun-full");
    actions?.givePassive?.("scope");
    actions?.givePassive?.("fat-bullets");
    actions?.givePassive?.("shotgun-coffee");
    actions?.givePassive?.("bouncy-bullets");
    actions?.givePassive?.("table-tech-blank");
    actions?.givePassive?.("armor-vest");
    actions?.givePassive?.("omega-bullets");
    actions?.giveActiveItem?.("potion-of-lead-skin");
    actions?.setResources?.({ halfHearts: 5, armor: 3, blanks: 8, keys: 5, casings: 145 });

    // Chamber 1 Chest, Shop (with Bello strikes), Combat (with hazards/breakables/enemies), Boss (with damage lag)
    actions?.enterChestRoom?.();
    executeAllSceneGraphics();

    actions?.enterShopRoom?.();
    actions?.triggerBelloStrike?.();
    executeAllSceneGraphics();

    actions?.enterCombatRoom?.();
    actions?.spawnBreakable?.("barrel-explosive", 340, 260);
    actions?.spawnBreakable?.("barrel-water", 380, 260);
    actions?.spawnHazard?.("fire", 380, 260, 56);
    actions?.spawnHazard?.("poison", 440, 260, 56);
    actions?.spawnHazard?.("water", 500, 260, 56);
    actions?.spawnHazard?.("missile-target", 560, 260, 42);
    actions?.openSecretWall?.();
    actions?.triggerBlank?.();
    actions?.stepFrame?.(16);
    executeAllSceneGraphics();

    actions?.enterBossRoom?.();
    actions?.stepFrame?.(32);
    executeAllSceneGraphics();

    // Chambers 2, 3, 4, and 5 room rendering + Full Map canvas execution
    for (const chamber of [2, 3, 4, 5] as const) {
      actions?.setChamber?.(chamber);
      actions?.enterCombatRoom?.();
      executeAllSceneGraphics();
      actions?.enterBossRoom?.();
      actions?.clearRoom?.();
      executeAllSceneGraphics();
    }

    actions?.openMap?.(true);
    executeAllSceneGraphics();
    actions?.openMap?.(false);

    // Ammonomicon Game Over & Victory Scrolls lazily built with Chamber V Forge label and cleanly released
    actions?.triggerGameOver?.("High Dragun");
    const deathScroll = findActor("gungeon-ammonomicon-scroll").graphics.current;
    expect(deathScroll).toBeInstanceOf(Canvas);
    const deathTexts = captureTexts(deathScroll as Canvas);
    expect(deathTexts).toContain("CH V · FORGE");
    expect(findActor("gungeon-hud-banner").graphics.isVisible).toBe(false);

    input.setState({ held: {}, justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ held: {}, justPressed: { left: true } });
    scene.onPreUpdate(engine, 16);

    actions?.triggerVictory?.();
    const victoryScroll = findActor("gungeon-ammonomicon-scroll").graphics.current;
    expect(victoryScroll).toBeInstanceOf(Canvas);
    const victoryTexts = captureTexts(victoryScroll as Canvas);
    expect(victoryTexts).toContain("CH V · FORGE");
    expect(findActor("gungeon-hud-banner").graphics.isVisible).toBe(false);

    actions?.resetRun?.("marine", 1337);
    expect(findActor("gungeon-ammonomicon-scroll").graphics.current).toBeUndefined();

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("enforces postTransitionInputGuardFrames before modal input & pause/map hotkeys, bakes Walkable Breach courtyard, and keeps Boss music active while room is locked (P2-6, P3-4, P1-3, P1-10)", () => {
    const { scene, engine, input, debug, returnToLauncher } = mountScene();
    const actions = debug.getActive()?.actions;

    // Walkable Breach courtyard bakes cleanly on "select" and releases when descending into Chamber 1
    const roomActor = scene.actors.find((actor) => actor.name === "gungeon-world-room");
    expect(roomActor).toBeDefined();
    const breachCanvas = roomActor?.graphics.current;
    expect(breachCanvas).toBeInstanceOf(Canvas);
    const initialTelemetry = actions?.getTelemetry?.() as { readonly roomRedraws: number };
    expect(initialTelemetry.roomRedraws).toBe(1);

    // P2-6: Frame 1 onActivate guard blocks Breach modal confirm/cancel/cycle
    input.setState({ justPressed: { confirm: true, cancel: true, right: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("select");
    expect(debug.getState()?.gungeoneer).toBe("marine");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Frame 2: Breach confirm now starts run and replaces Breach canvas with Chamber 1 Entry room canvas
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");
    expect(roomActor?.graphics.current).toBeInstanceOf(Canvas);
    expect(roomActor?.graphics.current).not.toBe(breachCanvas);

    // P2-6: Frame 1 after startRun suppresses pause & dpadUp hotkeys
    input.setState({ justPressed: { pause: true, dpadUp: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    // Frame 2: pause opens cleanly -> resume -> Frame 1 after unpause suppresses immediate re-pause
    input.setState({ justPressed: { pause: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("paused");

    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    input.setState({ justPressed: { pause: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    // Frame 2: map opens cleanly -> close -> Frame 1 after close suppresses immediate re-open
    input.setState({ justPressed: { dpadUp: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("map");

    input.setState({ justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    input.setState({ justPressed: { dpadUp: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");

    // P3-4: Boss room music remains "boss" after boss dies if a minion/provoked Chancellor still keeps room.locked === true
    const getAudioMood = (): string =>
      (scene as unknown as { readonly audio: { readonly currentMood: string } }).audio.currentMood;
    actions?.enterBossRoom?.();
    expect(getAudioMood()).toBe("boss");

    const sim = (
      scene as unknown as {
        readonly sim: {
          readonly enemies: { alive: boolean; isBoss: boolean }[];
          readonly getCurrentRoom: () => { locked: boolean };
        };
      }
    ).sim;
    for (const enemy of sim.enemies) {
      if (enemy.isBoss) {
        enemy.alive = false;
      }
    }
    sim.getCurrentRoom().locked = true;
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(getAudioMood()).toBe("boss");

    // Once room unlocks (Chancellor / summons defeated), music transitions to Chamber 1 exploration mood
    sim.getCurrentRoom().locked = false;
    scene.onPreUpdate(engine, 16);
    expect(getAudioMood()).toBe("chamber-1");

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("fast-paths idempotent GungeonAudio.unlock(), avoids duplicate armor-break blank fallback, lazily detaches musicFilter, and guards requestResume context identity (P1-11, P2-4, P2-7, P3-3)", async () => {
    const createMockAudioContext = (initialState: AudioContextState = "running") => {
      let state: AudioContextState = initialState;
      const linearRampSpy = vi.fn();
      const filterDisconnectSpy = vi.fn();
      const createBiquadFilterSpy = vi.fn(() => ({
        type: "lowpass",
        frequency: {
          value: 3200,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: linearRampSpy,
        },
        connect: vi.fn(),
        disconnect: filterDisconnectSpy,
      }));
      const oscillators: { type: OscillatorType; startHz: number; endHz: number }[] = [];
      const createOscillatorSpy = vi.fn(() => {
        const record = { type: "sine" as OscillatorType, startHz: 0, endHz: 0 };
        oscillators.push(record);
        return {
          get type() {
            return record.type;
          },
          set type(val: OscillatorType) {
            record.type = val;
          },
          frequency: {
            setValueAtTime: vi.fn((hz: number) => {
              record.startHz = hz;
            }),
            exponentialRampToValueAtTime: vi.fn((hz: number) => {
              record.endHz = hz;
            }),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          onended: null,
        };
      });
      const closeSpy = vi.fn(() => Promise.resolve());
      let resolveResume: (() => void) | null = null;
      const resumeSpy = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveResume = () => {
              state = "running";
              resolve();
            };
          }),
      );
      const ctx = {
        get state() {
          return state;
        },
        currentTime: 1,
        destination: {},
        createGain: vi.fn(() => ({
          gain: {
            value: 1,
            cancelScheduledValues: vi.fn(),
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: linearRampSpy,
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        })),
        createBiquadFilter: createBiquadFilterSpy,
        createOscillator: createOscillatorSpy,
        createDynamicsCompressor: vi.fn(() => ({
          threshold: { value: 0 },
          knee: { value: 0 },
          ratio: { value: 1 },
          attack: { value: 0 },
          release: { value: 0 },
          connect: vi.fn(),
          disconnect: vi.fn(),
        })),
        createConvolver: vi.fn(() => ({
          buffer: null,
          connect: vi.fn(),
          disconnect: vi.fn(),
        })),
        resume: resumeSpy,
        close: closeSpy,
      } as unknown as AudioContext;
      return {
        ctx,
        linearRampSpy,
        createBiquadFilterSpy,
        filterDisconnectSpy,
        oscillators,
        closeSpy,
        resumeSpy,
        finishResume: () => resolveResume?.(),
      };
    };

    const shared = createMockAudioContext("running");
    const audio = new GungeonAudio(() => shared.ctx);

    // First unlock attaches context (sfxBank may create its reverb filter, NOT fallback musicFilter)
    audio.unlock();
    const filtersAfterUnlock = shared.createBiquadFilterSpy.mock.calls.length;

    // Subsequent unlock() calls while running are fast-path no-ops (0 redundant Web Audio ramps)
    shared.linearRampSpy.mockClear();
    audio.unlock();
    audio.unlock();
    audio.unlock();
    expect(shared.linearRampSpy).not.toHaveBeenCalled();

    // P2-7: blank-blast + player-hit(armorBroken: true) emits only ONE blank sweep (from blank-blast, NOT a second sine sweep in player-hit)
    shared.oscillators.length = 0;
    audio.playEvents([
      { type: "blank-blast", x: 100, y: 100 },
      { type: "player-hit", x: 100, y: 100, armorBroken: true },
    ]);
    const sineSweeps = shared.oscillators.filter((osc) => osc.type === "sine");
    expect(sineSweeps).toHaveLength(1);
    expect(sineSweeps[0]?.startHz).toBe(620);

    // Lazy fallback musicFilter attaches only when starting fallback music, supports slow-mo filter ramps, and disconnects cleanly on stopMusic()
    audio.startMusic();
    expect(shared.createBiquadFilterSpy.mock.calls.length).toBeGreaterThan(filtersAfterUnlock);
    audio.setSlowMo(true);
    audio.setSlowMo(false);
    audio.syncBeamLoop("fire");
    audio.syncBeamLoop("energy");
    audio.syncBeamLoop("water");
    audio.syncBeamLoop(null);
    audio.syncFireLoop(true);
    audio.syncFireLoop(false);
    audio.stopMusic();
    expect(shared.filterDisconnectSpy).toHaveBeenCalledTimes(1);
    // Repeated stopMusic() is a clean no-op
    audio.stopMusic();
    expect(shared.filterDisconnectSpy).toHaveBeenCalledTimes(1);

    audio.dispose();
    // Shared AudioContext must never be closed
    expect(shared.closeSpy).not.toHaveBeenCalled();

    // P3-3: Disposing while an old suspended context resume is in-flight does not clobber a new context's resumePending flag
    const oldSuspended = createMockAudioContext("suspended");
    const newSuspended = createMockAudioContext("suspended");
    let activeCtx: AudioContext = oldSuspended.ctx;
    const swapAudio = new GungeonAudio(() => activeCtx);
    swapAudio.unlock();
    expect(oldSuspended.resumeSpy).toHaveBeenCalledTimes(1);

    swapAudio.dispose();
    activeCtx = newSuspended.ctx;
    swapAudio.unlock();
    expect(newSuspended.resumeSpy).toHaveBeenCalledTimes(1);

    // Resolving the stale old context must NOT clear newSuspended's resumePending
    oldSuspended.finishResume();
    await Promise.resolve();
    await Promise.resolve();
    swapAudio.unlock();
    expect(newSuspended.resumeSpy).toHaveBeenCalledTimes(1);

    newSuspended.finishResume();
    await Promise.resolve();
    await Promise.resolve();
    swapAudio.dispose();
  });

  it("supports Walkable Breach movement, Gungeoneer switch, Ox & Cadence unlock persistence, Ammonomicon lectern, and walking into Chamber 1", () => {
    const win = installFakeWindowAndStorage();
    try {
      const firstUnlock = BREACH_UNLOCK_CATALOG[0];
      if (!firstUnlock) {
        throw new Error("Expected at least one Breach unlock entry");
      }

      // Seed persistent Hegemony credits before activating scene
      saveGungeonRecords({
        ...DEFAULT_GUNGEON_RECORDS,
        hegemonyCredits: firstUnlock.cost + 10,
        unlockedGuns: [],
      });

      const { scene, engine, input, debug } = mountScene();
      const actions = debug.getActive()?.actions;
      const ctx2d = createMock2DContext();
      const exCtx = createMockGraphicsContext();

      expect(debug.getState()?.phase).toBe("select");
      expect(scene.camera.zoom).toBeCloseTo(1.34, 2);

      // Advance past 1-frame onActivate guard
      input.setState({ held: {}, justPressed: {} });
      scene.onPreUpdate(engine, 16);

      // Walk around the Breach courtyard via moveX/moveY
      const startX = Number(debug.getState()?.breachX ?? 0);
      const startY = Number(debug.getState()?.breachY ?? 0);
      input.setState({ moveX: -1, moveY: 0, held: {}, justPressed: {} });
      for (let i = 0; i < 6; i += 1) {
        scene.onPreUpdate(engine, 16);
      }
      expect(Number(debug.getState()?.breachX ?? 0)).toBeLessThan(startX);
      expect(Number(debug.getState()?.breachY ?? 0)).toBeCloseTo(startY, 0);

      // Walk to Hunter's lounge spot and press Interact (E / triggerLeft) to switch active Gungeoneer
      const hunterSpot = BREACH_CHAR_SPOTS.find((s) => s.id === "hunter");
      if (!hunterSpot) {
        throw new Error("Expected Hunter breach spot");
      }
      actions?.setBreachPosition?.(hunterSpot.x, hunterSpot.y);
      input.setState({ moveX: 0, moveY: 0, justPressed: { triggerLeft: true } });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.gungeoneer).toBe("hunter");

      // Walk to Ox & Cadence Hegemony Unlock Stand, inspect, and buy first unlock persistently
      actions?.setBreachPosition?.(BREACH_UNLOCK_STAND_POS.x, BREACH_UNLOCK_STAND_POS.y);
      input.setState({ moveX: 0, moveY: 0, justPressed: {} });
      scene.onPreUpdate(engine, 16);

      const inspectActor = scene.actors.find((a) => a.name === "gungeon-select-inspect");
      expect(inspectActor?.graphics.current).toBeInstanceOf(Canvas);
      (inspectActor?.graphics.current as Canvas).execute(ctx2d);

      input.setState({ justPressed: { triggerLeft: true } });
      scene.onPreUpdate(engine, 16);

      const savedAfterBuy = loadGungeonRecords();
      expect(savedAfterBuy.unlockedGuns).toContain(firstUnlock.gunId);
      expect(savedAfterBuy.hegemonyCredits).toBe(10);

      // Try buying next unlock with insufficient credits -> graceful error notice without negative balance
      const secondUnlock = BREACH_UNLOCK_CATALOG[1];
      if (secondUnlock && secondUnlock.cost > 10) {
        input.setState({ justPressed: { triggerLeft: true } });
        scene.onPreUpdate(engine, 16);
        expect(loadGungeonRecords().hegemonyCredits).toBe(10);
      }

      // Walk to Ammonomicon Lectern opposite Ox & Cadence -> E opens Ammonomicon on "guns" tab, cancel closes
      const lecternX = BREACH_ROOM_WIDTH - BREACH_UNLOCK_STAND_POS.x;
      const lecternY = BREACH_UNLOCK_STAND_POS.y;
      actions?.setBreachPosition?.(lecternX, lecternY);
      input.setState({ justPressed: { triggerLeft: true } });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.ammonomiconOpen).toBe(true);

      input.setState({ justPressed: { cancel: true } });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.ammonomiconOpen).toBe(false);

      // Advance past 1-frame guard after closing Ammonomicon
      input.setState({ held: {}, justPressed: {} });
      scene.onPreUpdate(engine, 16);

      // Render all Breach world, furniture, cast, and FX graphics with zero errors
      for (const actor of scene.actors) {
        if (actor.graphics.current instanceof Canvas) {
          actor.graphics.current.execute(ctx2d);
        }
        actor.graphics.onPostDraw?.(exCtx, 16);
      }

      // Walk into North Keep Archway -> seamlessly descends into Chamber 1 as Hunter!
      actions?.setBreachPosition?.(BREACH_KEEP_DOOR_POS.x, BREACH_KEEP_DOOR_POS.y + 8);
      input.setState({ moveX: 0, moveY: -1, held: {}, justPressed: {} });
      for (let i = 0; i < 6; i += 1) {
        scene.onPreUpdate(engine, 16);
        if (debug.getState()?.phase === "playing") {
          break;
        }
      }
      expect(debug.getState()?.phase).toBe("playing");
      expect(debug.getState()?.chamber).toBe(1);
      expect(debug.getState()?.gungeoneer).toBe("hunter");
      expect(scene.camera.zoom).toBeCloseTo(CAMERA_ZOOM_STANDARD, 2);

      scene.onDeactivate({ engine } as SceneActivationContext);
    } finally {
      win.restore();
    }
  });

  it("drives tight follow camera (1.55x std / 1.32x boss) with smooth aim-lead and room-bounds clamping", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startRun?.("marine", 1337);
    expect(scene.camera.zoom).toBeCloseTo(CAMERA_ZOOM_STANDARD, 2);

    // Place player at room center and aim east -> camera leads positively along +X (bounded by CAMERA_AIM_LEAD_MAX)
    actions?.setPlayerPos?.(480, 280);
    input.setState({ held: {}, justPressed: {}, aimX: 1, aimY: 0 });
    for (let i = 0; i < 20; i += 1) {
      scene.onPreUpdate(engine, 16);
    }
    const camEastX = scene.camera.pos.x;
    expect(camEastX).toBeGreaterThan(480);
    expect(camEastX - 480).toBeLessThanOrEqual(CAMERA_AIM_LEAD_MAX + 2);

    // Aim west -> camera leads negatively along -X
    input.setState({ held: {}, justPressed: {}, aimX: -1, aimY: 0 });
    for (let i = 0; i < 25; i += 1) {
      scene.onPreUpdate(engine, 16);
    }
    const camWestX = scene.camera.pos.x;
    expect(camWestX).toBeLessThan(camEastX);

    // Pin player to top-left corner and aim north-west -> camera clamps cleanly inside room bounds
    actions?.setPlayerPos?.(72, 92);
    input.setState({ held: {}, justPressed: {}, aimX: -1, aimY: -1 });
    for (let i = 0; i < 15; i += 1) {
      scene.onPreUpdate(engine, 16);
    }
    const viewW = 1280 / CAMERA_ZOOM_STANDARD;
    const viewH = 720 / CAMERA_ZOOM_STANDARD;
    expect(scene.camera.pos.x).toBeGreaterThanOrEqual(viewW * 0.5 - 26);
    expect(scene.camera.pos.y).toBeGreaterThanOrEqual(viewH * 0.5 - 20);

    // Enter Boss room -> camera zooms out to 1.32x for wider boss arena framing
    actions?.enterBossRoom?.();
    expect(scene.camera.zoom).toBeCloseTo(CAMERA_ZOOM_BOSS, 2);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("handles Slow-Mo Gun Wheel (Hold LB >= 0.20s -> 0.18x timescale + audio.setSlowMo, tap quick-swap, wheel drop, and Hold D-Pad Down drop)", () => {
    const { scene, engine, canvasStyle, setPointerScreenPos, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;
    const ctx2d = createMock2DContext();

    const audio = (
      scene as unknown as {
        readonly audio: { setSlowMo: (active: boolean) => void };
      }
    ).audio;
    const setSlowMoSpy = vi.spyOn(audio, "setSlowMo");

    actions?.startRun?.("marine", 1337);
    actions?.giveWeapon?.("ak-47");
    actions?.giveWeapon?.("rpg-launcher");
    expect(debug.getState()?.activeGun).toBe("rpg-launcher");

    // Advance past 1-frame guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Short tap (< GUN_WHEEL_HOLD_SEC = 0.20s) -> quick-swaps to previous weapon WITHOUT opening Gun Wheel
    input.setState({ held: { bumperLeft: true }, justPressed: { bumperLeft: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ held: { bumperLeft: true }, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gunWheelOpen).toBe(false);
    expect(debug.getState()?.activeGun).toBe("ak-47");

    // Hold LB >= 0.20s -> opens Slow-Mo Gun Wheel, sets 0.18x timescale, calls audio.setSlowMo(true), lazily allocates wheel canvas
    setSlowMoSpy.mockClear();
    const holdFrames = Math.ceil((GUN_WHEEL_HOLD_SEC + 0.05) / 0.016);
    for (let i = 0; i < holdFrames; i += 1) {
      input.setState({
        held: { bumperLeft: true },
        justPressed: i === 0 ? { bumperLeft: true } : {},
      });
      scene.onPreUpdate(engine, 16);
    }
    expect(debug.getState()?.gunWheelOpen).toBe(true);
    expect(canvasStyle.cursor).toBe("default");
    expect(setSlowMoSpy).toHaveBeenCalledWith(true);

    const sim = (
      scene as unknown as {
        readonly sim: {
          readonly gunWheel: { readonly timescale: number };
          readonly runTimeSec: number;
          readonly getCurrentRoom: () => { readonly pickups: readonly { readonly kind: string }[] };
        };
      }
    ).sim;
    expect(sim.gunWheel.timescale).toBeCloseTo(0.18, 2);

    // Confirm simulation advances at 0.18x slow-mo timescale while wheel is open
    const timeBeforeWheelStep = sim.runTimeSec;
    input.setState({ held: { bumperLeft: true }, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(sim.runTimeSec - timeBeforeWheelStep).toBeCloseTo(0.016 * 0.18, 4);

    // Execute Gun Wheel Canvas in both KBM and Xbox modes
    const wheelPanel = scene.actors.find((a) => a.name === "gungeon-gun-wheel-panel");
    expect(wheelPanel?.graphics.current).toBeInstanceOf(Canvas);
    (wheelPanel?.graphics.current as Canvas).execute(ctx2d);
    actions?.setGamepadMode?.(true);
    (wheelPanel?.graphics.current as Canvas).execute(ctx2d);

    // Navigate wheel slots via right/stick/pointer and drop selected non-starter gun
    const prevSel = Number(debug.getState()?.gunWheelSelectedIndex ?? 0);
    input.setState({ held: { bumperLeft: true }, justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gunWheelSelectedIndex).not.toBe(prevSel);

    // Select slot index 2 (rpg-launcher) via pointer or stepping, then drop from wheel via dpadDown
    setPointerScreenPos(640, 200);
    input.setState({ held: { bumperLeft: true }, justPressed: { dpadDown: true } });
    scene.onPreUpdate(engine, 16);

    // Release LB -> closes wheel, equips selected slot, restores setSlowMo(false), detaches wheel canvas
    setSlowMoSpy.mockClear();
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gunWheelOpen).toBe(false);
    expect(setSlowMoSpy).toHaveBeenCalledWith(false);
    expect(wheelPanel?.graphics.current).toBeUndefined();
    expect(canvasStyle.cursor).toBe("none");

    // Advance past 1-frame post-wheel guard, equip non-starter gun, and Hold D-Pad Down >= 0.55s to drop it!
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    actions?.giveWeapon?.("shotgun-full");
    expect(debug.getState()?.activeGun).toBe("shotgun-full");

    const pickupsBeforeDrop = sim.getCurrentRoom().pickups.length;
    const dropFrames = Math.ceil((DROP_HOLD_SEC + 0.06) / 0.016);
    for (let i = 0; i < dropFrames; i += 1) {
      input.setState({
        held: { dpadDown: true },
        justPressed: i === 0 ? { dpadDown: true } : {},
      });
      scene.onPreUpdate(engine, 16);
    }
    expect(debug.getState()?.activeGun).not.toBe("shotgun-full");
    expect(sim.getCurrentRoom().pickups.length).toBeGreaterThan(pickupsBeforeDrop);
    expect(sim.getCurrentRoom().pickups.some((p) => p.kind === "gun-drop")).toBe(true);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("drives the Interactive Pause Ammonomicon (5 tabs, navigation, Drop Gear, UI foley, lazy canvas release)", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;
    const ctx2d = createMock2DContext();

    const audio = (
      scene as unknown as {
        readonly audio: {
          playUiHover: () => void;
          playUiConfirm: () => void;
          playUiCancel: () => void;
          playPageTurn: () => void;
        };
      }
    ).audio;
    const hoverSpy = vi.spyOn(audio, "playUiHover");
    const confirmSpy = vi.spyOn(audio, "playUiConfirm");
    const cancelSpy = vi.spyOn(audio, "playUiCancel");
    const pageTurnSpy = vi.spyOn(audio, "playPageTurn");

    actions?.startRun?.("marine", 1337);
    actions?.giveWeapon?.("ak-47");
    actions?.giveActiveItem?.("molotov");
    actions?.givePassive?.("fat-bullets");
    actions?.givePassive?.("scope");

    // Advance past 1-frame guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Pause -> press Down to focus Ammonomicon button (index 2) -> Confirm opens Ammonomicon!
    input.setState({ justPressed: { pause: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("paused");

    input.setState({ justPressed: { down: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.ammonomiconOpen).toBe(true);
    expect(pageTurnSpy).toHaveBeenCalled();

    const bookActor = scene.actors.find((a) => a.name === "gungeon-ammonomicon-book");
    expect(bookActor?.graphics.current).toBeInstanceOf(Canvas);

    // Cycle through all 5 tabs (equipment -> guns -> items -> enemies -> bosses -> equipment) and draw every tab!
    for (let t = 0; t < 5; t += 1) {
      (bookActor?.graphics.current as Canvas).execute(ctx2d);
      input.setState({ justPressed: { bumperRight: true } });
      scene.onPreUpdate(engine, 16);
    }
    expect(pageTurnSpy.mock.calls.length).toBeGreaterThanOrEqual(6);

    // Also switch backward via bumperLeft & forward via triggerLeft, and render in Xbox hint mode
    actions?.setGamepadMode?.(true);
    input.setState({ justPressed: { bumperLeft: true } });
    scene.onPreUpdate(engine, 16);
    (bookActor?.graphics.current as Canvas).execute(ctx2d);
    input.setState({ justPressed: { triggerLeft: true } });
    scene.onPreUpdate(engine, 16);
    (bookActor?.graphics.current as Canvas).execute(ctx2d);

    // On Equipment tab: slot 0 is starter marine-sidearm (cannot drop -> cancel foley)
    cancelSpy.mockClear();
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(cancelSpy).toHaveBeenCalled();

    // Move right to ak-47 (slot 1) -> hover foley -> Confirm drops ak-47 onto floor!
    hoverSpy.mockClear();
    confirmSpy.mockClear();
    input.setState({ justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    expect(hoverSpy).toHaveBeenCalled();

    const sim = (
      scene as unknown as {
        readonly sim: {
          readonly player: {
            readonly weapons: readonly { readonly gunId: string }[];
            readonly activeItems: readonly { readonly itemId: string }[];
            readonly passives: readonly string[];
          };
          readonly getCurrentRoom: () => { readonly pickups: readonly { readonly kind: string }[] };
        };
      }
    ).sim;
    expect(sim.player.weapons.some((w) => w.gunId === "ak-47")).toBe(true);

    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(confirmSpy).toHaveBeenCalled();
    expect(sim.player.weapons.some((w) => w.gunId === "ak-47")).toBe(false);
    expect(sim.getCurrentRoom().pickups.some((p) => p.kind === "gun-drop")).toBe(true);

    // Drop Active Item (now at slot 1) and Passive Item via Ammonomicon
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(sim.getCurrentRoom().pickups.some((p) => p.kind === "active-drop")).toBe(true);

    // Navigate right to a non-starter passive (fat-bullets) and drop it
    input.setState({ justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(sim.getCurrentRoom().pickups.some((p) => p.kind === "passive-drop")).toBe(true);

    // Close Ammonomicon via cancel -> canvas is lazily released
    input.setState({ justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.ammonomiconOpen).toBe(false);
    expect(bookActor?.graphics.current).toBeUndefined();

    // Re-open via debug action and verify onDeactivate cleans up cleanly without leaks
    actions?.openAmmonomicon?.("bosses");
    expect(debug.getState()?.ammonomiconOpen).toBe(true);
    expect(bookActor?.graphics.current).toBeInstanceOf(Canvas);
    (bookActor?.graphics.current as Canvas).execute(ctx2d);

    scene.onDeactivate({ engine } as SceneActivationContext);
    expect(scene.actors).toHaveLength(0);
  });

  it("renders all 5 Chamber biome palettes, continuous beams, Sniper sightline, Burn gauge, Cannonbalrog darkness, High Dragun Phase 2, and PixelVfx", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;
    const ctx2d = createMock2DContext();
    const exCtx = createMockGraphicsContext();

    const executeAll = (): void => {
      for (const actor of scene.actors) {
        if (actor.graphics.current instanceof Canvas) {
          expect(() => {
            (actor.graphics.current as Canvas).execute(ctx2d);
          }).not.toThrow();
        }
        if (actor.graphics.onPostDraw) {
          expect(() => {
            actor.graphics.onPostDraw?.(exCtx, 16);
          }).not.toThrow();
        }
      }
    };

    // 1. All 5 Chamber biome palettes have distinct wall styles
    const wallStyles = new Set(
      ([1, 2, 3, 4, 5] as const).map((ch) => getBiomePalette(ch).wallStyle),
    );
    expect(wallStyles.size).toBe(5);

    actions?.startRun?.("marine", 2026);
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // 2. Continuous Beams (Demon Head fire, Proton Backpack curving energy, Mega Douser water) + Melee (Blasphemy / Casey)
    for (const beamGun of ["demon-head", "proton-backpack", "mega-douser"] as const) {
      actions?.giveWeapon?.(beamGun);
      input.setState({ held: { triggerRight: true }, justPressed: { triggerRight: true } });
      scene.onPreUpdate(engine, 16);
      expect(Number(debug.getState()?.activeBeamsCount ?? 0)).toBeGreaterThan(0);
      executeAll();
    }
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // 3. Sniper Shell laser sightline + Burn gauge + Mimic chest + all special rooms (secret, shrine, npc)
    actions?.enterCombatRoom?.();
    actions?.spawnEnemy?.("sniper-shell", 560, 260);
    const sim = (
      scene as unknown as {
        readonly sim: {
          readonly enemies: EnemyState[];
        };
      }
    ).sim;
    const sniper = sim.enemies.find((e) => e.kind === "sniper-shell");
    if (sniper) {
      sniper.sniperSightActive = true;
      sniper.sniperSightX = 480;
      sniper.sniperSightY = 280;
      sniper.telegraphSec = 0.65;
    }
    actions?.triggerBurn?.(0.78);
    expect(Number(debug.getState()?.burnMeter ?? 0)).toBeCloseTo(0.78, 2);
    actions?.setCurse?.(4);
    expect(Number(debug.getState()?.curse ?? 0)).toBe(4);
    actions?.spawnMimicChest?.(440, 260);
    actions?.spawnHazard?.("oil", 360, 280, 48);
    actions?.spawnHazard?.("electric-water", 420, 280, 48);
    actions?.stepFrame?.(16);
    executeAll();

    expect(actions?.enterSecretRoom?.()).toBe(true);
    executeAll();
    actions?.enterShrineRoom?.();
    executeAll();
    actions?.enterNpcRoom?.();
    executeAll();

    // 4. Chamber 3 Cannonbalrog darkness curtain + glowing eyes overlay
    actions?.setChamber?.(3);
    actions?.enterBossRoom?.();
    actions?.spawnBossEncounter?.("cannonbalrog");
    const balrog = sim.enemies.find((e) => e.kind === "cannonbalrog");
    expect(balrog).toBeDefined();
    if (balrog) {
      balrog.darknessSec = 2.4;
      balrog.shellClosed = true;
    }
    actions?.stepFrame?.(16);
    const darknessActor = scene.actors.find((a) => a.name === "gungeon-darkness-spotlight");
    expect(darknessActor?.graphics.isVisible).toBe(true);
    expect(darknessActor?.graphics.current).toBeInstanceOf(Canvas);
    executeAll();

    // Clear darkness -> darkness overlay detaches cleanly
    if (balrog) {
      balrog.darknessSec = 0;
    }
    actions?.stepFrame?.(16);
    expect(darknessActor?.graphics.current).toBeUndefined();

    // 5. Chamber 4 Kill Pillars + Chamber 5 High Dragun Phase 2 safe-pocket & exposed heart
    actions?.setChamber?.(4);
    actions?.enterBossRoom?.();
    actions?.spawnBossEncounter?.("kill-pillars");
    executeAll();

    actions?.setChamber?.(5);
    actions?.enterBossRoom?.();
    actions?.spawnBossEncounter?.("high-dragun");
    actions?.spawnHazard?.("dragun-pocket", 460, 320, 52);
    const dragun = sim.enemies.find((e) => e.kind === "high-dragun");
    expect(dragun).toBeDefined();
    if (dragun) {
      dragun.phase = 2;
      dragun.heartExposedSec = 2.0;
    }
    actions?.stepFrame?.(16);
    executeAll();

    scene.onDeactivate({ engine } as SceneActivationContext);
    expect(scene.actors).toHaveLength(0);
  });

  it("routes dual-channel PC EtG KBM (Space/RMB Roll, E Interact, Tab Map, wheel swap, Ctrl wheel) + Xbox Gamepad parity and restores setMouseRightAsTriggerLeft(true) on deactivate", () => {
    const win = installFakeWindowAndStorage();
    try {
      const dual = createDualChannelInput();
      const { scene, engine, debug } = mountScene(dual.reader);
      const actions = debug.getActive()?.actions;

      // onActivate disables shared RMB->triggerLeft mapping so RMB drives Dodge Roll while E drives Interact
      expect(dual.setMouseRightAsTriggerLeftSpy).toHaveBeenCalledWith(false);
      expect(win.getListenerCount()).toBeGreaterThanOrEqual(5);

      actions?.startRun?.("convict", 1337);
      actions?.giveWeapon?.("ak-47");
      expect(debug.getState()?.activeGun).toBe("ak-47");

      // Advance past 1-frame guard
      dual.resetAll();
      scene.onPreUpdate(engine, 16);

      // KBM Space (kb.justPressed.confirm) triggers Dodge Roll!
      dual.setKeyboard({ moveX: 1, justPressed: { confirm: true } });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.isRolling).toBe(true);

      // Wait for roll to finish
      dual.resetAll();
      for (let i = 0; i < 45; i += 1) {
        scene.onPreUpdate(engine, 16);
      }
      expect(debug.getState()?.isRolling).toBe(false);

      // KBM Right-Click (window mousedown button 2) also triggers Dodge Roll!
      win.dispatch("mousedown", { button: 2 });
      dual.setKeyboard({ moveX: -1 });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.isRolling).toBe(true);

      dual.resetAll();
      for (let i = 0; i < 45; i += 1) {
        scene.onPreUpdate(engine, 16);
      }

      // KBM Mouse Wheel swaps active weapon!
      const gunBeforeWheel = debug.getState()?.activeGun;
      win.dispatch("wheel", { deltaY: 120, deltaX: 0 });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.activeGun).not.toBe(gunBeforeWheel);

      // KBM Tab toggles Full Map open AND closed!
      const preventDefaultSpy = vi.fn();
      win.dispatch("keydown", {
        code: "Tab",
        repeat: false,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        preventDefault: preventDefaultSpy,
      });
      scene.onPreUpdate(engine, 16);
      expect(preventDefaultSpy).toHaveBeenCalledOnce();
      expect(debug.getState()?.phase).toBe("map");

      // Advance past 1-frame guard? Map open does not set guard, Tab closes it cleanly
      win.dispatch("keydown", {
        code: "Tab",
        repeat: false,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        preventDefault: preventDefaultSpy,
      });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.phase).toBe("playing");

      // Advance past 1-frame post-map-close guard
      dual.resetAll();
      scene.onPreUpdate(engine, 16);

      // KBM E (kb.justPressed.triggerLeft) interacts with nearby chest in Chest Room
      actions?.enterChestRoom?.();
      const chestSim = (
        scene as unknown as {
          readonly sim: {
            readonly getCurrentRoom: () => {
              readonly chests: readonly {
                readonly x: number;
                readonly y: number;
                opened: boolean;
              }[];
            };
          };
        }
      ).sim;
      const chest = chestSim.getCurrentRoom().chests[0];
      if (chest) {
        actions?.setResources?.({ keys: 2 });
        actions?.setPlayerPos?.(chest.x, chest.y + 34);
        dual.setKeyboard({ justPressed: { triggerLeft: true } });
        scene.onPreUpdate(engine, 16);
        expect(chest.opened).toBe(true);
      }

      // KBM Hold ControlLeft >= 0.20s opens Slow-Mo Gun Wheel; keyup closes it
      dual.resetAll();
      win.dispatch("keydown", { code: "ControlLeft", repeat: false });
      const holdFrames = Math.ceil((GUN_WHEEL_HOLD_SEC + 0.05) / 0.016);
      for (let i = 0; i < holdFrames; i += 1) {
        scene.onPreUpdate(engine, 16);
      }
      expect(debug.getState()?.gunWheelOpen).toBe(true);
      win.dispatch("keyup", { code: "ControlLeft" });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.gunWheelOpen).toBe(false);

      // Advance past 1-frame post-wheel guard
      dual.resetAll();
      scene.onPreUpdate(engine, 16);

      // Xbox Gamepad Channel Parity: LT / B = Dodge, X = Reload, Y = Blank, RB = Next Gun, D-Pad Up = Map
      dual.setConnectedGamepads([0]);
      const blanksBefore = Number(debug.getState()?.blanks ?? 2);
      dual.setGamepad({ justPressed: { actionTertiary: true } });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.blanks).toBe(blanksBefore - 1);

      // Advance past brief blank hitstop
      dual.resetAll();
      for (let i = 0; i < 4; i += 1) {
        scene.onPreUpdate(engine, 16);
      }

      // Gamepad B (gp.justPressed.cancel) triggers Dodge Roll
      dual.setGamepad({ moveX: 1, justPressed: { cancel: true } });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.isRolling).toBe(true);

      // Gamepad D-Pad Up opens Full Map
      dual.resetAll();
      dual.setGamepad({ justPressed: { dpadUp: true } });
      scene.onPreUpdate(engine, 16);
      expect(debug.getState()?.phase).toBe("map");

      // onDeactivate restores setMouseRightAsTriggerLeft(true) AND detaches all window listeners (0 leaked!)
      scene.onDeactivate({ engine } as SceneActivationContext);
      expect(dual.setMouseRightAsTriggerLeftSpy).toHaveBeenLastCalledWith(true);
      expect(win.getListenerCount()).toBe(0);
      expect(scene.actors).toHaveLength(0);
      expect(debug.getActive()).toBeNull();
    } finally {
      win.restore();
    }
  });

  it("frames Shop room at 1.32x with upward bias so Bello, shelves, counter, map table, and goods stay uncropped and clear of minimap (V-P1-4A)", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startRun?.("marine", 1337);
    actions?.enterShopRoom?.();
    actions?.setPlayerPos?.(400, 396);
    actions?.setAimAngle?.(-Math.PI / 2);

    input.setState({ held: {}, justPressed: {} });
    for (let i = 0; i < 15; i += 1) {
      scene.onPreUpdate(engine, 16);
    }

    expect(scene.camera.zoom).toBeCloseTo(1.32, 2);
    // Horizontally centered on the 960px Shop so the candlelit map table clears the top-right minimap (x < 1116)
    expect(scene.camera.pos.x).toBeCloseTo(480, 1);
    const mapTableRightScreenX = 640 + (832 - scene.camera.pos.x) * scene.camera.zoom;
    expect(mapTableRightScreenX).toBeLessThan(1116);

    // Slight upward vertical bias keeps north shelves & Bello's head uncropped and map table below minimap (y > 138)
    const viewH = 720 / scene.camera.zoom;
    const viewportTopWorldY = scene.camera.pos.y - viewH * 0.5;
    expect(viewportTopWorldY).toBeLessThanOrEqual(4);
    expect(viewportTopWorldY).toBeGreaterThanOrEqual(-1);
    const mapTableTopScreenY = (120 - viewportTopWorldY) * scene.camera.zoom;
    expect(mapTableTopScreenY).toBeGreaterThan(138);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("supports Xbox X / actionPrimary Breach station interact without LT and keeps Breach walking isolated from hero/button cycling (U-P1-1B)", () => {
    const dual = createDualChannelInput();
    dual.setConnectedGamepads([0]);
    const { scene, engine, debug, returnToLauncher } = mountScene(dual.reader);
    const actions = debug.getActive()?.actions;

    // Advance past 1-frame onActivate guard
    dual.resetAll();
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("select");
    expect(debug.getState()?.gungeoneer).toBe("marine");

    // Walking right/up in Breach (moveX/moveY + right/up edges) moves player WITHOUT cycling hero or bottom button focus
    const startX = Number(debug.getState()?.breachX ?? 0);
    const startY = Number(debug.getState()?.breachY ?? 0);
    dual.setGamepad({ moveX: 1, held: { right: true }, justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    expect(Number(debug.getState()?.breachX ?? 0)).toBeGreaterThan(startX);
    expect(debug.getState()?.gungeoneer).toBe("marine");

    dual.setGamepad({ moveX: 0, moveY: -1, held: { up: true }, justPressed: { up: true } });
    scene.onPreUpdate(engine, 16);
    expect(Number(debug.getState()?.breachY ?? 0)).toBeLessThan(startY);
    expect(debug.getState()?.gungeoneer).toBe("marine");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Xbox X (actionSecondary, NO triggerLeft/LT) at Hunter's lounge spot selects Hunter
    const hunterSpot = BREACH_CHAR_SPOTS.find((s) => s.id === "hunter");
    const pilotSpot = BREACH_CHAR_SPOTS.find((s) => s.id === "pilot");
    if (!hunterSpot || !pilotSpot) {
      throw new Error("Expected Hunter and Pilot breach spots");
    }
    actions?.setBreachPosition?.(hunterSpot.x, hunterSpot.y);
    dual.resetAll();
    dual.setGamepad({ justPressed: { actionSecondary: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gungeoneer).toBe("hunter");
    expect(debug.getState()?.phase).toBe("select");

    // actionPrimary (NO triggerLeft/LT) at Pilot's lounge spot selects Pilot
    actions?.setBreachPosition?.(pilotSpot.x, pilotSpot.y);
    dual.resetAll();
    dual.setGamepad({ justPressed: { actionPrimary: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gungeoneer).toBe("pilot");

    // Xbox X at Ammonomicon lectern opens Ammonomicon
    actions?.setBreachPosition?.(
      BREACH_ROOM_WIDTH - BREACH_UNLOCK_STAND_POS.x,
      BREACH_UNLOCK_STAND_POS.y,
    );
    dual.resetAll();
    dual.setGamepad({ justPressed: { actionSecondary: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.ammonomiconOpen).toBe(true);

    // Close Ammonomicon and advance past 1-frame guard
    dual.resetAll();
    dual.setGamepad({ justPressed: { cancel: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.ammonomiconOpen).toBe(false);
    dual.resetAll();
    scene.onPreUpdate(engine, 16);

    // Xbox X at North Keep Door starts Chamber 1 run as Pilot
    actions?.setBreachPosition?.(BREACH_KEEP_DOOR_POS.x, BREACH_KEEP_DOOR_POS.y + 32);
    dual.resetAll();
    dual.setGamepad({ justPressed: { actionSecondary: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");
    expect(debug.getState()?.gungeoneer).toBe("pilot");

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("drops the selected gun on Xbox DPAD-Down without -1 index wrap and prevents stationary mouse hover from hijacking Gun Wheel selection (U-P1-1B)", () => {
    const { scene, engine, setPointerScreenPos, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startRun?.("marine", 1337);
    actions?.giveWeapon?.("ak-47");
    actions?.giveWeapon?.("rpg-launcher");
    // Weapons: [0: marine-sidearm, 1: ak-47, 2: rpg-launcher (active)]
    expect(debug.getState()?.activeGun).toBe("rpg-launcher");

    // Advance past 1-frame post-start guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Open Gun Wheel via LB hold, read Slot 0 screen center, then reopen with mouse parked directly over Slot 0
    actions?.openGunWheel?.(true);
    const slot0Actor = scene.actors.find((a) => a.name === "gungeon-gun-wheel-sprite-0");
    if (!slot0Actor) {
      throw new Error("Expected gungeon-gun-wheel-sprite-0 actor");
    }
    const slot0X = slot0Actor.pos.x;
    const slot0Y = slot0Actor.pos.y + 4;
    actions?.openGunWheel?.(false);

    // Park stationary mouse directly over Slot 0 BEFORE opening the wheel
    setPointerScreenPos(slot0X, slot0Y);
    actions?.openGunWheel?.(true);
    expect(debug.getState()?.gunWheelOpen).toBe(true);
    expect(debug.getState()?.gunWheelSelectedIndex).toBe(2);

    // Idle frame with stationary mouse over Slot 0 must NOT hijack selection away from Slot 2
    input.setState({ held: { bumperLeft: true }, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gunWheelSelectedIndex).toBe(2);

    // Step left (2 -> 1 = ak-47) and hold idle another frame: stationary mouse over Slot 0 must NOT hijack back to 0!
    input.setState({ held: { bumperLeft: true }, justPressed: { left: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gunWheelSelectedIndex).toBe(1);

    input.setState({ held: { bumperLeft: true }, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gunWheelSelectedIndex).toBe(1);

    // Simulate Xbox DPAD Down (sets BOTH dpadDown AND down in SharedInput!) while Slot 1 (ak-47) is selected
    const sim = (
      scene as unknown as {
        readonly sim: {
          readonly player: { readonly weapons: readonly { readonly gunId: string }[] };
          readonly getCurrentRoom: () => { readonly pickups: readonly { readonly kind: string }[] };
        };
      }
    ).sim;
    input.setState({
      held: { bumperLeft: true, dpadDown: true, down: true },
      justPressed: { dpadDown: true, down: true },
    });
    scene.onPreUpdate(engine, 16);

    // Must drop Slot 1 (ak-47) directly without wrapping -1 onto Slot 0 starter gun!
    expect(sim.player.weapons.some((w) => w.gunId === "ak-47")).toBe(false);
    expect(sim.player.weapons.some((w) => w.gunId === "rpg-launcher")).toBe(true);
    expect(sim.getCurrentRoom().pickups.some((p) => p.kind === "gun-drop")).toBe(true);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("hides the corner minimap while Full Map is open and routes DPAD-Down to teleporter navigation instead of closing Full Map (U-P1-3C)", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    actions?.startRun?.("marine", 1337);
    actions?.enterChestRoom?.();
    actions?.enterShopRoom?.();
    actions?.teleportToKind?.("entry");

    const minimapActor = scene.actors.find((a) => a.name === "gungeon-hud-minimap");
    expect(minimapActor?.graphics.isVisible).toBe(true);

    // Advance past 1-frame guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Open Full Map via D-Pad Up -> corner minimap hides so two maps are never shown simultaneously
    input.setState({ justPressed: { dpadUp: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("map");
    expect(minimapActor?.graphics.isVisible).toBe(false);

    // Xbox DPAD Down (sets BOTH dpadDown AND down) navigates teleporters instead of closing Full Map
    const roomBefore = debug.getState()?.roomId;
    input.setState({ justPressed: { dpadDown: true, down: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("map");
    expect(minimapActor?.graphics.isVisible).toBe(false);

    // Confirm warps to the navigated teleporter room and restores the corner minimap
    input.setState({ justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.phase).toBe("playing");
    expect(debug.getState()?.roomId).not.toBe(roomBefore);
    expect(minimapActor?.graphics.isVisible).toBe(true);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("cancels charge-gun and empty-gun-throw charges when opening Slow-Mo Gun Wheel so weapons never misfire or throw (C-04B)", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    const sim = (
      scene as unknown as {
        readonly sim: {
          readonly player: {
            chargeSec: number;
            emptyThrowChargeSec: number;
            readonly weapons: { readonly gunId: string; clip: number; reserve: number }[];
            readonly activeWeaponIndex: number;
          };
        };
      }
    ).sim;

    actions?.startRun?.("marine", 1337);
    actions?.giveWeapon?.("megahand");
    expect(debug.getState()?.activeGun).toBe("megahand");

    // Advance past 1-frame guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Charge Megahand while holding fire
    for (let i = 0; i < 6; i += 1) {
      input.setState({
        held: { triggerRight: true },
        justPressed: i === 0 ? { triggerRight: true } : {},
      });
      scene.onPreUpdate(engine, 16);
    }
    expect(sim.player.chargeSec).toBeGreaterThan(0);
    expect(debug.getState()?.bulletCount).toBe(0);

    // Hold LB >= GUN_WHEEL_HOLD_SEC while still holding fire -> opening Gun Wheel clears chargeSec and fires 0 shots
    const holdFrames = Math.ceil((GUN_WHEEL_HOLD_SEC + 0.05) / 0.016);
    for (let i = 0; i < holdFrames; i += 1) {
      input.setState({
        held: { triggerRight: true, bumperLeft: true },
        justPressed: i === 0 ? { bumperLeft: true } : {},
      });
      scene.onPreUpdate(engine, 16);
    }
    expect(debug.getState()?.gunWheelOpen).toBe(true);
    expect(sim.player.chargeSec).toBe(0);
    expect(debug.getState()?.bulletCount).toBe(0);

    // Extra slow-mo frames while wheel stays open and closing wheel must still emit 0 bullets
    for (let i = 0; i < 4; i += 1) {
      input.setState({ held: { bumperLeft: true }, justPressed: {} });
      scene.onPreUpdate(engine, 16);
    }
    expect(debug.getState()?.bulletCount).toBe(0);

    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);
    expect(debug.getState()?.gunWheelOpen).toBe(false);
    expect(debug.getState()?.bulletCount).toBe(0);

    // Advance past 1-frame post-wheel guard, then test empty-gun throw cancellation
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    actions?.giveWeapon?.("ak-47");
    const akSlot = sim.player.weapons[sim.player.activeWeaponIndex];
    expect(akSlot?.gunId).toBe("ak-47");
    if (akSlot) {
      akSlot.clip = 0;
      akSlot.reserve = 0;
    }

    // Charge empty-gun throw up to threshold, then open Gun Wheel
    sim.player.emptyThrowChargeSec = EMPTY_THROW_CHARGE_SEC + 0.02;
    actions?.openGunWheel?.(true);
    expect(debug.getState()?.gunWheelOpen).toBe(true);
    expect(sim.player.emptyThrowChargeSec).toBe(0);

    for (let i = 0; i < 4; i += 1) {
      input.setState({ held: { bumperLeft: true }, justPressed: {} });
      scene.onPreUpdate(engine, 16);
    }
    expect(sim.player.weapons.some((w) => w.gunId === "ak-47")).toBe(true);
    expect(debug.getState()?.bulletCount).toBe(0);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("blocks dropping weapons, active items, or passives from the Breach Ammonomicon (C-05)", () => {
    const { scene, engine, input, debug } = mountScene();
    const actions = debug.getActive()?.actions;

    const sim = (
      scene as unknown as {
        readonly sim: {
          readonly player: {
            readonly weapons: readonly { readonly gunId: string }[];
            readonly activeItems: readonly { readonly itemId: string }[];
          };
          readonly getCurrentRoom: () => { readonly pickups: readonly { readonly kind: string }[] };
        };
      }
    ).sim;

    // Select Hunter in Breach (has 2 starting guns: rusty-sidearm + crossbow)
    actions?.selectGungeoneer?.("hunter");
    expect(debug.getState()?.phase).toBe("select");
    expect(sim.player.weapons.map((w) => w.gunId)).toEqual(["rusty-sidearm", "crossbow"]);

    // Advance past 1-frame onActivate guard
    input.setState({ held: {}, justPressed: {} });
    scene.onPreUpdate(engine, 16);

    // Open Breach Ammonomicon on Equipment tab, select Crossbow (slot 1), press Drop (confirm)
    actions?.openAmmonomicon?.("equipment");
    expect(debug.getState()?.ammonomiconOpen).toBe(true);
    input.setState({ held: {}, justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ held: {}, justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);

    // Crossbow must NOT be dropped onto Chamber 1's floor while in Breach
    expect(sim.player.weapons.map((w) => w.gunId)).toEqual(["rusty-sidearm", "crossbow"]);
    expect(sim.getCurrentRoom().pickups).toHaveLength(0);

    // Also verify Marine's active item (supply-drop) cannot be dropped from Breach Ammonomicon
    actions?.closeAmmonomicon?.();
    actions?.selectGungeoneer?.("marine");
    expect(sim.player.activeItems.map((a) => a.itemId)).toEqual(["supply-drop"]);
    actions?.openAmmonomicon?.("equipment");
    input.setState({ held: {}, justPressed: { right: true } });
    scene.onPreUpdate(engine, 16);
    input.setState({ held: {}, justPressed: { confirm: true } });
    scene.onPreUpdate(engine, 16);

    expect(sim.player.activeItems.map((a) => a.itemId)).toEqual(["supply-drop"]);
    expect(sim.getCurrentRoom().pickups).toHaveLength(0);

    scene.onDeactivate({ engine } as SceneActivationContext);
  });

  it("cycles Pilot active items without skipping a simulation frame or leaking pendingRmbDodge (C-10)", () => {
    const win = installFakeWindowAndStorage();
    try {
      const { scene, engine, input, debug } = mountScene();
      const actions = debug.getActive()?.actions;

      const sim = (
        scene as unknown as {
          readonly sim: { readonly runTimeSec: number };
        }
      ).sim;

      actions?.startRun?.("pilot", 1337);
      actions?.giveActiveItem?.("molotov");
      expect(debug.getState()?.activeItem).toBe("molotov");

      // Advance past 1-frame post-start guard
      input.setState({ held: {}, justPressed: {} });
      scene.onPreUpdate(engine, 16);

      // 1. Synthetic single-frame D-Pad Down tap cycles active item AND steps simulation on the same frame
      const timeBeforeTap = sim.runTimeSec;
      const xBeforeTap = Number(debug.getState()?.playerX ?? 0);
      input.setState({ held: {}, moveX: 1, moveY: 0, justPressed: { dpadDown: true } });
      scene.onPreUpdate(engine, 16);

      expect(debug.getState()?.activeItem).toBe("trusty-lockpicks");
      expect(sim.runTimeSec).toBeCloseTo(timeBeforeTap + 0.016, 4);
      expect(Number(debug.getState()?.playerX ?? 0)).toBeGreaterThan(xBeforeTap);

      // 2. Short hold-then-release (< DROP_HOLD_SEC) cycles back AND consumes same-frame RMB dodge without leaking
      input.setState({
        held: { dpadDown: true },
        moveX: 1,
        moveY: 0,
        justPressed: { dpadDown: true },
      });
      scene.onPreUpdate(engine, 16);

      const timeBeforeRelease = sim.runTimeSec;
      win.dispatch("mousedown", { button: 2 });
      input.setState({ held: {}, moveX: 1, moveY: 0, justPressed: {} });
      scene.onPreUpdate(engine, 16);

      expect(debug.getState()?.activeItem).toBe("molotov");
      expect(sim.runTimeSec).toBeCloseTo(timeBeforeRelease + 0.016, 4);
      expect(debug.getState()?.isRolling).toBe(true);

      scene.onDeactivate({ engine } as SceneActivationContext);
    } finally {
      win.restore();
    }
  });

  it("enforces MAX_CACHED_MUSIC_BANKS = 2 LRU eviction, cleans duckActiveMusic timers on stopMusic/visibility/dispose, and guards same-context resumePending (F7, C-16)", async () => {
    vi.useFakeTimers();
    const originalDoc = (globalThis as Record<string, unknown>)["document"];
    let visibilityState: DocumentVisibilityState = "visible";
    const docListeners = new Map<string, Set<() => void>>();
    const fakeDocument = {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener(type: string, fn: () => void) {
        let set = docListeners.get(type);
        if (!set) {
          set = new Set();
          docListeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        docListeners.get(type)?.delete(fn);
      },
    };
    Object.defineProperty(globalThis, "document", { configurable: true, value: fakeDocument });

    try {
      const createMockCtx = (initialState: AudioContextState = "running") => {
        let state: AudioContextState = initialState;
        const settlers: ((nextState: AudioContextState) => void)[] = [];
        const resumeSpy = vi.fn(
          () =>
            new Promise<void>((resolve) => {
              settlers.push((nextState) => {
                state = nextState;
                resolve();
              });
            }),
        );
        const ctx = {
          get state() {
            return state;
          },
          currentTime: 1,
          destination: {},
          createGain: vi.fn(() => ({
            gain: {
              value: 1,
              cancelScheduledValues: vi.fn(),
              setValueAtTime: vi.fn(),
              linearRampToValueAtTime: vi.fn(),
              exponentialRampToValueAtTime: vi.fn(),
            },
            connect: vi.fn(),
            disconnect: vi.fn(),
          })),
          createBiquadFilter: vi.fn(() => ({
            type: "lowpass",
            frequency: {
              value: 20000,
              cancelScheduledValues: vi.fn(),
              setValueAtTime: vi.fn(),
              linearRampToValueAtTime: vi.fn(),
            },
            Q: { value: 0.707, setValueAtTime: vi.fn() },
            connect: vi.fn(),
            disconnect: vi.fn(),
          })),
          createOscillator: vi.fn(() => ({
            type: "sine",
            frequency: {
              setValueAtTime: vi.fn(),
              exponentialRampToValueAtTime: vi.fn(),
            },
            connect: vi.fn(),
            disconnect: vi.fn(),
            start: vi.fn(),
            stop: vi.fn(),
            onended: null,
          })),
          createDynamicsCompressor: vi.fn(() => ({
            threshold: { value: 0, setValueAtTime: vi.fn() },
            knee: { value: 0, setValueAtTime: vi.fn() },
            ratio: { value: 1, setValueAtTime: vi.fn() },
            attack: { value: 0, setValueAtTime: vi.fn() },
            release: { value: 0, setValueAtTime: vi.fn() },
            connect: vi.fn(),
            disconnect: vi.fn(),
          })),
          createConvolver: vi.fn(() => ({
            buffer: null,
            connect: vi.fn(),
            disconnect: vi.fn(),
          })),
          resume: resumeSpy,
          close: vi.fn(() => Promise.resolve()),
        } as unknown as AudioContext;
        return { ctx, resumeSpy, settlers };
      };

      const running = createMockCtx("running");
      const audio = new GungeonAudio(() => running.ctx);
      const internals = audio as unknown as {
        readonly musicBanks: Map<string, unknown>;
        activeMusicClipId: string | null;
        readonly musicDuckMultiplier: number;
        readonly musicDuckHoldTimer: ReturnType<typeof setTimeout> | null;
        readonly musicDuckReleaseTimer: ReturnType<typeof setTimeout> | null;
      };

      audio.unlock();
      audio.setMood("breach");
      audio.startMusic();
      expect(internals.musicBanks.size).toBe(1);
      expect(internals.musicBanks.has("music-breach")).toBe(true);

      // Entering Chamber 1 keeps breach + chamber-1 (2 cached banks for instant crossfade)
      internals.activeMusicClipId = "music-breach";
      audio.setMood("chamber-1");
      expect(internals.musicBanks.size).toBe(2);
      expect(internals.musicBanks.has("music-ch1-keep")).toBe(true);

      // Entering Shop evicts oldest non-active bank (breach) so <= 2 music banks stay decoded while keeping active chamber-1 for crossfade
      internals.activeMusicClipId = "music-ch1-keep";
      audio.setMood("shop");
      expect(internals.musicBanks.size).toBe(2);
      expect(internals.musicBanks.has("music-ch1-keep")).toBe(true);
      expect(internals.musicBanks.has("music-shop")).toBe(true);
      expect(internals.musicBanks.has("music-breach")).toBe(false);

      // Entering Boss evicts shop and retains active chamber-1 + boss (<= 2 banks)
      audio.setMood("boss");
      expect(internals.musicBanks.size).toBe(2);
      expect(internals.musicBanks.has("music-ch1-keep")).toBe(true);
      expect(internals.musicBanks.has("music-boss")).toBe(true);
      expect(internals.musicBanks.has("music-shop")).toBe(false);

      // duckActiveMusic -> stopMusic() clears timers and restores multiplier to 1
      audio.duckActiveMusic(0.5, 0.2, 0.3);
      expect(internals.musicDuckMultiplier).toBeLessThan(1);
      expect(internals.musicDuckHoldTimer).not.toBeNull();
      audio.stopMusic();
      expect(internals.musicDuckHoldTimer).toBeNull();
      expect(internals.musicDuckReleaseTimer).toBeNull();
      expect(internals.musicDuckMultiplier).toBe(1);

      // duckActiveMusic -> visibilitychange(hidden) clears timers and restores multiplier to 1
      audio.startMusic();
      audio.duckActiveMusic(0.45, 0.05, 0.3);
      vi.advanceTimersByTime(60);
      expect(internals.musicDuckReleaseTimer).not.toBeNull();
      visibilityState = "hidden";
      for (const fn of docListeners.get("visibilitychange") ?? []) {
        fn();
      }
      expect(internals.musicDuckHoldTimer).toBeNull();
      expect(internals.musicDuckReleaseTimer).toBeNull();
      expect(internals.musicDuckMultiplier).toBe(1);

      // Restore visible -> duckActiveMusic -> dispose() clears timers & musicBanks cleanly
      visibilityState = "visible";
      for (const fn of docListeners.get("visibilitychange") ?? []) {
        fn();
      }
      audio.duckActiveMusic(0.4, 0.2, 0.3);
      expect(internals.musicDuckHoldTimer).not.toBeNull();
      audio.dispose();
      expect(internals.musicDuckHoldTimer).toBeNull();
      expect(internals.musicDuckReleaseTimer).toBeNull();
      expect(internals.musicDuckMultiplier).toBe(1);
      expect(internals.musicBanks.size).toBe(0);

      // C-16: Disposing & re-unlocking the SAME shared suspended AudioContext must NOT let stale .finally() clear resumePending
      const sameSuspended = createMockCtx("suspended");
      const sameCtxAudio = new GungeonAudio(() => sameSuspended.ctx);
      sameCtxAudio.unlock();
      expect(sameSuspended.resumeSpy).toHaveBeenCalledTimes(1);

      sameCtxAudio.dispose();
      sameCtxAudio.unlock();
      expect(sameSuspended.resumeSpy).toHaveBeenCalledTimes(2);

      // First (stale) resume settles while context is still suspended -> must NOT clear resumePending for active 2nd unlock
      sameSuspended.settlers[0]?.("suspended");
      await Promise.resolve();
      await Promise.resolve();
      sameCtxAudio.unlock();
      expect(sameSuspended.resumeSpy).toHaveBeenCalledTimes(2);

      // Active 2nd resume settles to running -> unlocks cleanly
      sameSuspended.settlers[1]?.("running");
      await Promise.resolve();
      await Promise.resolve();
      sameCtxAudio.dispose();
    } finally {
      vi.useRealTimers();
      Object.defineProperty(globalThis, "document", { configurable: true, value: originalDoc });
    }
  });
});
