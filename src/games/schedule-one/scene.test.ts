import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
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
import {
  CURFEW_START_MINUTE,
  DUSK_START_MINUTE,
  EYE_HEIGHT_CROUCH,
  EYE_HEIGHT_SKATEBOARD,
  EYE_HEIGHT_STAND,
  GAME_ID,
  PLAYER_RADIUS,
} from "./constants.ts";
import { mountScheduleOne } from "./index.ts";
import { SCHEDULE_ONE_MODEL_IDS } from "./modelCatalog.ts";
import { getCustomerSpotById, resolvePlayerCollision } from "./townLayout.ts";
import { ScheduleOneWorldBuilder } from "./worldBuilder.ts";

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

function createMockModelLoader(): {
  readonly loader: ModelContainerLoader;
  readonly createdMaterials: PBRMaterial[];
} {
  const createdMaterials: PBRMaterial[] = [];
  const loader: ModelContainerLoader = (_source: string | ArrayBufferView, targetScene: Scene) => {
    const mat = new PBRMaterial("mock-s1-pbr", targetScene);
    mat.usePhysicalLightFalloff = true;
    createdMaterials.push(mat);

    const mesh = new Mesh("mock-s1-mesh", targetScene);
    mesh.material = mat;
    mesh.isPickable = true;

    const container = {
      materials: [mat],
      meshes: [mesh],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("Root"), targetScene);
        const childMesh = new Mesh(nameFn("Child"), targetScene);
        childMesh.parent = rootNode;
        childMesh.isPickable = true;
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
  return { loader, createdMaterials };
}

describe("mountScheduleOne headless NullEngine integration", () => {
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

  it("mounts with NullEngine, exercises full debug controls/actions, camera smoothing, input stepping, and disposes cleanly", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    const handle = mountScheduleOne(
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

    const initialState = debug.getState();
    expect(initialState?.["runtime"]).toBe("babylon");
    expect(initialState?.["mode"]).toBe("title");
    expect(initialState?.["loading"]).toBe(false);
    expect(initialState?.["loadingProgress"]).toBe(1);
    expect(initialState?.["coldLoadMs"]).toBeNull();
    expect(initialState?.["totalModels"]).toBe(SCHEDULE_ONE_MODEL_IDS.length);
    expect(initialState?.["modelsReady"]).toBe(true);
    expect(Number(initialState?.["activeLights"])).toBeLessThanOrEqual(4);
    expect(rawContainer.findOne((el) => el.dataset["overlay"] === "loading")).toBeNull();

    // Step title orbit camera
    debug.invoke("stepFrame");

    // Start game via synthetic confirm press
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Walk forward + aim + crouch + jump + hotbar cycle
    const startCamera = debug.getState()?.["camera"] as { y: number; yaw: number };
    expect(startCamera.y).toBeCloseTo(EYE_HEIGHT_STAND, 1);

    inputCtrl.setAxes({ moveY: -1, aimX: 0.6, aimY: -0.2 });
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    inputCtrl.setAxes({});

    // Crouch lowers camera eye height smoothly
    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    for (let i = 0; i < 20; i += 1) {
      debug.invoke("stepFrame");
    }
    const crouchCam = debug.getState()?.["camera"] as { y: number };
    expect(crouchCam.y).toBeLessThan(EYE_HEIGHT_STAND - 0.2);
    expect(crouchCam.y).toBeGreaterThanOrEqual(EYE_HEIGHT_CROUCH - 0.05);

    // Uncrouch & jump
    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ actionPrimary: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});

    // Cycle hotbar via bumpers and canvas wheel
    const initialSlot = Number(debug.getState()?.["selectedSlot"]);
    inputCtrl.setJustPressed({ bumperRight: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["selectedSlot"]).toBe((initialSlot + 1) % 8);
    inputCtrl.setJustPressed({});

    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();
    canvas?.dispatch("wheel", { deltaY: 120 });
    expect(debug.getState()?.["selectedSlot"]).toBe((initialSlot + 2) % 8);

    // Debug controls & actions coverage
    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();

    debug.invoke("grantCash");
    expect(Number(debug.getState()?.["cash"])).toBeGreaterThanOrEqual(400);

    debug.invoke("advanceGrowth");
    debug.invoke("setMorning");
    expect(debug.getState()?.["dayPhase"]).toBe("morning");
    debug.invoke("setAfternoon");
    expect(debug.getState()?.["dayPhase"]).toBe("afternoon");
    debug.invoke("setDusk");
    expect(debug.getState()?.["dayPhase"]).toBe("dusk");
    debug.invoke("setNightCurfew");
    expect(debug.getState()?.["dayPhase"]).toBe("night");
    expect(debug.getState()?.["isCurfew"]).toBe(true);

    // Teleport presets & numeric coordinates
    expect(actions?.["teleportTo"]?.("taco-ticklers")).toBe(true);
    expect(debug.getState()?.["zone"]).toBe("TACO TICKLERS PLAZA");
    expect(actions?.["teleportTo"]?.("gas-mart")).toBe(true);
    expect(actions?.["teleportTo"]?.("invalid-preset")).toBe(false);
    expect(actions?.["teleportTo"]?.(-34.5, -4.0, -2.54, -0.06)).toBe(true);
    actions?.["setPose"]?.(-23.5, 0, -3.5, 0.5, -0.1);
    expect(debug.getState()?.["playerX"]).toBe(-23.5);

    // Skateboard equip raises camera height & FOV
    debug.invoke("equipSkateboard");
    expect(debug.getState()?.["ownsSkateboard"]).toBe(true);
    expect(debug.getState()?.["ridingSkateboard"]).toBe(true);
    const skateCam = debug.getState()?.["camera"] as { y: number; fov: number };
    expect(skateCam.y).toBeCloseTo(EYE_HEIGHT_SKATEBOARD, 1);
    expect(skateCam.fov).toBeGreaterThan(1.0);
    expect(inputCtrl.rumble).toHaveBeenCalled();

    // Skateboard ollie + cruising
    inputCtrl.setAxes({ moveY: -1 });
    inputCtrl.setHeld({ triggerLeft: true });
    inputCtrl.setJustPressed({ actionPrimary: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    inputCtrl.setHeld({});
    inputCtrl.setAxes({});

    // Spawn deal, trigger all comedic NPC mutations, trigger police states & day summary
    debug.invoke("spawnDeal");
    actions?.["triggerMutation"]?.("trent-sherman", [
      "spicy",
      "glowing",
      "anti-gravity",
      "cyclopean",
    ]);
    actions?.["triggerMutation"]?.("jessi-waters", [
      "explosive",
      "balding",
      "calorie-dense",
      "bright-eyed",
      "energizing",
      "gingeritis",
    ]);
    debug.invoke("stepFrame");

    actions?.["triggerPolice"]?.("suspicious");
    debug.invoke("stepFrame");
    actions?.["triggerPolice"]?.("searching");
    debug.invoke("stepFrame");
    debug.invoke("triggerPolice");
    expect(debug.getState()?.["policeWantedLevel"]).toBe(2);
    actions?.["triggerPolice"]?.("patrol");
    expect(debug.getState()?.["policeWantedLevel"]).toBe(0);

    // Pause, freeze, input mode & debugPanelPaused preservation across resetRun
    debug.invoke("togglePause");
    expect(debug.getState()?.["mode"]).toBe("paused");
    actions?.["setInputMode"]?.("gamepad");
    expect(debug.getState()?.["inputMode"]).toBe("gamepad");
    actions?.["setInputMode"]?.("keyboard");
    expect(debug.getState()?.["inputMode"]).toBe("keyboard");
    actions?.["setInputMode"]?.(null);
    debug.invoke("togglePause");
    expect(debug.getState()?.["mode"]).toBe("playing");

    debug.invoke("freezeSim", true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    debug.invoke("freezeSim", false);

    debug.getActive()?.onPanelOpenChange?.(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    debug.invoke("resetRun");
    // debugPanelPaused MUST be preserved across Debug Panel "Reset Run"!
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(false);

    // Day summary
    debug.invoke("triggerDaySummary");
    expect(debug.getState()?.["mode"]).toBe("day-summary");

    // Return to launcher
    debug.invoke("returnToLauncher");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Dispose cleans up everything idempotently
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

  it("handles pointer lock acquisition, mouse look, overlay auto-unlock, Esc pause, and pointerlockerror", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();

    const handle = mountScheduleOne(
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

    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();

    // Acquire pointer lock on click
    canvas?.dispatch("mousedown", { button: 0 });
    canvas?.dispatch("click");
    expect(canvas?.requestPointerLock).toHaveBeenCalledTimes(1);

    // Simulate browser granting pointer lock
    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["pointerLocked"]).toBe(true);

    // Mouse movement rotates player yaw when locked
    const yawBefore = Number(debug.getState()?.["playerYaw"]);
    doc.dispatch("mousemove", { movementX: 80, movementY: 20 });
    debug.invoke("stepFrame");
    const yawAfter = Number(debug.getState()?.["playerYaw"]);
    expect(yawAfter).not.toBe(yawBefore);

    // Opening Phone intentionally releases pointer lock WITHOUT pausing
    debug.invoke("openPhone");
    expect(doc.exitPointerLock).toHaveBeenCalled();
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["activeOverlay"]).toBe("phone");

    // Close phone, re-lock, then simulate user pressing Esc (unintentional unlock) -> pauses!
    debug.getActive()?.actions?.["closePhone"]?.();
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");
    doc.pointerLockElement = null;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["mode"]).toBe("paused");

    // Resume & test pointerlockerror clears lock without throwing
    debug.invoke("togglePause");
    doc.dispatch("pointerlockerror");
    expect(debug.getState()?.["mode"]).toBe("playing");

    handle.dispose();
  });

  it("wires every HUD overlay callback (Phone, Shop, Mixing, Packaging, ATM, Dialogue, Pause, Day Summary)", () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountScheduleOne(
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
        startInMenu: true,
      },
    );

    const actions = debug.getActive()?.actions;

    // 1. Click Start on Title overlay
    const titleStartBtn = rawContainer.findOne((el) => el.dataset["titleOption"] === "0");
    expect(titleStartBtn).not.toBeNull();
    titleStartBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    // 2. Click hotbar slot & open phone via Phone tile
    const slot3 = rawContainer.findOne((el) => el.dataset["hotbarSlot"] === "3");
    slot3?.dispatch("click");
    expect(debug.getState()?.["selectedSlot"]).toBe(3);

    const phoneTile = rawContainer.findOne((el) => el.dataset["hudAction"] === "open-phone");
    phoneTile?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("phone");

    // 3. Phone tabs & interactions (Messages -> Counter-Offer + Accept, Products, Supplier, Map, Empire)
    const counterPlusBtn = rawContainer.findOne(
      (el) => el.tagName === "BUTTON" && el.textContent === "+$5",
    );
    counterPlusBtn?.dispatch("click");
    const acceptBtn = rawContainer.findOne((el) => el.dataset["phoneDealAction"] === "0");
    expect(acceptBtn).not.toBeNull();
    acceptBtn?.dispatch("click");

    const supplierTab = rawContainer.findOne((el) => el.dataset["phoneTab"] === "supplier");
    supplierTab?.dispatch("click");
    const ogSeedCard = rawContainer.findOne((el) => el.dataset["supplierSeed"] === "og-kush");
    const orderSeedBtn = ogSeedCard?.findOne((el) => el.tagName === "BUTTON");
    orderSeedBtn?.dispatch("click");

    actions?.["setPhoneTab"]?.("products");
    const pricePlusBtn = rawContainer.findOne(
      (el) => el.tagName === "BUTTON" && el.textContent === "+$5",
    );
    pricePlusBtn?.dispatch("click");
    const listToggleBtn = rawContainer.findOne(
      (el) => el.tagName === "BUTTON" && (el.textContent === "LISTED" || el.textContent === "LIST"),
    );
    listToggleBtn?.dispatch("click");
    listToggleBtn?.dispatch("click");

    actions?.["setPhoneTab"]?.("map");
    actions?.["setPhoneTab"]?.("empire");

    const closePhoneBtn = rawContainer.findOne((el) => el.dataset["phoneAction"] === "close");
    closePhoneBtn?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // 4. Shop overlay: grant cash and buy Lenny's Soil
    actions?.["grantCash"]?.(800, 200);
    actions?.["openShop"]?.();
    const soilRow = rawContainer.findOne((el) => el.dataset["shopItem"] === "shop-soil-basic");
    const buySoilBtn = soilRow?.findOne((el) => el.tagName === "BUTTON");
    expect(buySoilBtn).not.toBeNull();
    buySoilBtn?.dispatch("click");
    const closeStationBtn = rawContainer.findOne((el) => el.dataset["modalAction"] === "close");
    expect(closeStationBtn).not.toBeNull();
    closeStationBtn?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // 5. Harvest mature pots so player has buds, then mix & package via HUD buttons
    actions?.["advanceGrowth"]?.(1.0);
    actions?.["setPose"]?.(-38.6, 0, -6.6, Math.PI, -0.2);
    // Clear interactLockUntilRelease with one idle frame
    debug.invoke("stepFrame");
    // Hold interact on mature pot to harvest buds into hotbar
    inputCtrl.setHeld({ triggerRight: true });
    for (let i = 0; i < 45; i += 1) {
      debug.invoke("stepFrame");
    }
    inputCtrl.setHeld({});

    actions?.["openMixing"]?.();
    const mixBtn = rawContainer.findOne((el) => el.dataset["stationAction"] === "mix");
    mixBtn?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["modalAction"] === "close")?.dispatch("click");

    actions?.["openPackaging"]?.();
    const packBtn = rawContainer.findOne((el) => el.dataset["stationAction"] === "package");
    packBtn?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["modalAction"] === "close")?.dispatch("click");

    // 6. ATM overlay deposit & withdraw clicks
    actions?.["openAtm"]?.();
    rawContainer.findOne((el) => el.dataset["atmOption"] === "0")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["atmOption"] === "3")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["modalAction"] === "close")?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // 7. Street dialogue with Trent Sherman (complete the accepted deal!)
    const trentSpot = getCustomerSpotById("spot-motel-courtyard");
    actions?.["setTime"]?.(CURFEW_START_MINUTE + 30);
    actions?.["setPose"]?.(trentSpot.x - 1.2, 0, trentSpot.z, Math.PI / 2, 0);
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ actionSecondary: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["activeOverlay"]).toBe("dialogue");
    rawContainer.findOne((el) => el.dataset["dialogueOption"] === "0")?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("none");
    expect(inputCtrl.rumble).toHaveBeenCalled();

    // 8. Day Summary dismiss button
    actions?.["triggerDaySummary"]?.();
    expect(debug.getState()?.["mode"]).toBe("day-summary");
    const dismissSummaryBtn = rawContainer.findOne(
      (el) => el.dataset["summaryAction"] === "continue",
    );
    dismissSummaryBtn?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["day"]).toBe(2);

    // 9. Pause menu buttons: Resume & Save/Exit to Launcher
    actions?.["setPaused"]?.(true);
    rawContainer.findOne((el) => el.dataset["pauseOption"] === "0")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    actions?.["setPaused"]?.(true);
    rawContainer.findOne((el) => el.dataset["pauseOption"] === "2")?.dispatch("click");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    handle.dispose();
  });

  it("upgrades all 12 compiled .glb models asynchronously via a mock loader and syncs viewmodels", async () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const { loader, createdMaterials } = createMockModelLoader();

    const handle = mountScheduleOne(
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
        modelLoader: loader,
        storage: createMemoryStorage(),
        startInMenu: false,
      },
    );

    // Wait for async mock model loads to resolve and invoke onAllLoaded()
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const state = debug.getState();
    expect(state?.["modelsReady"]).toBe(true);
    expect(state?.["loadedModels"]).toBe(SCHEDULE_ONE_MODEL_IDS.length);
    expect(createdMaterials.length).toBe(SCHEDULE_ONE_MODEL_IDS.length);
    for (const mat of createdMaterials) {
      expect(mat.usePhysicalLightFalloff).toBe(false);
    }

    // Cycle through all 8 hotbar slots + phone + skateboard viewmodels while dusk/night lighting syncs
    debug.getActive()?.actions?.["setTime"]?.(DUSK_START_MINUTE);
    for (let s = 0; s < 8; s += 1) {
      inputCtrl.setJustPressed({ bumperRight: true });
      debug.invoke("stepFrame");
    }
    inputCtrl.setJustPressed({});

    debug.getActive()?.actions?.["equipSkateboard"]?.(true);
    debug.invoke("stepFrame");
    debug.getActive()?.actions?.["openPhone"]?.("messages");
    debug.invoke("stepFrame");
    debug.getActive()?.actions?.["clearToast"]?.();

    handle.dispose();
  });

  it("syncs Mixing/Packaging HUD clicks into simulation state, blocks hotbar-click world bleed, and keeps teleport presets collision-free", () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();

    const handle = mountScheduleOne(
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

    const actions = debug.getActive()?.actions;

    // 1. Every named teleport preset must land strictly collision-free!
    const presets = [
      "grow-room",
      "motel",
      "motel-bed",
      "skate-park",
      "taco-ticklers",
      "gas-mart",
      "atm",
      "sweatshop",
      "dead-drop",
      "trent",
      "overpass",
    ] as const;
    for (const preset of presets) {
      expect(actions?.["teleportTo"]?.(preset)).toBe(true);
      const st = debug.getState();
      const px = Number(st?.["playerX"]);
      const pz = Number(st?.["playerZ"]);
      const resolved = resolvePlayerCollision(px, pz, PLAYER_RADIUS, false);
      expect(
        Math.hypot(resolved.x - px, resolved.z - pz),
        `Preset ${preset} collided`,
      ).toBeLessThan(0.01);
    }

    // 2. Clicking a HUD hotbar slot while facing the Motel Bed must NOT trigger sleep on MouseLeft!
    actions?.["teleportTo"]?.("motel-bed");
    debug.invoke("stepFrame");
    const slot2 = rawContainer.findOne((el) => el.dataset["hotbarSlot"] === "2");
    slot2?.dispatch("click");
    inputCtrl.setJustPressed({ triggerRight: true });
    inputCtrl.setHeld({ triggerRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    inputCtrl.setHeld({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // 3. Clicking Packaging mode ("jar") syncs into sim so pressing Confirm uses Jar mode!
    actions?.["openPackaging"]?.();
    const jarModeBtn = rawContainer.findOne((el) => el.dataset["packMode"] === "jar");
    expect(jarModeBtn).not.toBeNull();
    jarModeBtn?.dispatch("click");
    const packBtn = rawContainer.findOne((el) => el.dataset["stationAction"] === "package");
    expect(packBtn?.textContent).toContain("JAR");

    handle.dispose();
  });

  it("keeps smartphone body DOM intact across clock ticks while updating phone status clock (H3)", () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();

    const handle = mountScheduleOne(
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

    const actions = debug.getActive()?.actions;
    actions?.["setTime"]?.(480); // 8:00 AM
    actions?.["spawnDeal"]?.("trent-sherman");
    actions?.["openPhone"]?.("messages");

    const phoneClockEl = rawContainer.findOne((el) => el.dataset["phoneField"] === "clock");
    const acceptBtnBefore = rawContainer.findOne((el) => el.dataset["phoneDealAction"] === "0");
    expect(phoneClockEl).not.toBeNull();
    expect(acceptBtnBefore).not.toBeNull();
    const clockBefore = phoneClockEl?.textContent;

    // Advance clock multiple ticks while smartphone remains open
    actions?.["setTime"]?.(485); // 8:05 AM
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");

    const acceptBtnAfter = rawContainer.findOne((el) => el.dataset["phoneDealAction"] === "0");
    expect(phoneClockEl?.textContent).not.toBe(clockBefore);
    expect(phoneClockEl?.textContent).toContain("8:05");
    // Exact same DOM button node must survive clock ticks without teardown/rebuild!
    expect(acceptBtnAfter).toBe(acceptBtnBefore);

    handle.dispose();
  });

  it("ignores non-finite mousemove deltas without poisoning player yaw or pitch (M2)", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();

    const handle = mountScheduleOne(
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

    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();

    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");

    const yawBefore = Number(debug.getState()?.["playerYaw"]);
    const pitchBefore = Number(debug.getState()?.["playerPitch"]);

    doc.dispatch("mousemove", { movementX: undefined, movementY: undefined });
    doc.dispatch("mousemove", { movementX: Number.NaN, movementY: 12 });
    doc.dispatch("mousemove", {
      movementX: Number.POSITIVE_INFINITY,
      movementY: Number.NEGATIVE_INFINITY,
    });
    debug.invoke("stepFrame");

    const yawAfter = Number(debug.getState()?.["playerYaw"]);
    const pitchAfter = Number(debug.getState()?.["playerPitch"]);
    expect(Number.isFinite(yawAfter)).toBe(true);
    expect(Number.isFinite(pitchAfter)).toBe(true);
    expect(yawAfter).toBe(yawBefore);
    expect(pitchAfter).toBe(pitchBefore);

    handle.dispose();
  });

  it("resets worldBuilder on worldRevision change and guards async requestPointerLock after dispose (M6)", async () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const resetSpy = vi.spyOn(ScheduleOneWorldBuilder.prototype, "resetForWorldRevision");

    const handle = mountScheduleOne(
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

    const actions = debug.getActive()?.actions;
    const revBefore = Number(debug.getState()?.["worldRevision"]);

    // Advance frames, then reset empire (worldRevision increments)
    debug.invoke("stepFrame");
    actions?.["resetRun"]?.();

    const revAfter = Number(debug.getState()?.["worldRevision"]);
    expect(revAfter).toBeGreaterThan(revBefore);
    expect(resetSpy).toHaveBeenCalledTimes(1);
    resetSpy.mockRestore();

    // Deferred requestPointerLock promise rejecting/resolving AFTER dispose must not throw
    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();
    const deferred: { reject: ((reason?: unknown) => void) | null } = { reject: null };
    canvas?.requestPointerLock.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          deferred.reject = reject;
        }),
    );
    canvas?.dispatch("click");
    handle.dispose();

    expect(deferred.reject).not.toBeNull();
    deferred.reject?.(new Error("pointer lock rejected after unmount"));
    await Promise.resolve();
    await Promise.resolve();
  });

  it("runs staged progressiveLoading lifecycle, mutes/restores render pass, enforces post-load guard & idempotent deferBuild", async () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const { loader } = createMockModelLoader();
    const worldBuildSpy = vi.spyOn(ScheduleOneWorldBuilder.prototype, "build");

    const frameResolvers: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameResolvers.push(resolve);
      });
    const flushOneYield = async (): Promise<void> => {
      const next = frameResolvers.shift();
      next?.();
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    const handle = mountScheduleOne(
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
        modelLoader: loader,
        storage: createMemoryStorage(),
        startInMenu: true,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    // Synchronously after mount: overlay visible, debug registered, deferBuild active
    const overlayEl = rawContainer.findOne((el) => el.dataset["overlay"] === "loading");
    expect(overlayEl).not.toBeNull();
    expect(overlayEl?.style["display"]).toBe("flex");

    const stateAtFrame0 = debug.getState();
    expect(stateAtFrame0?.["loading"]).toBe(true);
    expect(stateAtFrame0?.["modelsReady"]).toBe(false);
    expect(stateAtFrame0?.["coldLoadMs"]).toBeNull();
    expect(Number(stateAtFrame0?.["activeLights"])).toBeLessThanOrEqual(4);
    expect((stateAtFrame0?.["entities"] as { potCount: number }).potCount).toBe(0);
    expect(worldBuildSpy).not.toHaveBeenCalled();

    // Confirm / canvas click / HUD button clicks / wheel ignored while loading
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("title");

    rawContainer.findOne((el) => el.dataset["titleOption"] === "0")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("title");

    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    canvas?.dispatch("mousedown", { button: 0 });
    canvas?.dispatch("click");
    expect(canvas?.requestPointerLock).not.toHaveBeenCalled();

    // Input mode switches loading hint between Xbox B and keyboard Esc
    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    const hintsEl = overlayEl?.findOne((el) => el.dataset["loadingField"] === "hints");
    expect(hintsEl?.findOne((el) => el.dataset["xboxGlyph"] === "B")).not.toBeNull();
    debug.getActive()?.actions?.["setInputMode"]?.("keyboard");
    expect(hintsEl?.textContent).toContain("Esc");

    // Step through Stage 0 -> Stage 1 -> Stage 2 -> Stage 3 -> reveal
    for (let step = 0; step < 8 && debug.getState()?.["loading"] === true; step += 1) {
      await flushOneYield();
    }

    const readyState = debug.getState();
    expect(readyState?.["loading"]).toBe(false);
    expect(readyState?.["loadingProgress"]).toBe(1);
    expect(readyState?.["modelsReady"]).toBe(true);
    expect(readyState?.["loadedModels"]).toBe(SCHEDULE_ONE_MODEL_IDS.length);
    expect(typeof readyState?.["coldLoadMs"]).toBe("number");
    expect(Number(readyState?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);
    expect(Number(readyState?.["activeLights"])).toBeLessThanOrEqual(4);
    expect((readyState?.["entities"] as { potCount: number }).potCount).toBeGreaterThan(0);
    expect(overlayEl?.style["display"]).toBe("none");
    expect(worldBuildSpy).toHaveBeenCalledTimes(1);

    // Exact title camera FOV restored after 2-pass wide-FOV shader warmup
    const camAfterWarmup = readyState?.["camera"] as { fov: number };
    expect(camAfterWarmup.fov).toBeCloseTo(0.94, 2);

    // Post-load input guard suppresses Frame 1 & Frame 2 confirm presses, allows Frame 3
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("title");
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("title");
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    worldBuildSpy.mockRestore();
    handle.dispose();
  });

  it("aborts to launcher on cancel/pause while loading, halts startup & model queue before dispose, and cleans up mid-load dispose", async () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const worldBuildSpy = vi.spyOn(ScheduleOneWorldBuilder.prototype, "build");
    const refreshModelsSpy = vi.spyOn(ScheduleOneWorldBuilder.prototype, "refreshCompiledModels");

    const pendingModelResolvers: (() => void)[] = [];
    const slowLoader = vi.fn<ModelContainerLoader>(
      (_source, targetScene) =>
        new Promise<AssetContainer>((resolve) => {
          pendingModelResolvers.push(() => {
            const mesh = new Mesh("slow-s1-mesh", targetScene);
            resolve({
              materials: [],
              meshes: [mesh],
              instantiateModelsToScene: (nameFn: (n: string) => string) => {
                const root = new TransformNode(nameFn("Root"), targetScene);
                return {
                  rootNodes: [root],
                  animationGroups: [],
                  dispose: () => {
                    root.dispose();
                  },
                };
              },
              dispose: () => {
                mesh.dispose();
              },
            } as unknown as AssetContainer);
          });
        }),
    );

    const frameResolvers: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameResolvers.push(resolve);
      });

    const handle = mountScheduleOne(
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
        modelLoader: slowLoader,
        storage: createMemoryStorage(),
        startInMenu: true,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    expect(debug.getState()?.["loading"]).toBe(true);
    expect(rawContainer.findOne((el) => el.dataset["overlay"] === "loading")).not.toBeNull();

    // Advance past Stage 0 so Stage 1 builds world and launches the 6-wide model queue
    frameResolvers.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(worldBuildSpy).toHaveBeenCalledTimes(1);
    expect(slowLoader).toHaveBeenCalledTimes(6);
    expect(pendingModelResolvers.length).toBe(6);
    refreshModelsSpy.mockClear();

    // When debug panel is open, cancel/pause while loading must NOT exit to launcher
    debug.getActive()?.onPanelOpenChange?.(true);
    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Close debug panel: cancel/pause while loading triggers returnToLauncher once and immediately
    // cancels frameYielder + active model queue BEFORE dispose() is ever called!
    debug.getActive()?.onPanelOpenChange?.(false);
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Settle all in-flight promises BEFORE dispose(): remaining queued models (7..12),
    // entities3d.build(), refreshCompiledModels(), and reveal MUST NOT execute.
    for (const resolveFrame of frameResolvers.splice(0)) {
      resolveFrame();
    }
    for (const resolveModel of pendingModelResolvers.splice(0)) {
      resolveModel();
    }
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(slowLoader).toHaveBeenCalledTimes(6);
    expect(refreshModelsSpy).not.toHaveBeenCalled();
    expect((debug.getState()?.["entities"] as { potCount: number }).potCount).toBe(0);
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(false);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(rawContainer.findOne((el) => el.dataset["overlay"] === "loading")).toBeNull();

    // Resolving any lingering promises AFTER dispose must not throw
    for (const resolveFrame of frameResolvers) {
      resolveFrame();
    }
    for (const resolveModel of pendingModelResolvers) {
      resolveModel();
    }
    await Promise.resolve();
    await Promise.resolve();

    worldBuildSpy.mockRestore();
    refreshModelsSpy.mockRestore();
  });

  it("halts Stage 0 startup immediately on mid-load cancel before world build or model queue start", async () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const worldBuildSpy = vi.spyOn(ScheduleOneWorldBuilder.prototype, "build");
    const slowLoader = vi.fn<ModelContainerLoader>(() => new Promise<AssetContainer>(() => {}));

    const frameResolvers: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameResolvers.push(resolve);
      });

    const handle = mountScheduleOne(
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
        modelLoader: slowLoader,
        storage: createMemoryStorage(),
        startInMenu: true,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    // Cancel immediately on Frame 0 before Stage 0 yield resolves
    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Flushing queued frame resolvers before dispose() must NOT start Stage 1 or model loading
    for (const resolveFrame of frameResolvers.splice(0)) {
      resolveFrame();
    }
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(worldBuildSpy).not.toHaveBeenCalled();
    expect(slowLoader).not.toHaveBeenCalled();
    expect(debug.getState()?.["loading"]).toBe(true);

    worldBuildSpy.mockRestore();
    handle.dispose();
  });
});
