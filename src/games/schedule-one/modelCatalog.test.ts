import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { createMockModelLoader } from "../../../tests/helpers/mockModelLoader.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { SCHEDULE_ONE_MODEL_IDS, ScheduleOneModelCatalog } from "./modelCatalog.ts";
import { ScheduleOneWorldBuilder } from "./worldBuilder.ts";

describe("ScheduleOneModelCatalog", () => {
  it("supports autoLoad: false and loads all 12 models via bounded concurrency queue", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    let inFlight = 0;
    let maxInFlight = 0;
    const mock = createMockModelLoader();

    const loader: ModelContainerLoader = (source, targetScene) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return new Promise<AssetContainer>((resolve) => {
        setTimeout(() => {
          inFlight -= 1;
          resolve(mock.loader(source, targetScene));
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
    expect(catalog.getLoadedCount()).toBe(0);
    expect(maxInFlight).toBe(0);

    const progressUpdates: number[] = [];
    const loadPromise1 = catalog.load({
      concurrency: 3,
      onModelLoaded: (loaded) => {
        progressUpdates.push(loaded);
      },
    }).promise;
    // Second concurrent call shares the same in-flight promise
    const loadPromise2 = catalog.load({ concurrency: 3 }).promise;
    expect(loadPromise2).toBe(loadPromise1);

    const completed = await loadPromise1;
    expect(completed).toBe(true);
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(SCHEDULE_ONE_MODEL_IDS.length);
    expect(progressUpdates).toHaveLength(SCHEDULE_ONE_MODEL_IDS.length);
    expect(onAllLoaded).toHaveBeenCalledTimes(1);
    for (const mat of mock.createdMaterials) {
      expect(mat.usePhysicalLightFalloff).toBe(false);
    }

    // Calling load() once ready resolves true immediately
    await expect(catalog.load().promise).resolves.toBe(true);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("cancels pending queue cleanly when disposed mid-load and keeps ScheduleOneWorldBuilder deferBuild idempotent", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const mock = createMockModelLoader();
    const resolvers: (() => void)[] = [];
    const loader: ModelContainerLoader = (source, targetScene) =>
      new Promise<AssetContainer>((resolve) => {
        resolvers.push(() => {
          resolve(mock.loader(source, targetScene));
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

    const loadPromise = catalog.load({ concurrency: 2 }).promise;
    expect(resolvers.length).toBe(2);

    catalog.dispose();
    for (const resolve of resolvers) {
      resolve();
    }
    await expect(loadPromise).resolves.toBe(false);
    await expect(catalog.load().promise).resolves.toBe(false);

    worldBuilder.dispose();
    scene.dispose();
    engine.dispose();
  });
});
