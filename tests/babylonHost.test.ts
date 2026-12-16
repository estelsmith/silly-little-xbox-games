import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeFittedViewport,
  mountBabylonGame,
  resolvePreserveDrawingBuffer,
} from "../src/shared/babylonHost.ts";
import {
  BABYLON_SMOKE_GAME_ID,
  createBabylonSmokeModule,
} from "../src/shared/babylonSmokeScene.ts";
import { DebugRegistry } from "../src/shared/debug.ts";
import { SharedInput } from "../src/shared/input.ts";

interface FakeCanvas {
  dataset: Record<string, string>;
  style: {
    width: string;
    height: string;
    display: string;
    touchAction: string;
    outline: string;
  };
  width: number;
  height: number;
  tabIndex: number;
  removed: boolean;
  loseContext: ReturnType<typeof vi.fn>;
  getContext: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
}

function createFakeDomHost(
  clientWidth = 1280,
  clientHeight = 720,
): {
  container: HTMLElement;
  getCreatedCanvas: () => FakeCanvas | null;
} {
  let createdCanvas: FakeCanvas | null = null;
  const container = {
    clientWidth,
    clientHeight,
    style: { cursor: "none" },
    ownerDocument: {
      createElement: (tag: string) => {
        expect(tag).toBe("canvas");
        const loseContext = vi.fn();
        const canvas: FakeCanvas = {
          dataset: {},
          style: {
            width: "",
            height: "",
            display: "",
            touchAction: "",
            outline: "",
          },
          width: 0,
          height: 0,
          tabIndex: 0,
          removed: false,
          loseContext,
          getContext: vi.fn((type: string) =>
            type === "webgl2"
              ? {
                  getExtension: (name: string) =>
                    name === "WEBGL_lose_context" ? { loseContext } : null,
                }
              : null,
          ),
          remove: vi.fn(() => {
            canvas.removed = true;
          }),
        };
        createdCanvas = canvas;
        return canvas;
      },
    },
    appendChild: vi.fn((node: unknown) => node),
  } as unknown as HTMLElement;

  return {
    container,
    getCreatedCanvas: () => createdCanvas,
  };
}

function installFakeWindow(
  width = 1280,
  height = 720,
  devicePixelRatio = 1,
): {
  emit(type: string, event: unknown): void;
  setViewport(nextWidth: number, nextHeight: number, nextDpr?: number): void;
  removeEventListener: ReturnType<typeof vi.fn>;
} {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const removeEventListener = vi.fn((type: string, cb: (event: unknown) => void) => {
    listeners.get(type)?.delete(cb);
  });
  const fakeWindow = {
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio,
    addEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
      const set = listeners.get(type) ?? new Set();
      set.add(cb);
      listeners.set(type, set);
    }),
    removeEventListener,
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: fakeWindow,
  });

  return {
    emit(type: string, event: unknown): void {
      for (const cb of listeners.get(type) ?? []) {
        cb(event);
      }
    },
    setViewport(nextWidth: number, nextHeight: number, nextDpr = devicePixelRatio): void {
      fakeWindow.innerWidth = nextWidth;
      fakeWindow.innerHeight = nextHeight;
      fakeWindow.devicePixelRatio = nextDpr;
    },
    removeEventListener,
  };
}

function createManualNullEngine(): {
  engine: NullEngine;
  stepRenderFrame(deltaMs?: number): void;
} {
  const engine = new NullEngine();
  let activeLoop: (() => void) | null = null;
  let deltaMs = 16.6667;

  vi.spyOn(engine, "runRenderLoop").mockImplementation((fn: () => void) => {
    activeLoop = fn;
  });
  vi.spyOn(engine, "stopRenderLoop").mockImplementation(() => {
    activeLoop = null;
  });
  vi.spyOn(engine, "getDeltaTime").mockImplementation(() => deltaMs);

  return {
    engine,
    stepRenderFrame(nextDeltaMs = 16.6667): void {
      deltaMs = nextDeltaMs;
      activeLoop?.();
    },
  };
}

describe("computeFittedViewport", () => {
  it("fits 16:9 exact, ultrawide, 4:3, and invalid dimensions cleanly", () => {
    expect(computeFittedViewport(1280, 720)).toEqual({ width: 1280, height: 720 });
    expect(computeFittedViewport(2560, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(computeFittedViewport(1024, 768)).toEqual({ width: 1024, height: 576 });
    expect(computeFittedViewport(0, 0)).toEqual({ width: 1280, height: 720 });
  });
});

describe("resolvePreserveDrawingBuffer", () => {
  it("defaults to false in production, true in dev/debug, and respects explicit overrides", () => {
    expect(resolvePreserveDrawingBuffer(undefined, { DEV: false })).toBe(false);
    expect(
      resolvePreserveDrawingBuffer(undefined, { DEV: false, VITE_ENABLE_DEBUG: "false" }),
    ).toBe(false);
    expect(resolvePreserveDrawingBuffer(undefined, { DEV: true })).toBe(true);
    expect(resolvePreserveDrawingBuffer(undefined, { DEV: false, VITE_ENABLE_DEBUG: "true" })).toBe(
      true,
    );
    expect(resolvePreserveDrawingBuffer(true, { DEV: false })).toBe(true);
    expect(resolvePreserveDrawingBuffer(false, { DEV: true, VITE_ENABLE_DEBUG: "true" })).toBe(
      false,
    );
  });
});

describe("mountBabylonGame (with real Babylon NullEngine)", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  });

  it("mounts canvas, clamps dt, handles resize, and disposes engine + WebGL context idempotently", () => {
    const win = installFakeWindow(1920, 1080, 2);
    const { container, getCreatedCanvas } = createFakeDomHost(0, 0);
    const input = new SharedInput();
    const debug = new DebugRegistry();
    const manual = createManualNullEngine();
    const resizeSpy = vi.spyOn(manual.engine, "resize");
    const scalingSpy = vi.spyOn(manual.engine, "setHardwareScalingLevel");
    const disposeEngineSpy = vi.spyOn(manual.engine, "dispose");

    const receivedDts: number[] = [];
    const onResize = vi.fn();
    const onDispose = vi.fn();
    let setupFitted: { w: number; h: number } | null = null;

    const handle = mountBabylonGame(
      container,
      {
        input,
        pollInput: () => input.poll(),
        returnToLauncher: vi.fn(),
        debug,
      },
      {
        gameId: "test-3d",
        maxDeltaSeconds: 0.05,
        engineFactory: () => manual.engine,
        setup({ scene, fittedWidth, fittedHeight }) {
          setupFitted = { w: fittedWidth, h: fittedHeight };
          new FreeCamera("testCam", new Vector3(0, 1, -5), scene);
          return {
            onUpdate(dtSec) {
              receivedDts.push(dtSec);
            },
            onResize,
            onDispose,
          };
        },
      },
    );

    expect(setupFitted).toEqual({ w: 1920, h: 1080 });

    const canvas = getCreatedCanvas();
    expect(canvas).not.toBeNull();
    expect(canvas?.dataset["gameRuntime"]).toBe("babylon");
    expect(canvas?.dataset["gameId"]).toBe("test-3d");
    expect(canvas?.style.width).toBe("1920px");
    expect(canvas?.style.height).toBe("1080px");
    expect(scalingSpy).toHaveBeenCalledWith(0.5);

    handle.start();
    // Calling start twice is a no-op
    handle.start();

    // Large delta spike (tab switch) is clamped to maxDeltaSeconds
    manual.stepRenderFrame(500);
    expect(receivedDts).toEqual([0.05]);
    expect(debug.getScene()).toBe("test-3d");

    // Window resize updates CSS dimensions and lets Babylon resize once via setHardwareScalingLevel
    // without pre-mutating canvas.width/height (which would suppress Babylon's onResizeObservable).
    resizeSpy.mockClear();
    const widthBeforeResize = canvas?.width;
    const heightBeforeResize = canvas?.height;
    win.setViewport(1024, 768, 1);
    win.emit("resize", {});
    expect(canvas?.style.width).toBe("1024px");
    expect(canvas?.style.height).toBe("576px");
    expect(canvas?.width).toBe(widthBeforeResize);
    expect(canvas?.height).toBe(heightBeforeResize);
    expect(resizeSpy).toHaveBeenCalledOnce();
    expect(onResize).toHaveBeenCalledWith(1024, 576);

    // Idempotent dispose cleans up everything once
    handle.dispose();
    handle.dispose();

    expect(onDispose).toHaveBeenCalledOnce();
    expect(disposeEngineSpy).toHaveBeenCalledOnce();
    expect(canvas?.loseContext).toHaveBeenCalledOnce();
    expect(canvas?.removed).toBe(true);
    expect(container.style.cursor).toBe("default");
    input.dispose();
  });

  it("clamps backing buffer to native viewport resolution across 1080p, 4K, Retina, and 720p displays", () => {
    const cases: readonly {
      width: number;
      height: number;
      dpr: number;
      expectedCanvasW: number;
      expectedCanvasH: number;
      expectedScaling: number;
    }[] = [
      {
        width: 1920,
        height: 1080,
        dpr: 1,
        expectedCanvasW: 1920,
        expectedCanvasH: 1080,
        expectedScaling: 1,
      },
      {
        width: 3840,
        height: 2160,
        dpr: 1,
        expectedCanvasW: 3840,
        expectedCanvasH: 2160,
        expectedScaling: 1,
      },
      {
        width: 1920,
        height: 1080,
        dpr: 2,
        expectedCanvasW: 3840,
        expectedCanvasH: 2160,
        expectedScaling: 0.5,
      },
      {
        width: 1280,
        height: 720,
        dpr: 2,
        expectedCanvasW: 2560,
        expectedCanvasH: 1440,
        expectedScaling: 0.5,
      },
      {
        width: 1280,
        height: 720,
        dpr: 1,
        expectedCanvasW: 1280,
        expectedCanvasH: 720,
        expectedScaling: 1,
      },
    ];

    for (const c of cases) {
      installFakeWindow(c.width, c.height, c.dpr);
      const { container, getCreatedCanvas } = createFakeDomHost(0, 0);
      const input = new SharedInput();
      const manual = createManualNullEngine();
      const scalingSpy = vi.spyOn(manual.engine, "setHardwareScalingLevel");

      const handle = mountBabylonGame(
        container,
        {
          input,
          pollInput: () => input.poll(),
          returnToLauncher: vi.fn(),
        },
        {
          gameId: "res-test",
          engineFactory: () => manual.engine,
          setup({ scene }) {
            new FreeCamera("cam", new Vector3(0, 1, -5), scene);
            return undefined;
          },
        },
      );

      const canvas = getCreatedCanvas();
      expect(canvas?.width).toBe(c.expectedCanvasW);
      expect(canvas?.height).toBe(c.expectedCanvasH);
      expect(scalingSpy).toHaveBeenCalledWith(c.expectedScaling);

      handle.dispose();
      input.dispose();
    }
  });

  it("cleans up scene, engine, and canvas if setup throws", () => {
    installFakeWindow(1280, 720, 1);
    const { container, getCreatedCanvas } = createFakeDomHost(1280, 720);
    const input = new SharedInput();
    const manual = createManualNullEngine();
    const disposeEngineSpy = vi.spyOn(manual.engine, "dispose");

    expect(() =>
      mountBabylonGame(
        container,
        {
          input,
          pollInput: () => input.poll(),
          returnToLauncher: vi.fn(),
        },
        {
          gameId: "broken-setup",
          engineFactory: () => manual.engine,
          setup() {
            throw new Error("Setup boom");
          },
        },
      ),
    ).toThrow("Setup boom");

    expect(disposeEngineSpy).toHaveBeenCalledOnce();
    expect(getCreatedCanvas()?.removed).toBe(true);
    input.dispose();
  });

  it("drives the Babylon 3D smoke scene with SharedInput, debug controls, and Escape exit", () => {
    const win = installFakeWindow(1280, 720, 1);
    const { container } = createFakeDomHost(1280, 720);
    const input = new SharedInput();
    const debug = new DebugRegistry();
    const manual = createManualNullEngine();
    const returnToLauncher = vi.fn();

    const smokeModule = createBabylonSmokeModule({
      engineFactory: () => manual.engine,
    });

    const handle = smokeModule.mount(container, {
      input,
      pollInput: () => input.poll(),
      returnToLauncher,
      debug,
    });
    expect("start" in handle).toBe(true);
    if (!("start" in handle)) {
      return;
    }

    expect(debug.getActive()?.gameId).toBe(BABYLON_SMOKE_GAME_ID);
    expect(debug.getState()?.["runtime"]).toBe("babylon");
    expect(debug.getState()?.["meshCount"]).toBe(2);

    handle.start();

    // Hold KeyD and advance 10 frames -> 3D cube moves along +X and rotates
    win.emit("keydown", { code: "KeyD", repeat: false, target: {} });
    for (let i = 0; i < 10; i += 1) {
      manual.stepRenderFrame(16.6667);
    }
    win.emit("keyup", { code: "KeyD" });

    const movedState = debug.getState();
    expect(Number(movedState?.["cubeX"])).toBeGreaterThan(0.5);
    expect(Number(movedState?.["rotationY"])).toBeGreaterThan(0.1);
    expect(Number(movedState?.["frameCount"])).toBe(10);

    // Freeze + deterministic step + resetPose + setPose action
    expect(debug.invoke("freezeSim", true)).toBe(true);
    const frozenFrameCount = Number(debug.getState()?.["frameCount"]);
    manual.stepRenderFrame(16.6667);
    expect(Number(debug.getState()?.["frameCount"])).toBe(frozenFrameCount);

    expect(debug.invoke("stepFrame")).toBe(true);
    expect(Number(debug.getState()?.["frameCount"])).toBe(frozenFrameCount + 1);

    expect(debug.invoke("resetPose")).toBe(true);
    expect(debug.getState()?.["cubeX"]).toBe(0);
    expect(debug.getState()?.["frameCount"]).toBe(0);

    debug.getActive()?.actions?.["setPose"]?.(1.5, -1, 0.75);
    expect(debug.getState()?.["cubeX"]).toBe(1.5);
    expect(debug.getState()?.["cubeZ"]).toBe(-1);
    expect(debug.getState()?.["rotationY"]).toBe(0.75);

    // Escape triggers returnToLauncher via SharedInput even while frozen
    win.emit("keydown", { code: "Escape", repeat: false, target: {} });
    manual.stepRenderFrame(16.6667);
    expect(returnToLauncher).toHaveBeenCalledOnce();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    input.dispose();
  });
});
