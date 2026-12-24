import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { SquirrelModelCatalog } from "./modelCatalog.ts";

describe("SquirrelModelCatalog", () => {
  it("stays synchronously ready in headless NullEngine without a custom loader", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const catalog = new SquirrelModelCatalog(scene);
    expect(catalog.getTotalCount()).toBe(11);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(0);
    expect(catalog.isLoaded("squirrel")).toBe(false);
    expect(catalog.isLoaded("boss-tank")).toBe(false);
    expect(catalog.instantiate("squirrel", "test-sq")).toBeNull();

    await catalog.loadAll();
    expect(catalog.isReady()).toBe(true);

    catalog.dispose();
    catalog.dispose();
    expect(catalog.instantiate("squirrel", "after-dispose")).toBeNull();

    scene.dispose();
    engine.dispose();
  });

  it("loads all 11 models via a custom loader, normalizes PBR light flags, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const loader: ModelContainerLoader = (_source, targetScene) => {
      const container = new AssetContainer(targetScene);
      const box = CreateBox("mock-mesh", { size: 1 }, targetScene);
      box.isPickable = true;
      const mat = new StandardMaterial("mock-mat", targetScene);
      mat.maxSimultaneousLights = 8;
      (mat as unknown as { usePhysicalLightFalloff: boolean }).usePhysicalLightFalloff = true;
      box.material = mat;
      // Remove from active scene so container owns it cleanly
      targetScene.removeMesh(box);
      targetScene.removeMaterial(mat);
      container.meshes.push(box);
      container.materials.push(mat);
      return Promise.resolve(container);
    };

    const catalog = new SquirrelModelCatalog(scene, { loader, onAllLoaded });
    await catalog.loadAll();

    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(11);
    expect(catalog.isLoaded("squirrel")).toBe(true);
    expect(catalog.isLoaded("oak-tree")).toBe(true);
    expect(catalog.isLoaded("boss-tank")).toBe(true);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    const inst = catalog.instantiate("squirrel", "sq-1", true);
    expect(inst).not.toBeNull();
    if (inst) {
      for (const mesh of inst.root.getChildMeshes(false)) {
        expect(mesh.isPickable).toBe(false);
        const mat = mesh.material as unknown as {
          maxSimultaneousLights?: number;
          usePhysicalLightFalloff?: boolean;
        };
        expect(mat.maxSimultaneousLights).toBe(2);
        expect(mat.usePhysicalLightFalloff).toBe(false);
      }
      inst.dispose();
    }

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("handles failing model loads and early disposal gracefully", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const failingLoader: ModelContainerLoader = () => Promise.reject(new Error("network error"));
    const catalog = new SquirrelModelCatalog(scene, { loader: failingLoader, onAllLoaded });
    await catalog.loadAll();

    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(0);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    catalog.dispose();
    await catalog.loadAll();

    scene.dispose();
    engine.dispose();
  });

  it("supports lazy stage-model loading, unloading, freezing, and safe StandardMaterial/PBRMaterial normalization", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loadedSources: string[] = [];

    const loader: ModelContainerLoader = (source, targetScene) => {
      const srcStr = typeof source === "string" ? source : "";
      loadedSources.push(srcStr);
      const container = new AssetContainer(targetScene);
      const box = CreateBox("lazy-mesh", { size: 1 }, targetScene);
      const mat = new StandardMaterial("lazy-std-mat", targetScene);
      mat.maxSimultaneousLights = 6;
      box.material = mat;
      targetScene.removeMesh(box);
      targetScene.removeMaterial(mat);
      container.meshes.push(box);
      container.materials.push(mat);
      return Promise.resolve(container);
    };

    const catalog = new SquirrelModelCatalog(scene, {
      loader,
      initialModels: ["squirrel", "acorn"],
    });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(2);
    expect(catalog.isLoaded("squirrel")).toBe(true);
    expect(catalog.isLoaded("boss-tank")).toBe(false);

    // Instantiated materials are normalized and frozen
    const inst = catalog.instantiate("squirrel", "sq-frozen", false);
    expect(inst).not.toBeNull();
    const mat = inst?.root.getChildMeshes(false)[0]?.material as StandardMaterial | undefined;
    expect(mat?.maxSimultaneousLights).toBe(2);
    expect(mat?.isFrozen).toBe(true);
    inst?.dispose();

    // Lazy-load boss-tank on demand, then unload it cleanly
    await catalog.ensureModelsLoaded(["boss-tank"]);
    expect(catalog.isLoaded("boss-tank")).toBe(true);
    expect(catalog.getLoadedCount()).toBe(3);

    catalog.unloadModel("boss-tank");
    expect(catalog.isLoaded("boss-tank")).toBe(false);
    expect(catalog.getLoadedCount()).toBe(2);

    // Reloading after unload works cleanly
    await catalog.ensureModelsLoaded(["boss-tank"]);
    expect(catalog.isLoaded("boss-tank")).toBe(true);
    expect(catalog.getLoadedCount()).toBe(3);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
