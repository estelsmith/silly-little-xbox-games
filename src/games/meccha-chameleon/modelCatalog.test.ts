import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { createMockModelLoader } from "../../../tests/helpers/mockModelLoader.ts";
import { MECCHA_MODEL_IDS, MecchaModelCatalog } from "./modelCatalog.ts";

describe("MecchaModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new MecchaModelCatalog(scene);

    expect(MECCHA_MODEL_IDS).toHaveLength(10);
    expect(catalog.getTotalCount()).toBe(10);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(0);

    for (const id of MECCHA_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(false);
      expect(catalog.instantiate(id)).toBeNull();
      const spec = catalog.getSpec(id)?.asset;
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

  it("loads all 10 models with a mock loader, applies 4/2 light budgets, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const materialBySource = new Map<string, PBRMaterial>();

    const mock = createMockModelLoader();
    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const container = mock.loader(source, targetScene);
      const material = mock.createdMaterials.at(-1);
      if (typeof source === "string" && material) {
        materialBySource.set(source, material);
      }
      return container;
    });

    const catalog = new MecchaModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    expect(catalog.getLoadedCount()).toBe(10);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    for (const id of MECCHA_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getSpec(id)?.asset;
      const mat = spec ? materialBySource.get(spec.url) : undefined;
      expect(mat?.usePhysicalLightFalloff).toBe(false);
      const expectedLights =
        id === "fluted-column" || id === "hay-bale" || id === "coat-rack" ? 2 : 4;
      expect(mat?.maxSimultaneousLights).toBe(expectedLights);
    }

    const inst = catalog.instantiate("painted-shotgun", { namePrefix: "test-shotgun" });
    expect(inst).not.toBeNull();
    for (const mesh of inst?.root.getChildMeshes(false) ?? []) {
      expect(mesh.isPickable).toBe(false);
    }
    inst?.dispose();

    // Idempotent dispose
    catalog.dispose();
    catalog.dispose();
    expect(catalog.instantiate("painted-shotgun")).toBeNull();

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

    const catalog = new MecchaModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    expect(catalog.isReady()).toBe(false);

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

  it("supports deferred autoLoad: false with concurrent load progress callbacks and idempotent repeat calls", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    let inFlight = 0;
    let peakInFlight = 0;

    const mock = createMockModelLoader();
    const mockLoader = vi.fn(async (source: string | ArrayBufferView, targetScene: Scene) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      return mock.loader(source, targetScene);
    });

    const catalog = new MecchaModelCatalog(scene, {
      loader: mockLoader,
      onAllLoaded,
      autoLoad: false,
    });

    expect(mockLoader).not.toHaveBeenCalled();
    expect(catalog.isReady()).toBe(false);

    const progressEvents: Array<{ loaded: number; total: number; ok: boolean }> = [];
    const ok = await catalog.load({
      concurrency: 3,
      onModelLoaded: (loaded, total, _id, itemOk) => {
        progressEvents.push({ loaded, total, ok: itemOk });
      },
    }).promise;

    expect(ok).toBe(true);
    expect(peakInFlight).toBeLessThanOrEqual(3);
    expect(progressEvents).toHaveLength(10);
    expect(progressEvents[9]).toEqual({ loaded: 10, total: 10, ok: true });
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(10);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    // Repeat call resolves true immediately without re-loading
    expect(await catalog.load().promise).toBe(true);
    expect(mockLoader).toHaveBeenCalledTimes(10);

    catalog.dispose();
    expect(await catalog.load().promise).toBe(false);

    scene.dispose();
    engine.dispose();
  });

  it("completes load synchronously without network fetches on NullEngine when autoLoad is false and no loader is provided", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const catalog = new MecchaModelCatalog(scene, { autoLoad: false, onAllLoaded });
    expect(catalog.isReady()).toBe(false);

    const ok = await catalog.load().promise;
    expect(ok).toBe(true);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(0);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
