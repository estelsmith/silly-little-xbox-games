import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../../shared/debug.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputBinding,
  type InputReader,
  type InputSnapshot,
} from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import { SludgeSquadAudio } from "./audio.ts";
import { GAME_ID, PLAYER_EYE_HEIGHT } from "./constants.ts";
import { ToxicEntitiesRenderer, VEHICLE_CAB_EYE_OFFSETS } from "./entities3d.ts";
import { mountSludgeSquad } from "./index.ts";
import { TOXIC_MODEL_IDS, ToxicModelCatalog } from "./modelCatalog.ts";
import {
  createTransparentSubMeshComparator,
  supportsGpuPostProcessing,
} from "./sceneController.ts";
import { loadProgress } from "./storage.ts";
import { ToxicViewmodelRenderer } from "./viewmodels.ts";
import { ToxicWorldRenderer } from "./worldBuilder.ts";
import { sampleTerrainHeight } from "./worldData.ts";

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

function createChannelAwareInput(): {
  readonly reader: InputReader;
  readonly rumble: ReturnType<typeof vi.fn>;
  setKeyboard(opts: {
    held?: Partial<Record<InputAction, boolean>>;
    justPressed?: Partial<Record<InputAction, boolean>>;
    moveX?: number;
    moveY?: number;
  }): void;
  setGamepad(opts: {
    connected?: boolean;
    held?: Partial<Record<InputAction, boolean>>;
    justPressed?: Partial<Record<InputAction, boolean>>;
    moveX?: number;
    moveY?: number;
    aimX?: number;
    aimY?: number;
  }): void;
  setLastActiveBinding(binding: InputBinding): void;
} {
  let kbHeld = createEmptyActionMap();
  let kbJustPressed = createEmptyActionMap();
  let kbMoveX = 0;
  let kbMoveY = 0;

  let padConnected = true;
  let padHeld = createEmptyActionMap();
  let padJustPressed = createEmptyActionMap();
  let padMoveX = 0;
  let padMoveY = 0;
  let padAimX = 0;
  let padAimY = 0;

  let lastActiveBinding: InputBinding = { kind: "gamepad", index: 0 };
  const rumble = vi.fn();
  const setMouseRightAsTriggerLeft = vi.fn();

  const buildCombinedHeld = (): Record<InputAction, boolean> => {
    const out = createEmptyActionMap();
    for (const key of Object.keys(out) as InputAction[]) {
      out[key] = kbHeld[key] || (padConnected && padHeld[key]);
    }
    return out;
  };

  const buildCombinedJustPressed = (): Record<InputAction, boolean> => {
    const out = createEmptyActionMap();
    for (const key of Object.keys(out) as InputAction[]) {
      out[key] = kbJustPressed[key] || (padConnected && padJustPressed[key]);
    }
    return out;
  };

  const getCombinedSnapshot = (): InputSnapshot => ({
    held: buildCombinedHeld(),
    justPressed: buildCombinedJustPressed(),
    moveX: Math.abs(padMoveX) > Math.abs(kbMoveX) ? padMoveX : kbMoveX,
    moveY: Math.abs(padMoveY) > Math.abs(kbMoveY) ? padMoveY : kbMoveY,
    aimX: padConnected ? padAimX : 0,
    aimY: padConnected ? padAimY : 0,
    gamepadConnected: padConnected,
  });

  const getChannelSnapshot = (binding: InputBinding): InputSnapshot => {
    if (binding.kind === "keyboard-mouse") {
      return {
        held: { ...kbHeld },
        justPressed: { ...kbJustPressed },
        moveX: kbMoveX,
        moveY: kbMoveY,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      };
    }
    if (binding.index === 0 && padConnected) {
      return {
        held: { ...padHeld },
        justPressed: { ...padJustPressed },
        moveX: padMoveX,
        moveY: padMoveY,
        aimX: padAimX,
        aimY: padAimY,
        gamepadConnected: true,
      };
    }
    return {
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    };
  };

  const reader: InputReader = {
    getSnapshot: getCombinedSnapshot,
    getChannelSnapshot,
    getConnectedGamepadIndices: () => (padConnected ? [0] : []),
    getLastActiveBinding: () => lastActiveBinding,
    isHeld: (action) => buildCombinedHeld()[action],
    justPressed: (action) => buildCombinedJustPressed()[action],
    rumble,
    setMouseRightAsTriggerLeft,
  };

  return {
    reader,
    rumble,
    setKeyboard(opts) {
      kbHeld = { ...createEmptyActionMap(), ...opts.held };
      kbJustPressed = { ...createEmptyActionMap(), ...opts.justPressed };
      kbMoveX = opts.moveX ?? 0;
      kbMoveY = opts.moveY ?? 0;
    },
    setGamepad(opts) {
      if (opts.connected !== undefined) {
        padConnected = opts.connected;
      }
      padHeld = { ...createEmptyActionMap(), ...opts.held };
      padJustPressed = { ...createEmptyActionMap(), ...opts.justPressed };
      padMoveX = opts.moveX ?? 0;
      padMoveY = opts.moveY ?? 0;
      padAimX = opts.aimX ?? 0;
      padAimY = opts.aimY ?? 0;
    },
    setLastActiveBinding(binding) {
      lastActiveBinding = binding;
    },
  };
}

function createMockModelLoader(): {
  readonly loader: ModelContainerLoader;
  readonly createdMaterials: PBRMaterial[];
} {
  const createdMaterials: PBRMaterial[] = [];
  const loader: ModelContainerLoader = (_source: string | ArrayBufferView, targetScene: Scene) => {
    const mat = new PBRMaterial("mock-tc-pbr", targetScene);
    mat.usePhysicalLightFalloff = true;
    createdMaterials.push(mat);

    const mesh = new Mesh("mock-tc-mesh", targetScene);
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

describe("mountSludgeSquad headless NullEngine integration", () => {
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

  it("mounts directly in playable Outpost Hub, navigates Barracks Terminal, plays on foot & in Maverick 4x4, and disposes cleanly", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();
    const engineRef: { current: NullEngine | null } = { current: null };

    const handle = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef.current = engine;
          return engine;
        },
        storage,
        startInTitle: true,
      },
    );

    expect(inputCtrl.setMouseRightAsTriggerLeft).toHaveBeenCalledWith(true);
    expect(debug.getActive()?.gameId).toBe(GAME_ID);

    const scene = engineRef.current?.scenes[0];
    expect(scene?.shadowsEnabled).toBe(false);
    expect(scene?.activeCamera?.maxZ).toBe(225);

    const initialState = debug.getState();
    expect(initialState?.["runtime"]).toBe("babylon");
    expect(initialState?.["mode"]).toBe("hub");
    expect(initialState?.["hubModal"]).toBe("none");
    expect(initialState?.["operationId"]).toBe("sludge-valley");
    expect(initialState?.["totalModels"]).toBe(55);
    expect(initialState?.["totalModels"]).toBe(TOXIC_MODEL_IDS.length);
    expect(initialState?.["modelsReady"]).toBe(true);
    expect(Number(initialState?.["activeLights"])).toBeLessThanOrEqual(4);

    // Step live playable Outpost Hub
    debug.invoke("stepFrame");

    // Open Barracks Mission Terminal and navigate all 3 sections (operation -> class -> deploy)
    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();
    actions?.["openBarracks"]?.();
    expect(debug.getState()?.["hubModal"]).toBe("barracks");
    expect(debug.getState()?.["barracksFocusSection"]).toBe("operation");

    // Cycle Operations right -> red-tide -> slob-blitz -> left -> red-tide
    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["operationId"]).toBe("red-tide");
    expect(loadProgress(storage).selectedOperation).toBe("red-tide");

    inputCtrl.setJustPressed({ left: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["operationId"]).toBe("sludge-valley");

    // Move down to class row and cycle classes
    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["barracksFocusSection"]).toBe("class");

    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["classId"]).toBe("operator");
    expect(loadProgress(storage).selectedClass).toBe("operator");

    inputCtrl.setJustPressed({ left: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["classId"]).toBe("strike");

    // LB/RB switches between the 4 Outpost Barracks tabs (PLAY -> CLASS -> PLAY)
    inputCtrl.setJustPressed({ bumperRight: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["barracksTab"]).toBe("class");

    inputCtrl.setJustPressed({ bumperLeft: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["barracksTab"]).toBe("play");

    // Move down to class row, select operator, then move down to Deploy button and press Confirm to deploy
    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["classId"]).toBe("operator");

    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["barracksFocusSection"]).toBe("deploy");

    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["hubModal"]).toBe("none");

    // Clear 1-frame post-transition guard
    debug.invoke("stepFrame");

    const onFootPlayer = debug.getState()?.["player"] as { x: number; y: number; z: number };
    const onFootCam = debug.getState()?.["camera"] as { y: number; fov: number };
    expect(onFootCam.y).toBeCloseTo(
      sampleTerrainHeight(onFootPlayer.x, onFootPlayer.z) + PLAYER_EYE_HEIGHT,
      1,
    );

    // Move forward, jump, ADS zoom, fire AR, switch weapons, melee, grenade, class skill
    actions?.["spawnHorde"]?.(0, -58, 4);

    inputCtrl.setGamepadConnected(true);
    inputCtrl.setAxes({ moveY: -1, aimX: 0.25, aimY: 0.1 });
    inputCtrl.setHeld({ triggerLeft: true, triggerRight: true });
    for (let i = 0; i < 6; i += 1) {
      debug.invoke("stepFrame");
    }
    const afterFire = debug.getState();
    const playerAfterFire = afterFire?.["player"] as { z: number; mag: number };
    expect(playerAfterFire.z).toBeGreaterThan(-68);
    expect(playerAfterFire.mag).toBeLessThan(30);
    expect((afterFire?.["camera"] as { fov: number }).fov).toBeLessThan(0.95);
    expect(inputCtrl.rumble).toHaveBeenCalled();
    inputCtrl.setGamepadConnected(false);

    // Direct weapon select via D-pad + wheel cycling + Wonderboy bat melee + grenade + skill
    inputCtrl.setHeld({});
    inputCtrl.setAxes({});
    inputCtrl.setJustPressed({ dpadRight: true });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { activeWeapon: string }).activeWeapon).toBe(
      "holo-shotgun",
    );

    inputCtrl.setJustPressed({ dpadDown: true });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { activeWeapon: string }).activeWeapon).toBe(
      "flamethrower",
    );

    // actionTertiary (Q / Y) cycles back to assault-rifle
    inputCtrl.setJustPressed({ actionTertiary: true });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { activeWeapon: string }).activeWeapon).toBe(
      "assault-rifle",
    );

    // Melee, grenade & Operator drone skill
    inputCtrl.setJustPressed({ cancel: true, dpadLeft: true, bumperRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    debug.invoke("stepFrame");

    // Enter Maverick 4x4, drive into mud, winch & fire roof HMG + EMP
    actions?.["enterVehicle"]?.();
    expect(debug.getState()?.["inVehicle"]).toBe(true);
    const vehCam = debug.getState()?.["camera"] as { y: number; fov: number };
    expect(vehCam.y).toBeGreaterThan(3.5);
    expect(vehCam.fov).toBeCloseTo(1.0, 2);

    actions?.["setVehiclePose"]?.(-12, -20, 0, 5);
    expect((debug.getState()?.["vehicle"] as { inMud: boolean }).inMud).toBe(true);

    const winchAttached = actions?.["triggerWinch"]?.();
    expect(winchAttached).toBe(true);
    expect((debug.getState()?.["vehicle"] as { winchActive: boolean }).winchActive).toBe(true);

    inputCtrl.setAxes({ moveY: -1, moveX: 0.3 });
    inputCtrl.setHeld({ triggerLeft: true, triggerRight: true });
    inputCtrl.setJustPressed({ bumperRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    inputCtrl.setAxes({});

    // Exit Maverick
    actions?.["exitVehicle"]?.();
    expect(debug.getState()?.["inVehicle"]).toBe(false);

    // Dispose removes document & canvas listeners and restores cursor + debug registry
    const canvasEl = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvasEl).not.toBeNull();
    handle.dispose();
    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(rawContainer.style["cursor"]).toBe("default");
    expect(doc.listeners.get("pointerlockchange") ?? []).toHaveLength(0);
    expect(doc.listeners.get("pointerlockerror") ?? []).toHaveLength(0);
    expect(doc.listeners.get("mousemove") ?? []).toHaveLength(0);
    expect(canvasEl?.listeners.get("pointerdown") ?? []).toHaveLength(0);
    expect(canvasEl?.listeners.get("wheel") ?? []).toHaveLength(0);
  }, 15_000);

  it("enforces pointer-lock fire latch, auto-pauses on unexpected unlock, and switches KBM/Xbox HUD modes", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountSludgeSquad(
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
        startInTitle: false,
      },
    );

    const canvasEl = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvasEl).not.toBeNull();

    // Left-clicking canvas requests pointer lock and latches triggerRight until release
    canvasEl?.dispatch("pointerdown", { button: 0 });
    expect(canvasEl?.requestPointerLock).toHaveBeenCalledOnce();

    // Simulate holding triggerRight on the lock-acquiring click — MUST NOT fire!
    inputCtrl.setHeld({ triggerRight: true });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { mag: number }).mag).toBe(30);

    // Simulate pointer lock acquired + mouse movement
    doc.pointerLockElement = canvasEl;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["pointerLocked"]).toBe(true);

    const yawBefore = (debug.getState()?.["player"] as { yaw: number }).yaw;
    doc.dispatch("mousemove", { movementX: 80, movementY: 20 });
    inputCtrl.setHeld({}); // releasing clears fire latch
    debug.invoke("stepFrame");
    const yawAfter = (debug.getState()?.["player"] as { yaw: number }).yaw;
    expect(yawAfter).toBeGreaterThan(yawBefore);

    // Unexpected pointer lock drop auto-pauses cleanly
    doc.pointerLockElement = null;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["isPaused"]).toBe(true);

    // Verify Pause overlay KBM vs Xbox input mode toggle
    const actions = debug.getActive()?.actions;
    const ctrlList = rawContainer.findOne((el) => el.dataset["inputMode"] !== undefined);
    expect(ctrlList?.dataset["inputMode"]).toBe("keyboard-mouse");

    actions?.["setInputMode"]?.("xbox");
    expect(debug.getState()?.["inputMode"]).toBe("xbox");
    expect(
      rawContainer.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length,
    ).toBeGreaterThan(0);

    actions?.["setInputMode"]?.("keyboard-mouse");
    expect(debug.getState()?.["inputMode"]).toBe("keyboard-mouse");

    // Navigate Pause menu: Down -> Restart -> Down -> Return to Launcher -> Up -> Resume
    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ up: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["isPaused"]).toBe(false);

    // Pointer lock error clears latch without throwing
    doc.dispatch("pointerlockerror");

    handle.dispose();
  });

  it("exercises all GameDebugHandle actions, controls, onPanelOpenChange persistence, and async model rebuild", async () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();
    const { loader } = createMockModelLoader();

    const handle = mountSludgeSquad(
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
        storage,
        startInTitle: true,
      },
    );

    // Wait for async mock model catalog to finish loading & trigger rebuildFromModels()
    await vi.waitFor(() => {
      expect(debug.getState()?.["modelsReady"]).toBe(true);
    });
    expect(debug.getState()?.["loadedModels"]).toBe(55);
    expect(debug.getState()?.["totalModels"]).toBe(TOXIC_MODEL_IDS.length);

    const active = debug.getActive();
    expect(active).not.toBeNull();
    const actions = active?.actions;

    // Start game via debug action with explicit class
    actions?.["startGame"]?.("defender");
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["classId"]).toBe("defender");

    // Clear toast removes radio banner cleanly
    actions?.["clearToast"]?.();
    const radioEl = rawContainer.findOne((el) => el.dataset["hudField"] === "radio");
    expect(radioEl?.classList.contains("visible")).toBe(false);

    // Freeze sim toggle & stepFrame
    debug.invoke("freezeSim", true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    debug.invoke("stepFrame");
    expect(debug.getState()?.["frozen"]).toBe(true);

    // Debug panel open preserves debugPanelPaused across resetRun
    active?.onPanelOpenChange?.(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    debug.invoke("resetRun");
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    active?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(false);

    // Custom camera pose override & clear
    actions?.["setCameraPose"]?.(10, 8, -20, 0.5, 0.2, 0.9);
    const camOv = debug.getState()?.["camera"] as { x: number; y: number; z: number };
    expect(camOv.x).toBeCloseTo(10, 1);
    expect(camOv.y).toBeCloseTo(8, 1);
    actions?.["setCameraPose"]?.(null);

    // Player pose, selectClass, spawnBoss, triggerExtraction, setPaused, resetRun, and control invocations
    actions?.["selectClass"]?.("strike");
    expect(debug.getState()?.["classId"]).toBe("strike");
    actions?.["setPlayerPose"]?.(0, -50, 0.1, 0);
    expect((debug.getState()?.["player"] as { z: number }).z).toBeCloseTo(-50, 1);
    actions?.["setPhase"]?.("nests");
    expect(debug.getState()?.["stage"]).toBe("nests");

    // Open Blast Gate, spawn Slob Boss, switch phases, trigger Victory & Defeat
    debug.invoke("godMode", true);
    debug.invoke("openBlastGate");
    expect(debug.getState()?.["blastGateOpen"]).toBe(true);
    debug.invoke("enterMaverick");
    expect(debug.getState()?.["inVehicle"]).toBe(true);
    debug.invoke("spawnBoss");
    expect(debug.getState()?.["bossVisible"]).toBe(true);
    debug.invoke("triggerExtraction");
    expect(debug.getState()?.["stage"]).toBe("extraction");

    actions?.["spawnBoss"]?.(0, 68);
    expect(debug.getState()?.["stage"]).toBe("boss");
    actions?.["triggerExtraction"]?.();
    expect(debug.getState()?.["stage"]).toBe("extraction");

    actions?.["setPhase"]?.("boss");
    expect(debug.getState()?.["stage"]).toBe("boss");
    expect(debug.getState()?.["bossVisible"]).toBe(true);

    actions?.["setPhase"]?.("extraction");
    expect(debug.getState()?.["stage"]).toBe("extraction");

    actions?.["openPause"]?.();
    expect(debug.getState()?.["isPaused"]).toBe(true);
    actions?.["closePause"]?.();
    expect(debug.getState()?.["isPaused"]).toBe(false);
    actions?.["setPaused"]?.(true);
    expect(debug.getState()?.["isPaused"]).toBe(true);
    actions?.["setPaused"]?.(false);
    expect(debug.getState()?.["isPaused"]).toBe(false);

    // Close-range Wonderboy bat melee hit splashes screen blood overlay, cleared on resetRun
    actions?.["exitVehicle"]?.();
    actions?.["spawnBoss"]?.(0, 68);
    actions?.["setPlayerPose"]?.(0, 65.8, 0, 0);
    // Clear 1-frame post-unpause guard before melee swing
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    const bloodSpatterEl = rawContainer.findOne((el) => el.dataset["hudField"] === "blood-spatter");
    expect(bloodSpatterEl).not.toBeNull();
    expect(Number(bloodSpatterEl?.style["opacity"] ?? "0")).toBeGreaterThan(0);

    actions?.["resetRun"]?.();
    expect(debug.getState()?.["stage"]).toBe("nests");
    expect(Number(bloodSpatterEl?.style["opacity"] ?? "0")).toBe(0);

    // Exercise deterministic fireShot debug action (on-foot consumes ammo; in-vehicle is a safe no-op)
    const magBeforeShot = (debug.getState()?.["player"] as { mag: number }).mag;
    actions?.["fireShot"]?.();
    expect((debug.getState()?.["player"] as { mag: number }).mag).toBe(magBeforeShot - 1);
    actions?.["enterVehicle"]?.();
    actions?.["fireShot"]?.();
    actions?.["exitVehicle"]?.();
    actions?.["resetRun"]?.();

    // Exercise shotgun, flamethrower, barrel explosion, crate pickup, and vehicle roadkill rumble/shake paths
    actions?.["setPlayerPose"]?.(-5.5, -52, 0, 0);
    inputCtrl.setJustPressed({ dpadRight: true }); // shotgun
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    inputCtrl.setHeld({ triggerRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ dpadDown: true }); // flamethrower
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    debug.invoke("stepFrame");
    inputCtrl.setHeld({});

    // Pick up crate #1 at (-7, -62): stand adjacent outside solid crate footprint & hold actionSecondary
    actions?.["setPlayerPose"]?.(-7, -63.6, 0, 0);
    inputCtrl.setJustPressed({ actionSecondary: true });
    inputCtrl.setHeld({ actionSecondary: true });
    for (let i = 0; i < 55; i += 1) {
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
    }
    inputCtrl.setHeld({});

    // Trigger barrel explosion & roadkill via Maverick
    actions?.["enterVehicle"]?.();
    actions?.["setVehiclePose"]?.(-5.5, -49, 0, 12);
    actions?.["spawnHorde"]?.(-5.5, -45, 3);
    inputCtrl.setAxes({ moveY: -1 });
    for (let i = 0; i < 6; i += 1) {
      debug.invoke("stepFrame");
    }
    inputCtrl.setAxes({});

    actions?.["triggerVictory"]?.();
    expect(debug.getState()?.["mode"]).toBe("victory");
    expect(loadProgress(storage).missionsCompleted).toBe(1);

    // Navigate game-over overlay (strictly Up/Down) -> Return to Outpost Hub
    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("hub");

    // Trigger defeat & reset visual phase
    actions?.["triggerDefeat"]?.();
    expect(debug.getState()?.["mode"]).toBe("defeat");
    actions?.["resetVisualPhase"]?.();

    // Return to launcher via debug control & action
    debug.invoke("returnToLauncher");
    expect(returnToLauncher).toHaveBeenCalledOnce();

    handle.dispose();
  });

  it("wires HUD overlay click callbacks cleanly (Barracks, Class Locker, Pause, GameOver, Return to Hub & Launcher)", () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    const handle = mountSludgeSquad(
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
        startInTitle: true,
      },
    );

    const clickEl = (el: FakeElement | null): void => {
      expect(el).not.toBeNull();
      el?.dispatch("click", { button: 0 });
    };

    const actions = debug.getActive()?.actions;

    // 1. Open Barracks Terminal: click Operation 02, click Medic class, close modal
    actions?.["openBarracks"]?.();
    const barracksOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "barracks");
    expect(barracksOverlay?.classList.contains("visible")).toBe(true);

    clickEl(barracksOverlay?.findOne((el) => el.dataset["opId"] === "red-tide") ?? null);
    expect(debug.getState()?.["operationId"]).toBe("red-tide");
    expect(loadProgress(storage).selectedOperation).toBe("red-tide");

    clickEl(barracksOverlay?.findOne((el) => el.dataset["classId"] === "medic") ?? null);
    expect(debug.getState()?.["classId"]).toBe("medic");
    expect(debug.getState()?.["hubModal"]).toBe("barracks");

    clickEl(barracksOverlay?.findOne((el) => el.dataset["action"] === "close-barracks") ?? null);
    expect(debug.getState()?.["hubModal"]).toBe("none");

    // 2. Open Class Locker: clicking a class equips it AND auto-closes back to playable Hub
    actions?.["openClassLocker"]?.();
    const lockerOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "locker");
    expect(lockerOverlay?.classList.contains("visible")).toBe(true);

    clickEl(lockerOverlay?.findOne((el) => el.dataset["classId"] === "defender") ?? null);
    expect(debug.getState()?.["classId"]).toBe("defender");
    expect(debug.getState()?.["hubModal"]).toBe("none");
    expect(debug.getState()?.["mode"]).toBe("hub");

    // 3. Open Barracks and click DEPLOY ON OPERATION
    actions?.["openBarracks"]?.();
    clickEl(barracksOverlay?.findOne((el) => el.dataset["action"] === "deploy-mission") ?? null);
    expect(debug.getState()?.["mode"]).toBe("playing");

    // 4. Pause overlay clicks: resume, restart, return to hub
    actions?.["openPause"]?.();
    expect(debug.getState()?.["isPaused"]).toBe(true);
    clickEl(rawContainer.findOne((el) => el.dataset["pauseAction"] === "resume"));
    expect(debug.getState()?.["isPaused"]).toBe(false);

    actions?.["openPause"]?.();
    clickEl(rawContainer.findOne((el) => el.dataset["pauseAction"] === "restart"));
    expect(debug.getState()?.["isPaused"]).toBe(false);
    expect(debug.getState()?.["mode"]).toBe("playing");

    actions?.["openPause"]?.();
    clickEl(rawContainer.findOne((el) => el.dataset["pauseAction"] === "hub"));
    expect(debug.getState()?.["isPaused"]).toBe(false);
    expect(debug.getState()?.["mode"]).toBe("hub");

    // 5. Trigger defeat, click Return to Outpost Hub, then Pause -> Return to Launcher
    actions?.["triggerDefeat"]?.();
    expect(debug.getState()?.["mode"]).toBe("defeat");
    clickEl(rawContainer.findOne((el) => el.dataset["gameoverAction"] === "hub"));
    expect(debug.getState()?.["mode"]).toBe("hub");

    actions?.["openPause"]?.();
    clickEl(rawContainer.findOne((el) => el.dataset["pauseAction"] === "launcher"));
    expect(returnToLauncher).toHaveBeenCalledOnce();

    handle.dispose();
  });

  it("prevents pointer-lock Esc double-unpause, ignores mouse wheel for weapon switching, latches resume fire, and guards organic defeat dismissal", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountSludgeSquad(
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
        startInTitle: false,
      },
    );

    const canvasEl = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvasEl).not.toBeNull();

    // Clear initial postTransitionGuardFrames
    debug.invoke("stepFrame");

    // 1. Mouse wheel must NOT switch weapons (prevents macOS Magic Mouse accidental spinning)
    canvasEl?.dispatch("wheel", { deltaY: 120 });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { activeWeapon: string }).activeWeapon).toBe(
      "assault-rifle",
    );
    canvasEl?.dispatch("wheel", { deltaY: -120 });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { activeWeapon: string }).activeWeapon).toBe(
      "assault-rifle",
    );

    // 2. Pointer lock drops unexpectedly AND Escape arrives on the same frame -> MUST STAY PAUSED!
    doc.pointerLockElement = canvasEl;
    doc.dispatch("pointerlockchange");
    doc.pointerLockElement = null;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["isPaused"]).toBe(true);

    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(true);

    // Next frame Escape cleanly unpauses
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(false);
    inputCtrl.setJustPressed({});

    // 3. Resuming from pause while LMB/triggerRight is held must latch firing until release
    debug.getActive()?.actions?.["openPause"]?.();
    inputCtrl.setHeld({ triggerRight: true });
    rawContainer
      .findOne((el) => el.dataset["pauseAction"] === "resume")
      ?.dispatch("click", { button: 0 });
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { mag: number }).mag).toBe(30);
    inputCtrl.setHeld({});

    // 4. Non-primary button click on UI overlay button is ignored
    debug.getActive()?.actions?.["openPause"]?.();
    rawContainer
      .findOne((el) => el.dataset["pauseAction"] === "resume")
      ?.dispatch("click", { button: 2 });
    expect(debug.getState()?.["isPaused"]).toBe(true);

    handle.dispose();
  });

  it("prevents debug stepFrame audio leaks while debugPanelPaused and exits pointer lock on post-dispose resolve", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    // Minimal running AudioContext spy to verify zero continuous music/engine oscillator leaks
    let activeIntervals = 0;
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval").mockImplementation((() => {
      activeIntervals += 1;
      return activeIntervals;
    }) as unknown as typeof setInterval);
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval").mockImplementation(() => {
      activeIntervals = Math.max(0, activeIntervals - 1);
    });

    let activeOscillators = 0;
    const makeParam = () => ({
      value: 0,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    });
    const fakeAudioCtx = {
      state: "running",
      currentTime: 1,
      sampleRate: 44100,
      destination: {},
      resume: vi.fn(() => Promise.resolve()),
      close: vi.fn(() => Promise.resolve()),
      createGain: vi.fn(() => ({
        gain: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createBiquadFilter: vi.fn(() => ({
        type: "lowpass",
        frequency: makeParam(),
        Q: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createOscillator: vi.fn(() => {
        activeOscillators += 1;
        return {
          type: "sawtooth",
          frequency: makeParam(),
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(() => {
            activeOscillators = Math.max(0, activeOscillators - 1);
          }),
          onended: null,
        };
      }),
      createDelay: vi.fn(() => ({
        delayTime: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createBuffer: vi.fn(() => ({
        getChannelData: () => new Float32Array(128),
      })),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      })),
    } as unknown as AudioContext;

    try {
      const handle = mountSludgeSquad(
        container,
        {
          input: inputCtrl.reader,
          pollInput: () => inputCtrl.reader.getSnapshot(),
          returnToLauncher,
          debug,
          getAudioContext: () => fakeAudioCtx,
        },
        {
          engineFactory: () => new NullEngine(),
          storage: createMemoryStorage(),
          startInTitle: false,
        },
      );

      const active = debug.getActive();
      expect(active).not.toBeNull();

      // Enter Maverick so continuous storm/engine audio is active during normal play
      active?.actions?.["enterVehicle"]?.();
      expect(activeIntervals).toBeGreaterThan(0);

      // Opening the Debug Panel pauses audio cleanly
      active?.onPanelOpenChange?.(true);
      expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
      expect(activeIntervals).toBe(0);
      expect(activeOscillators).toBe(0);

      // Stepping frames via both debug control and debug action must NOT leak music or engine audio
      debug.invoke("stepFrame");
      active?.actions?.["stepFrame"]?.(0.016);
      expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
      expect(activeIntervals).toBe(0);
      expect(activeOscillators).toBe(0);

      // Close Debug Panel so we can request pointer lock
      active?.onPanelOpenChange?.(false);

      const canvasEl = rawContainer.findOne((el) => el.tagName === "CANVAS");
      expect(canvasEl).not.toBeNull();

      let resolveLockA: (() => void) | null = null;
      canvasEl?.requestPointerLock.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveLockA = resolve;
          }),
      );
      canvasEl?.dispatch("pointerdown", { button: 0 });
      expect(resolveLockA).not.toBeNull();

      // Pausing before pointer lock resolves causes resolution to immediately exit pointer lock
      active?.actions?.["openPause"]?.();
      doc.pointerLockElement = canvasEl;
      (resolveLockA as (() => void) | null)?.();
      await Promise.resolve();
      expect(doc.exitPointerLock).toHaveBeenCalledTimes(1);
      expect(doc.pointerLockElement).toBeNull();

      // Resume, issue another pending pointer lock request, then dispose() before it resolves
      active?.actions?.["closePause"]?.();
      let resolveLockB: (() => void) | null = null;
      canvasEl?.requestPointerLock.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveLockB = resolve;
          }),
      );
      canvasEl?.dispatch("pointerdown", { button: 0 });
      expect(resolveLockB).not.toBeNull();

      handle.dispose();
      doc.pointerLockElement = canvasEl;
      (resolveLockB as (() => void) | null)?.();
      await Promise.resolve();
      expect(doc.exitPointerLock).toHaveBeenCalledTimes(2);
      expect(doc.pointerLockElement).toBeNull();
    } finally {
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    }
  });

  it("keeps the FPS camera strictly upright with zero sideways roll after pitched camera shakes and turning", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engineRef: { current: NullEngine | null } = { current: null };

    const handle = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef.current = engine;
          return engine;
        },
        storage: createMemoryStorage(),
        startInTitle: false,
      },
    );

    const active = debug.getActive();
    const actions = active?.actions;
    // Clear initial postTransitionGuardFrames
    debug.invoke("stepFrame");

    // Pitch upward, equip heavy-shake shotgun, fire, and render while shake is active and decaying
    actions?.["setWeapon"]?.("holo-shotgun");
    actions?.["setPlayerPose"]?.(0, -56, 0, -0.55);
    inputCtrl.setHeld({ triggerRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setHeld({});

    const scene = engineRef.current?.scenes[0];
    const cam = scene?.activeCamera;
    expect(cam).toBeDefined();

    for (let i = 0; i < 20; i += 1) {
      debug.invoke("stepFrame");
      scene?.render();
    }

    // Turn 90 degrees right after shake finishes — horizon must remain strictly level (zero roll!)
    actions?.["setPlayerPose"]?.(0, -56, Math.PI * 0.5, -0.55);
    scene?.render();

    expect(cam?.upVector.x).toBeCloseTo(0, 5);
    expect(cam?.upVector.y).toBeCloseTo(1, 5);
    expect(cam?.upVector.z).toBeCloseTo(0, 5);
    if (cam) {
      const view = cam.getViewMatrix();
      // Right axis Y component in view matrix (row 0, col 1 -> m[4]) must be 0 for zero horizon roll
      expect(Math.abs(view.m[4] ?? 0)).toBeLessThan(1e-5);
    }

    handle.dispose();
  });

  it("runs progressive non-blocking startup, blocks confirm during load, reveals playable Outpost Hub on completion, and gates shadowsEnabled in NullEngine", async () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();
    const { loader } = createMockModelLoader();
    const engineRef: { current: NullEngine | null } = { current: null };

    // Deterministic step-by-step frame queue so we can assert mid-load state reliably
    const pendingFrames: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        pendingFrames.push(resolve);
      });
    const flushNextFrame = async (): Promise<void> => {
      const next = pendingFrames.shift();
      if (next) {
        next();
      }
      await Promise.resolve();
      await Promise.resolve();
    };

    const handle = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef.current = engine;
          return engine;
        },
        modelLoader: loader,
        storage,
        startInTitle: true,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    // Unused Babylon scene subsystems must be disabled immediately on mount
    const scene = engineRef.current?.scenes[0];
    expect(scene).toBeDefined();
    expect(scene?.shadowsEnabled).toBe(false);
    expect(scene?.probesEnabled).toBe(false);
    expect(scene?.lensFlaresEnabled).toBe(false);
    expect(scene?.proceduralTexturesEnabled).toBe(false);
    expect(scene?.postProcessesEnabled).toBe(false);
    expect(scene?.particlesEnabled).toBe(false);
    expect(scene?.spritesEnabled).toBe(false);
    expect(scene?.collisionsEnabled).toBe(false);
    expect(scene?.physicsEnabled).toBe(false);
    expect(scene?.animationsEnabled).toBe(false);
    expect(scene?.skipPointerMovePicking).toBe(true);

    // Frame 0: loading overlay visible, modelsReady false, progress initialized
    const loadingOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "loading");
    const playingHud = rawContainer.findOne((el) => el.classList.contains("tc-playing-hud"));
    expect(loadingOverlay?.classList.contains("visible")).toBe(true);
    expect(playingHud?.classList.contains("visible")).toBe(false);
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(false);
    expect(Number(debug.getState()?.["loadingProgress"])).toBeCloseTo(0.04, 2);

    // Pressing confirm while loading MUST NOT leave hub mode or trigger mission deploy
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["mode"]).toBe("hub");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Advance smoothly through every yielded startup stage until loading completes
    const seenProgress: number[] = [];
    let guard = 0;
    while (debug.getState()?.["loading"] === true && guard < 160) {
      guard += 1;
      const pct = Number(debug.getState()?.["loadingProgress"] ?? 0);
      if (seenProgress.length === 0 || seenProgress[seenProgress.length - 1] !== pct) {
        seenProgress.push(pct);
      }
      await flushNextFrame();
    }

    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(debug.getState()?.["loadedModels"]).toBe(55);
    expect(debug.getState()?.["loadedModels"]).toBe(TOXIC_MODEL_IDS.length);
    expect(debug.getState()?.["mode"]).toBe("hub");
    expect(loadingOverlay?.classList.contains("visible")).toBe(false);
    expect(playingHud?.classList.contains("visible")).toBe(true);
    expect(seenProgress.length).toBeGreaterThanOrEqual(5);

    // Verify new debug actions: startReload, setVehicleSteerAndSpin, fireMuzzleFlash
    const actions = debug.getActive()?.actions;
    actions?.["startGame"]?.("strike");

    actions?.["startReload"]?.();
    const reloadPlayer = debug.getState()?.["player"] as {
      mag: number;
      reserve: number;
      reloading: boolean;
    };
    expect(reloadPlayer.reloading).toBe(true);
    expect(reloadPlayer.mag).toBe(25);
    expect(reloadPlayer.reserve).toBeGreaterThanOrEqual(30);

    actions?.["fireMuzzleFlash"]?.();
    const flashPlayer = debug.getState()?.["player"] as {
      reloading: boolean;
      recoilKick: number;
    };
    expect(flashPlayer.reloading).toBe(false);
    expect(flashPlayer.recoilKick).toBeCloseTo(0.85, 2);

    actions?.["setVehicleSteerAndSpin"]?.(0.45, 7.25);
    const steerVeh = debug.getState()?.["vehicle"] as {
      steerAngle: number;
      wheelSpin: number;
    };
    expect(steerVeh.steerAngle).toBeCloseTo(0.45, 2);
    expect(steerVeh.wheelSpin).toBeCloseTo(7.25, 2);

    handle.dispose();
  });

  it("allows cancel mid-load to return to launcher and disposes pending progressive startup cleanly", async () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const { loader } = createMockModelLoader();

    const pendingFrames: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        pendingFrames.push(resolve);
      });

    const handle = mountSludgeSquad(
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
        startInTitle: true,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    const loadingOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "loading");
    expect(loadingOverlay?.classList.contains("visible")).toBe(true);
    expect(debug.getState()?.["loading"]).toBe(true);

    // Advance a couple frames into startup, then press cancel (B / Esc) to abort to launcher
    for (let i = 0; i < 3; i += 1) {
      pendingFrames.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(debug.getState()?.["loading"]).toBe(true);

    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(returnToLauncher).toHaveBeenCalledOnce();

    // Dispose mid-load and drain remaining frame promises: must resolve cleanly with zero errors
    handle.dispose();
    while (pendingFrames.length > 0) {
      pendingFrames.shift()?.();
      await Promise.resolve();
    }
    expect(debug.getActive()).toBeNull();
  });

  it("caps Xbox WebView2 backing resolution at 1280x720 and Desktop backing resolution at 1600x900", () => {
    const originalWindow = Reflect.get(globalThis, "window") as Window | undefined;
    const { container, rawContainer } = installDomHarness();
    rawContainer.clientWidth = 1920;
    rawContainer.clientHeight = 1080;

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      writable: true,
      value: {
        innerWidth: 1920,
        innerHeight: 1080,
        devicePixelRatio: 2,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        chrome: {
          webview: {
            postMessage: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
        },
      },
    });

    try {
      const inputCtrl = createControllableInput();
      const handle = mountSludgeSquad(
        container,
        {
          input: inputCtrl.reader,
          pollInput: () => inputCtrl.reader.getSnapshot(),
          returnToLauncher: vi.fn(),
          getAudioContext: () => null,
        },
        {
          engineFactory: () => new NullEngine(),
          storage: createMemoryStorage(),
          startInTitle: true,
        },
      );

      const canvasEl = rawContainer.findOne((el) => el.tagName === "CANVAS");
      expect(canvasEl?.width).toBe(1280);
      expect(canvasEl?.height).toBe(720);
      handle.dispose();

      // Desktop high-DPI host (no chrome.webview) caps at 1600x900 (1.25x on 1280x720)
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        writable: true,
        value: {
          innerWidth: 1920,
          innerHeight: 1080,
          devicePixelRatio: 2,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
      });
      const desktopHandle = mountSludgeSquad(
        container,
        {
          input: inputCtrl.reader,
          pollInput: () => inputCtrl.reader.getSnapshot(),
          returnToLauncher: vi.fn(),
          getAudioContext: () => null,
        },
        {
          engineFactory: () => new NullEngine(),
          storage: createMemoryStorage(),
          startInTitle: true,
        },
      );
      const desktopCanvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
      expect(desktopCanvas?.width).toBe(1600);
      expect(desktopCanvas?.height).toBe(900);
      desktopHandle.dispose();
    } finally {
      if (originalWindow === undefined) {
        Reflect.deleteProperty(globalThis, "window");
      } else {
        Object.defineProperty(globalThis, "window", {
          configurable: true,
          writable: true,
          value: originalWindow,
        });
      }
    }
  });

  it("latches gamepad LS-click sprint while walking forward and clears on stick neutral, ADS, reload, or Maverick entry", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();

    const handle = mountSludgeSquad(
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
    const getPlayer = () =>
      debug.getState()?.["player"] as {
        sprinting: boolean;
        reloading: boolean;
      };

    // Clear initial 1-frame postTransitionGuardFrames
    debug.invoke("stepFrame");

    // Clicking LS while standing still must NOT latch sprint
    inputCtrl.setGamepad({ justPressed: { stickLeft: true }, held: { stickLeft: true } });
    debug.invoke("stepFrame");
    inputCtrl.setGamepad({ moveY: -1 });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(false);

    // Click LS while pushing forward stick -> latches sprint across subsequent frames after release
    inputCtrl.setGamepad({
      moveY: -1,
      justPressed: { stickLeft: true },
      held: { stickLeft: true },
    });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(true);

    inputCtrl.setGamepad({ moveY: -1 });
    for (let i = 0; i < 4; i += 1) {
      debug.invoke("stepFrame");
      expect(getPlayer().sprinting).toBe(true);
    }

    // Returning left stick to neutral clears the sprint latch permanently until clicked again
    inputCtrl.setGamepad({ moveX: 0, moveY: 0 });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(false);

    inputCtrl.setGamepad({ moveY: -1 });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(false);

    // Re-latch sprint, then hold ADS (triggerLeft) -> clears latch
    inputCtrl.setGamepad({
      moveY: -1,
      justPressed: { stickLeft: true },
      held: { stickLeft: true },
    });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(true);

    inputCtrl.setGamepad({ moveY: -1, held: { triggerLeft: true } });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(false);

    inputCtrl.setGamepad({ moveY: -1 });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(false);

    // Re-latch sprint, then start reloading -> clears latch
    inputCtrl.setGamepad({
      moveY: -1,
      justPressed: { stickLeft: true },
      held: { stickLeft: true },
    });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(true);

    actions?.["startReload"]?.();
    inputCtrl.setGamepad({ moveY: -1 });
    debug.invoke("stepFrame");
    expect(getPlayer().reloading).toBe(true);
    expect(getPlayer().sprinting).toBe(false);

    // Cancel reload via fireMuzzleFlash, verify latch did NOT persist
    actions?.["fireMuzzleFlash"]?.();
    inputCtrl.setGamepad({ moveY: -1 });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(false);

    // Re-latch sprint, then enter Maverick -> clears latch
    inputCtrl.setGamepad({
      moveY: -1,
      justPressed: { stickLeft: true },
      held: { stickLeft: true },
    });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(true);

    // Release LS click while continuing to push stick forward before entering Maverick
    inputCtrl.setGamepad({ moveY: -1 });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(true);

    actions?.["enterVehicle"]?.();
    expect(debug.getState()?.["inVehicle"]).toBe(true);
    debug.invoke("stepFrame");

    actions?.["exitVehicle"]?.();
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(false);

    handle.dispose();
  });

  it("routes gamepad LB and PC G/4 to Frag Grenades while PC Shift sprints without throwing grenades", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();

    const handle = mountSludgeSquad(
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

    const getPlayer = () =>
      debug.getState()?.["player"] as {
        sprinting: boolean;
        grenades: number;
      };

    // Clear initial postTransitionGuardFrames
    debug.invoke("stepFrame");
    const initialGrenades = getPlayer().grenades;
    expect(initialGrenades).toBeGreaterThanOrEqual(2);

    // PC Shift sets BOTH kb.stickLeft and kb.bumperLeft in SharedInput:
    // MUST sprint while held and MUST NOT throw a grenade!
    inputCtrl.setKeyboard({
      moveY: -1,
      held: { stickLeft: true, bumperLeft: true },
      justPressed: { stickLeft: true, bumperLeft: true },
    });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(true);
    expect(getPlayer().grenades).toBe(initialGrenades);

    // Releasing PC Shift immediately stops sprinting (does not latch on PC)
    inputCtrl.setKeyboard({ moveY: -1 });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(false);
    expect(getPlayer().grenades).toBe(initialGrenades);

    // Gamepad LB (pad.bumperLeft) throws a Frag Grenade
    inputCtrl.setKeyboard({});
    inputCtrl.setGamepad({
      held: { bumperLeft: true },
      justPressed: { bumperLeft: true },
    });
    debug.invoke("stepFrame");
    expect(getPlayer().grenades).toBe(initialGrenades - 1);

    // Advance past grenade cooldown (~1s) before throwing via PC G / 4 (kb.dpadLeft)
    inputCtrl.setGamepad({});
    const actions = debug.getActive()?.actions;
    for (let i = 0; i < 65; i += 1) {
      actions?.["stepFrame"]?.(1 / 60);
    }

    inputCtrl.setKeyboard({
      held: { dpadLeft: true },
      justPressed: { dpadLeft: true },
    });
    debug.invoke("stepFrame");
    expect(getPlayer().grenades).toBe(initialGrenades - 2);

    handle.dispose();
  });

  it("cycles weapons with gamepad Y, ignores all gamepad D-Pad on-foot inputs, and preserves PC 1/2/3 weapon selection", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();

    const handle = mountSludgeSquad(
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

    const getPlayer = () =>
      debug.getState()?.["player"] as {
        activeWeapon: string;
        grenades: number;
      };

    // Clear initial postTransitionGuardFrames
    debug.invoke("stepFrame");
    expect(getPlayer().activeWeapon).toBe("assault-rifle");
    const initialGrenades = getPlayer().grenades;

    // Gamepad D-Pad directions MUST NOT switch weapons or throw grenades during on-foot play
    for (const dpadAction of ["dpadUp", "dpadRight", "dpadDown", "dpadLeft"] as const) {
      inputCtrl.setGamepad({
        held: { [dpadAction]: true },
        justPressed: { [dpadAction]: true },
      });
      debug.invoke("stepFrame");
      expect(getPlayer().activeWeapon).toBe("assault-rifle");
      expect(getPlayer().grenades).toBe(initialGrenades);
    }
    inputCtrl.setGamepad({});

    // Gamepad Y (actionTertiary) cycles through all 3 weapons
    inputCtrl.setGamepad({
      held: { actionTertiary: true },
      justPressed: { actionTertiary: true },
    });
    debug.invoke("stepFrame");
    expect(getPlayer().activeWeapon).toBe("holo-shotgun");

    debug.invoke("stepFrame");
    expect(getPlayer().activeWeapon).toBe("flamethrower");

    debug.invoke("stepFrame");
    expect(getPlayer().activeWeapon).toBe("assault-rifle");
    inputCtrl.setGamepad({});

    // PC 1 / 2 / 3 (kb.dpadUp / kb.dpadRight / kb.dpadDown) directly select weapons
    inputCtrl.setKeyboard({ justPressed: { dpadRight: true } });
    debug.invoke("stepFrame");
    expect(getPlayer().activeWeapon).toBe("holo-shotgun");

    inputCtrl.setKeyboard({ justPressed: { dpadDown: true } });
    debug.invoke("stepFrame");
    expect(getPlayer().activeWeapon).toBe("flamethrower");

    inputCtrl.setKeyboard({ justPressed: { dpadUp: true } });
    debug.invoke("stepFrame");
    expect(getPlayer().activeWeapon).toBe("assault-rifle");

    handle.dispose();
  });

  it("triggers shell-by-shell shotgun reload via startReload debug action and emits crisp reload-shell haptic ticks", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();

    const handle = mountSludgeSquad(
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
    const getPlayer = () =>
      debug.getState()?.["player"] as {
        activeWeapon: string;
        mag: number;
        reloading: boolean;
        shotgunReloadPhase: string;
      };

    actions?.["setWeapon"]?.("holo-shotgun");
    actions?.["startReload"]?.();

    const startState = getPlayer();
    expect(startState.activeWeapon).toBe("holo-shotgun");
    expect(startState.reloading).toBe(true);
    expect(startState.shotgunReloadPhase).toBe("enter");

    // Step through enter + first shell stroke and verify reload-shell haptic rumble fires
    inputCtrl.rumble.mockClear();
    const startMag = startState.mag;
    let sawShellPhase = false;
    for (let i = 0; i < 60; i += 1) {
      actions?.["stepFrame"]?.(1 / 60);
      const st = getPlayer();
      if (st.shotgunReloadPhase === "shell") {
        sawShellPhase = true;
      }
      if (st.mag > startMag) {
        break;
      }
    }

    expect(sawShellPhase).toBe(true);
    expect(getPlayer().mag).toBeGreaterThan(startMag);
    expect(inputCtrl.rumble).toHaveBeenCalledWith({
      durationMs: 35,
      weakMagnitude: 0.28,
      strongMagnitude: 0.14,
    });

    handle.dispose();
  });

  it("supports gamepad LS-click sprint latch and LB grenade fallback when InputReader omits getChannelSnapshot", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    inputCtrl.setGamepadConnected(true);

    const handle = mountSludgeSquad(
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

    const getPlayer = () =>
      debug.getState()?.["player"] as {
        activeWeapon: string;
        grenades: number;
        sprinting: boolean;
      };

    // Clear initial postTransitionGuardFrames
    debug.invoke("stepFrame");
    const initialGrenades = getPlayer().grenades;

    // Fallback gamepad LS-click latches sprint
    inputCtrl.setAxes({ moveY: -1 });
    inputCtrl.setHeld({ stickLeft: true });
    inputCtrl.setJustPressed({ stickLeft: true });
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(true);

    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    debug.invoke("stepFrame");
    expect(getPlayer().sprinting).toBe(true);

    // Fallback gamepad D-Pad does not switch weapons or throw grenades
    inputCtrl.setJustPressed({ dpadRight: true, dpadLeft: true });
    debug.invoke("stepFrame");
    expect(getPlayer().activeWeapon).toBe("assault-rifle");
    expect(getPlayer().grenades).toBe(initialGrenades);

    // Fallback gamepad LB throws a grenade
    inputCtrl.setJustPressed({ bumperLeft: true });
    debug.invoke("stepFrame");
    expect(getPlayer().grenades).toBe(initialGrenades - 1);

    handle.dispose();
  });

  it("integrates Hub Firing Range targets, station prompts, Class Locker navigation, Helipad fortifications, 4-state audio transitions, and reload shell/mag physics", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    const makeParam = () => ({
      value: 0,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    });
    let setIntervalCalls = 0;
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval").mockImplementation((() => {
      setIntervalCalls += 1;
      return setIntervalCalls;
    }) as unknown as typeof setInterval);
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval").mockImplementation(() => {});

    const fakeAudioCtx = {
      state: "running",
      currentTime: 2,
      sampleRate: 44100,
      destination: {},
      resume: vi.fn(() => Promise.resolve()),
      close: vi.fn(() => Promise.resolve()),
      createGain: vi.fn(() => ({
        gain: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createBiquadFilter: vi.fn(() => ({
        type: "lowpass",
        frequency: makeParam(),
        Q: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createDelay: vi.fn(() => ({
        delayTime: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createOscillator: vi.fn(() => ({
        type: "sawtooth",
        frequency: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      })),
      createBuffer: vi.fn(() => ({
        getChannelData: () => new Float32Array(128),
      })),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      })),
    } as unknown as AudioContext;

    try {
      const handle = mountSludgeSquad(
        container,
        {
          input: inputCtrl.reader,
          pollInput: () => inputCtrl.reader.getSnapshot(),
          returnToLauncher: vi.fn(),
          debug,
          getAudioContext: () => fakeAudioCtx,
        },
        {
          engineFactory: () => new NullEngine(),
          storage,
        },
      );

      const actions = debug.getActive()?.actions;
      expect(debug.getState()?.["mode"]).toBe("hub");
      expect(debug.getState()?.["hubModal"]).toBe("none");

      // 1. Live Hub pointer lock works and is released cleanly when Barracks opens
      const canvasEl = rawContainer.findOne((el) => el.tagName === "CANVAS");
      canvasEl?.dispatch("pointerdown", { button: 0 });
      expect(canvasEl?.requestPointerLock).toHaveBeenCalledOnce();
      doc.pointerLockElement = canvasEl;
      doc.dispatch("pointerlockchange");
      expect(debug.getState()?.["pointerLocked"]).toBe(true);

      // Clear transition guard frame
      debug.invoke("stepFrame");

      // 2. Walk to Barracks Terminal and interact in-world -> opens Barracks & unlocks pointer cleanly without pausing
      actions?.["setPlayerPose"]?.(13.8, -71.5, 0, 0);
      inputCtrl.setJustPressed({ actionSecondary: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      expect(debug.getState()?.["hubModal"]).toBe("barracks");
      expect(debug.getState()?.["isPaused"]).toBe(false);
      expect(doc.exitPointerLock).toHaveBeenCalled();

      // Cancel closes Barracks back to live Hub
      inputCtrl.setJustPressed({ cancel: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      expect(debug.getState()?.["hubModal"]).toBe("none");

      // 3. Walk to Class Locker, interact, cycle right -> confirm equips & closes locker
      debug.invoke("stepFrame");
      actions?.["setPlayerPose"]?.(-13.2, -74.0, 0, 0);
      inputCtrl.setJustPressed({ actionSecondary: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      expect(debug.getState()?.["hubModal"]).toBe("locker");

      inputCtrl.setJustPressed({ right: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({ confirm: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      expect(debug.getState()?.["classId"]).toBe("operator");
      expect(debug.getState()?.["hubModal"]).toBe("none");

      // 4. Maverick Bay is non-interactable in Outpost Hub + Ammo Bench refill
      debug.invoke("stepFrame");
      actions?.["setPlayerPose"]?.(7.5, -62.5, 0, 0);
      inputCtrl.setJustPressed({ actionSecondary: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      expect((debug.getState()?.["vehicle"] as { hornCooldownSec: number }).hornCooldownSec).toBe(
        0,
      );

      actions?.["setPlayerPose"]?.(-9.5, -71.5, 0, 0);
      inputCtrl.setJustPressed({ actionSecondary: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});

      // 5. Firing Range target hit, jump/land viewmodel motion, and AR + Flamethrower reload stages (mag/tank drop)
      const hitOk = actions?.["hitRangeTarget"]?.(0, true);
      expect(hitOk).toBe(true);
      expect(debug.getState()?.["rangeHits"]).toBe(1);
      expect(debug.getState()?.["rangeHeadshots"]).toBe(1);

      // Jump & land on Outpost terrace to exercise airborne -> touchdown ViewmodelMotionInput
      inputCtrl.setJustPressed({ confirm: true });
      actions?.["step"]?.(1 / 60);
      inputCtrl.setJustPressed({});
      for (let i = 0; i < 45; i += 1) {
        actions?.["step"]?.(1 / 60);
      }

      // Trigger AR fire + reload stages (emits weapon-fire shell + mag-out dropped mag)
      actions?.["fireShot"]?.();
      actions?.["startReload"]?.();
      for (let i = 0; i < 50; i += 1) {
        actions?.["step"]?.(1 / 30);
      }

      // Trigger Flamethrower reload stages (emits tank-hiss dropped fuel canister)
      actions?.["setWeapon"]?.("flamethrower");
      actions?.["startReload"]?.();
      for (let i = 0; i < 60; i += 1) {
        actions?.["step"]?.(1 / 30);
      }

      // 6. Deploy OP 03: SLOB BLITZ, test Helipad fortifications, 4-state audio (explore -> horde -> boss -> silent)
      actions?.["selectOperation"]?.("slob-blitz");
      expect(debug.getState()?.["operationId"]).toBe("slob-blitz");
      actions?.["startMission"]?.("strike", "slob-blitz");
      expect(debug.getState()?.["mode"]).toBe("playing");
      expect(debug.getState()?.["spareParts"]).toBe(4);

      expect(actions?.["buildFortification"]?.(0)).toBe(true);
      expect(actions?.["buildFortification"]?.("fort-lot-center")).toBe(true);
      expect(debug.getState()?.["fortificationsBuilt"]).toBe(2);
      expect(debug.getState()?.["spareParts"]).toBe(1);

      // Transition audio through horde & boss states and verify boss state exposed in getState()
      actions?.["spawnHorde"]?.(0, 48, 8);
      actions?.["step"]?.(1 / 60);
      actions?.["spawnBoss"]?.(0, 68);
      actions?.["step"]?.(1 / 60);
      const bossState = debug.getState()?.["boss"] as {
        alive: boolean;
        hp: number;
        telegraph: string;
      } | null;
      expect(bossState).not.toBeNull();
      expect(bossState?.alive).toBe(true);
      expect(bossState?.hp).toBeGreaterThan(0);

      // Camera & stage aliases + forceWin + enterHub
      actions?.["setCamera"]?.(2, 6, 40, 0, 0.1, 0.9);
      expect((debug.getState()?.["camera"] as { y: number }).y).toBeCloseTo(6, 1);
      actions?.["clearCamera"]?.();
      actions?.["setStage"]?.("extraction");
      expect(debug.getState()?.["stage"]).toBe("extraction");
      actions?.["setGodMode"]?.(true);
      actions?.["forceWin"]?.();
      expect(debug.getState()?.["mode"]).toBe("victory");

      actions?.["enterHub"]?.("medic");
      expect(debug.getState()?.["mode"]).toBe("hub");
      expect(debug.getState()?.["classId"]).toBe("medic");

      handle.dispose();
    } finally {
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    }
  });

  it("toggles Stage 5 shader warmup, skips redundant 3D sync while paused, skips KBM rumble, and coalesces gamepad rumble", async () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const { loader } = createMockModelLoader();
    const engineRef: { current: NullEngine | null } = { current: null };

    // Spy on Stage 5 setShaderWarmupActive(true -> false) hook on ToxicEntitiesRenderer
    const warmupCalls: boolean[] = [];
    const proto = ToxicEntitiesRenderer.prototype as unknown as {
      setShaderWarmupActive?: (active: boolean) => void;
    };
    const origWarmup = proto.setShaderWarmupActive;
    proto.setShaderWarmupActive = function (this: ToxicEntitiesRenderer, active: boolean) {
      warmupCalls.push(active);
      origWarmup?.call(this, active);
    };

    const worldSyncSpy = vi.spyOn(ToxicWorldRenderer.prototype, "sync");
    const entitiesSyncSpy = vi.spyOn(ToxicEntitiesRenderer.prototype, "sync");
    const vmSyncSpy = vi.spyOn(ToxicViewmodelRenderer.prototype, "sync");

    const pendingFrames: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        pendingFrames.push(resolve);
      });

    try {
      const handle = mountSludgeSquad(
        container,
        {
          input: inputCtrl.reader,
          pollInput: () => inputCtrl.reader.getSnapshot(),
          returnToLauncher: vi.fn(),
          debug,
          getAudioContext: () => null,
        },
        {
          engineFactory: () => {
            const engine = new NullEngine();
            engineRef.current = engine;
            return engine;
          },
          modelLoader: loader,
          storage: createMemoryStorage(),
          startInTitle: false,
          progressiveLoading: true,
          yieldFrame,
        },
      );

      // Advance progressive startup frame by frame, observing Stage 5 warmup passes (forward -> 180 deg behind -> restored)
      const observedWarmupCameras: { yaw: number; fov: number }[] = [];
      let guard = 0;
      while (debug.getState()?.["loading"] === true && guard < 160) {
        guard += 1;
        if (warmupCalls.length === 1) {
          const cam = debug.getState()?.["camera"] as { yaw: number; fov: number } | undefined;
          if (cam) {
            observedWarmupCameras.push({ yaw: cam.yaw, fov: cam.fov });
          }
        }
        pendingFrames.shift()?.();
        await Promise.resolve();
        await Promise.resolve();
      }
      expect(debug.getState()?.["loading"]).toBe(false);
      expect(warmupCalls).toEqual([true, false]);
      // Stage 5 ran 2 wide-FOV warmup passes: pass 1 forward (yaw ~ 0), pass 2 rotated 180 deg (yaw ~ pi)
      expect(observedWarmupCameras.length).toBeGreaterThanOrEqual(2);
      expect(observedWarmupCameras[0]?.fov).toBeGreaterThan(2.0);
      expect(Math.abs((observedWarmupCameras[1]?.yaw ?? 0) - Math.PI)).toBeLessThan(0.05);
      // After warmup completes, camera restores exact normal FPS FOV & Hub facing yaw
      const finalCam = debug.getState()?.["camera"] as { yaw: number; fov: number };
      expect(finalCam.fov).toBeCloseTo(0.96, 2);
      expect(Math.abs(finalCam.yaw)).toBeLessThan(0.05);

      const actions = debug.getActive()?.actions;
      // Clear 1-frame post-transition guard
      debug.invoke("stepFrame");

      // 1. KBM firing (gamepadConnected = false) MUST NOT invoke rumble()
      inputCtrl.setGamepadConnected(false);
      inputCtrl.rumble.mockClear();
      actions?.["setPlayerPose"]?.(-16, -28, 0, 0.08);
      inputCtrl.setHeld({ triggerRight: true, triggerLeft: true });
      debug.invoke("stepFrame");
      inputCtrl.setHeld({});
      expect(inputCtrl.rumble).not.toHaveBeenCalled();

      // 2. Gamepad firing into explosive red barrel triggers weapon-fire + explosion in same tick -> coalesced to 1 rumble!
      actions?.["resetRun"]?.();
      debug.invoke("stepFrame");
      inputCtrl.setGamepadConnected(true);
      inputCtrl.rumble.mockClear();
      actions?.["setPlayerPose"]?.(-16, -28, 0, 0.08);
      inputCtrl.setHeld({ triggerRight: true, triggerLeft: true });
      debug.invoke("stepFrame");
      inputCtrl.setHeld({});
      expect(inputCtrl.rumble).toHaveBeenCalledTimes(1);
      expect(inputCtrl.rumble).toHaveBeenCalledWith(
        expect.objectContaining({ durationMs: 340, strongMagnitude: 1.0 }),
      );

      // 3. Paused frames skip redundant 3D world/entity/viewmodel sync after the first paused sync
      actions?.["openPause"]?.();
      expect(debug.getState()?.["isPaused"]).toBe(true);
      worldSyncSpy.mockClear();
      entitiesSyncSpy.mockClear();
      vmSyncSpy.mockClear();

      // Tick controller.update() 6 times while paused
      for (let i = 0; i < 6; i += 1) {
        debug.invoke("stepFrame");
      }
      // First paused frame syncs once (1), subsequent 5 paused frames skip 3D sync completely!
      expect(worldSyncSpy).toHaveBeenCalledTimes(1);
      expect(entitiesSyncSpy).toHaveBeenCalledTimes(1);
      expect(vmSyncSpy).toHaveBeenCalledTimes(1);

      // Unpausing resumes live 3D sync cleanly
      actions?.["closePause"]?.();
      debug.invoke("stepFrame");
      expect(worldSyncSpy.mock.calls.length).toBeGreaterThan(1);

      handle.dispose();
    } finally {
      if (origWarmup === undefined) {
        Reflect.deleteProperty(proto, "setShaderWarmupActive");
      } else {
        proto.setShaderWarmupActive = origWarmup;
      }
      worldSyncSpy.mockRestore();
      entitiesSyncSpy.mockRestore();
      vmSyncSpy.mockRestore();
    }
  });

  it("drives dynamic blast flash light on existing toxic-fx-flash (<=4 lights) with rapid 0.32s decay and supports swap/grenade/flamethrower/explosion debug hooks", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engineRef: { current: NullEngine | null } = { current: null };

    const handle = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef.current = engine;
          return engine;
        },
        storage: createMemoryStorage(),
        startInTitle: false,
      },
    );

    const scene = engineRef.current?.scenes[0];
    expect(scene).toBeDefined();
    const initialLightCount = scene?.lights.length ?? 0;
    const actions = debug.getActive()?.actions;

    // 1. Trigger nearby explosion -> drives existing toxic-fx-flash bright warm-orange without adding a 5th light
    actions?.["spawnExplosion"]?.();
    expect(scene?.lights.length).toBe(initialLightCount);
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);
    const peakBlastIntensity = Number(debug.getState()?.["blastLightIntensity"] ?? 0);
    expect(peakBlastIntensity).toBeGreaterThan(6);

    // Advance 0.16s -> intensity drops rapidly (quadratic decay over 0.32s)
    for (let i = 0; i < 10; i += 1) {
      actions?.["stepFrame"]?.(1 / 60);
    }
    const midBlastIntensity = Number(debug.getState()?.["blastLightIntensity"] ?? 0);
    expect(midBlastIntensity).toBeLessThan(peakBlastIntensity * 0.55);

    // Advance past 0.32s -> transient flash decays cleanly
    for (let i = 0; i < 16; i += 1) {
      actions?.["stepFrame"]?.(1 / 60);
    }
    expect(Number(debug.getState()?.["blastLightIntensity"] ?? 0)).toBeLessThan(midBlastIntensity);

    // 2. Debug swapWeapon scrubs mid-swap cleanly & exposes swap state
    actions?.["setWeapon"]?.("assault-rifle");
    actions?.["swapWeapon"]?.("holo-shotgun", 0.25);
    const swapPlayer = debug.getState()?.["player"] as {
      activeWeapon: string;
      weaponSwapFrom: string;
      weaponSwapTimerSec: number;
    };
    expect(swapPlayer.activeWeapon).toBe("holo-shotgun");
    expect(swapPlayer.weaponSwapFrom).toBe("assault-rifle");
    expect(swapPlayer.weaponSwapTimerSec).toBeGreaterThan(0.3);

    // 3. Debug throwGrenade triggers throw animation timer cleanly
    actions?.["throwGrenade"]?.(0.3);
    expect(
      (debug.getState()?.["player"] as { grenadeThrowTimerSec: number }).grenadeThrowTimerSec,
    ).toBeCloseTo(0.35, 2);

    // 4. Debug fireFlamethrower emits world-space flame puffs with zero cones
    actions?.["fireFlamethrower"]?.(10);
    expect(scene?.getMeshByName("vm-flame-cone")).toBeNull();
    const puffProto = scene?.getMeshByName("vm-flame-puff-proto") as Mesh | null;
    expect(puffProto?.isEnabled()).toBe(true);
    expect(puffProto?.thinInstanceCount ?? 0).toBeGreaterThan(4);

    // 5. Frozen debug mode: fireFlamethrower & stepFrame still advance visualDt cleanly (no dt=0 starvation)
    actions?.["resetRun"]?.();
    actions?.["freezeSim"]?.(true);
    expect(debug.getState()?.["frozen"]).toBe(true);

    actions?.["fireFlamethrower"]?.(16);
    expect(puffProto?.isEnabled()).toBe(true);
    const frozenPuffCount = puffProto?.thinInstanceCount ?? 0;
    expect(frozenPuffCount).toBeGreaterThan(8);
    // World-space puffs actually travel & expand forward instead of stacking at age=0
    const frozenPuffMats = (puffProto?.thinInstanceGetWorldMatrices() ?? []).slice(
      0,
      frozenPuffCount,
    );
    const maxFrozenPuffScale = frozenPuffMats.reduce(
      (acc, mat) => Math.max(acc, Math.hypot(mat.m[0] ?? 0, mat.m[1] ?? 0, mat.m[2] ?? 0)),
      0,
    );
    expect(maxFrozenPuffScale).toBeGreaterThan(0.45);
    const zMin = frozenPuffMats.reduce(
      (acc, mat) => Math.min(acc, mat.m[14] ?? Infinity),
      Infinity,
    );
    const zMax = frozenPuffMats.reduce(
      (acc, mat) => Math.max(acc, mat.m[14] ?? -Infinity),
      -Infinity,
    );
    expect(zMax - zMin).toBeGreaterThan(1.2);

    // Frozen explosion light flash decays deterministically across stepFrame while staying frozen
    actions?.["spawnExplosion"]?.();
    const frozenPeakBlast = Number(debug.getState()?.["blastLightIntensity"] ?? 0);
    expect(frozenPeakBlast).toBeGreaterThan(6);
    for (let i = 0; i < 10; i += 1) {
      actions?.["stepFrame"]?.(1 / 60);
    }
    expect(debug.getState()?.["frozen"]).toBe(true);
    expect(Number(debug.getState()?.["blastLightIntensity"] ?? 0)).toBeLessThan(
      frozenPeakBlast * 0.55,
    );

    handle.dispose();
  });

  it("enforces Up/Down-only navigation on Pause & Game Over menus, returns to Hub on Game Over cancel, and drives muzzle bounce & turret/hold debug hooks", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountSludgeSquad(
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
        startInTitle: false,
      },
    );

    const actions = debug.getActive()?.actions;

    // 1. Pause menu: strictly Up/Down only — Left/Right/D-Pad Left/Right MUST NOT move focus
    actions?.["openPause"]?.();
    expect(debug.getState()?.["isPaused"]).toBe(true);
    expect(debug.getState()?.["focusIndex"]).toBe(0);

    for (const ignored of ["left", "right", "dpadLeft", "dpadRight"] as const) {
      inputCtrl.setJustPressed({ [ignored]: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["focusIndex"]).toBe(0);
    }

    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(1);

    inputCtrl.setJustPressed({ dpadDown: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(2);

    inputCtrl.setJustPressed({ up: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(1);

    inputCtrl.setJustPressed({ dpadUp: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(0);
    inputCtrl.setJustPressed({});
    actions?.["closePause"]?.();

    // 2. Game Over menu: strictly Up/Down only, and cancel (B/Esc) returns to Outpost Hub (NOT launcher)
    actions?.["triggerVictory"]?.();
    expect(debug.getState()?.["mode"]).toBe("victory");
    expect(debug.getState()?.["focusIndex"]).toBe(0);

    for (const ignored of ["left", "right", "dpadLeft", "dpadRight"] as const) {
      inputCtrl.setJustPressed({ [ignored]: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["focusIndex"]).toBe(0);
    }

    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(1);

    inputCtrl.setJustPressed({ up: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(0);

    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("hub");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // 3. Dynamic muzzle flash light bounce on AR, Shotgun, and Maverick roof HMG (<= 4 active lights)
    actions?.["startMission"]?.("strike", "sludge-valley");
    debug.invoke("stepFrame"); // clear 1-frame postTransitionGuardFrames

    actions?.["setWeapon"]?.("assault-rifle");
    actions?.["fireMuzzleFlash"]?.();
    expect(Number(debug.getState()?.["blastLightIntensity"] ?? 0)).toBeGreaterThanOrEqual(1.8);
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);

    // Explosion light flash takes priority over muzzle flash bounce
    actions?.["spawnExplosion"]?.();
    const explosionIntensity = Number(debug.getState()?.["blastLightIntensity"] ?? 0);
    expect(explosionIntensity).toBeGreaterThan(6);
    actions?.["fireMuzzleFlash"]?.();
    expect(Number(debug.getState()?.["blastLightIntensity"] ?? 0)).toBeGreaterThan(6);

    // Clear blast flash, then fire Maverick roof HMG via fireVehicleTurret debug hook
    actions?.["resetVisualPhase"]?.();
    actions?.["fireVehicleTurret"]?.();
    expect(debug.getState()?.["inVehicle"]).toBe(true);
    expect(Number(debug.getState()?.["blastLightIntensity"] ?? 0)).toBeGreaterThanOrEqual(3.0);
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);

    // 4. setInteractHoldProgress debug hook executes cleanly
    actions?.["exitVehicle"]?.();
    actions?.["setInteractHoldProgress"]?.(0.65);
    expect(typeof debug.getState()?.["interactHoldProgress"]).toBe("number");

    handle.dispose();
  });

  it("tracks Strike fireballs & ground fire patches with pooled toxic-fx-flash (<=4 lights) and supports all Phase 4 debug actions with zero camera roll", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engineRef: { current: NullEngine | null } = { current: null };

    const handle = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef.current = engine;
          return engine;
        },
        storage: createMemoryStorage(),
        startInTitle: false,
      },
    );

    const scene = engineRef.current?.scenes[0];
    expect(scene).toBeDefined();
    const initialLightCount = scene?.lights.length ?? 0;
    const actions = debug.getActive()?.actions;

    // Clear initial postTransitionGuardFrames
    debug.invoke("stepFrame");

    // 1. triggerSkillCast("strike", 0.35) launches fireball & tracks pooled toxic-fx-flash without adding a 5th light
    actions?.["triggerSkillCast"]?.("strike", 0.35);
    expect(debug.getState()?.["classId"]).toBe("strike");
    expect(
      (debug.getState()?.["player"] as { skillCastTimerSec: number }).skillCastTimerSec,
    ).toBeGreaterThan(0.2);
    expect(scene?.lights.length).toBe(initialLightCount);
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);
    expect(Number(debug.getState()?.["blastLightIntensity"] ?? 0)).toBeGreaterThan(2.2);

    // 2. triggerSkillCast works for medic / defender / operator cleanly
    for (const cls of ["medic", "defender", "operator"] as const) {
      actions?.["triggerSkillCast"]?.(cls, 0.35);
      expect(debug.getState()?.["classId"]).toBe(cls);
      expect(
        (debug.getState()?.["player"] as { skillCastTimerSec: number }).skillCastTimerSec,
      ).toBeGreaterThan(0.2);
    }

    // 3. spawnGroundFire spawns patch & softly drives toxic-fx-flash when no blast/fireball is active
    actions?.["resetRun"]?.();
    actions?.["spawnGroundFire"]?.(0, -64, 2.6);
    expect(Number(debug.getState()?.["groundFireCount"])).toBeGreaterThanOrEqual(1);
    expect(scene?.lights.length).toBe(initialLightCount);
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);
    expect(Number(debug.getState()?.["blastLightIntensity"] ?? 0)).toBeGreaterThan(0.8);

    // 4. spawnEmergingHorde populates emerging zombies cleanly
    const hordeBefore = Number(debug.getState()?.["activeHordeCount"] ?? 0);
    actions?.["spawnEmergingHorde"]?.(0, -56, 5, 0.45);
    expect(Number(debug.getState()?.["activeHordeCount"] ?? 0)).toBeGreaterThanOrEqual(
      hordeBefore + 5,
    );

    // 5. toggleAds locks ADS on (and persists across stepFrame) then toggles back off
    const adsOn = actions?.["toggleAds"]?.(true);
    expect(adsOn).toBe(true);
    expect((debug.getState()?.["player"] as { adsBlend: number }).adsBlend).toBeCloseTo(1, 2);
    expect((debug.getState()?.["camera"] as { fov: number }).fov).toBeLessThan(0.7);
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { adsBlend: number }).adsBlend).toBeCloseTo(1, 2);

    const adsOff = actions?.["toggleAds"]?.();
    expect(adsOff).toBe(false);
    expect((debug.getState()?.["player"] as { adsBlend: number }).adsBlend).toBeCloseTo(0, 2);

    // 6. triggerEmp enters Maverick if needed and fires EMP blast cleanly (<= 4 active lights)
    const empTriggered = actions?.["triggerEmp"]?.();
    expect(empTriggered).toBe(true);
    expect(debug.getState()?.["inVehicle"]).toBe(true);
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);

    // 7. triggerBossCharge spawns/triggers Slob Boss bull rush telegraph lane
    actions?.["exitVehicle"]?.();
    actions?.["triggerBossCharge"]?.();
    expect(debug.getState()?.["bossChargeLaneActive"]).toBe(true);
    const bossInfo = debug.getState()?.["boss"] as { telegraph: string } | null;
    expect(bossInfo?.telegraph).toBe("charge");

    // 8. Solid melee hit pitch kick strictly preserves zero camera roll & upright upVector
    actions?.["spawnBoss"]?.(0, 68);
    actions?.["setPlayerPose"]?.(0, 65.8, 0, -0.2);
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    const cam = scene?.activeCamera;
    expect(cam?.upVector.x).toBeCloseTo(0, 5);
    expect(cam?.upVector.y).toBeCloseTo(1, 5);
    expect(cam?.upVector.z).toBeCloseTo(0, 5);
    if (cam) {
      scene.render();
      const view = cam.getViewMatrix();
      expect(Math.abs(view.m[4] ?? 0)).toBeLessThan(1e-5);
    }

    handle.dispose();
  });

  it("batches same-material ALPHA_ADD and ground-decal submeshes contiguously while keeping ALPHA_COMBINE back-to-front", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("sort-cam", new Vector3(0, 2, 0), scene);
    camera.computeWorldMatrix();

    const decalMat = new StandardMaterial("maverick-tire-track-mat", scene);
    decalMat.alphaMode = Constants.ALPHA_COMBINE;
    decalMat.disableDepthWrite = true;

    const zOffsetDecalMat = new StandardMaterial("blood-decal-test", scene);
    zOffsetDecalMat.alphaMode = Constants.ALPHA_COMBINE;
    zOffsetDecalMat.zOffset = -1.5;

    const combineMat = new StandardMaterial("smoke-plume-mat", scene);
    combineMat.alphaMode = Constants.ALPHA_COMBINE;
    combineMat.alpha = 0.5;

    const addRainMat = new StandardMaterial("toxic-rain-mat", scene);
    addRainMat.alphaMode = Constants.ALPHA_ADD;

    const addFlameMat = new StandardMaterial("ground-fire-flame-mat", scene);
    addFlameMat.alphaMode = Constants.ALPHA_ADD;

    const makePlane = (name: string, z: number, mat: StandardMaterial) => {
      const m = CreatePlane(name, { size: 1 }, scene);
      m.position.set(0, 1, z);
      m.material = mat;
      m.computeWorldMatrix(true);
      m.refreshBoundingInfo();
      return m.subMeshes[0];
    };

    // Intentionally interleave distances across materials & layers
    const decalNear = makePlane("decal-near", 3, decalMat);
    const decalFar = makePlane("decal-far", 40, zOffsetDecalMat);
    const decalMid = makePlane("decal-mid", 18, decalMat);
    const smokeNear = makePlane("smoke-near", 5, combineMat);
    const smokeFar = makePlane("smoke-far", 35, combineMat);
    const smokeMid = makePlane("smoke-mid", 16, combineMat);
    const rainNear = makePlane("rain-near", 4, addRainMat);
    const flameMid = makePlane("flame-mid", 14, addFlameMat);
    const rainFar = makePlane("rain-far", 38, addRainMat);
    const flameNear = makePlane("flame-near", 6, addFlameMat);

    const list = [
      rainNear,
      smokeNear,
      flameMid,
      decalNear,
      smokeFar,
      rainFar,
      decalFar,
      smokeMid,
      flameNear,
      decalMid,
    ].filter((sm): sm is NonNullable<typeof sm> => sm !== undefined);
    expect(list).toHaveLength(10);

    const compare = createTransparentSubMeshComparator(camera);
    list.sort(compare);

    const names = list.map((sm) => sm.getMesh().name);

    // Layer 0 (Ground Decals) renders first, grouped contiguously by material.uniqueId (ignoring distance!)
    expect(names.slice(0, 3)).toEqual(["decal-near", "decal-mid", "decal-far"]);

    // Layer 1 (ALPHA_COMBINE volumetric smoke) renders middle, strictly back-to-front (far -> mid -> near)
    expect(names.slice(3, 6)).toEqual(["smoke-far", "smoke-mid", "smoke-near"]);

    // Layer 2 (ALPHA_ADD commutative VFX) renders last, grouped contiguously by material.uniqueId (ignoring distance!)
    expect(names.slice(6, 10)).toEqual(["rain-near", "rain-far", "flame-mid", "flame-near"]);

    scene.dispose();
    engine.dispose();
  });

  it("persists Pause settings (audioMuted, lookSensitivity, invertY), enforces left/right setting-row guard, scales look, and exposes Goon/Artillery/RenderStats debug actions", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    // Mount 1: open Pause and verify 7-row navigation + left/right guard
    const engineRef1: { current: NullEngine | null } = { current: null };
    const handle1 = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef1.current = engine;
          return engine;
        },
        storage,
        startInTitle: false,
      },
    );

    const actions1 = debug.getActive()?.actions;
    expect(debug.getState()?.["totalModels"]).toBe(55);
    expect(debug.getState()?.["audioMuted"]).toBe(false);
    expect(debug.getState()?.["lookSensitivity"]).toBe("medium");
    expect(debug.getState()?.["invertY"]).toBe(false);

    // Open Pause (focusIndex = 0: RESUME)
    actions1?.["openPause"]?.();
    expect(debug.getState()?.["isPaused"]).toBe(true);
    expect(debug.getState()?.["focusIndex"]).toBe(0);

    // left/right on non-setting buttons 0..3 MUST NOT change focus or mutate settings
    for (let row = 0; row < 4; row += 1) {
      expect(debug.getState()?.["focusIndex"]).toBe(row);
      inputCtrl.setJustPressed({ right: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["focusIndex"]).toBe(row);
      expect(debug.getState()?.["audioMuted"]).toBe(false);
      expect(debug.getState()?.["lookSensitivity"]).toBe("medium");
      expect(debug.getState()?.["invertY"]).toBe(false);

      inputCtrl.setJustPressed({ left: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["focusIndex"]).toBe(row);

      inputCtrl.setJustPressed({ down: true });
      debug.invoke("stepFrame");
    }

    // Now at row 4 (AUDIO): right toggles audioMuted -> true and persists
    expect(debug.getState()?.["focusIndex"]).toBe(4);
    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["audioMuted"]).toBe(true);
    expect(loadProgress(storage).audioMuted).toBe(true);

    // Move to row 5 (LOOK SENSITIVITY): right cycles medium -> high; left cycles high -> medium -> low -> high
    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(5);
    inputCtrl.setJustPressed({ right: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["lookSensitivity"]).toBe("high");
    expect(loadProgress(storage).lookSensitivity).toBe("high");

    // Move to row 6 (INVERT Y): confirm toggles invertY -> true and persists
    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(6);
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["invertY"]).toBe(true);
    expect(loadProgress(storage).invertY).toBe(true);

    // Move through new Pause audio/subtitle rows (7: SFX, 8: MUSIC, 9: VOICE, 10: SUBTITLES)
    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(7);
    inputCtrl.setJustPressed({ left: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["sfxVolume"]).toBeCloseTo(0.9, 2);
    expect(loadProgress(storage).sfxVolume).toBeCloseTo(0.9, 2);

    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(8);
    inputCtrl.setJustPressed({ left: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["musicVolume"]).toBeCloseTo(0.9, 2);
    expect(loadProgress(storage).musicVolume).toBeCloseTo(0.9, 2);

    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(9);
    inputCtrl.setJustPressed({ left: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["voiceVolume"]).toBeCloseTo(0.9, 2);
    expect(loadProgress(storage).voiceVolume).toBeCloseTo(0.9, 2);

    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(10);
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["subtitlesEnabled"]).toBe(false);
    expect(loadProgress(storage).subtitlesEnabled).toBe(false);

    // Down from row 10 wraps back to row 0; Up wraps back to row 10
    inputCtrl.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(0);
    inputCtrl.setJustPressed({ up: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["focusIndex"]).toBe(10);

    inputCtrl.setJustPressed({});
    actions1?.["closePause"]?.();

    // Verify new debug actions: spawnGoon, triggerBossArtillery, getRenderStats
    const spawnedGoon = actions1?.["spawnGoon"]?.(4, -50) as
      { id: number; x: number; z: number; hp: number } | undefined;
    expect(spawnedGoon?.hp).toBe(420);

    actions1?.["triggerBossArtillery"]?.(false);
    expect((debug.getState()?.["boss"] as { telegraph: string } | null)?.telegraph).toBe(
      "artillery",
    );
    actions1?.["triggerBossArtillery"]?.(true);
    expect((debug.getState()?.["boss"] as { attackKind: string } | null)?.attackKind).toBe(
      "artillery-recover",
    );

    const renderStats = actions1?.["getRenderStats"]?.() as
      | {
          totalModels: number;
          loadedModels: number;
          activeLights: number;
          activeMeshes: number;
          drawCalls: number;
          explosionFireInstances: number;
          explosionSmokeInstances: number;
        }
      | undefined;
    expect(renderStats?.totalModels).toBe(55);
    expect(renderStats?.activeLights).toBeLessThanOrEqual(4);
    expect(typeof renderStats?.activeMeshes).toBe("number");
    expect(typeof renderStats?.drawCalls).toBe("number");
    expect(Number.isFinite(renderStats?.drawCalls)).toBe(true);
    expect(renderStats?.drawCalls).toBeGreaterThanOrEqual(0);
    expect(renderStats?.explosionFireInstances).toBe(0);
    expect(renderStats?.explosionSmokeInstances).toBe(0);

    // Verify SceneInstrumentation resets per-frame draw calls on each render instead of accumulating unboundedly
    const engine1 = engineRef1.current;
    const scene1 = engine1?.scenes[0];
    expect(scene1).toBeDefined();
    expect(scene1?.onBeforeAnimationsObservable.hasObservers()).toBe(true);
    const drawCallsCounter = Reflect.get(engine1 as object, "_drawCalls") as
      { addCount: (count: number, fetchResult: boolean) => void } | undefined;
    expect(drawCallsCounter).toBeDefined();
    scene1?.render();
    drawCallsCounter?.addCount(42, false);
    const frame1Stats = actions1?.["getRenderStats"]?.() as { drawCalls: number } | undefined;
    expect(frame1Stats?.drawCalls).toBe(42);

    // Rendering the next frame must invoke fetchNewFrame(), resetting drawCalls rather than summing to 59
    scene1?.render();
    drawCallsCounter?.addCount(17, false);
    const frame2Stats = actions1?.["getRenderStats"]?.() as { drawCalls: number } | undefined;
    expect(frame2Stats?.drawCalls).toBe(17);

    // Multiple consecutive ticks + renders stay bounded per frame
    for (let i = 0; i < 4; i += 1) {
      debug.invoke("stepFrame");
      scene1?.render();
    }
    const steadyStats = actions1?.["getRenderStats"]?.() as { drawCalls: number } | undefined;
    expect(Number.isFinite(steadyStats?.drawCalls)).toBe(true);
    expect(steadyStats?.drawCalls).toBeGreaterThanOrEqual(0);
    expect(steadyStats?.drawCalls).toBeLessThan(42);

    handle1.dispose();

    // SceneInstrumentation detaches its observers cleanly and post-dispose getRenderStats() never throws
    expect(scene1?.onBeforeAnimationsObservable.hasObservers()).toBe(false);
    expect(scene1?.onAfterRenderObservable.hasObservers()).toBe(false);
    const disposedStats = actions1?.["getRenderStats"]?.() as { drawCalls: number } | undefined;
    expect(disposedStats?.drawCalls).toBe(0);

    // Mount 2: re-hydrates persisted settings and verifies lookSensitivity + invertY scaling on mouse & stick
    const handle2 = mountSludgeSquad(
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
        startInTitle: false,
      },
    );

    expect(debug.getState()?.["audioMuted"]).toBe(true);
    expect(debug.getState()?.["lookSensitivity"]).toBe("high");
    expect(debug.getState()?.["invertY"]).toBe(true);

    const actions2 = debug.getActive()?.actions;
    const canvasEl = rawContainer.findOne((el) => el.tagName === "CANVAS");
    doc.pointerLockElement = canvasEl;
    doc.dispatch("pointerlockchange");

    // Measure mouse yaw/pitch delta with sensitivity="high", invertY=true
    actions2?.["setPlayerPose"]?.(0, -68, 0, 0);
    doc.dispatch("mousemove", { movementX: 100, movementY: 50 });
    debug.invoke("stepFrame");
    const highInvPlayer = debug.getState()?.["player"] as { yaw: number; pitch: number };

    // Compare with sensitivity="low", invertY=false
    actions2?.["setLookSensitivity"]?.("low");
    actions2?.["setInvertY"]?.(false);
    actions2?.["setAudioMuted"]?.(false);
    expect(debug.getState()?.["audioMuted"]).toBe(false);
    actions2?.["setPlayerPose"]?.(0, -68, 0, 0);
    doc.dispatch("mousemove", { movementX: 100, movementY: 50 });
    debug.invoke("stepFrame");
    const lowNormPlayer = debug.getState()?.["player"] as { yaw: number; pitch: number };

    expect(highInvPlayer.yaw).toBeGreaterThan(lowNormPlayer.yaw * 1.8);
    expect(Math.sign(highInvPlayer.pitch)).toBe(-Math.sign(lowNormPlayer.pitch));

    // Also verify gamepad right-stick look applies invertY and sensitivity
    actions2?.["setInvertY"]?.(true);
    actions2?.["setLookSensitivity"]?.("high");
    actions2?.["setPlayerPose"]?.(0, -68, 0, 0);
    inputCtrl.setAxes({ aimX: 0.5, aimY: 0.5 });
    debug.invoke("stepFrame");
    const stickHighInv = debug.getState()?.["player"] as { yaw: number; pitch: number };

    actions2?.["setInvertY"]?.(false);
    actions2?.["setLookSensitivity"]?.("low");
    actions2?.["setPlayerPose"]?.(0, -68, 0, 0);
    inputCtrl.setAxes({ aimX: 0.5, aimY: 0.5 });
    debug.invoke("stepFrame");
    const stickLowNorm = debug.getState()?.["player"] as { yaw: number; pitch: number };
    inputCtrl.setAxes({});

    expect(stickHighInv.yaw).toBeGreaterThan(stickLowNorm.yaw * 1.8);
    expect(Math.sign(stickHighInv.pitch)).toBe(-Math.sign(stickLowNorm.pitch));

    handle2.dispose();
  });

  it("caches transparent sort decal-name classification per material in a WeakMap while respecting live numeric flags", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("sort-cache-cam", new Vector3(0, 2, 0), scene);
    camera.computeWorldMatrix();

    const decalMat = new StandardMaterial("acid-puddle-mat", scene);
    decalMat.alphaMode = Constants.ALPHA_COMBINE;
    decalMat.disableDepthWrite = true;

    const smokeMat = new StandardMaterial("smoke-plume-cache-mat", scene);
    smokeMat.alphaMode = Constants.ALPHA_COMBINE;
    smokeMat.disableDepthWrite = true;

    const decalNameSpy = vi.fn(() => "acid-puddle-mat");
    const smokeNameSpy = vi.fn(() => "smoke-plume-cache-mat");
    Object.defineProperty(decalMat, "name", { configurable: true, get: decalNameSpy });
    Object.defineProperty(smokeMat, "name", { configurable: true, get: smokeNameSpy });

    const makePlane = (name: string, z: number, mat: StandardMaterial) => {
      const m = CreatePlane(name, { size: 1 }, scene);
      m.position.set(0, 1, z);
      m.material = mat;
      m.computeWorldMatrix(true);
      m.refreshBoundingInfo();
      return m.subMeshes[0];
    };

    const decalNear = makePlane("decal-cache-near", 4, decalMat);
    const smokeFar = makePlane("smoke-cache-far", 30, smokeMat);
    const smokeNear = makePlane("smoke-cache-near", 8, smokeMat);
    const list = [smokeNear, decalNear, smokeFar].filter(
      (sm): sm is NonNullable<typeof sm> => sm !== undefined,
    );
    expect(list).toHaveLength(3);

    const compare = createTransparentSubMeshComparator(camera);
    for (let i = 0; i < 6; i += 1) {
      list.reverse();
      list.sort(compare);
    }

    expect(list.map((sm) => sm.getMesh().name)).toEqual([
      "decal-cache-near",
      "smoke-cache-far",
      "smoke-cache-near",
    ]);
    // Name classification is cached in WeakMap so mat.name is inspected at most once per material lifetime
    expect(decalNameSpy).toHaveBeenCalledTimes(1);
    expect(smokeNameSpy).toHaveBeenCalledTimes(1);

    // Live numeric flag mutations (ALPHA_ADD / disableDepthWrite / zOffset) take immediate effect
    decalMat.alphaMode = Constants.ALPHA_ADD;
    list.sort(compare);
    expect(list.map((sm) => sm.getMesh().name)).toEqual([
      "smoke-cache-far",
      "smoke-cache-near",
      "decal-cache-near",
    ]);
    expect(decalNameSpy).toHaveBeenCalledTimes(1);

    decalMat.alphaMode = Constants.ALPHA_COMBINE;
    decalMat.disableDepthWrite = false;
    smokeMat.zOffset = -1;
    list.sort(compare);
    expect(list.map((sm) => sm.getMesh().name)).toEqual([
      "smoke-cache-far",
      "smoke-cache-near",
      "decal-cache-near",
    ]);
    expect(smokeNameSpy).toHaveBeenCalledTimes(1);

    scene.dispose();
    engine.dispose();
  });

  it("uses walkable support height in getPlayerGroundY for landing impulses and headbob on elevated props", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const landedImpulses: number[] = [];

    const origVmSync = Object.getOwnPropertyDescriptor(ToxicViewmodelRenderer.prototype, "sync")
      ?.value as (
      this: ToxicViewmodelRenderer,
      ...args: Parameters<ToxicViewmodelRenderer["sync"]>
    ) => void;
    const vmSyncSpy = vi
      .spyOn(ToxicViewmodelRenderer.prototype, "sync")
      .mockImplementation(function (this: ToxicViewmodelRenderer, sim, dtSec, motion) {
        if (motion) {
          landedImpulses.push(motion.landedImpulse);
        }
        origVmSync.call(this, sim, dtSec, motion);
      });

    try {
      const handle = mountSludgeSquad(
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
          startInTitle: true,
        },
      );

      const actions = debug.getActive()?.actions;
      // Clear 1-frame post-transition guard
      debug.invoke("stepFrame");

      // Position player immediately south of walkable hub-ammo-bench (x in [-10.75, -8.25], z in [-71.96, -71.04], height 0.99m)
      actions?.["setPlayerPose"]?.(-9.5, -72.8, 0, 0);
      const baseTerrainY = sampleTerrainHeight(-9.5, -71.5);
      landedImpulses.length = 0;

      // Jump forward onto top of hub-ammo-bench
      inputCtrl.setAxes({ moveY: -1 });
      inputCtrl.setJustPressed({ confirm: true });
      actions?.["stepFrame"]?.(1 / 60);
      inputCtrl.setJustPressed({});

      let landedOnBench = false;
      for (let i = 0; i < 45; i += 1) {
        const st = debug.getState()?.["player"] as { x: number; y: number; z: number };
        // Stop pushing forward once horizontally centered on the bench so we land cleanly atop it
        if (st.z >= -71.55) {
          inputCtrl.setAxes({ moveY: 0 });
        }
        actions?.["stepFrame"]?.(1 / 60);
        const after = debug.getState()?.["player"] as { x: number; y: number; z: number };
        if (after.z >= -71.96 && after.z <= -71.04 && after.y > baseTerrainY + 0.85) {
          landedOnBench = true;
        }
      }
      inputCtrl.setAxes({});

      const benchPlayer = debug.getState()?.["player"] as { x: number; y: number; z: number };
      expect(landedOnBench).toBe(true);
      expect(benchPlayer.y).toBeGreaterThan(baseTerrainY + 0.85);
      // Touching down atop the walkable prop emits a real landing viewmodel impulse
      expect(Math.max(0, ...landedImpulses)).toBeGreaterThan(0.2);

      // Walk laterally along the top of the bench: headbob must be active and zero spurious landing impulses fire
      landedImpulses.length = 0;
      const bobOffsets: number[] = [];
      inputCtrl.setAxes({ moveX: 0.35 });
      for (let i = 0; i < 20; i += 1) {
        actions?.["stepFrame"]?.(1 / 60);
        const p = debug.getState()?.["player"] as { y: number };
        const cam = debug.getState()?.["camera"] as { y: number };
        if (p.y > baseTerrainY + 0.85) {
          bobOffsets.push(cam.y - (p.y + PLAYER_EYE_HEIGHT));
        }
      }
      inputCtrl.setAxes({});

      expect(bobOffsets.length).toBeGreaterThan(10);
      const bobRange = Math.max(...bobOffsets) - Math.min(...bobOffsets);
      expect(bobRange).toBeGreaterThan(0.015);
      expect(Math.max(0, ...landedImpulses)).toBe(0);

      handle.dispose();
    } finally {
      vmSyncSpy.mockRestore();
    }
  });

  it("keeps loading error overlay active if progressive startup fails before world/entity init, and gracefully recovers after Stage 2", async () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const { loader } = createMockModelLoader();

    const makeYielder = () => {
      const queue: (() => void)[] = [];
      const yieldFrame = (): Promise<void> =>
        new Promise<void>((resolve) => {
          queue.push(resolve);
        });
      const drain = async (untilDone: () => boolean, maxSteps = 160): Promise<void> => {
        for (let i = 0; i < maxSteps && !untilDone(); i += 1) {
          queue.shift()?.();
          await Promise.resolve();
          await Promise.resolve();
          await Promise.resolve();
        }
      };
      return { yieldFrame, drain };
    };

    // Case 1: Stage 2 buildWithTextures throws -> must NOT reveal an unbuilt void
    const buildFailSpy = vi
      .spyOn(ToxicWorldRenderer.prototype, "buildWithTextures")
      .mockImplementationOnce(() => {
        throw new Error("Simulated WebGL OOM during terrain build");
      });

    const yielder1 = makeYielder();
    try {
      const handle1 = mountSludgeSquad(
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
          startInTitle: true,
          progressiveLoading: true,
          yieldFrame: yielder1.yieldFrame,
        },
      );

      const loadingOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "loading");
      await yielder1.drain(() => loadingOverlay?.textContent.includes("STARTUP FAILED") === true);

      expect(debug.getState()?.["loading"]).toBe(true);
      expect(debug.getState()?.["loadingProgress"]).toBe(0);
      expect(loadingOverlay?.classList.contains("visible")).toBe(true);
      expect(loadingOverlay?.textContent).toContain("STARTUP FAILED");

      // Pressing cancel (B / Esc) exits cleanly back to the launcher
      inputCtrl.setJustPressed({ cancel: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      expect(returnToLauncher).toHaveBeenCalledOnce();

      handle1.dispose();
    } finally {
      buildFailSpy.mockRestore();
    }

    // Case 2: Stage 4 rebuildHeroModels throws AFTER Stage 2 world + base rigs succeeded -> reveals built scene
    const rebuildFailSpy = vi
      .spyOn(ToxicEntitiesRenderer.prototype, "rebuildHeroModels")
      .mockImplementationOnce(() => {
        throw new Error("Simulated Stage 4 model staging error");
      });

    const yielder2 = makeYielder();
    try {
      const handle2 = mountSludgeSquad(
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
          startInTitle: true,
          progressiveLoading: true,
          yieldFrame: yielder2.yieldFrame,
        },
      );

      await yielder2.drain(() => debug.getState()?.["loading"] === false);

      expect(rebuildFailSpy).toHaveBeenCalledTimes(1);
      expect(debug.getState()?.["loadingProgress"]).toBe(1);
      expect(debug.getState()?.["loading"]).toBe(false);
      expect(debug.getState()?.["mode"]).toBe("hub");
      handle2.dispose();
    } finally {
      rebuildFailSpy.mockRestore();
    }
  });

  it("wires SharedInput Tactical Ping, Medkit, Vehicle Horn, downed 0.55m eye height, projected markers & new debug actions", () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();

    const handle = mountSludgeSquad(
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
    // Clear initial postTransitionGuardFrames
    debug.invoke("stepFrame");

    // 1. 3 AI bot squadmates exist in mission state
    const initialSquad = debug.getState()?.["squadmates"] as { index: number; downed: boolean }[];
    expect(initialSquad).toHaveLength(3);

    // 2. Gamepad D-Pad Up triggers Tactical Ping cleanly without changing weapons
    inputCtrl.setGamepad({ held: { dpadUp: true }, justPressed: { dpadUp: true } });
    debug.invoke("stepFrame");
    inputCtrl.setGamepad({});
    expect(debug.getState()?.["activePing"]).not.toBeNull();
    expect((debug.getState()?.["player"] as { activeWeapon: string }).activeWeapon).toBe(
      "assault-rifle",
    );

    // 3. Gamepad D-Pad Right uses Medkit for overheal (> maxHp) without throwing grenades
    actions?.["setPlayerHp"]?.(70);
    inputCtrl.setGamepad({ held: { dpadRight: true }, justPressed: { dpadRight: true } });
    debug.invoke("stepFrame");
    inputCtrl.setGamepad({});
    expect((debug.getState()?.["player"] as { hp: number }).hp).toBe(150);
    expect(debug.getState()?.["medkits"]).toBe(0);

    // 4. KBM RMB+Q pings without cycling weapon; RMB+G uses medkit without throwing grenade
    actions?.["giveMedkit"]?.(1);
    actions?.["setPlayerHp"]?.(80);
    const grenadesBefore = (debug.getState()?.["player"] as { grenades: number }).grenades;
    inputCtrl.setKeyboard({
      held: { triggerLeft: true, actionTertiary: true },
      justPressed: { actionTertiary: true },
    });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { activeWeapon: string }).activeWeapon).toBe(
      "assault-rifle",
    );
    inputCtrl.setKeyboard({
      held: { triggerLeft: true, dpadLeft: true },
      justPressed: { dpadLeft: true },
    });
    debug.invoke("stepFrame");
    inputCtrl.setKeyboard({});
    expect((debug.getState()?.["player"] as { grenades: number }).grenades).toBe(grenadesBefore);
    expect((debug.getState()?.["player"] as { hp: number }).hp).toBe(150);

    // 5. Vehicle Horn via B (cancel) while driving sets hornCooldownSec > 0
    actions?.["enterVehicle"]?.();
    debug.invoke("stepFrame");
    inputCtrl.setKeyboard({ held: { cancel: true }, justPressed: { cancel: true } });
    debug.invoke("stepFrame");
    inputCtrl.setKeyboard({});
    expect(
      (debug.getState()?.["vehicle"] as { hornCooldownSec: number }).hornCooldownSec,
    ).toBeGreaterThan(0);

    // 6. Downed player lowers eye height cleanly to PLAYER_DOWNED_EYE_HEIGHT (0.55m)
    actions?.["exitVehicle"]?.();
    actions?.["setPlayerDowned"]?.(true);
    const pDown = debug.getState()?.["player"] as { y: number; downed: boolean };
    const camDown = debug.getState()?.["camera"] as { y: number };
    expect(pDown.downed).toBe(true);
    expect(camDown.y).toBeCloseTo(pDown.y + 0.55, 1);

    // 7. New deterministic debug actions (setSquadmateDowned, triggerPlayerHurtFrom, pickupSludgeSeed, damageFortification, setRadioBanner)
    actions?.["setPlayerDowned"]?.(false);
    expect(actions?.["setSquadmateDowned"]?.(0, true)).toBe(true);
    const squadAfterDown = debug.getState()?.["squadmates"] as { downed: boolean }[];
    expect(squadAfterDown[0]?.downed).toBe(true);

    actions?.["triggerPlayerHurtFrom"]?.(20, 0, 15);
    const hitArcEl = rawContainer.findOne((el) => el.dataset["hudField"] === "hit-arc");
    expect(hitArcEl?.style["display"]).toBe("block");

    expect(actions?.["pickupSludgeSeed"]?.()).toBe(true);
    expect(debug.getState()?.["hasSludgeSeed"]).toBe(true);

    actions?.["buildFortification"]?.(0);
    expect(actions?.["damageFortification"]?.(0, 80)).toBe(true);

    actions?.["setRadioBanner"]?.("ASTRID", "Patching up the squad!", 4);
    const radioPortrait = rawContainer.findOne((el) => el.dataset["hudField"] === "radio-portrait");
    expect(radioPortrait?.dataset["portrait"]).toBe("astrid");

    // 8. Low-HP heartbeat intensity dirty-check updates syncContinuous as HP drops and on downed transition
    const syncSpy = vi.spyOn(SludgeSquadAudio.prototype, "syncContinuous");
    actions?.["setPlayerHp"]?.(22);
    debug.invoke("stepFrame");
    const callAt22 = syncSpy.mock.calls.at(-1)?.[0];
    expect(callAt22?.lowHpActive).toBe(true);
    const intensityAt22 = callAt22?.lowHpIntensity ?? 0;
    expect(intensityAt22).toBeGreaterThan(0.5);
    expect(intensityAt22).toBeLessThan(0.8);

    // Steady frame at identical HP skips redundant syncContinuous calls
    const countAfter22 = syncSpy.mock.calls.length;
    debug.invoke("stepFrame");
    expect(syncSpy.mock.calls.length).toBe(countAfter22);

    // Dropping HP deeper (<10%) and transitioning to downed immediately re-syncs higher lowHpIntensity
    actions?.["setPlayerHp"]?.(5);
    debug.invoke("stepFrame");
    const callAt5 = syncSpy.mock.calls.at(-1)?.[0];
    expect(callAt5?.lowHpActive).toBe(true);
    expect(callAt5?.lowHpIntensity ?? 0).toBeGreaterThan(intensityAt22);

    actions?.["setPlayerDowned"]?.(true);
    debug.invoke("stepFrame");
    const callAtDowned = syncSpy.mock.calls.at(-1)?.[0];
    expect(callAtDowned?.lowHpActive).toBe(true);
    expect(callAtDowned?.lowHpIntensity).toBe(1);
    syncSpy.mockRestore();

    handle.dispose();
  });

  it("orchestrates multi-biome switching, 1P Cab/3P Chase vehicle camera toggle, Sniper 24-deg ADS FOV zoom, 4-tab Barracks persistence, and all Wave 3B debug actions with zero disposal leaks", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();
    const storage = createMemoryStorage();
    const engineRef: { current: NullEngine | null } = { current: null };

    const handle = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef.current = engine;
          return engine;
        },
        storage,
        startInTitle: true,
      },
    );

    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();
    expect(engineRef.current?.scenes[0]?.activeCamera?.maxZ).toBe(225);

    // 1. 4-tab Outpost Barracks progression, Skill Morph unlock, Loadout, Sludgite Armory upgrade & Jukebox persistence
    actions?.["openBarracksTab"]?.("class");
    expect(debug.getState()?.["barracksTab"]).toBe("class");

    const granted = actions?.["grantSludgiteAndXp"]?.(400, 2600, "strike") as
      { sludgite: number; classId: string; xp: number } | undefined;
    expect(granted?.sludgite).toBe(400);
    expect(granted?.xp).toBe(2600);
    expect(loadProgress(storage).sludgite).toBe(400);
    expect(loadProgress(storage).classXp?.strike).toBe(2600);

    expect(actions?.["setSkillMorph"]?.("strike", "strike-shatterblast")).toBe(true);
    expect(loadProgress(storage).selectedMorphs?.strike).toBe("strike-shatterblast");

    actions?.["openBarracksTab"]?.("loadout");
    expect(debug.getState()?.["barracksTab"]).toBe("loadout");
    actions?.["setLoadout"]?.({
      primary: "mk110-sniper",
      secondary: "casull-revolver",
      heavy: "thumper-gl",
      melee: "katana",
      throwable: "molotov",
    });
    expect(debug.getState()?.["equippedMelee"]).toBe("katana");
    expect(debug.getState()?.["equippedThrowable"]).toBe("molotov");
    expect(loadProgress(storage).selectedLoadout?.primary).toBe("mk110-sniper");

    actions?.["openBarracksTab"]?.("armory");
    expect(debug.getState()?.["barracksTab"]).toBe("armory");
    expect(actions?.["upgradeWeaponTier"]?.("mk110-sniper")).toBe(true);
    expect(loadProgress(storage).weaponTiers?.["mk110-sniper"]).toBe(1);
    expect(loadProgress(storage).sludgite).toBe(360);

    expect(actions?.["setJukeboxTrack"]?.("boss")).toBe("boss");
    expect(debug.getState()?.["jukeboxTrack"]).toBe("boss");

    // 2. Multi-biome operation deployment: OP 02 Daylight Church + Thunder + 1P Cab camera toggle
    actions?.["startOperation"]?.("church-damned", "strike", "thunder");
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["biomeId"]).toBe("church-damned");
    expect(debug.getState()?.["vehicleKind"]).toBe("thunder");
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);
    expect(engineRef.current?.scenes[0]?.activeCamera?.maxZ).toBe(225);

    actions?.["enterVehicle"]?.();
    debug.invoke("stepFrame");
    const chaseCam = debug.getState()?.["camera"] as { x: number; y: number; z: number };
    expect(debug.getState()?.["vehicleCameraMode"]).toBe("chase");

    // Toggle 1P Cab camera via SharedInput dpadDown (3 on KBM / D-Pad Down on Xbox)
    inputCtrl.setKeyboard({ justPressed: { dpadDown: true } });
    debug.invoke("stepFrame");
    inputCtrl.setKeyboard({});
    expect(debug.getState()?.["vehicleCameraMode"]).toBe("cab");
    const cabCam = debug.getState()?.["camera"] as { x: number; y: number; z: number; fov: number };
    expect(cabCam.y).not.toBeCloseTo(chaseCam.y, 1);
    expect(cabCam.fov).toBeCloseTo(0.98, 2);

    // Toggle back to 3P Chase via debug action
    expect(actions?.["setVehicleCameraMode"]?.("chase")).toBe("chase");
    expect(debug.getState()?.["vehicleCameraMode"]).toBe("chase");
    expect(actions?.["attachVehicleClinger"]?.(2)).toBeGreaterThanOrEqual(1);

    // Church wave & Gallagher shockwave
    expect(actions?.["setChurchWave"]?.(2)).toBe(2);
    actions?.["triggerGallagherShockwave"]?.();

    // 3. OP 03 Neon Motel + Ambulance #274 + Cataclysm Crimson + Sniper 24-deg ADS FOV zoom + Special Infected
    actions?.["startOperation"]?.("neon-motel", "medic", "ambulance");
    expect(debug.getState()?.["biomeId"]).toBe("neon-motel");
    expect(debug.getState()?.["vehicleKind"]).toBe("ambulance");
    expect(actions?.["triggerCataclysm"]?.()).toBe(true);
    expect(debug.getState()?.["sludgeEyePhase"]).toBe("cataclysm");
    expect(debug.getState()?.["cataclysmStormActive"]).toBe(true);
    expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);

    // Spawn Skunk, Snare, Stalker and check Sniper ADS FOV zoom & rangefinder
    const specials = actions?.["spawnSpecials"]?.() as string[];
    expect(specials).toEqual(["skunk", "snare", "stalker"]);

    actions?.["setSniperAds"]?.(true);
    const sniperCam = debug.getState()?.["camera"] as { fov: number };
    expect(debug.getState()?.["activeWeapon"]).toBe("mk110-sniper");
    expect(debug.getState()?.["sniperScopeActive"]).toBe(true);
    expect(sniperCam.fov).toBeCloseTo(0.42, 2);
    expect(Number(debug.getState()?.["sniperRangeM"])).toBeGreaterThan(0);

    // Exit Sniper ADS restores base FPS FOV cleanly
    actions?.["setSniperAds"]?.(false);
    expect(debug.getState()?.["sniperScopeActive"]).toBe(false);
    expect((debug.getState()?.["camera"] as { fov: number }).fov).toBeCloseTo(0.96, 2);

    // Crouch lowers camera eye height & dodge executes cleanly
    actions?.["setCrouching"]?.(true);
    const crouchedPlayer = debug.getState()?.["player"] as { y: number; crouching: boolean };
    expect(crouchedPlayer.crouching).toBe(true);
    expect((debug.getState()?.["camera"] as { y: number }).y).toBeCloseTo(
      crouchedPlayer.y + 1.18,
      1,
    );
    expect(typeof actions?.["triggerDodge"]?.()).toBe("boolean");

    // Fortification cycling, ammo override, fuel cans, and repair skill-check
    expect(actions?.["cycleFortificationKind"]?.(0, "mortar")).toBe(true);
    actions?.["buildFortification"]?.(0);
    expect(actions?.["setFortificationAmmo"]?.(0, 4)).toBe(true);
    expect(actions?.["spawnFuelCan"]?.(0, -60)).toBeTruthy();
    expect(actions?.["giveFuelCan"]?.()).toBe(true);
    expect(typeof actions?.["triggerRepairSkillCheck"]?.(true)).toBe("boolean");

    // Clean disposal leaves zero listeners & clears debug handle
    const canvasEl = rawContainer.findOne((el) => el.tagName === "CANVAS");
    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(doc.listeners.get("pointerlockchange") ?? []).toHaveLength(0);
    expect(doc.listeners.get("mousemove") ?? []).toHaveLength(0);
    expect(canvasEl?.listeners.get("pointerdown") ?? []).toHaveLength(0);
  });

  it("positions 1P cab camera cleanly ahead of opaque windshields for all 3 vehicles, disables fallback cabs, and instances special VFX", () => {
    // 1. Direct verification of VEHICLE_CAB_EYE_OFFSETS & getVehicleCabCameraPose across all 3 vehicles
    const cabFrontZByVehicle = {
      maverick: 0.8,
      thunder: 0.88,
      ambulance: 1.52,
    } as const;

    const unitEngine = new NullEngine();
    const unitScene = new Scene(unitEngine);
    const unitCatalog = new ToxicModelCatalog(unitScene);
    const entities = new ToxicEntitiesRenderer(unitScene, unitCatalog);

    for (const kind of ["maverick", "thunder", "ambulance"] as const) {
      const offset = VEHICLE_CAB_EYE_OFFSETS[kind];
      // Must sit >= 0.10m forward of each .glb's opaque cab front (> camera.minZ = 0.08m)
      expect(offset.z).toBeGreaterThanOrEqual(cabFrontZByVehicle[kind] + 0.1);
      expect(offset.y).toBeGreaterThanOrEqual(1.75);

      const pose = entities.getVehicleCabCameraPose({
        kind,
        x: 10,
        y: 2,
        z: -20,
        yaw: 0,
        speed: 0,
        steerAngle: 0,
        wheelSpin: 0,
        wheelSlip: 0,
        pitchTilt: 0,
        rollTilt: 0,
        armor: 300,
        maxArmor: 300,
        fuel: 100,
        maxFuel: 100,
        disabledSec: 0,
        boostSec: 0,
        empCooldownSec: 0,
        empFlashSec: 0,
        healAuraSec: 0,
        hornCooldownSec: 0,
        inMud: true,
        mudDepth: 0.5,
        braking: false,
        hoodGoreLevel: 0,
        turretYaw: 2.5,
        turretPitch: 0.1,
        turretAimYaw: 0,
        turretAimPitch: 0,
        turretCooldownSec: 0,
        turretRecoilLeft: 0,
        turretRecoilRight: 0,
        ammoBoxCooldownSec: 0,
        winchActive: false,
        winchTargetX: 0,
        winchTargetY: 0,
        winchTargetZ: 0,
        winchAnchorId: null,
        winchPullingGate: false,
        clingerCount: 0,
        wrecked: false,
      });

      expect(pose.x).toBeCloseTo(10 + offset.x, 4);
      // Includes mudSink = mudDepth * 0.14 = 0.07
      expect(pose.y).toBeCloseTo(2 - 0.07 + offset.y, 4);
      expect(pose.z).toBeCloseTo(-20 + offset.z, 4);
      // Lean-out yaw clamped to +/-75 deg (~1.309 rad)
      expect(pose.yaw).toBeCloseTo((75 * Math.PI) / 180, 4);
    }

    // Special infected VFX slots share 1 material per effect and stay disabled when idle
    const skunk0 = unitScene.getMeshByName("skunk-aura-ring-0");
    const skunk1 = unitScene.getMeshByName("skunk-aura-ring-1");
    expect(skunk0?.isEnabled()).toBe(false);
    expect(skunk0?.material).toBe(skunk1?.material);

    const snare0 = unitScene.getMeshByName("snare-vine-tether-0");
    const snare1 = unitScene.getMeshByName("snare-vine-tether-1");
    expect(snare0?.isEnabled()).toBe(false);
    expect(snare0?.material).toBe(snare1?.material);

    const stalker0 = unitScene.getMeshByName("stalker-targeting-laser-0");
    const stalker1 = unitScene.getMeshByName("stalker-targeting-laser-1");
    expect(stalker0?.isEnabled()).toBe(false);
    expect(stalker0?.material).toBe(stalker1?.material);

    entities.dispose();
    unitCatalog.dispose();
    unitScene.dispose();
    unitEngine.dispose();

    // 2. Integration check: sceneController routes 1P cab camera through getVehicleCabCameraPose
    // for all 3 vehicles, hides fallback cab boxes in cab mode, and disables Maverick brake lights on Thunder/Ambulance
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();
    const storage = createMemoryStorage();
    const engineRef: { current: NullEngine | null } = { current: null };

    const handle = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef.current = engine;
          return engine;
        },
        storage,
        startInTitle: true,
      },
    );

    const actions = debug.getActive()?.actions;
    const liveScene = engineRef.current?.scenes[0];
    expect(liveScene).toBeDefined();

    const cases: readonly {
      readonly op: "sludge-valley" | "church-damned" | "neon-motel";
      readonly kind: "maverick" | "thunder" | "ambulance";
      readonly fbCabName: string;
    }[] = [
      { op: "sludge-valley", kind: "maverick", fbCabName: "fb-mav-cab" },
      { op: "church-damned", kind: "thunder", fbCabName: "fb-thunder-cab" },
      { op: "neon-motel", kind: "ambulance", fbCabName: "fb-ambulance-cab" },
    ];

    for (const c of cases) {
      actions?.["startOperation"]?.(c.op, "strike", c.kind);
      actions?.["enterVehicle"]?.();
      actions?.["setVehicleCameraMode"]?.("cab");
      debug.invoke("stepFrame");

      const state = debug.getState();
      const veh = state?.["vehicle"] as { x: number; y: number; z: number; yaw: number };
      const cam = state?.["camera"] as { x: number; y: number; z: number };
      const offset = VEHICLE_CAB_EYE_OFFSETS[c.kind];
      const cosY = Math.cos(veh.yaw);
      const sinY = Math.sin(veh.yaw);
      const expectedX = veh.x + offset.x * cosY + offset.z * sinY;
      const expectedZ = veh.z - offset.x * sinY + offset.z * cosY;

      expect(cam.x).toBeCloseTo(expectedX, 2);
      expect(cam.z).toBeCloseTo(expectedZ, 2);
      expect(cam.y).toBeGreaterThan(veh.y + 1.5);

      const cabFrame = liveScene?.getTransformNodeByName("vehicle-cab-frame-root");
      expect(cabFrame?.isEnabled()).toBe(true);
      expect(cabFrame?.position.z).toBeCloseTo(offset.z, 3);
      expect(liveScene?.getMeshByName(c.fbCabName)?.isEnabled()).toBe(false);

      const brakeLights = liveScene?.getTransformNodeByName("maverick-brake-lights");
      expect(brakeLights?.isEnabled()).toBe(c.kind === "maverick");

      actions?.["setVehicleCameraMode"]?.("chase");
      debug.invoke("stepFrame");
      expect(cabFrame?.isEnabled()).toBe(false);
      expect(liveScene?.getMeshByName(c.fbCabName)?.isEnabled()).toBe(true);
    }

    handle.dispose();
  });

  it("exposes exact performance-gate telemetry, ring-buffer perf sampling, and Thunder multi-stage volumetric flame puffs", () => {
    const { container } = installDomHarness();
    const prevWindow: unknown = Reflect.get(globalThis, "window");
    const mockWindow: Record<string, unknown> = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
    };
    Reflect.set(globalThis, "window", mockWindow);
    try {
      const debug = new DebugRegistry();
      const inputCtrl = createChannelAwareInput();
      const storage = createMemoryStorage();
      const engineRef: { current: NullEngine | null } = { current: null };

      const handle = mountSludgeSquad(
        container,
        {
          input: inputCtrl.reader,
          pollInput: () => inputCtrl.reader.getSnapshot(),
          returnToLauncher: vi.fn(),
          debug,
          getAudioContext: () => null,
        },
        {
          engineFactory: () => {
            const engine = new NullEngine();
            engineRef.current = engine;
            return engine;
          },
          storage,
          startInTitle: true,
          progressiveLoading: false,
        },
      );

      const actions = debug.getActive()?.actions;
      const liveScene = engineRef.current?.scenes[0];
      expect(liveScene).toBeDefined();

      // Start fresh perf sampling window and render 5 frames
      expect(actions?.["startPerfSampling"]?.()).toBe(true);
      for (let i = 0; i < 5; i += 1) {
        debug.invoke("stepFrame", 1 / 60);
        liveScene?.render();
      }

      const state = debug.getState();
      expect(typeof state?.["lastFrameWorkMs"]).toBe("number");
      expect(typeof state?.["activeTriangles"]).toBe("number");
      expect(typeof state?.["decodedTextureBytes"]).toBe("number");
      expect(typeof state?.["drawCalls"]).toBe("number");
      expect(Number(state?.["activeLights"])).toBeLessThanOrEqual(4);
      expect(state?.["webglRenderer"]).toBeNull();
      expect(typeof state?.["coldLoadMs"]).toBe("number");
      expect(Number(state?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);

      const renderStats = actions?.["getRenderStats"]?.() as Record<string, unknown>;
      expect(typeof renderStats["lastFrameWorkMs"]).toBe("number");
      expect(typeof renderStats["activeTriangles"]).toBe("number");
      expect(typeof renderStats["decodedTextureBytes"]).toBe("number");
      expect(typeof renderStats["decodedTextureMB"]).toBe("number");
      expect(renderStats["webglRenderer"]).toBeNull();
      expect(typeof renderStats["coldLoadMs"]).toBe("number");

      const report = actions?.["readPerfSamples"]?.() as {
        readonly sampling: boolean;
        readonly count: number;
        readonly rafDeltaMs: { readonly p50: number; readonly p95: number; readonly max: number };
        readonly mainThreadMs: { readonly p50: number; readonly p95: number; readonly max: number };
        readonly activeLightsMax: number;
        readonly samples: readonly { readonly mainThreadMs: number }[];
      };
      expect(report.sampling).toBe(true);
      expect(report.count).toBe(5);
      expect(report.samples).toHaveLength(5);
      expect(report.activeLightsMax).toBeLessThanOrEqual(4);
      expect(report.mainThreadMs.p95).toBeGreaterThanOrEqual(0);

      const winSamples = Reflect.get(mockWindow, "__SLUDGE_PERF_SAMPLES__") as unknown[];
      expect(Array.isArray(winSamples)).toBe(true);
      expect(winSamples.length).toBe(5);

      expect(actions?.["stopPerfSampling"]?.()).toBe(5);
      liveScene?.render();
      const afterStop = actions?.["readPerfSamples"]?.() as { readonly count: number };
      expect(afterStop.count).toBe(5);

      // Verify Thunder flamethrower pre-seeds a multi-stage ThinInstance billowing plume on burst (0 extra lights)
      actions?.["startOperation"]?.("church-damned", "strike", "thunder");
      actions?.["enterVehicle"]?.();
      actions?.["fireVehicleTurret"]?.();
      debug.invoke("stepFrame", 1 / 60);

      const flameMesh = liveScene?.getMeshByName("thunder-flame-jet-batch") as
        { readonly thinInstanceCount?: number; isEnabled(): boolean } | undefined;
      expect(flameMesh?.isEnabled()).toBe(true);
      expect(flameMesh?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(10);
      expect(Number(debug.getState()?.["activeLights"])).toBeLessThanOrEqual(4);

      handle.dispose();
      expect(Reflect.get(mockWindow, "__SLUDGE_PERF_SAMPLES__")).toBeUndefined();
    } finally {
      if (prevWindow === undefined) {
        Reflect.deleteProperty(globalThis, "window");
      } else {
        Reflect.set(globalThis, "window", prevWindow);
      }
    }
  });

  it("measures rafDeltaMs from frame-start without alternating render-duration sawtooth while truthfully reporting mainThreadMs and real frame drops", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();
    const storage = createMemoryStorage();
    const engineRef: { current: NullEngine | null } = { current: null };

    const handle = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef.current = engine;
          return engine;
        },
        storage,
        startInTitle: true,
        progressiveLoading: false,
      },
    );

    const actions = debug.getActive()?.actions;
    const liveScene = engineRef.current?.scenes[0];
    expect(liveScene).toBeDefined();

    // Simulate 5 frames: 4 steady 60Hz frames with alternating light (1.5ms) vs heavy shadow-pass (4.8ms)
    // render durations, followed by 1 genuine dropped-vsync frame (35.0ms cadence).
    let fakeNowMs = 1000;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => fakeNowMs);
    let pendingRenderCostMs = 0;
    const costObserver = liveScene?.onBeforeRenderObservable.add(() => {
      fakeNowMs += pendingRenderCostMs;
    });

    try {
      expect(actions?.["startPerfSampling"]?.()).toBe(true);
      const framePlan: readonly { readonly startMs: number; readonly renderMs: number }[] = [
        { startMs: 1000.0, renderMs: 1.5 },
        { startMs: 1016.67, renderMs: 4.8 },
        { startMs: 1033.34, renderMs: 1.5 },
        { startMs: 1050.01, renderMs: 4.8 },
        { startMs: 1085.01, renderMs: 2.0 },
      ];

      for (const frame of framePlan) {
        fakeNowMs = frame.startMs;
        pendingRenderCostMs = frame.renderMs;
        liveScene?.render();
      }

      const report = actions?.["readPerfSamples"]?.() as {
        readonly count: number;
        readonly framesOver33Ms: number;
        readonly rafDeltaMs: { readonly p50: number; readonly p95: number; readonly max: number };
        readonly mainThreadMs: { readonly p50: number; readonly p95: number; readonly max: number };
        readonly samples: readonly {
          readonly rafDeltaMs: number;
          readonly mainThreadMs: number;
          readonly renderWorkMs: number;
        }[];
      };

      expect(report.count).toBe(5);
      // Frames 1..3 have exact 16.67ms cadence despite alternating 1.5ms / 4.8ms render durations!
      expect(report.samples[1]?.rafDeltaMs).toBeCloseTo(16.67, 2);
      expect(report.samples[2]?.rafDeltaMs).toBeCloseTo(16.67, 2);
      expect(report.samples[3]?.rafDeltaMs).toBeCloseTo(16.67, 2);
      // Frame 4 genuinely arrived 35.0ms late and is truthfully flagged as >33ms
      expect(report.samples[4]?.rafDeltaMs).toBeCloseTo(35.0, 2);
      expect(report.framesOver33Ms).toBe(1);
      // mainThreadMs truthfully reports alternating light (1.5ms) vs heavy (4.8ms) CPU work
      expect(report.samples[0]?.mainThreadMs).toBeCloseTo(1.5, 2);
      expect(report.samples[1]?.mainThreadMs).toBeCloseTo(4.8, 2);
      expect(report.samples[2]?.mainThreadMs).toBeCloseTo(1.5, 2);
      expect(report.samples[3]?.mainThreadMs).toBeCloseTo(4.8, 2);
      expect(report.mainThreadMs.max).toBeCloseTo(4.8, 2);
    } finally {
      if (costObserver) {
        liveScene?.onBeforeRenderObservable.remove(costObserver);
      }
      perfSpy.mockRestore();
      handle.dispose();
    }
  });

  it("uses W3C requestAnimationFrame vsync timestamps during perf sampling to eliminate OS wake jitter while truthfully catching dropped vsyncs", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();
    const storage = createMemoryStorage();
    const engineRef: { current: NullEngine | null } = { current: null };

    let nextRafId = 1;
    let pendingRafCb: ((ts: number) => void) | null = null;
    const cancelledIds: number[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = (cb: (ts: number) => void): number => {
      pendingRafCb = cb;
      nextRafId += 1;
      return nextRafId;
    };
    globalThis.cancelAnimationFrame = (id: number): void => {
      cancelledIds.push(id);
      pendingRafCb = null;
    };

    const handle = mountSludgeSquad(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef.current = engine;
          return engine;
        },
        storage,
        startInTitle: true,
        progressiveLoading: false,
      },
    );

    const actions = debug.getActive()?.actions;
    const liveScene = engineRef.current?.scenes[0];
    expect(liveScene).toBeDefined();

    // Simulate OS wake jitter in performance.now() (+1.8ms / -1.8ms) alongside steady 16.67ms
    // compositor vsync timestamps, followed by a genuine 33.34ms dropped vsync.
    let fakeNowMs = 1000;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => fakeNowMs);
    const flushRaf = (ts: number): void => {
      const cb = pendingRafCb;
      pendingRafCb = null;
      cb?.(ts);
    };

    try {
      expect(actions?.["startPerfSampling"]?.()).toBe(true);
      const frames: readonly { readonly nowMs: number; readonly rafTs: number }[] = [
        { nowMs: 1000.0, rafTs: 1000.0 },
        { nowMs: 1018.4, rafTs: 1016.67 },
        { nowMs: 1033.3, rafTs: 1033.34 },
        { nowMs: 1051.8, rafTs: 1050.01 },
        { nowMs: 1085.2, rafTs: 1083.35 },
        { nowMs: 1100.1, rafTs: 1100.02 },
      ];
      for (const f of frames) {
        fakeNowMs = f.nowMs;
        liveScene?.render();
        flushRaf(f.rafTs);
      }

      const report = actions?.["readPerfSamples"]?.() as {
        readonly framesOver33Ms: number;
        readonly rafDeltaMs: { readonly p50: number; readonly p95: number; readonly max: number };
        readonly samples: readonly { readonly rafDeltaMs: number }[];
      };

      expect(report.rafDeltaMs.p50).toBeCloseTo(16.7, 1);
      expect(report.rafDeltaMs.max).toBeCloseTo(33.3, 1);
      expect(report.framesOver33Ms).toBe(1);
      expect(report.samples[2]?.rafDeltaMs).toBeCloseTo(16.67, 2);
      expect(report.samples[3]?.rafDeltaMs).toBeCloseTo(16.67, 2);
      expect(report.samples[5]?.rafDeltaMs).toBeCloseTo(33.34, 2);

      actions?.["stopPerfSampling"]?.();
      expect(cancelledIds.length).toBeGreaterThan(0);
    } finally {
      perfSpy.mockRestore();
      handle.dispose();
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
    }
  });

  it("supports un-chorded non-ADS KBM Crouch/Dodge/Ping/Medkit, Barracks Jukebox keyboard nav, and 5th PERSONALIZATION tab", () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createChannelAwareInput();
    const storage = createMemoryStorage();

    const handle = mountSludgeSquad(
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
        startInTitle: true,
        progressiveLoading: false,
      },
    );

    const actions = debug.getActive()?.actions;
    debug.invoke("stepFrame");

    // 1. Barracks Jukebox keyboard/gamepad navigation (operation -> class -> deploy -> jukebox)
    actions?.["openBarracks"]?.();
    expect(debug.getState()?.["barracksFocusSection"]).toBe("operation");
    inputCtrl.setKeyboard({ justPressed: { down: true } });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["barracksFocusSection"]).toBe("class");
    debug.invoke("stepFrame");
    expect(debug.getState()?.["barracksFocusSection"]).toBe("deploy");
    debug.invoke("stepFrame");
    expect(debug.getState()?.["barracksFocusSection"]).toBe("jukebox");
    inputCtrl.setKeyboard({ justPressed: { right: true } });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["jukeboxTrack"]).toBe("explore");

    // 2. 5th Barracks tab: PERSONALIZATION navigation & option cycling
    actions?.["openBarracksTab"]?.("personalization");
    expect(debug.getState()?.["barracksTab"]).toBe("personalization");
    inputCtrl.setKeyboard({ justPressed: { right: true } });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["personalization"] as { visorAccent: string }).visorAccent).toBe(
      "crimson-ops",
    );
    inputCtrl.setKeyboard({ justPressed: { down: true } });
    debug.invoke("stepFrame");
    inputCtrl.setKeyboard({ justPressed: { right: true } });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["personalization"] as { squadPatch: string }).squadPatch).toBe(
      "hazard-core",
    );
    inputCtrl.setKeyboard({});

    // 3. Un-chorded non-ADS KBM Crouch (stationary Shift), Dodge (strafe Shift), Ping (Shift+Q), Medkit (Shift+G)
    actions?.["startMission"]?.("strike", "sludge-valley");
    debug.invoke("stepFrame");

    // Stationary Shift tap-release toggles crouch without ADS (holding Shift alone does not misfire)
    inputCtrl.setKeyboard({
      held: { stickLeft: true, bumperLeft: true },
      justPressed: { stickLeft: true, bumperLeft: true },
    });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(false);
    inputCtrl.setKeyboard({});
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(true);

    // Strafing Shift alone never misfires dodge; Shift+Space while moving triggers directional Dodge
    inputCtrl.setKeyboard({
      moveX: 1,
      held: { stickLeft: true, bumperLeft: true },
      justPressed: { stickLeft: true, bumperLeft: true },
    });
    debug.invoke("stepFrame");
    expect(
      (debug.getState()?.["player"] as { crouching: boolean; dodgeSec: number }).dodgeSec,
    ).toBe(0);
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(true);
    inputCtrl.setKeyboard({
      moveX: 1,
      held: { stickLeft: true, bumperLeft: true, confirm: true },
      justPressed: { confirm: true },
    });
    debug.invoke("stepFrame");
    expect(
      (debug.getState()?.["player"] as { crouching: boolean; dodgeSec: number }).dodgeSec,
    ).toBeGreaterThan(0);
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(false);
    inputCtrl.setKeyboard({});
    debug.invoke("stepFrame");

    // Multi-frame Shift+Q chord (press Shift -> hold Shift + tap Q -> release Shift) NEVER misfires crouch or dodge
    for (let f = 0; f < 40; f += 1) {
      debug.invoke("stepFrame");
    }
    expect(
      (debug.getState()?.["player"] as { crouching: boolean; dodgeSec: number }).crouching,
    ).toBe(false);
    expect((debug.getState()?.["player"] as { dodgeSec: number }).dodgeSec).toBe(0);
    inputCtrl.setKeyboard({
      held: { stickLeft: true, bumperLeft: true },
      justPressed: { stickLeft: true, bumperLeft: true },
    });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(false);
    inputCtrl.setKeyboard({
      held: { stickLeft: true, bumperLeft: true, actionTertiary: true },
      justPressed: { actionTertiary: true },
    });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["activePing"]).not.toBeNull();
    expect((debug.getState()?.["player"] as { activeWeapon: string }).activeWeapon).toBe(
      "assault-rifle",
    );
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(false);
    expect((debug.getState()?.["player"] as { dodgeSec: number }).dodgeSec).toBe(0);
    inputCtrl.setKeyboard({});
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(false);

    // Multi-frame Shift+G chord while strafing (press Shift -> hold Shift + tap G -> release Shift) NEVER misfires dodge or crouch
    actions?.["setPlayerHp"]?.(70);
    const grenadesBefore = (debug.getState()?.["player"] as { grenades: number }).grenades;
    inputCtrl.setKeyboard({
      moveX: -1,
      held: { stickLeft: true, bumperLeft: true },
      justPressed: { stickLeft: true, bumperLeft: true },
    });
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { dodgeSec: number }).dodgeSec).toBe(0);
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(false);
    inputCtrl.setKeyboard({
      moveX: -1,
      held: { stickLeft: true, bumperLeft: true, dpadLeft: true },
      justPressed: { dpadLeft: true },
    });
    debug.invoke("stepFrame");
    inputCtrl.setKeyboard({});
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { grenades: number }).grenades).toBe(grenadesBefore);
    expect((debug.getState()?.["player"] as { hp: number }).hp).toBe(150);
    expect((debug.getState()?.["player"] as { dodgeSec: number }).dodgeSec).toBe(0);
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(false);

    // Sprinting forward with Shift then releasing Shift while stopping NEVER misfires crouch
    inputCtrl.setKeyboard({
      moveY: -1,
      held: { stickLeft: true, bumperLeft: true },
      justPressed: { stickLeft: true, bumperLeft: true },
    });
    debug.invoke("stepFrame");
    inputCtrl.setKeyboard({});
    debug.invoke("stepFrame");
    expect((debug.getState()?.["player"] as { crouching: boolean }).crouching).toBe(false);

    handle.dispose();
  });

  it("enables HDR postProcessesEnabled only on real WebGL GPU canvases and keeps NullEngine false", () => {
    const nullEngine = new NullEngine();
    const nullScene = new Scene(nullEngine);
    expect(supportsGpuPostProcessing(nullScene)).toBe(false);

    // Even if a test attaches a fake canvas/_gl onto NullEngine, getClassName() === "NullEngine" stays false
    Reflect.set(nullEngine, "_gl", {});
    vi.spyOn(nullEngine, "getRenderingCanvas").mockReturnValue({} as unknown as HTMLCanvasElement);
    expect(supportsGpuPostProcessing(nullScene)).toBe(false);

    // Real WebGL2 GPU engine with rendering canvas + _gl returns true
    const fakeGpuScene = {
      getEngine: () => ({
        getClassName: () => "Engine",
        getRenderingCanvas: () => ({}),
        _gl: {},
      }),
    } as unknown as Scene;
    expect(supportsGpuPostProcessing(fakeGpuScene)).toBe(true);

    // Non-NullEngine missing _gl returns false
    const noGlScene = {
      getEngine: () => ({
        getClassName: () => "Engine",
        getRenderingCanvas: () => ({}),
      }),
    } as unknown as Scene;
    expect(supportsGpuPostProcessing(noGlScene)).toBe(false);

    nullScene.dispose();
    nullEngine.dispose();
  });
});
