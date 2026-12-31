import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import type { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type FakeDomHarness,
  type FakeElement,
  installFakeDom,
} from "../../../tests/helpers/fakeDom.ts";
import { createControllableInput } from "../../../tests/helpers/fakeInput.ts";
import { createMemoryStorage } from "../../../tests/helpers/memoryStorage.ts";
import { DebugRegistry } from "../../shared/debug.ts";
import { CHARGER_PAD_POS, GAME_ID, MAX_ACTIVE_LAMP_LIGHTS } from "./config.ts";
import { mountImDigginYourHole } from "./index.ts";
import { DigSimulation } from "./simulation.ts";
import { WorldRenderer } from "./worldRenderer.ts";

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

function findNodesByDataset(root: FakeElement, key: string): FakeElement[] {
  return root.findAll((element) => key in element.dataset);
}

describe("I'm Diggin' Your Hole Babylon.js Integration (Headless NullEngine)", () => {
  let dom: FakeDomHarness;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    dom.restore();
  });

  it("mounts cleanly, renders frames, drives HUD + debug actions, and disposes with zero leaks", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const uiSounds = { playMove: vi.fn(), playConfirm: vi.fn(), playBack: vi.fn() };
    const input = createControllableInput();

    const storage = createMemoryStorage();

    const handle = mountImDigginYourHole(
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
        seed: 8112026,
        storage,
      },
    );

    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(input.setMouseRightAsTriggerLeft).toHaveBeenCalledWith(false);
    expect(debug.getState()?.["runtime"]).toBe("babylon");
    expect(debug.getState()?.["mode"]).toBe("menu");
    expect(debug.getState()?.["hasSavedGame"]).toBe(false);
    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();

    // Hovering a different Main Menu button triggers uiSounds.playMove (just like Riff & Reload)
    const menuBtns = findNodesByDataset(dom.rawContainer, "menuOption");
    const launcherHoverBtn = menuBtns.find((b) => b.dataset["menuOption"] === "launcher");
    const moveCallsBefore = uiSounds.playMove.mock.calls.length;
    launcherHoverBtn?.dispatch("mouseenter");
    debug.invoke("stepFrame");
    expect(uiSounds.playMove.mock.calls.length).toBe(moveCallsBefore + 1);
    // Hovering the same already-selected button does not double-play
    launcherHoverBtn?.dispatch("mouseenter");
    debug.invoke("stepFrame");
    expect(uiSounds.playMove.mock.calls.length).toBe(moveCallsBefore + 1);

    // Start New Game via rendered Main Menu button
    const startBtn = menuBtns.find((b) => b.dataset["menuOption"] === "new");
    startBtn?.dispatch("click");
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
    const shopBtns = findNodesByDataset(dom.rawContainer, "shopItem");
    expect(shopBtns.length).toBeGreaterThanOrEqual(6);
    const dynBtn = shopBtns.find((b) => b.dataset["shopItem"] === "dynamite");
    dynBtn?.dispatch("click");
    expect(debug.getState()?.["dynamite"]).toBe(2);

    // Switch to Victory overlay and verify HUD stats + buttons
    actions?.["triggerVictory"]?.();
    expect(debug.getState()?.["mode"]).toBe("victory");
    const vicBtns = findNodesByDataset(dom.rawContainer, "victoryOption");
    expect(vicBtns.length).toBe(3);
    vicBtns[0]?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Dig with triggerRight -> emits dig event + rumble
    actions?.["setPose"]?.(0, 0, 0, 0, -1.35);
    input.setHeld({ triggerRight: true });
    for (let i = 0; i < 4; i += 1) {
      debug.invoke("stepFrame");
    }
    expect(input.rumble).toHaveBeenCalled();

    // Holding B (cancel) displays the center Surface Winch Rescue progress bar and hides on release
    const winchNodes = findNodesByDataset(dom.rawContainer, "winchProgress");
    expect(winchNodes.length).toBe(1);
    input.setHeld({});
    debug.invoke("stepFrame");
    input.setHeld({ cancel: true });
    for (let i = 0; i < 15; i += 1) {
      debug.invoke("stepFrame");
    }
    expect(winchNodes[0]?.style["display"]).toBe("block");
    input.setHeld({});
    debug.invoke("stepFrame");
    expect(winchNodes[0]?.style["display"]).toBe("none");

    // Pause -> Save Game -> Return to Main Menu -> Load Saved Game -> Main Menu -> Return to Launcher
    input.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    const pauseBtns = findNodesByDataset(dom.rawContainer, "pauseOption");
    expect(findNodesByDataset(dom.rawContainer, "pauseGuide").length).toBe(1);
    const saveBtn = pauseBtns.find((b) => b.dataset["pauseOption"] === "save");
    const pauseMoveBefore = uiSounds.playMove.mock.calls.length;
    saveBtn?.dispatch("mouseenter");
    input.setJustPressed({});
    debug.invoke("stepFrame");
    expect(uiSounds.playMove.mock.calls.length).toBe(pauseMoveBefore + 1);

    saveBtn?.dispatch("click");
    expect(debug.getState()?.["hasSavedGame"]).toBe(true);
    // In-place modal reconciliation updates Save Game without replacing button DOM nodes
    input.setJustPressed({});
    debug.invoke("stepFrame");
    const pauseBtnsAfterSave = findNodesByDataset(dom.rawContainer, "pauseOption");
    expect(pauseBtnsAfterSave.find((b) => b.dataset["pauseOption"] === "save")).toBe(saveBtn);

    const mainMenuBtn = pauseBtns.find((b) => b.dataset["pauseOption"] === "menu");
    mainMenuBtn?.dispatch("click");
    input.setJustPressed({});
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("menu");

    const loadedMenuBtns = findNodesByDataset(dom.rawContainer, "menuOption");
    const loadBtn = loadedMenuBtns.find((b) => b.dataset["menuOption"] === "load");
    expect(loadBtn).toBeDefined();
    const launcherBtn = loadedMenuBtns.find((b) => b.dataset["menuOption"] === "launcher");
    launcherBtn?.dispatch("click");
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Refill battery, freezeSim toggle & resetRun control
    debug.invoke("refillBattery");
    debug.invoke("freezeSim", true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    debug.invoke("resetRun");
    expect(debug.getState()?.["cash"]).toBe(0);

    // Clean disposal (verifies HUD root & styleEl removal, no backdrop-filter on .dig-panel, and right-click input restore)
    const styleEl = dom.rawContainer.children.find((c) => c.tagName === "STYLE");
    const hudRootEl = dom.rawContainer.children.find((c) => c.dataset["hud"] === GAME_ID);
    expect(styleEl).toBeDefined();
    expect(styleEl?.textContent).toContain(".dig-panel");
    expect(styleEl?.textContent).not.toContain("backdrop-filter");
    expect(hudRootEl).toBeDefined();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(input.setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(true);
    expect(styleEl?.parentNode).toBeNull();
    expect(hudRootEl?.parentNode).toBeNull();
  });

  it("suppresses dig swing on pointer-lock click and pauses cleanly on pointerlockchange exit", () => {
    const debug = new DebugRegistry();
    const input = createControllableInput();

    const handle = mountImDigginYourHole(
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
        seed: 8112026,
        storage: null,
      },
    );

    const canvasNode = dom.rawContainer.children.find((c) => c.tagName === "CANVAS");
    expect(canvasNode).toBeDefined();
    canvasNode?.requestPointerLock.mockImplementation(() => {
      dom.doc.pointerLockElement = canvasNode;
    });

    // Start new game and position looking straight down inside the dig zone
    const actions = debug.getActive()?.actions;
    actions?.["startNewGame"]?.();
    actions?.["setPose"]?.(0, 0, 0, 0, -1.35);
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");

    // Clicking canvas while unlocked requests pointer lock and suppresses digging on that click
    canvasNode?.dispatch("mousedown", { button: 0 });
    canvasNode?.dispatch("click");
    expect(canvasNode?.requestPointerLock).toHaveBeenCalledTimes(1);

    const dirtBefore = Number(debug.getState()?.["totalDirtDug"] ?? 0);
    input.setHeld({ triggerRight: true });
    // digLockUntilRelease holds across >2 frames while triggerRight remains held
    for (let i = 0; i < 5; i += 1) {
      debug.invoke("stepFrame");
    }
    expect(Number(debug.getState()?.["totalDirtDug"] ?? 0)).toBe(dirtBefore);

    // Releasing triggerRight clears the latch so the next press digs normally
    input.setHeld({});
    debug.invoke("stepFrame");
    input.setHeld({ triggerRight: true });
    debug.invoke("stepFrame");
    expect(Number(debug.getState()?.["totalDirtDug"] ?? 0)).toBeGreaterThan(dirtBefore);
    input.setHeld({});

    // Simulate pointerlockchange acquiring lock -> then losing lock unexpectedly -> pauses game
    dom.doc.pointerLockElement = canvasNode;
    dom.doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["mode"]).toBe("playing");

    dom.doc.pointerLockElement = null;
    dom.doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["mode"]).toBe("paused");

    handle.dispose();
    expect(dom.doc.listeners.get("pointerlockchange")?.length ?? 0).toBe(0);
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
    const debug = new DebugRegistry();
    const input = createControllableInput();

    const handle = mountImDigginYourHole(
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
        seed: 8112026,
        storage: null,
      },
    );

    const canvasNode = dom.rawContainer.children.find((c) => c.tagName === "CANVAS");
    expect(canvasNode).toBeDefined();
    canvasNode?.requestPointerLock.mockImplementation(() => Promise.reject(new Error("cooldown")));

    const actions = debug.getActive()?.actions;
    actions?.["startNewGame"]?.();
    actions?.["setPose"]?.(0, 0, 0, 0, -1.35);
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");

    // First click hits rejected requestPointerLock -> clears digLockUntilRelease & bypasses future latches
    canvasNode?.dispatch("mousedown", { button: 0 });
    canvasNode?.dispatch("click");
    await Promise.resolve();
    await Promise.resolve();

    const dirtBefore = Number(debug.getState()?.["totalDirtDug"] ?? 0);
    // Subsequent left-click mousedown + hold digs immediately despite unlocked pointer
    canvasNode?.dispatch("mousedown", { button: 0 });
    input.setHeld({ triggerRight: true });
    debug.invoke("stepFrame");
    expect(Number(debug.getState()?.["totalDirtDug"] ?? 0)).toBeGreaterThan(dirtBefore);
    input.setHeld({});

    // Mouse look movementX/Y spikes are clamped to +/-120px
    const yawBefore = Number(debug.getState()?.["yaw"] ?? 0);
    dom.doc.dispatch("mousemove", { buttons: 2, movementX: 5000, movementY: 0 });
    const yawAfter = Number(debug.getState()?.["yaw"] ?? 0);
    expect(yawAfter - yawBefore).toBeCloseTo(120 * 0.0026, 2);

    // On Solar Charger Pad at 100% battery, HUD battery label omits " · CHARGING"
    actions?.["setPose"]?.(CHARGER_PAD_POS.x, 0, CHARGER_PAD_POS.z, 0, 0);
    debug.invoke("refillBattery");
    debug.invoke("stepFrame");
    const allTexts = dom.rawContainer.findAll(() => true).map((element) => element.ownText);
    expect(allTexts).toContain("100%");
    expect(allTexts.some((t) => t.includes("100% · CHARGING"))).toBe(false);

    handle.dispose();
    expect(dom.doc.listeners.get("pointerlockerror")?.length ?? 0).toBe(0);
    expect(dom.doc.listeners.get("pointerlockchange")?.length ?? 0).toBe(0);
  });

  it("supports staged progressive loading across chunked terrain meshing, Wave-1 GLB streaming, layerMask restoration, and post-load input guard", async () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const input = createControllableInput();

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

    const loadingOverlays = findNodesByDataset(dom.rawContainer, "overlay").filter(
      (n) => n.dataset["overlay"] === "loading",
    );
    expect(loadingOverlays).toHaveLength(1);
    expect(loadingOverlays[0]?.style["display"]).toBe("flex");

    // Switching to gamepad while loading updates cancel hint to Xbox B glyph
    input.setGamepadConnected(true);
    input.setLastBinding("gamepad");
    debug.invoke("stepFrame");
    const xboxGlyphs = findNodesByDataset(dom.rawContainer, "xboxGlyph");
    expect(xboxGlyphs.some((n) => n.dataset["xboxGlyph"] === "B")).toBe(true);
    input.setGamepadConnected(false);
    input.setLastBinding("keyboard-mouse");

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
    input.setJustPressed({ confirm: true });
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
    expect(loadingOverlays[0]?.parentNode).toBeNull();
    expect(debug.getActive()).toBeNull();
  });

  it("allows cancel/pause return-to-launcher while loading, cancels frameYielder & Wave-1 queue immediately, and disposes cleanly", async () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const input = createControllableInput();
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
    input.setGamepadConnected(true);
    debug.invoke("stepFrame");
    expect(findNodesByDataset(dom.rawContainer, "xboxGlyph")).toHaveLength(0);
    input.setLastBinding("gamepad");
    debug.invoke("stepFrame");
    expect(
      findNodesByDataset(dom.rawContainer, "xboxGlyph").some((n) => n.dataset["xboxGlyph"] === "B"),
    ).toBe(true);
    input.setGamepadConnected(false);

    // Advance Frame 0 so Wave-1 concurrent queue (concurrency = 6 of 10 models) starts in parallel
    yieldResolvers.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(modelLoader).toHaveBeenCalledTimes(6);
    const progressBeforeCancel = Number(debug.getState()?.["loadingProgress"] ?? 0);

    // Pressing pause while debug panel is open does NOT trigger returnToLauncher
    debug.getActive()?.onPanelOpenChange?.(true);
    input.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledTimes(0);
    debug.getActive()?.onPanelOpenChange?.(false);

    // Pressing cancel while loading triggers returnToLauncher once and immediately cancels frameYielder & Wave-1 queue
    input.setJustPressed({ cancel: true });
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
    const loadingOverlay = findNodesByDataset(dom.rawContainer, "overlay").find(
      (n) => n.dataset["overlay"] === "loading",
    );
    expect(loadingOverlay).toBeDefined();

    handle.dispose();
    expect(camera?.layerMask).toBe(0x0fffffff);
    expect(loadingOverlay?.parentNode).toBeNull();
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
    const debug = new DebugRegistry();
    const input = createControllableInput();
    let warmupEngine: NullEngine | null = null;
    let renderCalls = 0;

    const handle = mountImDigginYourHole(
      dom.container,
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
    const catchDebug = new DebugRegistry();
    const catchInput = createControllableInput();
    const catchRef: { engine: NullEngine | null; scene: Scene | null } = {
      engine: null,
      scene: null,
    };

    const catchHandle = mountImDigginYourHole(
      dom.container,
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
