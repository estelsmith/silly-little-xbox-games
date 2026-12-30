import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import {
  HellbreakerModelCatalog,
  MAX_CONCURRENT_MODEL_LOADS,
  TIER1_STARTUP_MODEL_IDS,
} from "./modelCatalog.ts";

function createMockContainerLoader(options?: {
  readonly failIds?: ReadonlySet<string>;
  readonly usePbr?: boolean;
}): ModelContainerLoader {
  return (source, scene) => {
    const srcText = typeof source === "string" ? source : "binary";
    if (options?.failIds) {
      for (const failId of options.failIds) {
        if (srcText.includes(failId)) {
          return Promise.reject(new Error(`Simulated load failure for ${failId}`));
        }
      }
    }

    const container = new AssetContainer(scene);
    const litMat = options?.usePbr
      ? new PBRMaterial(`mock-pbr-${srcText}`, scene)
      : new StandardMaterial(`mock-lit-${srcText}`, scene);
    litMat.maxSimultaneousLights = 8;
    if (litMat instanceof PBRMaterial) {
      litMat.usePhysicalLightFalloff = true;
      litMat.directIntensity = 1.0;
      litMat.environmentIntensity = 0.5;
      litMat.ambientColor = Color3.Black();
    }
    litMat.freeze();

    const unlitMat = new StandardMaterial(`mock-unlit-${srcText}`, scene);
    unlitMat.disableLighting = true;

    const litMesh = CreateBox(`mock-mesh-lit-${srcText}`, { size: 0.5 }, scene);
    litMesh.material = litMat;
    scene.removeMesh(litMesh);

    const unlitMesh = CreateBox(`mock-mesh-unlit-${srcText}`, { size: 0.25 }, scene);
    unlitMesh.material = unlitMat;
    scene.removeMesh(unlitMesh);

    scene.removeMaterial(litMat);
    scene.removeMaterial(unlitMat);

    container.meshes.push(litMesh, unlitMesh);
    container.materials.push(litMat, unlitMat);
    return Promise.resolve(container);
  };
}

const EXPECTED_PICKUP_MODEL_IDS = [
  "pickup-health",
  "pickup-armor",
  "pickup-shells",
  "pickup-ammo",
  "pickup-gold",
  "pickup-ruby",
  "pickup-wraithstone",
  "pickup-essence",
  "pickup-sigil",
] as const;

describe("HellbreakerModelCatalog", () => {
  it("declares all 31 Hellbreaker models (including vm-atlan-gauntlet and 9 pickup models) and stays safely synchronous in headless NullEngine", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new HellbreakerModelCatalog(scene);

    expect(HellbreakerModelCatalog.MODEL_IDS).toHaveLength(31);
    expect(HellbreakerModelCatalog.MODEL_IDS).toContain("vm-atlan-gauntlet");
    for (const pickupId of EXPECTED_PICKUP_MODEL_IDS) {
      expect(HellbreakerModelCatalog.MODEL_IDS).toContain(pickupId);
    }
    expect(catalog.getTotalCount()).toBe(31);
    expect(catalog.getLoadedCount()).toBe(0);

    for (const id of HellbreakerModelCatalog.MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(false);
      expect(catalog.getAssetSpec(id)?.id).toBe(id);
      expect(catalog.instantiate(id)).toBeNull();
    }

    const loaded = await catalog.ensureAllLoaded();
    expect(loaded).toBe(0);
    expect(await catalog.preloadAll()).toBe(0);

    catalog.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads all 31 models via injectable loader, preserves packed PBR materials with fire-vs-storm tuning, and caps lights <= 4 (<= 2 on skybox titan)", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = vi.fn(createMockContainerLoader({ usePbr: true }));
    const catalog = new HellbreakerModelCatalog(scene, { loader });

    // Coalesced concurrent preloadAll / ensureAllLoaded calls
    const [countA, countB] = await Promise.all([catalog.ensureAllLoaded(), catalog.preloadAll()]);
    expect(countA).toBe(31);
    expect(countB).toBe(31);
    expect(loader).toHaveBeenCalledTimes(31);
    expect(catalog.getLoadedCount()).toBe(31);

    for (const id of HellbreakerModelCatalog.MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
    }

    // Instantiate vm-atlan-gauntlet with oversized light request -> clamped <= 4, PBR preserved & tuned
    const parent = new TransformNode("test-parent", scene);
    const atlanInst = catalog.instantiate("vm-atlan-gauntlet", {
      namePrefix: "test-atlan",
      parent,
      maxSimultaneousLights: 10,
      freezeWorldMatrix: true,
    });
    expect(atlanInst).not.toBeNull();
    expect(atlanInst?.root.parent).toBe(parent);
    expect(atlanInst?.root.isWorldMatrixFrozen).toBe(true);

    const atlanMeshes = atlanInst?.root.getChildMeshes(false) ?? [];
    expect(atlanMeshes.length).toBeGreaterThanOrEqual(2);
    let sawPbr = false;
    for (const mesh of atlanMeshes) {
      expect(mesh.isPickable).toBe(false);
      if (mesh.material instanceof PBRMaterial) {
        sawPbr = true;
        expect(mesh.material.usePhysicalLightFalloff).toBe(false);
        expect(mesh.material.maxSimultaneousLights).toBeLessThanOrEqual(4);
        expect(mesh.material.directIntensity).toBeGreaterThanOrEqual(1.4);
        expect(mesh.material.environmentIntensity).toBeGreaterThanOrEqual(0.9);
        expect(mesh.material.ambientColor.r + mesh.material.ambientColor.g).toBeGreaterThan(0.5);
        expect(mesh.material.isFrozen).toBe(false);
      } else if (mesh.material instanceof StandardMaterial && mesh.material.disableLighting) {
        expect(mesh.material.isFrozen).toBe(true);
      }
    }
    expect(sawPbr).toBe(true);

    // All 9 pickup models instantiate cleanly with maxSimultaneousLights <= 4
    for (const pickupId of EXPECTED_PICKUP_MODEL_IDS) {
      const pickupInst = catalog.instantiate(pickupId, {
        namePrefix: `test-${pickupId}`,
        maxSimultaneousLights: 8,
      });
      expect(pickupInst).not.toBeNull();
      for (const mesh of pickupInst?.root.getChildMeshes(false) ?? []) {
        expect(mesh.isPickable).toBe(false);
        if (mesh.material instanceof PBRMaterial) {
          expect(mesh.material.maxSimultaneousLights).toBeLessThanOrEqual(4);
        }
      }
      pickupInst?.dispose();
    }

    // Distant horizon titan defaults to maxSimultaneousLights <= 2
    const titanInst = catalog.instantiate("enemy-atlan-titan", {
      namePrefix: "test-titan",
      doNotInstantiate: true,
    });
    expect(titanInst).not.toBeNull();
    for (const mesh of titanInst?.root.getChildMeshes(false) ?? []) {
      if (mesh.material instanceof PBRMaterial) {
        expect(mesh.material.maxSimultaneousLights).toBeLessThanOrEqual(2);
      }
    }

    // Resync container lights for dynamic pooled PointLight toggles
    const dynamicLight = new PointLight("test-pt", new Vector3(0, 2, 0), scene);
    expect(() => {
      catalog.resyncContainerLights();
      catalog.resyncContainerLights(dynamicLight);
      dynamicLight.setEnabled(false);
      catalog.resyncContainerLights(dynamicLight);
    }).not.toThrow();

    atlanInst?.dispose();
    titanInst?.dispose();
    parent.dispose();
    dynamicLight.dispose();
    catalog.dispose();

    // Post-dispose safety
    expect(await catalog.ensureAllLoaded()).toBe(0);
    expect(catalog.instantiate("vm-atlan-gauntlet")).toBeNull();
    expect(() => {
      catalog.resyncContainerLights();
    }).not.toThrow();

    scene.dispose();
    engine.dispose();
  });

  it("handles partial loader failures and disposed scenes gracefully", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const failIds = new Set<string>(["vm-bfc", "prop-brazier"]);
    const catalog = new HellbreakerModelCatalog(scene, {
      loader: createMockContainerLoader({ failIds }),
    });

    const loaded = await catalog.ensureAllLoaded();
    expect(loaded).toBe(29);
    expect(catalog.isLoaded("vm-bfc")).toBe(false);
    expect(catalog.isLoaded("prop-brazier")).toBe(false);
    expect(catalog.isLoaded("vm-atlan-gauntlet")).toBe(true);
    expect(catalog.isLoaded("pickup-health")).toBe(true);
    expect(catalog.instantiate("vm-bfc")).toBeNull();

    catalog.dispose();
    scene.dispose();

    const disposedCatalog = new HellbreakerModelCatalog(scene, {
      loader: createMockContainerLoader(),
    });
    expect(disposedCatalog.getTotalCount()).toBe(0);
    expect(await disposedCatalog.ensureAllLoaded()).toBe(0);
    expect(disposedCatalog.isLoaded("vm-shield-saw")).toBe(false);
    disposedCatalog.dispose();

    engine.dispose();
  });

  it("reports incremental loaded count and per-asset isLoaded() during staggered async loading", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const baseLoader = createMockContainerLoader({ usePbr: true });
    const deferred: (() => void)[] = [];

    const staggeredLoader: ModelContainerLoader = (source, sc) => {
      const srcText = typeof source === "string" ? source : "binary";
      if (srcText.includes("slayer-diorama")) {
        return baseLoader(source, sc);
      }
      return new Promise((resolve, reject) => {
        deferred.push(() => {
          baseLoader(source, sc).then(resolve, reject);
        });
      });
    };

    const catalog = new HellbreakerModelCatalog(scene, { loader: staggeredLoader });
    const promise = catalog.ensureAllLoaded();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(catalog.getLoadedCount()).toBe(1);
    expect(catalog.isLoaded("slayer-diorama")).toBe(true);
    expect(catalog.isLoaded("prop-sentinel-shrine")).toBe(false);

    // Release deferred loads as the sliding-window worker pool pulls remaining queued models
    let guard = 0;
    while (deferred.length > 0 && guard < 100) {
      guard += 1;
      const batch = deferred.splice(0, deferred.length);
      for (const release of batch) {
        release();
      }
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(await promise).toBe(31);
    expect(catalog.getLoadedCount()).toBe(31);
    expect(catalog.isLoaded("prop-sentinel-shrine")).toBe(true);
    expect(catalog.isLoaded("pickup-sigil")).toBe(true);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("supports two-tier loadProgressive sliding-window streaming, on-demand prioritize(), getRemainingIds(), and single-model light resync", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const baseLoader = createMockContainerLoader({ usePbr: true });
    const startedOrder: string[] = [];
    const deferred: (() => void)[] = [];
    let gateSecondBatch = false;

    const trackedLoader: ModelContainerLoader = (source, sc) => {
      const srcText = typeof source === "string" ? source : "binary";
      startedOrder.push(srcText);
      if (!gateSecondBatch) {
        return baseLoader(source, sc);
      }
      return new Promise((resolve, reject) => {
        deferred.push(() => {
          baseLoader(source, sc).then(resolve, reject);
        });
      });
    };

    const catalog = new HellbreakerModelCatalog(scene, { loader: trackedLoader });
    expect(TIER1_STARTUP_MODEL_IDS).toHaveLength(15);
    expect(MAX_CONCURRENT_MODEL_LOADS).toBe(6);
    expect(catalog.areModelsReady()).toBe(false);

    // Stage 1: Load only the 15 critical Tier-1 models
    const loadedEvents: string[] = [];
    const tier1Count = await catalog.loadProgressive({
      ids: TIER1_STARTUP_MODEL_IDS,
      concurrency: MAX_CONCURRENT_MODEL_LOADS,
      onModelLoaded: (_loaded, _total, id) => {
        loadedEvents.push(id);
      },
    });
    expect(tier1Count).toBe(15);
    expect(loadedEvents).toHaveLength(15);
    expect(catalog.isLoaded("slayer-diorama")).toBe(true);
    expect(catalog.isLoaded("vm-shield-saw")).toBe(true);
    expect(catalog.isLoaded("enemy-imp-stalker")).toBe(true);
    expect(catalog.isLoaded("vm-bfc")).toBe(false);
    expect(catalog.areModelsReady()).toBe(false);

    const remaining = catalog.getRemainingIds();
    expect(remaining).toHaveLength(16);
    expect(remaining).toContain("vm-bfc");
    expect(remaining).toContain("enemy-vagary-boss");

    // Single-model light resync works cleanly without touching unloaded containers
    expect(() => {
      catalog.resyncContainerLightsForModel("slayer-diorama");
      catalog.resyncContainerLightsForModel("vm-bfc");
    }).not.toThrow();

    // Stage 2: Background stream Tier-2 with concurrency=1 and prioritize("vm-bfc") to front
    gateSecondBatch = true;
    startedOrder.length = 0;
    const tier2Promise = catalog.loadProgressive({
      ids: remaining,
      concurrency: 1,
    });
    catalog.prioritize("vm-bfc");

    let guard = 0;
    while (catalog.getLoadedCount() < 31 && guard < 200) {
      guard += 1;
      await Promise.resolve();
      const batch = deferred.splice(0, deferred.length);
      for (const release of batch) {
        release();
      }
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(await tier2Promise).toBe(31);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getRemainingIds()).toHaveLength(0);
    // vm-bfc was bumped ahead of queued models (started as #2 right after the already in-flight #1)
    expect(startedOrder[1]).toContain("vm-bfc");

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("stops template container animationGroups on load so invisible container skeletons never tick in scene._activeAnimatables", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const stopSpy = vi.fn();
    const baseLoader = createMockContainerLoader();

    const animLoader: ModelContainerLoader = async (source, sc) => {
      const container = await baseLoader(source, sc);
      (container as unknown as { animationGroups: unknown[] }).animationGroups = [
        { name: "Attack", stop: stopSpy, dispose: vi.fn() },
      ];
      return container;
    };

    const catalog = new HellbreakerModelCatalog(scene, { loader: animLoader });
    await catalog.loadProgressive({ ids: ["enemy-atlan-titan"], concurrency: 1 });
    expect(stopSpy).toHaveBeenCalledTimes(1);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
