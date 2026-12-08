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
import { mountImDigginYourHole } from "./index.ts";

interface FakeDomNode {
  tagName: string;
  className: string;
  textContent: string;
  type?: string;
  dataset: Record<string, string>;
  style: Record<string, string>;
  children: FakeDomNode[];
  listeners: Map<string, ((e: unknown) => void)[]>;
  width: number;
  height: number;
  tabIndex: number;
  removed: boolean;
  appendChild(child: FakeDomNode): FakeDomNode;
  replaceChildren(...nodes: FakeDomNode[]): void;
  addEventListener(type: string, cb: (e: unknown) => void): void;
  removeEventListener(type: string, cb: (e: unknown) => void): void;
  getContext(): null;
  remove(): void;
}

function createFakeDomElement(tagName: string): FakeDomNode {
  const node: FakeDomNode = {
    tagName,
    className: "",
    textContent: "",
    dataset: {},
    style: {},
    children: [],
    listeners: new Map(),
    width: 0,
    height: 0,
    tabIndex: 0,
    removed: false,
    appendChild(child: FakeDomNode) {
      this.children.push(child);
      return child;
    },
    replaceChildren(...nodes: FakeDomNode[]) {
      this.children = [...nodes];
    },
    addEventListener(type: string, cb: (e: unknown) => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(cb);
      this.listeners.set(type, list);
    },
    removeEventListener(type: string, cb: (e: unknown) => void) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(
        type,
        list.filter((fn) => fn !== cb),
      );
    },
    getContext: () => null,
    remove() {
      this.removed = true;
    },
  };
  return node;
}

function createFakeHostContainer(): {
  container: HTMLElement;
  rootNode: FakeDomNode;
} {
  const rootNode = createFakeDomElement("div");
  const container = {
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: "default" },
    ownerDocument: {
      createElement: (tag: string) => createFakeDomElement(tag),
    },
    appendChild: (node: FakeDomNode) => rootNode.appendChild(node),
  } as unknown as HTMLElement;

  return { container, rootNode };
}

function findNodesByDataset(root: FakeDomNode, key: string): FakeDomNode[] {
  const results: FakeDomNode[] = [];
  const visit = (n: FakeDomNode): void => {
    if (key in n.dataset) {
      results.push(n);
    }
    for (const child of n.children) {
      visit(child);
    }
  };
  visit(root);
  return results;
}

function createMockInput(): {
  reader: InputReader;
  rumbleSpy: ReturnType<typeof vi.fn>;
  setSnapshot(
    overrides: Partial<{
      held: Partial<Record<InputAction, boolean>>;
      justPressed: Partial<Record<InputAction, boolean>>;
      moveX: number;
      moveY: number;
      gamepadConnected: boolean;
    }>,
  ): void;
} {
  let snapshot: InputSnapshot = {
    held: createEmptyActionMap(),
    justPressed: createEmptyActionMap(),
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    gamepadConnected: false,
  };
  const rumbleSpy = vi.fn();

  const reader: InputReader = {
    getSnapshot: () => snapshot,
    isHeld: (a) => snapshot.held[a],
    justPressed: (a) => snapshot.justPressed[a],
    rumble: rumbleSpy,
  };

  return {
    reader,
    rumbleSpy,
    setSnapshot(overrides) {
      snapshot = {
        held: { ...createEmptyActionMap(), ...overrides.held },
        justPressed: { ...createEmptyActionMap(), ...overrides.justPressed },
        moveX: overrides.moveX ?? 0,
        moveY: overrides.moveY ?? 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: overrides.gamepadConnected ?? false,
      };
    },
  };
}

describe("I'm Diggin' Your Hole Babylon.js Integration (Headless NullEngine)", () => {
  it("mounts cleanly, renders frames, drives HUD + debug actions, and disposes with zero leaks", () => {
    const { container, rootNode } = createFakeHostContainer();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const uiSounds = { playMove: vi.fn(), playConfirm: vi.fn(), playBack: vi.fn() };
    const input = createMockInput();

    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };

    const handle = mountImDigginYourHole(
      container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
        uiSounds,
      },
      {
        engineFactory: () => new NullEngine(),
        seed: 8112026,
        storage,
      },
    );

    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["runtime"]).toBe("babylon");
    expect(debug.getState()?.["mode"]).toBe("menu");
    expect(debug.getState()?.["hasSavedGame"]).toBe(false);

    // Hovering a different Main Menu button triggers uiSounds.playMove (just like Riff & Reload)
    const menuBtns = findNodesByDataset(rootNode, "menuOption");
    const launcherHoverBtn = menuBtns.find((b) => b.dataset["menuOption"] === "launcher");
    const moveCallsBefore = uiSounds.playMove.mock.calls.length;
    launcherHoverBtn?.listeners.get("mouseenter")?.forEach((fn) => {
      fn({});
    });
    debug.invoke("stepFrame");
    expect(uiSounds.playMove.mock.calls.length).toBe(moveCallsBefore + 1);
    // Hovering the same already-selected button does not double-play
    launcherHoverBtn?.listeners.get("mouseenter")?.forEach((fn) => {
      fn({});
    });
    debug.invoke("stepFrame");
    expect(uiSounds.playMove.mock.calls.length).toBe(moveCallsBefore + 1);

    // Start New Game via rendered Main Menu button
    const startBtn = menuBtns.find((b) => b.dataset["menuOption"] === "new");
    startBtn?.listeners.get("click")?.forEach((fn) => {
      fn({ stopPropagation: () => {} });
    });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Step frames & exercise digging, debug controls, shop, pause & victory overlays
    debug.invoke("stepFrame");
    debug.invoke("giveCash");
    expect(debug.getState()?.["cash"]).toBe(500);

    // Test debug actions: carveShaft, setPose, placeLampAt, setTier, clearToast
    const actions = debug.getActive()?.actions;
    actions?.["carveShaft"]?.(0, 0, 10, 1.8);
    actions?.["placeLampAt"]?.(0, -5, 0);
    actions?.["setPose"]?.(0, -4, 0, 0.2, -0.5);
    actions?.["setTier"]?.("shovel", 2);
    actions?.["setTier"]?.("battery", 2);
    actions?.["setTier"]?.("backpack", 2);
    actions?.["setTier"]?.("jetpack", 2);
    actions?.["clearToast"]?.();

    expect(debug.getState()?.["depth"]).toBeCloseTo(4, 1);
    expect(debug.getState()?.["shovelTier"]).toBe(3);
    expect(debug.getState()?.["placedLamps"]).toBe(1);

    // Open Shop modal via debug control & click a rendered HUD shop button
    debug.invoke("openShop");
    expect(debug.getState()?.["mode"]).toBe("shop");
    const shopBtns = findNodesByDataset(rootNode, "shopItem");
    expect(shopBtns.length).toBeGreaterThanOrEqual(6);
    const dynBtn = shopBtns.find((b) => b.dataset["shopItem"] === "dynamite");
    dynBtn?.listeners.get("click")?.forEach((fn) => {
      fn({ stopPropagation: () => {} });
    });
    expect(debug.getState()?.["dynamite"]).toBe(2);

    // Switch to Victory overlay and verify HUD stats + buttons
    actions?.["triggerVictory"]?.();
    expect(debug.getState()?.["mode"]).toBe("victory");
    const vicBtns = findNodesByDataset(rootNode, "victoryOption");
    expect(vicBtns.length).toBe(3);
    vicBtns[0]?.listeners.get("click")?.forEach((fn) => {
      fn({ stopPropagation: () => {} });
    });
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Dig with triggerRight -> emits dig event + rumble
    actions?.["setPose"]?.(0, 0, 0, 0, -1.35);
    input.setSnapshot({ held: { triggerRight: true } });
    for (let i = 0; i < 4; i += 1) {
      debug.invoke("stepFrame");
    }
    expect(input.rumbleSpy).toHaveBeenCalled();

    // Holding B (cancel) displays the center Surface Winch Rescue progress bar and hides on release
    const winchNodes = findNodesByDataset(rootNode, "winchProgress");
    expect(winchNodes.length).toBe(1);
    input.setSnapshot({});
    debug.invoke("stepFrame");
    input.setSnapshot({ held: { cancel: true } });
    for (let i = 0; i < 15; i += 1) {
      debug.invoke("stepFrame");
    }
    expect(winchNodes[0]?.style["display"]).toBe("block");
    input.setSnapshot({});
    debug.invoke("stepFrame");
    expect(winchNodes[0]?.style["display"]).toBe("none");

    // Pause -> Save Game -> Return to Main Menu -> Load Saved Game -> Main Menu -> Return to Launcher
    input.setSnapshot({ justPressed: { pause: true } });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    const pauseBtns = findNodesByDataset(rootNode, "pauseOption");
    expect(findNodesByDataset(rootNode, "pauseGuide").length).toBe(1);
    const saveBtn = pauseBtns.find((b) => b.dataset["pauseOption"] === "save");
    const pauseMoveBefore = uiSounds.playMove.mock.calls.length;
    saveBtn?.listeners.get("mouseenter")?.forEach((fn) => {
      fn({});
    });
    input.setSnapshot({});
    debug.invoke("stepFrame");
    expect(uiSounds.playMove.mock.calls.length).toBe(pauseMoveBefore + 1);

    saveBtn?.listeners.get("click")?.forEach((fn) => {
      fn({ stopPropagation: () => {} });
    });
    expect(debug.getState()?.["hasSavedGame"]).toBe(true);
    // In-place modal reconciliation updates Save Game without replacing button DOM nodes
    input.setSnapshot({});
    debug.invoke("stepFrame");
    const pauseBtnsAfterSave = findNodesByDataset(rootNode, "pauseOption");
    expect(pauseBtnsAfterSave.find((b) => b.dataset["pauseOption"] === "save")).toBe(saveBtn);

    const mainMenuBtn = pauseBtns.find((b) => b.dataset["pauseOption"] === "menu");
    mainMenuBtn?.listeners.get("click")?.forEach((fn) => {
      fn({ stopPropagation: () => {} });
    });
    input.setSnapshot({});
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("menu");

    const loadedMenuBtns = findNodesByDataset(rootNode, "menuOption");
    const loadBtn = loadedMenuBtns.find((b) => b.dataset["menuOption"] === "load");
    expect(loadBtn).toBeDefined();
    const launcherBtn = loadedMenuBtns.find((b) => b.dataset["menuOption"] === "launcher");
    launcherBtn?.listeners.get("click")?.forEach((fn) => {
      fn({ stopPropagation: () => {} });
    });
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Refill battery, freezeSim toggle & resetRun control
    debug.invoke("refillBattery");
    debug.invoke("freezeSim", true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    debug.invoke("resetRun");
    expect(debug.getState()?.["cash"]).toBe(0);

    // Clean disposal
    handle.dispose();
    expect(debug.getActive()).toBeNull();
  });
});
