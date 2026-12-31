import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Bone } from "@babylonjs/core/Bones/bone";
import { Skeleton } from "@babylonjs/core/Bones/skeleton";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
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
import {
  ToxicEntitiesRenderer,
  type ToxicRigDiagnostics,
  VEHICLE_CAB_EYE_OFFSETS,
} from "./entities3d.ts";
import { mountSludgeSquad } from "./index.ts";
import { TIER1_HUB_MODEL_IDS, TOXIC_MODEL_IDS, ToxicModelCatalog } from "./modelCatalog.ts";
import {
  createTransparentSubMeshComparator,
  estimateTextureBytes,
  supportsGpuPostProcessing,
} from "./sceneController.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
import type { SimEvent } from "./types.ts";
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
    expect(initialState?.["totalModels"]).toBe(TOXIC_MODEL_IDS.length);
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
    expect(debug.getState()?.["loadedModels"]).toBe(TOXIC_MODEL_IDS.length);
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

    const syncLoops = vi.spyOn(SludgeSquadAudio.prototype, "syncContinuous");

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
      const lastLoops = () => syncLoops.mock.calls.at(-1)?.[0];
      expect(lastLoops()).toMatchObject({ engineActive: true, rainActive: true });

      // Opening the Debug Panel pauses audio cleanly
      active?.onPanelOpenChange?.(true);
      expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
      const silent = { music: "silent", engineActive: false, rainActive: false };
      expect(lastLoops()).toMatchObject(silent);
      expect(activeIntervals).toBe(0);
      expect(activeOscillators).toBe(0);

      // Stepping frames via both debug control and debug action must NOT leak music or engine audio
      debug.invoke("stepFrame");
      active?.actions?.["stepFrame"]?.(0.016);
      expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
      expect(lastLoops()).toMatchObject(silent);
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
      syncLoops.mockRestore();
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
    // Skeletal glTF AnimationGroups (commandos, zombies, Leon, Slob Boss) require scene.animationsEnabled = true
    expect(scene?.animationsEnabled).toBe(true);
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
    expect(debug.getState()?.["tier1Ready"]).toBe(true);
    expect(Number(debug.getState()?.["loadedModels"] ?? 0)).toBeGreaterThanOrEqual(
      TIER1_HUB_MODEL_IDS.length,
    );
    expect(debug.getState()?.["mode"]).toBe("hub");
    expect(loadingOverlay?.classList.contains("visible")).toBe(false);
    expect(playingHud?.classList.contains("visible")).toBe(true);
    expect(seenProgress.length).toBeGreaterThanOrEqual(5);

    // Drain remaining Tier-2 models via ensureAllModelsLoaded and verify all 65 are staged
    const actions = debug.getActive()?.actions;
    const allReady = await (actions?.["ensureAllModelsLoaded"]?.() as Promise<boolean>);
    expect(allReady).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(debug.getState()?.["loadedModels"]).toBe(TOXIC_MODEL_IDS.length);

    // Verify new debug actions: startReload, setVehicleSteerAndSpin, fireMuzzleFlash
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

  it("keeps the loading screen up until combat audio is in, but not for a download that hangs", async () => {
    for (const outcome of ["arrives", "hangs"] as const) {
      const { container } = installDomHarness();
      const debug = new DebugRegistry();
      const input = createChannelAwareInput();
      let pending = true;
      const pendingSpy = vi
        .spyOn(SludgeSquadAudio.prototype, "isCombatAudioPending")
        .mockImplementation(() => pending);
      let nowMs = 1000;
      const clock = vi.spyOn(performance, "now").mockImplementation(() => nowMs);
      const frames: (() => void)[] = [];
      const handle = mountSludgeSquad(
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
          modelLoader: createMockModelLoader().loader,
          storage: createMemoryStorage(),
          progressiveLoading: true,
          yieldFrame: () => new Promise<void>((resolve) => frames.push(resolve)),
        },
      );
      const loading = () => debug.getState()?.["loading"] === true;
      const turn = async (count: number) => {
        for (let i = 0; i < count && loading(); i += 1) {
          frames.shift()?.();
          await Promise.resolve();
          await Promise.resolve();
        }
      };
      await turn(400);
      expect(pendingSpy).toHaveBeenCalled();
      expect(loading(), outcome).toBe(true);

      if (outcome === "arrives") pending = false;
      else nowMs += 60_000;
      await turn(3);
      expect(loading(), outcome).toBe(false);
      handle.dispose();
      pendingSpy.mockRestore();
      clock.mockRestore();
    }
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
    inputCtrl.setGamepad({});
    for (let i = 0; i < 8; i += 1) debug.invoke("stepFrame");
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
    inputCtrl.setKeyboard({});
    for (let i = 0; i < 8; i += 1) debug.invoke("stepFrame");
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
    inputCtrl.setJustPressed({});
    for (let i = 0; i < 8; i += 1) debug.invoke("stepFrame");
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
    expect(debug.getState()?.["totalModels"]).toBe(TOXIC_MODEL_IDS.length);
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
    expect(renderStats?.totalModels).toBe(TOXIC_MODEL_IDS.length);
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

  it("keeps Shift for sprint only and puts dodge/crouch/ping/medkit on the held-aim chord, plus Barracks Jukebox keyboard nav, and 5th PERSONALIZATION tab", () => {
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

    // 3. Shift only sprints. Space, Q and G keep their plain meaning while it is held.
    actions?.["startMission"]?.("strike", "sludge-valley");
    debug.invoke("stepFrame");
    const player = () =>
      debug.getState()?.["player"] as {
        crouching: boolean;
        dodgeSec: number;
        grenades: number;
        hp: number;
        activeWeapon: string;
        sprinting: boolean;
        y: number;
      };
    const settle = (frames: number) => {
      inputCtrl.setKeyboard({});
      for (let f = 0; f < frames; f += 1) {
        debug.invoke("stepFrame");
      }
    };
    const shift = { stickLeft: true, bumperLeft: true } as const;
    const aim = { triggerLeft: true } as const;

    // A lone Shift tap does nothing
    inputCtrl.setKeyboard({ held: shift, justPressed: shift });
    debug.invoke("stepFrame");
    settle(1);
    expect(player().crouching).toBe(false);

    // Sprint + Space jumps, never dodges
    const groundY = player().y;
    inputCtrl.setKeyboard({
      moveY: -1,
      held: { ...shift, confirm: true },
      justPressed: { confirm: true },
    });
    debug.invoke("stepFrame");
    expect(player().dodgeSec).toBe(0);
    settle(6);
    expect(player().y).toBeGreaterThan(groundY + 0.2);
    settle(80);

    // Sprint + G throws, never spends the medkit
    const grenadesBefore = player().grenades;
    actions?.["setPlayerHp"]?.(70);
    const medkitsBefore = debug.getState()?.["medkits"];
    inputCtrl.setKeyboard({
      moveY: -1,
      held: { ...shift, dpadLeft: true },
      justPressed: { dpadLeft: true },
    });
    debug.invoke("stepFrame");
    settle(8);
    expect(player().grenades).toBe(grenadesBefore - 1);
    expect(debug.getState()?.["medkits"]).toBe(medkitsBefore);

    // Sprint + Q swaps, never pings
    inputCtrl.setKeyboard({
      moveY: -1,
      held: { ...shift, actionTertiary: true },
      justPressed: { actionTertiary: true },
    });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["activePing"]).toBeNull();
    expect(player().activeWeapon).not.toBe("assault-rifle");
    settle(60);

    // Aim + Space: crouch when still, dodge when moving
    inputCtrl.setKeyboard({ held: { ...aim, confirm: true }, justPressed: { confirm: true } });
    debug.invoke("stepFrame");
    expect(player().crouching).toBe(true);
    expect(player().dodgeSec).toBe(0);
    settle(2);
    inputCtrl.setKeyboard({
      moveX: 1,
      held: { ...aim, confirm: true },
      justPressed: { confirm: true },
    });
    debug.invoke("stepFrame");
    expect(player().dodgeSec).toBeGreaterThan(0);
    settle(60);

    // Aim + Q pings without swapping, aim + G heals without throwing
    const weaponBefore = player().activeWeapon;
    inputCtrl.setKeyboard({
      held: { ...aim, actionTertiary: true },
      justPressed: { actionTertiary: true },
    });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["activePing"]).not.toBeNull();
    expect(player().activeWeapon).toBe(weaponBefore);
    const grenadesBeforeHeal = player().grenades;
    actions?.["setPlayerHp"]?.(60);
    inputCtrl.setKeyboard({ held: { ...aim, dpadLeft: true }, justPressed: { dpadLeft: true } });
    debug.invoke("stepFrame");
    expect(player().grenades).toBe(grenadesBeforeHeal);
    expect(player().hp).toBeGreaterThan(60);

    // The same chord on a gamepad is not a chord: LT + Y is still a weapon swap
    settle(2);
    const padWeaponBefore = player().activeWeapon;
    inputCtrl.setGamepad({
      held: { triggerLeft: true, actionTertiary: true },
      justPressed: { actionTertiary: true },
    });
    debug.invoke("stepFrame");
    inputCtrl.setGamepad({});
    expect(player().activeWeapon).not.toBe(padWeaponBefore);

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

  function createRiggedVehicleAndCharacterLoader(): {
    readonly loader: ModelContainerLoader;
    readonly createdAnimGroups: AnimationGroup[];
    readonly createdSkeletons: Skeleton[];
  } {
    const createdAnimGroups: AnimationGroup[] = [];
    const createdSkeletons: Skeleton[] = [];
    let instanceSeq = 0;

    const loader: ModelContainerLoader = (source: string | ArrayBufferView, targetScene: Scene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const mat = new PBRMaterial("mock-rig-pbr", targetScene);
      const protoMesh = new Mesh("mock-rig-proto", targetScene);
      protoMesh.material = mat;

      const isVehicle =
        srcStr.includes("maverick-truck") ||
        srcStr.includes("vehicle-thunder") ||
        srcStr.includes("vehicle-ambulance");
      const isCharacter =
        srcStr.includes("commando-") ||
        srcStr.includes("npc-leon") ||
        srcStr.includes("zombie-") ||
        srcStr.includes("slob-boss");

      const container = {
        materials: [mat],
        meshes: [protoMesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          instanceSeq += 1;
          const seq = instanceSeq;
          const rootNode = new TransformNode(nameFn("__root__"), targetScene);
          const extraNodes: TransformNode[] = [];
          const animGroups: AnimationGroup[] = [];
          const skeletons: Skeleton[] = [];

          const addNode = (part: string, parent: TransformNode = rootNode): TransformNode => {
            const node = new TransformNode(nameFn(part), targetScene);
            node.parent = parent;
            node.rotationQuaternion = Quaternion.Identity();
            extraNodes.push(node);
            return node;
          };

          if (isVehicle) {
            const flPivot = addNode("WheelFLPivot");
            addNode("WheelFL", flPivot);
            const frPivot = addNode("WheelFRPivot");
            addNode("WheelFR", frPivot);
            addNode("WheelRL");
            addNode("WheelRR");
            if (srcStr.includes("vehicle-thunder")) {
              const yaw = addNode("TurretYaw");
              const pitch = addNode("TurretPitch", yaw);
              addNode("FlamerNozzle", pitch);
            }
          }

          let skinnedMesh: Mesh | null = null;
          if (isCharacter) {
            const bodyMesh = new Mesh(nameFn("BodyPivot"), targetScene);
            bodyMesh.parent = rootNode;
            bodyMesh.material = mat;
            bodyMesh.rotationQuaternion = Quaternion.Identity();
            bodyMesh.computeBonesUsingShaders = false;
            skinnedMesh = bodyMesh;

            const skeleton = new Skeleton(
              nameFn("SS_Armature"),
              `mock-skel-${String(seq)}`,
              targetScene,
            );
            skeleton.needInitialSkinMatrix = true;
            bodyMesh.doNotSyncBoundingInfo = false;
            const pelvisBone = new Bone(
              nameFn("Pelvis"),
              skeleton,
              null,
              Matrix.Identity(),
              Matrix.Identity(),
            );
            const boneNode = new TransformNode(nameFn("PelvisNode"), targetScene);
            boneNode.parent = rootNode;
            boneNode.rotationQuaternion = Quaternion.Identity();
            pelvisBone.linkTransformNode(boneNode);
            bodyMesh.skeleton = skeleton;
            skeletons.push(skeleton);
            createdSkeletons.push(skeleton);
            extraNodes.push(boneNode);

            for (const clipName of ["Idle", "Walk", "Attack"] as const) {
              const group = new AnimationGroup(nameFn(clipName), targetScene);
              const anim = new Animation(
                `${nameFn(clipName)}_rot`,
                "rotationQuaternion",
                24,
                Animation.ANIMATIONTYPE_QUATERNION,
                Animation.ANIMATIONLOOPMODE_CYCLE,
              );
              anim.setKeys([
                { frame: 0, value: Quaternion.Identity() },
                { frame: 24, value: Quaternion.RotationYawPitchRoll(0, 0.1, 0) },
              ]);
              group.addTargetedAnimation(anim, boneNode);
              // Auto-start to verify runtime immediately stops all auto-started glTF clips!
              group.start(true);
              animGroups.push(group);
              createdAnimGroups.push(group);
            }
          } else {
            const childMesh = new Mesh(nameFn("geometry_0"), targetScene);
            childMesh.parent = rootNode;
            childMesh.material = mat;
            skinnedMesh = childMesh;
          }

          return {
            rootNodes: [rootNode],
            animationGroups: animGroups,
            skeletons,
            dispose: () => {
              for (const g of animGroups) {
                g.stop();
                g.dispose();
              }
              for (const s of skeletons) {
                s.dispose();
              }
              for (const n of extraNodes) {
                n.dispose();
              }
              skinnedMesh.dispose();
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          protoMesh.dispose();
          mat.dispose();
        },
      } as unknown as AssetContainer;

      return Promise.resolve(container);
    };

    return { loader, createdAnimGroups, createdSkeletons };
  }

  it("binds and drives spinning & steering wheels on all 3 vehicles (Maverick, Thunder, Ambulance)", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SludgeSquadSimulation("strike");
    const { loader } = createRiggedVehicleAndCharacterLoader();
    const catalog = new ToxicModelCatalog(scene, { loader, autoLoad: false });
    const entities = new ToxicEntitiesRenderer(scene, catalog);

    // 1. Procedural fallback wheels steer (+steer) and spin (+spin) on Thunder & Ambulance before models load
    for (const kind of ["maverick", "thunder", "ambulance"] as const) {
      sim.vehicle.kind = kind;
      sim.vehicle.steerAngle = 0.36;
      sim.vehicle.wheelSpin = 4.0;
      entities.sync(sim, 1 / 60);
      const diag = entities.getRigDiagnostics();
      expect(diag.vehicleKind).toBe(kind);
      expect(diag.boundSteerPivots).toBe(2);
      expect(diag.boundSpinWheels).toBe(4);
      expect(diag.wheelSteerRad).toBeCloseTo(0.36, 4);
      expect(diag.wheelSpinRad).toBeCloseTo(4.0 * 1.32, 4);
    }

    // 2. Load compiled GLB containers and rebuild hero models for all 3 vehicles
    await catalog.loadProgressive({ batchSize: 57 });
    entities.rebuildHeroModels();

    const prefixByKind = {
      maverick: "glb-maverick",
      thunder: "glb-vehicle-thunder",
      ambulance: "glb-vehicle-ambulance",
    } as const;

    for (const kind of ["maverick", "thunder", "ambulance"] as const) {
      sim.vehicle.kind = kind;
      sim.vehicle.steerAngle = 0.42;
      sim.vehicle.wheelSpin = 5.5;
      entities.sync(sim, 1 / 60);

      const diag = entities.getRigDiagnostics();
      expect(diag.vehicleKind).toBe(kind);
      expect(diag.boundSteerPivots).toBe(2);
      expect(diag.boundSpinWheels).toBe(4);

      const prefix = prefixByKind[kind];
      const flPivot = scene.getTransformNodeByName(`${prefix}_WheelFLPivot`);
      const frPivot = scene.getTransformNodeByName(`${prefix}_WheelFRPivot`);
      const flWheel = scene.getTransformNodeByName(`${prefix}_WheelFL`);
      const frWheel = scene.getTransformNodeByName(`${prefix}_WheelFR`);
      const rlWheel = scene.getTransformNodeByName(`${prefix}_WheelRL`);
      const rrWheel = scene.getTransformNodeByName(`${prefix}_WheelRR`);

      for (const node of [flPivot, frPivot, flWheel, frWheel, rlWheel, rrWheel]) {
        expect(node).not.toBeNull();
        expect(node?.rotationQuaternion).toBeNull();
      }
      expect(flPivot?.rotation.y).toBeCloseTo(-0.42, 4);
      expect(frPivot?.rotation.y).toBeCloseTo(-0.42, 4);
      for (const wheel of [flWheel, frWheel, rlWheel, rrWheel]) {
        expect(wheel?.rotation.x).toBeCloseTo(5.5 * 1.32, 4);
      }
    }

    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("drives skeletal Idle/Walk/Attack clips on bots, zombies & Slob Boss without bobbing, preserves skinned quaternions, and hard-stops when pooled/dead/LOD/disposed", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const cam = new UniversalCamera("rig-cam", new Vector3(0, 2, -8), scene);
    cam.setTarget(new Vector3(0, 1.5, 10));
    scene.activeCamera = cam;

    const sim = new SludgeSquadSimulation("strike");
    sim.startMission("strike", "sludge-valley");
    sim.enemies.length = 0;

    const { loader, createdAnimGroups, createdSkeletons } = createRiggedVehicleAndCharacterLoader();
    const catalog = new ToxicModelCatalog(scene, { loader, autoLoad: false });
    const entities = new ToxicEntitiesRenderer(scene, catalog);

    await catalog.loadProgressive({ batchSize: 57 });
    entities.rebuildFromModels();

    // Immediately after instantiate, every auto-started clip MUST be stopped and GPU skinning configured!
    expect(createdSkeletons.length).toBeGreaterThan(0);
    for (const skel of createdSkeletons) {
      expect(skel.needInitialSkinMatrix).toBe(false);
    }
    for (const group of createdAnimGroups) {
      expect(group.isPlaying).toBe(false);
    }

    // Skinned BodyPivot meshes MUST NOT have rotationQuaternion stripped!
    const roamerBody = scene.getMeshByName("glb-zombie-roamer-0_BodyPivot");
    const bossBody = scene.getMeshByName("glb-slob-boss_BodyPivot");
    const walterBody = scene.getMeshByName("glb-commando-walter_BodyPivot");
    expect(roamerBody?.rotationQuaternion).not.toBeNull();
    expect(bossBody?.rotationQuaternion).not.toBeNull();
    expect(walterBody?.rotationQuaternion).not.toBeNull();
    expect(roamerBody?.computeBonesUsingShaders).toBe(true);
    expect(bossBody?.computeBonesUsingShaders).toBe(true);
    expect(walterBody?.computeBonesUsingShaders).toBe(true);
    // World-matrix bounding info MUST stay synced so moving skinned heroes (especially Slob Boss!) are never frustum-culled at origin
    expect(roamerBody?.doNotSyncBoundingInfo).toBe(false);
    expect(bossBody?.doNotSyncBoundingInfo).toBe(false);
    expect(walterBody?.doNotSyncBoundingInfo).toBe(false);

    // Spawn 1 roamer + 1 sprinter right in front of camera
    const roamer = sim.spawnGoon(0, 4, 0);
    Reflect.set(roamer, "kind", "roamer");
    roamer.x = 0;
    roamer.y = 1.0;
    roamer.z = 4;
    roamer.vx = 0;
    roamer.vz = 0;
    roamer.walkPhase = Math.PI * 0.5; // peak sin(walkPhase)=1 -> proves zero rigid gaitBobY!
    roamer.attackAnimSec = 0;
    roamer.emergeSec = 0;
    roamer.bossAttackKind = "none";

    // Sync 1: stationary roamer -> Idle, zero rigid gaitBobY
    sim.player.x = 0;
    sim.player.z = -8;
    entities.sync(sim, 1 / 60);
    let diag = entities.getRigDiagnostics();
    expect(diag.activeSkinnedZombies).toBe(1);
    expect(diag.playingZombieClips).toEqual(["Idle"]);
    const roamerRoot = scene.getTransformNodeByName("glb-zombie-roamer-0_root");
    expect(roamerRoot?.position.y).toBeCloseTo(1.0, 4);

    // Sync 2: moving roamer -> Walk
    roamer.vx = 3.2;
    roamer.walkPhase += 0.35;
    entities.sync(sim, 1 / 60);
    diag = entities.getRigDiagnostics();
    expect(diag.playingZombieClips).toEqual(["Walk"]);

    // Sync 3: attacking roamer -> Attack
    roamer.attackAnimSec = 0.28;
    entities.sync(sim, 1 / 60);
    diag = entities.getRigDiagnostics();
    expect(diag.playingZombieClips).toEqual(["Attack"]);

    // Sync 4: dead corpse -> hard-stop ALL AnimationGroups on that slot
    roamer.alive = false;
    roamer.ragdollSec = 4.0;
    entities.sync(sim, 1 / 60);
    diag = entities.getRigDiagnostics();
    expect(diag.playingZombieClips).toEqual([]);

    // Sync 5: revive and move far beyond LOD distance (> 45m) -> slot released & hard-stopped
    roamer.alive = true;
    roamer.attackAnimSec = 0;
    roamer.x = 0;
    roamer.z = 52;
    // Ensure mid-dist LOD activates (> 4 regular enemies or distant cull)
    for (let k = 0; k < 5; k += 1) {
      const extra = sim.spawnGoon(2 + k, 50, 0);
      extra.emergeSec = 0;
    }
    entities.sync(sim, 1 / 60);
    diag = entities.getRigDiagnostics();
    expect(diag.activeSkinnedZombies).toBe(0);
    expect(diag.playingZombieClips).toEqual([]);

    // Bots (Squadmates): Idle -> Walk -> shooting on the move -> Attack (held across burst gap) -> Hub hard-stop
    const mate0 = sim.squadmates[0];
    expect(mate0).toBeDefined();
    if (mate0) {
      mate0.inVehicle = false;
      mate0.downed = false;
      mate0.fireFlashSec = 0;
      mate0.y = 2.0;
      mate0.walkPhase = Math.PI * 0.5;
      entities.sync(sim, 1 / 60); // prime prevWalkPhase (triggers 0.25s walkHoldSec hysteresis)
      for (let f = 0; f < 3; f += 1) {
        entities.sync(sim, 0.1); // let walkHoldSec expire while stationary -> Idle
      }
      diag = entities.getRigDiagnostics();
      expect(diag.activeSkinnedBots).toBeGreaterThanOrEqual(1);
      expect(diag.playingBotClips[0]).toBe("Idle");
      // Verify zero rigid gaitBob on bot root!
      const botRoot = scene.getTransformNodeByName("squadmate-root-0");
      expect(botRoot?.position.y).toBeCloseTo(2.0, 4);

      mate0.walkPhase += 0.4;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().playingBotClips[0]).toBe("Walk");

      mate0.fireFlashSec = 0.08;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().playingBotClips[0]).toBe("WalkAttack");

      // Fire flash ends -> aim held for 0.35s, on standing legs once the steps stop (sync clamps dt <= 0.1s)
      mate0.fireFlashSec = 0;
      for (let f = 0; f < 3; f += 1) {
        entities.sync(sim, 0.1);
      }
      expect(entities.getRigDiagnostics().playingBotClips[0]).toBe("Attack");
      for (let f = 0; f < 2; f += 1) {
        entities.sync(sim, 0.1);
      }
      expect(entities.getRigDiagnostics().playingBotClips[0]).toBe("Idle");
    }

    // Slob Boss: Idle -> Walk (zero bossBodyPivot.position.y bob!) -> Attack -> hidden hard-stop
    sim.spawnSlobBossAt(0, 12, 0);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss).toBeDefined();
    if (boss) {
      boss.emergeSec = 0;
      boss.bossAttackKind = "none";
      boss.attackCooldownSec = 0;
      boss.vx = 0;
      boss.vz = 0;
      boss.walkPhase = Math.PI * 0.5;
      entities.sync(sim, 1 / 60);
      entities.sync(sim, 1 / 60);
      diag = entities.getRigDiagnostics();
      expect(diag.bossHasRig).toBe(true);
      expect(diag.bossClip).toBe("Idle");
      const bossPivot = scene.getTransformNodeByName("slob-boss-pivot");
      expect(bossPivot?.position.y).toBeCloseTo(0, 4);

      boss.vx = 4.0;
      boss.walkPhase += 0.4;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().bossClip).toBe("Walk");
      expect(bossPivot?.position.y).toBeCloseTo(0, 4);

      boss.bossAttackKind = "slam-windup";
      boss.bossAttackTimerSec = 0.4;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().bossClip).toBe("Attack");

      boss.alive = false;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().bossClip).toBe("none");
    }

    // Returning to Hub hard-stops all bot AnimationGroups
    sim.mode = "hub";
    entities.sync(sim, 1 / 60);
    expect(entities.getRigDiagnostics().activeSkinnedBots).toBe(0);
    expect(entities.getRigDiagnostics().playingBotClips).toEqual([]);

    // Dispose stops and disposes all AnimationGroups cleanly
    entities.dispose();
    for (const group of createdAnimGroups) {
      expect(group.isPlaying).toBe(false);
    }
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("exposes deterministic setWeaponAds, setReloadPose, and getRigDiagnostics debug actions and pauses scene animations when frozen", async () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const { loader } = createRiggedVehicleAndCharacterLoader();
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
        modelLoader: loader,
        storage: createMemoryStorage(),
        startInTitle: false,
      },
    );

    await vi.waitFor(() => {
      expect(debug.getState()?.["modelsReady"]).toBe(true);
    });

    const actions = debug.getActive()?.actions;
    expect(actions?.["setWeaponAds"]).toBeTypeOf("function");
    expect(actions?.["setReloadPose"]).toBeTypeOf("function");
    expect(actions?.["getRigDiagnostics"]).toBeTypeOf("function");

    // 1. setWeaponAds for assault-rifle & holo-shotgun
    const arAdsRes = actions?.["setWeaponAds"]?.("assault-rifle", true) as {
      weapon: string;
      ads: boolean;
      adsBlend: number;
    };
    expect(arAdsRes).toEqual({ weapon: "assault-rifle", ads: true, adsBlend: 1 });
    expect(
      (debug.getState()?.["player"] as { activeWeapon: string; adsBlend: number }).adsBlend,
    ).toBe(1);

    const sgAdsRes = actions?.["setWeaponAds"]?.("holo-shotgun", true) as {
      weapon: string;
      ads: boolean;
      adsBlend: number;
    };
    expect(sgAdsRes).toEqual({ weapon: "holo-shotgun", ads: true, adsBlend: 1 });

    const sgOffRes = actions?.["setWeaponAds"]?.("holo-shotgun", false) as {
      weapon: string;
      ads: boolean;
      adsBlend: number;
    };
    expect(sgOffRes).toEqual({ weapon: "holo-shotgun", ads: false, adsBlend: 0 });

    // 2. setReloadPose for assault-rifle (0.34 mag drop) and holo-shotgun (0.50 shell insert)
    const arReload = actions?.["setReloadPose"]?.("assault-rifle", 0.34) as {
      weapon: string;
      progress: number;
      reloadingSec: number;
      shotgunReloadPhase: string;
    };
    expect(arReload.weapon).toBe("assault-rifle");
    expect(arReload.progress).toBeCloseTo(0.34, 4);
    expect(arReload.reloadingSec).toBeCloseTo(1.85 * (1 - 0.34), 4);
    expect(arReload.shotgunReloadPhase).toBe("none");

    const sgReload = actions?.["setReloadPose"]?.("holo-shotgun", 0.5) as {
      weapon: string;
      progress: number;
      reloadingSec: number;
      shotgunReloadPhase: string;
    };
    expect(sgReload.weapon).toBe("holo-shotgun");
    expect(sgReload.progress).toBeCloseTo(0.5, 4);
    expect(sgReload.reloadingSec).toBeCloseTo(1.2, 4);
    expect(sgReload.shotgunReloadPhase).toBe("shell");

    // 3. getRigDiagnostics across vehicle wheel updates
    actions?.["setVehicleSteerAndSpin"]?.(0.35, 3.0);
    const rigDiag = actions?.["getRigDiagnostics"]?.() as ToxicRigDiagnostics;
    expect(rigDiag.vehicleKind).toBe("maverick");
    expect(rigDiag.boundSteerPivots).toBe(2);
    expect(rigDiag.boundSpinWheels).toBe(4);
    expect(rigDiag.wheelSteerRad).toBeCloseTo(0.35, 4);
    expect(rigDiag.wheelSpinRad).toBeCloseTo(3.0 * 1.32, 4);
    expect(rigDiag.bossHasRig).toBe(true);
    expect(rigDiag.activeSkinnedBots).toBeGreaterThanOrEqual(1);

    // 4. Pausing/freezing suspends scene.animationsEnabled and resuming re-enables it
    const scene = engineRef.current?.scenes[0];
    expect(scene?.animationsEnabled).toBe(true);
    actions?.["freezeSim"]?.(true);
    expect(scene?.animationsEnabled).toBe(false);
    actions?.["freezeSim"]?.(false);
    expect(scene?.animationsEnabled).toBe(true);

    handle.dispose();
  });

  it("holds skeletal Walk across dtSec=0 and short zero-delta frames via walkHoldSec hysteresis for zombies, bots & Slob Boss and resets charred root scale on slot reuse", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const cam = new UniversalCamera("hysteresis-cam", new Vector3(0, 2, -8), scene);
    cam.setTarget(new Vector3(0, 1.5, 10));
    scene.activeCamera = cam;

    const sim = new SludgeSquadSimulation("strike");
    sim.startMission("strike", "sludge-valley");
    sim.enemies.length = 0;
    sim.player.x = 0;
    sim.player.z = -8;

    const { loader } = createRiggedVehicleAndCharacterLoader();
    const catalog = new ToxicModelCatalog(scene, { loader, autoLoad: false });
    const entities = new ToxicEntitiesRenderer(scene, catalog);
    await catalog.loadProgressive({ batchSize: 57 });
    entities.rebuildFromModels();

    // 1. Zombie walk hysteresis with vx=0, vz=0 across dtSec=0 static frames & short zero-delta ticks
    const walker = sim.spawnGoon(0, 4, 0);
    Reflect.set(walker, "kind", "roamer");
    walker.x = 0;
    walker.y = 1.0;
    walker.z = 4;
    walker.vx = 0;
    walker.vz = 0;
    walker.walkPhase = 1.2;
    walker.attackAnimSec = 0;
    walker.emergeSec = 0;
    walker.bossAttackKind = "none";

    // First sync with dt > 0 & stationary -> Idle
    entities.sync(sim, 1 / 60);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Idle"]);

    // Advance walkPhase/position with vx=0, vz=0 (matching simulation.ts chase path) -> Walk
    walker.walkPhase += 0.28;
    walker.z -= 0.12;
    entities.sync(sim, 1 / 60);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Walk"]);

    // Multiple static/paused/debug syncs (dtSec = 0) with zero delta MUST keep Walk (never decay walkHoldSec!)
    for (let f = 0; f < 5; f += 1) {
      entities.sync(sim, 0);
      expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Walk"]);
    }

    // Short zero-delta live frames (< 0.25s) hold Walk cleanly without popping
    entities.sync(sim, 0.1);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Walk"]);
    entities.sync(sim, 0.1);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Walk"]);

    // Once walkHoldSec (0.25s) expires while stationary, zombie transitions cleanly to Idle
    entities.sync(sim, 0.06);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Idle"]);

    // Freshly spawned combat zombie synced directly on a dtSec=0 static frame seeds Walk immediately
    const freshChaser = sim.spawnGoon(2.5, 6, 0);
    Reflect.set(freshChaser, "kind", "nuker");
    freshChaser.x = 2.5;
    freshChaser.z = 6;
    freshChaser.vx = 0;
    freshChaser.vz = 0;
    freshChaser.walkPhase = 2.1;
    freshChaser.emergeSec = 0;
    freshChaser.attackAnimSec = 0;
    freshChaser.bossAttackKind = "none";
    entities.sync(sim, 0);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Idle", "Walk"]);

    // 2. Squad bots keep Walk across dtSec=0 static frames and expire cleanly to Idle
    const mate0 = sim.squadmates[0];
    expect(mate0).toBeDefined();
    if (mate0) {
      mate0.inVehicle = false;
      mate0.downed = false;
      mate0.fireFlashSec = 0;
      mate0.revivingTarget = "none";
      mate0.x += 0.25;
      mate0.walkPhase += 0.35;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().playingBotClips[0]).toBe("Walk");

      // Repeated dtSec=0 static frames MUST NOT snap walking bot to Idle
      for (let f = 0; f < 5; f += 1) {
        entities.sync(sim, 0);
        expect(entities.getRigDiagnostics().playingBotClips[0]).toBe("Walk");
      }

      // Stationary for > 0.25s transitions cleanly back to Idle
      for (let f = 0; f < 3; f += 1) {
        entities.sync(sim, 0.1);
      }
      expect(entities.getRigDiagnostics().playingBotClips[0]).toBe("Idle");
    }

    // 3. Advancing Slob Boss plays Walk with vx/vz=0, holds Walk across dtSec=0, and plays Attack on slam-windup
    sim.spawnSlobBossAt(0, 12, 0);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss).toBeDefined();
    if (boss) {
      boss.emergeSec = 0;
      boss.bossAttackKind = "none";
      boss.attackCooldownSec = 0;
      boss.attackAnimSec = 0;
      boss.vx = 0;
      boss.vz = 0;
      boss.walkPhase = 1.0;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().bossClip).toBe("Idle");

      // Position + walkPhase advance with vx=0, vz=0 -> Walk
      boss.z -= 0.18;
      boss.walkPhase += 0.24;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().bossClip).toBe("Walk");

      // dtSec=0 static frames hold Walk cleanly
      for (let f = 0; f < 4; f += 1) {
        entities.sync(sim, 0);
        expect(entities.getRigDiagnostics().bossClip).toBe("Walk");
      }

      // Slam windup switches immediately to Attack
      boss.bossAttackKind = "slam-windup";
      boss.bossAttackTimerSec = 0.45;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().bossClip).toBe("Attack");

      // Charge rush plays Walk cleanly
      boss.bossAttackKind = "charge-rush";
      boss.bossAttackTimerSec = 0.6;
      entities.sync(sim, 0);
      expect(entities.getRigDiagnostics().bossClip).toBe("Walk");
    }

    // 4. Charred death 0.94 root scale resets back to (1, 1, 1) on pooled slot reuse even when animActive=false
    const roamerRoot = scene.getTransformNodeByName("glb-zombie-roamer-0_root");
    expect(roamerRoot).not.toBeNull();
    walker.alive = false;
    walker.charred = true;
    walker.ragdollSec = 4.0;
    walker.deathElapsedSec = 0.6;
    entities.sync(sim, 1 / 60);
    expect(roamerRoot?.scaling.x).toBeCloseTo(0.94, 4);
    expect(roamerRoot?.scaling.y).toBeCloseTo(0.94, 4);
    expect(roamerRoot?.scaling.z).toBeCloseTo(0.94, 4);

    // Release corpse slot by removing walker, then acquire slot 0 for a new alive roamer behind camera (animActive=false)
    sim.enemies = sim.enemies.filter((e) => e.id !== walker.id);
    entities.sync(sim, 1 / 60);
    expect(roamerRoot?.scaling.x).toBeCloseTo(1, 4);
    expect(roamerRoot?.scaling.y).toBeCloseTo(1, 4);
    expect(roamerRoot?.scaling.z).toBeCloseTo(1, 4);

    // Re-test direct corpse eviction / reuse behind camera (skipLimbAnim=true -> animActive=false)
    const charredVictim = sim.spawnGoon(0, 4, 0);
    Reflect.set(charredVictim, "kind", "roamer");
    charredVictim.x = 0;
    charredVictim.z = 4;
    charredVictim.emergeSec = 0;
    entities.sync(sim, 1 / 60);
    charredVictim.alive = false;
    charredVictim.charred = true;
    charredVictim.ragdollSec = 4.0;
    charredVictim.deathElapsedSec = 0.6;
    entities.sync(sim, 1 / 60);
    expect(roamerRoot?.scaling.x).toBeCloseTo(0.94, 4);

    // Remove dead victim and spawn replacement behind camera (z = -18 -> behind cam at z=-8 looking +Z -> animActive=false)
    sim.enemies = sim.enemies.filter((e) => e.id !== charredVictim.id);
    const replacement = sim.spawnGoon(0, -18, 0);
    Reflect.set(replacement, "kind", "roamer");
    replacement.x = 0;
    replacement.z = -18;
    replacement.emergeSec = 0;
    replacement.attackAnimSec = 0;
    replacement.bossAttackKind = "none";
    entities.sync(sim, 1 / 60);
    expect(roamerRoot?.scaling.x).toBeCloseTo(1, 4);
    expect(roamerRoot?.scaling.y).toBeCloseTo(1, 4);
    expect(roamerRoot?.scaling.z).toBeCloseTo(1, 4);

    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("snaps initial skeletal activation without blending from rest A-pose and crossfades on live clip transitions", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const cam = new UniversalCamera("snap-blend-cam", new Vector3(0, 2, -8), scene);
    cam.setTarget(new Vector3(0, 1.5, 10));
    scene.activeCamera = cam;

    const sim = new SludgeSquadSimulation("strike");
    sim.startMission("strike", "sludge-valley");
    sim.enemies.length = 0;
    sim.player.x = 0;
    sim.player.z = -8;

    const { loader, createdAnimGroups } = createRiggedVehicleAndCharacterLoader();
    const catalog = new ToxicModelCatalog(scene, { loader, autoLoad: false });
    const entities = new ToxicEntitiesRenderer(scene, catalog);
    await catalog.loadProgressive({ batchSize: 57 });
    entities.rebuildFromModels();

    const findGroup = (prefix: string, clip: "Idle" | "Walk" | "Attack"): AnimationGroup => {
      const found = createdAnimGroups.find((g) => g.name === `${prefix}_${clip}`);
      expect(found).toBeDefined();
      return found as AnimationGroup;
    };

    const roamerIdle = findGroup("glb-zombie-roamer-0", "Idle");
    const roamerWalk = findGroup("glb-zombie-roamer-0", "Walk");
    const roamerAttack = findGroup("glb-zombie-roamer-0", "Attack");
    const roamerPelvis = scene.getTransformNodeByName("glb-zombie-roamer-0_PelvisNode");
    expect(roamerPelvis).not.toBeNull();

    // 1. Emerging stationary zombie snaps directly onto hunched Idle (enableBlending === false),
    //    never blending from static rest A-pose even on a dtSec=0 frame.
    const roamer = sim.spawnGoon(0, 4, 0);
    Reflect.set(roamer, "kind", "roamer");
    roamer.x = 0;
    roamer.y = 1.0;
    roamer.z = 4;
    roamer.vx = 0;
    roamer.vz = 0;
    roamer.walkPhase = 1.4;
    roamer.attackAnimSec = 0;
    roamer.emergeDurationSec = 0.8;
    roamer.emergeSec = 0.5;
    roamer.bossAttackKind = "none";

    entities.sync(sim, 0);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Idle"]);
    expect(roamerIdle.isPlaying).toBe(true);
    expect(roamerIdle.enableBlending).toBe(false);
    // Bone transform must already be snapped off rest identity on frame 0
    expect(Math.abs(roamerPelvis?.rotationQuaternion?.x ?? 0)).toBeGreaterThan(1e-4);

    // 2. Live transitions (Idle -> Walk -> Attack -> Idle) enable smooth crossfade blending
    roamer.emergeSec = 0;
    roamer.vx = 3.0;
    roamer.walkPhase += 0.35;
    entities.sync(sim, 1 / 60);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Walk"]);
    expect(roamerWalk.isPlaying).toBe(true);
    expect(roamerWalk.enableBlending).toBe(true);
    expect(roamerWalk.blendingSpeed).toBeCloseTo(0.14, 4);

    roamer.attackAnimSec = 0.3;
    entities.sync(sim, 1 / 60);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Attack"]);
    expect(roamerAttack.isPlaying).toBe(true);
    expect(roamerAttack.enableBlending).toBe(true);
    expect(roamerAttack.blendingSpeed).toBeCloseTo(0.14, 4);

    roamer.attackAnimSec = 0;
    roamer.vx = 0;
    roamer.vz = 0;
    for (let f = 0; f < 4; f += 1) {
      entities.sync(sim, 0.1);
    }
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Idle"]);
    expect(roamerIdle.isPlaying).toBe(true);
    expect(roamerIdle.enableBlending).toBe(true);
    expect(roamerIdle.blendingSpeed).toBeCloseTo(0.14, 4);

    // 3. Re-acquiring a stopped pooled slot snaps cleanly again (none -> Walk and none -> Attack)
    roamer.alive = false;
    roamer.ragdollSec = 4.0;
    entities.sync(sim, 1 / 60);
    expect(roamerIdle.isPlaying).toBe(false);

    sim.enemies = sim.enemies.filter((e) => e.id !== roamer.id);
    const walker = sim.spawnGoon(0, 5, 0);
    Reflect.set(walker, "kind", "roamer");
    walker.x = 0;
    walker.z = 5;
    walker.vx = 2.8;
    walker.vz = 0;
    walker.emergeSec = 0;
    walker.attackAnimSec = 0;
    walker.bossAttackKind = "none";
    entities.sync(sim, 1 / 60);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Walk"]);
    expect(roamerWalk.isPlaying).toBe(true);
    expect(roamerWalk.enableBlending).toBe(false);

    walker.alive = false;
    walker.ragdollSec = 4.0;
    entities.sync(sim, 1 / 60);
    sim.enemies = sim.enemies.filter((e) => e.id !== walker.id);

    const attacker = sim.spawnGoon(0, 4, 0);
    Reflect.set(attacker, "kind", "roamer");
    attacker.x = 0;
    attacker.z = 4;
    attacker.emergeSec = 0;
    attacker.attackAnimSec = 0.35;
    attacker.bossAttackKind = "none";
    entities.sync(sim, 1 / 60);
    expect(entities.getRigDiagnostics().playingZombieClips).toEqual(["Attack"]);
    expect(roamerAttack.isPlaying).toBe(true);
    expect(roamerAttack.enableBlending).toBe(false);

    // 4. Slob Boss initial activation snaps (none -> Attack), then crossfades (Attack -> Walk)
    const bossAttack = findGroup("glb-slob-boss", "Attack");
    const bossWalk = findGroup("glb-slob-boss", "Walk");
    sim.spawnSlobBossAt(0, 12, 0);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss).toBeDefined();
    if (boss) {
      boss.emergeSec = 0;
      boss.bossAttackKind = "slam-windup";
      boss.bossAttackTimerSec = 0.45;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().bossClip).toBe("Attack");
      expect(bossAttack.isPlaying).toBe(true);
      expect(bossAttack.enableBlending).toBe(false);

      boss.bossAttackKind = "charge-rush";
      boss.bossAttackTimerSec = 0.5;
      entities.sync(sim, 1 / 60);
      expect(entities.getRigDiagnostics().bossClip).toBe("Walk");
      expect(bossWalk.isPlaying).toBe(true);
      expect(bossWalk.enableBlending).toBe(true);
      expect(bossWalk.blendingSpeed).toBeCloseTo(0.14, 4);

      // 5. Moving Slob Boss far from origin MUST sync its world bounding box so frustum culling never hides it
      boss.x = 42;
      boss.y = 0;
      boss.z = -96;
      entities.sync(sim, 1 / 60);
      const bossMesh = scene.getMeshByName("glb-slob-boss_BodyPivot");
      expect(bossMesh).not.toBeNull();
      bossMesh?.computeWorldMatrix(true);
      const centerWorld = bossMesh?.getBoundingInfo().boundingBox.centerWorld;
      expect(centerWorld?.x ?? 0).toBeCloseTo(42, 0);
      expect(centerWorld?.z ?? 0).toBeCloseTo(-96, 0);
    }

    // 6. Enclosed Maverick hides riding crew meshes inside the armored cab (zero rear-hatch pop-out),
    //    while open-bed Thunder keeps riders visible and aligned with chassis pitch/roll tilt.
    sim.setInVehicle(true);
    sim.vehicle.kind = "maverick";
    sim.vehicle.pitchTilt = 0.12;
    sim.vehicle.rollTilt = -0.08;
    for (const mate of sim.squadmates) {
      mate.downed = false;
      mate.inVehicle = true;
    }
    entities.sync(sim, 1 / 60);
    const maverickSeat1 = sim.squadmates[1];
    expect(maverickSeat1).toBeDefined();
    if (maverickSeat1) {
      const mate1ModelRoot = scene.getTransformNodeByName(`glb-${maverickSeat1.modelId}_root`);
      expect(mate1ModelRoot?.isEnabled()).toBe(false);
    }
    sim.vehicle.kind = "thunder";
    entities.sync(sim, 1 / 60);
    if (maverickSeat1) {
      const mate1ModelRoot = scene.getTransformNodeByName(`glb-${maverickSeat1.modelId}_root`);
      expect(mate1ModelRoot?.isEnabled()).toBe(true);
      const seat1Rig = scene.getTransformNodeByName("squadmate-root-1");
      expect(seat1Rig?.rotation.x ?? 0).toBeCloseTo(0.12, 3);
      expect(seat1Rig?.rotation.z ?? 0).toBeCloseTo(-0.08, 3);
    }

    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  describe("controller input and feedback", () => {
    /** Mounts a mission, then stops the simulation so each frame shows only what the controller did. */
    function mountFrozenMission(modelLoader?: ModelContainerLoader) {
      const { container, rawContainer } = installDomHarness();
      const debug = new DebugRegistry();
      const inputCtrl = createChannelAwareInput();
      const stepSpy = vi.spyOn(SludgeSquadSimulation.prototype, "step");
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
          ...(modelLoader ? { modelLoader } : {}),
        },
      );
      debug.invoke("stepFrame");
      debug.invoke("stepFrame");
      const sim = stepSpy.mock.contexts.at(-1) as SludgeSquadSimulation;
      const frames: Record<string, unknown>[] = [];
      let nextEvents: SimEvent[] = [];
      stepSpy.mockImplementation((_dt, input) => {
        frames.push({ ...input });
        const events = nextEvents;
        nextEvents = [];
        return events;
      });
      sim.enemies.length = 0;
      return {
        rawContainer,
        debug,
        inputCtrl,
        sim,
        frames,
        frame: (count = 1) => {
          for (let i = 0; i < count; i += 1) {
            debug.invoke("stepFrame");
          }
          return frames.at(-1) ?? {};
        },
        emit: (event: SimEvent) => {
          nextEvents = [event];
          debug.invoke("stepFrame");
        },
        /** Lets the real simulation run again. */
        thaw: () => {
          stepSpy.mockRestore();
        },
        dispose: () => {
          handle.dispose();
          stepSpy.mockRestore();
        },
      };
    }

    it("boards or leaves a vehicle once per hold, however long the button stays down", () => {
      const rig = mountFrozenMission();
      rig.thaw();
      rig.sim.godMode = true;
      const { vehicle } = rig.sim;
      const x = { actionSecondary: true } as const;
      const holdFor2Sec = (): boolean[] => {
        const seen: boolean[] = [];
        if (!rig.sim.player.inVehicle) {
          rig.sim.setPlayerPose(vehicle.x + 2.6, vehicle.z, -Math.PI / 2, 0);
        }
        rig.inputCtrl.setGamepad({ held: x, justPressed: x });
        for (let i = 0; i < 120; i += 1) {
          rig.frame();
          rig.inputCtrl.setGamepad({ held: x });
          if (seen.at(-1) !== rig.sim.player.inVehicle) seen.push(rig.sim.player.inVehicle);
        }
        rig.inputCtrl.setGamepad({});
        rig.frame(3);
        return seen;
      };
      expect(holdFor2Sec()).toEqual([false, true]);
      expect(holdFor2Sec()).toEqual([true, false]);
      expect(holdFor2Sec()).toEqual([false, true]);
      rig.dispose();
    });

    it("keeps the gun quiet until the trigger that answered a skill check is released", () => {
      const rig = mountFrozenMission();
      rig.sim.repairSkillCheck.active = true;
      const trigger = { triggerRight: true } as const;
      rig.inputCtrl.setGamepad({ held: trigger, justPressed: trigger });
      expect(rig.frame()).toMatchObject({ skillCheckTapPressed: true, fireHeld: false });

      rig.sim.repairSkillCheck.active = false;
      rig.inputCtrl.setGamepad({ held: trigger });
      expect(rig.frame(3)["fireHeld"]).toBe(false);
      rig.inputCtrl.setGamepad({});
      rig.frame();
      rig.inputCtrl.setGamepad({ held: trigger, justPressed: trigger });
      expect(rig.frame()["fireHeld"]).toBe(true);
      rig.dispose();
    });

    it("gives gamepad Y exactly one job at every distance from a fortification pad", () => {
      const rig = mountFrozenMission();
      const pad = rig.sim.fortifications.find((f) => !f.built);
      expect(pad).toBeDefined();
      const y = { actionTertiary: true } as const;
      for (const [distance, cycles] of [
        [3.4, true],
        [3.9, false],
        [4.5, false],
      ] as const) {
        rig.sim.fortifications.splice(0, rig.sim.fortifications.length, ...(pad ? [pad] : []));
        rig.sim.player.x = (pad?.x ?? 0) + distance;
        rig.sim.player.z = pad?.z ?? 0;
        rig.inputCtrl.setGamepad({ held: y, justPressed: y });
        expect(rig.frame()).toMatchObject({
          cycleFortificationPressed: cycles,
          cycleWeaponPressed: !cycles,
          pingPressed: false,
        });
        rig.inputCtrl.setGamepad({});
        rig.frame();
      }
      rig.dispose();
    });

    it("answers a throw with nothing left by clicking and shaking the counter, not by healing", () => {
      const rig = mountFrozenMission();
      const events = vi.spyOn(SludgeSquadAudio.prototype, "handleEvents");
      const pill = rig.rawContainer.findOne((el) => el.dataset["hudField"] === "grenades");
      const g = { dpadLeft: true } as const;

      rig.sim.player.grenades = 1;
      rig.inputCtrl.setKeyboard({ held: g, justPressed: g });
      expect(rig.frame()).toMatchObject({ grenadePressed: true, medkitPressed: false });
      const shaking = () =>
        pill?.classList.contains("dry-a") === true || pill?.classList.contains("dry-b") === true;
      expect(shaking()).toBe(false);

      rig.sim.player.grenades = 0;
      rig.sim.player.medkits = 1;
      events.mockClear();
      expect(rig.frame()["medkitPressed"]).toBe(false);
      expect(shaking()).toBe(true);
      expect(events.mock.calls.some(([list]) => list.some((e) => e.type === "dry-fire"))).toBe(
        true,
      );
      events.mockRestore();
      rig.dispose();
    });

    it("does not read letting go of interact in the pause menu as a reload", () => {
      const rig = mountFrozenMission();
      const x = { actionSecondary: true } as const;
      rig.inputCtrl.setGamepad({ held: x, justPressed: x });
      expect(rig.frame()["interactOrReloadHeld"]).toBe(true);
      const cancelHold = vi.spyOn(rig.sim, "cancelInteract");
      rig.inputCtrl.setGamepad({ held: { ...x, pause: true }, justPressed: { pause: true } });
      rig.frame();
      expect(cancelHold).toHaveBeenCalled();
      expect(rig.sim.hubModal).toBe("none");

      // Resume with X still down: the old hold must not carry on, and a new press must work
      rig.inputCtrl.setGamepad({ held: x });
      rig.frame(2);
      rig.inputCtrl.setGamepad({ held: { ...x, pause: true }, justPressed: { pause: true } });
      rig.frame();
      rig.inputCtrl.setGamepad({ held: x });
      expect(rig.frame(3)["interactOrReloadHeld"]).toBe(false);
      rig.inputCtrl.setGamepad({});
      rig.frame();
      rig.inputCtrl.setGamepad({ held: x, justPressed: x });
      expect(rig.frame()).toMatchObject({
        interactOrReloadPressed: true,
        interactOrReloadHeld: true,
      });
      rig.dispose();
    });

    it("starts horde music on a real crowd nearby and holds it through short lulls", () => {
      const rig = mountFrozenMission();
      const sync = vi.spyOn(SludgeSquadAudio.prototype, "syncContinuous");
      const template = new SludgeSquadSimulation();
      template.startMission();
      template.spawnHordeAround(0, 0, 10, true);
      const zombie = template.enemies.find((e) => e.kind !== "slob-boss");
      if (!zombie) {
        throw new Error("no zombie to clone");
      }
      const crowd = (near: number, far = 0) => {
        rig.sim.enemies.length = 0;
        for (let i = 0; i < near + far; i += 1) {
          const gap = i < near ? 20 : 60;
          rig.sim.enemies.push({
            ...zombie,
            id: 9000 + i,
            alive: true,
            x: rig.sim.player.x + gap,
            z: rig.sim.player.z,
          });
        }
      };
      let music = "explore";
      const musicAfter = (seconds: number) => {
        rig.frame(Math.ceil(seconds * 60));
        music = sync.mock.calls.at(-1)?.[0].music ?? music;
        return music;
      };
      rig.sim.stage = "nests";
      crowd(7, 12);
      expect(musicAfter(0.5)).toBe("explore");
      crowd(8);
      expect(musicAfter(0.1)).toBe("horde");
      const starts = sync.mock.calls.length;

      // Thinned out and refilled, as a nest does every few seconds: one unbroken track
      for (let i = 0; i < 4; i += 1) {
        crowd(2);
        expect(musicAfter(8)).toBe("horde");
        crowd(6);
        expect(musicAfter(3)).toBe("horde");
      }
      expect(sync.mock.calls.length).toBe(starts);

      crowd(2);
      expect(musicAfter(11)).toBe("horde");
      expect(musicAfter(2)).toBe("explore");
      sync.mockRestore();
      rig.dispose();
    });

    it("rumbles for a hard landing, a dodge and a cycled action, but not for a small step", () => {
      const rig = mountFrozenMission();
      rig.inputCtrl.setGamepad({ held: { confirm: true } });
      rig.frame();
      const strengthOf = (event: SimEvent) => {
        rig.inputCtrl.rumble.mockClear();
        rig.emit(event);
        const call = rig.inputCtrl.rumble.mock.calls.at(-1)?.[0] as
          { weakMagnitude: number; strongMagnitude: number } | undefined;
        return call ? call.weakMagnitude + call.strongMagnitude : 0;
      };
      expect(strengthOf({ type: "player-land", impact: 0.05, surface: "dirt" })).toBe(0);
      const soft = strengthOf({ type: "player-land", impact: 0.3, surface: "dirt" });
      const hard = strengthOf({ type: "player-land", impact: 1, surface: "dirt" });
      expect(soft).toBeGreaterThan(0);
      expect(hard).toBeGreaterThan(soft);
      for (const event of [
        { type: "player-dodge" },
        { type: "weapon-cycle", weapon: "holo-shotgun" },
      ] as const) {
        const strength = strengthOf(event);
        expect(strength).toBeGreaterThan(0);
        // Subtle: weaker than the heaviest landing
        expect(strength).toBeLessThan(hard);
      }
      rig.dispose();
    });

    it("pulls the chase camera out of a wall without moving the aim direction", () => {
      const rig = mountFrozenMission();
      rig.debug.getActive()?.actions?.["enterVehicle"]?.();
      rig.sim.vehicleCameraMode = "chase";
      const camera = () =>
        rig.debug.getState()?.["camera"] as { x: number; y: number; z: number; yaw: number };
      rig.sim.vehicle.x = 0;
      rig.sim.vehicle.z = 0;
      rig.sim.vehicle.turretYaw = 0;
      rig.sim.vehicle.turretPitch = 0;
      Object.assign(rig.sim.world, { colliders: [] });
      rig.frame();
      const free = camera();

      const wall = { minX: -9, maxX: 9, minZ: free.z + 0.5, maxZ: free.z + 1.5 };
      rig.sim.world = {
        ...rig.sim.world,
        colliders: [{ id: "wall", kind: "wall", height: 30, ...wall }],
      };
      rig.frame();
      expect(camera().z).toBeGreaterThan(wall.maxZ);
      expect(camera().yaw).toBe(free.yaw);
      rig.dispose();
    });
  });

  it("counts compressed textures at their compressed size", () => {
    const base = {
      width: 1024,
      height: 1024,
      baseWidth: 1024,
      baseHeight: 1024,
      type: Constants.TEXTURETYPE_UNSIGNED_BYTE,
      isCube: false,
      generateMipMaps: false,
    };
    const mb = (format: number, extra = {}) =>
      estimateTextureBytes({ ...base, format, ...extra }) / (1024 * 1024);
    expect(mb(Constants.TEXTUREFORMAT_RGBA)).toBe(4);
    expect(mb(Constants.TEXTUREFORMAT_COMPRESSED_RGBA_BPTC_UNORM)).toBe(1);
    expect(mb(Constants.TEXTUREFORMAT_COMPRESSED_RGB_S3TC_DXT1)).toBe(0.5);
    expect(mb(Constants.TEXTUREFORMAT_RGBA, { isCube: true })).toBe(24);
    expect(mb(Constants.TEXTUREFORMAT_RGBA, { generateMipMaps: true })).toBeCloseTo(5.33, 2);
    expect(mb(Constants.TEXTUREFORMAT_RGBA, { type: Constants.TEXTURETYPE_HALF_FLOAT })).toBe(8);
  });

  it("mutes camera layerMask during Stages 0-4, restores before Stage 5 warmup, in catch fallback, and on mid-load dispose", async () => {
    const createYieldHarness = () => {
      const queue: (() => void)[] = [];
      return {
        yieldFrame: () => new Promise<void>((resolve) => queue.push(resolve)),
        step: async () => {
          queue.shift()?.();
          await Promise.resolve();
          await Promise.resolve();
        },
        drainAll: async () => {
          while (queue.length > 0) {
            queue.shift()?.();
            await Promise.resolve();
          }
        },
      };
    };

    // 1. Normal progressive boot: camera.layerMask === 0 during Stages 0-4, restored before Stage 5 warmup
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const engineRef: { current: NullEngine | null } = { current: null };
    const yielder = createYieldHarness();

    let layerMaskAtWarmup = -1;
    const warmupSpy = vi
      .spyOn(ToxicWorldRenderer.prototype, "setShaderWarmupActive")
      .mockImplementation(function (this: ToxicWorldRenderer, active: boolean) {
        if (active) {
          layerMaskAtWarmup = engineRef.current?.scenes[0]?.activeCamera?.layerMask ?? -1;
        }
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
          modelLoader: createMockModelLoader().loader,
          storage: createMemoryStorage(),
          startInTitle: true,
          progressiveLoading: true,
          yieldFrame: yielder.yieldFrame,
        },
      );

      const scene = engineRef.current?.scenes[0];
      expect(scene?.activeCamera?.layerMask).toBe(0);
      expect(debug.getState()?.["loading"]).toBe(true);

      let guard = 0;
      while (debug.getState()?.["loading"] === true && guard < 160) {
        guard += 1;
        await yielder.step();
      }

      expect(debug.getState()?.["loading"]).toBe(false);
      expect(layerMaskAtWarmup).toBe(0x0fffffff);
      expect(scene?.activeCamera?.layerMask).toBe(0x0fffffff);
      handle.dispose();
    } finally {
      warmupSpy.mockRestore();
    }

    // 2. Mid-load dispose restores camera layerMask cleanly and leaves zero dangling handles
    const engineRef2: { current: NullEngine | null } = { current: null };
    const yielder2 = createYieldHarness();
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
        engineFactory: () => {
          const engine = new NullEngine();
          engineRef2.current = engine;
          return engine;
        },
        modelLoader: createMockModelLoader().loader,
        storage: createMemoryStorage(),
        startInTitle: true,
        progressiveLoading: true,
        yieldFrame: yielder2.yieldFrame,
      },
    );

    const cam2 = engineRef2.current?.scenes[0]?.activeCamera;
    expect(cam2?.layerMask).toBe(0);
    await yielder2.step();
    handle2.dispose();
    await yielder2.drainAll();
    expect(cam2?.layerMask).toBe(0x0fffffff);
  });

  it("streams Tier-1 in parallel with Stage 1 textures, reveals Hub before Tier-2, prioritizes on mission/boss, and drains upgrades within 4ms budget", async () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();

    const tier1Requested: string[] = [];
    const tier2PendingResolvers = new Map<string, () => void>();
    const tier2StartedOrder: string[] = [];
    const tier1Set = new Set<string>([...TIER1_HUB_MODEL_IDS, "flamethrower"]);

    const gatedLoader: ModelContainerLoader = (source, targetScene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const matchedId = /([a-z0-9-]+)\.glb/i.exec(srcStr)?.[1] ?? srcStr;
      const makeContainer = (): AssetContainer => {
        const mat = new PBRMaterial(`mat-${matchedId}`, targetScene);
        const mesh = new Mesh(`mesh-${matchedId}`, targetScene);
        mesh.material = mat;
        return {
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
      };

      if (tier1Set.has(matchedId)) {
        tier1Requested.push(matchedId);
        return Promise.resolve(makeContainer());
      }

      tier2StartedOrder.push(matchedId);
      return new Promise<AssetContainer>((resolve) => {
        tier2PendingResolvers.set(matchedId, () => {
          resolve(makeContainer());
        });
      });
    };

    const frames: (() => void)[] = [];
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
        modelLoader: gatedLoader,
        storage: createMemoryStorage(),
        startInTitle: true,
        progressiveLoading: true,
        yieldFrame: () => new Promise<void>((resolve) => frames.push(resolve)),
      },
    );

    // After Frame 0 yield, Tier-1 fetch starts immediately in parallel with Stage 1 textures
    frames.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(tier1Requested.length).toBeGreaterThan(0);

    // Advance until Hub reveals (Tier-2 is still gated/pending!)
    let guard = 0;
    while (debug.getState()?.["loading"] === true && guard < 160) {
      guard += 1;
      frames.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    }

    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["tier1Ready"]).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(false);
    expect(debug.getState()?.["loadedModels"]).toBe(tier1Set.size);
    expect(tier2StartedOrder.length).toBeGreaterThan(0);
    expect(tier2StartedOrder.length).toBeLessThanOrEqual(4);

    // Triggering boss phase prioritizes slob-boss ahead of remaining queued Tier-2 models
    const actions = debug.getActive()?.actions;
    actions?.["setPhase"]?.("boss");

    // Resolve all currently in-flight Tier-2 items one wave at a time and check slob-boss jumps ahead
    const initialInFlight = Array.from(tier2PendingResolvers.keys());
    for (const id of initialInFlight) {
      const res = tier2PendingResolvers.get(id);
      tier2PendingResolvers.delete(id);
      res?.();
    }
    for (let i = 0; i < 10; i += 1) {
      await Promise.resolve();
    }
    expect(tier2StartedOrder).toContain("slob-boss");

    // Release all remaining Tier-2 models and verify frame-budgeted upgrade drain + ensureAllModelsLoaded
    let flushGuard = 0;
    while (tier2PendingResolvers.size > 0 && flushGuard < 64) {
      flushGuard += 1;
      const batch = Array.from(tier2PendingResolvers.entries());
      tier2PendingResolvers.clear();
      for (const [, res] of batch) {
        res();
      }
      for (let i = 0; i < 10; i += 1) {
        await Promise.resolve();
      }
    }

    // Simulate a slow frame exceeding the 4ms upgrade budget so only a partial batch drains on 1 frame
    let fakeNow = 1000;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => {
      fakeNow += 5;
      return fakeNow;
    });
    try {
      debug.invoke("stepFrame");
    } finally {
      perfSpy.mockRestore();
    }

    // Final synchronous flush via ensureAllModelsLoaded drains every remaining upgrade cleanly
    const allLoaded = await (actions?.["ensureAllModelsLoaded"]?.() as Promise<boolean>);
    expect(allLoaded).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(debug.getState()?.["loadedModels"]).toBe(TOXIC_MODEL_IDS.length);

    handle.dispose();
  });

  it("cancels frameYielder, Tier-1 model queue, and pending startup stages immediately when returning to launcher mid-load without dispose", async () => {
    const { container } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const returnToLauncher = vi.fn();
    const buildWorldSpy = vi.spyOn(ToxicWorldRenderer.prototype, "buildWithTextures");

    const startedModelIds: string[] = [];
    const pendingModelResolvers: (() => void)[] = [];
    const gatedLoader: ModelContainerLoader = (source, targetScene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const matchedId = /([a-z0-9-]+)\.glb/i.exec(srcStr)?.[1] ?? srcStr;
      startedModelIds.push(matchedId);
      return new Promise<AssetContainer>((resolve) => {
        pendingModelResolvers.push(() => {
          const mat = new PBRMaterial(`cancel-mat-${matchedId}`, targetScene);
          const mesh = new Mesh(`cancel-mesh-${matchedId}`, targetScene);
          mesh.material = mat;
          resolve({
            materials: [mat],
            meshes: [mesh],
            instantiateModelsToScene: (nameFn: (n: string) => string) => {
              const rootNode = new TransformNode(nameFn("Root"), targetScene);
              return {
                rootNodes: [rootNode],
                animationGroups: [],
                dispose: () => {
                  rootNode.dispose();
                },
              };
            },
            dispose: () => {
              mesh.dispose();
              mat.dispose();
            },
          } as unknown as AssetContainer);
        });
      });
    };

    const yieldQueue: (() => void)[] = [];
    try {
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
          modelLoader: gatedLoader,
          storage: createMemoryStorage(),
          startInTitle: true,
          progressiveLoading: true,
          yieldFrame: () => new Promise<void>((resolve) => yieldQueue.push(resolve)),
        },
      );

      // Step past Frame 0 yield so Tier-1 stream & Stage 1 texture synthesis start
      yieldQueue.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
      const startedBeforeCancel = startedModelIds.length;
      expect(startedBeforeCancel).toBeGreaterThan(0);
      expect(startedBeforeCancel).toBeLessThan(TIER1_HUB_MODEL_IDS.length);

      // Trigger mid-load cancel via B / Esc WITHOUT calling handle.dispose()
      inputCtrl.setJustPressed({ cancel: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      expect(returnToLauncher).toHaveBeenCalledTimes(1);

      // Resolve all in-flight Tier-1 fetches and any queued yield frames; neither queue nor startup may advance
      while (pendingModelResolvers.length > 0) {
        pendingModelResolvers.shift()?.();
      }
      while (yieldQueue.length > 0) {
        yieldQueue.shift()?.();
      }
      for (let i = 0; i < 10; i += 1) {
        await Promise.resolve();
      }

      expect(startedModelIds.length).toBe(startedBeforeCancel);
      expect(buildWorldSpy).not.toHaveBeenCalled();
      expect(debug.getState()?.["loading"]).toBe(true);
      expect(debug.getState()?.["tier1Ready"]).toBe(false);

      const ensured = await (debug
        .getActive()
        ?.actions?.["ensureAllModelsLoaded"]?.() as Promise<boolean>);
      expect(ensured).toBe(false);

      handle.dispose();
    } finally {
      buildWorldSpy.mockRestore();
    }
  });

  it("formats Tier-1 streaming model labels in Title Case instead of raw kebab-case slugs", async () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const detailEl = rawContainer.findOne((el) => el.dataset["loadingField"] === "detail");
    const pendingModels = new Map<string, () => void>();
    const observedDetails: string[] = [];

    const gatedLoader: ModelContainerLoader = (source, targetScene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const matchedId = /([a-z0-9-]+)\.glb/i.exec(srcStr)?.[1] ?? srcStr;
      return new Promise<AssetContainer>((resolve) => {
        pendingModels.set(matchedId, () => {
          const mat = new PBRMaterial(`lbl-mat-${matchedId}`, targetScene);
          const mesh = new Mesh(`lbl-mesh-${matchedId}`, targetScene);
          mesh.material = mat;
          resolve({
            materials: [mat],
            meshes: [mesh],
            instantiateModelsToScene: (nameFn: (n: string) => string) => {
              const rootNode = new TransformNode(nameFn("Root"), targetScene);
              return {
                rootNodes: [rootNode],
                animationGroups: [],
                dispose: () => {
                  rootNode.dispose();
                },
              };
            },
            dispose: () => {
              mesh.dispose();
              mat.dispose();
            },
          } as unknown as AssetContainer);
        });
      });
    };

    const yieldQueue: (() => void)[] = [];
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
        modelLoader: gatedLoader,
        storage: createMemoryStorage(),
        startInTitle: true,
        progressiveLoading: true,
        yieldFrame: () => new Promise<void>((resolve) => yieldQueue.push(resolve)),
      },
    );

    // Advance Stages 0-2 until startup reaches Stage 3 awaiting Tier-1 models
    for (let i = 0; i < 40; i += 1) {
      yieldQueue.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    }

    // Resolve Tier-1 models one by one and record rendered detail strings
    const targetDetailEl =
      detailEl ?? rawContainer.findOne((el) => el.dataset["loadingField"] === "detail");
    expect(targetDetailEl).not.toBeNull();
    let safety = 0;
    while (pendingModels.size > 0 && safety < 80) {
      safety += 1;
      const nextEntry = pendingModels.entries().next().value;
      if (!nextEntry) {
        break;
      }
      const [id, resolveModel] = nextEntry;
      pendingModels.delete(id);
      resolveModel();
      await Promise.resolve();
      await Promise.resolve();
      if (targetDetailEl) {
        observedDetails.push(targetDetailEl.textContent);
      }
    }

    expect(observedDetails.some((text) => text.includes("Fallen Log"))).toBe(true);
    expect(observedDetails.some((text) => text.includes("Maverick HMG Turret"))).toBe(true);
    expect(observedDetails.some((text) => text.includes("NPC Leon"))).toBe(true);
    expect(observedDetails.some((text) => text.includes("fallen-log"))).toBe(false);

    handle.dispose();
  });
});
