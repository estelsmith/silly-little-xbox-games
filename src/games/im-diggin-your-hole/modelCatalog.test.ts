import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LAYER_SURFACE,
  LAYER_UNDERGROUND,
  LOOT_CATALOG,
  SHOVEL_TIERS,
  UTILITY_PIPE_SPECS,
} from "./config.ts";
import {
  DigModelCatalog,
  LOOT_ID_TO_MODEL_ID,
  PIPE_ID_TO_MODEL_ID,
  TOOL_MODEL_IDS,
  WAVE1_MODEL_IDS,
} from "./modelCatalog.ts";
import { DigSimulation } from "./simulation.ts";
import { WorldRenderer } from "./worldRenderer.ts";

function createMockGlbContainer(
  scene: Scene,
  sourceUrl: string,
  useStandardMaterial = false,
): AssetContainer {
  const container = new AssetContainer(scene);
  const root = new TransformNode("__root__", scene);
  const meshName = sourceUrl.includes("pneumatic-drill")
    ? "SpinBit"
    : sourceUrl.includes("plasma-bore")
      ? "SpinCore"
      : "Body";
  const mesh = MeshBuilder.CreateBox(meshName, { size: 0.4 }, scene);
  mesh.parent = root;
  const mat = useStandardMaterial
    ? (() => {
        const sMat = new StandardMaterial(`stdMat_${meshName}`, scene);
        sMat.diffuseColor = new Color3(0.95, 0.97, 1.0);
        sMat.emissiveColor = Color3.Black();
        return sMat;
      })()
    : (() => {
        const pMat = new PBRMaterial(`mat_${meshName}`, scene);
        pMat.usePhysicalLightFalloff = true;
        return pMat;
      })();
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

describe("DigModelCatalog & WorldRenderer 3D model integration", () => {
  let engine: NullEngine | null = null;
  let scene: Scene | null = null;

  afterEach(() => {
    scene?.dispose();
    engine?.dispose();
    scene = null;
    engine = null;
  });

  it("maps every tool tier, loot item, vault, and utility pipe to a compiled 3D model", () => {
    expect(TOOL_MODEL_IDS).toHaveLength(SHOVEL_TIERS.length);
    for (const loot of LOOT_CATALOG) {
      expect(LOOT_ID_TO_MODEL_ID[loot.id]).toBeDefined();
    }
    expect(LOOT_ID_TO_MODEL_ID["vault-811"]).toBe("loot-vault-811");
    for (const pipe of UTILITY_PIPE_SPECS) {
      expect(PIPE_ID_TO_MODEL_ID[pipe.id]).toBeDefined();
    }
  });

  it("loads only Wave 1 on startup, lazy-loads Wave 2 on demand, normalizes PBR & Standard materials, and resyncs dynamic lights", async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const activeScene = scene;

    // Create disabled dynamic lights before loading models (reproducing the P0 AssetContainer gap)
    const headlamp = new PointLight("testHeadlamp", new Vector3(0, 1, 0), activeScene);
    headlamp.setEnabled(false);
    const lampLight = new PointLight("testLampLight", new Vector3(0, -4, 0), activeScene);
    lampLight.includeOnlyWithLayerMask = LAYER_UNDERGROUND;
    lampLight.setEnabled(false);

    let surfaceReadyCalls = 0;
    let allLoadedCalls = 0;
    const loader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const url = typeof source === "string" ? source : "";
      // Test StandardMaterial path on fluffy-cloud and PBRMaterial path on others
      return Promise.resolve(
        createMockGlbContainer(targetScene, url, url.includes("fluffy-cloud")),
      );
    });

    const catalog = new DigModelCatalog(activeScene, {
      loader,
      onSurfaceReady: () => {
        surfaceReadyCalls += 1;
      },
      onAllLoaded: () => {
        allLoadedCalls += 1;
      },
    });

    expect(catalog.getTotalCount()).toBe(38);
    await vi.waitFor(() => {
      expect(catalog.isSurfaceReady()).toBe(true);
    });
    // Only the 10 Wave 1 models load on Main Menu startup (not all 38!)
    expect(surfaceReadyCalls).toBe(1);
    expect(allLoadedCalls).toBe(0);
    expect(catalog.getLoadedCount()).toBe(WAVE1_MODEL_IDS.length);
    expect(loader).toHaveBeenCalledTimes(WAVE1_MODEL_IDS.length);
    expect(catalog.isLoaded("tool-rusty-shovel")).toBe(true);
    expect(catalog.isLoaded("loot-diamond")).toBe(false);

    // StandardMaterial cloud gets disableLighting = true + emissiveColor promoted from diffuseColor
    const cloudInst = catalog.instantiate("fluffy-cloud", { namePrefix: "testCloud" });
    const cloudMesh = cloudInst?.root.getChildMeshes(false)[0];
    const cloudMat = cloudMesh?.material as StandardMaterial | undefined;
    expect(cloudMat?.disableLighting).toBe(true);
    expect(cloudMat?.emissiveColor.r).toBeCloseTo(0.95, 2);

    // Instantiated tool & house before lights are enabled: neither has disabled lights yet
    const shovelInst = catalog.instantiate("tool-rusty-shovel", { namePrefix: "testShovel" });
    const houseInst = catalog.instantiate("backyard-house", { namePrefix: "testHouse" });
    const shovelMesh = shovelInst?.root.getChildMeshes(false)[0];
    const houseMesh = houseInst?.root.getChildMeshes(false)[0];
    expect(shovelMesh?.lightSources.includes(headlamp)).toBe(false);
    expect(shovelMesh?.lightSources.includes(lampLight)).toBe(false);

    // Enable dynamic underground lights & resync via DigModelCatalog
    headlamp.setEnabled(true);
    lampLight.setEnabled(true);
    catalog.resyncLights(headlamp);
    catalog.resyncLights(lampLight);

    // Underground tool InstancedMesh MUST now include both headlamp and lampLight!
    expect(shovelMesh?.lightSources.includes(headlamp)).toBe(true);
    expect(shovelMesh?.lightSources.includes(lampLight)).toBe(true);
    // Surface house source mesh has LAYER_SURFACE, so lampLight (LAYER_UNDERGROUND) MUST NOT affect it!
    expect(houseMesh?.layerMask).toBe(LAYER_SURFACE);
    expect(houseMesh?.lightSources.includes(lampLight)).toBe(false);

    // A full load() fetches the remaining Wave 2 models and respects already-enabled lights
    await catalog.load().promise;
    expect(catalog.isReady()).toBe(true);
    expect(allLoadedCalls).toBe(1);
    expect(catalog.getLoadedCount()).toBe(38);
    expect(loader).toHaveBeenCalledTimes(38);

    const lampInst = catalog.instantiate("glow-lamp", { namePrefix: "testLamp" });
    expect(lampInst).not.toBeNull();
    const lampMesh = lampInst?.root.getChildMeshes(false)[0];
    expect(lampMesh?.isPickable).toBe(false);
    const lampMat = lampMesh?.material as PBRMaterial | undefined;
    expect(lampMat?.usePhysicalLightFalloff).toBe(false);
    expect(lampMat?.unlit).toBe(false);
    // Newly loaded container auto-resyncs with active underground lights!
    expect(lampMesh?.lightSources.includes(headlamp)).toBe(true);
    expect(lampMesh?.lightSources.includes(lampLight)).toBe(true);

    shovelInst?.dispose();
    houseInst?.dispose();
    lampInst?.dispose();
    cloudInst?.dispose();
    catalog.dispose();
    expect(catalog.isLoaded("glow-lamp")).toBe(false);
  });

  it("upgrades WorldRenderer lazily without wiping debris, disposes replaced fallback prototypes, and syncs underground lights onto .glb instances", async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const activeScene = scene;

    const sim = new DigSimulation(8112026, null, false);
    sim.startNewGame();
    // Reveal a buried treasure, a utility pipe, place a wall-oriented lamp, and spawn active dynamite
    const firstLoot = sim.lootItems[0];
    if (firstLoot) {
      firstLoot.revealed = true;
    }
    const firstPipe = sim.utilityPipes[0];
    if (firstPipe) {
      firstPipe.revealed = true;
    }
    sim.placedLamps.push({
      id: "lamp-wall-1",
      pos: { x: 1.5, y: -4.0, z: 0.5 },
      normal: { x: -1, y: 0, z: 0 },
    });
    sim.activeDynamite.push({
      id: "dyn-1",
      x: 0.2,
      y: -3.0,
      z: 0.3,
      vx: 0,
      vy: 0,
      vz: 0,
      fuseRemaining: 1.0,
    });
    sim.shovelTierIdx = 2; // Pneumatic Drill with SpinBit
    sim.playerY = -4.0;
    sim.headlampOwned = true;
    sim.headlampEnabled = true;

    const renderer = new WorldRenderer(activeScene, sim, {
      modelLoader: (source, targetScene) =>
        Promise.resolve(
          createMockGlbContainer(targetScene, typeof source === "string" ? source : ""),
        ),
    });

    // Spawn in-flight debris BEFORE Wave 2 models finish loading to verify Wave 2 upgrade never wipes debrisPool!
    renderer.spawnDebrisBurst({ x: 0, y: -2, z: 0 }, { r: 0.5, g: 0.3, b: 0.2 }, 6, 1);
    renderer.update(0.05);
    const debrisMesh = activeScene.getMeshByName("debrisInstanced") as Mesh | null;
    expect(debrisMesh?.thinInstanceCount).toBeGreaterThan(0);

    await vi.waitFor(() => {
      expect(renderer.areModelsReady()).toBe(true);
    });
    // Trigger lazy loads for equipped tool, revealed entities, and depth band
    renderer.update(0.05);
    await vi.waitFor(() => {
      expect(activeScene.getTransformNodeByName("toolGlb_2_root")).not.toBeNull();
      expect(activeScene.getTransformNodeByName("lampGlb_lamp-wall-1_root")).not.toBeNull();
      expect(activeScene.getTransformNodeByName("dynGlb_dyn-1_root")).not.toBeNull();
    });
    // In-flight debris particles MUST still be alive (never wiped by Wave 2 upgrades!)
    expect(debrisMesh?.thinInstanceCount).toBeGreaterThan(0);

    // Step renderer frames to exercise spinning tools, bobbing loot, tumbling dynamite, drifting clouds
    renderer.update(0.1);
    renderer.update(0.1);

    // Verify upgraded GLB nodes exist in scene
    expect(activeScene.getTransformNodeByName("houseGlb_root")).not.toBeNull();
    expect(activeScene.getTransformNodeByName("shedGlb_root")).not.toBeNull();
    expect(activeScene.getTransformNodeByName("solarChargerGlb_root")).not.toBeNull();
    expect(activeScene.getTransformNodeByName("flamingoGlb_root")).not.toBeNull();
    expect(activeScene.getTransformNodeByName("lampGlb_lamp-wall-1_root")).not.toBeNull();
    expect(activeScene.getTransformNodeByName("dynGlb_dyn-1_root")).not.toBeNull();
    expect(activeScene.getTransformNodeByName("toolGlb_2_root")).not.toBeNull();

    // Verify P0 fix: underground tool & lamp .glb InstancedMeshes receive headlamp & glowLampLight_0!
    const headlamp = activeScene.getLightByName("headlamp");
    const lampLight0 = activeScene.getLightByName("glowLampLight_0");
    const drillMesh = activeScene.getMeshByName("toolGlb_2_SpinBit");
    const lampRoot = activeScene.getTransformNodeByName("lampGlb_lamp-wall-1_root");
    const lampChildMesh = lampRoot?.getChildMeshes(false)[0];
    expect(headlamp).not.toBeNull();
    expect(lampLight0).not.toBeNull();
    if (headlamp && lampLight0) {
      expect(drillMesh?.lightSources.includes(headlamp)).toBe(true);
      expect(drillMesh?.lightSources.includes(lampLight0)).toBe(true);
      expect(lampChildMesh?.lightSources.includes(headlamp)).toBe(true);
      expect(lampChildMesh?.lightSources.includes(lampLight0)).toBe(true);
    }

    // Verify wall-mounted lamp seated flush using its surface normal (-1, 0, 0)
    expect(lampRoot?.position.x).toBeCloseTo(1.65, 2);
    expect(lampRoot?.rotationQuaternion).not.toBeNull();

    // Verify SpinBit rotated on Z axis
    expect(drillMesh?.rotation.z).toBeGreaterThan(0);

    // Verify fence upgraded to a single ThinInstance mesh and replaced fallback materials/prototypes were disposed
    const fenceThinMesh = activeScene.getMeshByName("fenceGlbTemplate_Body") as Mesh | null;
    expect(fenceThinMesh?.thinInstanceCount).toBeGreaterThan(40);
    expect(fenceThinMesh?.layerMask).toBe(LAYER_SURFACE);
    expect(activeScene.getMaterialByName("houseWallMat")).toBeNull();
    expect(activeScene.getMaterialByName("toolWoodMat")).toBeNull();
    expect(activeScene.getMaterialByName("cloudMat")).toBeNull();
    expect(activeScene.getMeshByName("placedLampsInstanced")).toBeNull();
    expect(activeScene.getMaterialByName("lampBulbMatShared")).toBeNull();
    expect(activeScene.getMeshByName("dynamiteProto")).toBeNull();
    expect(activeScene.getMaterialByName("dynamiteMatShared")).toBeNull();

    // Bedrock depth and every shovel tier request all remaining Wave 2 models -> all loot prototypes
    // & fallback materials disposed cleanly
    sim.playerY = -28;
    for (let tier = 0; tier < SHOVEL_TIERS.length; tier += 1) {
      sim.shovelTierIdx = tier;
      renderer.update(0.016);
    }
    await vi.waitFor(() => {
      expect(renderer.getLoadedModelCount()).toBe(38);
    });
    expect(activeScene.getMeshByName("lootProto_gem")).toBeNull();
    expect(activeScene.getMeshByName("lootProto_vault")).toBeNull();
    expect(activeScene.getMaterialByName("lootMatShared")).toBeNull();
    expect(activeScene.getMaterialByName("lootMatVault")).toBeNull();

    // Resetting world flushes dynamic .glb instances cleanly
    sim.startNewGame();
    renderer.update(0.016);
    expect(activeScene.getTransformNodeByName("lampGlb_lamp-wall-1_root")).toBeNull();

    renderer.dispose();
  });

  it("supports deferred Wave-1 concurrent loading via autoLoad: false + loadWave1() and cancels cleanly on dispose", async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const activeScene = scene;

    let inFlight = 0;
    let maxInFlight = 0;
    const progressEvents: { loaded: number; total: number }[] = [];

    const loader = vi.fn(async (source: string | ArrayBufferView, targetScene: Scene) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      const url = typeof source === "string" ? source : "";
      return createMockGlbContainer(targetScene, url);
    });

    const catalog = new DigModelCatalog(activeScene, {
      loader,
      autoLoad: false,
    });

    // Nothing loaded until loadWave1() is invoked
    expect(loader).not.toHaveBeenCalled();
    expect(catalog.isSurfaceReady()).toBe(false);
    expect(catalog.getLoadedCount()).toBe(0);

    const ok = await catalog.loadWave1({
      concurrency: 3,
      onModelLoaded: (loaded, total) => {
        progressEvents.push({ loaded, total });
      },
    }).promise;

    expect(ok).toBe(true);
    expect(catalog.isSurfaceReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(WAVE1_MODEL_IDS.length);
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(progressEvents).toHaveLength(WAVE1_MODEL_IDS.length);
    expect(progressEvents[progressEvents.length - 1]).toEqual({
      loaded: WAVE1_MODEL_IDS.length,
      total: WAVE1_MODEL_IDS.length,
    });
    // Wave-2 underground models remain lazy!
    expect(catalog.isLoaded("glow-lamp")).toBe(false);
    expect(catalog.isLoaded("loot-diamond")).toBe(false);

    catalog.dispose();

    // Disposing mid-Wave-1 cancels pending queue items cleanly
    const resolvers: (() => void)[] = [];
    const slowLoader = vi.fn(
      (source: string | ArrayBufferView, targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          resolvers.push(() => {
            resolve(createMockGlbContainer(targetScene, typeof source === "string" ? source : ""));
          });
        }),
    );

    const cancelCatalog = new DigModelCatalog(activeScene, {
      loader: slowLoader,
      autoLoad: false,
    });
    const loadPromise = cancelCatalog.loadWave1({ concurrency: 2 }).promise;
    expect(slowLoader).toHaveBeenCalledTimes(2);
    cancelCatalog.dispose();
    for (const r of resolvers) {
      r();
    }
    expect(await loadPromise).toBe(false);
    expect(cancelCatalog.isSurfaceReady()).toBe(false);
  });
});
