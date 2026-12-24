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
    expect(initState?.["totalModels"]).toBe(11);
    expect(initState?.["totalGoldenAcorns"]).toBe(6);
    expect(initState?.["levelId"]).toBe("cookout-cul-de-sac");
    expect(initState?.["stageNumber"]).toBe(1);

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

    // Exercise multi-level debug actions (setLevel, nextStage control, setBossTankStunned)
    debug.getActive()?.actions?.["setLevel"]?.("invalid-stage-id", false);
    expect(debug.getState()?.["levelId"]).toBe("cookout-cul-de-sac");

    debug.getActive()?.actions?.["setLevel"]?.("secret-bunker", false);
    expect(debug.getState()?.["levelId"]).toBe("secret-bunker");
    expect(debug.getState()?.["stageNumber"]).toBe(2);
    expect(debug.getState()?.["targetsTotal"]).toBe(6);

    debug.invoke("nextStage");
    expect(debug.getState()?.["levelId"]).toBe("splash-zone");
    expect(debug.getState()?.["slidesTotal"]).toBe(3);

    debug.getActive()?.actions?.["setLevel"]?.("fathers-tank-hangar", false);
    expect(debug.getState()?.["levelId"]).toBe("fathers-tank-hangar");
    expect(debug.getState()?.["stageNumber"]).toBe(5);
    rumble.mockClear();
    debug.getActive()?.actions?.["setBossTankStunned"]?.();
    const bossTankState = debug.getState()?.["bossTank"] as { state?: string } | null;
    expect(bossTankState?.state).toBe("stunned_hatch_open");
    expect(rumble).toHaveBeenCalled();

    debug.getActive()?.onPanelOpenChange?.(true);
    debug.getActive()?.onPanelOpenChange?.(false);

    // Reset to menu and cancel to trigger returnToLauncher (runtimeShell plays exit sound; sim avoids double ui-back)
    uiSounds.playBack.mockClear();
    debug.getActive()?.actions?.["setLevel"]?.("cookout-cul-de-sac", true);
    expect(debug.getState()?.["mode"]).toBe("menu");
    nextJustPressed = { cancel: true };
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledOnce();
    expect(uiSounds.playBack).not.toHaveBeenCalled();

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

  it("dispatches sound and rumble for multi-biome events (targets, lava, water, slides, void, and Boss Tank)", () => {
    const debug = new DebugRegistry();
    const rumble = vi.fn();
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

    const stepDt = (dt: number): void => {
      debug.getActive()?.actions?.["stepFrame"]?.(dt);
    };

    const fireOnce = (): void => {
      nextHeld = { triggerRight: true };
      nextJustPressed = { triggerRight: true };
      stepDt(0.016);
      nextHeld = {};
      nextJustPressed = {};
      stepDt(0.016);
    };

    // 1. Secret Bunker: shoot a target panel + trigger lava hazard respawn
    debug.getActive()?.actions?.["setLevel"]?.("secret-bunker", false);
    stepDt(0.016);
    debug.getActive()?.actions?.["setPose"]?.(-24, 5.0, -7.5, -Math.PI * 0.5, 0);
    fireOnce();
    expect(Number(debug.getState()?.["targetsLit"])).toBeGreaterThanOrEqual(1);

    rumble.mockClear();
    debug.getActive()?.actions?.["setPose"]?.(0, 0.05, -18, 0, 0);
    stepDt(0.016);
    expect(rumble).toHaveBeenCalled();

    // 2. Splash Zone: trigger water splash bounce + complete a slide chute
    debug.getActive()?.actions?.["setLevel"]?.("splash-zone", false);
    stepDt(0.016);
    rumble.mockClear();
    debug.getActive()?.actions?.["setPose"]?.(0, 0.05, -18, 0, 0);
    stepDt(0.016);
    expect(rumble).toHaveBeenCalled();

    debug.getActive()?.actions?.["setPose"]?.(-22.0, 5.85, 0, Math.PI * 0.5, 0);
    for (let i = 0; i < 35; i += 1) {
      stepDt(0.03);
    }
    expect(Number(debug.getState()?.["slidesCompleted"])).toBeGreaterThanOrEqual(1);

    // 3. Platforms in the Sky: trigger void hazard respawn
    debug.getActive()?.actions?.["setLevel"]?.("platforms-in-the-sky", false);
    stepDt(0.016);
    rumble.mockClear();
    debug.getActive()?.actions?.["setPose"]?.(0, -13, 0, 0, 0);
    stepDt(0.016);
    expect(rumble).toHaveBeenCalled();

    // 4. Father's Tank Hangar: tank cannon fire + tread hit + stunned + hatch hit!
    debug.getActive()?.actions?.["setLevel"]?.("fathers-tank-hangar", false);
    stepDt(0.016);
    // Advance enough simulated time (> 1.8s cooldown + 0.85s telegraph) for tank cannon fire
    rumble.mockClear();
    for (let i = 0; i < 65; i += 1) {
      stepDt(0.05);
    }
    expect(rumble).toHaveBeenCalled();

    // Reset hangar, shoot an intact tread, then stun & clear all 3 phases!
    debug.getActive()?.actions?.["setLevel"]?.("fathers-tank-hangar", false);
    stepDt(0.016);
    const tankInit = debug.getState()?.["bossTank"] as {
      x: number;
      z: number;
      phase: number;
      phaseHp: number;
      treadsIntact: number;
    };
    // Aim at tank's front-left tread pod from close range with shotgun (multi-pellet hits coalesce into 1 rumble IPC call!)
    rumble.mockClear();
    debug.getActive()?.actions?.["setWeapon"]?.("shotgun");
    debug.getActive()?.actions?.["setPose"]?.(tankInit.x - 1.4, 0.4, tankInit.z - 2.6, 0.1, 0.05);
    fireOnce();
    const afterTread = debug.getState()?.["bossTank"] as { treadsIntact: number };
    expect(afterTread.treadsIntact).toBeLessThan(tankInit.treadsIntact);
    expect(rumble).toHaveBeenCalledTimes(1);

    // Phase 1: stun -> pistol chip hit -> shotgun phase clear!
    debug.getActive()?.actions?.["setBossTankStunned"]?.();
    const t1 = debug.getState()?.["bossTank"] as { x: number; z: number; phaseHp: number };
    debug.getActive()?.actions?.["setWeapon"]?.("pistol");
    debug.getActive()?.actions?.["setPose"]?.(t1.x, 2.9, t1.z - 1.2, 0, -0.45);
    fireOnce();
    const t1Chip = debug.getState()?.["bossTank"] as { phaseHp: number; phase: number };
    expect(t1Chip.phase).toBe(1);
    expect(t1Chip.phaseHp).toBeLessThan(t1.phaseHp);

    debug.getActive()?.actions?.["setWeapon"]?.("shotgun");
    debug.getActive()?.actions?.["setPose"]?.(t1.x, 2.9, t1.z - 1.2, 0, -0.45);
    fireOnce();
    const t2 = debug.getState()?.["bossTank"] as { phase: number; x: number; z: number };
    expect(t2.phase).toBe(2);

    // Phase 2 & Phase 3 -> defeat tank!
    for (const expectedNext of [3, 3]) {
      debug.getActive()?.actions?.["setBossTankStunned"]?.();
      const cur = debug.getState()?.["bossTank"] as { x: number; z: number; state: string };
      debug.getActive()?.actions?.["setWeapon"]?.("shotgun");
      debug.getActive()?.actions?.["setAmmo"]?.(2);
      debug.getActive()?.actions?.["setPose"]?.(cur.x, 2.9, cur.z - 1.2, 0, -0.45);
      fireOnce();
      debug.getActive()?.actions?.["setWeapon"]?.("shotgun");
      debug.getActive()?.actions?.["setAmmo"]?.(2);
      debug.getActive()?.actions?.["setPose"]?.(cur.x, 2.9, cur.z - 1.2, 0, -0.45);
      fireOnce();
      const next = debug.getState()?.["bossTank"] as { phase: number; state: string };
      expect(next.phase).toBe(expectedNext);
    }
    const finalTank = debug.getState()?.["bossTank"] as { state: string };
    expect(finalTank.state).toBe("defeated");

    handle.dispose();
  });
});
