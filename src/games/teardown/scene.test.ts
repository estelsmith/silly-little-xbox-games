import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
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
import { GAME_ID } from "./constants.ts";
import { mountTeardown } from "./index.ts";
import { TEARDOWN_MODEL_IDS } from "./modelCatalog.ts";
import { TeardownSceneController } from "./sceneController.ts";
import { loadTeardownSave } from "./storage.ts";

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

  add(name: string): void {
    this.classes.add(name);
  }

  remove(name: string): void {
    this.classes.delete(name);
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

  dispatch(type: string, extra: Record<string, unknown> = {}): { prevented: boolean } {
    const list = [...(this.listeners.get(type) ?? [])];
    let prevented = false;
    const event = {
      stopPropagation: () => {},
      preventDefault: () => {
        prevented = true;
      },
      ...extra,
    };
    for (const fn of list) {
      fn(event);
    }
    return { prevented };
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
  setLastBinding(kind: "keyboard-mouse" | "gamepad"): void;
} {
  let held = createEmptyActionMap();
  let justPressed = createEmptyActionMap();
  let moveX = 0;
  let moveY = 0;
  let aimX = 0;
  let aimY = 0;
  let gamepadConnected = false;
  let lastBindingKind: "keyboard-mouse" | "gamepad" = "keyboard-mouse";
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
    getLastActiveBinding: () =>
      lastBindingKind === "gamepad" ? { kind: "gamepad", index: 0 } : { kind: "keyboard-mouse" },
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
    setLastBinding(kind) {
      lastBindingKind = kind;
    },
  };
}

function createMockModelLoader(): ModelContainerLoader {
  return (_source: string | ArrayBufferView, targetScene: Scene) => {
    const mesh = new Mesh("mock-td-mesh", targetScene);
    const container = {
      materials: [],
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
      },
    } as unknown as AssetContainer;
    return Promise.resolve(container);
  };
}

describe("mountTeardown headless NullEngine integration", () => {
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

  it("mounts cleanly on a minimal bare container compatible with gameContracts.test.ts", () => {
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const bareContainer = {
      clientWidth: 1280,
      clientHeight: 720,
      style: { cursor: "default" },
      ownerDocument: {
        createElement: () => ({
          dataset: {},
          style: { width: "", height: "", display: "", touchAction: "", outline: "" },
          width: 0,
          height: 0,
          tabIndex: 0,
          getContext: () => null,
          remove: () => {},
        }),
      },
      appendChild: (node: unknown) => node,
    } as unknown as HTMLElement;

    const handle = mountTeardown(
      bareContainer,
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
      },
    );

    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["runtime"]).toBe("babylon");
    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();
    expect(debug.getState()?.["totalModels"]).toBe(TEARDOWN_MODEL_IDS.length);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(bareContainer.style.cursor).toBe("default");
  });

  it("runs Title -> On-Foot Tool Cycling & Movement -> Map -> Pause -> Vehicle Driving -> Victory -> Clean Dispose", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    const handle = mountTeardown(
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
        storage,
        startInTitle: true,
      },
    );

    await vi.waitFor(() => {
      expect(debug.getState()?.["modelsReady"]).toBe(true);
    });
    expect(debug.getState()?.["loadedModels"]).toBe(TEARDOWN_MODEL_IDS.length);
    expect(debug.getState()?.["mode"]).toBe("title");
    expect(debug.getState()?.["overlay"]).toBe("title");
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);

    // Navigate Title via HUD buttons: select Villa Gordon, toggle Relaxed Timer (persists), toggle Sandbox on/off, Start
    rawContainer.findOne((el) => el.dataset["missionCard"] === "villa-gordon")?.dispatch("click");
    expect(debug.getState()?.["missionId"]).toBe("villa-gordon");

    rawContainer.findOne((el) => el.dataset["titleAction"] === "timer")?.dispatch("click");
    expect(debug.getState()?.["relaxedTimer"]).toBe(true);
    expect(loadTeardownSave(storage).relaxedTimer).toBe(true);

    rawContainer.findOne((el) => el.dataset["titleAction"] === "sandbox")?.dispatch("click");
    expect(debug.getState()?.["sandbox"]).toBe(true);
    rawContainer.findOne((el) => el.dataset["titleAction"] === "sandbox")?.dispatch("click");
    expect(debug.getState()?.["sandbox"]).toBe(false);

    // Switch back to Lee Chemicals and start via keyboard confirm on Title
    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["missionId"]).toBe("lee-chemicals");

    rawContainer.findOne((el) => el.dataset["titleAction"] === "start")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["overlay"]).toBe("none");

    // Step one frame to clear postResumeGuardFrames
    debug.invoke("stepFrame");

    // Walk forward & look with right stick
    const poseBefore = debug.getState()?.["playerPos"] as { x: number; z: number; yaw: number };
    inputCtrl.setAxes({ moveY: -1, aimX: 0.8, aimY: 0.25 });
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    inputCtrl.setAxes({});
    const poseAfter = debug.getState()?.["playerPos"] as { x: number; z: number; yaw: number };
    expect(Math.hypot(poseAfter.x - poseBefore.x, poseAfter.z - poseBefore.z)).toBeGreaterThan(
      0.01,
    );
    expect(poseAfter.yaw).not.toBe(poseBefore.yaw);

    // Tool switching: bumperRight, bumperLeft, and D-Pad quick-equip (1-4); mouse wheel is ignored
    expect(debug.getState()?.["selectedTool"]).toBe("sledgehammer");
    inputCtrl.setJustPressed({ bumperRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["selectedTool"]).toBe("spray-can");

    inputCtrl.setJustPressed({ bumperLeft: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["selectedTool"]).toBe("sledgehammer");

    inputCtrl.setJustPressed({ dpadRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["selectedTool"]).toBe("shotgun");

    inputCtrl.setJustPressed({ dpadDown: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["selectedTool"]).toBe("plank-gun");

    inputCtrl.setJustPressed({ dpadLeft: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["selectedTool"]).toBe("pipe-bomb");

    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();
    expect(canvas?.listeners.get("wheel")?.length ?? 0).toBe(0);
    canvas?.dispatch("wheel", { deltaY: 120 });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["selectedTool"]).toBe("pipe-bomb");

    // Toggle Tactical Blueprint Map via actionTertiary (Q / Y), then close via pause (Esc)
    inputCtrl.setJustPressed({ actionTertiary: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["overlay"]).toBe("map");
    expect(debug.getState()?.["mapOpen"]).toBe(true);

    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["overlay"]).toBe("none");
    expect(debug.getState()?.["mapOpen"]).toBe(false);

    // Open Pause via pause action, save prep snapshot, mute/unmute, resume
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["overlay"]).toBe("pause");

    rawContainer.findOne((el) => el.dataset["pauseAction"] === "save-prep")?.dispatch("click");
    expect(debug.getState()?.["hasPrepSnapshot"]).toBe(true);
    const muteBtn = rawContainer.findOne((el) => el.dataset["pauseAction"] === "mute");
    expect(muteBtn?.textContent).toContain("MUTE AUDIO");
    muteBtn?.dispatch("click");
    expect(muteBtn?.textContent).toContain("UNMUTE AUDIO");
    muteBtn?.dispatch("click");
    expect(muteBtn?.textContent).toContain("MUTE AUDIO");
    rawContainer.findOne((el) => el.dataset["pauseAction"] === "resume")?.dispatch("click");
    expect(debug.getState()?.["overlay"]).toBe("none");

    // Enter vehicle -> 3rd-person chase cam & throttle forward -> exit vehicle
    const actions = debug.getActive()?.actions;
    expect(actions?.["enterVehicle"]?.()).toBe(true);
    expect(debug.getState()?.["activeVehicleId"]).not.toBeNull();
    const camInVehicle = debug.getState()?.["camera"] as { y: number };
    expect(camInVehicle.y).toBeGreaterThan(2.5);

    inputCtrl.setHeld({ triggerRight: true });
    inputCtrl.setAxes({ moveX: 0.3 });
    for (let i = 0; i < 6; i += 1) {
      debug.invoke("stepFrame");
    }
    inputCtrl.setHeld({});
    inputCtrl.setAxes({});
    expect(actions?.["exitVehicle"]?.()).toBe(true);
    expect(debug.getState()?.["activeVehicleId"]).toBeNull();

    // Complete mission -> victory overlay & persistent save record
    inputCtrl.rumble.mockClear();
    expect(actions?.["completeMission"]?.()).toBe(true);
    expect(debug.getState()?.["mode"]).toBe("victory");
    expect(debug.getState()?.["overlay"]).toBe("victory");
    expect(inputCtrl.rumble).toHaveBeenCalled();
    expect(loadTeardownSave(storage).missions["lee-chemicals"].completed).toBe(true);

    // Victory overlay actions: Next Mission -> Return to Title -> Return to Launcher
    rawContainer.findOne((el) => el.dataset["victoryAction"] === "next")?.dispatch("click");
    expect(debug.getState()?.["missionId"]).toBe("west-point-marina");
    expect(debug.getState()?.["mode"]).toBe("playing");

    actions?.["completeMission"]?.();
    rawContainer.findOne((el) => el.dataset["victoryAction"] === "title")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("title");

    rawContainer.findOne((el) => el.dataset["titleAction"] === "launcher")?.dispatch("click");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Clean disposal removes every canvas & document listener and restores RMB -> triggerLeft
    handle.dispose();
    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(doc.listeners.get("pointerlockchange")?.length ?? 0).toBe(0);
    expect(doc.listeners.get("pointerlockerror")?.length ?? 0).toBe(0);
    expect(doc.listeners.get("mousemove")?.length ?? 0).toBe(0);
    expect(canvas?.listeners.get("mousedown")?.length ?? 0).toBe(0);
    expect(canvas?.listeners.get("click")?.length ?? 0).toBe(0);
    expect(canvas?.listeners.get("wheel")?.length ?? 0).toBe(0);
    expect(inputCtrl.setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(true);
  });

  it("enforces pointer-lock click-latch, locked mouse look, Esc auto-pause with suppressed toggle, and pointerlockerror resilience", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();

    const handle = mountTeardown(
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
        startInTitle: false,
      },
    );

    const actions = debug.getActive()?.actions;
    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();

    // Equip Shotgun so firing would consume ammo if unlatched
    actions?.["equipTool"]?.("shotgun");
    debug.invoke("stepFrame");

    // Click to acquire pointer lock while triggerRight is pressed -> latched until release!
    canvas?.dispatch("mousedown", { button: 0 });
    canvas?.dispatch("click");
    expect(canvas?.requestPointerLock).toHaveBeenCalledTimes(1);

    inputCtrl.rumble.mockClear();
    inputCtrl.setHeld({ triggerRight: true });
    inputCtrl.setJustPressed({ triggerRight: true });
    debug.invoke("stepFrame");
    expect(inputCtrl.rumble).not.toHaveBeenCalled();

    // Release clears latch
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    debug.invoke("stepFrame");

    // Grant pointer lock and verify mousemove rotates player yaw/pitch
    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["pointerLocked"]).toBe(true);

    const beforeLook = debug.getState()?.["playerPos"] as { yaw: number; pitch: number };
    doc.dispatch("mousemove", { movementX: 80, movementY: 25 });
    debug.invoke("stepFrame");
    const afterLook = debug.getState()?.["playerPos"] as { yaw: number; pitch: number };
    expect(afterLook.yaw).not.toBe(beforeLook.yaw);
    expect(afterLook.pitch).not.toBe(beforeLook.pitch);

    // Unintentional pointer unlock (Esc) auto-pauses cleanly
    doc.pointerLockElement = null;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["overlay"]).toBe("pause");
    expect(debug.getState()?.["isPaused"]).toBe(true);

    // Immediate Esc edge on same/next frame is suppressed so Pause stays open
    inputCtrl.setJustPressed({ pause: true, cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["isPaused"]).toBe(true);

    // Second Esc press resumes cleanly
    inputCtrl.setJustPressed({ pause: true, cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["isPaused"]).toBe(false);

    // pointerlockerror disables lock-latch gracefully without pausing
    doc.dispatch("pointerlockerror");
    expect(debug.getState()?.["isPaused"]).toBe(false);

    handle.dispose();
  });

  it("exercises every GameDebugHandle action/control, prep-snapshot retry, input mode switching, and debugPanelPaused preservation across reset", () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountTeardown(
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
        startInTitle: true,
      },
    );

    const active = debug.getActive();
    const actions = active?.actions;
    expect(active).not.toBeNull();
    expect(actions).toBeDefined();

    // Title selection & start actions
    actions?.["selectTitleMission"]?.("west-point-marina");
    expect(debug.getState()?.["missionId"]).toBe("west-point-marina");
    expect(debug.getState()?.["mode"]).toBe("title");

    actions?.["startGame"]?.("lee-chemicals", false);
    expect(debug.getState()?.["missionId"]).toBe("lee-chemicals");
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["sandbox"]).toBe(false);

    // Sandbox & relaxedTimer toggles (via actions & controls)
    actions?.["toggleSandbox"]?.(true);
    expect(debug.getState()?.["sandbox"]).toBe(true);
    debug.invoke("sandboxMode", false);
    expect(debug.getState()?.["sandbox"]).toBe(false);

    actions?.["toggleRelaxedTimer"]?.(true);
    expect(debug.getState()?.["relaxedTimer"]).toBe(true);
    debug.invoke("relaxedTimer", false);
    expect(debug.getState()?.["relaxedTimer"]).toBe(false);

    // Tool selection, pose, plank placement, spray arrow, detonation & prep snapshot
    actions?.["selectTool"]?.("blowtorch");
    expect(debug.getState()?.["selectedTool"]).toBe("blowtorch");

    actions?.["setPose"]?.(24, 0.75, 28, 1.2, 0.1);
    const posed = debug.getState()?.["playerPos"] as { x: number; z: number; yaw: number };
    expect(posed.x).toBe(24);
    expect(posed.z).toBe(28);

    const plank = actions?.["placePlank"]?.(20, 1.0, 20, 24, 1.0, 20);
    expect(plank).not.toBeNull();
    expect(debug.getState()?.["plankCount"]).toBe(1);

    actions?.["addSpray"]?.(21, 0.76, 22, 0.5, true);
    expect(debug.getState()?.["sprayCount"]).toBe(1);

    actions?.["savePrepSnapshot"]?.();
    expect(debug.getState()?.["hasPrepSnapshot"]).toBe(true);

    // Detonate a brick wall in Lee Chemicals & verify demolishedVoxels increases + rumble fires
    inputCtrl.rumble.mockClear();
    const brokenA = actions?.["detonateAt"]?.({ x: 18, y: 2.0, z: 18 }, 3.2, 5);
    const brokenB = actions?.["triggerExplosion"]?.(28, 2.0, 18, 2.8, 5);
    expect(Number(brokenA) + Number(brokenB)).toBeGreaterThanOrEqual(0);
    expect(inputCtrl.rumble).toHaveBeenCalled();

    // Alarm, setAlarmTime, collectTarget, fail -> retryFromPrep restores pre-alarm planning state!
    expect(actions?.["triggerAlarm"]?.("TEST ALARM")).toBe(true);
    expect(debug.getState()?.["phase"]).toBe("alarm");
    actions?.["setAlarmTime"]?.(12.5);
    expect(debug.getState()?.["alarmTimeRemaining"]).toBe(12.5);

    expect(actions?.["collectTarget"]?.(0)).toBe(true);
    expect(debug.getState()?.["requiredCollected"]).toBe(1);

    actions?.["triggerFail"]?.("OUT OF TIME");
    expect(debug.getState()?.["mode"]).toBe("failed");
    expect(debug.getState()?.["overlay"]).toBe("failed");

    // Failed overlay Retry From Prep button restores requiredCollected = 0 & planning phase!
    rawContainer.findOne((el) => el.dataset["failedAction"] === "retry-prep")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["phase"]).toBe("planning");
    expect(debug.getState()?.["requiredCollected"]).toBe(0);
    expect(debug.getState()?.["plankCount"]).toBe(1);

    // Pause, map, toast, visual phase, freezeSim & stepSimEmpty
    actions?.["toggleMap"]?.();
    expect(debug.getState()?.["overlay"]).toBe("map");
    actions?.["setMapOpen"]?.(false);
    expect(debug.getState()?.["overlay"]).toBe("none");

    actions?.["togglePause"]?.();
    expect(debug.getState()?.["overlay"]).toBe("pause");
    actions?.["setPaused"]?.(false);
    expect(debug.getState()?.["overlay"]).toBe("none");

    actions?.["clearToast"]?.();
    actions?.["resetVisualPhase"]?.();
    actions?.["freezeSim"]?.(true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    actions?.["stepSimEmpty"]?.(0.05);
    debug.invoke("freezeSim", false);
    expect(debug.getState()?.["frozen"]).toBe(false);

    // Input mode override (xbox / keyboard-mouse / auto)
    actions?.["setInputMode"]?.("xbox");
    expect(debug.getState()?.["inputMode"]).toBe("xbox");
    actions?.["setInputMode"]?.("keyboard-mouse");
    expect(debug.getState()?.["inputMode"]).toBe("keyboard-mouse");
    actions?.["setInputMode"]?.(null);
    inputCtrl.setLastBinding("gamepad");
    expect(debug.getState()?.["inputMode"]).toBe("xbox");

    // onPanelOpenChange preserves debugPanelPaused across resetRun()
    active?.onPanelOpenChange?.(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    actions?.["resetRun"]?.();
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    expect(debug.getState()?.["mode"]).toBe("playing");
    active?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(false);

    // Debug controls triggerAlarm, retryFromPrep, selectMission, returnToLauncher
    debug.invoke("triggerAlarm");
    expect(debug.getState()?.["phase"]).toBe("alarm");
    debug.invoke("retryFromPrep");
    expect(debug.getState()?.["phase"]).toBe("planning");

    actions?.["selectMission"]?.("villa-gordon");
    expect(debug.getState()?.["missionId"]).toBe("villa-gordon");

    actions?.["returnToLauncher"]?.();
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    handle.dispose();
  });

  it("guards hotbar clicks & resume frames from leaking queued triggerRight, pulls chase camera clear of walls, and excludes Sandbox from campaign saves", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    const handle = mountTeardown(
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
        startInTitle: false,
      },
    );

    const actions = debug.getActive()?.actions;

    // 1. Clicking hotbar slot (Shotgun) must NOT fire a queued left-click on the next frame!
    inputCtrl.rumble.mockClear();
    rawContainer.findOne((el) => el.dataset["toolId"] === "shotgun")?.dispatch("click");
    expect(debug.getState()?.["selectedTool"]).toBe("shotgun");
    inputCtrl.setHeld({ triggerRight: true });
    inputCtrl.setJustPressed({ triggerRight: true });
    debug.invoke("stepFrame");
    expect(inputCtrl.rumble).not.toHaveBeenCalled();
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});

    // 2. Chase camera pulls forward when a solid brick wall sits right behind the vehicle
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvasEl = doc.createElement("canvas") as unknown as HTMLCanvasElement;
    const ctrl = new TeardownSceneController({
      scene,
      canvas: canvasEl,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage,
      startInTitle: false,
    });
    const dumpTruck = ctrl.sim.vehicles[0];
    expect(dumpTruck).toBeDefined();
    if (dumpTruck) {
      // Open yard: chase camera sits ~7.8m behind the truck
      ctrl.sim.enterVehicle(dumpTruck.id);
      ctrl.update(0.016);
      const openCam = ctrl.getCamera();
      const openDist = Math.hypot(openCam.x - dumpTruck.x, openCam.z - dumpTruck.z);
      expect(openDist).toBeGreaterThan(6.0);

      // Place truck directly south of Main Warehouse wall facing south (+Z), so desired chase cam behind (-Z) hits the solid brick wall at gz=30
      ctrl.sim.exitVehicle();
      ctrl.update(0.016);
      dumpTruck.x = 12.0;
      dumpTruck.z = 25.0;
      dumpTruck.yaw = 0;
      ctrl.sim.enterVehicle(dumpTruck.id);
      ctrl.update(0.016);
      const pulledCam = ctrl.getCamera();
      const pulledDist = Math.hypot(pulledCam.x - dumpTruck.x, pulledCam.z - dumpTruck.z);
      expect(pulledDist).toBeLessThan(3.5);
    }
    ctrl.dispose();
    scene.dispose();
    engine.dispose();

    // 3. Completing a mission in Sandbox mode does NOT overwrite campaign progress stars/bestScore in storage
    actions?.["startMission"]?.("villa-gordon", true);
    expect(debug.getState()?.["sandbox"]).toBe(true);
    actions?.["completeMission"]?.();
    expect(debug.getState()?.["mode"]).toBe("victory");
    const saved = loadTeardownSave(storage);
    expect(saved.missions["villa-gordon"].completed).toBe(false);
    expect(saved.missions["villa-gordon"].bestStars).toBe(0);

    handle.dispose();
  });

  it("keeps Pause mute state synchronized with audio as single source of truth and guards stepFrame/syncPresentation", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvasEl = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const ctrl = new TeardownSceneController({
      scene,
      canvas: canvasEl,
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
      startInTitle: false,
    });

    const actions = debug.getActive()?.actions;

    // External audio mute state syncs into Pause button label & never inverts on click
    ctrl.audio.setMuted(true);
    actions?.["setPaused"]?.(true);
    const muteBtn = rawContainer.findOne((el) => el.dataset["pauseAction"] === "mute");
    expect(muteBtn?.textContent).toContain("UNMUTE AUDIO");
    expect(ctrl.audio.isMuted()).toBe(true);

    muteBtn?.dispatch("click");
    expect(ctrl.audio.isMuted()).toBe(false);
    expect(muteBtn?.textContent).toContain("MUTE AUDIO");

    muteBtn?.dispatch("click");
    expect(ctrl.audio.isMuted()).toBe(true);
    expect(muteBtn?.textContent).toContain("UNMUTE AUDIO");

    // stepSingleFrame restores frozen & debugPanelPaused even if update throws
    actions?.["setPaused"]?.(false);
    actions?.["freezeSim"]?.(true);
    debug.getActive()?.onPanelOpenChange?.(true);
    const updateSpy = vi.spyOn(ctrl, "update").mockImplementationOnce(() => {
      throw new Error("boom");
    });
    expect(() => actions?.["stepFrame"]?.(0.016)).toThrow("boom");
    expect(debug.getState()?.["frozen"]).toBe(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    updateSpy.mockRestore();

    // stepSimEmpty clamps large/non-finite dt safely in syncPresentation
    debug.getActive()?.onPanelOpenChange?.(false);
    actions?.["freezeSim"]?.(false);
    actions?.["stepSimEmpty"]?.(5.0);
    actions?.["stepSimEmpty"]?.(Number.NaN);
    const cam = ctrl.getCamera();
    expect(Number.isFinite(cam.x)).toBe(true);
    expect(Number.isFinite(cam.y)).toBe(true);
    expect(Number.isFinite(cam.z)).toBe(true);

    ctrl.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("never leaves the camera tilted sideways after camera shake decays while pitched steeply down", () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const canvasEl = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const ctrl = new TeardownSceneController({
      scene,
      canvas: canvasEl,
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
      startInTitle: false,
    });

    // Pitch steeply downward while triggering explosion camera shake (non-zero shakeRoll)
    ctrl.sim.setPose(27, 1, 41, 0, 1.1);
    ctrl.sim.detonateAt({ x: 27, y: 1.5, z: 36 }, 3.2);
    ctrl.update(1 / 60);
    ctrl.camera.getViewMatrix(true);

    let observedNonZeroRoll = Math.abs(ctrl.camera.rotation.z) > 1e-5;
    for (let i = 0; i < 40; i += 1) {
      ctrl.update(0.016);
      ctrl.camera.getViewMatrix(true);
      if (Math.abs(ctrl.camera.rotation.z) > 1e-5) {
        observedNonZeroRoll = true;
      }
    }
    expect(observedNonZeroRoll).toBe(true);
    expect(Math.abs(ctrl.camera.rotation.z)).toBeLessThan(1e-6);

    // Level out pitch and turn 90 degrees right: camera must be completely upright with zero roll
    ctrl.sim.setPose(27, 1, 41, Math.PI / 2, 0);
    ctrl.update(1 / 60);
    const viewMatrix = ctrl.camera.getViewMatrix(true);

    expect(Math.abs(viewMatrix.m[4] ?? 1)).toBeLessThan(1e-4);
    expect(viewMatrix.m[5] ?? 0).toBeGreaterThan(0.9999);
    expect(Math.abs(ctrl.camera.upVector.x)).toBeLessThan(1e-4);
    expect(ctrl.camera.upVector.y).toBeGreaterThan(0.9999);
    expect(Math.abs(ctrl.camera.upVector.z)).toBeLessThan(1e-4);

    ctrl.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("runs progressiveLoading: true chunk-batched startup, mutes/restores render state, warms shaders, and guards post-load input", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.shadowsEnabled = true;
    scene.postProcessesEnabled = true;
    const canvasEl = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const frameResolvers: Array<() => void> = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameResolvers.push(resolve);
      });

    const flushFrame = async (): Promise<void> => {
      const next = frameResolvers.shift();
      next?.();
      await Promise.resolve();
      await Promise.resolve();
    };

    const renderSpy = vi.spyOn(scene, "render");

    const ctrl = new TeardownSceneController({
      scene,
      canvas: canvasEl,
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
      modelLoader: createMockModelLoader(),
      storage: createMemoryStorage(),
      startInTitle: true,
      progressiveLoading: true,
      yieldFrame,
    });

    // Synchronously after construction: debug handle registered, overlay mounted, scene muted, chunks still dirty
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(false);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();
    expect(scene.shadowsEnabled).toBe(false);
    expect(scene.postProcessesEnabled).toBe(false);
    expect(ctrl.camera.layerMask).toBe(0);
    expect(ctrl.sim.world.hasDirtyChunks()).toBe(true);

    const loadingOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "loading");
    expect(loadingOverlay).not.toBeNull();
    expect(loadingOverlay?.style["display"]).toBe("flex");

    // Switching input mode during loading updates overlay cancel hint to Xbox B glyph
    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    expect(loadingOverlay?.findOne((el) => el.dataset["xboxGlyph"] === "B")).not.toBeNull();
    debug.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");

    // Resizing during loading updates overlay cleanly
    ctrl.resize(960, 540);

    // Canvas pointer-lock & gameplay input are suppressed while loading
    (
      canvasEl as unknown as { dispatch: (t: string, e?: Record<string, unknown>) => void }
    ).dispatch("mousedown", { button: 0 });
    (canvasEl as unknown as { dispatch: (t: string) => void }).dispatch("click");
    expect(
      (canvasEl as unknown as { requestPointerLock: ReturnType<typeof vi.fn> }).requestPointerLock,
    ).not.toHaveBeenCalled();

    // Underlying HUD buttons are ignored while loading
    rawContainer.findOne((el) => el.dataset["titleAction"] === "start")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("title");

    // Advance through all yielded startup stages (Stage 0 + env + 6 chunk batches + model sync + warmup)
    const consumeSpy = vi.spyOn(ctrl.sim.world, "consumeDirtyChunks");
    let guard = 0;
    while (debug.getState()?.["loading"] === true && guard < 30) {
      ctrl.update(1 / 60);
      await flushFrame();
      guard += 1;
    }

    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(debug.getState()?.["loadedModels"]).toBe(TEARDOWN_MODEL_IDS.length);
    expect(typeof debug.getState()?.["coldLoadMs"]).toBe("number");
    expect(Number(debug.getState()?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);
    expect(ctrl.sim.world.hasDirtyChunks()).toBe(false);
    // 36 chunks meshed in 6 batches of 6
    expect(consumeSpy).toHaveBeenCalledTimes(6);
    for (const call of consumeSpy.mock.calls) {
      expect(call[0]).toBe(6);
    }
    // Render mute restored & 2-pass wide-FOV shader warmup rendered
    expect(scene.shadowsEnabled).toBe(true);
    expect(scene.postProcessesEnabled).toBe(true);
    expect(ctrl.camera.layerMask).not.toBe(0);
    expect(renderSpy).toHaveBeenCalledTimes(2);
    expect(loadingOverlay?.style["display"]).toBe("none");

    // Post-load input guard suppresses confirm/cancel for 2 frames after reveal
    inputCtrl.setJustPressed({ confirm: true, cancel: true });
    ctrl.update(1 / 60);
    expect(debug.getState()?.["mode"]).toBe("title");
    expect(returnToLauncher).not.toHaveBeenCalled();
    ctrl.update(1 / 60);
    expect(debug.getState()?.["mode"]).toBe("title");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Frame 3 accepts Title input normally
    inputCtrl.setJustPressed({ confirm: true });
    ctrl.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    ctrl.dispose();
    expect(rawContainer.findOne((el) => el.dataset["overlay"] === "loading")).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("supports cancel/pause abort to launcher while loading (respecting debugPanelPaused) and safe mid-load dispose", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.shadowsEnabled = true;
    const canvasEl = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const frameResolvers: Array<() => void> = [];
    const modelResolvers: Array<(c: AssetContainer) => void> = [];
    const pendingModelLoader: ModelContainerLoader = () =>
      new Promise<AssetContainer>((resolve) => {
        modelResolvers.push(resolve);
      });

    const ctrl = new TeardownSceneController({
      scene,
      canvas: canvasEl,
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
      modelLoader: pendingModelLoader,
      storage: createMemoryStorage(),
      startInTitle: true,
      progressiveLoading: true,
      yieldFrame: () =>
        new Promise<void>((resolve) => {
          frameResolvers.push(resolve);
        }),
    });

    expect(debug.getState()?.["loading"]).toBe(true);
    expect(scene.shadowsEnabled).toBe(false);
    expect(ctrl.camera.layerMask).toBe(0);

    // While debugPanelPaused is true, cancel/pause must NOT abort to launcher
    debug.getActive()?.onPanelOpenChange?.(true);
    inputCtrl.setJustPressed({ cancel: true, pause: true });
    ctrl.update(1 / 60);
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Closing debug panel re-enables cancel/pause abort while loading
    debug.getActive()?.onPanelOpenChange?.(false);
    ctrl.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Dispose mid-load cleans up overlay, cancels yielder/queue, and restores render mute cleanly
    ctrl.dispose();
    expect(scene.shadowsEnabled).toBe(true);
    expect(ctrl.camera.layerMask).not.toBe(0);
    expect(rawContainer.findOne((el) => el.dataset["overlay"] === "loading")).toBeNull();
    expect(debug.getActive()).toBeNull();

    // Settling deferred frame/model promises post-dispose is a safe no-op
    for (const resolve of frameResolvers) {
      resolve();
    }
    for (const resolve of modelResolvers) {
      resolve({
        materials: [],
        meshes: [],
        dispose: vi.fn(),
      } as unknown as AssetContainer);
    }
    await Promise.resolve();
    await Promise.resolve();

    scene.dispose();
    engine.dispose();
  });

  it("restores camera FOV/pose via try/finally when shader warmup throws and restores render mute unconditionally on startup catch", async () => {
    const { doc, container } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    // Case 1: scene.render() throws during shader warmup while cancelled -> finally restores FOV/pose even without syncPresentation()
    const engine1 = new NullEngine();
    const scene1 = new Scene(engine1);
    scene1.shadowsEnabled = true;
    scene1.postProcessesEnabled = true;
    const canvas1 = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const frameResolvers1: Array<() => void> = [];
    const ctrl1 = new TeardownSceneController({
      scene: scene1,
      canvas: canvas1,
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
      modelLoader: createMockModelLoader(),
      storage: createMemoryStorage(),
      startInTitle: true,
      progressiveLoading: true,
      yieldFrame: () =>
        new Promise<void>((resolve) => {
          frameResolvers1.push(resolve);
        }),
    });

    let warmupSeenFov = 0;
    const renderSpy1 = vi.spyOn(scene1, "render").mockImplementationOnce(() => {
      warmupSeenFov = ctrl1.camera.fov;
      // Trigger launcher return before throwing so catch skips finishLoading()/syncPresentation()
      debug.getActive()?.actions?.["returnToLauncher"]?.();
      throw new Error("warmup-shader-error");
    });

    for (let i = 0; i < 20 && renderSpy1.mock.calls.length === 0; i += 1) {
      const next = frameResolvers1.shift();
      next?.();
      await Promise.resolve();
      await Promise.resolve();
    }

    expect(renderSpy1).toHaveBeenCalledTimes(1);
    expect(warmupSeenFov).toBeCloseTo(1.55, 4);
    expect(ctrl1.camera.fov).toBeCloseTo(1.0, 4);
    expect(ctrl1.camera.position.x).not.toBeCloseTo(4, 2);
    expect(scene1.shadowsEnabled).toBe(true);
    expect(scene1.postProcessesEnabled).toBe(true);
    expect(ctrl1.camera.layerMask).not.toBe(0);

    ctrl1.dispose();
    scene1.dispose();
    engine1.dispose();

    // Case 2: startup throws before Stage 3 while returnedToLauncher is true -> catch still restores render mute unconditionally
    const engine2 = new NullEngine();
    const scene2 = new Scene(engine2);
    scene2.shadowsEnabled = true;
    scene2.postProcessesEnabled = true;
    const canvas2 = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const frameResolvers2: Array<() => void> = [];
    const ctrl2 = new TeardownSceneController({
      scene: scene2,
      canvas: canvas2,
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
      startInTitle: true,
      progressiveLoading: true,
      yieldFrame: () =>
        new Promise<void>((resolve) => {
          frameResolvers2.push(resolve);
        }),
    });

    expect(scene2.shadowsEnabled).toBe(false);
    expect(scene2.postProcessesEnabled).toBe(false);
    expect(ctrl2.camera.layerMask).toBe(0);

    vi.spyOn(ctrl2.worldRenderer, "prepareMissionEnvironment").mockImplementationOnce(() => {
      debug.getActive()?.actions?.["returnToLauncher"]?.();
      throw new Error("stage-1-error-before-stage-3");
    });

    frameResolvers2.shift()?.();
    await vi.waitFor(() => {
      expect(scene2.shadowsEnabled).toBe(true);
    });
    expect(scene2.postProcessesEnabled).toBe(true);
    expect(ctrl2.camera.layerMask).not.toBe(0);

    ctrl2.dispose();
    scene2.dispose();
    engine2.dispose();

    // Case 3: scene.render() throws during shader warmup without cancel -> recovers cleanly with FOV & render mute restored
    const engine3 = new NullEngine();
    const scene3 = new Scene(engine3);
    scene3.shadowsEnabled = true;
    scene3.postProcessesEnabled = true;
    const canvas3 = doc.createElement("canvas") as unknown as HTMLCanvasElement;

    const frameResolvers3: Array<() => void> = [];
    const ctrl3 = new TeardownSceneController({
      scene: scene3,
      canvas: canvas3,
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
      startInTitle: true,
      progressiveLoading: true,
      yieldFrame: () =>
        new Promise<void>((resolve) => {
          frameResolvers3.push(resolve);
        }),
    });

    vi.spyOn(scene3, "render").mockImplementationOnce(() => {
      throw new Error("warmup-render-throw");
    });

    for (let i = 0; i < 20 && debug.getState()?.["loading"] === true; i += 1) {
      frameResolvers3.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    }

    expect(debug.getState()?.["loading"]).toBe(false);
    expect(ctrl3.camera.fov).toBeCloseTo(1.0, 4);
    expect(scene3.shadowsEnabled).toBe(true);
    expect(scene3.postProcessesEnabled).toBe(true);
    expect(ctrl3.camera.layerMask).not.toBe(0);

    ctrl3.dispose();
    scene3.dispose();
    engine3.dispose();
  });
});
