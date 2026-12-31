import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { TEARDOWN_MODEL_IDS, TeardownModelCatalog } from "./modelCatalog.ts";

describe("TeardownModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new TeardownModelCatalog(scene);

    expect(TEARDOWN_MODEL_IDS).toHaveLength(12);
    expect(catalog.getTotalModelCount()).toBe(12);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedModelCount()).toBe(0);

    for (const id of TEARDOWN_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(false);
      expect(catalog.instantiate(id)).toBeNull();
      const spec = catalog.getAssetSpec(id);
      expect(spec?.id).toBe(id);
      expect(spec?.triangles).toBeGreaterThan(0);
      expect(spec?.bounds.width).toBeGreaterThan(0);
      expect(spec?.bounds.height).toBeGreaterThan(0);
      expect(spec?.bounds.depth).toBeGreaterThan(0);
    }

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads all 12 models with a mock loader, enforces 4/2 light budgets, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const materialBySource = new Map<string, PBRMaterial>();

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const mat = new PBRMaterial("mock-pbr", targetScene);
      mat.usePhysicalLightFalloff = true;
      const srcStr = typeof source === "string" ? source : "buf";
      materialBySource.set(srcStr, mat);

      const mesh = new Mesh("mock-mesh", targetScene);
      mesh.material = mat;
      mesh.isPickable = true;

      const container = {
        materials: [mat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const childMesh = new Mesh(nameFn("ChildMesh"), targetScene);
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
      return Promise.resolve(container);
    });

    const catalog = new TeardownModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(catalog.getLoadedModelCount()).toBe(12);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    for (const id of TEARDOWN_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getAssetSpec(id);
      const mat = spec ? materialBySource.get(spec.url) : undefined;
      expect(mat?.usePhysicalLightFalloff).toBe(false);
      const expectedLights = id === "propane-tank" || id === "alarm-box" ? 2 : 4;
      expect(mat?.maxSimultaneousLights).toBe(expectedLights);
    }

    const inst = catalog.instantiate("dump-truck", { namePrefix: "test-truck" });
    expect(inst).not.toBeNull();
    for (const mesh of inst?.root.getChildMeshes(false) ?? []) {
      expect(mesh.isPickable).toBe(false);
    }
    inst?.dispose();

    // Idempotent dispose
    catalog.dispose();
    catalog.dispose();
    expect(catalog.instantiate("dump-truck")).toBeNull();

    scene.dispose();
    engine.dispose();
  });

  it("handles disposal before async load completes without firing onAllLoaded", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const resolvers: Array<(c: AssetContainer) => void> = [];
    const mockLoader = vi.fn(
      (_source: string | ArrayBufferView, _targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const catalog = new TeardownModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    expect(catalog.areModelsReady()).toBe(false);

    catalog.dispose();
    for (const resolve of resolvers) {
      resolve({
        materials: [],
        meshes: [],
        dispose: vi.fn(),
      } as unknown as AssetContainer);
    }

    await Promise.resolve();
    expect(onAllLoaded).not.toHaveBeenCalled();

    scene.dispose();
    engine.dispose();
  });

  it("supports deferred autoLoad: false with concurrent loadModels(), progress callbacks, and cancellation", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const progressEvents: Array<{ loaded: number; total: number; ok: boolean }> = [];
    let inFlight = 0;
    let maxInFlight = 0;

    const mockLoader = vi.fn(async (_source: string | ArrayBufferView, targetScene: Scene) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      const mesh = new Mesh("deferred-mesh", targetScene);
      return {
        materials: [],
        meshes: [mesh],
        dispose: () => {
          mesh.dispose();
        },
      } as unknown as AssetContainer;
    });

    const catalog = new TeardownModelCatalog(scene, {
      loader: mockLoader,
      autoLoad: false,
      onAllLoaded,
    });
    expect(catalog.areModelsReady()).toBe(false);
    expect(mockLoader).not.toHaveBeenCalled();

    const handle = catalog.loadModels({
      concurrency: 3,
      onModelLoaded: (loaded, total, _id, ok) => {
        progressEvents.push({ loaded, total, ok });
      },
    });
    // Second call while active returns the same queue handle
    expect(catalog.loadModels()).toBe(handle);

    const completed = await handle.promise;
    expect(completed).toBe(true);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedModelCount()).toBe(12);
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(progressEvents).toHaveLength(12);
    expect(progressEvents[11]).toEqual({ loaded: 12, total: 12, ok: true });
    expect(onAllLoaded).toHaveBeenCalledOnce();

    // Already ready short-circuits cleanly
    const repeat = catalog.loadModels();
    expect(await repeat.promise).toBe(true);

    catalog.dispose();
    // Disposed catalog returns false cleanly
    expect(await catalog.loadModels().promise).toBe(false);

    scene.dispose();
    engine.dispose();
  });

  it("short-circuits loadModels() on headless NullEngine when autoLoad is false without a loader", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const catalog = new TeardownModelCatalog(scene, { autoLoad: false, onAllLoaded });
    expect(catalog.areModelsReady()).toBe(false);

    const handle = catalog.loadModels();
    expect(await handle.promise).toBe(true);
    expect(catalog.areModelsReady()).toBe(true);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
