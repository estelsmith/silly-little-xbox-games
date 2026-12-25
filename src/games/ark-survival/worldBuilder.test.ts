import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { ArkModelCatalog } from "./modelCatalog.ts";
import { ArkSimulation, createIdleSimInput } from "./simulation.ts";
import { ArkWorldBuilder } from "./worldBuilder.ts";

function createMockLoader() {
  return vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
    const container = {
      materials: [],
      meshes: [],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("Root"), targetScene);
        const childMesh = new Mesh(nameFn("CampfireFlameOuter"), targetScene);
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
      dispose: () => {},
    } as unknown as AssetContainer;
    return Promise.resolve(container);
  });
}

describe("ArkWorldBuilder", () => {
  it("constructs frozen unindexed terrain, cycles dawn/day/dusk/night lighting, and toggles unused point lights off", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);
    const world = new ArkWorldBuilder(scene, catalog);
    const sim = new ArkSimulation(null);

    // Terrain mesh is unindexed & frozen
    const terrain = scene.getMeshByName("ark-island-terrain");
    expect(terrain).toBeInstanceOf(Mesh);
    expect(terrain instanceof Mesh ? terrain.isUnIndexed : false).toBe(true);
    expect(terrain?.isWorldMatrixFrozen).toBe(true);

    // Sun & Moon disc materials disable fog and are frozen
    const sunDisc = scene.getMeshByName("ark-sun-disc");
    const moonDisc = scene.getMeshByName("ark-moon-disc");
    expect(sunDisc?.material).toBeInstanceOf(StandardMaterial);
    expect(moonDisc?.material).toBeInstanceOf(StandardMaterial);
    expect((sunDisc?.material as StandardMaterial).fogEnabled).toBe(false);
    expect((sunDisc?.material as StandardMaterial).isFrozen).toBe(true);
    expect((moonDisc?.material as StandardMaterial).fogEnabled).toBe(false);
    expect((moonDisc?.material as StandardMaterial).isFrozen).toBe(true);

    // Unused campfire & torch lights start disabled (only hemi + sun = 2 active lights)
    expect(world.getActiveLightCount()).toBe(2);
    expect(world.isCampfireLightEnabled()).toBe(false);
    expect(world.isTorchLightEnabled()).toBe(false);

    sim.startNewRun();
    world.sync(sim.getSnapshot(), 0.5);
    expect(world.getResourceNodeCount()).toBeGreaterThan(50);

    // Day-Night keyframes smoothly update scene clearColor across dawn, day, dusk, night
    sim.setTimeMinutes(360); // Dawn
    world.sync(sim.getSnapshot(), 1.0);
    const dawnB = scene.clearColor.b;

    sim.setTimeMinutes(780); // Midday
    world.sync(sim.getSnapshot(), 1.5);
    const dayB = scene.clearColor.b;

    sim.setTimeMinutes(1095); // Dusk
    world.sync(sim.getSnapshot(), 2.0);
    const duskR = scene.clearColor.r;

    sim.setTimeMinutes(1350); // Night
    world.sync(sim.getSnapshot(), 2.5);
    const nightB = scene.clearColor.b;

    expect(dayB).toBeGreaterThan(nightB);
    expect(duskR).toBeGreaterThan(nightB);
    expect(dawnB).toBeGreaterThan(0);

    // Placing a lit Campfire nearby enables campfireLight (3 active lights); moving far disables it
    const snapBefore = sim.getSnapshot();
    sim.placeStructureDirect("campfire", snapBefore.player.x + 2, snapBefore.player.z + 2, 0);
    sim.placeStructureDirect("thatch-hut", snapBefore.player.x - 5, snapBefore.player.z + 4, 0.4);
    world.sync(sim.getSnapshot(), 3.0);
    expect(world.getStructureCount()).toBe(2);
    expect(world.isCampfireLightEnabled()).toBe(true);
    expect(world.getActiveLightCount()).toBe(3);

    // Equipping Torch enables torchLight (4 active lights max)
    sim.grantStarterKit();
    sim.selectHotbarSlot(4); // slot 4 is Torch
    world.sync(sim.getSnapshot(), 3.5);
    expect(world.isTorchLightEnabled()).toBe(true);
    expect(world.getActiveLightCount()).toBe(4);

    // Move far from campfire (>30m) & switch off Torch -> drops back to 2 active lights
    sim.setPlayerPose(0, 14.5, 60, 0, 0);
    sim.selectHotbarSlot(0);
    world.sync(sim.getSnapshot(), 4.0);
    expect(world.isCampfireLightEnabled()).toBe(false);
    expect(world.isTorchLightEnabled()).toBe(false);
    expect(world.getActiveLightCount()).toBe(2);

    // Exercise Death Beacon, Placement Ghost & Supply Beacons
    sim.triggerDeath();
    world.sync(sim.getSnapshot(), 4.5);
    sim.respawnPlayer();
    sim.grantStarterKit();
    sim.craftRecipe("campfire"); // enters placement mode
    world.sync(sim.getSnapshot(), 5.0);

    // Step enough time for a Supply Beacon to spawn
    sim.resetRun();
    for (let i = 0; i < 140; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    world.sync(sim.getSnapshot(), 6.0);
    expect(world.getBeaconCount()).toBeGreaterThanOrEqual(1);

    // Clean worldRevision reset & idempotent dispose
    sim.resetRun();
    world.sync(sim.getSnapshot(), 6.5);
    expect(world.getStructureCount()).toBe(0);

    world.dispose();
    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("upgrades fallback Obelisk, Palm Trees, Structures, and Supply Beacons when models load", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = createMockLoader();
    const catalog = new ArkModelCatalog(scene, { loader });
    const world = new ArkWorldBuilder(scene, catalog);
    const sim = new ArkSimulation(null);

    sim.startNewRun();
    const p = sim.getSnapshot().player;
    sim.placeStructureDirect("campfire", p.x + 2, p.z + 2, 0);
    sim.placeStructureDirect("thatch-hut", p.x - 4, p.z + 3, 0);
    for (let i = 0; i < 140; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    world.sync(sim.getSnapshot(), 1.0);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    world.rebuildFromModels();
    world.sync(sim.getSnapshot(), 2.0);
    expect(world.getStructureCount()).toBe(2);
    expect(world.getResourceNodeCount()).toBeGreaterThan(50);

    // Static compiled Thatch Hut meshes are world-matrix frozen after upgrade
    const hutRoot = scene.transformNodes.find(
      (n) => n.name.includes("thatch-hut") && n.name.endsWith("_root"),
    );
    expect(hutRoot).toBeDefined();
    expect(hutRoot?.isWorldMatrixFrozen).toBe(true);
    for (const childMesh of hutRoot?.getChildMeshes(false) ?? []) {
      expect(childMesh.isWorldMatrixFrozen).toBe(true);
    }

    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("sets fogEnabled = false on sunMat and moonMat BEFORE freeze(), avoids redundant disc setEnabled() calls, and disposes cleanly", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);

    // Capture fogEnabled at the exact moment freeze() is called on sun/moon materials
    const fogAtFreeze = new Map<string, boolean>();
    const origFreeze = Reflect.get(StandardMaterial.prototype, "freeze");
    const freezeSpy = vi.spyOn(StandardMaterial.prototype, "freeze").mockImplementation(function (
      this: StandardMaterial,
    ) {
      if (this.name === "ark-sun-disc-mat" || this.name === "ark-moon-disc-mat") {
        fogAtFreeze.set(this.name, this.fogEnabled);
      }
      origFreeze.call(this);
    });

    const world = new ArkWorldBuilder(scene, catalog);
    freezeSpy.mockRestore();

    expect(fogAtFreeze.get("ark-sun-disc-mat")).toBe(false);
    expect(fogAtFreeze.get("ark-moon-disc-mat")).toBe(false);

    // Verify sun/moon disc setEnabled() is cached and only invoked on visibility transitions
    const sunDisc = scene.getMeshByName("ark-sun-disc");
    const moonDisc = scene.getMeshByName("ark-moon-disc");
    expect(sunDisc).not.toBeNull();
    expect(moonDisc).not.toBeNull();
    if (!sunDisc || !moonDisc) {
      throw new Error("Expected sun and moon disc meshes");
    }

    const sim = new ArkSimulation(null);
    sim.startNewRun();
    sim.setTimeMinutes(780); // Midday: sun visible, moon hidden
    world.sync(sim.getSnapshot(), 0.1);

    const sunSetEnabledSpy = vi.spyOn(sunDisc, "setEnabled");
    const moonSetEnabledSpy = vi.spyOn(moonDisc, "setEnabled");

    // Advance midday minutes without changing day/night disc visibility
    sim.setTimeMinutes(782);
    world.sync(sim.getSnapshot(), 0.2);
    sim.setTimeMinutes(784);
    world.sync(sim.getSnapshot(), 0.3);
    expect(sunSetEnabledSpy).not.toHaveBeenCalled();
    expect(moonSetEnabledSpy).not.toHaveBeenCalled();

    // Transition to midnight -> both sun & moon toggle exactly once
    sim.setTimeMinutes(1350);
    world.sync(sim.getSnapshot(), 0.4);
    expect(sunSetEnabledSpy).toHaveBeenCalledOnce();
    expect(sunSetEnabledSpy).toHaveBeenCalledWith(false);
    expect(moonSetEnabledSpy).toHaveBeenCalledOnce();
    expect(moonSetEnabledSpy).toHaveBeenCalledWith(true);

    // Subsequent midnight frames do not re-invoke setEnabled
    sim.setTimeMinutes(1360);
    world.sync(sim.getSnapshot(), 0.5);
    expect(sunSetEnabledSpy).toHaveBeenCalledOnce();
    expect(moonSetEnabledSpy).toHaveBeenCalledOnce();

    // Dispose cleans up all world meshes, materials & lights
    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);

    scene.dispose();
    engine.dispose();
  });
});
