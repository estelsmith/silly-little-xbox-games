import { Scene } from "excalibur";
import { describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../src/shared/debug.ts";
import {
  createEmptyActionMap,
  type InputController,
  type InputSnapshot,
} from "../src/shared/input.ts";
import { GameRuntimeShell, type ExcaliburHostEngine } from "../src/shared/runtimeShell.ts";
import type {
  CustomGameModule,
  ExcaliburGameModule,
  GameRuntimeHandle,
} from "../src/shared/types.ts";

function createFakeHostContainer(): {
  container: HTMLElement;
  replaceChildren: ReturnType<typeof vi.fn>;
  createdWrappers: { style: Record<string, string>; remove: ReturnType<typeof vi.fn> }[];
} {
  const createdWrappers: { style: Record<string, string>; remove: ReturnType<typeof vi.fn> }[] = [];
  const replaceChildren = vi.fn();
  const container = {
    style: { display: "none" },
    replaceChildren,
    ownerDocument: {
      createElement: () => {
        const wrapper = {
          style: {} as Record<string, string>,
          remove: vi.fn(),
        };
        createdWrappers.push(wrapper);
        return wrapper;
      },
    },
  } as unknown as HTMLElement;
  return { container, replaceChildren, createdWrappers };
}

function createFakeEngine(): {
  engine: ExcaliburHostEngine;
  scenes: Map<string, Scene>;
  currentScene: () => string | null;
  setInputEnabled: ReturnType<typeof vi.fn>;
  clockStart: ReturnType<typeof vi.fn>;
  clockStop: ReturnType<typeof vi.fn>;
  goToScene: ReturnType<typeof vi.fn>;
} {
  const scenes = new Map<string, Scene>();
  let current: string | null = "launcher";
  let running = true;

  const setInputEnabled = vi.fn();
  const clockStart = vi.fn(() => {
    running = true;
  });
  const clockStop = vi.fn(() => {
    running = false;
  });
  const goToScene = vi.fn((key: string) => {
    current = key;
    return Promise.resolve();
  });

  const engine: ExcaliburHostEngine = {
    canvas: { style: { display: "block" } },
    clock: {
      get isRunning(): boolean {
        return running;
      },
      start: clockStart,
      stop: clockStop,
    },
    addScene(key: string, scene: Scene): void {
      scenes.set(key, scene);
    },
    goToScene,
    setInputEnabled,
  };

  return {
    engine,
    scenes,
    currentScene: () => current,
    setInputEnabled,
    clockStart,
    clockStop,
    goToScene,
  };
}

function createMockInputController(): {
  input: InputController;
  poll: ReturnType<typeof vi.fn>;
  setMouseRightAsTriggerLeft: ReturnType<typeof vi.fn>;
} {
  const snapshot: InputSnapshot = {
    held: createEmptyActionMap(),
    justPressed: createEmptyActionMap(),
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    gamepadConnected: false,
  };
  const poll = vi.fn(() => snapshot);
  const setMouseRightAsTriggerLeft = vi.fn();
  const input: InputController = {
    poll,
    dispose: vi.fn(),
    getSnapshot: () => snapshot,
    isHeld: () => false,
    justPressed: () => false,
    setMouseRightAsTriggerLeft,
  };
  return { input, poll, setMouseRightAsTriggerLeft };
}

describe("GameRuntimeShell", () => {
  it("lazily loads and deduplicates Excalibur 2D game launches", async () => {
    const fake = createFakeEngine();
    const { container } = createFakeHostContainer();
    const { input } = createMockInputController();
    const debug = new DebugRegistry();
    const shell = new GameRuntimeShell({
      engine: fake.engine,
      input,
      launcherSceneKey: "launcher",
      hostContainer: container,
      debug,
    });

    expect(fake.scenes.has("__idle__")).toBe(true);

    const deferred: { resolve?: (scene: Scene) => void } = {};
    const createScene = vi.fn(
      () =>
        new Promise<Scene>((resolve) => {
          deferred.resolve = resolve;
        }),
    );

    const game2d: ExcaliburGameModule = {
      id: "arcade-2d",
      title: "Arcade 2D",
      description: "2D test game",
      previewImage: "preview.svg",
      createScene,
    };

    const launch1 = shell.launch(game2d);
    const launch2 = shell.launch(game2d);
    expect(createScene).toHaveBeenCalledOnce();

    deferred.resolve?.(new Scene());
    await Promise.all([launch1, launch2]);

    expect(fake.scenes.has("arcade-2d")).toBe(true);
    expect(fake.currentScene()).toBe("arcade-2d");
    expect(shell.isCustomRuntimeActive()).toBe(false);

    // Subsequent launches reuse already-registered scene
    await shell.launch(game2d);
    expect(createScene).toHaveBeenCalledOnce();
  });

  it("suspends Excalibur when launching a Babylon 3D game and cleanly resumes on returnToLauncher", async () => {
    const fake = createFakeEngine();
    const { container, replaceChildren } = createFakeHostContainer();
    const { input, poll } = createMockInputController();
    const debug = new DebugRegistry();
    const playBack = vi.fn();
    const onSuspend = vi.fn();
    const onResume = vi.fn();

    const shell = new GameRuntimeShell({
      engine: fake.engine,
      input,
      launcherSceneKey: "launcher",
      hostContainer: container,
      debug,
      uiSounds: { playMove: vi.fn(), playConfirm: vi.fn(), playBack },
      onSuspend,
      onResume,
    });

    const start = vi.fn();
    const dispose = vi.fn();
    const captured: { returnToLauncher?: () => void } = {};

    const game3d: CustomGameModule = {
      id: "voxel-racer-3d",
      title: "Voxel Racer 3D",
      description: "3D Babylon game",
      previewImage: "preview.svg",
      runtime: "babylon",
      mount(_host, ctx): GameRuntimeHandle {
        captured.returnToLauncher = ctx.returnToLauncher;
        ctx.pollInput();
        ctx.debug?.register({
          gameId: "voxel-racer-3d",
          title: "Voxel Racer 3D",
          controls: [],
          getState: () => ({ ok: true }),
        });
        return { start, dispose };
      },
    };

    await shell.launch(game3d);

    expect(fake.goToScene).toHaveBeenCalledWith("__idle__");
    expect(fake.setInputEnabled).toHaveBeenCalledWith(false);
    expect(fake.clockStop).toHaveBeenCalledOnce();
    expect(onSuspend).toHaveBeenCalledOnce();
    expect(onResume).not.toHaveBeenCalled();
    expect(fake.engine.canvas.style.display).toBe("none");
    expect(container.style.display).toBe("flex");
    expect(poll).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledOnce();
    expect(shell.isCustomRuntimeActive()).toBe(true);
    expect(shell.getActiveCustomGameId()).toBe("voxel-racer-3d");
    expect(debug.getScene()).toBe("voxel-racer-3d");
    expect(debug.getActive()?.gameId).toBe("voxel-racer-3d");

    // Game requests return to launcher via context callback
    expect(captured.returnToLauncher).toBeDefined();
    captured.returnToLauncher?.();
    await Promise.resolve();

    expect(playBack).toHaveBeenCalledOnce();
    expect(dispose).toHaveBeenCalledOnce();
    expect(debug.getActive()).toBeNull();
    expect(debug.getScene()).toBe("launcher");
    expect(container.style.display).toBe("none");
    expect(replaceChildren).toHaveBeenCalled();
    expect(fake.engine.canvas.style.display).toBe("block");
    expect(fake.setInputEnabled).toHaveBeenCalledWith(true);
    expect(fake.clockStart).toHaveBeenCalledOnce();
    expect(onResume).toHaveBeenCalledOnce();
    expect(fake.currentScene()).toBe("launcher");
    expect(shell.isCustomRuntimeActive()).toBe(false);
    expect(shell.getActiveCustomGameId()).toBeNull();
  });

  it("disposes a stale custom handle if returnToLauncher fires while async mount is still in flight", async () => {
    const fake = createFakeEngine();
    const { container } = createFakeHostContainer();
    const { input } = createMockInputController();
    const shell = new GameRuntimeShell({
      engine: fake.engine,
      input,
      launcherSceneKey: "launcher",
      hostContainer: container,
    });

    const start = vi.fn();
    const dispose = vi.fn();
    const deferred: { resolve?: (handle: GameRuntimeHandle) => void } = {};

    const slow3dGame: CustomGameModule = {
      id: "slow-3d",
      title: "Slow 3D",
      description: "Async mount",
      previewImage: "",
      runtime: "babylon",
      mount: () =>
        new Promise<GameRuntimeHandle>((resolve) => {
          deferred.resolve = resolve;
        }),
    };

    const launchPromise = shell.launch(slow3dGame);
    await Promise.resolve();

    // User cancels / returns before mount finishes
    await shell.returnToLauncher();
    deferred.resolve?.({ start, dispose });
    await launchPromise;

    expect(start).not.toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledOnce();
    expect(shell.isCustomRuntimeActive()).toBe(false);
    expect(fake.currentScene()).toBe("launcher");
  });

  it("restores Excalibur launcher cleanly and hides host container if custom game mount throws", async () => {
    const fake = createFakeEngine();
    const { container, replaceChildren, createdWrappers } = createFakeHostContainer();
    const { input, setMouseRightAsTriggerLeft } = createMockInputController();
    const debug = new DebugRegistry();
    const shell = new GameRuntimeShell({
      engine: fake.engine,
      input,
      launcherSceneKey: "launcher",
      hostContainer: container,
      debug,
    });

    const broken3dGame: CustomGameModule = {
      id: "broken-3d",
      title: "Broken 3D",
      description: "Throws during mount",
      previewImage: "",
      runtime: "babylon",
      mount: () => Promise.reject(new Error("WebGL init failed")),
    };

    await expect(shell.launch(broken3dGame)).rejects.toThrow("WebGL init failed");
    expect(shell.isCustomRuntimeActive()).toBe(false);
    expect(container.style.display).toBe("none");
    expect(replaceChildren).toHaveBeenCalled();
    expect(createdWrappers[0]?.remove).toHaveBeenCalledOnce();
    expect(setMouseRightAsTriggerLeft).toHaveBeenCalledWith(true);
    expect(fake.engine.canvas.style.display).toBe("block");
    expect(fake.clockStart).toHaveBeenCalledOnce();
    expect(fake.currentScene()).toBe("launcher");
    expect(debug.getScene()).toBe("launcher");
  });

  it("isolates stale custom launches with dedicated mount wrappers and generation-guarded context", async () => {
    const fake = createFakeEngine();
    const { container, createdWrappers } = createFakeHostContainer();
    const { input, setMouseRightAsTriggerLeft } = createMockInputController();
    const debug = new DebugRegistry();
    const shell = new GameRuntimeShell({
      engine: fake.engine,
      input,
      launcherSceneKey: "launcher",
      hostContainer: container,
      debug,
    });

    const staleHandleDispose = vi.fn();
    const staleCtxHolder: { ctx?: Parameters<CustomGameModule["mount"]>[1] } = {};
    const deferred: { resolve?: (handle: GameRuntimeHandle) => void } = {};

    const slow3dGame: CustomGameModule = {
      id: "slow-3d",
      title: "Slow 3D",
      description: "Async mount",
      previewImage: "",
      runtime: "babylon",
      mount(_host, ctx) {
        staleCtxHolder.ctx = ctx;
        return new Promise<GameRuntimeHandle>((resolve) => {
          deferred.resolve = resolve;
        });
      },
    };

    const fast3dGame: CustomGameModule = {
      id: "fast-3d",
      title: "Fast 3D",
      description: "Sync mount",
      previewImage: "",
      runtime: "babylon",
      mount(_host, ctx) {
        ctx.debug?.register({
          gameId: "fast-3d",
          title: "Fast 3D",
          controls: [],
          getState: () => ({ fast: true }),
        });
        return { start: vi.fn(), dispose: vi.fn() };
      },
    };

    const staleLaunch = shell.launch(slow3dGame);
    await Promise.resolve();
    await shell.launch(fast3dGame);

    expect(createdWrappers).toHaveLength(2);
    expect(debug.getActive()?.gameId).toBe("fast-3d");
    expect(debug.getScene()).toBe("fast-3d");

    // Stale launch attempts to clobber debug handle, scene, or trigger returnToLauncher
    staleCtxHolder.ctx?.debug?.register({
      gameId: "slow-3d",
      title: "Slow 3D",
      controls: [],
      getState: () => ({ slow: true }),
    });
    staleCtxHolder.ctx?.debug?.setScene("slow-3d");
    staleCtxHolder.ctx?.debug?.unregister("fast-3d");
    staleCtxHolder.ctx?.returnToLauncher();

    expect(debug.getActive()?.gameId).toBe("fast-3d");
    expect(debug.getScene()).toBe("fast-3d");
    expect(shell.getActiveCustomGameId()).toBe("fast-3d");

    deferred.resolve?.({ start: vi.fn(), dispose: staleHandleDispose });
    await staleLaunch;

    expect(staleHandleDispose).toHaveBeenCalledOnce();
    expect(createdWrappers[0]?.remove).toHaveBeenCalledOnce();
    expect(shell.getActiveCustomGameId()).toBe("fast-3d");

    await shell.returnToLauncher();
    expect(setMouseRightAsTriggerLeft).toHaveBeenCalledWith(true);
  });

  it("returns cleanly to launcher when Excalibur createScene fails", async () => {
    const fake = createFakeEngine();
    const { container } = createFakeHostContainer();
    const { input } = createMockInputController();
    const debug = new DebugRegistry();
    const shell = new GameRuntimeShell({
      engine: fake.engine,
      input,
      launcherSceneKey: "launcher",
      hostContainer: container,
      debug,
    });

    const broken2dGame: ExcaliburGameModule = {
      id: "broken-2d",
      title: "Broken 2D",
      description: "Fails to load",
      previewImage: "",
      createScene: () => Promise.reject(new Error("Scene import failed")),
    };

    await expect(shell.launch(broken2dGame)).rejects.toThrow("Scene import failed");
    expect(fake.currentScene()).toBe("launcher");
    expect(debug.getScene()).toBe("launcher");
  });

  it("disposes active custom game when switching directly to a 2D Excalibur game or calling dispose()", async () => {
    const fake = createFakeEngine();
    const { container } = createFakeHostContainer();
    const { input } = createMockInputController();
    const shell = new GameRuntimeShell({
      engine: fake.engine,
      input,
      launcherSceneKey: "launcher",
      hostContainer: container,
    });

    const dispose3d = vi.fn();
    const game3d: CustomGameModule = {
      id: "demo-3d",
      title: "Demo 3D",
      description: "3D",
      previewImage: "",
      runtime: "babylon",
      mount: () => ({ start: vi.fn(), dispose: dispose3d }),
    };

    const game2d: ExcaliburGameModule = {
      id: "demo-2d",
      title: "Demo 2D",
      description: "2D",
      previewImage: "",
      createScene: () => new Scene(),
    };

    await shell.launch(game3d);
    expect(shell.isCustomRuntimeActive()).toBe(true);

    await shell.launch(game2d);
    expect(dispose3d).toHaveBeenCalledOnce();
    expect(shell.isCustomRuntimeActive()).toBe(false);
    expect(fake.currentScene()).toBe("demo-2d");

    await shell.launch(game3d);
    shell.dispose();
    expect(dispose3d).toHaveBeenCalledTimes(2);
    expect(shell.getActiveCustomGameId()).toBeNull();
  });

  it("exposes isCancelled, guards stale input mutations, and serializes overlapping goToScene transitions", async () => {
    const fake = createFakeEngine();
    const transitionLog: string[] = [];
    let releaseIdleTransition: () => void = () => {};
    fake.goToScene.mockImplementation((key: string) => {
      transitionLog.push(`start:${key}`);
      if (key === "__idle__") {
        return new Promise<void>((resolve) => {
          releaseIdleTransition = () => {
            transitionLog.push(`end:${key}`);
            resolve();
          };
        });
      }
      transitionLog.push(`end:${key}`);
      return Promise.resolve();
    });

    const { container } = createFakeHostContainer();
    const { input, setMouseRightAsTriggerLeft } = createMockInputController();
    const shell = new GameRuntimeShell({
      engine: fake.engine,
      input,
      launcherSceneKey: "launcher",
      hostContainer: container,
    });

    const slowMount = vi.fn(() => ({ start: vi.fn(), dispose: vi.fn() }));
    const slow3d: CustomGameModule = {
      id: "slow-idle-3d",
      title: "Slow Idle 3D",
      description: "3D",
      previewImage: "",
      runtime: "babylon",
      mount: slowMount,
    };

    // Start launching 3D (blocks inside goToScene("__idle__")), then returnToLauncher before it finishes
    const launchPromise = shell.launch(slow3d);
    const returnPromise = shell.returnToLauncher();

    expect(transitionLog).toEqual(["start:__idle__"]);
    releaseIdleTransition();
    await Promise.all([launchPromise, returnPromise]);

    // Transitions ran strictly sequentially without overlapping, ending on "launcher"
    expect(transitionLog).toEqual([
      "start:__idle__",
      "end:__idle__",
      "start:launcher",
      "end:launcher",
    ]);
    expect(slowMount).not.toHaveBeenCalled();

    // Verify isCancelled and generation-guarded input.setMouseRightAsTriggerLeft
    fake.goToScene.mockImplementation(() => Promise.resolve());
    const staleCtxHolder: { ctx?: Parameters<CustomGameModule["mount"]>[1] } = {};
    const deferred: { resolve?: (handle: GameRuntimeHandle) => void } = {};
    const async3d: CustomGameModule = {
      id: "async-3d",
      title: "Async 3D",
      description: "3D",
      previewImage: "",
      runtime: "babylon",
      mount(_host, ctx) {
        staleCtxHolder.ctx = ctx;
        expect(ctx.isCancelled?.()).toBe(false);
        return new Promise<GameRuntimeHandle>((resolve) => {
          deferred.resolve = resolve;
        });
      },
    };
    const fast3d: CustomGameModule = {
      id: "fast-3d",
      title: "Fast 3D",
      description: "3D",
      previewImage: "",
      runtime: "babylon",
      mount(_host, ctx) {
        ctx.input.setMouseRightAsTriggerLeft?.(false);
        return { start: vi.fn(), dispose: vi.fn() };
      },
    };

    const p1 = shell.launch(async3d);
    await Promise.resolve();
    setMouseRightAsTriggerLeft.mockClear();
    await shell.launch(fast3d);

    expect(staleCtxHolder.ctx?.isCancelled?.()).toBe(true);
    expect(setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(false);

    // Stale game attempting to reset mouse-right trigger mapping cannot clobber active game
    staleCtxHolder.ctx?.input.setMouseRightAsTriggerLeft?.(true);
    expect(setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(false);

    deferred.resolve?.({ start: vi.fn(), dispose: vi.fn() });
    await p1;
  });

  describe("shell chunk-fetch loading backdrop", () => {
    interface RichFakeElement {
      tagName: string;
      className: string;
      classList: { add: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> };
      dataset: Record<string, string>;
      style: Record<string, string>;
      textContent: string;
      children: RichFakeElement[];
      parentNode: RichFakeElement | null;
      ownerDocument: { createElement: (tag: string) => RichFakeElement };
      appendChild: (child: RichFakeElement) => RichFakeElement;
      removeChild: (child: RichFakeElement) => RichFakeElement;
      replaceChildren: (...nodes: RichFakeElement[]) => void;
      remove: () => void;
    }

    function createRichHostContainer(): { container: RichFakeElement } {
      const createEl = (tag: string): RichFakeElement => {
        const el: RichFakeElement = {
          tagName: tag.toUpperCase(),
          className: "",
          classList: { add: vi.fn(), remove: vi.fn() },
          dataset: {},
          style: {},
          textContent: "",
          children: [],
          parentNode: null,
          ownerDocument: doc,
          appendChild(child: RichFakeElement): RichFakeElement {
            if (child.parentNode) {
              child.parentNode.removeChild(child);
            }
            child.parentNode = el;
            el.children.push(child);
            return child;
          },
          removeChild(child: RichFakeElement): RichFakeElement {
            const idx = el.children.indexOf(child);
            if (idx >= 0) {
              el.children.splice(idx, 1);
              child.parentNode = null;
            }
            return child;
          },
          replaceChildren(...nodes: RichFakeElement[]): void {
            for (const existing of el.children) {
              existing.parentNode = null;
            }
            el.children = [];
            for (const node of nodes) {
              el.appendChild(node);
            }
          },
          remove(): void {
            el.parentNode?.removeChild(el);
          },
        };
        return el;
      };
      const doc = { createElement: createEl };
      const container = createEl("div");
      container.style["display"] = "none";
      return { container };
    }

    function findBackdrops(root: RichFakeElement): RichFakeElement[] {
      const out: RichFakeElement[] = [];
      const walk = (node: RichFakeElement): void => {
        if (node.dataset["shellLoading"] === "true") {
          out.push(node);
        }
        for (const child of node.children) {
          walk(child);
        }
      };
      walk(root);
      return out;
    }

    function collectText(root: RichFakeElement): string {
      const parts: string[] = [];
      const walk = (node: RichFakeElement): void => {
        if (node.tagName !== "STYLE" && node.textContent) {
          parts.push(node.textContent);
        }
        for (const child of node.children) {
          walk(child);
        }
      };
      walk(root);
      return parts.join(" ");
    }

    it("attaches opaque backdrop while game.mount() is pending and removes it synchronously before handle.start()", async () => {
      const fake = createFakeEngine();
      const { container } = createRichHostContainer();
      const { input, poll } = createMockInputController();
      const shell = new GameRuntimeShell({
        engine: fake.engine,
        input,
        launcherSceneKey: "launcher",
        hostContainer: container as unknown as HTMLElement,
      });

      const deferred: { resolve?: (handle: GameRuntimeHandle) => void } = {};
      let backdropCountAtStart = -1;

      const game3d: CustomGameModule = {
        id: "teardown",
        title: "Teardown",
        description: "3D heist",
        previewImage: "",
        runtime: "babylon",
        mount: () =>
          new Promise<GameRuntimeHandle>((resolve) => {
            deferred.resolve = resolve;
          }),
      };

      const launchPromise = shell.launch(game3d);
      await Promise.resolve();

      const pendingBackdrops = findBackdrops(container);
      expect(pendingBackdrops).toHaveLength(1);
      const backdrop = pendingBackdrops[0];
      expect(backdrop?.dataset["shellLoading"]).toBe("true");
      expect(backdrop?.dataset["shellLoadingGameId"]).toBe("teardown");
      expect(backdrop?.dataset["overlay"]).toBeUndefined();
      expect(backdrop?.style["zIndex"]).toBe("2");
      expect(backdrop).toBeDefined();
      if (backdrop) {
        expect(collectText(backdrop)).toContain("TEARDOWN");
        expect(collectText(backdrop)).toContain("LAUNCHING 3D GAME");
      }

      const styleNode = backdrop?.children.find((c) => c.tagName === "STYLE");
      expect(styleNode?.textContent).not.toContain("backdrop-filter");
      expect(poll).not.toHaveBeenCalled();

      deferred.resolve?.({
        start: () => {
          backdropCountAtStart = findBackdrops(container).length;
        },
        dispose: vi.fn(),
      });
      await launchPromise;

      expect(backdropCountAtStart).toBe(0);
      expect(findBackdrops(container)).toHaveLength(0);
    });

    it("removes shell backdrop on mount rejection, returnToLauncher() mid-import, and dispose()", async () => {
      const fake = createFakeEngine();
      const { container } = createRichHostContainer();
      const { input } = createMockInputController();
      const shell = new GameRuntimeShell({
        engine: fake.engine,
        input,
        launcherSceneKey: "launcher",
        hostContainer: container as unknown as HTMLElement,
      });

      // 1. Mount rejection
      const failDeferred: { reject?: (err: Error) => void } = {};
      const failingGame: CustomGameModule = {
        id: "fail-3d",
        title: "Fail 3D",
        description: "Rejects",
        previewImage: "",
        runtime: "babylon",
        mount: () =>
          new Promise<GameRuntimeHandle>((_resolve, reject) => {
            failDeferred.reject = reject;
          }),
      };
      const failPromise = shell.launch(failingGame);
      await Promise.resolve();
      expect(findBackdrops(container)).toHaveLength(1);
      failDeferred.reject?.(new Error("chunk failed"));
      await expect(failPromise).rejects.toThrow("chunk failed");
      expect(findBackdrops(container)).toHaveLength(0);

      // 2. returnToLauncher() mid-import
      const returnDeferred: { resolve?: (handle: GameRuntimeHandle) => void } = {};
      const cancelGame: CustomGameModule = {
        id: "cancel-3d",
        title: "Cancel 3D",
        description: "Cancelled mid-import",
        previewImage: "",
        runtime: "babylon",
        mount: () =>
          new Promise<GameRuntimeHandle>((resolve) => {
            returnDeferred.resolve = resolve;
          }),
      };
      const cancelPromise = shell.launch(cancelGame);
      await Promise.resolve();
      expect(findBackdrops(container)).toHaveLength(1);
      await shell.returnToLauncher();
      expect(findBackdrops(container)).toHaveLength(0);
      returnDeferred.resolve?.({ start: vi.fn(), dispose: vi.fn() });
      await cancelPromise;
      expect(findBackdrops(container)).toHaveLength(0);

      // 3. shell.dispose() mid-import
      const disposeDeferred: { resolve?: (handle: GameRuntimeHandle) => void } = {};
      const disposeGame: CustomGameModule = {
        id: "dispose-3d",
        title: "Dispose 3D",
        description: "Disposed mid-import",
        previewImage: "",
        runtime: "babylon",
        mount: () =>
          new Promise<GameRuntimeHandle>((resolve) => {
            disposeDeferred.resolve = resolve;
          }),
      };
      const disposePromise = shell.launch(disposeGame);
      await Promise.resolve();
      expect(findBackdrops(container)).toHaveLength(1);
      shell.dispose();
      expect(findBackdrops(container)).toHaveLength(0);
      disposeDeferred.resolve?.({ start: vi.fn(), dispose: vi.fn() });
      await disposePromise;
      expect(findBackdrops(container)).toHaveLength(0);
    });

    it("does not allow a stale launch settlement to remove a newer launch's active backdrop", async () => {
      const fake = createFakeEngine();
      const { container } = createRichHostContainer();
      const { input } = createMockInputController();
      const shell = new GameRuntimeShell({
        engine: fake.engine,
        input,
        launcherSceneKey: "launcher",
        hostContainer: container as unknown as HTMLElement,
      });

      const firstDeferred: { resolve?: (handle: GameRuntimeHandle) => void } = {};
      const secondDeferred: { resolve?: (handle: GameRuntimeHandle) => void } = {};

      const firstGame: CustomGameModule = {
        id: "first-3d",
        title: "First 3D",
        description: "Stale launch",
        previewImage: "",
        runtime: "babylon",
        mount: () =>
          new Promise<GameRuntimeHandle>((resolve) => {
            firstDeferred.resolve = resolve;
          }),
      };
      const secondGame: CustomGameModule = {
        id: "second-3d",
        title: "Second 3D",
        description: "Newer launch",
        previewImage: "",
        runtime: "babylon",
        mount: () =>
          new Promise<GameRuntimeHandle>((resolve) => {
            secondDeferred.resolve = resolve;
          }),
      };

      const p1 = shell.launch(firstGame);
      await Promise.resolve();
      expect(findBackdrops(container).map((b) => b.dataset["shellLoadingGameId"])).toEqual([
        "first-3d",
      ]);

      const p2 = shell.launch(secondGame);
      await Promise.resolve();
      expect(findBackdrops(container).map((b) => b.dataset["shellLoadingGameId"])).toEqual([
        "second-3d",
      ]);

      // First (stale) launch settles while second is still loading
      const firstDispose = vi.fn();
      firstDeferred.resolve?.({ start: vi.fn(), dispose: firstDispose });
      await p1;

      expect(firstDispose).toHaveBeenCalledOnce();
      // Second launch's backdrop MUST remain untouched!
      expect(findBackdrops(container).map((b) => b.dataset["shellLoadingGameId"])).toEqual([
        "second-3d",
      ]);

      // Now second launch settles cleanly
      const secondStart = vi.fn();
      secondDeferred.resolve?.({ start: secondStart, dispose: vi.fn() });
      await p2;
      expect(secondStart).toHaveBeenCalledOnce();
      expect(findBackdrops(container)).toHaveLength(0);
    });
  });
});
