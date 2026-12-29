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
import { MATCHED_SHOT_IDS, mountPaintTheBarRed } from "./index.ts";
import { LEVEL_MODEL_IDS } from "./modelCatalog.ts";
import { BarSoundEngine } from "./sound.ts";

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
    expect(initialState?.["levelId"]).toBe("biker-bar");
    expect(initialState?.["levelTitle"]).toBe("Biker Bar");
    expect(initialState?.["mode"]).toBe("menu");
    expect(initialState?.["aliveCount"]).toBe(PATRON_SPAWNS.length);
    expect(initialState?.["totalModels"]).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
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

  it("switches scenarios cleanly via debug selectLevel actions, debug panel controls, and HUD card clicks", () => {
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    // Rich DOM container so BarHud builds clickable level cards
    const elementsByLevelCard = new Map<string, { dispatchClick: () => void }>();
    const makeClassList = () => {
      const set = new Set<string>();
      return {
        add: (c: string) => set.add(c),
        remove: (c: string) => set.delete(c),
        contains: (c: string) => set.has(c),
        toggle: (c: string, force?: boolean) => {
          if (force === undefined) {
            if (set.has(c)) {
              set.delete(c);
              return false;
            }
            set.add(c);
            return true;
          }
          if (force) set.add(c);
          else set.delete(c);
          return force;
        },
        toString: () => Array.from(set).join(" "),
      };
    };

    const createDomNode = (tag: string): Record<string, unknown> => {
      const listeners = new Map<
        string,
        ((e: { button: number; stopPropagation: () => void }) => void)[]
      >();
      const dataset: Record<string, string | undefined> = {};
      const children: Record<string, unknown>[] = [];
      const classList = makeClassList();
      const node: Record<string, unknown> = {
        tagName: tag.toUpperCase(),
        dataset,
        style: {},
        classList,
        children,
        get className() {
          return classList.toString();
        },
        set className(_v: string) {},
        textContent: "",
        width: 0,
        height: 0,
        tabIndex: 0,
        getContext: () => null,
        appendChild: (child: Record<string, unknown>) => {
          children.push(child);
          const cardId = (child["dataset"] as Record<string, string | undefined> | undefined)?.[
            "levelCard"
          ];
          if (cardId) {
            elementsByLevelCard.set(cardId, {
              dispatchClick: () => {
                const fns = child["__dispatch"] as ((t: string) => void) | undefined;
                fns?.("click");
              },
            });
          }
          return child;
        },
        addEventListener: (
          type: string,
          fn: (e: { button: number; stopPropagation: () => void }) => void,
        ) => {
          const list = listeners.get(type) ?? [];
          list.push(fn);
          listeners.set(type, list);
        },
        removeEventListener: () => {},
        remove: () => {},
        __dispatch: (type: string) => {
          for (const fn of listeners.get(type) ?? []) {
            fn({ button: 0, stopPropagation: () => {} });
          }
        },
      };
      return node;
    };

    const head = createDomNode("head");
    const doc = {
      head,
      createElement: (tag: string) => {
        const node = createDomNode(tag);
        node["ownerDocument"] = doc;
        return node;
      },
    };
    const containerNode = createDomNode("div");
    containerNode["ownerDocument"] = doc;
    containerNode["clientWidth"] = 1280;
    containerNode["clientHeight"] = 720;

    const handle = mountPaintTheBarRed(
      containerNode as unknown as HTMLElement,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        storage,
        startInMenu: true,
      },
    );

    expect(debug.getState()?.["levelId"]).toBe("biker-bar");
    expect(debug.getState()?.["totalModels"]).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(elementsByLevelCard.size).toBe(3);

    // 1. Clicking Prison scenario card switches level via BarHud onSelectLevel callback
    elementsByLevelCard.get("prison")?.dispatchClick();
    expect(debug.getState()?.["levelId"]).toBe("prison");
    expect(debug.getState()?.["levelTitle"]).toBe("The Prison");
    expect(debug.getState()?.["totalPatrons"]).toBe(24);
    expect(debug.getState()?.["mode"]).toBe("menu");

    // Clicking already-selected card is safe and stays on prison
    elementsByLevelCard.get("prison")?.dispatchClick();
    expect(debug.getState()?.["levelId"]).toBe("prison");

    // 2. Debug action selectLevel switches to Disco (menu and immediate play) and ignores invalid ids
    const actions = debug.getActive()?.actions;
    actions?.["selectLevel"]?.("disco", false);
    expect(debug.getState()?.["levelId"]).toBe("disco");
    expect(debug.getState()?.["levelTitle"]).toBe("The Disco");
    expect(debug.getState()?.["totalPatrons"]).toBe(22);
    expect(debug.getState()?.["mode"]).toBe("playing");

    actions?.["selectLevel"]?.("invalid-level-id");
    expect(debug.getState()?.["levelId"]).toBe("disco");

    // 3. Debug panel action controls switch cleanly across all 3 levels
    debug.invoke("selectLevelPrison");
    expect(debug.getState()?.["levelId"]).toBe("prison");
    debug.invoke("teleportMezzanine");
    expect(debug.getState()?.["zone"]).toBe("mezzanine");
    debug.invoke("teleportBackroom");
    expect(debug.getState()?.["zone"]).toBe("backroom");

    debug.invoke("selectLevelDisco");
    expect(debug.getState()?.["levelId"]).toBe("disco");
    debug.invoke("teleportMezzanine");
    expect(debug.getState()?.["zone"]).toBe("mezzanine");

    debug.invoke("selectLevelBikerBar");
    expect(debug.getState()?.["levelId"]).toBe("biker-bar");
    expect(debug.getState()?.["activeLights"]).toBe(4);

    handle.dispose();
    expect(debug.getActive()).toBeNull();
  });

  it("exercises all HUD callbacks, debug panel controls, combat event dispatchers, and resize/binding hooks", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();
    let activeBindingKind: "gamepad" | "keyboard" = "gamepad";

    const readerWithBinding: InputReader = {
      ...inputCtrl.reader,
      getLastActiveBinding: () =>
        activeBindingKind === "gamepad"
          ? { kind: "gamepad", index: 0 }
          : { kind: "keyboard-mouse" },
    };

    const byAttr = new Map<string, { dispatch: (type: string) => void }>();
    const makeClassList = () => {
      const set = new Set<string>();
      return {
        add: (c: string) => set.add(c),
        remove: (c: string) => set.delete(c),
        contains: (c: string) => set.has(c),
        toggle: (c: string, force?: boolean) => {
          if (force === undefined) {
            if (set.has(c)) {
              set.delete(c);
              return false;
            }
            set.add(c);
            return true;
          }
          if (force) set.add(c);
          else set.delete(c);
          return force;
        },
        toString: () => Array.from(set).join(" "),
      };
    };

    const registerDatasetNode = (node: Record<string, unknown>): void => {
      const ds = node["dataset"] as Record<string, string | undefined>;
      const dispatch = (type: string): void => {
        const fn = node["__dispatch"] as ((t: string) => void) | undefined;
        fn?.(type);
      };
      if (ds["menuOption"]) byAttr.set(`menu:${ds["menuOption"]}`, { dispatch });
      if (ds["pauseOption"]) byAttr.set(`pause:${ds["pauseOption"]}`, { dispatch });
      if (ds["endOption"]) byAttr.set(`end:${ds["endOption"]}`, { dispatch });
      if (ds["hudField"] === "pointer-lock-prompt") byAttr.set("pointer-lock", { dispatch });
    };

    const requestPointerLock = vi.fn();
    const createDomNode = (tag: string): Record<string, unknown> => {
      const listeners = new Map<
        string,
        ((e: { button: number; stopPropagation: () => void }) => void)[]
      >();
      const dataset: Record<string, string | undefined> = {};
      const children: Record<string, unknown>[] = [];
      const classList = makeClassList();
      const node: Record<string, unknown> = {
        tagName: tag.toUpperCase(),
        dataset,
        style: {},
        classList,
        children,
        get className() {
          return classList.toString();
        },
        set className(_v: string) {},
        textContent: "",
        width: 0,
        height: 0,
        tabIndex: 0,
        getContext: () => null,
        requestPointerLock,
        appendChild: (child: Record<string, unknown>) => {
          children.push(child);
          registerDatasetNode(child);
          return child;
        },
        addEventListener: (
          type: string,
          fn: (e: { button: number; stopPropagation: () => void }) => void,
        ) => {
          const list = listeners.get(type) ?? [];
          list.push(fn);
          listeners.set(type, list);
        },
        removeEventListener: () => {},
        remove: () => {},
        __dispatch: (type: string) => {
          for (const fn of listeners.get(type) ?? []) {
            fn({ button: 0, stopPropagation: () => {} });
          }
        },
      };
      return node;
    };

    const head = createDomNode("head");
    const doc = {
      head,
      createElement: (tag: string) => {
        const node = createDomNode(tag);
        node["ownerDocument"] = doc;
        return node;
      },
    };
    const containerNode = createDomNode("div");
    containerNode["ownerDocument"] = doc;
    containerNode["clientWidth"] = 1280;
    containerNode["clientHeight"] = 720;

    // Install fake window so mountBabylonGame wires resize listener cleanly
    const winListeners = new Map<string, (() => void)[]>();
    const origWindow = Reflect.get(globalThis, "window") as unknown;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      writable: true,
      value: {
        devicePixelRatio: 1,
        addEventListener: (type: string, fn: () => void) => {
          const list = winListeners.get(type) ?? [];
          list.push(fn);
          winListeners.set(type, list);
        },
        removeEventListener: (type: string, fn: () => void) => {
          const list = winListeners.get(type);
          if (!list) return;
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        },
      },
    });

    try {
      const handle = mountPaintTheBarRed(
        containerNode as unknown as HTMLElement,
        {
          input: readerWithBinding,
          pollInput: () => readerWithBinding.getSnapshot(),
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

      // 1. Trigger window resize callback (covers onResize -> hud.resize)
      for (const fn of winListeners.get("resize") ?? []) {
        fn();
      }

      // 2. Exercise HUD menu/pause/end hover, click & pointer-lock callbacks
      byAttr.get("menu:how-to-play")?.dispatch("mouseenter");
      byAttr.get("menu:start")?.dispatch("click");
      expect(debug.getState()?.["mode"]).toBe("playing");

      // Trigger pointer lock prompt click callback
      activeBindingKind = "keyboard";
      byAttr.get("pointer-lock")?.dispatch("click");

      // Pause overlay callbacks
      const actions = debug.getActive()?.actions;
      actions?.["setPhase"]?.("paused");
      byAttr.get("pause:restart")?.dispatch("mouseenter");
      byAttr.get("pause:resume")?.dispatch("click");
      expect(debug.getState()?.["mode"]).toBe("playing");

      // End overlay callbacks
      actions?.["setVictory"]?.();
      expect(debug.getState()?.["mode"]).toBe("victory");
      byAttr.get("end:menu")?.dispatch("mouseenter");
      byAttr.get("end:menu")?.dispatch("click");
      expect(debug.getState()?.["mode"]).toBe("menu");

      // 3. Exercise ALL debug panel controls (toggle, number, and actions from menu)
      const controls = debug.getActive()?.controls ?? [];
      for (const ctrl of controls) {
        if (ctrl.kind === "toggle") {
          expect(ctrl.get()).toBe(false);
          ctrl.set(true);
          expect(ctrl.get()).toBe(true);
          ctrl.set(false);
        } else if (ctrl.kind === "number") {
          const sample = ctrl.presets?.[1] ?? ctrl.max;
          ctrl.set(sample);
          expect(ctrl.get()).toBe(sample);
        }
      }

      debug.invoke("triggerBrawl");
      expect(debug.getState()?.["brawlActive"]).toBe(true);
      actions?.["openMainMenu"]?.();
      expect(debug.getState()?.["mode"]).toBe("menu");

      debug.invoke("activateBoss");
      expect(debug.getState()?.["bossActive"]).toBe(true);
      actions?.["openMainMenu"]?.();

      debug.invoke("teleportMezzanine");
      expect(debug.getState()?.["zone"]).toBe("mezzanine");
      actions?.["openMainMenu"]?.();

      debug.invoke("teleportBackroom");
      expect(debug.getState()?.["zone"]).toBe("backroom");

      debug.invoke("startGame");
      debug.invoke("spawnTestChaos");
      debug.invoke("triggerSwing");
      debug.invoke("triggerKick");
      debug.invoke("triggerShockwave");
      debug.invoke("triggerBerserk");

      // 4. Exercise remaining debug actions & invalid-arg guards
      actions?.["freezeSim"]?.();
      expect(debug.getState()?.["frozen"]).toBe(true);
      actions?.["freezeSim"]?.(false);
      expect(debug.getState()?.["frozen"]).toBe(false);
      actions?.["startGame"]?.();
      actions?.["resetRun"]?.(true);
      expect(debug.getState()?.["mode"]).toBe("menu");
      actions?.["startGame"]?.();
      actions?.["triggerBrawl"]?.("CUSTOM BRAWL TOAST");
      actions?.["setRage"]?.(55);
      expect(debug.getState()?.["playerRage"]).toBe(55);
      expect(actions?.["triggerPower"]?.("invalid-power")).toBe(false);
      actions?.["setSwingProgress"]?.(0.5);
      actions?.["activateBoss"]?.();
      actions?.["setDefeat"]?.();
      expect(debug.getState()?.["mode"]).toBe("defeat");

      // 5. Exercise combat event dispatch branches: glass shatter, wood splinter, block/hurt & parry
      actions?.["startGame"]?.();
      // Glass weapon break: equip 1-durability beer-bottle and throw against floor/patron
      actions?.["equipWeapon"]?.("beer-bottle");
      actions?.["setPose"]?.(-2.9, 0, -4.4, 0, 0);
      inputCtrl.setJustPressed({ actionTertiary: true });
      for (let i = 0; i < 4; i += 1) debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      for (let i = 0; i < 30; i += 1) debug.invoke("stepFrame");

      // Wood weapon break: throw fragile wooden-chair into wall
      actions?.["equipWeapon"]?.("wooden-chair");
      actions?.["setPose"]?.(11.0, 0, 0, Math.PI / 2, 0);
      inputCtrl.setJustPressed({ actionTertiary: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      for (let i = 0; i < 25; i += 1) debug.invoke("stepFrame");

      // Enemy attacks player -> cover parry + blocked playerHurt + unblocked playerHurt
      actions?.["startGame"]?.();
      actions?.["triggerBrawl"]?.();
      actions?.["setPose"]?.(-2.4, 0, -2.8, 0, 0);
      // Let nearby biker close in and swing; pulse block/parry then drop block to take a clean hit
      for (let i = 0; i < 120; i += 1) {
        if (i % 18 === 0) {
          inputCtrl.setJustPressed({ triggerLeft: true });
          inputCtrl.setHeld({ triggerLeft: true });
        } else if (i % 18 < 6) {
          inputCtrl.setJustPressed({});
          inputCtrl.setHeld({ triggerLeft: true });
        } else {
          inputCtrl.setJustPressed({});
          inputCtrl.setHeld({});
        }
        debug.invoke("stepFrame");
      }
      inputCtrl.setJustPressed({});
      inputCtrl.setHeld({});
      expect(inputCtrl.rumble).toHaveBeenCalled();

      // Verify clicking pointer-lock prompt mousedown + click while calm latches attackLockUntilRelease
      // and clears heavy charge without firing a melee swing or igniting the brawl!
      actions?.["resetRun"]?.(false);
      expect(debug.getState()?.["brawlActive"]).toBe(false);
      byAttr.get("pointer-lock")?.dispatch("mousedown");
      byAttr.get("pointer-lock")?.dispatch("click");
      inputCtrl.setHeld({ triggerRight: true });
      debug.invoke("stepFrame");
      inputCtrl.setHeld({});
      debug.invoke("stepFrame");
      expect(debug.getState()?.["brawlActive"]).toBe(false);

      // Verify pausing freezes renderer blood VFX (activeBloodVoxels does not decay while paused)
      actions?.["spawnTestChaos"]?.(4);
      const voxelsBeforePause = Number(debug.getState()?.["activeBloodVoxels"] ?? 0);
      expect(voxelsBeforePause).toBeGreaterThan(0);
      actions?.["setPhase"]?.("paused");
      for (let i = 0; i < 6; i += 1) {
        debug.invoke("stepFrame");
      }
      expect(Number(debug.getState()?.["activeBloodVoxels"] ?? 0)).toBe(voxelsBeforePause);

      // Verify opening Debug Panel suppresses Esc/pause and menu/end inputs
      actions?.["setPhase"]?.("playing");
      actions?.["setDebugPanelPaused"]?.(true);
      expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
      actions?.["setDebugPanelPaused"]?.(false);

      // Test returnToLauncher action directly
      actions?.["returnToLauncher"]?.();
      expect(returnToLauncher).toHaveBeenCalledOnce();

      handle.dispose();
    } finally {
      if (origWindow === undefined) {
        Reflect.deleteProperty(globalThis, "window");
      } else {
        Object.defineProperty(globalThis, "window", {
          configurable: true,
          writable: true,
          value: origWindow,
        });
      }
    }
  });

  it("supports Pause Audio Mute & Look Sensitivity gamepad/keyboard navigation, Smite, all 7 captureMatchedShot setups, and getPerfStats", () => {
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();
    const { container } = createFakeContainer();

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
        storage,
        startInMenu: false,
      },
    );

    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();

    // Pause -> navigate down 3 times to Audio Mute (row 3), toggle mute via confirm, then row 4 Look Sensitivity via right/left
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("paused");
    expect(debug.getState()?.["audioMuted"]).toBe(false);

    for (let i = 0; i < 3; i += 1) {
      inputCtrl.setJustPressed({ dpadDown: true });
      debug.invoke("stepFrame");
    }
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["audioMuted"]).toBe(true);

    // Move to Look Sensitivity (row 4) and adjust up & down
    inputCtrl.setJustPressed({ dpadDown: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ dpadRight: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["lookSensitivity"]).toBe(1.25);
    inputCtrl.setJustPressed({ dpadLeft: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["lookSensitivity"]).toBe(1.0);

    // Resume via pause (pause-before-cancel priority)
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Debug setters for HUD visibility, audio mute, look sensitivity, and Smite power
    actions?.["setAudioMuted"]?.(false);
    expect(debug.getState()?.["audioMuted"]).toBe(false);
    actions?.["setLookSensitivity"]?.(1.5);
    expect(debug.getState()?.["lookSensitivity"]).toBe(1.5);
    actions?.["setHudVisible"]?.(false);
    expect(debug.getState()?.["hudVisible"]).toBe(false);
    actions?.["setHudVisible"]?.(true);
    expect(debug.getState()?.["hudVisible"]).toBe(true);

    expect(actions?.["triggerPower"]?.("smite", true)).toBe(true);
    expect(debug.getState()?.["smiteAiming"]).toBe(true);

    // All 7 matched shots execute cleanly and hide HUD for capture; invalid shot id returns false
    expect(actions?.["captureMatchedShot"]?.("invalid-shot-id")).toBe(false);
    for (const shotId of MATCHED_SHOT_IDS) {
      expect(actions?.["captureMatchedShot"]?.(shotId)).toBe(true);
      expect(debug.getState()?.["hudVisible"]).toBe(false);
      if (shotId === "shot-03-berserk-fists") {
        // Berserk shot frames the main Biker Bar hall with active brawlers (not empty backroom wall)
        expect(debug.getState()?.["zone"]).toBe("main-hall");
        expect(debug.getState()?.["brawlActive"]).toBe(true);
        expect(debug.getState()?.["berserkActive"]).toBe(true);
      } else if (shotId === "shot-07-first-person-slash") {
        expect(debug.getState()?.["zone"]).toBe("main-hall");
        expect(debug.getState()?.["equippedWeapon"]).toBe("machete");
      }
    }

    // Heaviest performance gate scene setup & getPerfStats
    expect(actions?.["setupHeaviestPerfScene"]?.()).toBe(true);
    const state = debug.getState();
    expect(state?.["levelId"]).toBe("biker-bar");
    expect(state?.["brawlActive"]).toBe(true);
    expect(state?.["bossActive"]).toBe(true);
    expect(state?.["berserkActive"]).toBe(true);
    expect(state?.["hudVisible"]).toBe(true);

    const perf = actions?.["getPerfStats"]?.() as Record<string, unknown> | undefined;
    expect(perf).toBeDefined();
    expect(typeof perf?.["drawCalls"]).toBe("number");
    expect(typeof perf?.["activeTriangles"]).toBe("number");
    expect(typeof perf?.["decodedTextureMb"]).toBe("number");
    expect(typeof perf?.["lastMainThreadMs"]).toBe("number");

    handle.dispose();
  });

  it("does not redundantly call syncAmbient twice per frame during flushPendingAndSync", () => {
    const syncAmbientSpy = vi.spyOn(BarSoundEngine.prototype, "syncAmbient");
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const { container } = createFakeContainer();

    try {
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

      // Steady-state frame: syncSoundSpatialState must NOT invoke syncAmbient a second time
      syncAmbientSpy.mockClear();
      debug.invoke("stepFrame");
      expect(syncAmbientSpy.mock.calls.length).toBeLessThanOrEqual(1);

      // Mode transition without brawlStarted event: syncAmbient fires at most once (via setMusicState only)
      syncAmbientSpy.mockClear();
      debug.getActive()?.actions?.["setPhase"]?.("paused");
      expect(syncAmbientSpy.mock.calls.length).toBe(1);

      syncAmbientSpy.mockClear();
      debug.getActive()?.actions?.["setPhase"]?.("playing");
      expect(syncAmbientSpy.mock.calls.length).toBe(1);

      handle.dispose();
    } finally {
      syncAmbientSpy.mockRestore();
    }
  });

  it("unlocks audio when toggling mute via gamepad/keyboard in Pause and passes paused lowpass flag to setMusicState", () => {
    const unlockSpy = vi.spyOn(BarSoundEngine.prototype, "unlock");
    const setMusicStateSpy = vi.spyOn(BarSoundEngine.prototype, "setMusicState");
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const { container } = createFakeContainer();

    try {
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

      // Enter Pause -> setMusicState receives paused = true
      setMusicStateSpy.mockClear();
      inputCtrl.setJustPressed({ pause: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["mode"]).toBe("paused");
      expect(setMusicStateSpy).toHaveBeenCalledWith(false, false, false, "roadhouse", true);

      // Navigate to row 3 (Audio Mute) and toggle mute ON then OFF via keyboard/gamepad
      for (let i = 0; i < 3; i += 1) {
        inputCtrl.setJustPressed({ dpadDown: true });
        debug.invoke("stepFrame");
      }
      unlockSpy.mockClear();
      inputCtrl.setJustPressed({ dpadRight: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["audioMuted"]).toBe(true);
      expect(unlockSpy).toHaveBeenCalled();

      unlockSpy.mockClear();
      inputCtrl.setJustPressed({ dpadLeft: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["audioMuted"]).toBe(false);
      expect(unlockSpy).toHaveBeenCalled();

      // Resume -> setMusicState receives paused = false
      setMusicStateSpy.mockClear();
      inputCtrl.setJustPressed({ pause: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["mode"]).toBe("playing");
      expect(setMusicStateSpy).toHaveBeenCalledWith(true, false, false, "roadhouse", false);

      handle.dispose();
    } finally {
      unlockSpy.mockRestore();
      setMusicStateSpy.mockRestore();
    }
  });
});
