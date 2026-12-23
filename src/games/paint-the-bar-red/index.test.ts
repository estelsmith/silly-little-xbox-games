import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../../shared/debug.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputReader,
  type InputSnapshot,
} from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import { GAME_ID, PATRON_SPAWNS } from "./config.ts";
import { mountPaintTheBarRed } from "./index.ts";

interface MockCanvasHandle {
  readonly canvas: HTMLCanvasElement;
  readonly listeners: Map<string, ((event: unknown) => void)[]>;
  readonly requestPointerLock: ReturnType<typeof vi.fn>;
  dispatch(type: string, event?: unknown): void;
}

function createFakeContainer(): {
  readonly container: HTMLElement;
  readonly getCanvas: () => MockCanvasHandle | null;
} {
  let canvasHandle: MockCanvasHandle | null = null;
  const children: unknown[] = [];

  const createFakeEl = (tag: string): Record<string, unknown> => {
    const listeners = new Map<string, ((event: unknown) => void)[]>();
    const requestPointerLock = vi.fn();
    const el: Record<string, unknown> = {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: { width: "", height: "", display: "", touchAction: "", outline: "", cursor: "" },
      width: 0,
      height: 0,
      tabIndex: 0,
      getContext: () => null,
      requestPointerLock,
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (event: unknown) => void) => {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      remove: () => {},
    };
    if (tag.toLowerCase() === "canvas") {
      canvasHandle = {
        canvas: el as unknown as HTMLCanvasElement,
        listeners,
        requestPointerLock,
        dispatch(type: string, event: unknown = {}) {
          for (const fn of [...(listeners.get(type) ?? [])]) {
            fn(event);
          }
        },
      };
    }
    return el;
  };

  const container = {
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: "default" },
    ownerDocument: {
      createElement: createFakeEl,
    },
    appendChild: (node: unknown) => {
      children.push(node);
      return node;
    },
  } as unknown as HTMLElement;

  return {
    container,
    getCanvas: () => canvasHandle,
  };
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createControllableInput(): {
  readonly reader: InputReader;
  readonly rumble: ReturnType<typeof vi.fn>;
  setHeld(actions: Partial<Record<InputAction, boolean>>): void;
  setJustPressed(actions: Partial<Record<InputAction, boolean>>): void;
  setGamepadConnected(connected: boolean): void;
} {
  let held = createEmptyActionMap();
  let justPressed = createEmptyActionMap();
  let gamepadConnected = false;
  const rumble = vi.fn();

  const reader: InputReader = {
    getSnapshot: (): InputSnapshot => ({
      held: { ...held },
      justPressed: { ...justPressed },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected,
    }),
    isHeld: (action) => held[action],
    justPressed: (action) => justPressed[action],
    rumble,
  };

  return {
    reader,
    rumble,
    setHeld(actions) {
      held = { ...createEmptyActionMap(), ...actions };
    },
    setJustPressed(actions) {
      justPressed = { ...createEmptyActionMap(), ...actions };
    },
    setGamepadConnected(connected) {
      gamepadConnected = connected;
    },
  };
}

describe("mountPaintTheBarRed", () => {
  const originalDocument = Reflect.get(globalThis, "document") as Document | undefined;

  afterEach(() => {
    if (originalDocument === undefined) {
      Reflect.deleteProperty(globalThis, "document");
    } else {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        writable: true,
        value: originalDocument,
      });
    }
  });

  it("mounts cleanly with NullEngine, runs full debug/combat lifecycle, and disposes cleanly", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();
    const { container } = createFakeContainer();

    const handle = mountPaintTheBarRed(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        storage,
        startInMenu: true,
      },
    );

    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    const initialState = debug.getState();
    expect(initialState?.["runtime"]).toBe("babylon");
    expect(initialState?.["mode"]).toBe("menu");
    expect(initialState?.["aliveCount"]).toBe(PATRON_SPAWNS.length);
    expect(initialState?.["totalModels"]).toBe(12);
    expect(initialState?.["modelsReady"]).toBe(true);
    expect(initialState?.["activeLights"]).toBe(4);

    // Start run via menu confirm input
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["brawlActive"]).toBe(false);

    // Pause & resume via pause input
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(false);
    inputCtrl.setJustPressed({});

    // Debug actions: equip weapon, pose, trigger brawl, chaos, swing, kick, powers, boss
    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();

    actions?.["equipWeapon"]?.("baseball-bat");
    expect(debug.getState()?.["equippedWeapon"]).toBe("baseball-bat");
    // Invalid weapon id is safely ignored
    actions?.["equipWeapon"]?.("non-existent-weapon");
    expect(debug.getState()?.["equippedWeapon"]).toBe("baseball-bat");

    actions?.["setPose"]?.(1.5, 0, -2.0, 0.5, -0.1);
    expect(debug.getState()?.["x"]).toBe(1.5);
    expect(debug.getState()?.["z"]).toBe(-2);
    expect(debug.getState()?.["yaw"]).toBe(0.5);

    actions?.["spawnTestChaos"]?.(4);
    const chaosState = debug.getState();
    expect(chaosState?.["brawlActive"]).toBe(true);
    expect(Number(chaosState?.["koCount"])).toBeGreaterThanOrEqual(4);
    expect(Number(chaosState?.["activeBloodVoxels"])).toBeGreaterThan(0);
    expect(Number(chaosState?.["activeBloodDecals"])).toBeGreaterThan(0);
    expect(inputCtrl.rumble).toHaveBeenCalled();

    actions?.["triggerSwing"]?.(true);
    actions?.["setSwingProgress"]?.(0.42);
    actions?.["setSwingProgress"]?.(0);
    actions?.["triggerKick"]?.();

    debug.invoke("setRage", 100);
    expect(debug.getState()?.["playerRage"]).toBe(100);
    actions?.["triggerPower"]?.("shockwave", false);
    expect(debug.getState()?.["playerRage"]).toBe(50);
    actions?.["triggerPower"]?.("berserk", true);
    expect(debug.getState()?.["berserkActive"]).toBe(true);

    debug.invoke("activateBoss");
    expect(debug.getState()?.["bossActive"]).toBe(true);

    debug.invoke("teleportMezzanine");
    expect(debug.getState()?.["zone"]).toBe("mezzanine");
    debug.invoke("teleportBackroom");
    expect(debug.getState()?.["zone"]).toBe("backroom");

    // Debug panel pause persists across resetRun and clears on dispose
    actions?.["setDebugPanelPaused"]?.(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    const revBeforeReset = Number(debug.getState()?.["worldRevision"]);
    debug.invoke("resetRun");
    expect(Number(debug.getState()?.["worldRevision"])).toBeGreaterThan(revBeforeReset);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    expect(debug.getState()?.["activeBloodVoxels"]).toBe(0);
    expect(debug.getState()?.["activeBloodDecals"]).toBe(0);
    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(false);

    // Phase transitions, input mode toggle, victory & defeat
    actions?.["setInputMode"]?.("xbox");
    actions?.["setInputMode"]?.("keyboard-mouse");
    actions?.["setInputMode"]?.(null);
    actions?.["clearToast"]?.();

    actions?.["setPhase"]?.("paused");
    expect(debug.getState()?.["mode"]).toBe("paused");
    actions?.["setPhase"]?.("playing");
    expect(debug.getState()?.["mode"]).toBe("playing");

    debug.invoke("setVictory");
    expect(debug.getState()?.["mode"]).toBe("victory");

    debug.invoke("resetRun");
    debug.invoke("setDefeat");
    expect(debug.getState()?.["mode"]).toBe("defeat");

    // Return to launcher debug action invokes callback once
    debug.invoke("returnToLauncher");
    debug.invoke("returnToLauncher");
    expect(returnToLauncher).toHaveBeenCalledOnce();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
  });

  it("handles pointer lock click-latch, mouse look, unlock auto-pause, and cleans up document listeners", () => {
    const docListeners = new Map<string, ((event: unknown) => void)[]>();
    const exitPointerLock = vi.fn();
    let pointerLockElement: unknown = null;

    const fakeDoc = {
      get pointerLockElement() {
        return pointerLockElement;
      },
      exitPointerLock,
      body: { style: { cursor: "default" } },
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        const list = docListeners.get(type) ?? [];
        list.push(fn);
        docListeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (event: unknown) => void) => {
        const list = docListeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
    };
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: fakeDoc,
    });

    const dispatchDoc = (type: string, event: unknown = {}): void => {
      for (const fn of [...(docListeners.get(type) ?? [])]) {
        fn(event);
      }
    };

    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const { container, getCanvas } = createFakeContainer();

    const handle = mountPaintTheBarRed(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        storage: createMemoryStorage(),
        startInMenu: false,
      },
    );

    const canvasHandle = getCanvas();
    expect(canvasHandle).not.toBeNull();
    expect(docListeners.get("pointerlockchange")?.length).toBe(1);
    expect(docListeners.get("mousemove")?.length).toBe(1);

    // Clear initial actionGuardFrames
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");

    // 1. Clicking canvas acquires pointer lock & latches attack until release
    canvasHandle?.dispatch("mousedown", { button: 0 });
    canvasHandle?.dispatch("click", {});
    expect(canvasHandle?.requestPointerLock).toHaveBeenCalledOnce();

    // Holding triggerRight on that acquiring click must NOT start a swing
    inputCtrl.setHeld({ triggerRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setHeld({});
    debug.invoke("stepFrame");
    // Still calm (didn't swing on acquiring click)
    expect(debug.getState()?.["brawlActive"]).toBe(false);

    // 2. While pointer-locked, mousemove drives player yaw & pitch
    pointerLockElement = canvasHandle?.canvas;
    dispatchDoc("pointerlockchange");
    const yawBefore = Number(debug.getState()?.["yaw"]);
    dispatchDoc("mousemove", { movementX: 120, movementY: -40 });
    const yawAfter = Number(debug.getState()?.["yaw"]);
    expect(yawAfter).not.toBe(yawBefore);

    // 3. Pressing Esc (browser releases pointer lock) auto-pauses cleanly
    pointerLockElement = null;
    dispatchDoc("pointerlockchange");
    expect(debug.getState()?.["mode"]).toBe("paused");
    expect(debug.getState()?.["isPaused"]).toBe(true);

    // Mousemove while paused must be ignored
    const yawPaused = Number(debug.getState()?.["yaw"]);
    pointerLockElement = canvasHandle?.canvas;
    dispatchDoc("mousemove", { movementX: 200, movementY: 0 });
    expect(debug.getState()?.["yaw"]).toBe(yawPaused);

    // 4. Dispose releases pointer lock if owned and removes all document listeners
    handle.dispose();
    expect(exitPointerLock).toHaveBeenCalledOnce();
    expect(docListeners.get("pointerlockchange")?.length).toBe(0);
    expect(docListeners.get("mousemove")?.length).toBe(0);
  });
});
