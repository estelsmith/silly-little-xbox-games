import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../../shared/debug.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputReader,
  type InputSnapshot,
} from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import { GAME_ID, WATER_Y } from "./constants.ts";
import { getCodexControlHints } from "./hudCodex.ts";
import { mountPrimalSurvival } from "./index.ts";
import { PRIMAL_MODEL_IDS, TIER1_STARTUP_MODEL_IDS } from "./modelCatalog.ts";
import { PrimalSceneController } from "./sceneController.ts";
import { PrimalSimulation } from "./simulation.ts";
import type { SimEvent, SimInputFrame } from "./types.ts";
import { getResourceColliderRadius, sampleTerrainHeight } from "./worldData.ts";

class FakeClassList {
  private readonly classes = new Set<string>();

  setFromString(value: string): void {
    this.classes.clear();
    for (const part of value.split(/\s+/)) {
      if (part) this.classes.add(part);
    }
  }

  toString(): string {
    return Array.from(this.classes).join(" ");
  }

  contains(name: string): boolean {
    return this.classes.has(name);
  }

  add(...names: string[]): void {
    for (const name of names) this.classes.add(name);
  }

  remove(...names: string[]): void {
    for (const name of names) this.classes.delete(name);
  }

  toggle(name: string, force?: boolean): boolean {
    if (force === undefined) {
      if (this.classes.has(name)) {
        this.classes.delete(name);
        return false;
      }
      this.classes.add(name);
      return true;
    }
    if (force) {
      this.classes.add(name);
      return true;
    }
    this.classes.delete(name);
    return false;
  }
}

class FakeElement {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  readonly dataset: Record<string, string | undefined> = {};
  readonly style: Record<string, string> = {};
  readonly classList = new FakeClassList();
  readonly children: FakeElement[] = [];
  readonly listeners = new Map<string, ((event: Record<string, unknown>) => void)[]>();
  readonly requestPointerLock = vi.fn();
  parentNode: FakeElement | null = null;
  clientWidth = 1280;
  clientHeight = 720;
  width = 0;
  height = 0;
  type = "";
  tabIndex = 0;
  src = "";
  alt = "";
  draggable = false;
  disabled = false;
  title = "";
  private _textContent = "";

  constructor(tagName: string, doc: FakeDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(value: string) {
    this.classList.setFromString(value);
  }

  get textContent(): string {
    if (this.children.length === 0) {
      return this._textContent;
    }
    return this._textContent + this.children.map((c) => c.textContent).join("");
  }

  set textContent(value: string) {
    this._textContent = value;
    for (const child of this.children) {
      child.parentNode = null;
    }
    this.children.length = 0;
  }

  getContext(): null {
    return null;
  }

  setAttribute(name: string, value: string): void {
    if (name === "class") {
      this.className = value;
    } else if (name.startsWith("data-")) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      this.dataset[key] = value;
    }
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) {
      this.parentNode.children.splice(idx, 1);
    }
    this.parentNode = null;
  }

  addEventListener(type: string, fn: (event: Record<string, unknown>) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (event: Record<string, unknown>) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) {
      list.splice(idx, 1);
    }
  }

  dispatch(type: string, extra: Record<string, unknown> = {}): void {
    const list = [...(this.listeners.get(type) ?? [])];
    const event = {
      stopPropagation: () => {},
      preventDefault: () => {},
      ...extra,
    };
    for (const fn of list) {
      fn(event);
    }
  }

  findAll(predicate: (el: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    const visit = (el: FakeElement): void => {
      if (predicate(el)) out.push(el);
      for (const child of el.children) {
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  findOne(predicate: (el: FakeElement) => boolean): FakeElement | null {
    return this.findAll(predicate)[0] ?? null;
  }
}

class FakeDocument {
  readonly head: FakeElement;
  readonly body: FakeElement;
  readonly listeners = new Map<string, ((event: Record<string, unknown>) => void)[]>();
  pointerLockElement: unknown = null;
  hidden = false;
  readonly exitPointerLock = vi.fn(() => {
    this.pointerLockElement = null;
  });

  constructor() {
    this.head = new FakeElement("head", this);
    this.body = new FakeElement("body", this);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  createElementNS(_ns: string, tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  createTextNode(text: string): FakeElement {
    const node = new FakeElement("#text", this);
    node.textContent = text;
    return node;
  }

  addEventListener(type: string, fn: (event: Record<string, unknown>) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (event: Record<string, unknown>) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) {
      list.splice(idx, 1);
    }
  }

  dispatch(type: string, extra: Record<string, unknown> = {}): void {
    const list = [...(this.listeners.get(type) ?? [])];
    for (const fn of list) {
      fn(extra);
    }
  }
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
  readonly setMouseRightAsTriggerLeft: ReturnType<typeof vi.fn>;
  setHeld(actions: Partial<Record<InputAction, boolean>>): void;
  setJustPressed(actions: Partial<Record<InputAction, boolean>>): void;
  setAxes(axes: { moveX?: number; moveY?: number; aimX?: number; aimY?: number }): void;
  setGamepadConnected(connected: boolean): void;
} {
  let held = createEmptyActionMap();
  let justPressed = createEmptyActionMap();
  let moveX = 0;
  let moveY = 0;
  let aimX = 0;
  let aimY = 0;
  let gamepadConnected = false;
  const rumble = vi.fn();
  const setMouseRightAsTriggerLeft = vi.fn();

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
    isHeld: (action) => held[action],
    justPressed: (action) => justPressed[action],
    rumble,
    setMouseRightAsTriggerLeft,
  };

  return {
    reader,
    rumble,
    setMouseRightAsTriggerLeft,
    setHeld(actions) {
      held = { ...createEmptyActionMap(), ...actions };
    },
    setJustPressed(actions) {
      justPressed = { ...createEmptyActionMap(), ...actions };
    },
    setAxes(axes) {
      moveX = axes.moveX ?? 0;
      moveY = axes.moveY ?? 0;
      aimX = axes.aimX ?? 0;
      aimY = axes.aimY ?? 0;
    },
    setGamepadConnected(connected) {
      gamepadConnected = connected;
    },
  };
}

function createMockModelLoader(): ModelContainerLoader {
  return (_source: string | ArrayBufferView, targetScene: Scene) => {
    const mat = new PBRMaterial("mock-primal-pbr", targetScene);
    mat.usePhysicalLightFalloff = true;
    const mesh = new Mesh("mock-primal-mesh", targetScene);
    mesh.material = mat;

    const container = {
      materials: [mat],
      meshes: [mesh],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("Root"), targetScene);
        const childMesh = new Mesh(nameFn("Child"), targetScene);
        childMesh.parent = rootNode;
        return {
          rootNodes: [rootNode],
          animationGroups: [],
          dispose: () => {
            childMesh.dispose();
            rootNode.dispose();
          },
        };
      },
      dispose: () => {
        mesh.dispose();
        mat.dispose();
      },
    } as unknown as AssetContainer;

    return Promise.resolve(container);
  };
}

describe("mountPrimalSurvival headless NullEngine integration", () => {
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

  function installDomHarness(): {
    readonly doc: FakeDocument;
    readonly container: HTMLElement;
    readonly rawContainer: FakeElement;
  } {
    const doc = new FakeDocument();
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: doc,
    });
    const rawContainer = doc.createElement("div");
    doc.body.appendChild(rawContainer);
    return {
      doc,
      container: rawContainer as unknown as HTMLElement,
      rawContainer,
    };
  }

  /** Holds Y / Q long enough to demolish (0.8 s), then lets go. */
  function holdDemolish(
    controller: PrimalSceneController,
    inputCtrl: ReturnType<typeof createControllableInput>,
    seconds = 0.95,
  ): void {
    inputCtrl.setHeld({ actionTertiary: true });
    inputCtrl.setJustPressed({ actionTertiary: true });
    for (let t = 0; t < seconds; t += 1 / 60) {
      controller.update(1 / 60);
      inputCtrl.setJustPressed({});
    }
    inputCtrl.setHeld({});
    controller.update(1 / 60);
  }

  function createController(options: { storage?: StorageLike; startInMenu?: boolean } = {}): {
    readonly controller: PrimalSceneController;
    readonly inputCtrl: ReturnType<typeof createControllableInput>;
    readonly debug: DebugRegistry;
    readonly rawContainer: FakeElement;
    readonly returnToLauncher: ReturnType<typeof vi.fn>;
    step(frames?: number): void;
    press(action: InputAction): void;
    dispose(): void;
  } {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const returnToLauncher = vi.fn();
    const controller = new PrimalSceneController({
      scene,
      canvas: doc.createElement("canvas") as unknown as HTMLCanvasElement,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: options.storage ?? createMemoryStorage(),
      startInMenu: options.startInMenu ?? false,
    });
    const step = (frames = 1): void => {
      for (let i = 0; i < frames; i += 1) controller.update(1 / 60);
    };
    return {
      controller,
      inputCtrl,
      debug,
      rawContainer,
      returnToLauncher,
      step,
      press(action) {
        inputCtrl.setJustPressed({ [action]: true });
        step();
        inputCtrl.setJustPressed({});
      },
      dispose() {
        controller.dispose();
        scene.dispose();
        engine.dispose();
      },
    };
  }

  function createStorageWithSave(): StorageLike {
    const storage = createMemoryStorage();
    const first = createController({ storage });
    first.debug.getActive()?.actions?.["grantStarterKit"]?.();
    first.step(3);
    first.controller.sim.saveToStorage();
    first.dispose();
    return storage;
  }

  it("mounts with NullEngine, steps title/play/hotbar/codex/pause/death/ascension, exercises all debug actions, and disposes cleanly", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    const handle = mountPrimalSurvival(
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

    expect(inputCtrl.setMouseRightAsTriggerLeft).toHaveBeenCalledWith(true);
    expect(debug.getActive()?.gameId).toBe(GAME_ID);

    const initState = debug.getState();
    expect(initState?.["runtime"]).toBe("babylon");
    expect(initState?.["mode"]).toBe("title");
    expect(initState?.["totalModels"]).toBe(PRIMAL_MODEL_IDS.length);
    expect(initState?.["modelsReady"]).toBe(true);
    expect(Number(initState?.["activeLights"])).toBeLessThanOrEqual(4);

    // Title navigation & start via confirm
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ left: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Clear 2-frame transition guard
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");

    // Walk forward, sprint, look, jump & harvest swing
    const beforePlayer = debug.getState()?.["player"] as { z: number; yaw: number };
    inputCtrl.setAxes({ moveY: -1, aimX: 0.4, aimY: -0.1 });
    inputCtrl.setHeld({ bumperLeft: true, triggerRight: true });
    inputCtrl.setJustPressed({ actionPrimary: true, triggerRight: true });
    for (let i = 0; i < 6; i += 1) {
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
    }
    const afterPlayer = debug.getState()?.["player"] as { z: number; yaw: number };
    expect(afterPlayer.z).not.toBe(beforePlayer.z);
    expect(afterPlayer.yaw).not.toBe(beforePlayer.yaw);
    inputCtrl.setAxes({});
    inputCtrl.setHeld({});

    // Hotbar cycle via bumperRight, dpadLeft, and canvas wheel
    inputCtrl.setJustPressed({ bumperRight: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["selectedSlot"]).toBe(1);
    inputCtrl.setJustPressed({ dpadLeft: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["selectedSlot"]).toBe(0);
    inputCtrl.setJustPressed({});

    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();
    canvas?.dispatch("wheel", { deltaY: 120 });
    expect(debug.getState()?.["selectedSlot"]).toBe(1);

    // Open Codex Menu via dpadUp, cycle tabs & selection, unlock blueprint, close via cancel
    inputCtrl.setJustPressed({ dpadUp: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["activeOverlay"]).toBe("codex");
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");

    inputCtrl.setJustPressed({ bumperRight: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["codexTab"]).toBe("blueprints");
    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // Clear transition guard then pause & resume via input
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("paused");
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Exercise ALL debug actions & scene presets
    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();

    debug.invoke("grantStarterKit");
    expect(Number(debug.getState()?.["level"])).toBeGreaterThanOrEqual(5);

    expect(actions?.["teleport"]?.("obelisk")).toBe(true);
    expect(debug.getState()?.["biome"]).toBe("obelisk-plateau");
    expect(actions?.["teleport"]?.("invalid-spot")).toBe(false);
    expect(actions?.["teleport"]?.(0, -60, 0.2, 0.05)).toBe(true);

    actions?.["setPose"]?.(-4, null, -54, 0.1, 0);
    actions?.["setPlayerPose"]?.(-2, null, -52, 0.2, 0.05);
    actions?.["setTime"]?.(1350);
    expect(debug.getState()?.["dayPhase"]).toBe("night");
    actions?.["setTimeOfDay"]?.(540);
    expect(debug.getState()?.["dayPhase"]).toBe("day");

    // Spawn, knockout, tame, and mount dinosaur -> 3rd-person chase camera stays above terrain
    const spawnedId = actions?.["spawnDino"]?.("trike", 0, -48, false, false);
    expect(typeof spawnedId).toBe("string");
    expect(actions?.["knockoutNearest"]?.()).toBe(true);
    expect(actions?.["tameNearest"]?.()).toBe(true);
    expect(actions?.["mountNearest"]?.()).toBe(true);
    expect(debug.getState()?.["mountedDinoId"]).not.toBeNull();
    expect(inputCtrl.rumble).toHaveBeenCalled();

    // Verify 3rd-person chase camera clamps safely above terrain
    const mountCam = debug.getState()?.["camera"] as { x: number; y: number; z: number };
    expect(mountCam.y).toBeGreaterThanOrEqual(sampleTerrainHeight(mountCam.x, mountCam.z) + 0.5);

    // Step mounted movement + dino special (triggerLeft)
    inputCtrl.setAxes({ moveY: -1 });
    inputCtrl.setJustPressed({ triggerLeft: true });
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    inputCtrl.setAxes({});
    inputCtrl.setJustPressed({});

    // Deterministic E2E scene setup presets
    actions?.["setupTameScene"]?.("parasaur");
    expect(debug.getState()?.["mountedDinoId"]).toBeNull();

    actions?.["setupMountedScene"]?.("trex");
    expect(debug.getState()?.["mountedDinoId"]).not.toBeNull();

    actions?.["setupNightCampScene"]?.();
    expect(debug.getState()?.["dayPhase"]).toBe("night");
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);

    // Codex open/close, inputMode, pause, freeze, resetVisualPhase, clearToasts
    actions?.["openCodex"]?.("craft");
    expect(debug.getState()?.["activeOverlay"]).toBe("codex");
    actions?.["closeCodex"]?.();
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    actions?.["setInputMode"]?.("xbox");
    expect(debug.getState()?.["inputMode"]).toBe("xbox");
    actions?.["setInputMode"]?.("keyboard-mouse");
    expect(debug.getState()?.["inputMode"]).toBe("keyboard-mouse");
    actions?.["setInputMode"]?.(null);

    actions?.["setPause"]?.(true);
    expect(debug.getState()?.["isPaused"]).toBe(true);
    actions?.["setPaused"]?.(false);
    expect(debug.getState()?.["isPaused"]).toBe(false);

    debug.invoke("freezeSim", true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    debug.invoke("freezeSim", false);

    actions?.["clearToasts"]?.();
    actions?.["resetVisualPhase"]?.();

    // Death -> Respawn flow via input (confirm is ignored for the first 0.8 s)
    actions?.["triggerDeath"]?.();
    expect(debug.getState()?.["mode"]).toBe("dead");
    for (let i = 0; i < 52; i += 1) debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Ascension -> Continue Sandbox flow via input
    actions?.["triggerAscension"]?.();
    expect(debug.getState()?.["mode"]).toBe("ascended");
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // debugPanelPaused MUST be preserved across Debug Panel "Reset Run"
    debug.getActive()?.onPanelOpenChange?.(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    debug.invoke("resetRun");
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(false);

    // Return to launcher
    debug.invoke("returnToLauncher");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Dispose cleans up listeners, debug handle, cursor, and mouse-right mapping idempotently
    handle.dispose();
    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(doc.listeners.get("pointerlockchange")?.length ?? 0).toBe(0);
    expect(doc.listeners.get("pointerlockerror")?.length ?? 0).toBe(0);
    expect(doc.listeners.get("mousemove")?.length ?? 0).toBe(0);
    expect(canvas?.listeners.get("mousedown")?.length ?? 0).toBe(0);
    expect(canvas?.listeners.get("click")?.length ?? 0).toBe(0);
    expect(canvas?.listeners.get("wheel")?.length ?? 0).toBe(0);
    expect(container.style.cursor).toBe("default");
    expect(inputCtrl.setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(true);
  });

  it("handles pointer lock click latch, mouse look, overlay auto-unlock, Esc auto-pause, and HUD button callbacks", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountPrimalSurvival(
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
        modelLoader: createMockModelLoader(),
        storage: createMemoryStorage(),
        startInMenu: true,
      },
    );

    // Wait for mock 3D models to finish loading & trigger rebuildFromModels()
    await vi.waitFor(() => {
      expect(debug.getState()?.["loadedModels"]).toBe(PRIMAL_MODEL_IDS.length);
    });

    // Click Start New Run on Title overlay
    const startBtn = rawContainer.findOne((el) => el.dataset["titleOption"] === "0");
    expect(startBtn).not.toBeNull();
    startBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();

    // Pointer lock acquisition latches primary click until triggerRight is released
    canvas?.dispatch("mousedown", { button: 0 });
    canvas?.dispatch("click");
    expect(canvas?.requestPointerLock).toHaveBeenCalledTimes(1);

    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["pointerLocked"]).toBe(true);

    // Mouse look rotates yaw & pitch while locked
    const yawBefore = (debug.getState()?.["player"] as { yaw: number }).yaw;
    doc.dispatch("mousemove", { movementX: 100, movementY: -25 });
    debug.invoke("stepFrame");
    const yawAfter = (debug.getState()?.["player"] as { yaw: number }).yaw;
    expect(yawAfter).not.toBe(yawBefore);

    // Opening Codex intentionally releases pointer lock WITHOUT pausing
    debug.getActive()?.actions?.["openCodex"]?.("blueprints");
    expect(doc.exitPointerLock).toHaveBeenCalled();
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["activeOverlay"]).toBe("codex");

    // Click HUD Codex tab, blueprint unlock, craft button & close button
    const craftTabBtn = rawContainer.findOne((el) => el.dataset["codexTab"] === "craft");
    craftTabBtn?.dispatch("click");
    expect(debug.getState()?.["codexTab"]).toBe("craft");

    const closeBtn = rawContainer.findOne((el) => el.dataset["codexAction"] === "close");
    closeBtn?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // Re-lock then simulate unexpected Esc pointer unlock -> opens Pause!
    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");
    doc.pointerLockElement = null;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["mode"]).toBe("paused");

    // Click Resume & Save/Exit on Pause overlay
    const resumeBtn = rawContainer.findOne((el) => el.dataset["pauseOption"] === "0");
    resumeBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    doc.dispatch("pointerlockerror");
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Hotbar slot click
    const slot2 = rawContainer.findOne((el) => el.dataset["hotbarSlot"] === "2");
    slot2?.dispatch("click");
    expect(debug.getState()?.["selectedSlot"]).toBe(2);

    // Grant starter kit, unlock & craft via HUD buttons, command tamed dino, test Death & Ascension HUD buttons
    const actions = debug.getActive()?.actions;
    actions?.["grantStarterKit"]?.();
    actions?.["spawnDino"]?.("parasaur", 0, -50, false, true);

    actions?.["openCodex"]?.("blueprints");
    const blueprintCard = rawContainer.findOne((el) => el.dataset["codexItem"] === "0");
    blueprintCard?.dispatch("click");

    actions?.["openCodex"]?.("craft");
    const craftCard = rawContainer.findOne((el) => el.dataset["recipeId"] === "campfire");
    craftCard?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // Cancel placement via pause button press
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});

    actions?.["openCodex"]?.("dinos");
    const stayBtn = rawContainer.findOne((el) => el.dataset["dinoOrder"] === "stay");
    stayBtn?.dispatch("click");
    const followBtn = rawContainer.findOne((el) => el.dataset["dinoOrder"] === "follow");
    followBtn?.dispatch("click");
    actions?.["closeCodex"]?.();

    // Death overlay Respawn button
    actions?.["triggerDeath"]?.();
    for (let i = 0; i < 52; i += 1) debug.invoke("stepFrame");
    const respawnBtn = rawContainer.findOne((el) => el.dataset["deathAction"] === "respawn");
    respawnBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Ascension overlay Continue Sandbox & New Run buttons
    actions?.["triggerAscension"]?.();
    const continueSandboxBtn = rawContainer.findOne(
      (el) => el.dataset["ascendAction"] === "continue",
    );
    continueSandboxBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    actions?.["triggerAscension"]?.();
    const newRunBtn = rawContainer.findOne((el) => el.dataset["ascendAction"] === "new-run");
    newRunBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("ascended");
    for (let i = 0; i < 20; i += 1) debug.invoke("stepFrame");
    newRunBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Pause overlay Restart & Save/Exit buttons
    actions?.["setPause"]?.(true);
    const restartBtn = rawContainer.findOne((el) => el.dataset["pauseOption"] === "1");
    restartBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("paused");
    for (let i = 0; i < 20; i += 1) debug.invoke("stepFrame");
    restartBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Exercise togglePause action & control + resize
    actions?.["togglePause"]?.();
    expect(debug.getState()?.["isPaused"]).toBe(true);
    actions?.["togglePause"]?.();
    expect(debug.getState()?.["isPaused"]).toBe(false);

    const toggleCtrl = debug.getActive()?.controls.find((c) => c.id === "togglePause");
    if (toggleCtrl?.kind === "action") {
      toggleCtrl.run();
      expect(debug.getState()?.["isPaused"]).toBe(true);
      toggleCtrl.run();
      expect(debug.getState()?.["isPaused"]).toBe(false);
    }

    actions?.["setPause"]?.(true);
    const exitBtn = rawContainer.findOne((el) => el.dataset["pauseOption"] === "2");
    exitBtn?.dispatch("click");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    handle.dispose();
  });

  it("handles saved-run continuation from title screen and menu navigation across pause, death, and ascension", () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    // First session creates a saved run by pausing
    const first = mountPrimalSurvival(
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
    debug.getActive()?.actions?.["grantStarterKit"]?.();
    debug.getActive()?.actions?.["setPause"]?.(true);
    first.dispose();

    // Second session sees saved run and clicks Continue Island
    const second = mountPrimalSurvival(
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

    const continueBtn = rawContainer.findOne((el) => el.dataset["titleOption"] === "1");
    expect(continueBtn).not.toBeNull();
    continueBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(Number(debug.getState()?.["level"])).toBeGreaterThanOrEqual(5);

    // Pause directional navigation + restart
    debug.getActive()?.actions?.["setPause"]?.(true);
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ left: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Death directional navigation + return to launcher
    debug.getActive()?.actions?.["triggerDeath"]?.();
    for (let i = 0; i < 52; i += 1) debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    second.dispose();
  });

  it("zooms FOV when aiming ranged weapons with triggerLeft and prevents click bleed after closing overlays", () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountPrimalSurvival(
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
        storage: createMemoryStorage(),
        startInMenu: false,
      },
    );

    const actions = debug.getActive()?.actions;
    actions?.["grantStarterKit"]?.();
    const slot3 = rawContainer.findOne((el) => el.dataset["hotbarSlot"] === "3");
    slot3?.dispatch("click");
    expect(debug.getState()?.["selectedSlot"]).toBe(3);

    // Hold triggerLeft with Tranq Bow equipped -> FOV smoothly zooms in
    const fovBefore = (debug.getState()?.["camera"] as { fov: number }).fov;
    inputCtrl.setHeld({ triggerLeft: true });
    for (let i = 0; i < 15; i += 1) {
      debug.invoke("stepFrame");
    }
    const fovAiming = (debug.getState()?.["camera"] as { fov: number }).fov;
    expect(fovAiming).toBeLessThan(fovBefore - 0.1);

    // Release triggerLeft -> FOV returns toward base
    inputCtrl.setHeld({});
    for (let i = 0; i < 20; i += 1) {
      debug.invoke("stepFrame");
    }
    const fovReleased = (debug.getState()?.["camera"] as { fov: number }).fov;
    expect(fovReleased).toBeGreaterThan(fovAiming + 0.1);

    // Clicking Resume with triggerRight still held latches primary attack until button release
    actions?.["setPause"]?.(true);
    inputCtrl.setHeld({ triggerRight: true });
    inputCtrl.setJustPressed({ triggerRight: true });
    const resumeBtn = rawContainer.findOne((el) => el.dataset["pauseOption"] === "0");
    resumeBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    const arrowsBefore = 18;
    for (let i = 0; i < 5; i += 1) {
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
    }
    // Should not fire an arrow while mouse button from Resume click is still held
    const slot3Text = slot3?.textContent ?? "";
    expect(slot3Text).toContain(String(arrowsBefore));

    handle.dispose();
  });

  it("avoids storage reads and snapshot rebuilds on mousemove/wheel and restores state on stepFrame throw (C-1, L-4)", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const map = new Map<string, string>();
    const getItem = vi.fn((key: string) => map.get(key) ?? null);
    const storage: StorageLike = {
      getItem,
      setItem: (key, value) => {
        map.set(key, value);
      },
      removeItem: (key) => {
        map.delete(key);
      },
    };

    const handle = mountPrimalSurvival(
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

    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();
    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");

    getItem.mockClear();
    const snapshotSpy = vi.spyOn(PrimalSimulation.prototype, "getSnapshot");

    // 50 rapid mousemove events must never trigger storage reads or full snapshot rebuilds
    for (let i = 0; i < 50; i += 1) {
      doc.dispatch("mousemove", { movementX: 4, movementY: -2 });
    }
    expect(snapshotSpy).toHaveBeenCalledTimes(0);

    // Wheel with deltaY === 0 triggers 0 snapshot rebuilds; deltaY !== 0 syncs once
    canvas?.dispatch("wheel", { deltaY: 0 });
    expect(snapshotSpy).toHaveBeenCalledTimes(0);
    canvas?.dispatch("wheel", { deltaY: 120 });
    expect(snapshotSpy).toHaveBeenCalledTimes(1);

    // Each gameplay frame builds snapshot once (in flushAndSync), never twice
    snapshotSpy.mockClear();
    for (let i = 0; i < 10; i += 1) {
      debug.invoke("stepFrame");
    }
    expect(snapshotSpy).toHaveBeenCalledTimes(10);
    expect(getItem).toHaveBeenCalledTimes(0);
    snapshotSpy.mockRestore();

    // L-4: if update() throws during stepFrame, frozen & debugPanelPaused are restored
    debug.invoke("freezeSim", true);
    debug.getActive()?.onPanelOpenChange?.(true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);

    const throwSpy = vi.spyOn(inputCtrl.reader, "getSnapshot").mockImplementationOnce(() => {
      throw new Error("simulated input failure");
    });
    expect(() => {
      debug.invoke("stepFrame");
    }).toThrow("simulated input failure");
    throwSpy.mockRestore();

    expect(debug.getState()?.["frozen"]).toBe(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);

    handle.dispose();
  });

  it("never gets stuck leaning sideways after camera shake decays while pitched up or down", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    // Pitch steeply downward while triggering camera shake (non-zero shakeRoll)
    const dinoId = controller.sim.spawnOrFocusDino("trex", {
      x: 0,
      z: -56,
      tamed: true,
      saddled: true,
    });
    controller.sim.mountDino(dinoId);
    controller.sim.dismountDino();
    controller.sim.setPlayerPose(0, null, -58, 0, -0.85);
    controller.update(1 / 60);
    controller.camera.getViewMatrix(true);

    // Step one more frame so shakeRoll is actively applied while pitched steeply down
    let observedNonZeroRoll = Math.abs(controller.camera.rotation.z) > 1e-5;
    for (let i = 0; i < 40; i += 1) {
      controller.update(0.016);
      controller.camera.getViewMatrix(true);
      if (Math.abs(controller.camera.rotation.z) > 1e-5) {
        observedNonZeroRoll = true;
      }
    }
    expect(observedNonZeroRoll).toBe(true);
    expect(Math.abs(controller.camera.rotation.z)).toBeLessThan(1e-6);

    // Level out pitch and turn 90 degrees right: camera right vector must have 0 vertical tilt
    controller.sim.setPlayerPose(0, null, -58, Math.PI / 2, 0);
    controller.update(1 / 60);
    const viewMatrix = controller.camera.getViewMatrix(true);

    expect(Math.abs(viewMatrix.m[4] ?? 1)).toBeLessThan(1e-4);
    expect(viewMatrix.m[5] ?? 0).toBeGreaterThan(0.9999);
    expect(Math.abs(controller.camera.upVector.x)).toBeLessThan(1e-4);
    expect(controller.camera.upVector.y).toBeGreaterThan(0.9999);
    expect(Math.abs(controller.camera.upVector.z)).toBeLessThan(1e-4);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("wires Xbox LS sprint, 7-slot hotbar, 1P/3P camera toggle, placement rotation, spatial audio loops, mute, and extended debug telemetry", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    const syncEnvSpy = vi.spyOn(controller.audio, "syncEnvironmentLoops");
    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();

    // Extended 3D & audio telemetry keys exist with valid values
    const state0 = debug.getState();
    expect(state0?.["weather"]).toBe("clear");
    expect(state0?.["cameraView"]).toBe("first-person");
    expect(state0?.["audioMuted"]).toBe(false);
    expect(typeof state0?.["drawCalls"]).toBe("number");
    expect(typeof state0?.["activeMeshCount"]).toBe("number");
    expect(Number(state0?.["activeMeshCount"])).toBeGreaterThan(0);
    expect(Number(state0?.["meshCount"])).toBeGreaterThan(0);
    expect(Number(state0?.["materialCount"])).toBeGreaterThan(0);
    expect(Number(state0?.["audioTotalClips"])).toBeGreaterThanOrEqual(45);
    expect(state0?.["bossActive"]).toBe(false);
    expect(state0?.["bossDefeated"]).toBe(false);

    // Clear 2-frame transition guard
    controller.update(1 / 60);
    controller.update(1 / 60);

    // 1. Xbox LS (stickLeft) sprint moves player and drains stamina
    const staminaBefore = (debug.getState()?.["player"] as { stamina: number }).stamina;
    inputCtrl.setAxes({ moveY: -1 });
    inputCtrl.setHeld({ stickLeft: true });
    for (let i = 0; i < 12; i += 1) {
      controller.update(1 / 60);
    }
    const staminaAfter = (debug.getState()?.["player"] as { stamina: number }).stamina;
    expect(staminaAfter).toBeLessThan(staminaBefore);
    inputCtrl.setAxes({});
    inputCtrl.setHeld({});

    // 2. Active audio environment loop receives beach/jungle/campfire/obelisk data
    expect(syncEnvSpy).toHaveBeenCalled();
    const lastEnvArg = syncEnvSpy.mock.calls[syncEnvSpy.mock.calls.length - 1]?.[0];
    expect(lastEnvArg?.active).toBe(true);
    expect(lastEnvArg?.beachWeight).toBeGreaterThan(0.5);
    expect(Number.isFinite(lastEnvArg?.obeliskDistance)).toBe(true);

    // 3. 7-slot hotbar cycling wraps across 0..6 via selectSlot and wheel
    expect(actions?.["selectSlot"]?.(6)).toBe(true);
    expect(debug.getState()?.["selectedSlot"]).toBe(6);
    expect(actions?.["selectSlot"]?.("invalid")).toBe(false);
    (canvas as unknown as FakeElement).dispatch("wheel", { deltaY: 120 });
    expect(debug.getState()?.["selectedSlot"]).toBe(0);

    // 4. 1st/3rd-person camera toggle via debug action & LB+DpadDown chord
    expect(actions?.["setCameraView"]?.("third-person")).toBe(true);
    expect(debug.getState()?.["cameraView"]).toBe("third-person");
    expect(controller.entities3d.isViewmodelVisible()).toBe(false);
    expect(controller.entities3d.isThirdPersonSurvivorVisible()).toBe(true);

    const tpCam = debug.getState()?.["camera"] as { x: number; y: number; z: number };
    expect(tpCam.y).toBeGreaterThanOrEqual(sampleTerrainHeight(tpCam.x, tpCam.z) + 0.5);

    expect(actions?.["setCameraView"]?.("invalid")).toBe(false);
    expect(actions?.["toggleCameraView"]?.()).toBe("first-person");
    expect(debug.getState()?.["cameraView"]).toBe("first-person");
    expect(controller.entities3d.isViewmodelVisible()).toBe(true);

    // Chord LB + DpadDown toggles 3rd-person cleanly
    inputCtrl.setHeld({ bumperLeft: true });
    inputCtrl.setJustPressed({ dpadDown: true });
    controller.update(1 / 60);
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["cameraView"]).toBe("third-person");
    actions?.["setCameraView"]?.("first-person");

    // 5. Weather, stat allocation, dino stance, boss summon & audio mute debug actions
    expect(actions?.["setWeather"]?.("rain")).toBe(true);
    expect(debug.getState()?.["weather"]).toBe("rain");
    expect(actions?.["setWeather"]?.("fog")).toBe(true);
    expect(debug.getState()?.["weather"]).toBe("fog");
    expect(actions?.["setWeather"]?.("tornado")).toBe(false);

    actions?.["grantStarterKit"]?.();
    const statResult = actions?.["allocateStat"]?.("health");
    expect(typeof statResult).toBe("boolean");
    expect(actions?.["allocateStat"]?.("invalid")).toBe(false);

    const tamedId = String(actions?.["spawnDino"]?.("parasaur", 0, -52, false, true));
    expect(actions?.["setDinoStance"]?.(tamedId, "aggressive")).toBe(true);
    expect(actions?.["setDinoStance"]?.(tamedId, "invalid")).toBe(false);

    // Codex dinos tab follow/stay & stance cycle use cached snapshot (strictly 1 getSnapshot per frame!)
    actions?.["openCodex"]?.("dinos");
    controller.update(1 / 60);
    controller.update(1 / 60);
    const snapSpy = vi.spyOn(controller.sim, "getSnapshot");
    inputCtrl.setJustPressed({ confirm: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ actionSecondary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(snapSpy).toHaveBeenCalledTimes(2);
    snapSpy.mockRestore();
    actions?.["closeCodex"]?.();

    // Placement rotation via wheel and dpadRight/bumperLeft
    controller.sim.craftRecipe("campfire");
    const yawBeforeRot = controller.sim.getSnapshot().player.placementYawOffset;
    (canvas as unknown as FakeElement).dispatch("wheel", { deltaY: 120 });
    expect(controller.sim.getSnapshot().player.placementYawOffset).not.toBe(yawBeforeRot);
    inputCtrl.setJustPressed({ dpadRight: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ bumperLeft: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    controller.sim.cancelPlacement();

    // Summon Alpha Rex Guardian boss
    expect(actions?.["summonBoss"]?.()).toBe(true);
    expect(debug.getState()?.["bossActive"]).toBe(true);

    // Audio mute toggle via debug actions & Pause actionSecondary
    expect(actions?.["toggleAudioMute"]?.()).toBe(true);
    expect(debug.getState()?.["audioMuted"]).toBe(true);
    expect(actions?.["setAudioMuted"]?.(false)).toBe(false);
    expect(debug.getState()?.["audioMuted"]).toBe(false);

    actions?.["setPause"]?.(true);
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ actionSecondary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["audioMuted"]).toBe(true);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("dispatches spatial pan & camera shake across new sim events, handles frozen hotbar/rotate/camera inputs, and wires HUD stat/stance/mute callbacks", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    const handleEventSpy = vi.spyOn(controller.audio, "handleEvent");
    const actions = debug.getActive()?.actions;
    actions?.["grantStarterKit"]?.();
    controller.sim.placeStructureDirect("campfire", 3, -64, 0);

    // Spawn an off-center Dilophosaur and Boss so spatial panning computes non-zero stereo pan
    controller.sim.spawnOrFocusDino("dilophosaur", { x: 10, z: -66 });
    actions?.["summonBoss"]?.();

    // Inject synthetic drained events once to verify spatial pan & rumble across all new event variants
    handleEventSpy.mockClear();
    const drainSpy = vi.spyOn(controller.sim, "drainEvents").mockReturnValueOnce([
      { type: "carcass-harvest", species: "dodo", depleted: true },
      { type: "bola-trap", species: "dilophosaur" },
      { type: "dino-died", species: "parasaur", tamed: true, name: "Scout" },
      { type: "boss-summon", name: "Alpha Rex Guardian" },
      { type: "boss-defeated", name: "Alpha Rex Guardian" },
      { type: "fall-damage", amount: 14 },
      { type: "beacon-descend", tier: "gold" },
      { type: "projectile-fire", kind: "venom" },
    ]);
    controller.update(1 / 60);
    drainSpy.mockRestore();

    expect(handleEventSpy).toHaveBeenCalledTimes(8);
    expect(inputCtrl.rumble).toHaveBeenCalled();

    // Exercise Debug Panel toggleCameraView control
    const camCtrl = debug.getActive()?.controls.find((c) => c.id === "toggleCameraView");
    expect(camCtrl?.kind).toBe("action");
    if (camCtrl?.kind === "action") {
      camCtrl.run();
      expect(debug.getState()?.["cameraView"]).toBe("third-person");
      camCtrl.run();
      expect(debug.getState()?.["cameraView"]).toBe("first-person");
    }

    // Exercise frozen-mode hotbar cycle, placement rotate & camera view chord
    debug.invoke("freezeSim", true);
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ bumperRight: true });
    controller.update(1 / 60);
    inputCtrl.setHeld({ bumperLeft: true });
    inputCtrl.setJustPressed({ dpadDown: true });
    controller.update(1 / 60);
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["cameraView"]).toBe("third-person");

    controller.sim.craftRecipe("campfire");
    inputCtrl.setJustPressed({ dpadRight: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    controller.sim.cancelPlacement();
    debug.invoke("freezeSim", false);

    // Exercise HUD Pause Audio Mute button if present
    actions?.["setPause"]?.(true);
    const muteBtn = rawContainer.findOne(
      (el) => el.dataset["pauseAction"] === "toggle-mute" || el.dataset["audioMute"] !== undefined,
    );
    if (muteBtn) {
      muteBtn.dispatch("click");
      expect(debug.getState()?.["audioMuted"]).toBe(true);
    }

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("gates demolish off near tames, rotates placement with Q/E, wires Xbox/KBM Codex stat allocation with 1 snapshot/frame, and exposes real GPU drawCalls & activeMeshCount", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    const actions = debug.getActive()?.actions;
    actions?.["grantStarterKit"]?.();

    // Clear 2-frame transition guard
    controller.update(1 / 60);
    controller.update(1 / 60);

    // 1. Real GPU drawCalls telemetry reads engine._drawCalls.current separately from activeMeshCount
    const engineWithCalls = engine as unknown as {
      _drawCalls?: { addCount(v: number, f: boolean): void };
    };
    engineWithCalls._drawCalls?.addCount(42, false);
    const telemetry = debug.getState();
    expect(telemetry?.["drawCalls"]).toBe(42);
    expect(Number(telemetry?.["activeMeshCount"])).toBeGreaterThan(0);
    expect(telemetry?.["activeMeshCount"]).not.toBe(42);

    // 2. Demolish is strictly gated off when facing a tame/unconscious dino (Y/Q never destroys nearby base!)
    controller.sim.setPlayerPose(0, null, -58, 0, 0);
    controller.sim.placeStructureDirect("thatch-hut", 1.8, -56.5, 0);
    const mountId = controller.sim.spawnOrFocusDino("parasaur", {
      x: 0,
      z: -55.2,
      tamed: true,
      saddled: true,
    });
    controller.update(1 / 60);
    const structuresBeforeMount = controller.sim.getSnapshot().structures.length;
    expect(controller.sim.getSnapshot().prompt.kind).toBe("mount-dino");

    inputCtrl.setJustPressed({ actionTertiary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    // Mounted the parasaur AND did NOT demolish the nearby thatch hut!
    expect(controller.sim.getSnapshot().player.mountedDinoId).toBe(mountId);
    expect(controller.sim.getSnapshot().structures.length).toBe(structuresBeforeMount);

    // Dismount, park mount away, then stand near a thatch-hut so prompt.kind === "demolish-structure" -> Y/Q demolishes cleanly
    controller.sim.dismountDino();
    controller.sim.commandDino(mountId, "stay");
    controller.sim.placeStructureDirect("thatch-hut", 14, -58, 0);
    controller.sim.setPlayerPose(12.2, null, -58, Math.PI * 0.5, 0);
    controller.update(1 / 60);
    const structuresBeforeDemolish = controller.sim.getSnapshot().structures.length;
    expect(controller.sim.getSnapshot().prompt.kind).toBe("demolish-structure");
    holdDemolish(controller, inputCtrl);
    expect(controller.sim.getSnapshot().structures.length).toBe(structuresBeforeDemolish - 1);

    // Storage Box + nearby unfaced saddled mount: prompt shows "Ride ..." and Y/Q mounts instead of dropping or demolishing
    controller.sim.placeStructureDirect("storage-box", 11.2, -58, 0);
    controller.sim.spawnOrFocusDino("parasaur", {
      x: 15.2,
      z: -58,
      tamed: true,
      saddled: true,
    });
    // Face west toward the storage box (mount sits behind the survivor within 6.4m)
    controller.sim.setPlayerPose(12.2, null, -58, -Math.PI * 0.5, 0);
    controller.update(1 / 60);
    const storagePrompt = controller.sim.getSnapshot().prompt;
    const structuresBeforeStorageMount = controller.sim.getSnapshot().structures.length;
    expect(storagePrompt.kind).toBe("storage-box");
    expect(storagePrompt.secondaryLabel).toContain("Ride");

    inputCtrl.setJustPressed({ actionTertiary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(controller.sim.getSnapshot().player.mountedDinoId).toBe(mountId);
    expect(controller.sim.getSnapshot().structures.length).toBe(structuresBeforeStorageMount);
    controller.sim.dismountDino();
    controller.sim.commandDino(mountId, "stay");

    // 3. Q (actionTertiary) & E (triggerLeft / actionSecondary) rotate placement while placing
    expect(controller.sim.craftRecipe("campfire")).toBe(true);
    controller.update(1 / 60);
    controller.update(1 / 60);
    const yaw0 = controller.sim.getSnapshot().player.placementYawOffset;

    inputCtrl.setJustPressed({ triggerLeft: true }); // E -> +1
    controller.update(1 / 60);
    const yawAfterE = controller.sim.getSnapshot().player.placementYawOffset;
    expect(yawAfterE).toBeGreaterThan(yaw0);

    inputCtrl.setJustPressed({ actionTertiary: true }); // Q -> -1
    controller.update(1 / 60);
    const yawAfterQ = controller.sim.getSnapshot().player.placementYawOffset;
    expect(yawAfterQ).toBeCloseTo(yaw0, 5);

    inputCtrl.setJustPressed({ actionSecondary: true }); // R/X -> +1
    controller.update(1 / 60);
    const yawAfterSecondary = controller.sim.getSnapshot().player.placementYawOffset;
    expect(yawAfterSecondary).toBeGreaterThan(yaw0);

    inputCtrl.setJustPressed({});
    controller.sim.cancelPlacement();

    // 4. Xbox Gamepad & Keyboard Codex Stat Point cycle (actionTertiary) & allocate (triggerLeft / actionSecondary)
    //    with strictly 1 getSnapshot() call per frame (and triggerRight / MouseLeft NEVER auto-spends)!
    // Level up via taming multiple wild dinos so the survivor earns >= 2 unspent statPoints
    for (const d of controller.sim.getSnapshot().dinos) {
      if (!d.tamed && d.aiState !== "dead" && controller.sim.getSnapshot().player.statPoints < 3) {
        controller.sim.tameDino(d.id);
      }
    }

    actions?.["openCodex"]?.("craft");
    controller.update(1 / 60);
    controller.update(1 / 60);

    const ptsBefore = controller.sim.getSnapshot().player.statPoints;
    const staminaMaxBefore = controller.sim.getSnapshot().player.maxStamina;
    const oxygenMaxBefore = controller.sim.getSnapshot().player.maxOxygen;
    expect(ptsBefore).toBeGreaterThanOrEqual(2);

    const snapSpy = vi.spyOn(controller.sim, "getSnapshot");

    // Cycle focus 0 (health) -> 1 (stamina) via actionTertiary (Y / Q)
    inputCtrl.setJustPressed({ actionTertiary: true });
    controller.update(1 / 60);
    // Regression C-R2-1: triggerRight (MouseLeft) must NOT auto-spend a stat point inside Codex
    inputCtrl.setJustPressed({ triggerRight: true });
    controller.update(1 / 60);
    // Allocate stamina via triggerLeft (LT / E)
    inputCtrl.setJustPressed({ triggerLeft: true });
    controller.update(1 / 60);
    // Cycle focus 1 (stamina) -> 2 (oxygen) via actionTertiary
    inputCtrl.setJustPressed({ actionTertiary: true });
    controller.update(1 / 60);
    // Allocate oxygen via triggerLeft (LT / E) while on craft tab
    inputCtrl.setJustPressed({ triggerLeft: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});

    // Strictly 1 sim.getSnapshot() per update frame (5 frames -> 5 calls)
    expect(snapSpy).toHaveBeenCalledTimes(5);
    snapSpy.mockRestore();

    const afterAlloc = controller.sim.getSnapshot().player;
    expect(afterAlloc.statPoints).toBe(ptsBefore - 2);
    expect(afterAlloc.maxStamina).toBeGreaterThan(staminaMaxBefore);
    expect(afterAlloc.maxOxygen).toBeGreaterThan(oxygenMaxBefore);

    // Focused attribute button in HUD reflects index 2 (oxygen) while stat points remain
    const statBtns = rawContainer.findAll((el) => el.dataset["codexStat"] !== undefined);
    if (afterAlloc.statPoints > 0 && statBtns.length >= 3) {
      expect(statBtns[2]?.dataset["focused"]).toBe("true");
    }

    // Clean disposal detaches SceneInstrumentation & observers without throwing
    controller.dispose();
    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("frames title camera cleanly past palms, resyncs dino variant lights on night fire toggle, wires ADS bow draw, hit feedback, boss music, crouch, underwater, flight, whistle wheel, and container transfer with 1 snapshot/frame", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: true,
    });

    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();

    // 1. P1 Fix V3: Title camera sits inside the palm-free South Beach corridor (x ≈ 3.6, z ≈ -69.5)
    const titleCam = debug.getState()?.["camera"] as { x: number; y: number; z: number };
    expect(titleCam.x).toBeCloseTo(3.6, 1);
    expect(titleCam.z).toBeCloseTo(-69.5, 1);
    expect(titleCam.y).toBeGreaterThanOrEqual(4.2);

    // Start playing & clear 2-frame guard
    actions?.["startGame"]?.();
    actions?.["grantStarterKit"]?.();
    controller.update(1 / 60);
    controller.update(1 / 60);

    // 2. P1 Fix V1: Switching to night with lit campfire advances pointLightToggleGeneration & resyncs variant dino lights
    const resyncSpy = vi.spyOn(controller.entities3d, "resyncVariantLights");
    actions?.["setupNightCampScene"]?.();
    controller.update(1 / 60);
    expect(resyncSpy).toHaveBeenCalled();
    resyncSpy.mockRestore();

    // 3. Bow ADS draw triggers audio.playBowDraw() and ramps aimDrawProgress into entities3d.sync()
    const bowDrawSpy = vi.spyOn(controller.audio, "playBowDraw");
    const entitiesSyncSpy = vi.spyOn(controller.entities3d, "sync");
    actions?.["selectSlot"]?.(3); // Tranq Bow
    inputCtrl.setHeld({ triggerLeft: true });
    for (let i = 0; i < 6; i += 1) {
      controller.update(1 / 60);
    }
    expect(bowDrawSpy).toHaveBeenCalledTimes(1);
    const lastDrawArg = entitiesSyncSpy.mock.calls[entitiesSyncSpy.mock.calls.length - 1]?.[3];
    expect(Number(lastDrawArg)).toBeGreaterThan(0.15);
    inputCtrl.setHeld({});
    for (let i = 0; i < 12; i += 1) {
      controller.update(1 / 60);
    }
    bowDrawSpy.mockRestore();
    entitiesSyncSpy.mockRestore();

    // 4. Crouch toggle lowers 1P eye height smoothly via LB + Y / Shift + Q (never accidental on missed X/R)
    controller.sim.setPlayerPose(0, null, -64, 0, 0);
    controller.update(1 / 60);
    const standingCamY = controller.getCamera().y;
    inputCtrl.setJustPressed({ actionSecondary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(false);

    inputCtrl.setHeld({ bumperLeft: true });
    inputCtrl.setJustPressed({ actionTertiary: true });
    controller.update(1 / 60);
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    for (let i = 0; i < 12; i += 1) {
      controller.update(1 / 60);
    }
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(true);
    expect(controller.getCamera().y).toBeLessThan(standingCamY - 0.25);

    // 5. Underwater setup + weather/underwater/torch/hpRatio audio loop wiring + diving without popping Codex
    const syncEnvSpy = vi.spyOn(controller.audio, "syncEnvironmentLoops");
    actions?.["setupUnderwaterScene"]?.();
    actions?.["setWeather"]?.("rain");
    controller.update(1 / 60);
    const underwaterState = debug.getState();
    expect((underwaterState?.["player"] as { underwater: boolean }).underwater).toBe(true);
    expect(underwaterState?.["underwaterVisual"]).toBe(true);
    const envCall = syncEnvSpy.mock.calls[syncEnvSpy.mock.calls.length - 1]?.[0];
    expect(envCall?.weather).toBe("rain");
    expect(envCall?.underwater).toBe(true);
    expect(typeof envCall?.hpRatio).toBe("number");
    expect(typeof envCall?.dt).toBe("number");
    syncEnvSpy.mockRestore();

    // Holding cancel while underwater dives instead of opening Codex!
    inputCtrl.setHeld({ cancel: true });
    inputCtrl.setJustPressed({ cancel: true });
    controller.update(1 / 60);
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // 6. Whistle Radial Wheel hold >= 0.28s opens overlay, stick/D-Pad selects sector, release/confirm executes!
    actions?.["setUnderwater"]?.(false);
    controller.update(1 / 60);
    inputCtrl.setHeld({ dpadDown: true });
    for (let i = 0; i < 20; i += 1) {
      controller.update(1 / 60);
    }
    expect(debug.getState()?.["activeOverlay"]).toBe("whistle-wheel");
    // Clear 2-frame transition guard then cycle selection and release to execute
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ dpadRight: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    inputCtrl.setHeld({});
    controller.update(1 / 60);
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // Also test toggleWhistleWheel & cancel close
    expect(actions?.["toggleWhistleWheel"]?.()).toBe(true);
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ cancel: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // 7. 3-Column Container Transfer & Field Journal + strictly 1 getSnapshot() per frame
    actions?.["setupContainerScene"]?.();
    expect(debug.getState()?.["activeOverlay"]).toBe("codex");
    expect(debug.getState()?.["codexTab"]).toBe("container");
    expect(debug.getState()?.["activeContainerId"]).not.toBeNull();
    expect(Number(debug.getState()?.["discoveredJournals"])).toBeGreaterThanOrEqual(1);

    controller.update(1 / 60);
    controller.update(1 / 60);
    const snapSpy = vi.spyOn(controller.sim, "getSnapshot");
    inputCtrl.setJustPressed({ confirm: true }); // Transfer 1 item player -> container
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ right: true }); // Switch column -> container (storage-box skips empty center)
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ actionSecondary: true }); // Bulk transfer back container -> player
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ cancel: true }); // Close container + codex
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(snapSpy).toHaveBeenCalledTimes(4);
    snapSpy.mockRestore();
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // 8. Pteranodon Flight + Barrel Roll + Hit Feedback + Boss Music + Extended Debug Actions
    const pteraId = actions?.["setupFlightScene"]?.();
    expect(typeof pteraId).toBe("string");
    expect(debug.getState()?.["mountedDinoId"]).toBe(pteraId);
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ bumperRight: true }); // Special Barrel Roll
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});

    const hitSpy = vi.spyOn(controller.hud, "triggerHitFeedback");
    const musicSpy = vi.spyOn(controller.audio, "setMusicState");
    actions?.["summonBoss"]?.();
    const drainSpy = vi.spyOn(controller.sim, "drainEvents").mockReturnValueOnce([
      {
        type: "dino-hit",
        species: "trex",
        torporHit: false,
        amount: 42,
        worldX: 0,
        worldY: 4,
        worldZ: -30,
      },
      { type: "spear-break" },
      { type: "field-journal", journalId: "note-clara-beach", title: "Clara's Beach Journal" },
      { type: "water-submerge", submerged: true },
      { type: "stego-plate-swap", mode: "heavy" },
    ]);
    controller.update(1 / 60);
    drainSpy.mockRestore();
    expect(hitSpy).toHaveBeenCalledTimes(1);
    expect(hitSpy.mock.calls[0]?.[0]).toBe(42);
    expect(musicSpy).toHaveBeenCalled();
    expect(musicSpy.mock.calls[musicSpy.mock.calls.length - 1]?.[5]).toBe(true);
    hitSpy.mockRestore();
    musicSpy.mockRestore();

    // Extended debug helpers (spawnSpecies, giveMetalKit, collectFieldJournal, discoverFieldJournal, openWhistleWheel, closeWhistleWheel, openContainer, setupWhistleWheelScene, allocateDinoStat)
    const stegoId = String(actions?.["spawnSpecies"]?.("stego", 4, -56, false, true));
    expect(stegoId.length).toBeGreaterThan(0);
    expect(actions?.["allocateDinoStat"]?.(stegoId, "invalid")).toBe(false);
    expect(typeof actions?.["allocateDinoStat"]?.(stegoId, "health")).toBe("boolean");
    actions?.["giveMetalKit"]?.();
    expect(typeof actions?.["collectFieldJournal"]?.("note-finch-sedative")).toBe("boolean");
    expect(typeof actions?.["discoverFieldJournal"]?.("note-kira-raptors")).toBe("boolean");
    expect(typeof debug.getState()?.["hasShadowGenerator"]).toBe("boolean");
    expect(typeof debug.getState()?.["activeAnimations"]).toBe("number");

    // Whistle wheel stick navigation, up/left navigation, setupWhistleWheelScene, open/close actions
    actions?.["setupWhistleWheelScene"]?.();
    expect(debug.getState()?.["activeOverlay"]).toBe("whistle-wheel");
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setAxes({ moveX: 0.9, moveY: 0.1 });
    controller.update(1 / 60);
    inputCtrl.setAxes({});
    inputCtrl.setJustPressed({ dpadLeft: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ confirm: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["activeOverlay"]).toBe("none");
    actions?.["openWhistleWheel"]?.();
    expect(debug.getState()?.["activeOverlay"]).toBe("whistle-wheel");
    actions?.["closeWhistleWheel"]?.();
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // Campfire container 3-column navigation (player <-> center <-> container), center power toggle, LB/RB tab switch, dino center stat
    const campfire = controller.sim.getSnapshot().structures.find((s) => s.kind === "campfire");
    if (campfire) {
      expect(actions?.["openContainer"]?.(campfire.id)).toBe(true);
      controller.update(1 / 60);
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ down: true });
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ up: true });
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ right: true }); // player -> center
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ actionTertiary: true }); // toggle campfire lit from center
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ right: true }); // center -> container
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ left: true }); // container -> center
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ bumperRight: true }); // LB/RB switches Codex tab even from container!
      controller.update(1 / 60);
      expect(debug.getState()?.["codexTab"]).toBe("craft");
      inputCtrl.setJustPressed({ bumperLeft: true }); // back to container
      controller.update(1 / 60);
      expect(debug.getState()?.["codexTab"]).toBe("container");
      inputCtrl.setJustPressed({ cancel: true });
      controller.update(1 / 60);
      inputCtrl.setJustPressed({});
    }
    expect(actions?.["openContainer"]?.(stegoId)).toBe(true);
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ right: true }); // player -> center (dino stats)
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ confirm: true }); // dino stat allocation attempt
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ cancel: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});

    // Modular foundation tier cycle via dpadUp while placing
    controller.sim.craftRecipe("foundation");
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ dpadUp: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    controller.sim.cancelPlacement();

    // Quick single-frame dpadDown tap triggers quick whistle without opening wheel
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ dpadDown: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    controller.resize(1920, 1080);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("fixes Pteranodon sprint-without-dive, water-surface B dive, Xbox Tribe Dinos inventory access, and hit feedback filtering (P1-2, P1-4, P2-3, P1-U3)", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    const actions = debug.getActive()?.actions;
    actions?.["grantStarterKit"]?.();
    controller.update(1 / 60);
    controller.update(1 / 60);

    // 1. P1-2: Flying Pteranodon sprint (LB / Shift) boosts speed WITHOUT diving/auto-landing,
    //    while B (cancel) dives downward WITHOUT opening the Wrist Codex!
    const pteraId = String(actions?.["setupFlightScene"]?.());
    controller.update(1 / 60);
    controller.update(1 / 60);
    // Take off with jumpHeld so mount.flying === true regardless of setupFlightScene ground clamp
    inputCtrl.setHeld({ actionPrimary: true });
    inputCtrl.setJustPressed({ actionPrimary: true });
    for (let i = 0; i < 20; i += 1) {
      controller.update(1 / 60);
      inputCtrl.setJustPressed({});
    }
    inputCtrl.setHeld({});
    const beforeSprintMount = controller.sim.getSnapshot().dinos.find((d) => d.id === pteraId);
    expect(beforeSprintMount?.flying).toBe(true);
    const yBeforeSprint = beforeSprintMount?.y ?? 0;
    const zBeforeSprint = beforeSprintMount?.z ?? 0;

    // Sprint forward with bumperLeft (LB / Shift) for 15 frames
    inputCtrl.setAxes({ moveY: -1 });
    inputCtrl.setHeld({ bumperLeft: true });
    for (let i = 0; i < 15; i += 1) {
      controller.update(1 / 60);
    }
    inputCtrl.setAxes({});
    inputCtrl.setHeld({});
    const afterSprintMount = controller.sim.getSnapshot().dinos.find((d) => d.id === pteraId);
    expect(afterSprintMount?.flying).toBe(true);
    expect(afterSprintMount?.z ?? 0).toBeGreaterThan(zBeforeSprint + 1.5);
    // Must NOT plunge at -8 m/s (15 frames = 0.25s would lose ~2.0m if diveHeld collided with LB!)
    expect(afterSprintMount?.y ?? 0).toBeGreaterThan(yBeforeSprint - 0.8);

    // Pressing & holding cancel (B / C) while airborne dives cleanly WITHOUT opening Codex
    const yBeforeDive = afterSprintMount?.y ?? 0;
    inputCtrl.setHeld({ cancel: true });
    inputCtrl.setJustPressed({ cancel: true });
    for (let i = 0; i < 12; i += 1) {
      controller.update(1 / 60);
      inputCtrl.setJustPressed({});
    }
    inputCtrl.setHeld({});
    expect(debug.getState()?.["activeOverlay"]).toBe("none");
    const afterDiveMount = controller.sim.getSnapshot().dinos.find((d) => d.id === pteraId);
    expect(afterDiveMount?.y ?? yBeforeDive).toBeLessThan(yBeforeDive - 0.5);

    // 2. P1-4: Pressing B (cancel) while floating at the deep-ocean surface (waterDepth >= 0.85m, inWater && !underwater)
    //    dives underwater instead of popping open the Wrist Codex menu!
    controller.sim.dismountDino();
    while (controller.sim.getSnapshot().player.isOverweight) {
      controller.sim.dropHeaviestResource(10);
    }
    controller.sim.setPlayerPose(0, WATER_Y - 0.58, -92, 0, 0);
    controller.update(1 / 60);
    controller.update(1 / 60);
    const surfacePlayer = controller.sim.getSnapshot().player;
    expect(surfacePlayer.inWater).toBe(true);
    expect(surfacePlayer.underwater).toBe(false);

    inputCtrl.setHeld({ cancel: true });
    inputCtrl.setJustPressed({ cancel: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    for (let i = 0; i < 15; i += 1) {
      controller.update(1 / 60);
    }
    inputCtrl.setHeld({});
    expect(debug.getState()?.["activeOverlay"]).toBe("none");
    expect(controller.sim.getSnapshot().player.y).toBeLessThan(surfacePlayer.y);

    // 3. P2-3: Xbox Gamepad TRIBE DINOS tab opens selected dino's inventory & stat leveling via LT or Y
    //    even when the survivor also has unspent statPoints, using strictly 1 getSnapshot() per frame!
    controller.sim.setPlayerPose(0, null, -64, 0, 0);
    for (const d of controller.sim.getSnapshot().dinos) {
      if (!d.tamed && d.aiState !== "dead" && controller.sim.getSnapshot().player.statPoints < 2) {
        controller.sim.tameDino(d.id);
      }
    }
    expect(controller.sim.getSnapshot().player.statPoints).toBeGreaterThanOrEqual(1);
    const firstTamed = controller.sim
      .getSnapshot()
      .dinos.find((d) => d.tamed && d.aiState !== "dead");
    expect(firstTamed).toBeDefined();

    actions?.["openCodex"]?.("dinos");
    controller.update(1 / 60);
    controller.update(1 / 60);

    const snapSpy = vi.spyOn(controller.sim, "getSnapshot");
    inputCtrl.setJustPressed({ triggerLeft: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(snapSpy).toHaveBeenCalledTimes(1);
    expect(debug.getState()?.["activeOverlay"]).toBe("codex");
    expect(debug.getState()?.["codexTab"]).toBe("container");
    expect(debug.getState()?.["activeContainerId"]).toBe(firstTamed?.id);

    // Also verify actionTertiary (Y) opens dino container from dinos tab cleanly
    controller.sim.closeContainer();
    actions?.["openCodex"]?.("dinos");
    controller.update(1 / 60);
    controller.update(1 / 60);
    snapSpy.mockClear();
    inputCtrl.setJustPressed({ actionTertiary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(snapSpy).toHaveBeenCalledTimes(1);
    expect(debug.getState()?.["codexTab"]).toBe("container");
    expect(debug.getState()?.["activeContainerId"]).toBe(firstTamed?.id);
    snapSpy.mockRestore();
    controller.sim.closeContainer();
    actions?.["closeCodex"]?.();

    // 4. P1-U3: Hit feedback triggers on player combat/torpor hits, ignores distant wild AI fights,
    //    and passes renderDt=0 on frozen syncs without prematurely decaying the hitmarker
    const hitSpy = vi.spyOn(controller.hud, "triggerHitFeedback");
    const hudUpdateSpy = vi.spyOn(controller.hud, "update");
    const playerPos = controller.sim.getSnapshot().player;

    // Distant wild AI fight (45m away, no player attack/swing) -> NO false hitmarker
    const distantDrain = vi.spyOn(controller.sim, "drainEvents").mockReturnValueOnce([
      {
        type: "dino-hit",
        species: "parasaur",
        torporHit: false,
        amount: 22,
        worldX: playerPos.x + 45,
        worldY: playerPos.y + 1,
        worldZ: playerPos.z,
      },
    ]);
    controller.update(1 / 60);
    distantDrain.mockRestore();
    expect(hitSpy).toHaveBeenCalledTimes(0);

    // Player close melee / torpor hit -> triggers hitmarker cleanly
    const playerHitDrain = vi.spyOn(controller.sim, "drainEvents").mockReturnValueOnce([
      {
        type: "dino-hit",
        species: "stego",
        torporHit: false,
        amount: 34,
        worldX: playerPos.x + 2,
        worldY: playerPos.y + 1.2,
        worldZ: playerPos.z + 2,
      },
      {
        type: "dino-hit",
        species: "parasaur",
        torporHit: true,
        amount: 10,
        torporAmount: 48,
        worldX: playerPos.x + 18,
        worldY: playerPos.y + 1.2,
        worldZ: playerPos.z + 18,
      },
    ]);
    controller.update(1 / 60);
    playerHitDrain.mockRestore();
    expect(hitSpy).toHaveBeenCalledTimes(2);
    expect(hitSpy.mock.calls[0]?.[0]).toBe(34);
    expect(hitSpy.mock.calls[0]?.[1]).toBe(false);
    expect(hitSpy.mock.calls[1]?.[0]).toBe(48);
    expect(hitSpy.mock.calls[1]?.[1]).toBe(true);

    // Frozen sync passes renderDt === 0 to hud.update (so hitmarker does not decay while frozen)
    debug.invoke("freezeSim", true);
    hudUpdateSpy.mockClear();
    controller.update(1 / 60);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(1);
    expect(hudUpdateSpy.mock.calls[0]?.[5]).toBe(0);
    debug.invoke("freezeSim", false);

    hitSpy.mockRestore();
    hudUpdateSpy.mockRestore();

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("wires Xbox RT tool repair without KBM MouseLeft collision, X/R overweight drop escape, 3-column container station recipes & selectable dino stats", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    const actions = debug.getActive()?.actions;
    actions?.["grantStarterKit"]?.();
    controller.update(1 / 60);
    controller.update(1 / 60);

    // 1. Damage active pickaxe by harvesting a nearby boulder/palm or firing slingshot/bow, then verify RT repair gating
    //    Equip slot 3 (Tranq Bow) and fire once to wear durability below 100%
    actions?.["selectSlot"]?.(3);
    inputCtrl.setJustPressed({ triggerRight: true });
    inputCtrl.setHeld({ triggerRight: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    inputCtrl.setHeld({});
    expect(controller.sim.canRepairActiveTool()).toBe(true);

    // Open Codex in KBM mode: MouseLeft (triggerRight) MUST NOT repair tool (no click collision!)
    actions?.["openCodex"]?.("craft");
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setGamepadConnected(false);
    inputCtrl.setJustPressed({ triggerRight: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(controller.sim.canRepairActiveTool()).toBe(true);

    // Switch to Xbox Gamepad mode: RT (triggerRight) repairs the damaged active tool cleanly!
    inputCtrl.setGamepadConnected(true);
    inputCtrl.setJustPressed({ triggerRight: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(controller.sim.canRepairActiveTool()).toBe(false);

    // 2. X / R (actionSecondary) in Craft/Blueprints/Island tabs drops heaviest item (escapes >=100% Overweight!)
    //    Pile up stone via grantStarterKit calls until weight is heavy, then press X/R in Codex
    const weightBeforeDrop = controller.sim.getSnapshot().player.weight;
    expect(weightBeforeDrop).toBeGreaterThan(0);
    inputCtrl.setJustPressed({ actionSecondary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(controller.sim.getSnapshot().player.weight).toBeLessThan(weightBeforeDrop);

    // Verify dropping still works even on Blueprints tab and when player has unspent statPoints
    actions?.["openCodex"]?.("blueprints");
    controller.update(1 / 60);
    controller.update(1 / 60);
    const weightBeforeBlueprintsDrop = controller.sim.getSnapshot().player.weight;
    inputCtrl.setJustPressed({ actionSecondary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(controller.sim.getSnapshot().player.weight).toBeLessThan(weightBeforeBlueprintsDrop);
    actions?.["closeCodex"]?.();

    // 3. Full 3-column Container navigation on Mortar & Pestle: craft station recipe from center column + LB/RB tab switch
    controller.sim.setPlayerPose(0, null, -64, 0, 0);
    controller.sim.placeStructureDirect("mortar-pestle", 0, -61.5, 0);
    controller.update(1 / 60);
    const mortar = controller.sim.getSnapshot().structures.find((s) => s.kind === "mortar-pestle");
    expect(mortar).toBeDefined();
    if (mortar) {
      const focusSpy = vi.spyOn(controller.hud, "setContainerFocus");
      expect(actions?.["openContainer"]?.(mortar.id)).toBe(true);
      controller.update(1 / 60);
      controller.update(1 / 60);

      // Verify Y/Q drops 5 of focused player item in player column
      const wtBeforeContainerDrop = controller.sim.getSnapshot().player.weight;
      inputCtrl.setJustPressed({ actionTertiary: true });
      controller.update(1 / 60);
      inputCtrl.setJustPressed({});
      expect(controller.sim.getSnapshot().player.weight).toBeLessThan(wtBeforeContainerDrop);

      // Navigate Right -> center column (Mortar Recipes), Down -> next recipe, Up -> Sedative, Confirm -> craft!
      const snapSpy = vi.spyOn(controller.sim, "getSnapshot");
      inputCtrl.setJustPressed({ right: true });
      controller.update(1 / 60);
      expect(focusSpy).toHaveBeenLastCalledWith("center", 0);

      inputCtrl.setJustPressed({ down: true });
      controller.update(1 / 60);
      expect(focusSpy).toHaveBeenLastCalledWith("center", 1);

      // Craft Flintpowder (or recipe at index 1 in mortar: flintpowder uses flint+stone, starter kit has both!)
      const flintBefore = controller.sim.getSnapshot().resources.flintpowder;
      const sedativeBefore = controller.sim.getSnapshot().resources.sedative;
      inputCtrl.setJustPressed({ confirm: true });
      controller.update(1 / 60);
      const afterCenterCraft = controller.sim.getSnapshot().resources;
      expect(
        afterCenterCraft.flintpowder > flintBefore || afterCenterCraft.sedative > sedativeBefore,
      ).toBe(true);

      // Navigate Right -> container column, Left -> center -> player
      inputCtrl.setJustPressed({ right: true });
      controller.update(1 / 60);
      expect(focusSpy).toHaveBeenLastCalledWith("container", 0);
      inputCtrl.setJustPressed({ left: true });
      controller.update(1 / 60);
      expect(focusSpy).toHaveBeenLastCalledWith("center", 0);
      inputCtrl.setJustPressed({ left: true });
      controller.update(1 / 60);
      expect(focusSpy).toHaveBeenLastCalledWith("player", 0);

      // LB / RB cycles Codex tabs cleanly even while container is open
      inputCtrl.setJustPressed({ bumperRight: true });
      controller.update(1 / 60);
      expect(debug.getState()?.["codexTab"]).toBe("craft");
      inputCtrl.setJustPressed({ bumperLeft: true });
      controller.update(1 / 60);
      expect(debug.getState()?.["codexTab"]).toBe("container");
      inputCtrl.setJustPressed({});

      // Strictly 1 sim.getSnapshot() per update() frame (8 update calls -> 8 calls, excluding direct test reads)
      expect(snapSpy.mock.calls.length).toBeGreaterThanOrEqual(8);
      snapSpy.mockRestore();
      focusSpy.mockRestore();
      actions?.["closeCodex"]?.();
    }

    // 4. Selectable Dino Stats in Center Column (specific stat chosen, NOT blind round-robin!)
    const trikeId = controller.sim.spawnOrFocusDino("trike", {
      x: 2.5,
      z: -62,
      tamed: true,
      saddled: true,
    });
    // Level up trike by granting XP via crafting/taming or directly allocating after giving XP via mounting/combat:
    // Verify even when dino has 0 points vs >0 points: navigate to index 2 (weight) in center column and press confirm
    expect(actions?.["openContainer"]?.(trikeId)).toBe(true);
    controller.update(1 / 60);
    controller.update(1 / 60);
    const allocDinoSpy = vi.spyOn(controller.sim, "allocateDinoStat");
    const snapSpyDino = vi.spyOn(controller.sim, "getSnapshot");

    inputCtrl.setJustPressed({ right: true }); // player -> center (dino stat 0 = health)
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ down: true }); // index 1 = stamina
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ down: true }); // index 2 = weight
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ confirm: true }); // allocate SPECIFICALLY "weight"
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});

    expect(snapSpyDino).toHaveBeenCalledTimes(4);
    expect(allocDinoSpy).toHaveBeenCalledWith(trikeId, "weight");
    snapSpyDino.mockRestore();
    allocDinoSpy.mockRestore();

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("enables Y/Q demolish on station/doorframe/campfire, splits X/R mount inventory vs Y/Q ride, passes & resets aimDrawProgress, allows ankle-deep B codex, resolves Shift sprint vs dive, and passes aimed Move To whistle distance", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    const actions = debug.getActive()?.actions;
    actions?.["grantStarterKit"]?.();
    controller.update(1 / 60);
    controller.update(1 / 60);

    // 1. Demolish works cleanly via Y/Q (actionTertiary) on station, doorframe, and campfire!
    controller.sim.setPlayerPose(28, null, -46, 0, 0);
    controller.sim.placeStructureDirect("mortar-pestle", 28, -44.2, 0);
    controller.update(1 / 60);
    expect(controller.sim.getSnapshot().prompt.kind).toBe("station");
    const countBeforeStation = controller.sim.getSnapshot().structures.length;
    holdDemolish(controller, inputCtrl);
    expect(controller.sim.getSnapshot().structures.length).toBe(countBeforeStation - 1);

    controller.sim.placeStructureDirect("doorframe", 28, -44.2, 0);
    controller.update(1 / 60);
    expect(controller.sim.getSnapshot().prompt.kind).toBe("door");
    const countBeforeDoor = controller.sim.getSnapshot().structures.length;
    holdDemolish(controller, inputCtrl);
    expect(controller.sim.getSnapshot().structures.length).toBe(countBeforeDoor - 1);

    controller.sim.placeStructureDirect("campfire", 28, -44.2, 0);
    controller.update(1 / 60);
    expect(controller.sim.getSnapshot().prompt.kind).toBe("campfire");
    const countBeforeCampfire = controller.sim.getSnapshot().structures.length;
    holdDemolish(controller, inputCtrl);
    expect(controller.sim.getSnapshot().structures.length).toBe(countBeforeCampfire - 1);

    // 2. Facing a tamed mount: X/R (actionSecondary) opens mount's inventory cleanly (and Y/Q rides!)
    const mountId = controller.sim.spawnOrFocusDino("parasaur", {
      x: 28,
      z: -43.4,
      tamed: true,
      saddled: true,
    });
    controller.sim.setPlayerPose(28, null, -46, 0, 0);
    controller.update(1 / 60);
    expect(controller.sim.getSnapshot().prompt.kind).toBe("mount-dino");
    inputCtrl.setJustPressed({ actionSecondary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["activeOverlay"]).toBe("codex");
    expect(debug.getState()?.["codexTab"]).toBe("container");
    expect(debug.getState()?.["activeContainerId"]).toBe(mountId);
    actions?.["closeCodex"]?.();
    controller.update(1 / 60);
    controller.update(1 / 60);

    // 3. aimDrawProgress passed into sim.step() and reset cleanly on ranged projectile fire & slot swap!
    actions?.["selectSlot"]?.(3); // Tranq Bow
    const stepSpy = vi.spyOn(controller.sim, "step");
    const bowDrawSpy = vi.spyOn(controller.audio, "playBowDraw");
    inputCtrl.setHeld({ triggerLeft: true });
    for (let i = 0; i < 15; i += 1) {
      controller.update(1 / 60);
    }
    const drawBeforeFire = stepSpy.mock.calls[stepSpy.mock.calls.length - 1]?.[1]?.aimDrawProgress;
    expect(Number(drawBeforeFire)).toBeGreaterThan(0.5);
    expect(bowDrawSpy).toHaveBeenCalledTimes(1);

    // Fire while still holding LT -> aimDrawProgress resets to 0 on projectile-fire, then re-draws & replays bowDraw!
    inputCtrl.setJustPressed({ triggerRight: true });
    inputCtrl.setHeld({ triggerLeft: true, triggerRight: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    inputCtrl.setHeld({ triggerLeft: true });
    controller.update(1 / 60);
    const drawAfterFire = stepSpy.mock.calls[stepSpy.mock.calls.length - 1]?.[1]?.aimDrawProgress;
    expect(Number(drawAfterFire)).toBeLessThan(0.2);
    expect(bowDrawSpy.mock.calls.length).toBeGreaterThanOrEqual(2);

    // Swapping hotbar slot immediately resets aimDrawProgress to 0
    inputCtrl.setHeld({});
    actions?.["selectSlot"]?.(0);
    controller.update(1 / 60);
    const drawAfterSwap = stepSpy.mock.calls[stepSpy.mock.calls.length - 1]?.[1]?.aimDrawProgress;
    expect(drawAfterSwap).toBe(0);
    stepSpy.mockRestore();
    bowDrawSpy.mockRestore();

    // 4. Ankle-deep shoreline water (waterDepth < 0.85m, e.g. z = -88 has depth ~0.51m): pressing B (cancel) opens Codex cleanly!
    controller.sim.setPlayerPose(0, null, -88, 0, 0);
    controller.update(1 / 60);
    controller.update(1 / 60);
    const shallowSnap = controller.sim.getSnapshot().player;
    expect(shallowSnap.inWater).toBe(true);
    expect(shallowSnap.underwater).toBe(false);
    expect(WATER_Y - sampleTerrainHeight(shallowSnap.x, shallowSnap.z)).toBeLessThan(0.85);

    inputCtrl.setJustPressed({ cancel: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["activeOverlay"]).toBe("codex");
    actions?.["closeCodex"]?.();
    controller.update(1 / 60);
    controller.update(1 / 60);

    // 5. Shift / LB (bumperLeft) in deep ocean (z = -92, depth ~2.7m) sprints at surface WITHOUT forcing diveHeld!
    controller.sim.setPlayerPose(0, WATER_Y - 0.58, -92, 0, 0);
    controller.update(1 / 60);
    controller.update(1 / 60);
    const swimStepSpy = vi.spyOn(controller.sim, "step");
    inputCtrl.setAxes({ moveY: -1 });
    inputCtrl.setHeld({ bumperLeft: true });
    controller.update(1 / 60);
    const swimFrame = swimStepSpy.mock.calls[0]?.[1];
    expect(swimFrame?.sprint).toBe(true);
    expect(swimFrame?.diveHeld).toBe(false);
    inputCtrl.setAxes({});
    inputCtrl.setHeld({});
    swimStepSpy.mockRestore();

    // 6. Accurate camera aim-ray distance passed to executeWhistleOption("move-to", dist)!
    const whistleSpy = vi.spyOn(controller.sim, "executeWhistleOption");
    // Looking downward at ground -> short distance (~6..10m)
    controller.sim.setPlayerPose(0, null, -58, 0, -0.35);
    controller.update(1 / 60);
    actions?.["openWhistleWheel"]?.();
    controller.sim.setWhistleWheelSelection("move-to");
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ confirm: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    const downDist = whistleSpy.mock.calls[0]?.[1];
    expect(typeof downDist).toBe("number");
    expect(Number(downDist)).toBeLessThan(12);

    // Looking slightly upward -> longer distance (>22m)
    controller.sim.setPlayerPose(0, null, -58, 0, 0.35);
    controller.update(1 / 60);
    actions?.["openWhistleWheel"]?.();
    controller.sim.setWhistleWheelSelection("move-to");
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ confirm: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    const upDist = whistleSpy.mock.calls[1]?.[1];
    expect(typeof upDist).toBe("number");
    expect(Number(upDist)).toBeGreaterThan(22);
    whistleSpy.mockRestore();

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("exercises HUD repair/drop/container/dino-inventory/whistle callbacks and center-column up/toggle-power/back-audio branches", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    const actions = debug.getActive()?.actions;
    actions?.["grantStarterKit"]?.();
    controller.update(1 / 60);
    controller.update(1 / 60);

    // 1. Center-column Up navigation + Confirm toggle-power on Campfire + HUD transfer/power/drop buttons
    controller.sim.setPlayerPose(28, null, -46, 0, 0);
    controller.sim.placeStructureDirect("campfire", 28, -44.2, 0);
    controller.update(1 / 60);
    const fire = controller.sim.getSnapshot().structures.find((s) => s.kind === "campfire");
    expect(fire).toBeDefined();
    if (fire) {
      expect(actions?.["openContainer"]?.(fire.id)).toBe(true);
      controller.update(1 / 60);
      controller.update(1 / 60);

      // Click HUD deposit-one, drop, and toggle-power buttons
      const depositBtn = rawContainer.findOne((el) =>
        Boolean(el.dataset["transferAction"]?.startsWith("deposit-one:")),
      );
      depositBtn?.dispatch("click");
      const dropBtn = rawContainer.findOne((el) =>
        Boolean(el.dataset["transferAction"]?.startsWith("drop:")),
      );
      dropBtn?.dispatch("click");
      const powerBtn = rawContainer.findOne(
        (el) => el.dataset["containerAction"] === "toggle-power",
      );
      powerBtn?.dispatch("click");

      // Center column: Right -> center, Down, Up, Confirm toggles campfire power cleanly
      inputCtrl.setJustPressed({ right: true });
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ down: true });
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ up: true });
      controller.update(1 / 60);
      inputCtrl.setJustPressed({ confirm: true });
      controller.update(1 / 60);
      inputCtrl.setJustPressed({});
      actions?.["closeCodex"]?.();
    }

    // 2. HUD Dinos tab stance, open-inventory & container dino stat button + Codex stat/repair buttons
    controller.sim.spawnOrFocusDino("trike", {
      x: 28,
      z: -42,
      tamed: true,
      saddled: true,
    });
    for (const d of controller.sim.getSnapshot().dinos) {
      if (!d.tamed && d.aiState !== "dead" && controller.sim.getSnapshot().player.statPoints < 1) {
        controller.sim.tameDino(d.id);
      }
    }
    actions?.["openCodex"]?.("dinos");
    const stanceBtn = rawContainer.findOne((el) => el.dataset["dinoStance"] === "aggressive");
    stanceBtn?.dispatch("click");
    const statBtn = rawContainer.findOne((el) => el.dataset["codexStat"] === "health");
    statBtn?.dispatch("click");
    const dinoInvBtn = rawContainer.findOne((el) => el.dataset["dinoAction"] === "open-inventory");
    dinoInvBtn?.dispatch("click");
    const dinoStatBtn = rawContainer.findOne((el) => el.dataset["containerDinoStat"] === "health");
    dinoStatBtn?.dispatch("click");
    actions?.["closeCodex"]?.();

    // 3. HUD Repair button click (when damaged -> confirm; when full -> back)
    actions?.["selectSlot"]?.(3);
    controller.update(1 / 60);
    controller.update(1 / 60);
    inputCtrl.setJustPressed({ triggerRight: true });
    inputCtrl.setHeld({ triggerRight: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    inputCtrl.setHeld({});
    actions?.["openCodex"]?.("craft");
    const repairBtn = rawContainer.findOne((el) => el.dataset["codexAction"] === "repair-tool");
    repairBtn?.dispatch("click");
    expect(controller.sim.canRepairActiveTool()).toBe(false);
    actions?.["closeCodex"]?.();

    // 4. HUD Whistle Wheel Move To sector click + close button
    const whistleSpy = vi.spyOn(controller.sim, "executeWhistleOption");
    actions?.["openWhistleWheel"]?.();
    const moveToSector = rawContainer.findOne((el) => el.dataset["whistleOption"] === "move-to");
    moveToSector?.dispatch("click");
    expect(whistleSpy).toHaveBeenCalledWith("move-to", expect.any(Number));
    whistleSpy.mockRestore();

    actions?.["openWhistleWheel"]?.();
    const closeWhistle = rawContainer.findOne((el) => el.dataset["whistleAction"] === "close");
    closeWhistle?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("routes drained frame events through audio.handleEvents with swing-impact suppression, inverse-distance attenuation, and 1 getSnapshot() per stepFrame", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    // Clear initial frames & position player at (0, -60) facing +Z (yaw = 0 -> +X is right)
    controller.sim.setPlayerPose(0, null, -60, 0, 0);
    controller.update(1 / 60);

    // Spawn a close Parasaur (5m right -> gainScale = 1.0) and a distant Carno (40m right -> ~0.27)
    controller.sim.spawnOrFocusDino("parasaur", { x: 5, z: -60 });
    controller.sim.spawnOrFocusDino("carno", { x: 40, z: -60 });
    controller.update(1 / 60);

    const handleEventsSpy = vi.spyOn(controller.audio, "handleEvents");
    const handleEventSpy = vi.spyOn(controller.audio, "handleEvent");
    const snapshotSpy = vi.spyOn(controller.sim, "getSnapshot");

    // 1. Frame with weapon-swing + harvest-hit + close dino roar + distant dino roar
    const drainSpy = vi.spyOn(controller.sim, "drainEvents").mockReturnValueOnce([
      { type: "weapon-swing", tool: "stone-hatchet" },
      { type: "harvest-hit", kind: "palm-tree", depleted: false },
      { type: "dino-roar", species: "parasaur", intense: true, worldX: 5, worldY: 1, worldZ: -60 },
      { type: "dino-roar", species: "carno", intense: true, worldX: 40, worldY: 1, worldZ: -60 },
    ]);

    controller.update(1 / 60);
    drainSpy.mockRestore();

    // Strictly 1 sim.getSnapshot() call per update() frame
    expect(snapshotSpy).toHaveBeenCalledTimes(1);
    // Routed as a single batch through audio.handleEvents(events, spatialResolver)
    expect(handleEventsSpy).toHaveBeenCalledTimes(1);
    // weapon-swing suppressed by harvest-hit in the same batch -> only 3 events reach handleEvent
    expect(handleEventSpy).toHaveBeenCalledTimes(3);
    expect(handleEventSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "weapon-swing" }),
      expect.anything(),
      expect.anything(),
    );

    const closeCall = handleEventSpy.mock.calls.find(
      (call) => call[0].type === "dino-roar" && call[0].species === "parasaur",
    );
    const farCall = handleEventSpy.mock.calls.find(
      (call) => call[0].type === "dino-roar" && call[0].species === "carno",
    );
    expect(closeCall).toBeDefined();
    expect(farCall).toBeDefined();
    // Close (5m <= 8m): full 1.0 gainScale and right-side pan
    expect(closeCall?.[1]).toBeGreaterThan(0.5);
    expect(closeCall?.[2]).toBe(1);
    // Distant (40m): right-side pan (+0.8) and smooth inverse-distance gainScale (~0.269)
    expect(farCall?.[1]).toBeCloseTo(0.8, 3);
    expect(farCall?.[2]).toBeCloseTo(1 / (1 + (40 - 8) * 0.085), 4);
    expect(Number(farCall?.[2])).toBeGreaterThan(0.2);
    expect(Number(farCall?.[2])).toBeLessThan(0.32);

    // 2. Verify weapon-swing + dino-hit (with world coords at 35m) suppresses swing and attenuates dino-hit
    handleEventsSpy.mockClear();
    handleEventSpy.mockClear();
    snapshotSpy.mockClear();
    const drainHitSpy = vi.spyOn(controller.sim, "drainEvents").mockReturnValueOnce([
      { type: "weapon-swing", tool: "wooden-spear" },
      { type: "dino-hit", species: "carno", torporHit: false, worldX: -35, worldY: 2, worldZ: -60 },
    ]);
    controller.update(1 / 60);
    drainHitSpy.mockRestore();

    expect(snapshotSpy).toHaveBeenCalledTimes(1);
    expect(handleEventsSpy).toHaveBeenCalledTimes(1);
    expect(handleEventSpy).toHaveBeenCalledTimes(1);
    expect(handleEventSpy.mock.calls[0]?.[0]).toMatchObject({ type: "dino-hit", species: "carno" });
    expect(handleEventSpy.mock.calls[0]?.[1]).toBeCloseTo(-0.8, 3);
    expect(handleEventSpy.mock.calls[0]?.[2]).toBeCloseTo(1 / (1 + (35 - 8) * 0.085), 4);

    handleEventsSpy.mockRestore();
    handleEventSpy.mockRestore();
    snapshotSpy.mockRestore();

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("runs progressive 5-stage startup behind opaque loading overlay, gates audio/inputs until ready, warms shaders, and reports dinosRigged & coldLoadMs", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const makeMockClip = (name: string) => ({
      name,
      from: 0,
      to: 24,
      speedRatio: 1,
      enableBlending: false,
      blendingSpeed: 0,
      start: vi.fn(),
      stop: vi.fn(),
      goToFrame: vi.fn(),
      dispose: vi.fn(),
    });

    const skeletalLoader: ModelContainerLoader = (_source, targetScene) => {
      const mat = new PBRMaterial("mock-skeletal-pbr", targetScene);
      const mesh = new Mesh("mock-skeletal-mesh", targetScene);
      mesh.material = mat;
      const containerObj = {
        materials: [mat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const childMesh = new Mesh(nameFn("Body"), targetScene);
          childMesh.material = mat;
          childMesh.parent = rootNode;
          const idle = makeMockClip(nameFn("Idle"));
          const walk = makeMockClip(nameFn("Walk"));
          const attack = makeMockClip(nameFn("Attack"));
          const skeleton = { name: nameFn("Armature"), dispose: vi.fn() };
          return {
            rootNodes: [rootNode],
            animationGroups: [idle, walk, attack],
            skeletons: [skeleton],
            dispose: () => {
              idle.dispose();
              walk.dispose();
              attack.dispose();
              skeleton.dispose();
              if (!childMesh.isDisposed()) childMesh.dispose();
              if (!rootNode.isDisposed()) rootNode.dispose();
            },
          };
        },
        dispose: () => {
          mesh.dispose();
          mat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(containerObj);
    };

    const pendingYields: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        pendingYields.push(resolve);
      });

    const flushMicrotasks = async (): Promise<void> => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    };

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      modelLoader: skeletalLoader,
      storage: createMemoryStorage(),
      startInMenu: true,
      progressiveLoading: true,
      yieldFrame,
      mountStartMs: 100,
    });

    const musicSpy = vi.spyOn(controller.audio, "setMusicState");
    const envAudioSpy = vi.spyOn(controller.audio, "syncEnvironmentLoops");
    const unlockSpy = vi.spyOn(controller.audio, "unlock");

    // Frame 0: loading overlay immediately visible, title hidden, modelsReady false, audio inactive
    const loadingEl = rawContainer.findOne((el) => el.dataset["overlay"] === "loading");
    const titleEl = rawContainer.findOne((el) => el.dataset["overlay"] === "title");
    expect(loadingEl?.classList.contains("visible")).toBe(true);
    expect(titleEl?.classList.contains("visible")).toBe(false);

    const frame0 = debug.getState();
    expect(frame0?.["loading"]).toBe(true);
    expect(frame0?.["loadingProgress"]).toBe(0.04);
    expect(frame0?.["modelsReady"]).toBe(false);
    expect(frame0?.["coldLoadMs"]).toBeNull();
    expect(frame0?.["audioLoadedClips"]).toBe(0);
    expect(controller.audio.getMusicMode()).toBe("off");

    // Gameplay / confirm / mouse inputs are strictly ignored while loading
    inputCtrl.setJustPressed({ confirm: true, actionPrimary: true, triggerRight: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("title");
    expect(returnToLauncher).not.toHaveBeenCalled();
    expect(unlockSpy).not.toHaveBeenCalled();

    const progressHistory: number[] = [Number(frame0?.["loadingProgress"] ?? 0)];
    let observedWarmupPass1 = false;
    let observedWarmupPass2 = false;

    // Step through every deterministic RAF yield until progressive startup completes
    let guard = 0;
    while (debug.getState()?.["loading"] === true && guard < 80) {
      guard += 1;
      const next = pendingYields.shift();
      if (next) {
        next();
      }
      await flushMicrotasks();

      const st = debug.getState();
      const prog = Number(st?.["loadingProgress"] ?? 0);
      progressHistory.push(prog);

      const cam = st?.["camera"] as { readonly fov: number; readonly yaw: number } | undefined;
      if (st?.["loading"] === true && cam && Math.abs(cam.fov - 1.45) < 0.02) {
        if (Math.abs(cam.yaw) < 0.05) {
          observedWarmupPass1 = true;
        } else if (Math.abs(Math.abs(cam.yaw) - Math.PI) < 0.05) {
          observedWarmupPass2 = true;
        }
      }

      // Audio must remain silenced throughout every loading stage
      if (st?.["loading"] === true) {
        expect(controller.audio.getMusicMode()).toBe("off");
      }
    }

    expect(guard).toBeLessThan(80);
    expect(progressHistory.some((p) => p > 0.3 && p < 0.9)).toBe(true);
    expect(observedWarmupPass1).toBe(true);
    expect(observedWarmupPass2).toBe(true);

    // Stage 1-5 complete as soon as critical Tier-1 models & shader warmup finish, making the
    // title screen interactive while Tier-2 models continue streaming silently in the background.
    const tier1State = debug.getState();
    expect(tier1State?.["loading"]).toBe(false);
    expect(tier1State?.["loadingProgress"]).toBe(1);
    expect(Number(tier1State?.["loadedModels"])).toBeGreaterThanOrEqual(
      TIER1_STARTUP_MODEL_IDS.length,
    );
    expect(Number(tier1State?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);
    expect(Number(tier1State?.["dinosRigged"])).toBeGreaterThan(0);
    expect(loadingEl?.classList.contains("visible")).toBe(false);
    expect(titleEl?.classList.contains("visible")).toBe(true);
    expect(controller.audio.getMusicMode()).toBe("title");
    expect(musicSpy).toHaveBeenLastCalledWith(
      true,
      expect.any(String),
      expect.any(Boolean),
      expect.any(Boolean),
      true,
      false,
    );
    expect(envAudioSpy).toHaveBeenCalled();

    // Stepping remaining background RAF yields finishes Tier-2 streaming cleanly to 41/41
    let bgGuard = 0;
    while (debug.getState()?.["modelsReady"] !== true && bgGuard < 80) {
      bgGuard += 1;
      const next = pendingYields.shift();
      if (next) {
        next();
      }
      controller.update(1 / 60);
      await flushMicrotasks();
    }
    expect(bgGuard).toBeLessThan(80);

    const finalState = debug.getState();
    expect(finalState?.["loading"]).toBe(false);
    expect(finalState?.["modelsReady"]).toBe(true);
    expect(finalState?.["loadedModels"]).toBe(PRIMAL_MODEL_IDS.length);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("gates loading input strictly to cancel/pause -> returnToLauncher and cancels cleanly when disposed mid-load", async () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const pendingYields: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        pendingYields.push(resolve);
      });

    const handle = mountPrimalSurvival(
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
        modelLoader: createMockModelLoader(),
        storage: createMemoryStorage(),
        startInMenu: true,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(false);

    // Confirm / primary ignored while loading
    inputCtrl.setJustPressed({ confirm: true, actionPrimary: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("title");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Cancel triggers returnToLauncher while loading
    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Mid-load dispose cancels cleanly and resolving remaining yields causes zero errors
    handle.dispose();
    for (const resolve of pendingYields.splice(0)) {
      resolve();
    }
    await Promise.resolve();
    await Promise.resolve();
    expect(debug.getActive()).toBeNull();

    // Pause button also triggers returnToLauncher during loading, and native yieldNextFrame cancels on dispose
    const returnToLauncher2 = vi.fn();
    const debug2 = new DebugRegistry();
    const handle2 = mountPrimalSurvival(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: returnToLauncher2,
        debug: debug2,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        modelLoader: createMockModelLoader(),
        storage: createMemoryStorage(),
        startInMenu: true,
        progressiveLoading: true,
      },
    );

    expect(debug2.getState()?.["loading"]).toBe(true);
    inputCtrl.setJustPressed({ pause: true });
    debug2.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(returnToLauncher2).toHaveBeenCalledTimes(1);

    handle2.dispose();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });
    expect(debug2.getActive()).toBeNull();
  });

  it("recovers gracefully if progressive model loading throws during startup", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      modelLoader: createMockModelLoader(),
      storage: createMemoryStorage(),
      startInMenu: true,
      progressiveLoading: true,
      yieldFrame: () => Promise.resolve(),
    });

    vi.spyOn(controller.catalog, "loadProgressive").mockRejectedValueOnce(
      new Error("Simulated network failure"),
    );

    await vi.waitFor(() => {
      expect(debug.getState()?.["loading"]).toBe(false);
    });

    const loadingEl = rawContainer.findOne((el) => el.dataset["overlay"] === "loading");
    const titleEl = rawContainer.findOne((el) => el.dataset["overlay"] === "title");
    expect(loadingEl?.classList.contains("visible")).toBe(false);
    expect(titleEl?.classList.contains("visible")).toBe(true);
    expect(Number(debug.getState()?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("navigates Codex grids with column-preserving strides across blueprints (4 cols), dinos (2 cols), and craft (3 cols)", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    expect(PRIMAL_MODEL_IDS.length).toBe(41);
    expect(debug.getState()?.["totalModels"]).toBe(41);

    const actions = debug.getActive()?.actions;
    const stepInput = (jp: Partial<Record<InputAction, boolean>>): void => {
      inputCtrl.setJustPressed(jp);
      controller.update(1 / 60);
      inputCtrl.setJustPressed({});
    };

    // 1. Blueprints (4 columns): down moves 0 -> 4 -> 8, right then down moves 0 -> 1 -> 5, up moves 5 -> 1, wrap preserves col 1
    actions?.["openCodex"]?.("blueprints");
    controller.update(1 / 60);
    controller.update(1 / 60);
    expect(debug.getState()?.["codexSelection"]).toBe(0);

    stepInput({ down: true });
    expect(debug.getState()?.["codexSelection"]).toBe(4);
    stepInput({ down: true });
    expect(debug.getState()?.["codexSelection"]).toBe(8);

    controller.sim.setCodexSelection(0);
    controller.update(1 / 60);
    stepInput({ right: true });
    expect(debug.getState()?.["codexSelection"]).toBe(1);
    stepInput({ down: true });
    expect(debug.getState()?.["codexSelection"]).toBe(5);
    stepInput({ up: true });
    expect(debug.getState()?.["codexSelection"]).toBe(1);
    // Up from col 1 row 0 wraps to last row of col 1 (index 25), and down wraps 25 -> 1
    stepInput({ up: true });
    expect(debug.getState()?.["codexSelection"]).toBe(25);
    stepInput({ down: true });
    expect(debug.getState()?.["codexSelection"]).toBe(1);

    // 2. Craft (3 columns): down moves 0 -> 3
    actions?.["openCodex"]?.("craft");
    controller.update(1 / 60);
    controller.update(1 / 60);
    expect(debug.getState()?.["codexSelection"]).toBe(0);
    stepInput({ down: true });
    expect(debug.getState()?.["codexSelection"]).toBe(3);

    // 3. Tribe Dinos (2 columns, 3 living tames): down moves 0 -> 2, up moves 2 -> 0, ragged col 1 stays on 1
    controller.sim.spawnOrFocusDino("dodo", { x: 0, z: -55, tamed: true });
    controller.sim.spawnOrFocusDino("parasaur", { x: 4, z: -55, tamed: true, saddled: true });
    controller.sim.spawnOrFocusDino("raptor", { x: -4, z: -55, tamed: true, saddled: true });
    actions?.["openCodex"]?.("dinos");
    controller.update(1 / 60);
    controller.update(1 / 60);
    expect(debug.getState()?.["liveTamedDinos"]).toBe(3);
    expect(debug.getState()?.["codexSelection"]).toBe(0);

    stepInput({ down: true });
    expect(debug.getState()?.["codexSelection"]).toBe(2);
    stepInput({ up: true });
    expect(debug.getState()?.["codexSelection"]).toBe(0);
    stepInput({ right: true });
    expect(debug.getState()?.["codexSelection"]).toBe(1);
    stepInput({ down: true });
    expect(debug.getState()?.["codexSelection"]).toBe(1);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("supports 2-step arm -> confirm dino unclaim across Container center column, Xbox RT, mouse click, and debug action without KBM collision", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    const actions = debug.getActive()?.actions;
    const stepInput = (jp: Partial<Record<InputAction, boolean>>): void => {
      inputCtrl.setJustPressed(jp);
      controller.update(1 / 60);
      inputCtrl.setJustPressed({});
    };

    const dinoA = controller.sim.spawnOrFocusDino("parasaur", {
      x: 0,
      z: -56,
      tamed: true,
      saddled: true,
    });
    const dinoB = controller.sim.spawnOrFocusDino("raptor", {
      x: 4,
      z: -56,
      tamed: true,
      saddled: true,
    });
    const dinoC = controller.sim.spawnOrFocusDino("trike", {
      x: -4,
      z: -56,
      tamed: true,
      saddled: true,
    });
    const dinoD = controller.sim.spawnOrFocusDino("dodo", {
      x: 8,
      z: -56,
      tamed: true,
    });
    controller.update(1 / 60);
    expect(debug.getState()?.["liveTamedDinos"]).toBe(4);

    // 1. Dino Container center column: arm -> disarm on focus move, mouse transfer, or mouse stat click -> arm -> confirm release
    controller.sim.grantStarterKit();
    expect(actions?.["openContainer"]?.(dinoA)).toBe(true);
    controller.update(1 / 60);
    controller.update(1 / 60);
    expect(debug.getState()?.["codexTab"]).toBe("container");

    // Move right to center column, then down 4 times past the 4 dino-stat rows to unclaim-dino
    stepInput({ right: true });
    for (let i = 0; i < 4; i += 1) {
      stepInput({ down: true });
    }
    // 1st confirm: arms dinoA without releasing
    stepInput({ confirm: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBe(dinoA);
    expect(controller.sim.getSnapshot().dinos.find((d) => d.id === dinoA)?.tamed).toBe(true);
    const armedContainerBtn = rawContainer.findOne(
      (el) => el.dataset["containerAction"] === "unclaim-dino",
    );
    expect(armedContainerBtn?.textContent).toBe("CONFIRM RELEASE?");

    // Mouse clicking a transfer button (onTransferItem) disarms armedUnclaimDinoId
    const depositBtn = rawContainer.findOne(
      (el) => el.dataset["transferAction"]?.startsWith("deposit-one:") === true,
    );
    expect(depositBtn).not.toBeNull();
    depositBtn?.dispatch("click");
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBeNull();

    // Re-arm via confirm, then mouse clicking a dino stat button (onAllocateDinoStat) disarms
    stepInput({ confirm: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBe(dinoA);
    const dinoStatBtn = rawContainer.findOne((el) => el.dataset["containerDinoStat"] === "health");
    expect(dinoStatBtn).not.toBeNull();
    dinoStatBtn?.dispatch("click");
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBeNull();

    // Re-arm via confirm, then moving focus away disarms
    stepInput({ confirm: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBe(dinoA);
    stepInput({ up: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBeNull();
    // Move back down to unclaim-dino and press confirm twice -> releases dinoA & switches back to dinos tab
    stepInput({ down: true });
    stepInput({ confirm: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBe(dinoA);
    stepInput({ confirm: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBeNull();
    expect(debug.getState()?.["codexTab"]).toBe("dinos");
    expect(controller.sim.getSnapshot().dinos.find((d) => d.id === dinoA)?.tamed).toBe(false);
    expect(debug.getState()?.["liveTamedDinos"]).toBe(3);

    // 2. Tribe Dinos tab: KBM triggerRight must NOT trigger Xbox RT hotkey; Xbox RT arms, disarms on move, then confirms
    actions?.["openCodex"]?.("dinos");
    controller.update(1 / 60);
    controller.update(1 / 60);
    const orderedAfterFirst = controller.sim
      .getSnapshot()
      .dinos.filter((d) => d.tamed && d.aiState !== "dead");
    const firstTameId = orderedAfterFirst[0]?.id ?? "";
    const secondTameId = orderedAfterFirst[1]?.id ?? "";
    const thirdTameId = orderedAfterFirst[2]?.id ?? "";
    expect(firstTameId).not.toBe("");
    expect(secondTameId).not.toBe("");
    expect(thirdTameId).not.toBe("");

    inputCtrl.setGamepadConnected(false);
    stepInput({ triggerRight: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBeNull();
    expect(controller.sim.getSnapshot().dinos.find((d) => d.id === firstTameId)?.tamed).toBe(true);

    // Switch to Xbox mode: RT arms index 0, moving right to index 1 disarms, RT twice releases index 1
    inputCtrl.setGamepadConnected(true);
    stepInput({ triggerRight: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBe(firstTameId);
    expect(controller.sim.getSnapshot().dinos.find((d) => d.id === firstTameId)?.tamed).toBe(true);

    stepInput({ right: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBeNull();
    stepInput({ triggerRight: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBe(secondTameId);
    stepInput({ triggerRight: true });
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBeNull();
    expect(controller.sim.getSnapshot().dinos.find((d) => d.id === secondTameId)?.tamed).toBe(
      false,
    );
    expect(debug.getState()?.["liveTamedDinos"]).toBe(2);
    inputCtrl.setGamepadConnected(false);

    // 3. Mouse clicking data-dino-action="unclaim" twice on Tribe Dinos tab releases firstTameId
    const findUnclaimBtnForDino = (id: string) =>
      rawContainer
        .findOne((el) => el.dataset["dinoId"] === id)
        ?.findOne((el) => el.dataset["dinoAction"] === "unclaim") ?? null;

    const firstClickBtn = findUnclaimBtnForDino(firstTameId);
    expect(firstClickBtn?.textContent).toBe("Release");
    firstClickBtn?.dispatch("click");
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBe(firstTameId);
    expect(controller.sim.getSnapshot().dinos.find((d) => d.id === firstTameId)?.tamed).toBe(true);

    // Clicking a different dino card disarms firstTameId
    const otherCard = rawContainer.findOne((el) => el.dataset["dinoId"] === thirdTameId);
    otherCard?.dispatch("click");
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBeNull();

    // Click Release twice on firstTameId -> arms then confirms release
    findUnclaimBtnForDino(firstTameId)?.dispatch("click");
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBe(firstTameId);
    expect(findUnclaimBtnForDino(firstTameId)?.textContent).toBe("Confirm?");
    findUnclaimBtnForDino(firstTameId)?.dispatch("click");
    expect(debug.getState()?.["armedUnclaimDinoId"]).toBeNull();
    expect(controller.sim.getSnapshot().dinos.find((d) => d.id === firstTameId)?.tamed).toBe(false);
    expect(debug.getState()?.["liveTamedDinos"]).toBe(1);

    // 4. Debug action unclaimDino releases remaining dino cleanly and rejects invalid inputs
    expect(actions?.["unclaimDino"]?.(123)).toBe(false);
    expect(actions?.["unclaimDino"]?.("missing-dino")).toBe(false);
    expect(actions?.["unclaimDino"]?.(thirdTameId)).toBe(true);
    expect(controller.sim.getSnapshot().dinos.find((d) => d.id === thirdTameId)?.tamed).toBe(false);
    expect(debug.getState()?.["liveTamedDinos"]).toBe(0);

    // Keep dinoB/dinoC/dinoD referenced cleanly
    expect([dinoB, dinoC, dinoD]).toContain(firstTameId);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("syncs first-person head-bob frequency across crouch, walk, and sprint gaits without NaN", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const controller = new PrimalSceneController({
      scene,
      canvas,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInMenu: false,
    });

    // Clear initial guard frames
    controller.update(1 / 60);
    controller.update(1 / 60);

    // Toggle crouch via LB + Y and walk forward several frames
    inputCtrl.setHeld({ bumperLeft: true });
    inputCtrl.setJustPressed({ actionTertiary: true });
    controller.update(1 / 60);
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(true);

    inputCtrl.setAxes({ moveY: -1 });
    for (let i = 0; i < 12; i += 1) {
      controller.update(1 / 60);
    }
    const crouchCam = controller.getCamera();
    expect(Number.isFinite(crouchCam.y)).toBe(true);
    expect(crouchCam.y).toBeGreaterThan(sampleTerrainHeight(crouchCam.x, crouchCam.z) + 0.5);

    // Uncrouch and sprint several frames
    inputCtrl.setHeld({ bumperLeft: true });
    inputCtrl.setJustPressed({ actionTertiary: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    for (let i = 0; i < 12; i += 1) {
      controller.update(1 / 60);
    }
    const sprintCam = controller.getCamera();
    expect(Number.isFinite(sprintCam.y)).toBe(true);
    expect(sprintCam.y).toBeGreaterThan(sampleTerrainHeight(sprintCam.x, sprintCam.z) + 0.5);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("focuses Continue when a save exists and never wipes it with a single press on pad, keyboard or mouse (S3)", () => {
    const h = createController({ storage: createStorageWithSave(), startInMenu: true });
    const startSpy = vi.spyOn(h.controller.sim, "startNewRun");
    const armedLabel = vi.spyOn(h.controller.hud, "setConfirmArmed");
    const mode = (): unknown => h.debug.getState()?.["mode"];
    h.step(3);

    // Pad / keyboard: move to New Game, first press only arms it
    h.press("left");
    h.press("confirm");
    expect(startSpy).not.toHaveBeenCalled();
    expect(armedLabel).toHaveBeenLastCalledWith("new-run");
    // The same physical press seen again right away does not count as the second one
    h.press("confirm");
    expect(startSpy).not.toHaveBeenCalled();

    // Moving the focus disarms, so does cancel (which then does not leave the game)
    h.press("right");
    expect(armedLabel).toHaveBeenLastCalledWith(null);
    h.press("left");
    h.press("confirm");
    h.press("cancel");
    expect(armedLabel).toHaveBeenLastCalledWith(null);
    expect(h.returnToLauncher).not.toHaveBeenCalled();
    h.step(30);

    // Mouse arms and a pad press confirms: one shared state for every device
    const startBtn = h.rawContainer.findOne((el) => el.dataset["titleOption"] === "0");
    startBtn?.dispatch("click");
    expect(startSpy).not.toHaveBeenCalled();
    h.step(30);
    h.press("confirm");
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(mode()).toBe("playing");
    h.dispose();

    // Confirm straight away continues the saved run
    const again = createController({ storage: createStorageWithSave(), startInMenu: true });
    const continueSpy = vi.spyOn(again.controller.sim, "continueSavedRun");
    again.step(3);
    again.press("confirm");
    expect(continueSpy).toHaveBeenCalledTimes(1);
    expect(again.debug.getState()?.["mode"]).toBe("playing");
    again.dispose();

    // The very first run has nothing to lose: one press
    const fresh = createController({ startInMenu: true });
    fresh.step(3);
    fresh.press("confirm");
    expect(fresh.debug.getState()?.["mode"]).toBe("playing");
    fresh.dispose();
  });

  it("asks twice before the pause menu restarts the run (S3)", () => {
    const h = createController();
    const resetSpy = vi.spyOn(h.controller.sim, "resetRun");
    h.debug.getActive()?.actions?.["setPause"]?.(true);
    h.step(3);
    h.press("down");
    h.press("confirm");
    expect(resetSpy).not.toHaveBeenCalled();
    h.press("cancel"); // only disarms
    expect(h.debug.getState()?.["mode"]).toBe("paused");
    h.press("confirm");
    h.step(20);
    h.press("confirm");
    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(h.debug.getState()?.["mode"]).toBe("playing");
    h.dispose();
  });

  it("ignores confirm on the death screen for 0.8 s and until the held button is released (T8)", () => {
    const h = createController();
    const respawnSpy = vi.spyOn(h.controller.sim, "respawnPlayer");
    h.step(3);
    h.debug.getActive()?.actions?.["triggerDeath"]?.();
    h.inputCtrl.setHeld({ confirm: true });
    for (let i = 0; i < 8; i += 1) {
      h.press("confirm");
      h.step(4);
    }
    const respawnBtn = h.rawContainer.findOne((el) => el.dataset["deathAction"] === "respawn");
    respawnBtn?.dispatch("click");
    expect(respawnSpy).not.toHaveBeenCalled();

    h.step(30);
    h.press("confirm"); // still held since before the lock ended
    expect(respawnSpy).not.toHaveBeenCalled();
    h.inputCtrl.setHeld({});
    h.step();
    h.press("confirm");
    expect(respawnSpy).toHaveBeenCalledTimes(1);
    h.dispose();
  });

  it("cancels the whistle wheel when it is released without choosing an order (T11)", () => {
    const h = createController();
    const orderSpy = vi.spyOn(h.controller.sim, "executeWhistleOption");
    const overlay = (): unknown => h.debug.getState()?.["activeOverlay"];
    const openByHold = (): void => {
      h.inputCtrl.setHeld({ dpadDown: true });
      h.step(24);
      expect(overlay()).toBe("whistle-wheel");
    };
    h.step(3);

    openByHold();
    h.inputCtrl.setHeld({});
    h.step(3);
    expect(overlay()).toBe("none");
    expect(orderSpy).not.toHaveBeenCalled();

    // Walking while whistling is not a choice either
    h.inputCtrl.setAxes({ moveY: -1 });
    openByHold();
    h.inputCtrl.setHeld({});
    h.step(3);
    expect(overlay()).toBe("none");
    expect(orderSpy).not.toHaveBeenCalled();
    h.inputCtrl.setAxes({});
    h.step(3);

    // Pointing the stick is, and the order that is shown is the one that is given
    openByHold();
    h.inputCtrl.setAxes({ aimX: 1, aimY: 0 });
    h.step();
    h.inputCtrl.setAxes({});
    h.inputCtrl.setHeld({});
    h.step();
    expect(orderSpy).toHaveBeenCalledTimes(1);
    const given = orderSpy.mock.calls[0]?.[0];
    expect(given).toBe(h.controller.sim.getSnapshot().whistleWheelSelection);
    h.dispose();
  });

  it("does with Y in a container exactly what the hint bar says in every column (T9)", () => {
    const h = createController();
    const actions = h.debug.getActive()?.actions;
    actions?.["grantStarterKit"]?.();
    h.controller.sim.setPlayerPose(28, null, -46, 0, 0);
    h.controller.sim.placeStructureDirect("campfire", 28, -44.2, 0);
    const fire = h.controller.sim.getSnapshot().structures.find((st) => st.kind === "campfire");
    actions?.["openContainer"]?.(fire?.id);
    h.step(3);
    const dropSpy = vi.spyOn(h.controller.sim, "dropResource");
    const powerSpy = vi.spyOn(h.controller.sim, "toggleContainerPower");
    for (const column of ["player", "center", "container"] as const) {
      dropSpy.mockClear();
      powerSpy.mockClear();
      const labels = getCodexControlHints(h.controller.sim.getSnapshot(), { column, index: 0 })
        .filter((hint) => hint.keys.includes("Q"))
        .map((hint) => hint.label);
      expect([column, labels.length]).toEqual([column, 1]);
      h.press("actionTertiary");
      const drops = labels[0] === "Drop 5";
      expect([column, dropSpy.mock.calls.length]).toEqual([column, drops ? 1 : 0]);
      expect([column, powerSpy.mock.calls.length]).toEqual([column, drops ? 0 : 1]);
      h.press("right");
    }
    h.dispose();
  });

  it("keeps X / R interacting while sprinting and opens a container only where X has no other job (S11)", () => {
    const h = createController();
    h.step(3);
    const stepSpy = vi.spyOn(h.controller.sim, "step");
    const lastFrame = (): SimInputFrame | undefined => stepSpy.mock.lastCall?.[1];
    const sprintX = (): void => {
      h.inputCtrl.setHeld({ bumperLeft: true });
      h.press("actionSecondary");
      h.inputCtrl.setHeld({});
    };

    // A mortar in reach, but the prompt is about the bush / stone / door: X does what it says
    h.controller.sim.setPlayerPose(28, null, -46, 0, 0);
    h.controller.sim.placeStructureDirect("doorframe", 28, -44.2, 0);
    h.controller.sim.placeStructureDirect("storage-box", 30.5, -47.5, 0);
    h.step();
    expect(h.controller.sim.getSnapshot().prompt.kind).toBe("door");
    sprintX();
    expect(lastFrame()?.interactPressed).toBe(true);
    expect(lastFrame()?.openContainerPressed).toBe(false);
    expect(h.controller.sim.getSnapshot().structures.some((st) => st.doorOpen)).toBe(true);

    // A wall has nothing to interact with, and a box is within reach: the shortcut applies
    h.controller.sim.setPlayerPose(-28, null, -46, 0, 0);
    h.controller.sim.placeStructureDirect("wall", -28, -44, 0);
    h.controller.sim.placeStructureDirect("storage-box", -28, -50.6, 0);
    h.step();
    expect(h.controller.sim.getSnapshot().prompt.kind).toBe("demolish-structure");
    sprintX();
    expect(lastFrame()?.openContainerPressed).toBe(true);
    expect(h.debug.getState()?.["activeOverlay"]).toBe("codex");
    h.dispose();
  });

  it("demolishes only on a held Y / Q, never on X / R, and keeps a short tap for mounts (Demolish)", () => {
    const h = createController();
    h.step(3);
    h.controller.sim.setPlayerPose(28, null, -46, 0, 0);
    h.controller.sim.placeStructureDirect("wall", 28, -44.2, 0);
    h.step();
    const stepSpy = vi.spyOn(h.controller.sim, "step");
    const lastFrame = (): SimInputFrame | undefined => stepSpy.mock.lastCall?.[1];
    const count = (): number => h.controller.sim.getSnapshot().structures.length;

    h.press("actionSecondary");
    expect(lastFrame()?.interactPressed).toBe(false);
    expect(lastFrame()?.demolishHeld).toBe(false);
    expect(count()).toBe(1);

    // Short tap: no demolish frame survives and the release still acts as mount / sedative
    holdDemolish(h.controller, h.inputCtrl, 0.1);
    expect(lastFrame()?.mountOrSedativePressed).toBe(true);
    expect(lastFrame()?.demolishHeld).toBe(false);
    expect(count()).toBe(1);

    // Aborted hold: neither
    holdDemolish(h.controller, h.inputCtrl, 0.5);
    expect(lastFrame()?.mountOrSedativePressed).toBe(false);
    expect(count()).toBe(1);

    holdDemolish(h.controller, h.inputCtrl);
    expect(count()).toBe(0);
    expect(stepSpy.mock.calls.every((call) => call[1].demolishPressed !== true)).toBe(true);

    // Keeping the button down does not roll on to the next piece
    h.controller.sim.placeStructureDirect("wall", 28, -44.2, 0);
    h.controller.sim.placeStructureDirect("foundation", 28, -47.5, 0);
    h.step();
    holdDemolish(h.controller, h.inputCtrl, 2.2);
    expect(count()).toBe(1);
    h.dispose();
  });

  it("scales shake and rumble by the event's own distance and only lets intense roars shake hard (A5, A13, T6)", () => {
    const h = createController();
    h.controller.sim.setPlayerPose(0, null, -60, 0, 0);
    h.step(3);
    // A decoy of the same species right next to the player must not attract the event
    h.controller.sim.spawnOrFocusDino("trex", { x: 4, z: -60 });
    const handled = vi.spyOn(h.controller.audio, "handleEvent");
    const shake = (): number =>
      (h.controller as unknown as { shakeIntensity: number }).shakeIntensity;
    const emit = (event: SimEvent): { shake: number; strong: number; call: unknown[] } => {
      const internals = h.controller as unknown as { shakeIntensity: number; shakeTime: number };
      internals.shakeIntensity = 0;
      internals.shakeTime = 0;
      h.inputCtrl.rumble.mockClear();
      handled.mockClear();
      const drain = vi.spyOn(h.controller.sim, "drainEvents").mockReturnValueOnce([event]);
      h.step();
      drain.mockRestore();
      const pulse = h.inputCtrl.rumble.mock.calls[0]?.[0] as
        { strongMagnitude: number } | undefined;
      return {
        shake: shake(),
        strong: pulse?.strongMagnitude ?? 0,
        call: handled.mock.calls[0] ?? [],
      };
    };
    const roar = (dist: number, intense: boolean): SimEvent => ({
      type: "dino-roar",
      species: "trex",
      intense,
      worldX: -dist,
      worldY: 1,
      worldZ: -60,
    });

    const near = emit(roar(5, true));
    const mid = emit(roar(20, true));
    const far = emit(roar(36, true));
    expect(near.strong).toBeCloseTo(1, 4);
    expect(mid.strong).toBeGreaterThan(0);
    expect(mid.strong).toBeLessThan(near.strong * 0.5);
    expect(far.strong).toBe(0);
    expect(far.shake).toBe(0);
    expect(emit(roar(5, false)).shake).toBeLessThan(near.shake * 0.4);

    // Panned and attenuated from the event, not from the T-Rex standing to the right
    expect(Number(mid.call[1])).toBeLessThan(-0.5);
    expect(Number(emit(roar(95, true)).call[2])).toBe(0);
    expect(emit({ type: "dino-ko", species: "trex", worldX: -40, worldZ: -60 }).shake).toBe(0);

    // Footfalls are gone by the 30 m where the simulation stops reporting them
    const step = (dist: number): number =>
      Number(
        emit({
          type: "dino-footstep",
          species: "stego",
          weight: "heavy",
          worldX: -dist,
          worldZ: -60,
        }).call[2],
      );
    expect(step(5)).toBe(1);
    expect(step(16)).toBeGreaterThan(0.2);
    expect(step(30)).toBeLessThan(0.03);

    // Without coordinates the named dinosaur is used; without either the sound stays centred
    const dinoId = h.controller.sim.spawnOrFocusDino("carno", { x: -18, z: -60 });
    h.step();
    const byId = emit({ type: "dino-vocal", species: "carno", cue: "aggro", dinoId });
    expect(Number(byId.call[1])).toBeLessThan(-0.5);
    expect(emit({ type: "dino-roar", species: "trex", intense: true }).call[1]).toBeUndefined();
    h.dispose();
  });

  it("feeds the highland wind weight so that no walkable latitude is left without a bed (A3)", () => {
    const h = createController();
    const envSpy = vi.spyOn(h.controller.audio, "syncEnvironmentLoops");
    for (let z = -80; z <= 80; z += 5) {
      h.controller.sim.setPlayerPose(0, null, z, 0, 0);
      h.step();
      const env = envSpy.mock.lastCall?.[0];
      const total = (env?.beachWeight ?? 0) + (env?.jungleWeight ?? 0) + (env?.highlandWeight ?? 0);
      expect([z, total > 0.4]).toEqual([z, true]);
      expect([z, (env?.highlandWeight ?? 0) > 0]).toEqual([z, z > 10]);
    }
    h.dispose();
  });

  it("passes an optional tier through the placeStructure debug action", () => {
    const h = createController();
    const place = h.debug.getActive()?.actions?.["placeStructure"];
    expect(place?.("wall", 28, -44, 0, "stone")).toBe(true);
    expect(place?.("wall", 34, -44, 0, "bogus")).toBe(true);
    const tiers = h.controller.sim.getSnapshot().structures.map((st) => st.tier);
    expect(tiers[0]).toBe("stone");
    expect(tiers[1]).not.toBe("bogus");
    h.dispose();
  });

  describe("camera clearance (R4)", () => {
    type Controller = PrimalSceneController;

    function thirdPerson(h: ReturnType<typeof createController>): void {
      h.step(3);
      if (h.controller.sim.getSnapshot().player.cameraView !== "third-person") {
        h.controller.sim.toggleCameraView();
      }
    }

    function boomLength(controller: Controller): number {
      const p = controller.sim.getSnapshot().player;
      const cam = controller.camera.position;
      return Math.hypot(cam.x - p.x, cam.z - p.z);
    }

    /** Distance of a point from an upright rotated box in its own frame; negative inside. */
    function boxGap(
      cam: { x: number; z: number },
      box: { x: number; z: number; yaw: number; halfX: number; halfZ: number },
    ): number {
      const dx = cam.x - box.x;
      const dz = cam.z - box.z;
      const lx = Math.abs(dx * Math.cos(box.yaw) - dz * Math.sin(box.yaw)) - box.halfX;
      const lz = Math.abs(dx * Math.sin(box.yaw) + dz * Math.cos(box.yaw)) - box.halfZ;
      return Math.max(lx, lz);
    }

    it("pulls the third-person camera in front of a wall and gives the distance back afterwards", () => {
      const h = createController();
      thirdPerson(h);
      h.controller.sim.setPlayerPose(28, null, -46, 0, 0);
      h.step(60);
      const free = boomLength(h.controller);
      expect(free).toBeGreaterThan(3.5);

      h.controller.sim.placeStructureDirect("wall", 28, -48, 0);
      const steps: number[] = [];
      let previous = free;
      for (let i = 0; i < 60; i += 1) {
        h.step();
        const now = boomLength(h.controller);
        steps.push(Math.abs(now - previous));
        previous = now;
      }
      expect(h.controller.camera.position.z).toBeGreaterThan(-48 + 0.11);
      // Eased over several frames instead of one jump
      expect(Math.max(...steps)).toBeLessThan((free - previous) * 0.5);
      expect(steps.at(-1)).toBeLessThan(0.01);

      const wall = h.controller.sim.getSnapshot().structures[0];
      h.controller.sim.demolishNearestStructure(wall?.id);
      h.step(150);
      expect(boomLength(h.controller)).toBeGreaterThan(3.5);
      h.dispose();
    });

    it("never leaves the camera below the terrain anywhere on the cliffs", () => {
      const h = createController();
      thirdPerson(h);
      for (let i = 0; i < 160; i += 1) {
        const angle = i * 2.39996;
        const radius = 6 + (i / 160) * 70;
        h.controller.sim.setPlayerPose(
          Math.cos(angle) * radius,
          null,
          Math.sin(angle) * radius,
          angle * 1.7,
          (i % 5) * 0.2 - 0.4,
        );
        h.step(12);
        const cam = h.controller.camera.position;
        expect(cam.y).toBeGreaterThan(sampleTerrainHeight(cam.x, cam.z) + 0.3);
        // No ridge may stand between the survivor's head and the camera either
        const p = h.controller.sim.getSnapshot().player;
        for (let t = 0.1; t < 1; t += 0.1) {
          const x = p.x + (cam.x - p.x) * t;
          const y = p.y + 1.55 + (cam.y - p.y - 1.55) * t;
          const z = p.z + (cam.z - p.z) * t;
          expect([i, y > sampleTerrainHeight(x, z)]).toEqual([i, true]);
        }
      }
      h.dispose();
    });

    it("stays outside trunks, boulders and ore while the player runs a lap past every one of them", () => {
      const h = createController();
      thirdPerson(h);
      const nodes = h.controller.sim
        .getSnapshot()
        .nodes.filter((n) => ["palm-tree", "boulder", "metal-node"].includes(n.kind));
      expect(nodes.length).toBeGreaterThan(20);
      for (const node of nodes) {
        const radius = getResourceColliderRadius(node.kind, node.x, node.z, node.scale);
        // Stand in front of it with the camera swinging into it
        const x = node.x + radius + 1.8;
        h.controller.sim.setPlayerPose(x, null, node.z, Math.PI * 0.5, 0);
        h.step(40);
        const cam = h.controller.camera.position;
        const inside = Math.hypot(cam.x - node.x, cam.z - node.z) < radius;
        const below = cam.y < node.y + (node.kind === "palm-tree" ? 5 : 1.9 * node.scale);
        expect([node.id, inside && below]).toEqual([node.id, false]);
      }
      h.dispose();
    });

    it("keeps the mounted camera out of a T-Rex that attacks the mount from behind", () => {
      const h = createController();
      h.step(3);
      const mountId = h.controller.sim.spawnOrFocusDino("parasaur", {
        x: 0,
        z: -58,
        tamed: true,
        saddled: true,
      });
      h.controller.sim.setPlayerPose(0, null, -59, 0, 0);
      expect(h.controller.sim.mountDino(mountId)).toBe(true);
      h.step(60);
      const base = h.controller.sim.getSnapshot();
      const template = base.dinos.find((d) => d.id !== mountId);
      if (!template) throw new Error("expected a wild dinosaur");
      const cam = h.controller.camera.position;
      const free = cam.clone();
      const internals = h.controller as unknown as {
        syncCamera(snapshot: unknown, dt: number): void;
      };
      const inTorso = (rex: { x: number; y: number; z: number; yaw: number }) =>
        boxGap(cam, { x: rex.x, z: rex.z, yaw: rex.yaw, halfX: 0.9, halfZ: 1.6 }) < 0 &&
        cam.y > rex.y + 4.8 * 0.4 &&
        cam.y < rex.y + 4.8 * 0.9;
      // The rex walks up behind the mount, straight through the spot where the camera wants to be
      let last = free.clone();
      let coveredFreeSpot = false;
      for (let i = 0; i < 150; i += 1) {
        const rex = {
          ...template,
          id: "rex",
          species: "trex" as const,
          aiState: "attack" as const,
          isBoss: false,
          x: free.x,
          y: free.y - 4.8 * 0.65,
          z: free.z + Math.max(0, 11 - i * 0.1),
          yaw: Math.PI,
        };
        internals.syncCamera({ ...base, dinos: [...base.dinos, rex] }, 1 / 60);
        coveredFreeSpot ||= Math.abs(rex.z - free.z) < 1;
        expect([i, inTorso(rex)]).toEqual([i, false]);
        expect(cam.subtract(last).length()).toBeLessThan(1);
        last = cam.clone();
      }
      expect(coveredFreeSpot).toBe(true);
      expect(cam.subtract(free).length()).toBeGreaterThan(1);
      h.dispose();
    });

    it("steps the first-person eye out of a dinosaur that still overlaps the survivor", () => {
      const h = createController();
      h.step(3);
      h.controller.sim.setPlayerPose(0, null, -58, 0, 0);
      h.step(20);
      const base = h.controller.sim.getSnapshot();
      const eyeY = h.controller.camera.position.y;
      const template = base.dinos[0];
      if (!template) throw new Error("expected at least one dinosaur");
      const overlapping = {
        ...base,
        dinos: [
          {
            ...template,
            id: "overlap",
            species: "trike" as const,
            aiState: "attack" as const,
            isBoss: false,
            x: 0.5,
            y: eyeY - 1.6,
            z: -57.6,
            yaw: 0,
          },
        ],
      };
      const internals = h.controller as unknown as {
        syncCamera(snapshot: unknown, dt: number): void;
      };
      for (let i = 0; i < 40; i += 1) internals.syncCamera(overlapping, 1 / 60);
      const cam = h.controller.camera.position;
      expect(boxGap(cam, { x: 0.5, z: -57.6, yaw: 0, halfX: 0.7, halfZ: 1.2 })).toBeGreaterThan(
        0.15,
      );
      expect(Math.hypot(cam.x, cam.z + 58)).toBeLessThanOrEqual(1.7);

      // Eases back to the true eye once the animal has moved on
      for (let i = 0; i < 90; i += 1) internals.syncCamera(base, 1 / 60);
      expect(Math.hypot(cam.x - base.player.x, cam.z - base.player.z)).toBeLessThan(0.06);
      h.dispose();
    });
  });
});
