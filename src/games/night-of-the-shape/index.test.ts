import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeDomHarness, installFakeDom } from "../../../tests/helpers/fakeDom.ts";
import { createControllableInput } from "../../../tests/helpers/fakeInput.ts";
import { DebugRegistry } from "../../shared/debug.ts";
import { createEmptyActionMap } from "../../shared/input.ts";
import { GAME_ID } from "./config.ts";
import { formatNightClock } from "./hud.ts";
import { mountNightOfTheShape } from "./index.ts";
import { StalkerSimulation } from "./simulation.ts";
import { computeFpSlashPose, TownWorldRenderer } from "./worldRenderer.ts";

describe("mountNightOfTheShape", () => {
  let dom: FakeDomHarness;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    dom.restore();
  });

  it("mounts cleanly with NullEngine, runs debug actions, and disposes without leaks", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const uiSounds = {
      playMove: vi.fn(),
      playConfirm: vi.fn(),
      playBack: vi.fn(),
    };

    const input = createControllableInput();

    const handle = mountNightOfTheShape(
      dom.container,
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
        startInMenu: true,
      },
    );

    expect(input.setMouseRightAsTriggerLeft).toHaveBeenCalledWith(false);
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["mode"]).toBe("menu");
    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(debug.getState()?.["totalModels"]).toBe(19);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();

    // Title menu navigation & selection triggers UI move and confirm sounds
    input.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(1);
    input.setJustPressed({ up: true });
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(2);
    input.setJustPressed({});

    // Open Character Select, switch preview to Jason, confirm & toggle back
    expect(debug.getState()?.["selectedCharacter"]).toBe("the-shape");
    debug.getActive()?.actions?.["openCharacterSelect"]?.();
    expect(debug.getState()?.["mode"]).toBe("character-select");
    debug.getActive()?.actions?.["setCharacterPreview"]?.("jason", false);
    expect(debug.getState()?.["previewCharacter"]).toBe("jason");
    for (let i = 0; i < 6; i += 1) {
      debug.invoke("stepFrame");
    }
    input.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    input.setJustPressed({});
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
    input.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    expect(uiSounds.playBack).toHaveBeenCalledTimes(1);
    input.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(4);
    input.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(false);
    input.setJustPressed({});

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
    expect(input.rumble).toHaveBeenCalled();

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
    input.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledOnce();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(input.setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(true);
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
    const crosswalkMat = scene.getMaterialByName("crosswalk-mat");
    expect(crosswalkMat).toBeInstanceOf(StandardMaterial);
    expect(crosswalkMat?.isFrozen).toBe(true);
    expect((crosswalkMat as StandardMaterial).maxSimultaneousLights).toBe(6);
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
    const input = createControllableInput();

    const handle = mountNightOfTheShape(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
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

    const canvas = dom.rawContainer.getOne((element) => element.tagName === "CANVAS");
    canvas.requestPointerLock.mockImplementation(() =>
      Promise.reject(new Error("Pointer lock denied")),
    );

    try {
      // First click attempts pointer lock which rejects asynchronously -> clears lockout!
      canvas.dispatch("mousedown", { button: 0 });
      canvas.dispatch("click");
      expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
      await Promise.resolve();
      await Promise.resolve();

      // Next LMB mousedown + triggerRight must NOT be blocked by slashLockUntilRelease
      canvas.dispatch("mousedown", { button: 0 });
      input.setHeld({ triggerRight: true });
      input.setJustPressed({ triggerRight: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["totalSlashes"]).toBe(1);
    } finally {
      handle.dispose();
    }
  });

  it("runs progressive loading with render mute, 2-pass warmup, lazy killer rigs, and post-load input guard", async () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const url = typeof source === "string" ? source : "";
      const mat = new StandardMaterial(`prog-mat-${url}`, targetScene);
      const protoMesh = new Mesh("Prog_Mesh", targetScene);
      protoMesh.material = mat;
      protoMesh.setEnabled(false);
      return Promise.resolve({
        materials: [mat],
        meshes: [protoMesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const root = new TransformNode(nameFn("Root"), targetScene);
          const instMesh = protoMesh.createInstance(nameFn("Body_0"));
          instMesh.parent = root;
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
      } as unknown as AssetContainer);
    });

    const pendingYields: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        pendingYields.push(resolve);
      });
    const flushNextYield = async (): Promise<void> => {
      await vi.waitFor(() => {
        expect(pendingYields.length).toBeGreaterThan(0);
      });
      const next = pendingYields.shift();
      next?.();
    };

    const input = createControllableInput();

    let createdEngine: NullEngine | null = null;
    const handle = mountNightOfTheShape(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          createdEngine = new NullEngine();
          return createdEngine;
        },
        modelLoader: mockLoader,
        progressiveLoading: true,
        yieldFrame,
        startInMenu: true,
      },
    );

    // Synchronously registered and muted while loading
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(false);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();
    const loadingEl = dom.rawContainer.children.find((c) => c.dataset["overlay"] === "loading");
    expect(loadingEl).toBeDefined();
    expect(loadingEl?.style["display"]).toBe("flex");

    const activeScene = (createdEngine as NullEngine | null)?.scenes[0] ?? null;
    expect(activeScene).not.toBeNull();
    expect(activeScene?.shadowsEnabled).toBe(false);
    expect(activeScene?.activeCamera?.layerMask).toBe(0);
    // Town geometry is still deferred at Stage 0
    expect(activeScene?.getMeshByName("town-lawn")).toBeNull();

    // Toggling input mode while loading updates overlay cleanly
    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    debug.getActive()?.actions?.["setInputMode"]?.(null);

    // Stage 0 -> Stage 1 (GLBs load) -> Stage 2a (environment)
    await flushNextYield();
    await vi.waitFor(() => {
      expect(mockLoader).toHaveBeenCalledTimes(19);
      expect(activeScene?.getMeshByName("town-lawn")).not.toBeNull();
    });

    // Stage 2b (characters & compiled models)
    await flushNextYield();
    await vi.waitFor(() => {
      expect(activeScene?.getTransformNodeByName("player-the-shape_root")).not.toBeNull();
    });

    // Stage 3 (restore render mute + 2-pass wide-FOV shader warmup)
    await flushNextYield();
    await vi.waitFor(() => {
      expect(activeScene?.activeCamera?.layerMask).not.toBe(0);
      expect(activeScene?.activeCamera?.fov).toBeCloseTo(0.96, 4);
    });

    // Final reveal yield
    await flushNextYield();
    await vi.waitFor(() => {
      expect(debug.getState()?.["loading"]).toBe(false);
    });

    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(debug.getState()?.["loadedModels"]).toBe(19);
    expect(typeof debug.getState()?.["coldLoadMs"]).toBe("number");
    expect(Number(debug.getState()?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);
    expect(loadingEl?.style["display"]).toBe("none");

    // CRITICAL invariant: inactive killer rigs (jason, ghost) remain lazy & uninstantiated after warmup!
    expect(activeScene?.getTransformNodeByName("player-the-shape_root")).not.toBeNull();
    expect(activeScene?.getTransformNodeByName("player-jason_root")).toBeNull();
    expect(activeScene?.getTransformNodeByName("player-ghost_root")).toBeNull();

    // Post-load input guard blocks confirm/cancel for 2 frames after reveal
    input.setJustPressed({ confirm: true, cancel: true });
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("menu");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Frame 3 accepts input normally
    input.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("playing");
    input.setJustPressed({});

    handle.dispose();
    expect(
      dom.rawContainer.children.find((c) => c.dataset["overlay"] === "loading"),
    ).toBeUndefined();
    expect(debug.getActive()).toBeNull();
  });

  it("supports cancel/pause abort to launcher while loading and cleans up on mid-load dispose", async () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();

    const input = createControllableInput();

    const neverYield = (): Promise<void> => new Promise<void>(() => {});
    let createdEngine: NullEngine | null = null;
    const handle = mountNightOfTheShape(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          createdEngine = new NullEngine();
          return createdEngine;
        },
        progressiveLoading: true,
        yieldFrame: neverYield,
      },
    );

    expect(debug.getState()?.["loading"]).toBe(true);
    const activeScene = (createdEngine as NullEngine | null)?.scenes[0] ?? null;
    expect(activeScene?.activeCamera?.layerMask).toBe(0);

    // While debug panel is open, cancel/pause during loading must NOT exit to launcher
    debug.getActive()?.onPanelOpenChange?.(true);
    input.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Closing debug panel allows cancel/pause to return to launcher immediately
    debug.getActive()?.onPanelOpenChange?.(false);
    input.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledOnce();
    input.setJustPressed({});

    // Mid-load dispose restores camera/shadows and tears down cleanly without throwing
    handle.dispose();
    await Promise.resolve();
    expect(debug.getActive()).toBeNull();
  });

  it("cancels pending model loads immediately when aborting during Stage 1", async () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();

    const input = createControllableInput();

    const pendingYields: (() => void)[] = [];
    const pendingModels: (() => void)[] = [];
    const blockingLoader = vi.fn(
      (_source: string | ArrayBufferView, targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          pendingModels.push(() => {
            const mat = new StandardMaterial("abort-mat", targetScene);
            const mesh = new Mesh("abort-mesh", targetScene);
            mesh.material = mat;
            resolve({
              materials: [mat],
              meshes: [mesh],
              instantiateModelsToScene: () => ({
                rootNodes: [],
                animationGroups: [],
                dispose: () => {},
              }),
              dispose: () => {
                mesh.dispose();
                mat.dispose();
              },
            } as unknown as AssetContainer);
          });
        }),
    );

    const handle = mountNightOfTheShape(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        modelLoader: blockingLoader,
        progressiveLoading: true,
        yieldFrame: () =>
          new Promise<void>((resolve) => {
            pendingYields.push(resolve);
          }),
      },
    );

    // Advance past Stage 0 yield into Stage 1 concurrent model queue (concurrency: 6 of 19)
    await vi.waitFor(() => {
      expect(pendingYields.length).toBeGreaterThan(0);
    });
    pendingYields.shift()?.();
    await vi.waitFor(() => {
      expect(blockingLoader).toHaveBeenCalledTimes(6);
    });

    // Cancel during loading -> startup.abort() cancels tracked model queue immediately
    input.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    input.setJustPressed({});
    expect(returnToLauncher).toHaveBeenCalledOnce();

    // Settling the 6 in-flight fetches must NOT pull any of the remaining 13 models
    for (const release of pendingModels) {
      release();
    }
    await Promise.resolve();
    await Promise.resolve();
    expect(blockingLoader).toHaveBeenCalledTimes(6);
    expect(debug.getState()?.["modelsReady"]).toBe(false);

    handle.dispose();
  });
});
