import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { SCHEDULE_ONE_MODEL_IDS, ScheduleOneModelCatalog } from "./modelCatalog.ts";
import { ScheduleOneWorldBuilder } from "./worldBuilder.ts";

function createDeferredContainer(targetScene: Scene): {
  readonly container: AssetContainer;
  readonly material: PBRMaterial;
} {
  const mat = new PBRMaterial("catalog-test-pbr", targetScene);
  mat.usePhysicalLightFalloff = true;
  const mesh = new Mesh("catalog-test-mesh", targetScene);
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

  return { container, material: mat };
}

describe("ScheduleOneModelCatalog", () => {
  it("supports autoLoad: false and loads all 12 models via bounded concurrency queue", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    let inFlight = 0;
    let maxInFlight = 0;
    const materials: PBRMaterial[] = [];

    const loader: ModelContainerLoader = (_source, targetScene) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return new Promise<AssetContainer>((resolve) => {
        setTimeout(() => {
          inFlight -= 1;
          const { container, material } = createDeferredContainer(targetScene);
          materials.push(material);
          resolve(container);
        }, 0);
      });
    };

    const onAllLoaded = vi.fn();
    const catalog = new ScheduleOneModelCatalog(scene, {
      loader,
      autoLoad: false,
      onAllLoaded,
    });

    expect(catalog.isReady()).toBe(false);
    expect(catalog.loadedModelCount).toBe(0);
    expect(maxInFlight).toBe(0);

    const progressUpdates: number[] = [];
    const loadPromise1 = catalog.loadAll({
      concurrency: 3,
      onModelLoaded: (loaded) => {
        progressUpdates.push(loaded);
      },
    });
    // Second concurrent call shares the same in-flight promise
    const loadPromise2 = catalog.loadAll({ concurrency: 3 });
    expect(loadPromise2).toBe(loadPromise1);

    const completed = await loadPromise1;
    expect(completed).toBe(true);
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.loadedModelCount).toBe(SCHEDULE_ONE_MODEL_IDS.length);
    expect(progressUpdates).toHaveLength(SCHEDULE_ONE_MODEL_IDS.length);
    expect(onAllLoaded).toHaveBeenCalledTimes(1);
    for (const mat of materials) {
      expect(mat.usePhysicalLightFalloff).toBe(false);
    }

    // Calling loadAll() once ready resolves true immediately
    await expect(catalog.loadAll()).resolves.toBe(true);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("cancels pending queue cleanly when disposed mid-load and keeps ScheduleOneWorldBuilder deferBuild idempotent", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const resolvers: (() => void)[] = [];
    const loader: ModelContainerLoader = (_source, targetScene) =>
      new Promise<AssetContainer>((resolve) => {
        resolvers.push(() => {
          resolve(createDeferredContainer(targetScene).container);
        });
      });

    const catalog = new ScheduleOneModelCatalog(scene, {
      loader,
      autoLoad: false,
    });
    const worldBuilder = new ScheduleOneWorldBuilder(scene, catalog, { deferBuild: true });
    expect(worldBuilder.getActiveLightCount()).toBeLessThanOrEqual(4);
    const meshCountBeforeBuild = scene.meshes.length;
    worldBuilder.build();
    const meshCountAfterFirstBuild = scene.meshes.length;
    expect(meshCountAfterFirstBuild).toBeGreaterThan(meshCountBeforeBuild);
    // Second build() call must be a strict no-op
    worldBuilder.build();
    expect(scene.meshes.length).toBe(meshCountAfterFirstBuild);

    const loadPromise = catalog.loadAll({ concurrency: 2 });
    expect(resolvers.length).toBe(2);

    catalog.dispose();
    for (const resolve of resolvers) {
      resolve();
    }
    await expect(loadPromise).resolves.toBe(false);
    await expect(catalog.loadAll()).resolves.toBe(false);

    worldBuilder.dispose();
    scene.dispose();
    engine.dispose();
  });
});
