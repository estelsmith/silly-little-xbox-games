import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOOT_CATALOG, SHOVEL_TIERS, UTILITY_PIPE_SPECS } from "./config.ts";
import {
  DigModelCatalog,
  LOOT_ID_TO_MODEL_ID,
  PIPE_ID_TO_MODEL_ID,
  TOOL_MODEL_IDS,
} from "./modelCatalog.ts";
import { DigSimulation } from "./simulation.ts";
import { WorldRenderer } from "./worldRenderer.ts";

function createMockGlbContainer(scene: Scene, sourceUrl: string): AssetContainer {
  const container = new AssetContainer(scene);
  const root = new TransformNode("__root__", scene);
  const meshName = sourceUrl.includes("pneumatic-drill")
    ? "SpinBit"
    : sourceUrl.includes("plasma-bore")
      ? "SpinCore"
      : "Body";
  const mesh = MeshBuilder.CreateBox(meshName, { size: 0.4 }, scene);
  mesh.parent = root;
  const mat = new PBRMaterial(`mat_${meshName}`, scene);
  mat.usePhysicalLightFalloff = true;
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

  it("loads all 38 models, normalizes PBR lighting falloff and cloud unlit flag, and disposes cleanly", async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const activeScene = scene;

    let allLoadedCalls = 0;
    const loader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) =>
      Promise.resolve(
        createMockGlbContainer(targetScene, typeof source === "string" ? source : ""),
      ),
    );

    const catalog = new DigModelCatalog(activeScene, {
      loader,
      onAllLoaded: () => {
        allLoadedCalls += 1;
      },
    });

    expect(catalog.totalCount).toBe(38);
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    expect(allLoadedCalls).toBe(1);
    expect(catalog.loadedModelCount).toBe(38);
    expect(loader).toHaveBeenCalledTimes(38);

    const lampInst = catalog.instantiate("glow-lamp", { namePrefix: "testLamp" });
    expect(lampInst).not.toBeNull();
    const lampMesh = lampInst?.root.getChildMeshes(false)[0];
    expect(lampMesh?.isPickable).toBe(false);
    const lampMat = lampMesh?.material as PBRMaterial | undefined;
    expect(lampMat?.usePhysicalLightFalloff).toBe(false);
    expect(lampMat?.unlit).toBe(false);

    const cloudInst = catalog.instantiate("fluffy-cloud", { namePrefix: "testCloud" });
    const cloudMat = cloudInst?.root.getChildMeshes(false)[0]?.material as PBRMaterial | undefined;
    expect(cloudMat?.unlit).toBe(true);

    lampInst?.dispose();
    cloudInst?.dispose();
    catalog.dispose();
    expect(catalog.isLoaded("glow-lamp")).toBe(false);
  });

  it("upgrades WorldRenderer from fallback primitives to loaded .glb instances including oriented lamps, loot, pipes, tools & dynamite", async () => {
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

    const renderer = new WorldRenderer(activeScene, sim, {
      modelLoader: (source, targetScene) =>
        Promise.resolve(
          createMockGlbContainer(targetScene, typeof source === "string" ? source : ""),
        ),
    });

    await vi.waitFor(() => {
      expect(renderer.areModelsReady()).toBe(true);
    });
    expect(renderer.getLoadedModelCount()).toBe(38);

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

    // Verify wall-mounted lamp seated flush using its surface normal (-1, 0, 0)
    const wallLamp = activeScene.getTransformNodeByName("lampGlb_lamp-wall-1_root");
    expect(wallLamp?.position.x).toBeCloseTo(1.65, 2);
    expect(wallLamp?.rotationQuaternion).not.toBeNull();

    // Verify SpinBit rotated on Z axis
    const spinBit = activeScene.getMeshByName("toolGlb_2_SpinBit");
    expect(spinBit?.rotation.z).toBeGreaterThan(0);

    // Verify fence upgraded to a single ThinInstance mesh and fallback materials were disposed
    const fenceThinMesh = activeScene.getMeshByName("fenceGlbTemplate_Body") as Mesh | null;
    expect(fenceThinMesh?.thinInstanceCount).toBeGreaterThan(40);
    expect(fenceThinMesh?.layerMask).toBe(0x2);
    expect(activeScene.getMaterialByName("houseWallMat")).toBeNull();
    expect(activeScene.getMaterialByName("toolWoodMat")).toBeNull();
    expect(activeScene.getMaterialByName("cloudMat")).toBeNull();

    // Resetting world flushes dynamic .glb instances cleanly
    sim.startNewGame();
    renderer.update(0.016);
    expect(activeScene.getTransformNodeByName("lampGlb_lamp-wall-1_root")).toBeNull();

    renderer.dispose();
  });
});
