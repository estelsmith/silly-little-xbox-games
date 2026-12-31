import { describe, expect, it, vi } from "vitest";
import {
  BabylonLoadingOverlay,
  createBabylonStartupSession,
  createFrameYielder,
  createWarmupPose,
  muteSceneForLoading,
  nowPerfMs,
  resolveLoadingInputMode,
  runConcurrentQueue,
  runWideFovShaderWarmup,
  shouldUseProgressiveLoading,
  type BabylonLoadingTheme,
  type LoadingInputMode,
  type StartupSessionInputLike,
} from "../src/shared/babylonLoading.ts";

interface FakeElement {
  tagName: string;
  className: string;
  classList: { add: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> };
  dataset: Record<string, string>;
  style: Record<string, string>;
  children: FakeElement[];
  parentNode: FakeElement | null;
  ownerDocument: FakeDocument;
  src: string;
  alt: string;
  draggable: boolean;
  textContent: string;
  appendChild: (child: FakeElement) => FakeElement;
  removeChild: (child: FakeElement) => FakeElement;
  replaceChildren: (...nodes: FakeElement[]) => void;
  remove: () => void;
}

interface FakeDocument {
  createElement: (tag: string) => FakeElement;
}

function createFakeDom(): { doc: FakeDocument; container: FakeElement } {
  const createEl = (tag: string): FakeElement => {
    const el: FakeElement = {
      tagName: tag.toUpperCase(),
      className: "",
      classList: { add: vi.fn(), remove: vi.fn() },
      dataset: {},
      style: {},
      children: [],
      parentNode: null,
      ownerDocument: doc,
      src: "",
      alt: "",
      draggable: false,
      textContent: "",
      appendChild(child: FakeElement): FakeElement {
        if (child.parentNode) {
          child.parentNode.removeChild(child);
        }
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      removeChild(child: FakeElement): FakeElement {
        const idx = el.children.indexOf(child);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      replaceChildren(...nodes: FakeElement[]): void {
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

  const doc: FakeDocument = {
    createElement: createEl,
  };
  const container = createEl("div");
  return { doc, container };
}

function findAll(root: FakeElement, predicate: (el: FakeElement) => boolean): FakeElement[] {
  const out: FakeElement[] = [];
  const walk = (node: FakeElement): void => {
    if (predicate(node)) {
      out.push(node);
    }
    for (const child of node.children) {
      walk(child);
    }
  };
  walk(root);
  return out;
}

function findField(root: FakeElement, field: string): FakeElement | undefined {
  return findAll(root, (el) => el.dataset["loadingField"] === field)[0];
}

const TEST_THEME: BabylonLoadingTheme = {
  background: "radial-gradient(ellipse at 50% 24%, #1a0d16 0%, #060a12 100%)",
  cardBackground: "rgba(10, 12, 18, 0.94)",
  cardBorder: "rgba(239, 68, 68, 0.55)",
  accentColor: "#ef4444",
  barGradient: "linear-gradient(90deg, #b91c1c, #ef4444, #f97316)",
  titleColor: "#f8fafc",
  eyebrowColor: "#f97316",
  subtitleColor: "#cbd5e1",
  stageColor: "#f8fafc",
  detailColor: "#94a3b8",
  keycapBg: "rgba(239, 68, 68, 0.16)",
  keycapBorder: "rgba(239, 68, 68, 0.5)",
};

describe("createWarmupPose", () => {
  it("looks from the camera position at the target", () => {
    expect(createWarmupPose(1, 2, 3, 1, 2, 9)).toEqual({ x: 1, y: 2, z: 3, yaw: 0, pitch: -0 });
    const downRight = createWarmupPose(0, 5, 0, 5, 0, 0);
    expect(downRight.yaw).toBeCloseTo(Math.PI / 2, 12);
    expect(downRight.pitch).toBeCloseTo(Math.PI / 4, 12);
  });
});

describe("nowPerfMs", () => {
  it("uses performance.now when available and falls back to Date.now when unavailable", () => {
    const perfNow = nowPerfMs();
    expect(typeof perfNow).toBe("number");
    expect(Number.isFinite(perfNow)).toBe(true);

    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "performance");
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(42_123);
    try {
      Object.defineProperty(globalThis, "performance", {
        configurable: true,
        writable: true,
        value: undefined,
      });
      expect(nowPerfMs()).toBe(42_123);
    } finally {
      dateNowSpy.mockRestore();
      if (originalDescriptor) {
        Object.defineProperty(globalThis, "performance", originalDescriptor);
      }
    }
  });
});

describe("shouldUseProgressiveLoading", () => {
  it("respects explicit boolean overrides and otherwise detects rendering canvas presence", () => {
    const canvasScene = {
      getEngine: () => ({ getRenderingCanvas: () => ({ tagName: "CANVAS" }) }),
    };
    const nullEngineScene = {
      getEngine: () => ({ getRenderingCanvas: () => null }),
    };

    expect(shouldUseProgressiveLoading(canvasScene)).toBe(true);
    expect(shouldUseProgressiveLoading(nullEngineScene)).toBe(false);
    expect(shouldUseProgressiveLoading(canvasScene, false)).toBe(false);
    expect(shouldUseProgressiveLoading(nullEngineScene, true)).toBe(true);
  });
});

describe("createFrameYielder", () => {
  it("supports customYieldFrame and cancels pending custom waiters cleanly", async () => {
    const deferred: { resolve?: () => void } = {};
    const customYieldFrame = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          deferred.resolve = resolve;
        }),
    );

    const yielder = createFrameYielder({ customYieldFrame });
    expect(yielder.isCancelled()).toBe(false);

    const p1 = yielder.yieldFrame();
    expect(customYieldFrame).toHaveBeenCalledOnce();
    deferred.resolve?.();
    await p1;

    // Pending custom waiter wakes immediately on cancel
    const p2 = yielder.yieldFrame();
    yielder.cancel();
    expect(yielder.isCancelled()).toBe(true);
    await p2;

    // Late resolution after cancel is harmless; idempotent cancel + immediate resolve when cancelled
    deferred.resolve?.();
    yielder.cancel();
    await yielder.yieldFrame();
    expect(customYieldFrame).toHaveBeenCalledTimes(2);
  });

  it("propagates active customYieldFrame errors and swallows late rejections after cancel", async () => {
    const throwingYielder = createFrameYielder({
      customYieldFrame: () => {
        throw new Error("sync yield boom");
      },
    });
    await expect(throwingYielder.yieldFrame()).rejects.toThrow("sync yield boom");

    const rejectingYielder = createFrameYielder({
      customYieldFrame: () => Promise.reject(new Error("async yield boom")),
    });
    await expect(rejectingYielder.yieldFrame()).rejects.toThrow("async yield boom");

    const deferred: { reject?: (err: Error) => void } = {};
    const cancelledYielder = createFrameYielder({
      customYieldFrame: () =>
        new Promise<void>((_resolve, reject) => {
          deferred.reject = reject;
        }),
    });
    const pending = cancelledYielder.yieldFrame();
    cancelledYielder.cancel();
    await pending;
    deferred.reject?.(new Error("late rejection"));
    await Promise.resolve();
  });

  it("uses requestAnimationFrame when available and cancels all concurrent waiters", async () => {
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    const cancelledIds: number[] = [];

    const origRaf = Object.getOwnPropertyDescriptor(globalThis, "requestAnimationFrame");
    const origCancelRaf = Object.getOwnPropertyDescriptor(globalThis, "cancelAnimationFrame");

    try {
      Object.defineProperty(globalThis, "requestAnimationFrame", {
        configurable: true,
        writable: true,
        value: (cb: FrameRequestCallback): number => {
          const id = nextId++;
          rafCallbacks.set(id, cb);
          return id;
        },
      });
      Object.defineProperty(globalThis, "cancelAnimationFrame", {
        configurable: true,
        writable: true,
        value: (id: number): void => {
          cancelledIds.push(id);
          rafCallbacks.delete(id);
        },
      });

      const yielder = createFrameYielder();
      const first = yielder.yieldFrame();
      expect(rafCallbacks.size).toBe(1);
      const firstCb = rafCallbacks.get(1);
      firstCb?.(16);
      await first;

      // Multiple concurrent waiters
      const w1 = yielder.yieldFrame();
      const w2 = yielder.yieldFrame();
      expect(rafCallbacks.size).toBe(3); // id 1 still in map unless deleted; 2 & 3 pending
      yielder.cancel();
      await Promise.all([w1, w2]);
      expect(cancelledIds).toEqual([2, 3]);
    } finally {
      if (origRaf) {
        Object.defineProperty(globalThis, "requestAnimationFrame", origRaf);
      } else {
        Reflect.deleteProperty(globalThis, "requestAnimationFrame");
      }
      if (origCancelRaf) {
        Object.defineProperty(globalThis, "cancelAnimationFrame", origCancelRaf);
      } else {
        Reflect.deleteProperty(globalThis, "cancelAnimationFrame");
      }
    }
  });

  it("falls back to setTimeout when requestAnimationFrame is unavailable and cancels timers cleanly", async () => {
    const origRaf = Object.getOwnPropertyDescriptor(globalThis, "requestAnimationFrame");
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

    try {
      Object.defineProperty(globalThis, "requestAnimationFrame", {
        configurable: true,
        writable: true,
        value: undefined,
      });

      const yielder = createFrameYielder();
      await yielder.yieldFrame();

      const w1 = yielder.yieldFrame();
      const w2 = yielder.yieldFrame();
      yielder.cancel();
      await Promise.all([w1, w2]);
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(2);
    } finally {
      clearTimeoutSpy.mockRestore();
      if (origRaf) {
        Object.defineProperty(globalThis, "requestAnimationFrame", origRaf);
      } else {
        Reflect.deleteProperty(globalThis, "requestAnimationFrame");
      }
    }
  });
});

describe("muteSceneForLoading", () => {
  it("mutes shadows, post-processes, and camera layerMask and restores exact values idempotently", () => {
    const scene = { shadowsEnabled: true, postProcessesEnabled: true };
    const camera = { layerMask: 0x0fffffff };

    const handle = muteSceneForLoading(scene, camera);
    expect(handle.isMuted()).toBe(true);
    expect(scene.shadowsEnabled).toBe(false);
    expect(scene.postProcessesEnabled).toBe(false);
    expect(camera.layerMask).toBe(0);

    handle.restore();
    expect(handle.isMuted()).toBe(false);
    expect(scene.shadowsEnabled).toBe(true);
    expect(scene.postProcessesEnabled).toBe(true);
    expect(camera.layerMask).toBe(0x0fffffff);

    // Second restore is a no-op and does not overwrite later changes
    scene.shadowsEnabled = false;
    camera.layerMask = 0x2;
    handle.restore();
    expect(scene.shadowsEnabled).toBe(false);
    expect(camera.layerMask).toBe(0x2);
  });

  it("preserves initially false flags, optional postProcessesEnabled, and null camera", () => {
    const sceneNoPost: { shadowsEnabled: boolean; postProcessesEnabled?: boolean } = {
      shadowsEnabled: false,
    };
    const handle = muteSceneForLoading(sceneNoPost, null);
    expect(sceneNoPost.shadowsEnabled).toBe(false);
    expect(sceneNoPost.postProcessesEnabled).toBeUndefined();

    handle.restore();
    expect(sceneNoPost.shadowsEnabled).toBe(false);
    expect(sceneNoPost.postProcessesEnabled).toBeUndefined();
  });
});

describe("runConcurrentQueue", () => {
  it("handles empty queues immediately and respects initial isInactive", async () => {
    const loadItem = vi.fn(() => Promise.resolve(true));
    const emptyActive = runConcurrentQueue<string>([], loadItem);
    expect(emptyActive.isDone()).toBe(true);
    expect(emptyActive.prioritize("a")).toBe(false);
    emptyActive.cancel();
    expect(await emptyActive.promise).toBe(true);
    expect(loadItem).not.toHaveBeenCalled();

    const emptyInactive = runConcurrentQueue<string>([], loadItem, {
      isInactive: () => true,
    });
    expect(emptyInactive.isDone()).toBe(true);
    expect(await emptyInactive.promise).toBe(false);
  });

  it("deduplicates items, enforces concurrency cap, supports prioritize(), and reports progress", async () => {
    let activeCount = 0;
    let maxActiveCount = 0;
    const startedOrder: string[] = [];
    const resolvers = new Map<string, (ok: boolean) => void>();
    const progressLog: { loaded: number; total: number; item: string; ok: boolean }[] = [];

    const handle = runConcurrentQueue(
      ["a", "b", "a", "c", "d", "e"],
      (item) => {
        startedOrder.push(item);
        activeCount += 1;
        maxActiveCount = Math.max(maxActiveCount, activeCount);
        return new Promise<boolean>((resolve) => {
          resolvers.set(item, (ok) => {
            activeCount -= 1;
            resolve(ok);
          });
        });
      },
      {
        concurrency: 2,
        alreadyLoaded: 3,
        totalCount: 10,
        onItemLoaded: (loaded, total, item, ok) => {
          progressLog.push({ loaded, total, item, ok });
        },
      },
    );

    expect(handle.isDone()).toBe(false);
    expect(startedOrder).toEqual(["a", "b"]);
    expect(maxActiveCount).toBe(2);

    // Unknown or in-flight items cannot be prioritized
    expect(handle.prioritize("missing")).toBe(false);
    expect(handle.prioritize("a")).toBe(false);

    // Prioritize "e" ahead of "c" and "d"
    expect(handle.prioritize("e")).toBe(true);
    // Already at front stays true
    expect(handle.prioritize("e")).toBe(true);

    resolvers.get("a")?.(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(startedOrder).toEqual(["a", "b", "e"]);

    resolvers.get("b")?.(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(startedOrder).toEqual(["a", "b", "e", "c"]);

    resolvers.get("e")?.(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(startedOrder).toEqual(["a", "b", "e", "c", "d"]);

    resolvers.get("c")?.(true);
    resolvers.get("d")?.(true);

    const completed = await handle.promise;
    expect(completed).toBe(true);
    expect(handle.isDone()).toBe(true);
    expect(handle.prioritize("d")).toBe(false);
    expect(maxActiveCount).toBe(2);
    expect(progressLog).toEqual([
      { loaded: 4, total: 10, item: "a", ok: true },
      { loaded: 5, total: 10, item: "b", ok: false },
      { loaded: 6, total: 10, item: "e", ok: true },
      { loaded: 7, total: 10, item: "c", ok: true },
      { loaded: 8, total: 10, item: "d", ok: true },
    ]);
  });

  it("clamps invalid concurrency, isolates item rejections, and invokes yieldFrame between items", async () => {
    const yieldFrame = vi.fn(() => Promise.resolve());
    const results: { item: string; ok: boolean }[] = [];

    const handle = runConcurrentQueue(
      ["ok-1", "boom", "ok-2"],
      (item) => {
        if (item === "boom") {
          return Promise.reject(new Error("network failed"));
        }
        return Promise.resolve(true);
      },
      {
        concurrency: 0,
        yieldFrame,
        onItemLoaded: (_loaded, _total, item, ok) => {
          results.push({ item, ok });
        },
      },
    );

    expect(await handle.promise).toBe(true);
    expect(results).toEqual([
      { item: "ok-1", ok: true },
      { item: "boom", ok: false },
      { item: "ok-2", ok: true },
    ]);
    // 2 yields between 3 sequential items (concurrency clamped to 1)
    expect(yieldFrame).toHaveBeenCalledTimes(2);

    // Yield rejection inside runConcurrentQueue is safely ignored
    const throwingYieldQueue = runConcurrentQueue(["x", "y"], () => Promise.resolve(true), {
      concurrency: Number.NaN,
      yieldFrame: () => Promise.reject(new Error("yield hiccup")),
    });
    expect(await throwingYieldQueue.promise).toBe(true);
  });

  it("stops early and returns false on cancel() or isInactive()", async () => {
    const resolvers: (() => void)[] = [];
    const started: string[] = [];
    const onItemLoaded = vi.fn();

    const handle = runConcurrentQueue(
      ["one", "two", "three"],
      (item) => {
        started.push(item);
        return new Promise<boolean>((resolve) => {
          resolvers.push(() => {
            resolve(true);
          });
        });
      },
      {
        concurrency: 1,
        onItemLoaded,
      },
    );

    expect(started).toEqual(["one"]);
    handle.cancel();
    expect(handle.prioritize("two")).toBe(false);
    resolvers[0]?.();

    expect(await handle.promise).toBe(false);
    expect(started).toEqual(["one"]);
    expect(onItemLoaded).not.toHaveBeenCalled();

    // External isInactive() becoming true mid-yield
    let inactive = false;
    const yieldSpy = vi.fn(() => {
      inactive = true;
      return Promise.resolve();
    });
    const inactiveHandle = runConcurrentQueue(["a", "b"], () => Promise.resolve(true), {
      concurrency: 1,
      isInactive: () => inactive,
      yieldFrame: yieldSpy,
    });
    expect(await inactiveHandle.promise).toBe(false);
    expect(yieldSpy).toHaveBeenCalledOnce();
  });
});

describe("BabylonLoadingOverlay", () => {
  it("renders themed 10-foot overlay, clamps progress, dirty-checks DOM writes, switches hints, resizes, and disposes cleanly", () => {
    const { container } = createFakeDom();
    const overlay = new BabylonLoadingOverlay(container as unknown as HTMLElement, {
      gameId: "test-game",
      eyebrow: "TEST EYEBROW",
      title: "TEST TITLE",
      subtitle: "Test Subtitle",
      cancelLabel: "Back to Menu",
      initialStage: "BOOTING",
      initialDetail: "Starting...",
      theme: TEST_THEME,
      initialWidth: 1280,
      initialHeight: 720,
    });

    expect(overlay.isVisible()).toBe(true);
    expect(container.children).toHaveLength(1);

    const root = container.children[0];
    expect(root).toBeDefined();
    if (!root) {
      return;
    }

    expect(root.className).toBe("bl-loading-overlay");
    expect(root.dataset["overlay"]).toBe("loading");
    expect(root.dataset["loadingGameId"]).toBe("test-game");
    expect(root.style["zIndex"]).toBe("90");
    expect(root.style["display"]).toBe("flex");
    expect(root.style["pointerEvents"]).toBe("auto");

    const styleEl = findAll(root, (el) => el.tagName === "STYLE")[0];
    expect(styleEl).toBeDefined();
    expect(styleEl?.textContent).not.toContain("backdrop-filter");
    expect(styleEl?.textContent).toContain("scaleX(0)");
    expect(styleEl?.textContent).toContain("width: 840px;");
    expect(styleEl?.textContent).toContain("font-size: 46px;");

    const stageEl = findField(root, "stage");
    const pctEl = findField(root, "pct");
    const barEl = findField(root, "bar");
    const detailEl = findField(root, "detail");
    const hintsEl = findField(root, "hints");
    expect(stageEl?.textContent).toBe("BOOTING");
    expect(pctEl?.textContent).toBe("0%");
    expect(barEl?.style["transform"]).toBe("scaleX(0)");
    expect(detailEl?.textContent).toBe("Starting...");
    expect(
      hintsEl?.children.some((c) => c.className === "bl-keycap" && c.textContent === "Esc"),
    ).toBe(true);
    expect(hintsEl?.children.some((c) => c.textContent === " Back to Menu")).toBe(true);

    // Clamping: >1, <0, NaN
    overlay.update(
      { active: true, progress: 1.75, stageLabel: "DONE", detailLabel: "Ready" },
      "keyboard-mouse",
    );
    expect(pctEl?.textContent).toBe("100%");
    expect(barEl?.style["transform"]).toBe("scaleX(1)");
    expect(stageEl?.textContent).toBe("DONE");
    expect(detailEl?.textContent).toBe("Ready");

    overlay.update(
      { active: true, progress: -0.5, stageLabel: "NEG", detailLabel: "Clamped low" },
      "keyboard-mouse",
    );
    expect(pctEl?.textContent).toBe("0%");
    expect(barEl?.style["transform"]).toBe("scaleX(0)");

    overlay.update(
      { active: true, progress: Number.NaN, stageLabel: "NAN", detailLabel: "Clamped NaN" },
      "keyboard-mouse",
    );
    expect(pctEl?.textContent).toBe("0%");
    expect(barEl?.style["transform"]).toBe("scaleX(0)");

    overlay.update(
      { active: true, progress: 0.425, stageLabel: "MODELS", detailLabel: "Loading 8/19..." },
      "keyboard-mouse",
    );
    expect(pctEl?.textContent).toBe("43%");
    expect(barEl?.style["transform"]).toBe("scaleX(0.425)");

    // Dirty-checking: repeated identical update() must not rewrite DOM fields
    let pctWrites = 0;
    let barWrites = 0;
    let stageWrites = 0;
    let detailWrites = 0;
    let hintsReplaceCalls = 0;

    if (pctEl && barEl && stageEl && detailEl && hintsEl) {
      let pctVal = pctEl.textContent;
      Object.defineProperty(pctEl, "textContent", {
        get: () => pctVal,
        set: (v: string) => {
          pctWrites += 1;
          pctVal = v;
        },
      });
      let barTransform = barEl.style["transform"] ?? "";
      Object.defineProperty(barEl.style, "transform", {
        get: () => barTransform,
        set: (v: string) => {
          barWrites += 1;
          barTransform = v;
        },
      });
      let stageVal = stageEl.textContent;
      Object.defineProperty(stageEl, "textContent", {
        get: () => stageVal,
        set: (v: string) => {
          stageWrites += 1;
          stageVal = v;
        },
      });
      let detailVal = detailEl.textContent;
      Object.defineProperty(detailEl, "textContent", {
        get: () => detailVal,
        set: (v: string) => {
          detailWrites += 1;
          detailVal = v;
        },
      });
      const origReplace = hintsEl.replaceChildren;
      hintsEl.replaceChildren = (...nodes: FakeElement[]): void => {
        hintsReplaceCalls += 1;
        origReplace(...nodes);
      };
    }

    overlay.update(
      { active: true, progress: 0.425, stageLabel: "MODELS", detailLabel: "Loading 8/19..." },
      "keyboard-mouse",
    );
    expect(pctWrites).toBe(0);
    expect(barWrites).toBe(0);
    expect(stageWrites).toBe(0);
    expect(detailWrites).toBe(0);
    expect(hintsReplaceCalls).toBe(0);

    // Switch to Xbox / Gamepad hints
    overlay.update(
      { active: true, progress: 0.425, stageLabel: "MODELS", detailLabel: "Loading 8/19..." },
      "xbox",
    );
    expect(hintsReplaceCalls).toBe(1);
    const xboxImg = hintsEl?.children.find((c) => c.dataset["xboxGlyph"] === "B");
    expect(xboxImg).toBeDefined();

    // Gamepad uses same Xbox glyph -> zero re-render
    overlay.update(
      { active: true, progress: 0.425, stageLabel: "MODELS", detailLabel: "Loading 8/19..." },
      "gamepad",
    );
    expect(hintsReplaceCalls).toBe(1);

    // Switch back to keyboard-mouse
    overlay.update(
      { active: true, progress: 0.425, stageLabel: "MODELS", detailLabel: "Loading 8/19..." },
      "keyboard-mouse",
    );
    expect(hintsReplaceCalls).toBe(2);
    expect(
      hintsEl?.children.some((c) => c.className === "bl-keycap" && c.textContent === "Esc"),
    ).toBe(true);

    // Resize scaling and clamping >= 0.25 + dirty check
    const stageContainer = findAll(root, (el) => el.className === "bl-loading-stage")[0];
    expect(stageContainer?.style["transform"]).toBe("scale(1)");
    overlay.resize(640, 360);
    expect(stageContainer?.style["transform"]).toBe("scale(0.5)");
    overlay.resize(100, 100);
    expect(stageContainer?.style["transform"]).toBe("scale(0.25)");
    overlay.resize(0, -10);
    expect(stageContainer?.style["transform"]).toBe("scale(1)");

    // Visibility transitions
    overlay.hide();
    expect(overlay.isVisible()).toBe(false);
    expect(root.style["display"]).toBe("none");
    expect(root.style["pointerEvents"]).toBe("none");

    overlay.setVisible(true);
    expect(overlay.isVisible()).toBe(true);
    expect(root.style["display"]).toBe("flex");

    overlay.update(null);
    expect(overlay.isVisible()).toBe(false);

    overlay.setVisible(true);
    overlay.update({ active: false, progress: 1, stageLabel: "DONE", detailLabel: "" });
    expect(overlay.isVisible()).toBe(false);

    // Idempotent dispose removes root + scoped style
    overlay.dispose();
    expect(container.children).toHaveLength(0);
    expect(overlay.isVisible()).toBe(false);
    overlay.dispose();
    overlay.update({ active: true, progress: 0.5, stageLabel: "X", detailLabel: "Y" });
    overlay.setVisible(true);
    overlay.resize(1920, 1080);
    expect(overlay.isVisible()).toBe(false);
  });

  it("supports visibleInitially: false, custom zIndex, and parentNode.removeChild fallback", () => {
    const { container } = createFakeDom();
    const overlay = new BabylonLoadingOverlay(container as unknown as HTMLElement, {
      gameId: "custom-z",
      eyebrow: "EYEBROW",
      title: "TITLE",
      theme: { ...TEST_THEME, zIndex: 120 },
      visibleInitially: false,
    });

    expect(overlay.isVisible()).toBe(false);
    const root = container.children[0];
    expect(root?.style["zIndex"]).toBe("120");
    expect(root?.style["display"]).toBe("none");

    // Simulate element without .remove() method and hints without .replaceChildren()
    if (root) {
      const hints = findField(root, "hints");
      if (hints) {
        Reflect.deleteProperty(hints, "replaceChildren");
        overlay.update(
          { active: true, progress: 0.5, stageLabel: "LOAD", detailLabel: "Testing" },
          "xbox",
        );
        expect(hints.children.some((c) => c.dataset["xboxGlyph"] === "B")).toBe(true);
      }
      Reflect.deleteProperty(root, "remove");
    }
    overlay.dispose();
    expect(container.children).toHaveLength(0);
  });

  it("no-ops safely on minimal fake DOM containers without classList or appendChild", () => {
    const bareContainer = { style: {} } as unknown as HTMLElement;
    const bareOverlay = new BabylonLoadingOverlay(bareContainer, {
      gameId: "bare",
      eyebrow: "E",
      title: "T",
      theme: TEST_THEME,
    });
    expect(bareOverlay.isVisible()).toBe(false);
    bareOverlay.update({ active: true, progress: 0.5, stageLabel: "S", detailLabel: "D" });
    bareOverlay.resize(800, 450);
    bareOverlay.hide();
    bareOverlay.dispose();

    // Container has appendChild + createElement, but created element lacks classList
    const appendChild = vi.fn();
    const minimalContainer = {
      appendChild,
      ownerDocument: {
        createElement: () => ({ style: {} }),
      },
    } as unknown as HTMLElement;
    const minimalOverlay = new BabylonLoadingOverlay(minimalContainer, {
      gameId: "minimal",
      eyebrow: "E",
      title: "T",
      theme: TEST_THEME,
    });
    expect(appendChild).not.toHaveBeenCalled();
    expect(minimalOverlay.isVisible()).toBe(false);
    minimalOverlay.dispose();
  });

  it("sanitizes gameId to lowercase [a-z0-9-] for dataset and scoped CSS while preserving valid kebab-case IDs", () => {
    const { container } = createFakeDom();
    const overlay = new BabylonLoadingOverlay(container as unknown as HTMLElement, {
      gameId: "My_Game! 42-Alpha",
      eyebrow: "E",
      title: "T",
      theme: TEST_THEME,
    });
    const root = container.children[0];
    expect(root?.dataset["loadingGameId"]).toBe("mygame42-alpha");
    const styleEl = root ? findAll(root, (el) => el.tagName === "STYLE")[0] : undefined;
    expect(styleEl?.textContent).toContain('[data-loading-game-id="mygame42-alpha"]');
    overlay.dispose();

    const fallbackOverlay = new BabylonLoadingOverlay(container as unknown as HTMLElement, {
      gameId: "!!!___",
      eyebrow: "E",
      title: "T",
      theme: TEST_THEME,
    });
    expect(container.children[0]?.dataset["loadingGameId"]).toBe("game");
    fallbackOverlay.dispose();
  });
});

describe("runWideFovShaderWarmup", () => {
  interface RecordedFrame {
    readonly pos: [number, number, number];
    readonly rot: [number, number, number];
    readonly up?: [number, number, number];
    readonly fov: number;
  }

  function createCamera(withUpVector = true): {
    fov: number;
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
    upVector?: { x: number; y: number; z: number };
  } {
    return {
      fov: 0.8,
      position: { x: 1, y: 2, z: 3 },
      rotation: { x: 0.1, y: 0.25, z: -0.05 },
      ...(withUpVector ? { upVector: { x: 0, y: 1, z: 0 } } : {}),
    };
  }

  it("runs default 2-pass hemisphere sweep, restores camera state, calls onAfterRestore, and renders restored frame", () => {
    const camera = createCamera(true);
    const frames: RecordedFrame[] = [];
    const callOrder: string[] = [];

    const scene = {
      render: vi.fn(() => {
        callOrder.push("render");
        frames.push({
          pos: [camera.position.x, camera.position.y, camera.position.z],
          rot: [camera.rotation.x, camera.rotation.y, camera.rotation.z],
          up: camera.upVector
            ? [camera.upVector.x, camera.upVector.y, camera.upVector.z]
            : undefined,
          fov: camera.fov,
        });
      }),
    };

    runWideFovShaderWarmup(scene, camera, {
      onAfterRestore: () => {
        callOrder.push("onAfterRestore");
        expect(camera.fov).toBeCloseTo(0.8);
        expect(camera.rotation.y).toBeCloseTo(0.25);
      },
    });

    expect(callOrder).toEqual(["render", "render", "onAfterRestore", "render"]);
    expect(frames).toHaveLength(3);
    // Pass 1: original pose with default wide FOV (1.55)
    expect(frames[0]?.pos).toEqual([1, 2, 3]);
    expect(frames[0]?.rot).toEqual([0.1, 0.25, -0.05]);
    expect(frames[0]?.fov).toBeCloseTo(1.55);
    // Pass 2: +PI yaw at wide FOV
    expect(frames[1]?.pos).toEqual([1, 2, 3]);
    expect(frames[1]?.rot[0]).toBeCloseTo(0.1);
    expect(frames[1]?.rot[1]).toBeCloseTo(0.25 + Math.PI);
    expect(frames[1]?.rot[2]).toBeCloseTo(-0.05);
    expect(frames[1]?.fov).toBeCloseTo(1.55);
    // Restored frame
    expect(frames[2]?.pos).toEqual([1, 2, 3]);
    expect(frames[2]?.rot).toEqual([0.1, 0.25, -0.05]);
    expect(frames[2]?.fov).toBeCloseTo(0.8);
  });

  it("supports custom poses, custom warmupFov, and renderRestoredFrame: false", () => {
    const camera = createCamera(false);
    const frames: RecordedFrame[] = [];
    const onAfterRestore = vi.fn();

    const scene = {
      render: vi.fn(() => {
        frames.push({
          pos: [camera.position.x, camera.position.y, camera.position.z],
          rot: [camera.rotation.x, camera.rotation.y, camera.rotation.z],
          fov: camera.fov,
        });
      }),
    };

    runWideFovShaderWarmup(scene, camera, {
      warmupFov: 1.7,
      poses: [
        { x: 10, y: 20, z: 30, yaw: 1.2, pitch: -0.3 },
        { x: -5, y: 4, z: 8, yaw: 2.5, pitch: 0.4, roll: 0.15, fov: 1.9 },
      ],
      onAfterRestore,
      renderRestoredFrame: false,
    });

    expect(frames).toEqual([
      { pos: [10, 20, 30], rot: [-0.3, 1.2, 0], fov: 1.7 },
      { pos: [-5, 4, 8], rot: [0.4, 2.5, 0.15], fov: 1.9 },
    ]);
    expect(onAfterRestore).toHaveBeenCalledOnce();
    expect(camera.position).toEqual({ x: 1, y: 2, z: 3 });
    expect(camera.rotation).toEqual({ x: 0.1, y: 0.25, z: -0.05 });
    expect(camera.fov).toBe(0.8);
  });

  it("always restores position, rotation, upVector, and fov in try/finally if render throws", () => {
    const camera = createCamera(true);
    const onAfterRestore = vi.fn();
    let pass = 0;

    const scene = {
      render: vi.fn(() => {
        pass += 1;
        if (camera.upVector) {
          camera.upVector.x = 0.5;
          camera.upVector.y = 0.5;
          camera.upVector.z = -0.7;
        }
        if (pass === 2) {
          throw new Error("shader compile failed");
        }
      }),
    };

    expect(() => {
      runWideFovShaderWarmup(scene, camera, { onAfterRestore });
    }).toThrow("shader compile failed");

    expect(camera.position).toEqual({ x: 1, y: 2, z: 3 });
    expect(camera.rotation).toEqual({ x: 0.1, y: 0.25, z: -0.05 });
    expect(camera.upVector).toEqual({ x: 0, y: 1, z: 0 });
    expect(camera.fov).toBe(0.8);
    expect(onAfterRestore).not.toHaveBeenCalled();
  });

  it("respects isCancelled before passes, between passes, and before restored render", () => {
    const camera = createCamera(true);
    const render = vi.fn();
    const onAfterRestore = vi.fn();

    // Cancelled immediately
    runWideFovShaderWarmup({ render }, camera, { isCancelled: () => true, onAfterRestore });
    expect(render).not.toHaveBeenCalled();
    expect(onAfterRestore).not.toHaveBeenCalled();

    // Cancelled after first pass of default sweep
    let cancelled = false;
    const renderPass1Only = vi.fn(() => {
      cancelled = true;
    });
    runWideFovShaderWarmup({ render: renderPass1Only }, camera, {
      isCancelled: () => cancelled,
      onAfterRestore,
    });
    expect(renderPass1Only).toHaveBeenCalledOnce();
    expect(onAfterRestore).not.toHaveBeenCalled();
    expect(camera.fov).toBe(0.8);
    expect(camera.rotation.y).toBe(0.25);

    // Cancelled mid custom poses
    let poseCancelled = false;
    const renderPose = vi.fn(() => {
      poseCancelled = true;
    });
    runWideFovShaderWarmup({ render: renderPose }, camera, {
      poses: [
        { x: 5, y: 6, z: 7, yaw: 1, pitch: 0.2 },
        { x: 8, y: 9, z: 10, yaw: 2, pitch: -0.2 },
      ],
      isCancelled: () => poseCancelled,
      onAfterRestore,
    });
    expect(renderPose).toHaveBeenCalledOnce();
    expect(onAfterRestore).not.toHaveBeenCalled();
    expect(camera.position).toEqual({ x: 1, y: 2, z: 3 });
  });

  it("clears rotationQuaternion during warmup passes and restores it cleanly before onAfterRestore and on errors", () => {
    const quat = { x: 0.1, y: 0.7, z: -0.2, w: 0.67 };
    const camera = {
      ...createCamera(true),
      rotationQuaternion: quat as { x: number; y: number; z: number; w: number } | null,
    };

    const recordedQuats: Array<{ x: number; y: number; z: number; w: number } | null> = [];
    const recordedYaws: number[] = [];

    runWideFovShaderWarmup(
      {
        render: () => {
          recordedQuats.push(camera.rotationQuaternion);
          recordedYaws.push(camera.rotation.y);
        },
      },
      camera,
      {
        onAfterRestore: () => {
          expect(camera.rotationQuaternion).toBe(quat);
          expect(camera.rotationQuaternion).toEqual({ x: 0.1, y: 0.7, z: -0.2, w: 0.67 });
        },
      },
    );

    // Passes 1 & 2 clear rotationQuaternion so Euler yaw (+PI) takes effect; restored frame has original quaternion
    expect(recordedQuats).toEqual([null, null, quat]);
    expect(recordedYaws[0]).toBeCloseTo(0.25);
    expect(recordedYaws[1]).toBeCloseTo(0.25 + Math.PI);
    expect(recordedYaws[2]).toBeCloseTo(0.25);
    expect(camera.rotationQuaternion).toBe(quat);

    // Custom Euler poses also clear rotationQuaternion and restore even when scene.render throws
    const poseQuats: Array<{ x: number; y: number; z: number; w: number } | null> = [];
    expect(() => {
      runWideFovShaderWarmup(
        {
          render: () => {
            poseQuats.push(camera.rotationQuaternion);
            if (poseQuats.length === 1) {
              throw new Error("warmup boom");
            }
          },
        },
        camera,
        {
          poses: [{ x: 4, y: 5, z: 6, yaw: 1.5, pitch: -0.2 }],
        },
      );
    }).toThrow("warmup boom");

    expect(poseQuats).toEqual([null]);
    expect(camera.rotationQuaternion).toBe(quat);
    expect(camera.rotationQuaternion).toEqual({ x: 0.1, y: 0.7, z: -0.2, w: 0.67 });
    expect(camera.rotation).toEqual({ x: 0.1, y: 0.25, z: -0.05 });
    expect(camera.fov).toBe(0.8);
  });
});

describe("resolveLoadingInputMode", () => {
  it("prioritizes debugOverride, then active binding kind, then gamepadConnected fallback", () => {
    const makeInput = (
      bindingKind: string | null | undefined,
      gamepadConnected: boolean,
      includeGetLastActiveBinding = true,
    ) => ({
      ...(includeGetLastActiveBinding
        ? {
            getLastActiveBinding: () =>
              bindingKind === null || bindingKind === undefined
                ? bindingKind
                : { kind: bindingKind },
          }
        : {}),
      getSnapshot: () => ({ gamepadConnected }),
    });

    // Explicit debug overrides win unconditionally
    expect(resolveLoadingInputMode(makeInput("keyboard", false), "xbox")).toBe("xbox");
    expect(resolveLoadingInputMode(makeInput("keyboard", false), "gamepad")).toBe("gamepad");
    expect(resolveLoadingInputMode(makeInput("gamepad", true), "keyboard-mouse")).toBe(
      "keyboard-mouse",
    );

    // Active binding overrides gamepadConnected when debugOverride is null/undefined
    expect(resolveLoadingInputMode(makeInput("gamepad", false), null)).toBe("xbox");
    expect(resolveLoadingInputMode(makeInput("keyboard", true), undefined)).toBe("keyboard-mouse");
    expect(resolveLoadingInputMode(makeInput("mouse", true))).toBe("keyboard-mouse");

    // Fallback to gamepadConnected when active binding is null/undefined or method absent
    expect(resolveLoadingInputMode(makeInput(null, true))).toBe("xbox");
    expect(resolveLoadingInputMode(makeInput(undefined, false))).toBe("keyboard-mouse");
    expect(resolveLoadingInputMode(makeInput(null, true, false))).toBe("xbox");
    expect(resolveLoadingInputMode(makeInput(null, false, false))).toBe("keyboard-mouse");
  });
});

describe("createBabylonStartupSession", () => {
  function createMockScene(hasCanvas: boolean): {
    shadowsEnabled: boolean;
    postProcessesEnabled: boolean;
    isDisposed: boolean;
    getEngine: () => { getRenderingCanvas: () => unknown };
  } {
    return {
      shadowsEnabled: true,
      postProcessesEnabled: true,
      isDisposed: false,
      getEngine: () => ({
        getRenderingCanvas: () => (hasCanvas ? { tagName: "CANVAS" } : null),
      }),
    };
  }

  function createMockInput(opts?: {
    gamepadConnected?: boolean;
    bindingKind?: string | null;
    cancel?: boolean;
    pause?: boolean;
  }): StartupSessionInputLike {
    return {
      getLastActiveBinding: () => (opts?.bindingKind ? { kind: opts.bindingKind } : null),
      getSnapshot: () => ({
        gamepadConnected: opts?.gamepadConnected ?? false,
        justPressed: {
          cancel: opts?.cancel ?? false,
          pause: opts?.pause ?? false,
        },
      }),
    };
  }

  it("handles synchronous / headless mode without overlay, render muting, or post-load guard", () => {
    const { container } = createFakeDom();
    const scene = createMockScene(false);
    const camera = { layerMask: 0x0fffffff };
    const onCancel = vi.fn();

    const session = createBabylonStartupSession({
      scene,
      container: container as unknown as HTMLElement,
      overlay: {
        gameId: "sync-game",
        eyebrow: "E",
        title: "T",
        theme: TEST_THEME,
      },
      camera,
    });

    expect(session.progressive).toBe(false);
    expect(session.overlay).toBeNull();
    expect(container.children).toHaveLength(0);
    expect(session.isLoading()).toBe(false);
    expect(session.isCancelled()).toBe(false);
    expect(session.getProgress()).toBe(1);
    expect(session.getColdLoadMs()).toBe(0);
    expect(scene.shadowsEnabled).toBe(true);
    expect(scene.postProcessesEnabled).toBe(true);
    expect(camera.layerMask).toBe(0x0fffffff);
    expect(session.mute(camera)).toBeNull();
    expect(session.tickLoading(createMockInput({ cancel: true }), { onCancel })).toBe(false);
    expect(onCancel).not.toHaveBeenCalled();
    expect(session.consumePostLoadGuard()).toBe(false);

    session.setProgress(0.5, "IGNORED", "IGNORED");
    expect(session.getProgress()).toBe(1);

    session.finish();
    expect(session.getColdLoadMs()).toBe(0);
    expect(session.consumePostLoadGuard()).toBe(false);

    session.resize(640, 360);
    session.dispose();
    expect(session.isCancelled()).toBe(true);
  });

  it("manages progressive startup lifecycle: immediate mute, progress, resize, finish, coldLoadMs, and post-load guard", () => {
    const { container } = createFakeDom();
    const scene = createMockScene(true);
    const camera = { layerMask: 0x0fffffff };
    const customYield = vi.fn(() => Promise.resolve());

    const session = createBabylonStartupSession({
      scene,
      container: container as unknown as HTMLElement,
      overlay: {
        gameId: "prog-game",
        eyebrow: "LOADING",
        title: "PROG GAME",
        theme: TEST_THEME,
      },
      camera,
      yieldFrame: customYield,
      postLoadGuardFrames: 3,
      mountStartMs: nowPerfMs() - 25,
    });

    expect(session.progressive).toBe(true);
    expect(session.overlay).not.toBeNull();
    expect(session.overlay?.isVisible()).toBe(true);
    expect(session.isLoading()).toBe(true);
    expect(session.getProgress()).toBe(0);
    expect(session.getColdLoadMs()).toBeNull();

    // Camera + scene were immediately muted
    expect(scene.shadowsEnabled).toBe(false);
    expect(scene.postProcessesEnabled).toBe(false);
    expect(camera.layerMask).toBe(0);

    // Calling mute() again is idempotent and returns existing handle
    const handleA = session.mute(camera);
    const handleB = session.mute({ layerMask: 0x3 });
    expect(handleA).not.toBeNull();
    expect(handleB).toBe(handleA);

    // Progress updates overlay and clamps
    session.setProgress(0.45, "STAGE 2", "Streaming models");
    expect(session.getProgress()).toBe(0.45);
    const root = container.children[0];
    expect(root ? findField(root, "pct")?.textContent : undefined).toBe("45%");
    expect(root ? findField(root, "stage")?.textContent : undefined).toBe("STAGE 2");
    expect(root ? findField(root, "detail")?.textContent : undefined).toBe("Streaming models");

    session.setProgress(2.5, "CLAMPED", "High");
    expect(session.getProgress()).toBe(1);

    // Resize forwards to overlay
    session.resize(640, 360);
    const stageEl = root
      ? findAll(root, (el) => el.className === "bl-loading-stage")[0]
      : undefined;
    expect(stageEl?.style["transform"]).toBe("scale(0.5)");

    // Finish restores render mute, hides overlay, records coldLoadMs, and arms guard frames
    session.finish();
    expect(session.isLoading()).toBe(false);
    expect(session.getProgress()).toBe(1);
    expect(session.overlay?.isVisible()).toBe(false);
    expect(scene.shadowsEnabled).toBe(true);
    expect(scene.postProcessesEnabled).toBe(true);
    expect(camera.layerMask).toBe(0x0fffffff);
    const recordedColdLoadMs = session.getColdLoadMs();
    expect(typeof recordedColdLoadMs).toBe("number");
    expect(Number(recordedColdLoadMs)).toBeGreaterThanOrEqual(0);

    // Post-load guard decrements 3 times then returns false
    expect(session.consumePostLoadGuard()).toBe(true);
    expect(session.consumePostLoadGuard()).toBe(true);
    expect(session.consumePostLoadGuard()).toBe(true);
    expect(session.consumePostLoadGuard()).toBe(false);

    // Second finish() is idempotent and does not re-arm post-load guard
    session.finish();
    expect(session.consumePostLoadGuard()).toBe(false);
    expect(session.getColdLoadMs()).toBe(recordedColdLoadMs);

    session.dispose();
    expect(container.children).toHaveLength(0);
  });

  it("tracks queues, cancels them and yielder on abort(), handles tickLoading cancel/pause/debugPaused, and checks external cancellation", async () => {
    const { container } = createFakeDom();
    const scene = createMockScene(true);
    const camera = { layerMask: 0x5 };
    let contextCancelled = false;

    const session = createBabylonStartupSession({
      scene,
      container: container as unknown as HTMLElement,
      overlay: {
        gameId: "abort-game",
        eyebrow: "LOADING",
        title: "ABORT GAME",
        theme: TEST_THEME,
      },
      isContextCancelled: () => contextCancelled,
    });

    // Late mute after camera creation
    expect(scene.shadowsEnabled).toBe(true);
    const muteHandle = session.mute(camera);
    expect(muteHandle?.isMuted()).toBe(true);
    expect(scene.shadowsEnabled).toBe(false);
    expect(camera.layerMask).toBe(0);

    // Track queues (including null safety and untrack)
    const q1 = { cancel: vi.fn() };
    const q2 = { cancel: vi.fn() };
    const q3 = { cancel: vi.fn() };
    session.trackQueue(null);
    session.untrackQueue(null);
    session.trackQueue(q1);
    session.trackQueue(q2);
    session.trackQueue(q3);
    session.untrackQueue(q2);

    // tickLoading updates input mode (including debugInputModeOverride) and respects debugPaused
    const onCancel = vi.fn();
    let override: LoadingInputMode | null = "xbox";
    expect(
      session.tickLoading(createMockInput({ cancel: true, pause: true }), {
        debugPaused: true,
        debugInputModeOverride: override,
        onCancel,
      }),
    ).toBe(true);
    expect(onCancel).not.toHaveBeenCalled();
    expect(session.isCancelled()).toBe(false);

    const root = container.children[0];
    const hintsEl = root ? findField(root, "hints") : undefined;
    expect(hintsEl?.children.some((c) => c.dataset["xboxGlyph"] === "B")).toBe(true);

    // Preserves xbox input mode across setProgress
    session.setProgress(0.3, "AUDIO", "Decoding");
    expect(hintsEl?.children.some((c) => c.dataset["xboxGlyph"] === "B")).toBe(true);

    // Switch back to keyboard via tickLoading + press pause to abort
    override = null;
    const pendingYield = session.yielder.yieldFrame();
    expect(
      session.tickLoading(createMockInput({ bindingKind: "keyboard", pause: true }), {
        debugPaused: false,
        debugInputModeOverride: override,
        onCancel,
      }),
    ).toBe(true);

    expect(onCancel).toHaveBeenCalledOnce();
    expect(session.isCancelled()).toBe(true);
    expect(session.yielder.isCancelled()).toBe(true);
    await pendingYield;

    expect(q1.cancel).toHaveBeenCalledOnce();
    expect(q2.cancel).not.toHaveBeenCalled();
    expect(q3.cancel).toHaveBeenCalledOnce();
    expect(scene.shadowsEnabled).toBe(true);
    expect(camera.layerMask).toBe(0x5);

    // Subsequent tickLoading while aborted does not double-fire onCancel
    expect(
      session.tickLoading(createMockInput({ cancel: true }), {
        onCancel,
      }),
    ).toBe(true);
    expect(onCancel).toHaveBeenCalledOnce();

    // Tracking a queue after abort cancels it immediately
    const lateQueue = { cancel: vi.fn() };
    session.trackQueue(lateQueue);
    expect(lateQueue.cancel).toHaveBeenCalledOnce();

    session.dispose();

    // Separate session checks scene.isDisposed and isContextCancelled predicates
    const scene2 = createMockScene(true);
    const session2 = createBabylonStartupSession({
      scene: scene2,
      isContextCancelled: () => contextCancelled,
    });
    expect(session2.isCancelled()).toBe(false);
    contextCancelled = true;
    expect(session2.isCancelled()).toBe(true);
    contextCancelled = false;
    expect(session2.isCancelled()).toBe(false);
    scene2.isDisposed = true;
    expect(session2.isCancelled()).toBe(true);
    session2.restoreRenderMute();
    session2.dispose();
  });
});
