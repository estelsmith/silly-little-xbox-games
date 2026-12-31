import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { ShapeModelCatalog } from "./modelCatalog.ts";

describe("ShapeModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ShapeModelCatalog(scene);

    expect(catalog.totalCount).toBe(19);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.loadedModelCount).toBe(0);
    expect(catalog.isLoaded("the-shape")).toBe(false);
    expect(catalog.instantiate("the-shape")).toBeNull();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads all 19 models with a mock container loader and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const mockLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const mat = new StandardMaterial("mock-mat", targetScene);
      const mesh = new Mesh("mock-mesh", targetScene);
      mesh.material = mat;
      const container = {
        materials: [mat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const node = new TransformNode(nameFn("Root"), targetScene);
          return {
            rootNodes: [node],
            animationGroups: [],
            dispose: () => {
              node.dispose();
            },
          };
        },
        dispose: () => {
          mesh.dispose();
          mat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new ShapeModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    expect(catalog.loadedModelCount).toBe(19);
    expect(onAllLoaded).toHaveBeenCalledOnce();
    expect(catalog.isLoaded("the-shape")).toBe(true);
    expect(catalog.isLoaded("jason-slasher")).toBe(true);
    expect(catalog.isLoaded("ghost-slasher")).toBe(true);
    expect(catalog.isLoaded("camp-machete")).toBe(true);
    expect(catalog.isLoaded("hunting-knife")).toBe(true);

    const inst = catalog.instantiate("the-shape", { namePrefix: "test-shape" });
    expect(inst).not.toBeNull();
    inst?.dispose();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("normalizes and freezes both StandardMaterial and PBR-like materials and caps static prop lights", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const createdMats: {
      readonly id: string;
      readonly mat: StandardMaterial & { usePhysicalLightFalloff?: boolean };
    }[] = [];

    let callIdx = 0;
    const mockLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const idx = callIdx;
      callIdx += 1;
      const mat = new StandardMaterial(
        `mock-mat-${String(idx)}`,
        targetScene,
      ) as StandardMaterial & {
        usePhysicalLightFalloff?: boolean;
      };
      // Alternate StandardMaterial and PBR-like material with usePhysicalLightFalloff
      if (idx % 2 === 1) {
        mat.usePhysicalLightFalloff = true;
      }
      createdMats.push({ id: String(idx), mat });
      const mesh = new Mesh(`mock-mesh-${String(idx)}`, targetScene);
      mesh.material = mat;
      const container = {
        materials: [mat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const node = new TransformNode(nameFn("Root"), targetScene);
          return {
            rootNodes: [node],
            animationGroups: [],
            dispose: () => {
              node.dispose();
            },
          };
        },
        dispose: () => {
          mesh.dispose();
          mat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new ShapeModelCatalog(scene, { loader: mockLoader });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    expect(createdMats).toHaveLength(19);
    for (const entry of createdMats) {
      expect(entry.mat.isFrozen).toBe(true);
      if ("usePhysicalLightFalloff" in entry.mat) {
        expect(entry.mat.usePhysicalLightFalloff).toBe(false);
      }
    }

    // Open house is capped to <= 4 simultaneous lights
    const openHouseInst = catalog.instantiate("suburban-house-open", { namePrefix: "open-check" });
    expect(openHouseInst).not.toBeNull();
    openHouseInst?.dispose();
    const openHouseMat = createdMats.find((_, i) => i === 11)?.mat;
    expect(openHouseMat?.maxSimultaneousLights).toBeLessThanOrEqual(4);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("defers loading when autoLoad is false, reports progress via loadAll, and cancels cleanly on dispose", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const progressEvents: { loaded: number; total: number }[] = [];

    let inFlight = 0;
    let maxInFlight = 0;
    const mockLoader = vi.fn(async (_source: string | ArrayBufferView, targetScene: Scene) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      const mat = new StandardMaterial("mock-deferred-mat", targetScene);
      const mesh = new Mesh("mock-deferred-mesh", targetScene);
      mesh.material = mat;
      return {
        materials: [mat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const node = new TransformNode(nameFn("Root"), targetScene);
          return {
            rootNodes: [node],
            animationGroups: [],
            dispose: () => {
              node.dispose();
            },
          };
        },
        dispose: () => {
          mesh.dispose();
          mat.dispose();
        },
      } as unknown as AssetContainer;
    });

    const catalog = new ShapeModelCatalog(scene, {
      loader: mockLoader,
      autoLoad: false,
      onAllLoaded,
    });
    expect(catalog.isReady()).toBe(false);
    expect(mockLoader).not.toHaveBeenCalled();

    const ok = await catalog.loadAll({
      concurrency: 3,
      onModelLoaded: (loaded, total) => {
        progressEvents.push({ loaded, total });
      },
    });
    expect(ok).toBe(true);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.loadedModelCount).toBe(19);
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(progressEvents).toHaveLength(19);
    expect(progressEvents[18]).toEqual({ loaded: 19, total: 19 });
    expect(onAllLoaded).toHaveBeenCalledOnce();

    // Second catalog cancelled mid-load resolves false cleanly
    const pendingResolvers: (() => void)[] = [];
    const blockingLoader = vi.fn(
      () =>
        new Promise<AssetContainer>((resolve) => {
          pendingResolvers.push(() => {
            resolve({
              materials: [],
              meshes: [],
              instantiateModelsToScene: () => ({
                rootNodes: [],
                animationGroups: [],
                dispose: () => {},
              }),
              dispose: () => {},
            } as unknown as AssetContainer);
          });
        }),
    );
    const cancelledCatalog = new ShapeModelCatalog(scene, {
      loader: blockingLoader,
      autoLoad: false,
    });
    const loadPromise = cancelledCatalog.loadAll({ concurrency: 1 });
    cancelledCatalog.cancelLoad();
    for (const release of pendingResolvers) {
      release();
    }
    expect(await loadPromise).toBe(false);
    expect(cancelledCatalog.isReady()).toBe(false);
    expect(blockingLoader).toHaveBeenCalledTimes(1);
    cancelledCatalog.dispose();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
