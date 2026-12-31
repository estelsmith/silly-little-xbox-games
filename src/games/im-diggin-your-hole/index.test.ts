import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import type { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../../shared/debug.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputReader,
  type InputSnapshot,
} from "../../shared/input.ts";
import { CHARGER_PAD_POS, GAME_ID, MAX_ACTIVE_LAMP_LIGHTS } from "./config.ts";
import { mountImDigginYourHole } from "./index.ts";
import { DigSimulation } from "./simulation.ts";
import { WorldRenderer } from "./worldRenderer.ts";

interface FakeDomNode {
  tagName: string;
  className: string;
  classList: {
    add(...tokens: string[]): void;
    remove(...tokens: string[]): void;
    contains(token: string): boolean;
  };
  textContent: string;
  type?: string;
  dataset: Record<string, string>;
  attributes: Record<string, string>;
  style: Record<string, string>;
  children: FakeDomNode[];
  listeners: Map<string, ((e: unknown) => void)[]>;
  width: number;
  height: number;
  tabIndex: number;
  removed: boolean;
  requestPointerLock?: ReturnType<typeof vi.fn>;
  setAttribute(name: string, value: string): void;
  appendChild(child: FakeDomNode): FakeDomNode;
  replaceChildren(...nodes: FakeDomNode[]): void;
  addEventListener(type: string, cb: (e: unknown) => void): void;
  removeEventListener(type: string, cb: (e: unknown) => void): void;
  getContext(): null;
  remove(): void;
}

function createFakeDomElement(tagName: string): FakeDomNode {
  const classes = new Set<string>();
  const node: FakeDomNode = {
    tagName,
    className: "",
    classList: {
      add(...tokens: string[]) {
        for (const t of tokens) classes.add(t);
      },
      remove(...tokens: string[]) {
        for (const t of tokens) classes.delete(t);
      },
      contains(token: string) {
        return classes.has(token);
      },
    },
    textContent: "",
    dataset: {},
    attributes: {},
    style: {},
    children: [],
    listeners: new Map(),
    width: 0,
    height: 0,
    tabIndex: 0,
    removed: false,
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    },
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
      createElementNS: (_ns: string, tag: string) => createFakeDomElement(tag),
      createTextNode: (text: string) => {
        const textNode = createFakeDomElement("#text");
        textNode.textContent = text;
        return textNode;
      },
    },
    appendChild: (node: FakeDomNode) => rootNode.appendChild(node),
  } as unknown as HTMLElement;

  return { container, rootNode };
}

function createMockGlbAssetContainer(scene: Scene, sourceUrl: string): AssetContainer {
  const container = new AssetContainer(scene);
  const root = new TransformNode("__root__", scene);
  const mesh = MeshBuilder.CreateBox(`mock_${sourceUrl.slice(-12)}`, { size: 0.4 }, scene);
  mesh.parent = root;
  const mat = new StandardMaterial(`mockMat_${sourceUrl.slice(-12)}`, scene);
  mesh.material = mat;
  scene.removeTransformNode(root);
  scene.removeMesh(mesh);
  scene.removeMaterial(mat);
  container.rootNodes.push(root);
  container.transformNodes.push(root);
  container.meshes.push(mesh);
  container.materials.push(mat);
  return container;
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
  setMouseRightAsTriggerLeftSpy: ReturnType<typeof vi.fn>;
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
  const setMouseRightAsTriggerLeftSpy = vi.fn();

  const reader: InputReader = {
    getSnapshot: () => snapshot,
    isHeld: (a) => snapshot.held[a],
    justPressed: (a) => snapshot.justPressed[a],
    rumble: rumbleSpy,
    setMouseRightAsTriggerLeft: setMouseRightAsTriggerLeftSpy,
  };

  return {
    reader,
    rumbleSpy,
    setMouseRightAsTriggerLeftSpy,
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
    expect(input.setMouseRightAsTriggerLeftSpy).toHaveBeenCalledWith(false);
    expect(debug.getState()?.["runtime"]).toBe("babylon");
    expect(debug.getState()?.["mode"]).toBe("menu");
    expect(debug.getState()?.["hasSavedGame"]).toBe(false);
    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();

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

    // Clean disposal (verifies HUD root & styleEl removal, no backdrop-filter on .dig-panel, and right-click input restore)
    const styleEl = rootNode.children.find((c) => c.tagName === "style");
    const hudRootEl = rootNode.children.find((c) => c.dataset["hud"] === GAME_ID);
    expect(styleEl).toBeDefined();
    expect(styleEl?.textContent).toContain(".dig-panel");
    expect(styleEl?.textContent).not.toContain("backdrop-filter");
    expect(hudRootEl).toBeDefined();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(input.setMouseRightAsTriggerLeftSpy).toHaveBeenLastCalledWith(true);
    expect(styleEl?.removed).toBe(true);
    expect(hudRootEl?.removed).toBe(true);
  });

  it("suppresses dig swing on pointer-lock click and pauses cleanly on pointerlockchange exit", () => {
    const { container, rootNode } = createFakeHostContainer();
    const debug = new DebugRegistry();
    const input = createMockInput();
    const docListeners = new Map<string, ((e: unknown) => void)[]>();
    const origDocument = globalThis.document;

    let lockedEl: unknown = null;
    const fakeDocument = {
      get pointerLockElement() {
        return lockedEl;
      },
      hidden: false,
      body: { style: { cursor: "default" } },
      addEventListener(type: string, cb: (e: unknown) => void) {
        const list = docListeners.get(type) ?? [];
        list.push(cb);
        docListeners.set(type, list);
      },
      removeEventListener(type: string, cb: (e: unknown) => void) {
        const list = docListeners.get(type) ?? [];
        docListeners.set(
          type,
          list.filter((fn) => fn !== cb),
        );
      },
      exitPointerLock: vi.fn(() => {
        lockedEl = null;
      }),
    };

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: fakeDocument,
    });

    try {
      const handle = mountImDigginYourHole(
        container,
        {
          input: input.reader,
          pollInput: () => input.reader.getSnapshot(),
          returnToLauncher: vi.fn(),
          debug,
          getAudioContext: () => null,
        },
        {
          engineFactory: () => new NullEngine(),
          seed: 8112026,
          storage: null,
        },
      );

      const canvasNode = rootNode.children.find((c) => c.tagName === "canvas");
      expect(canvasNode).toBeDefined();
      const requestPointerLock = vi.fn(() => {
        lockedEl = canvasNode;
      });
      if (canvasNode) {
        canvasNode.requestPointerLock = requestPointerLock;
      }

      // Start new game and position looking straight down inside the dig zone
      const actions = debug.getActive()?.actions;
      actions?.["startNewGame"]?.();
      actions?.["setPose"]?.(0, 0, 0, 0, -1.35);
      debug.invoke("stepFrame");
      debug.invoke("stepFrame");

      // Clicking canvas while unlocked requests pointer lock and suppresses digging on that click
      canvasNode?.listeners.get("mousedown")?.forEach((fn) => {
        fn({ button: 0 });
      });
      canvasNode?.listeners.get("click")?.forEach((fn) => {
        fn({});
      });
      expect(requestPointerLock).toHaveBeenCalledTimes(1);

      const dirtBefore = Number(debug.getState()?.["totalDirtDug"] ?? 0);
      input.setSnapshot({ held: { triggerRight: true } });
      // digLockUntilRelease holds across >2 frames while triggerRight remains held
      for (let i = 0; i < 5; i += 1) {
        debug.invoke("stepFrame");
      }
      expect(Number(debug.getState()?.["totalDirtDug"] ?? 0)).toBe(dirtBefore);

      // Releasing triggerRight clears the latch so the next press digs normally
      input.setSnapshot({});
      debug.invoke("stepFrame");
      input.setSnapshot({ held: { triggerRight: true } });
      debug.invoke("stepFrame");
      expect(Number(debug.getState()?.["totalDirtDug"] ?? 0)).toBeGreaterThan(dirtBefore);
      input.setSnapshot({});

      // Simulate pointerlockchange acquiring lock -> then losing lock unexpectedly -> pauses game
      const firePointerLockChange = (): void => {
        docListeners.get("pointerlockchange")?.forEach((fn) => {
          fn({});
        });
      };
      lockedEl = canvasNode;
      firePointerLockChange();
      expect(debug.getState()?.["mode"]).toBe("playing");

      lockedEl = null;
      firePointerLockChange();
      expect(debug.getState()?.["mode"]).toBe("paused");

      handle.dispose();
      expect(docListeners.get("pointerlockchange")?.length ?? 0).toBe(0);
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: origDocument,
      });
    }
  });

  it("freezes WorldRenderer animations when frozen/paused, toggles lights cleanly, and disposes empty chunks", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new DigSimulation(8112026, null, false);
    const renderer = new WorldRenderer(scene, sim);

    // Advance active gameplay so clouds drift and elapsedTime grows
    sim.stats.elapsedSec = 1.0;
    const cloud0 = scene.getMeshByName("cloud_0");
    expect(cloud0).not.toBeNull();
    const initCloudX = cloud0?.position.x ?? 0;

    renderer.update(0.5);
    const driftedX = cloud0?.position.x ?? 0;
    expect(driftedX).toBeGreaterThan(initCloudX);

    // Frozen simulation must halt cloud drift & animations
    sim.frozen = true;
    renderer.update(1.0);
    expect(cloud0?.position.x).toBe(driftedX);

    // Paused mode must also halt cloud drift even when not frozen
    sim.frozen = false;
    sim.mode = "paused";
    renderer.update(1.0);
    expect(cloud0?.position.x).toBe(driftedX);

    // Fresh game reset (elapsedSec === 0) snaps clouds back to deterministic initial positions
    sim.mode = "playing";
    sim.reset(8112026, "playing");
    renderer.update(0);
    expect(cloud0?.position.x).toBe(initCloudX);

    // Placing 10 lamps enables all MAX_ACTIVE_LAMP_LIGHTS (4) pooled lights & uses nearest sorting cleanly
    for (let i = 0; i < 10; i += 1) {
      sim.placedLamps.push({
        id: `lamp-test-${String(i)}`,
        pos: { x: i * 0.5, y: -2, z: 0 },
        normal: { x: 0, y: 1, z: 0 },
      });
    }
    renderer.update(0.016);
    const lampLight0 = scene.getLightByName("glowLampLight_0") as PointLight | null;
    const lastLampLight = scene.getLightByName(
      `glowLampLight_${String(MAX_ACTIVE_LAMP_LIGHTS - 1)}`,
    ) as PointLight | null;
    expect(lampLight0?.isEnabled()).toBe(true);
    expect(lastLampLight?.isEnabled()).toBe(true);
    expect(lampLight0?.range).toBe(12.5);
    expect(scene.getLightByName(`glowLampLight_${String(MAX_ACTIVE_LAMP_LIGHTS)}`)).toBeNull();

    // Deep carve creates geometry in deep 3D chunk, then reset disposes stale geometry on empty chunk
    sim.carveDebugShaft(0, 0, 20, 2.0);
    renderer.update(0.016);
    const deepChunkIdx = sim.world.getChunkIndexAtWorld(0, -16, 0);
    const deepChunk = scene.getMeshByName(`terrainChunk_${String(deepChunkIdx)}`);
    expect(deepChunk?.isEnabled()).toBe(true);
    expect(deepChunk?.geometry).not.toBeNull();

    sim.reset(8112026, "playing");
    renderer.update(0.016);
    expect(deepChunk?.isEnabled()).toBe(false);
    expect(deepChunk?.geometry).toBeNull();
    expect(lampLight0?.isEnabled()).toBe(false);

    // Title screen (mode === "menu") forces headlamp off even if headlampOwned & headlampEnabled
    sim.headlampOwned = true;
    sim.headlampEnabled = true;
    sim.openMainMenu();
    renderer.update(0.016);
    const headlamp = scene.getLightByName("headlamp") as PointLight | null;
    expect(headlamp?.intensity).toBe(0);
    expect(headlamp?.isEnabled()).toBe(false);

    // Fixed underground light pool keeps all lamp lights enabled while underground (intensity 0 for unused)
    sim.startNewGame();
    sim.playerY = -3.0;
    renderer.update(0.016);
    expect(lampLight0?.isEnabled()).toBe(true);
    expect(lastLampLight?.isEnabled()).toBe(true);
    expect(lampLight0?.intensity).toBe(0);
    expect(headlamp?.isEnabled()).toBe(true);

    // WebGL context restore rebuilds all chunks from intact VoxelWorld density
    sim.carveDebugShaft(0, 0, 20, 2.0);
    renderer.update(0.016);
    const geomBeforeRestore = deepChunk?.geometry;
    expect(geomBeforeRestore).not.toBeNull();
    engine.onContextRestoredObservable.notifyObservers(engine);
    expect(deepChunk?.isEnabled()).toBe(true);
    expect(deepChunk?.geometry).not.toBeNull();
    expect(deepChunk?.geometry).not.toBe(geomBeforeRestore);

    renderer.dispose();
    // Observer cleanly removed on dispose
    expect(engine.onContextRestoredObservable.hasObservers()).toBe(false);
    scene.dispose();
    engine.dispose();
  });

  it("flushes dynamic meshes & debris on worldRevision, uses ThinInstance lamps + instanced prototypes, and enforces material light budgets", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new DigSimulation(8112026, null, false);
    const renderer = new WorldRenderer(scene, sim);

    // 1. Verify chunk meshes are unindexed with stride-3 vertex colors & updatable buffers reused in-place
    const centerTopChunkIdx = sim.world.getChunkIndexAtWorld(0, -0.5, 0);
    const topChunk = scene.getMeshByName(
      `terrainChunk_${String(centerTopChunkIdx)}`,
    ) as Mesh | null;
    expect(topChunk).not.toBeNull();
    expect(topChunk?.isUnIndexed).toBe(true);
    expect(topChunk?.getVertexBuffer("color")?.getSize()).toBe(3);
    const initialGeom = topChunk?.geometry;
    const initialVertCount = topChunk?.subMeshes[0]?.verticesCount ?? 0;
    sim.world.carveSphere(0, -0.35, 0, 0.9, 1);
    renderer.update(0.016);
    // Reuses the same Geometry & VBO in-place without reallocation when within capacity
    expect(topChunk?.geometry).toBe(initialGeom);
    expect(topChunk?.subMeshes[0]?.verticesCount).not.toBe(initialVertCount);

    // 2. Verify material light budgets, matte black terrain specular, & disableLighting flags
    const getMat = (name: string): StandardMaterial | null =>
      scene.getMaterialByName(name) as StandardMaterial | null;
    const terrainMat = getMat("terrainMat");
    expect(terrainMat?.maxSimultaneousLights).toBe(7);
    expect(terrainMat?.specularColor.r).toBe(0);
    expect(terrainMat?.specularColor.g).toBe(0);
    expect(terrainMat?.specularColor.b).toBe(0);
    expect(getMat("dynamiteMatShared")?.maxSimultaneousLights).toBe(7);
    expect(getMat("debrisMatShared")?.maxSimultaneousLights).toBe(7);
    expect(getMat("lootMatShared")?.maxSimultaneousLights).toBe(7);
    expect(getMat("lootMatVault")?.maxSimultaneousLights).toBe(7);
    expect(getMat("toolWoodMat")?.maxSimultaneousLights).toBe(6);

    expect(getMat("lampBulbMatShared")?.disableLighting).toBe(true);
    expect(getMat("targetRingMat")?.disableLighting).toBe(true);
    expect(getMat("cloudMat")?.disableLighting).toBe(true);

    expect(getMat("houseWallMat")?.maxSimultaneousLights).toBe(2);
    expect(getMat("roofMat")?.maxSimultaneousLights).toBe(2);
    expect(getMat("fenceMat")?.maxSimultaneousLights).toBe(2);
    expect(getMat("treeTrunkMat")?.maxSimultaneousLights).toBe(2);
    expect(getMat("treeLeafMat")?.maxSimultaneousLights).toBe(2);
    expect(getMat("yardGrassMat")?.maxSimultaneousLights).toBe(2);
    expect(getMat("kioskScreenMat")?.disableLighting).toBe(true);
    expect(getMat("chargerGlowMat")?.disableLighting).toBe(true);
    expect(
      (scene.getLightByName("glowLampLight_0") as PointLight | null)?.includeOnlyWithLayerMask,
    ).toBe(0x1);
    expect(scene.getMeshByName("yardGrassMerged")?.layerMask).toBe(0x2);

    // 3. Verify 3 placed lamps sort nearest-first even when lampCount <= MAX_ACTIVE_LAMP_LIGHTS
    // and render via a single ThinInstance mesh
    sim.playerX = 0;
    sim.playerY = -5;
    sim.playerZ = 0;
    sim.placedLamps = [
      { id: "far-1", pos: { x: 10, y: -5, z: 0 }, normal: { x: 0, y: 1, z: 0 } },
      { id: "mid-2", pos: { x: 5, y: -5, z: 0 }, normal: { x: 0, y: 1, z: 0 } },
      { id: "near-3", pos: { x: 0.5, y: -5, z: 0 }, normal: { x: 0, y: 1, z: 0 } },
    ];
    renderer.update(0.016);
    const lampMesh = scene.getMeshByName("placedLampsInstanced") as Mesh | null;
    expect(lampMesh?.isEnabled()).toBe(true);
    expect(lampMesh?.thinInstanceCount).toBe(3);
    const light0 = scene.getLightByName("glowLampLight_0") as PointLight | null;
    const light1 = scene.getLightByName("glowLampLight_1") as PointLight | null;
    const light2 = scene.getLightByName("glowLampLight_2") as PointLight | null;
    expect(light0?.position.x).toBeCloseTo(0.5, 2);
    expect(light1?.position.x).toBeCloseTo(5, 2);
    expect(light2?.position.x).toBeCloseTo(10, 2);

    // 4. Reveal loot, utility pipe, dynamite, and debris, then verify worldRevision reset flushes all
    const firstLoot = sim.lootItems[0];
    if (firstLoot) firstLoot.revealed = true;
    const firstPipe = sim.utilityPipes[0];
    if (firstPipe) firstPipe.revealed = true;
    sim.activeDynamite.push({
      id: "dyn-flush-test",
      x: 0,
      y: -2,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      fuseRemaining: 2,
    });
    renderer.spawnDebrisBurst({ x: 0, y: -2, z: 0 }, { r: 0.5, g: 0.3, b: 0.2 }, 6, 1);
    renderer.update(0.016);

    const lootProto = scene.getMeshByName(`lootProto_${firstLoot?.def.shape ?? "junk"}`);
    expect(lootProto?.isVisible).toBe(false);
    expect(scene.getMeshByName(`lootMesh_${firstLoot?.uid ?? ""}`)).not.toBeNull();
    expect(scene.getMeshByName(`pipe_${firstPipe?.spec.id ?? ""}`)).not.toBeNull();
    expect(getMat(`pipeMat_${firstPipe?.spec.id ?? ""}`)?.maxSimultaneousLights).toBe(7);
    expect(scene.getMeshByName("dyn-flush-test")).not.toBeNull();
    const debrisMesh = scene.getMeshByName("debrisInstanced") as Mesh | null;
    expect(debrisMesh?.isEnabled()).toBe(true);
    expect(debrisMesh?.thinInstanceCount).toBeGreaterThan(0);

    // Trigger reset (increments worldRevision) -> flushes stale instances, pipes, lamps, and debris
    sim.reset(8112026, "playing");
    renderer.update(0.016);
    expect(scene.getMeshByName(`lootMesh_${firstLoot?.uid ?? ""}`)).toBeNull();
    expect(scene.getMeshByName(`pipe_${firstPipe?.spec.id ?? ""}`)).toBeNull();
    expect(scene.getMeshByName("dyn-flush-test")).toBeNull();
    expect(lampMesh?.thinInstanceCount).toBe(0);
    expect(lampMesh?.isEnabled()).toBe(false);
    expect(debrisMesh?.thinInstanceCount).toBe(0);
    expect(debrisMesh?.isEnabled()).toBe(false);

    // 5. Self-contained WorldRenderer.dispose() cleans up chunks, prototypes, terrainMat & targetRing
    renderer.dispose();
    expect(scene.getMeshByName(`terrainChunk_${String(sim.world.chunkCount - 1)}`)).toBeNull();
    expect(scene.getMeshByName("lootProto_gem")).toBeNull();
    expect(scene.getMeshByName("dynamiteProto")).toBeNull();
    expect(scene.getMeshByName("targetRing")).toBeNull();
    expect(scene.getMaterialByName("terrainMat")).toBeNull();
    expect(scene.getMaterialByName("targetRingMat")).toBeNull();

    scene.dispose();
    engine.dispose();
  });

  it("recovers left-click digging when requestPointerLock rejects or pointerlockerror fires, clamps mouse look spikes, and omits CHARGING label at 100%", async () => {
    const { container, rootNode } = createFakeHostContainer();
    const debug = new DebugRegistry();
    const input = createMockInput();
    const docListeners = new Map<string, ((e: unknown) => void)[]>();
    const winListeners = new Map<string, ((e: unknown) => void)[]>();
    const origDocument = globalThis.document;
    const origWindow = globalThis.window;

    const fakeDocument = {
      pointerLockElement: null as unknown,
      hidden: false,
      body: { style: { cursor: "default" } },
      addEventListener(type: string, cb: (e: unknown) => void) {
        const list = docListeners.get(type) ?? [];
        list.push(cb);
        docListeners.set(type, list);
      },
      removeEventListener(type: string, cb: (e: unknown) => void) {
        const list = docListeners.get(type) ?? [];
        docListeners.set(
          type,
          list.filter((fn) => fn !== cb),
        );
      },
      exitPointerLock: vi.fn(),
    };
    const fakeWindow = {
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      addEventListener(type: string, cb: (e: unknown) => void) {
        const list = winListeners.get(type) ?? [];
        list.push(cb);
        winListeners.set(type, list);
      },
      removeEventListener(type: string, cb: (e: unknown) => void) {
        const list = winListeners.get(type) ?? [];
        winListeners.set(
          type,
          list.filter((fn) => fn !== cb),
        );
      },
    };

    Object.defineProperty(globalThis, "document", { configurable: true, value: fakeDocument });
    Object.defineProperty(globalThis, "window", { configurable: true, value: fakeWindow });

    try {
      const handle = mountImDigginYourHole(
        container,
        {
          input: input.reader,
          pollInput: () => input.reader.getSnapshot(),
          returnToLauncher: vi.fn(),
          debug,
          getAudioContext: () => null,
        },
        {
          engineFactory: () => new NullEngine(),
          seed: 8112026,
          storage: null,
        },
      );

      const canvasNode = rootNode.children.find((c) => c.tagName === "canvas");
      expect(canvasNode).toBeDefined();
      if (canvasNode) {
        canvasNode.requestPointerLock = vi.fn(() => Promise.reject(new Error("cooldown")));
      }

      const actions = debug.getActive()?.actions;
      actions?.["startNewGame"]?.();
      actions?.["setPose"]?.(0, 0, 0, 0, -1.35);
      debug.invoke("stepFrame");
      debug.invoke("stepFrame");

      // First click hits rejected requestPointerLock -> clears digLockUntilRelease & bypasses future latches
      canvasNode?.listeners.get("mousedown")?.forEach((fn) => {
        fn({ button: 0 });
      });
      canvasNode?.listeners.get("click")?.forEach((fn) => {
        fn({});
      });
      await Promise.resolve();
      await Promise.resolve();

      const dirtBefore = Number(debug.getState()?.["totalDirtDug"] ?? 0);
      // Subsequent left-click mousedown + hold digs immediately despite unlocked pointer
      canvasNode?.listeners.get("mousedown")?.forEach((fn) => {
        fn({ button: 0 });
      });
      input.setSnapshot({ held: { triggerRight: true } });
      debug.invoke("stepFrame");
      expect(Number(debug.getState()?.["totalDirtDug"] ?? 0)).toBeGreaterThan(dirtBefore);
      input.setSnapshot({});

      // Mouse look movementX/Y spikes are clamped to +/-120px
      const yawBefore = Number(debug.getState()?.["yaw"] ?? 0);
      winListeners.get("mousemove")?.forEach((fn) => {
        fn({ buttons: 2, movementX: 5000, movementY: 0 });
      });
      const yawAfter = Number(debug.getState()?.["yaw"] ?? 0);
      expect(yawAfter - yawBefore).toBeCloseTo(120 * 0.0026, 2);

      // On Solar Charger Pad at 100% battery, HUD battery label omits " · CHARGING"
      actions?.["setPose"]?.(CHARGER_PAD_POS.x, 0, CHARGER_PAD_POS.z, 0, 0);
      debug.invoke("refillBattery");
      debug.invoke("stepFrame");
      const allTexts: string[] = [];
      const collectText = (n: FakeDomNode): void => {
        if (n.textContent) allTexts.push(n.textContent);
        for (const c of n.children) collectText(c);
      };
      collectText(rootNode);
      expect(allTexts).toContain("100%");
      expect(allTexts.some((t) => t.includes("100% · CHARGING"))).toBe(false);

      handle.dispose();
      expect(docListeners.get("pointerlockerror")?.length ?? 0).toBe(0);
      expect(docListeners.get("pointerlockchange")?.length ?? 0).toBe(0);
    } finally {
      Object.defineProperty(globalThis, "document", { configurable: true, value: origDocument });
      Object.defineProperty(globalThis, "window", { configurable: true, value: origWindow });
    }
  });

  it("supports staged progressive loading across chunked terrain meshing, Wave-1 GLB streaming, layerMask restoration, and post-load input guard", async () => {
    const { container, rootNode } = createFakeHostContainer();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const input = createMockInput();

    let capturedEngine: NullEngine | null = null;
    const yieldResolvers: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        yieldResolvers.push(resolve);
      });

    const flushYield = async (): Promise<void> => {
      const next = yieldResolvers.shift();
      next?.();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    };

    const modelLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) =>
      Promise.resolve(
        createMockGlbAssetContainer(targetScene, typeof source === "string" ? source : ""),
      ),
    );

    const handle = mountImDigginYourHole(
      container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          capturedEngine = new NullEngine();
          return capturedEngine;
        },
        seed: 8112026,
        storage: null,
        progressiveLoading: true,
        yieldFrame,
        modelLoader,
      },
    );

    // Synchronous debug registration & muted render state immediately on mount
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(false);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();

    const activeScene = (capturedEngine as NullEngine | null)?.scenes[0];
    expect(activeScene).toBeDefined();
    expect(activeScene?.activeCamera?.layerMask).toBe(0);
    expect(activeScene?.shadowsEnabled).toBe(false);

    const loadingOverlays = findNodesByDataset(rootNode, "overlay").filter(
      (n) => n.dataset["overlay"] === "loading",
    );
    expect(loadingOverlays).toHaveLength(1);
    expect(loadingOverlays[0]?.style["display"]).toBe("flex");

    // Switching to gamepad while loading updates cancel hint to Xbox B glyph
    input.setSnapshot({ gamepadConnected: true });
    debug.invoke("stepFrame");
    const xboxGlyphs = findNodesByDataset(rootNode, "xboxGlyph");
    expect(xboxGlyphs.some((n) => n.dataset["xboxGlyph"] === "B")).toBe(true);
    input.setSnapshot({ gamepadConnected: false });

    // Advance through all progressive stages (Frame 0 -> Backyard -> Tools -> 7 chunk batches -> Wave-1 -> Warmup -> Ready)
    let safetySteps = 0;
    while (debug.getState()?.["loading"] === true && safetySteps < 30) {
      await flushYield();
      safetySteps += 1;
    }

    expect(safetySteps).toBeGreaterThanOrEqual(10);
    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    // Strictly Wave-1 (10 GLBs) loaded on startup; Wave-2 stays lazy!
    expect(debug.getState()?.["loadedModels"]).toBe(10);
    expect(modelLoader).toHaveBeenCalledTimes(10);
    expect(typeof debug.getState()?.["coldLoadMs"]).toBe("number");
    expect(Number(debug.getState()?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);
    expect(loadingOverlays[0]?.style["display"]).toBe("none");

    // CRITICAL: Camera layerMask restored to 0x0fffffff (covers LAYER_UNDERGROUND | LAYER_SURFACE)
    expect(activeScene?.activeCamera?.layerMask).toBe(0x0fffffff);
    expect(activeScene?.shadowsEnabled).toBe(true);

    // Post-load 2-frame input guard suppresses confirm misfire on Frames 1 & 2, then accepts confirm on Frame 3
    input.setSnapshot({ justPressed: { confirm: true } });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("menu");
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("menu");
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Wave-2 lazy loading still triggers after entering gameplay
    await vi.waitFor(() => {
      expect(Number(debug.getState()?.["loadedModels"] ?? 0)).toBeGreaterThan(10);
    });

    handle.dispose();
    expect(loadingOverlays[0]?.removed).toBe(true);
    expect(debug.getActive()).toBeNull();
  });

  it("allows cancel/pause return-to-launcher while loading, cancels frameYielder & Wave-1 queue immediately, and disposes cleanly", async () => {
    const { container, rootNode } = createFakeHostContainer();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const input = createMockInput();
    let activeBinding:
      { readonly kind: "keyboard-mouse" } | { readonly kind: "gamepad"; readonly index: number } = {
      kind: "keyboard-mouse",
    };
    input.reader.getLastActiveBinding = () => activeBinding;

    let capturedEngine: NullEngine | null = null;
    const yieldResolvers: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        yieldResolvers.push(resolve);
      });

    const pendingModelResolvers: (() => void)[] = [];
    const modelLoader = vi.fn(
      (source: string | ArrayBufferView, targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          pendingModelResolvers.push(() => {
            resolve(
              createMockGlbAssetContainer(targetScene, typeof source === "string" ? source : ""),
            );
          });
        }),
    );

    const handle = mountImDigginYourHole(
      container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          capturedEngine = new NullEngine();
          return capturedEngine;
        },
        seed: 8112026,
        storage: null,
        progressiveLoading: true,
        yieldFrame,
        modelLoader,
      },
    );

    const activeScene = (capturedEngine as NullEngine | null)?.scenes[0];
    const camera = activeScene?.activeCamera;
    expect(camera?.layerMask).toBe(0);

    // When a gamepad is connected but lastActiveBinding is keyboard-mouse, loading overlay shows KBM Esc (not Xbox B)
    input.setSnapshot({ gamepadConnected: true });
    debug.invoke("stepFrame");
    expect(findNodesByDataset(rootNode, "xboxGlyph")).toHaveLength(0);
    activeBinding = { kind: "gamepad", index: 0 };
    debug.invoke("stepFrame");
    expect(
      findNodesByDataset(rootNode, "xboxGlyph").some((n) => n.dataset["xboxGlyph"] === "B"),
    ).toBe(true);
    input.setSnapshot({ gamepadConnected: false });

    // Advance Frame 0 so Wave-1 concurrent queue (concurrency = 6 of 10 models) starts in parallel
    yieldResolvers.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(modelLoader).toHaveBeenCalledTimes(6);
    const progressBeforeCancel = Number(debug.getState()?.["loadingProgress"] ?? 0);

    // Pressing pause while debug panel is open does NOT trigger returnToLauncher
    debug.getActive()?.onPanelOpenChange?.(true);
    input.setSnapshot({ justPressed: { pause: true } });
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledTimes(0);
    debug.getActive()?.onPanelOpenChange?.(false);

    // Pressing cancel while loading triggers returnToLauncher once and immediately cancels frameYielder & Wave-1 queue
    input.setSnapshot({ justPressed: { cancel: true } });
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Repeat cancel while still mounted does not double-fire returnToLauncher
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Even before dispose(), settling the 6 in-flight GLBs & stale yield resolvers must NOT pull queued models 7..10 or finish startup
    for (const resolveModel of pendingModelResolvers) {
      resolveModel();
    }
    for (const r of yieldResolvers) {
      r();
    }
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(modelLoader).toHaveBeenCalledTimes(6);
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["loadingProgress"]).toBe(progressBeforeCancel);
    expect(debug.getState()?.["modelsReady"]).toBe(false);

    // Disposing mid-load restores camera layerMask and removes loading overlay
    const loadingOverlay = findNodesByDataset(rootNode, "overlay").find(
      (n) => n.dataset["overlay"] === "loading",
    );
    expect(loadingOverlay).toBeDefined();

    handle.dispose();
    expect(camera?.layerMask).toBe(0x0fffffff);
    expect(loadingOverlay?.removed).toBe(true);
    expect(debug.getActive()).toBeNull();
  });

  it("always restores camera FOV & pose if shader warmup throws and restores renderMuteHandle unconditionally in startup catch", async () => {
    // 1. Direct WorldRenderer.runShaderWarmup() restores FOV/position/rotation in finally even when scene.render() throws
    const directEngine = new NullEngine();
    const directScene = new Scene(directEngine);
    const directSim = new DigSimulation(8112026, null, false);
    const directRenderer = new WorldRenderer(directScene, directSim);
    const origFov = directRenderer.camera.fov;
    const origPos = directRenderer.camera.position.clone();
    const origRot = directRenderer.camera.rotation.clone();

    vi.spyOn(directScene, "render").mockImplementation(() => {
      throw new Error("shader compile failure");
    });

    expect(() => {
      directRenderer.runShaderWarmup();
    }).toThrow("shader compile failure");
    expect(directRenderer.camera.fov).toBe(origFov);
    expect(directRenderer.camera.position.equals(origPos)).toBe(true);
    expect(directRenderer.camera.rotation.equals(origRot)).toBe(true);

    directRenderer.dispose();
    directScene.dispose();
    directEngine.dispose();

    // 2. Full progressive startup recovering from a throwing warmup pass never leaves camera.fov stuck at 1.55
    const { container } = createFakeHostContainer();
    const debug = new DebugRegistry();
    const input = createMockInput();
    let warmupEngine: NullEngine | null = null;
    let renderCalls = 0;

    const handle = mountImDigginYourHole(
      container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          warmupEngine = new NullEngine();
          return warmupEngine;
        },
        seed: 8112026,
        storage: null,
        progressiveLoading: true,
        yieldFrame: () => Promise.resolve(),
      },
    );

    const warmupScene = (warmupEngine as NullEngine | null)?.scenes[0];
    expect(warmupScene).toBeDefined();
    if (warmupScene) {
      const origRender = warmupScene.render.bind(warmupScene);
      vi.spyOn(warmupScene, "render").mockImplementation((...args) => {
        renderCalls += 1;
        if (renderCalls === 1) {
          throw new Error("warmup draw failure");
        }
        origRender(...args);
      });
    }

    await vi.waitFor(() => {
      expect(debug.getState()?.["loading"]).toBe(false);
    });
    expect(renderCalls).toBeGreaterThanOrEqual(1);
    expect(warmupScene?.activeCamera?.fov).toBeCloseTo(1.05, 4);
    expect(warmupScene?.activeCamera?.layerMask).toBe(0x0fffffff);
    expect(warmupScene?.shadowsEnabled).toBe(true);
    handle.dispose();

    // 3. Startup catch block restores renderMuteHandle unconditionally even when isStartupCancelled() is already true
    const { container: catchContainer } = createFakeHostContainer();
    const catchDebug = new DebugRegistry();
    const catchInput = createMockInput();
    const catchRef: { engine: NullEngine | null; scene: Scene | null } = {
      engine: null,
      scene: null,
    };

    const catchHandle = mountImDigginYourHole(
      catchContainer,
      {
        input: catchInput.reader,
        pollInput: () => catchInput.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug: catchDebug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          catchRef.engine = new NullEngine();
          return catchRef.engine;
        },
        seed: 8112026,
        storage: null,
        progressiveLoading: true,
        yieldFrame: () => {
          catchRef.scene = catchRef.engine?.scenes[0] ?? null;
          // Mark scene disposed right before rejecting so isStartupCancelled() is true inside catch
          if (catchRef.scene) {
            Object.defineProperty(catchRef.scene, "isDisposed", {
              configurable: true,
              value: true,
            });
          }
          return Promise.reject(new Error("yield aborted"));
        },
      },
    );

    await vi.waitFor(() => {
      expect(catchRef.scene?.activeCamera?.layerMask).toBe(0x0fffffff);
    });
    expect(catchRef.scene?.shadowsEnabled).toBe(true);
    expect(catchDebug.getState()?.["loading"]).toBe(true);
    if (catchRef.scene) {
      Object.defineProperty(catchRef.scene, "isDisposed", {
        configurable: true,
        value: false,
      });
    }
    catchHandle.dispose();
  });
});
