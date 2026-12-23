import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../../shared/debug.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputReader,
  type InputSnapshot,
} from "../../shared/input.ts";
import { GAME_ID } from "./config.ts";
import { mountSquirrelWithAGun } from "./index.ts";

interface FakeCanvasHarness {
  readonly container: HTMLElement;
  readonly getCanvas: () => Record<string, unknown> | null;
  readonly dispatchCanvasEvent: (type: string, event?: Record<string, unknown>) => void;
}

function createFakeContainer(): FakeCanvasHarness {
  const children: unknown[] = [];
  const canvasListeners = new Map<string, ((ev: Record<string, unknown>) => void)[]>();
  let createdCanvas: Record<string, unknown> | null = null;

  const fakeEl = (tag: string): Record<string, unknown> => {
    const el: Record<string, unknown> = {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: { width: "", height: "", display: "", touchAction: "", outline: "", cursor: "" },
      width: 0,
      height: 0,
      tabIndex: 0,
      getContext: () => null,
      requestPointerLock: vi.fn(),
      addEventListener: (type: string, fn: (ev: Record<string, unknown>) => void) => {
        if (tag === "canvas") {
          const list = canvasListeners.get(type) ?? [];
          list.push(fn);
          canvasListeners.set(type, list);
        }
      },
      removeEventListener: (type: string, fn: (ev: Record<string, unknown>) => void) => {
        if (tag === "canvas") {
          const list = canvasListeners.get(type) ?? [];
          canvasListeners.set(
            type,
            list.filter((item) => item !== fn),
          );
        }
      },
      remove: () => {},
    };
    if (tag === "canvas") {
      createdCanvas = el;
    }
    return el;
  };

  const container = {
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: "default" },
    ownerDocument: {
      createElement: fakeEl,
    },
    appendChild: (node: unknown) => {
      children.push(node);
      return node;
    },
  } as unknown as HTMLElement;

  return {
    container,
    getCanvas: () => createdCanvas,
    dispatchCanvasEvent: (type, event = {}) => {
      for (const fn of canvasListeners.get(type) ?? []) {
        fn(event);
      }
    },
  };
}

describe("mountSquirrelWithAGun", () => {
  it("mounts cleanly with NullEngine, runs debug controls & actions, and disposes cleanly", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const rumble = vi.fn();
    const setMouseRightAsTriggerLeft = vi.fn();
    const uiSounds = {
      playMove: vi.fn(),
      playConfirm: vi.fn(),
      playBack: vi.fn(),
    };

    let nextHeld: Partial<Record<InputAction, boolean>> = {};
    let nextJustPressed: Partial<Record<InputAction, boolean>> = {};
    const mockInput: InputReader = {
      getSnapshot: (): InputSnapshot => ({
        held: { ...createEmptyActionMap(), ...nextHeld },
        justPressed: { ...createEmptyActionMap(), ...nextJustPressed },
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      }),
      isHeld: (action) => Boolean(nextHeld[action]),
      justPressed: (action) => Boolean(nextJustPressed[action]),
      rumble,
      setMouseRightAsTriggerLeft,
    };

    const harness = createFakeContainer();
    const handle = mountSquirrelWithAGun(
      harness.container,
      {
        input: mockInput,
        pollInput: () => mockInput.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
        uiSounds,
      },
      {
        engineFactory: () => new NullEngine(),
        startInMenu: true,
      },
    );

    expect(setMouseRightAsTriggerLeft).toHaveBeenCalledWith(true);
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    const initState = debug.getState();
    expect(initState?.["runtime"]).toBe("babylon");
    expect(initState?.["mode"]).toBe("menu");
    expect(initState?.["modelsReady"]).toBe(true);
    expect(initState?.["totalModels"]).toBe(10);
    expect(initState?.["totalGoldenAcorns"]).toBe(6);

    // Title menu navigation emits UI move sound
    nextJustPressed = { down: true };
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(1);
    nextJustPressed = {};

    // Start game via debug action
    debug.getActive()?.actions?.["startGame"]?.();
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(uiSounds.playConfirm).toHaveBeenCalled();

    // Clear post-resume guard frame, then fire a shot & verify rumble + ammo decrement
    debug.invoke("stepFrame");
    const ammoBefore = Number(debug.getState()?.["ammo"]);
    nextHeld = { triggerRight: true };
    nextJustPressed = { triggerRight: true };
    debug.invoke("stepFrame");
    expect(Number(debug.getState()?.["ammo"])).toBe(ammoBefore - 1);
    expect(rumble).toHaveBeenCalled();
    nextHeld = {};
    nextJustPressed = {};

    // Exercise debug controls & actions
    debug.invoke("freezeSim", true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    debug.getActive()?.actions?.["freezeSim"]?.(false);
    expect(debug.getState()?.["frozen"]).toBe(false);

    debug.invoke("giveAllWeapons");
    debug.getActive()?.actions?.["setWeapon"]?.("smg");
    expect(debug.getState()?.["weapon"]).toBe("smg");

    debug.getActive()?.actions?.["setAds"]?.(true);
    expect(debug.getState()?.["adsActive"]).toBe(true);

    debug.getActive()?.actions?.["setAmmo"]?.(5, 2.5);
    expect(debug.getState()?.["ammo"]).toBe(5);
    expect(debug.getState()?.["reloadCircles"]).toBe(2.5);

    debug.invoke("refillReloadCircles");
    expect(debug.getState()?.["reloadCircles"]).toBe(4);

    debug.getActive()?.actions?.["setPose"]?.(4, 2, -6, 0.5, -0.2);
    expect(debug.getState()?.["x"]).toBe(4);

    debug.getActive()?.actions?.["collectGoldenAcorn"]?.(0);
    expect(debug.getState()?.["goldenAcorns"]).toBe(1);

    debug.getActive()?.actions?.["setAirborneJetpackPreview"]?.();
    expect(debug.getState()?.["grounded"]).toBe(false);
    expect(debug.getState()?.["weapon"]).toBe("smg");

    debug.getActive()?.actions?.["triggerTakedownState"]?.();
    expect(debug.getState()?.["activeTakedown"]).toBe(true);
    debug.getActive()?.actions?.["triggerTakedownPreview"]?.();
    expect(debug.getState()?.["activeTakedown"]).toBe(true);

    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    expect(debug.getState()?.["inputMode"]).toBe("xbox");
    debug.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
    expect(debug.getState()?.["inputMode"]).toBe("keyboard-mouse");
    debug.getActive()?.actions?.["setInputMode"]?.(null);

    debug.getActive()?.actions?.["clearToast"]?.();
    debug.getActive()?.actions?.["setPaused"]?.(true);
    expect(debug.getState()?.["isPaused"]).toBe(true);
    debug.getActive()?.actions?.["setPaused"]?.(false);
    expect(debug.getState()?.["isPaused"]).toBe(false);

    debug.getActive()?.actions?.["triggerDefeat"]?.();
    expect(debug.getState()?.["mode"]).toBe("defeat");
    debug.getActive()?.actions?.["triggerVictory"]?.();
    expect(debug.getState()?.["mode"]).toBe("victory");

    debug.getActive()?.onPanelOpenChange?.(true);
    debug.getActive()?.onPanelOpenChange?.(false);

    // Reset to menu and cancel to trigger returnToLauncher (and flush ui-back sound)
    uiSounds.playBack.mockClear();
    debug.getActive()?.actions?.["resetRun"]?.(true);
    expect(debug.getState()?.["mode"]).toBe("menu");
    nextJustPressed = { cancel: true };
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledOnce();
    expect(uiSounds.playBack).toHaveBeenCalledOnce();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
  });

  it("latches firing on click-to-lock, applies mouse look while locked, and pauses on unexpected pointer unlock", () => {
    const docListeners = new Map<string, (() => void)[]>();
    const winListeners = new Map<string, ((ev: Record<string, unknown>) => void)[]>();
    const exitPointerLock = vi.fn();

    const fakeDoc: {
      pointerLockElement: unknown;
      exitPointerLock: () => void;
      body: { style: { cursor: string } };
      addEventListener: (type: string, fn: () => void) => void;
      removeEventListener: (type: string, fn: () => void) => void;
    } = {
      pointerLockElement: null,
      exitPointerLock,
      body: { style: { cursor: "default" } },
      addEventListener: (type, fn) => {
        const list = docListeners.get(type) ?? [];
        list.push(fn);
        docListeners.set(type, list);
      },
      removeEventListener: (type, fn) => {
        const list = docListeners.get(type) ?? [];
        docListeners.set(
          type,
          list.filter((item) => item !== fn),
        );
      },
    };

    const fakeWin = {
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      addEventListener: (type: string, fn: (ev: Record<string, unknown>) => void) => {
        const list = winListeners.get(type) ?? [];
        list.push(fn);
        winListeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (ev: Record<string, unknown>) => void) => {
        const list = winListeners.get(type) ?? [];
        winListeners.set(
          type,
          list.filter((item) => item !== fn),
        );
      },
    };

    vi.stubGlobal("document", fakeDoc);
    vi.stubGlobal("window", fakeWin);

    try {
      const debug = new DebugRegistry();
      let nextHeld: Partial<Record<InputAction, boolean>> = {};
      let nextJustPressed: Partial<Record<InputAction, boolean>> = {};
      const mockInput: InputReader = {
        getSnapshot: (): InputSnapshot => ({
          held: { ...createEmptyActionMap(), ...nextHeld },
          justPressed: { ...createEmptyActionMap(), ...nextJustPressed },
          moveX: 0,
          moveY: 0,
          aimX: 0,
          aimY: 0,
          gamepadConnected: false,
        }),
        isHeld: (action) => Boolean(nextHeld[action]),
        justPressed: (action) => Boolean(nextJustPressed[action]),
      };

      const harness = createFakeContainer();
      const handle = mountSquirrelWithAGun(
        harness.container,
        {
          input: mockInput,
          pollInput: () => mockInput.getSnapshot(),
          returnToLauncher: vi.fn(),
          debug,
          getAudioContext: () => null,
        },
        {
          engineFactory: () => new NullEngine(),
          startInMenu: false,
        },
      );

      // Clear post-resume guard frame
      debug.invoke("stepFrame");

      // Click canvas to acquire pointer lock -> firing must be latched until triggerRight releases
      const ammoBefore = Number(debug.getState()?.["ammo"]);
      harness.dispatchCanvasEvent("mousedown", { button: 0 });
      harness.dispatchCanvasEvent("click", { button: 0 });
      nextHeld = { triggerRight: true };
      nextJustPressed = { triggerRight: true };
      debug.invoke("stepFrame");
      expect(debug.getState()?.["ammo"]).toBe(ammoBefore);

      // Release trigger -> latch clears -> next press fires
      nextHeld = {};
      nextJustPressed = {};
      debug.invoke("stepFrame");
      nextHeld = { triggerRight: true };
      nextJustPressed = { triggerRight: true };
      debug.invoke("stepFrame");
      expect(Number(debug.getState()?.["ammo"])).toBe(ammoBefore - 1);
      nextHeld = {};
      nextJustPressed = {};

      // Simulate pointer lock active -> mousemove updates yaw
      fakeDoc.pointerLockElement = harness.getCanvas();
      for (const fn of docListeners.get("pointerlockchange") ?? []) {
        fn();
      }
      const yawBefore = Number(debug.getState()?.["yaw"]);
      for (const fn of winListeners.get("mousemove") ?? []) {
        fn({ movementX: 120, movementY: -40 });
      }
      debug.invoke("stepFrame");
      expect(Number(debug.getState()?.["yaw"])).not.toBeCloseTo(yawBefore, 3);

      // Simulate user pressing Escape -> unexpected pointer unlock pauses cleanly
      // Even if a same-frame Escape keydown arrives with pause+cancel, it must stay paused!
      fakeDoc.pointerLockElement = null;
      for (const fn of docListeners.get("pointerlockchange") ?? []) {
        fn();
      }
      expect(debug.getState()?.["isPaused"]).toBe(true);
      nextJustPressed = { pause: true, cancel: true };
      debug.invoke("stepFrame");
      expect(debug.getState()?.["isPaused"]).toBe(true);
      nextJustPressed = {};

      // Resuming while LMB is still held (e.g. clicking Resume button) must latch fire until release
      const ammoBeforeResume = Number(debug.getState()?.["ammo"]);
      debug.getActive()?.actions?.["setPaused"]?.(false);
      nextHeld = { triggerRight: true };
      nextJustPressed = { triggerRight: true };
      debug.invoke("stepFrame");
      debug.invoke("stepFrame");
      expect(Number(debug.getState()?.["ammo"])).toBe(ammoBeforeResume);
      nextHeld = {};
      nextJustPressed = {};
      debug.invoke("stepFrame");

      // Dispose cleanly removes listeners and exits lock if owned
      fakeDoc.pointerLockElement = harness.getCanvas();
      handle.dispose();
      expect(exitPointerLock).toHaveBeenCalledOnce();
      expect(docListeners.get("pointerlockchange")).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
