import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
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
import { GAME_ID } from "./config.ts";
import { formatNightClock } from "./hud.ts";
import { mountNightOfTheShape } from "./index.ts";
import { StalkerSimulation } from "./simulation.ts";
import { computeFpSlashPose, TownWorldRenderer } from "./worldRenderer.ts";

function createFakeContainer(): HTMLElement {
  const children: unknown[] = [];
  const fakeEl = (): Record<string, unknown> => ({
    dataset: {},
    style: { width: "", height: "", display: "", touchAction: "", outline: "", cursor: "" },
    width: 0,
    height: 0,
    tabIndex: 0,
    getContext: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
    remove: () => {},
  });

  return {
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: "default" },
    ownerDocument: {
      createElement: fakeEl,
    },
    appendChild: (node: unknown) => {
      children.push(node);
      return node;
    },
  } as unknown as HTMLElement;
}

describe("mountNightOfTheShape", () => {
  it("mounts cleanly with NullEngine, runs debug actions, and disposes without leaks", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const rumble = vi.fn();
    const setMouseRightAsTriggerLeft = vi.fn();
    const uiSounds = {
      playMove: vi.fn(),
      playConfirm: vi.fn(),
      playBack: vi.fn(),
    };

    let nextJustPressed: Partial<Record<InputAction, boolean>> = {};
    const mockInput: InputReader = {
      getSnapshot: (): InputSnapshot => ({
        held: createEmptyActionMap(),
        justPressed: { ...createEmptyActionMap(), ...nextJustPressed },
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      }),
      isHeld: () => false,
      justPressed: (action) => Boolean(nextJustPressed[action]),
      rumble,
      setMouseRightAsTriggerLeft,
    };

    const handle = mountNightOfTheShape(
      createFakeContainer(),
      {
        input: mockInput,
        pollInput: () => mockInput.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
        uiSounds,
      },
      {
        engineFactory: () => new NullEngine(),
        startInMenu: true,
      },
    );

    expect(setMouseRightAsTriggerLeft).toHaveBeenCalledWith(false);
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["mode"]).toBe("menu");

    // Title menu navigation & selection triggers UI move and confirm sounds
    nextJustPressed = { down: true };
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(1);
    nextJustPressed = { up: true };
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(2);
    nextJustPressed = {};

    // Open Character Select, switch preview to Jason, confirm & toggle back
    expect(debug.getState()?.["selectedCharacter"]).toBe("the-shape");
    debug.getActive()?.actions?.["openCharacterSelect"]?.();
    expect(debug.getState()?.["mode"]).toBe("character-select");
    debug.getActive()?.actions?.["setCharacterPreview"]?.("jason", false);
    expect(debug.getState()?.["previewCharacter"]).toBe("jason");
    for (let i = 0; i < 6; i += 1) {
      debug.invoke("stepFrame");
    }
    nextJustPressed = { confirm: true };
    debug.invoke("stepFrame");
    nextJustPressed = {};
    expect(debug.getState()?.["mode"]).toBe("menu");
    expect(debug.getState()?.["selectedCharacter"]).toBe("jason");
    debug.invoke("toggleCharacter");
    expect(debug.getState()?.["selectedCharacter"]).toBe("ghost");
    debug.invoke("toggleCharacter");
    expect(debug.getState()?.["selectedCharacter"]).toBe("the-shape");
    debug.getActive()?.actions?.["selectCharacter"]?.("ghost");
    expect(debug.getState()?.["selectedCharacter"]).toBe("ghost");
    debug.getActive()?.actions?.["selectCharacter"]?.("jason");
    expect(debug.getState()?.["selectedCharacter"]).toBe("jason");
    debug.getActive()?.actions?.["selectCharacter"]?.("the-shape");
    expect(debug.getState()?.["selectedCharacter"]).toBe("the-shape");

    // Start hunt via debug action, step frames, toggle camera, stalk & slash target
    debug.getActive()?.actions?.["startHunt"]?.();
    debug.invoke("stepFrame");
    expect(uiSounds.playConfirm).toHaveBeenCalled();
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["remaining"]).toBe(12);
    expect(debug.getState()?.["nightId"]).toBe(1);

    // Pause menu navigation emits move & back sounds
    nextJustPressed = { pause: true };
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    expect(uiSounds.playBack).toHaveBeenCalledTimes(1);
    nextJustPressed = { down: true };
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(4);
    nextJustPressed = { pause: true };
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(false);
    nextJustPressed = {};

    expect(debug.getState()?.["cameraMode"]).toBe("first-person");
    debug.getActive()?.actions?.["setCameraMode"]?.("third-person");
    expect(debug.getState()?.["cameraMode"]).toBe("third-person");
    debug.getActive()?.actions?.["setCameraMode"]?.("first-person");
    debug.getActive()?.actions?.["setSlashProgress"]?.(0.38);
    debug.getActive()?.actions?.["setSlashProgress"]?.(0);
    debug.getActive()?.actions?.["setKillCam"]?.("rib-lift", 0.52, 0);
    expect(debug.getState()?.["killCamActive"]).toBe(true);
    expect(debug.getState()?.["killCamVariant"]).toBe("rib-lift");
    debug.getActive()?.actions?.["setKillCam"]?.(null);
    expect(debug.getState()?.["killCamActive"]).toBe(false);

    // Opening the debug panel automatically freezes simulation, and kill cam preview buttons play live
    debug.getActive()?.onPanelOpenChange?.(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    debug.invoke("playKillCamHeadTilt");
    expect(debug.getState()?.["killCamActive"]).toBe(true);
    expect(debug.getState()?.["killCamVariant"]).toBe("head-tilt-slash");
    debug.invoke("playKillCamBackLunge");
    expect(debug.getState()?.["killCamVariant"]).toBe("back-lunge");
    debug.invoke("playKillCamSedanSlam");
    expect(debug.getState()?.["killCamVariant"]).toBe("sedan-slam");
    debug.invoke("playKillCamWallPin");
    expect(debug.getState()?.["killCamVariant"]).toBe("wall-pin");
    debug.invoke("playKillCamRibLift");
    expect(debug.getState()?.["killCamVariant"]).toBe("rib-lift");
    debug.invoke("killCamProgress", 0.5);
    expect(debug.getState()?.["killCamActive"]).toBe(true);
    debug.invoke("evilTier", 3);
    expect(debug.getState()?.["evilTier"]).toBe(3);
    debug.invoke("evilTier", 1);
    expect(debug.getState()?.["evilTier"]).toBe(1);
    debug.invoke("nightId", 3);
    expect(debug.getState()?.["nightId"]).toBe(3);
    debug.invoke("nightId", 1);
    expect(debug.getState()?.["nightId"]).toBe(1);
    debug.invoke("sabotageNwFuse");
    expect(debug.getState()?.["fuseBoxesSabotaged"]).toBe(1);
    debug.invoke("teleportInsideHouse");
    expect(debug.getState()?.["isIndoors"]).toBe(true);
    debug.getActive()?.actions?.["setKillCam"]?.(null);
    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(false);

    debug.getActive()?.actions?.["setStalking"]?.(true);
    expect(debug.getState()?.["isStalking"]).toBe(true);

    debug.getActive()?.actions?.["positionNearTarget"]?.(0, 1.3);
    expect(debug.getState()?.["contextualPrompt"]).toBeTruthy();
    debug.getActive()?.actions?.["triggerSlash"]?.();
    for (let i = 0; i < 10; i += 1) {
      debug.invoke("stepFrame");
    }
    expect(Number(debug.getState()?.["eliminated"])).toBeGreaterThanOrEqual(1);
    expect(rumble).toHaveBeenCalled();

    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    debug.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
    debug.getActive()?.actions?.["setInputMode"]?.(null);

    // Trigger victory state
    debug.getActive()?.actions?.["triggerVictory"]?.();
    expect(debug.getState()?.["mode"]).toBe("victory");
    expect(debug.getState()?.["remaining"]).toBe(0);
    expect(Number(debug.getState()?.["lastScore"])).toBeGreaterThan(0);
    expect(debug.getState()?.["lastRank"]).toBeTruthy();

    // Return to launcher via menu cancel
    debug.getActive()?.actions?.["openMainMenu"]?.();
    nextJustPressed = { cancel: true };
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledOnce();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(true);
  });

  it("formats night clock cleanly", () => {
    expect(formatNightClock(0)).toBe("00:00");
    expect(formatNightClock(65.9)).toBe("01:05");
    expect(formatNightClock(-4)).toBe("00:00");
  });

  it("sweeps first-person knife smoothly from upper-right wind-up to lower-left cleave and back to rest", () => {
    const rest = computeFpSlashPose(0);
    const windUp = computeFpSlashPose(0.18);
    const midSlash = computeFpSlashPose(0.38);
    const endSlash = computeFpSlashPose(0.58);
    const recovered = computeFpSlashPose(1);

    // Wind-up pulls right & up
    expect(windUp.x).toBeGreaterThan(rest.x);
    expect(windUp.y).toBeGreaterThan(rest.y);
    // Cleave sweeps diagonally across screen to lower-left while thrusting forward
    expect(midSlash.z).toBeGreaterThan(windUp.z);
    expect(endSlash.x).toBeLessThan(0);
    expect(endSlash.y).toBeLessThan(windUp.y);
    // Recovery returns cleanly to rest pose
    expect(recovered.x).toBeCloseTo(rest.x, 5);
    expect(recovered.y).toBeCloseTo(rest.y, 5);
    expect(recovered.z).toBeCloseTo(rest.z, 5);
  });

  it("handles InstancedMesh interior lamp blackouts, lazy killer rigs, fallback disposal, showcase lighting, corpse pose, and ThinInstance batching", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new StalkerSimulation(false);

    const lampInstancesByPrefix = new Map<string, Mesh[]>();
    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const url = typeof source === "string" ? source : "";
      const isOpenHouse = url.includes("suburban-house-open");
      const mat = new StandardMaterial(`mock-glb-mat-${url}`, targetScene);
      const protoMesh = new Mesh(isOpenHouse ? "OpenHouseLamp_Mesh" : "Model_Mesh", targetScene);
      protoMesh.material = mat;
      protoMesh.setEnabled(false);

      const container = {
        materials: [mat],
        meshes: [protoMesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const root = new TransformNode(nameFn("Root"), targetScene);
          const instMesh = protoMesh.createInstance(
            nameFn(isOpenHouse ? "OpenHouseLamp_0" : "Body_0"),
          );
          instMesh.parent = root;
          if (isOpenHouse) {
            const list = lampInstancesByPrefix.get(root.name) ?? [];
            list.push(instMesh as unknown as Mesh);
            lampInstancesByPrefix.set(root.name, list);
          }
          return {
            rootNodes: [root],
            animationGroups: [],
            dispose: () => {
              instMesh.dispose();
              root.dispose();
            },
          };
        },
        dispose: () => {
          protoMesh.dispose();
          mat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const renderer = new TownWorldRenderer(scene, sim, { modelLoader: mockLoader });
    await vi.waitFor(() => {
      expect(renderer.areModelsReady()).toBe(true);
    });

    // #14: Pointer move picking disabled, static boxes batched via ThinInstance, flashlight cones instanced
    expect(scene.skipPointerMovePicking).toBe(true);
    const getThinCount = (name: string): number | undefined => {
      const m = scene.getMeshByName(name);
      return m instanceof Mesh ? m.thinInstanceCount : undefined;
    };
    expect(getThinCount("sidewalks")).toBe(8);
    expect(getThinCount("curbs-and-border")).toBe(9);
    expect(getThinCount("perimeter-walls")).toBe(4);
    expect(getThinCount("roads-asphalt")).toBe(2);
    expect(scene.getMeshByName("flashlight-cone-proto")).not.toBeNull();

    // #6: Static environment materials are frozen, animated materials remain unfrozen
    expect(scene.getMaterialByName("town-lawn-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("sidewalk-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("red-stain-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("harvest-moon-mat")?.isFrozen).toBe(false);

    // #11: All fallback meshes & fallback materials are disposed once compiled models attach
    expect(scene.getMeshByName("fp-knife-fallback")).toBeNull();
    expect(scene.getMeshByName("player-shape-fallback")).toBeNull();
    expect(scene.getMeshByName("player-jason-fallback")).toBeNull();
    expect(scene.getMaterialByName("town-fallback-mat")).toBeNull();

    // #6: Inactive slasher rigs (jason, ghost) are lazily instantiated only when needed
    expect(scene.getTransformNodeByName("player-the-shape_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("player-jason_root")).toBeNull();
    sim.openCharacterSelect();
    renderer.update(0);
    expect(scene.getTransformNodeByName("player-jason_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("player-ghost_root")).not.toBeNull();

    // #1: InstancedMesh OpenHouseLamp children turn invisible when house-nw-1 fuse box is sabotaged
    sim.mode = "playing";
    const nwLampRoot = Array.from(lampInstancesByPrefix.keys()).find((k) =>
      k.startsWith("house-nw-1"),
    );
    expect(nwLampRoot).toBeDefined();
    const nwLamps = nwLampRoot ? (lampInstancesByPrefix.get(nwLampRoot) ?? []) : [];
    expect(nwLamps.length).toBeGreaterThan(0);
    expect(nwLamps[0]?.isVisible).toBe(true);
    sim.sabotageFuseBoxById("fuse-nw-1");
    renderer.update(0);
    expect(nwLamps[0]?.isVisible).toBe(false);

    // #7: Returning to Main Menu from northern Hollowbrook snaps pooled streetlamps back to (0, -20.5) showcase
    sim.playerX = 0;
    sim.playerZ = 32;
    renderer.update(0);
    sim.openMainMenu();
    renderer.update(0);
    const closestMenuLampZ = Math.min(
      ...scene.lights
        .filter((l) => l.name.startsWith("streetlamp-pool-"))
        .map((l) => (l as unknown as { position: { z: number } }).position.z),
    );
    expect(closestMenuLampZ).toBeLessThan(-15);

    // #10: Sedan-slam corpse preserves supine rotation.x and hood elevation y > 1.0 after kill cam finishes
    sim.mode = "playing";
    sim.startDebugKillCam("sedan-slam", 0, 0, true);
    const victim = sim.townspeople[0];
    expect(victim).toBeDefined();
    for (let i = 0; i < 180; i += 1) {
      sim.update(1 / 60, {
        held: createEmptyActionMap(),
        justPressed: createEmptyActionMap(),
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      });
      if (!sim.activeKillCam) break;
    }
    expect(sim.activeKillCam).toBeNull();
    renderer.update(0);
    const victimRoot = victim ? scene.getTransformNodeByName(`town-${victim.id}-root`) : null;
    expect(victimRoot).not.toBeNull();
    expect(victimRoot?.rotation.x).toBeLessThan(-1.3);
    expect(victimRoot?.position.y).toBeGreaterThan(1.0);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("clears slashLockUntilRelease and allows LMB slashing when requestPointerLock rejects", async () => {
    const debug = new DebugRegistry();
    const listeners = new Map<string, ((ev: unknown) => void)[]>();
    const requestPointerLock = vi.fn(() => Promise.reject(new Error("Pointer lock denied")));

    const fakeCanvas = {
      dataset: {},
      style: { width: "", height: "", display: "", touchAction: "", outline: "", cursor: "" },
      width: 0,
      height: 0,
      tabIndex: 0,
      getContext: () => null,
      requestPointerLock,
      addEventListener: (event: string, fn: (ev: unknown) => void) => {
        const list = listeners.get(event) ?? [];
        list.push(fn);
        listeners.set(event, list);
      },
      removeEventListener: (event: string, fn: (ev: unknown) => void) => {
        const list = listeners.get(event);
        if (list) {
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        }
      },
      remove: () => {},
    };
    const fakeContainer = {
      clientWidth: 1280,
      clientHeight: 720,
      style: { cursor: "default" },
      ownerDocument: {
        createElement: (tag: string) =>
          tag === "canvas"
            ? fakeCanvas
            : {
                dataset: {},
                style: {},
                remove: () => {},
              },
      },
      appendChild: (node: unknown) => node,
    } as unknown as HTMLElement;

    let nextJustPressed: Partial<Record<InputAction, boolean>> = {};
    let nextHeld: Partial<Record<InputAction, boolean>> = {};
    const mockInput: InputReader = {
      getSnapshot: (): InputSnapshot => ({
        held: { ...createEmptyActionMap(), ...nextHeld },
        justPressed: { ...createEmptyActionMap(), ...nextJustPressed },
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      }),
      isHeld: (a) => Boolean(nextHeld[a]),
      justPressed: (a) => Boolean(nextJustPressed[a]),
    };

    const handle = mountNightOfTheShape(
      fakeContainer,
      {
        input: mockInput,
        pollInput: () => mockInput.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        startInMenu: false,
      },
    );

    // Clear initial actionGuardFrames
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");

    // Simulate document global for pointerLockElement check in Node environment
    const prevDocument = globalThis.document;
    const docListeners = new Map<string, (() => void)[]>();
    (globalThis as unknown as { document: unknown }).document = {
      pointerLockElement: null,
      addEventListener: (ev: string, fn: () => void) => {
        const list = docListeners.get(ev) ?? [];
        list.push(fn);
        docListeners.set(ev, list);
      },
      removeEventListener: () => {},
    };

    try {
      // First click attempts pointer lock which rejects asynchronously -> clears lockout!
      for (const fn of listeners.get("mousedown") ?? []) fn({ button: 0 });
      for (const fn of listeners.get("click") ?? []) fn({});
      expect(requestPointerLock).toHaveBeenCalledTimes(1);
      await Promise.resolve();
      await Promise.resolve();

      // Next LMB mousedown + triggerRight must NOT be blocked by slashLockUntilRelease
      for (const fn of listeners.get("mousedown") ?? []) fn({ button: 0 });
      nextHeld = { triggerRight: true };
      nextJustPressed = { triggerRight: true };
      debug.invoke("stepFrame");
      expect(debug.getState()?.["totalSlashes"]).toBe(1);
    } finally {
      (globalThis as unknown as { document: unknown }).document = prevDocument;
      handle.dispose();
    }
  });
});
