import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompiledModelAsset, ModelContainerLoader } from "../src/shared/modelAssets.ts";
import { ModelCatalog, type ModelCatalogSpec } from "../src/shared/modelCatalog.ts";
import { createMockModelLoader } from "./helpers/mockModelLoader.ts";

type TestId = "crate" | "barrel" | "van";

function makeAsset(id: string): CompiledModelAsset {
  return {
    id,
    url: `${id}.glb`,
    triangles: 12,
    materials: 1,
    animationNames: [],
    bounds: { min: [0, 0, 0], max: [1, 1, 1] },
  } as unknown as CompiledModelAsset;
}

const SPECS: readonly ModelCatalogSpec<TestId>[] = [
  { id: "crate", asset: makeAsset("crate"), maxSimultaneousLights: 2 },
  { id: "barrel", asset: makeAsset("barrel"), maxSimultaneousLights: 2 },
  { id: "van", asset: makeAsset("van"), maxSimultaneousLights: 4 },
];

describe("ModelCatalog", () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  /** Loader whose requests finish only when the test says so. */
  function createDeferredLoader() {
    const base = createMockModelLoader().loader;
    const requests: { readonly url: string; finish(): void; fail(): void }[] = [];
    const loader: ModelContainerLoader = (source, target) =>
      new Promise((resolve, reject) => {
        requests.push({
          url: typeof source === "string" ? source : "",
          finish: () => {
            resolve(base(source, target));
          },
          fail: () => {
            reject(new Error("offline"));
          },
        });
      });
    return { loader, requests };
  }

  it("is ready immediately and never loads in a headless scene without a loader", async () => {
    const onAllLoaded = vi.fn();
    const auto = new ModelCatalog<TestId>(scene, SPECS, { onAllLoaded });
    expect(auto.isReady()).toBe(true);
    expect(auto.getLoadedCount()).toBe(0);
    expect(auto.instantiate("crate")).toBeNull();
    expect(await auto.ensureModel("crate")).toBe(false);

    const manual = new ModelCatalog<TestId>(scene, SPECS, { autoLoad: false, onAllLoaded });
    expect(manual.isReady()).toBe(false);
    expect(await manual.load().promise).toBe(true);
    expect(manual.isReady()).toBe(true);
    expect(onAllLoaded).toHaveBeenCalledTimes(1);
    auto.dispose();
    manual.dispose();
  });

  it("loads everything once, prepares each container, and reports progress", async () => {
    const { loader, createdMaterials } = createMockModelLoader();
    const onAllLoaded = vi.fn();
    const prepareContainer = vi.fn();
    const prepareInstance = vi.fn();
    const progress: [number, number, TestId, boolean][] = [];
    const catalog = new ModelCatalog<TestId>(scene, SPECS, {
      loader,
      autoLoad: false,
      onAllLoaded,
      prepareContainer,
      prepareInstance,
    });
    const handle = catalog.load({
      onModelLoaded: (loaded, total, id, ok) => progress.push([loaded, total, id, ok]),
    });
    expect(catalog.load()).toBe(handle);
    expect(await handle.promise).toBe(true);

    expect(progress.map(([loaded, total]) => [loaded, total])).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    expect(createdMaterials).toHaveLength(3);
    expect(prepareContainer).toHaveBeenCalledTimes(3);
    expect(onAllLoaded).toHaveBeenCalledTimes(1);
    expect(catalog.getRemainingIds()).toEqual([]);
    expect(catalog.getSpec("van")?.maxSimultaneousLights).toBe(4);
    expect(catalog.getContainer("van")?.meshes[0]?.isPickable).toBe(false);

    const instance = catalog.instantiate("crate", { namePrefix: "a_" });
    expect(instance?.root.getChildMeshes(false).every((mesh) => !mesh.isPickable)).toBe(true);
    expect(prepareInstance).toHaveBeenCalledWith(instance, SPECS[0]);
    instance?.dispose();

    expect(await catalog.load().promise).toBe(true);
    expect(createdMaterials).toHaveLength(3);
    catalog.dispose();
  });

  it("becomes ready when a model fails, and can load that model later", async () => {
    const { loader, requests } = createDeferredLoader();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onAllLoaded = vi.fn();
    const catalog = new ModelCatalog<TestId>(scene, SPECS, { loader, onAllLoaded });
    requests[0]?.finish();
    requests[1]?.fail();
    requests[2]?.finish();
    await vi.waitFor(() => {
      expect(onAllLoaded).toHaveBeenCalledTimes(1);
    });
    expect(catalog.isReady()).toBe(true);
    expect(catalog.isLoaded("barrel")).toBe(false);
    expect(catalog.instantiate("barrel")).toBeNull();
    expect(catalog.getRemainingIds()).toEqual(["barrel"]);

    const retry = catalog.ensureModel("barrel");
    requests[3]?.finish();
    expect(await retry).toBe(true);
    expect(catalog.isLoaded("barrel")).toBe(true);
    expect(onAllLoaded).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
    catalog.dispose();
  });

  it("loads subsets, counts models already loaded, and is ready once every model settled", async () => {
    const { loader } = createMockModelLoader();
    const catalog = new ModelCatalog<TestId>(scene, SPECS, { loader, autoLoad: false });
    expect(await catalog.ensureModel("crate")).toBe(true);
    const onModelLoaded = vi.fn();
    expect(await catalog.load({ ids: ["crate", "barrel"], onModelLoaded }).promise).toBe(true);
    expect(onModelLoaded.mock.calls).toEqual([[2, 2, "barrel", true]]);
    expect(catalog.isReady()).toBe(false);
    await catalog.load({ ids: ["van"] }).promise;
    expect(catalog.isReady()).toBe(true);
    catalog.dispose();
  });

  it("prioritizes queued models and stops when cancelled or disposed", async () => {
    const { loader, requests } = createDeferredLoader();
    const catalog = new ModelCatalog<TestId>(scene, SPECS, { loader, autoLoad: false });
    const first = catalog.load({ concurrency: 1 });
    expect(requests.map((request) => request.url)).toHaveLength(1);
    expect(catalog.prioritize("van")).toBe(true);
    requests[0]?.finish();
    await vi.waitFor(() => {
      expect(requests).toHaveLength(2);
    });
    expect(requests[1]?.url).toContain("van");

    // The queue settles once the request already in flight does
    first.cancel();
    requests[1]?.finish();
    expect(await first.promise).toBe(false);
    expect(catalog.prioritize("barrel")).toBe(false);
    expect(catalog.isReady()).toBe(false);

    // Cancelling frees the full pass, so a new one can start
    const second = catalog.load();
    expect(second).not.toBe(first);
    catalog.dispose();
    for (const request of requests) {
      request.finish();
    }
    expect(await second.promise).toBe(false);
    expect(catalog.isReady()).toBe(false);
    expect(await catalog.load().promise).toBe(false);
    expect(catalog.getTotalCount()).toBe(0);
  });

  it("counts a headless subset toward readiness", async () => {
    const catalog = new ModelCatalog<TestId>(scene, SPECS, { autoLoad: false });
    await catalog.load({ ids: ["crate"] }).promise;
    expect(catalog.isReady()).toBe(false);
    await catalog.load({ ids: ["barrel", "van"] }).promise;
    expect(catalog.isReady()).toBe(true);
    catalog.dispose();
  });

  it("recovers when a game callback throws", async () => {
    const { loader } = createMockModelLoader();
    const prepareContainer = vi.fn();
    prepareContainer.mockImplementationOnce(() => {
      throw new Error("bad material");
    });
    const catalog = new ModelCatalog<TestId>(scene, SPECS, {
      loader,
      autoLoad: false,
      prepareContainer,
    });

    // A failed preparation leaves the model unloaded and is retried, never skipped
    await expect(catalog.ensureModel("crate")).rejects.toThrow("bad material");
    expect(catalog.isLoaded("crate")).toBe(false);
    expect(await catalog.ensureModel("crate")).toBe(true);
    expect(prepareContainer).toHaveBeenCalledTimes(2);

    const broken = catalog.load({
      onModelLoaded: () => {
        throw new Error("bad progress handler");
      },
    });
    await expect(broken.promise).rejects.toThrow("bad progress handler");
    expect(await catalog.load().promise).toBe(true);
    expect(catalog.isReady()).toBe(true);
    catalog.dispose();
  });

  it("unloads a model and loads it again on demand", async () => {
    const { loader, createdMaterials } = createMockModelLoader();
    const prepareContainer = vi.fn();
    const catalog = new ModelCatalog<TestId>(scene, SPECS, { loader, prepareContainer });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    catalog.unload("crate");
    expect(catalog.isLoaded("crate")).toBe(false);
    expect(catalog.instantiate("crate")).toBeNull();
    expect(await catalog.ensureModel("crate")).toBe(true);
    expect(createdMaterials).toHaveLength(4);
    expect(prepareContainer).toHaveBeenCalledTimes(4);
    catalog.dispose();
  });

  it("resyncs lights on container source meshes that live outside the scene", async () => {
    const { loader } = createMockModelLoader();
    const catalog = new ModelCatalog<TestId>(scene, SPECS, { loader, autoLoad: false });
    await catalog.load().promise;
    const light = new HemisphericLight("sun", Vector3.Up(), scene);
    const crate = catalog.getContainer("crate")?.meshes[0];
    const van = catalog.getContainer("van")?.meshes[0];
    if (!crate || !van) {
      throw new Error("Expected loaded containers");
    }
    const crateOne = vi.spyOn(crate, "_resyncLightSource");
    const vanOne = vi.spyOn(van, "_resyncLightSource");
    const vanAll = vi.spyOn(van, "_resyncLightSources");
    const vanInstMesh = van instanceof Mesh ? van.createInstance("van-inst") : null;
    if (!vanInstMesh) {
      throw new Error("Expected source van Mesh for instancing");
    }
    const instLightDirty = vi.spyOn(vanInstMesh, "_markSubMeshesAsLightDirty");

    catalog.resyncLights(light, "van");
    expect(crateOne).not.toHaveBeenCalled();
    expect(vanOne).toHaveBeenCalledWith(light);
    expect(instLightDirty).toHaveBeenLastCalledWith(false);

    light.setEnabled(false);
    catalog.resyncLights(light, "van");
    expect(instLightDirty).toHaveBeenLastCalledWith(true);

    light.setEnabled(true);
    catalog.resyncLights(light);
    expect(crateOne).toHaveBeenCalledTimes(1);
    expect(instLightDirty).toHaveBeenLastCalledWith(false);

    catalog.resyncLights();
    expect(vanAll).toHaveBeenCalledTimes(1);
    // Full resync without a disabled light must NOT dispose already-compiled instanced effects
    expect(instLightDirty).toHaveBeenLastCalledWith(false);

    vanInstMesh.dispose();
    catalog.dispose();
    catalog.resyncLights();
    expect(vanAll).toHaveBeenCalledTimes(1);
  });
});
