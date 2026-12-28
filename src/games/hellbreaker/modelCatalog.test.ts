import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { HellbreakerModelCatalog } from "./modelCatalog.ts";

function createMockContainerLoader(options?: {
  readonly failIds?: ReadonlySet<string>;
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
    const litMat = new StandardMaterial(`mock-lit-${srcText}`, scene);
    litMat.maxSimultaneousLights = 8;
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

describe("HellbreakerModelCatalog", () => {
  it("declares all 21 Hellbreaker models and stays safely synchronous in headless NullEngine without a loader", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new HellbreakerModelCatalog(scene);

    expect(HellbreakerModelCatalog.MODEL_IDS).toHaveLength(21);
    expect(catalog.getTotalCount()).toBe(21);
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

  it("loads all 21 models via injectable loader, caps maxSimultaneousLights <= 4 (<= 2 on skybox titan), and instances cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = vi.fn(createMockContainerLoader());
    const catalog = new HellbreakerModelCatalog(scene, { loader });

    // Coalesced concurrent preloadAll / ensureAllLoaded calls
    const [countA, countB] = await Promise.all([catalog.ensureAllLoaded(), catalog.preloadAll()]);
    expect(countA).toBe(21);
    expect(countB).toBe(21);
    expect(loader).toHaveBeenCalledTimes(21);
    expect(catalog.getLoadedCount()).toBe(21);

    for (const id of HellbreakerModelCatalog.MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
    }

    // Instantiate viewmodel with parent + oversized light request -> clamped <= 4
    const parent = new TransformNode("test-parent", scene);
    const shieldInst = catalog.instantiate("vm-shield-saw", {
      namePrefix: "test-shield",
      parent,
      maxSimultaneousLights: 10,
      freezeWorldMatrix: true,
    });
    expect(shieldInst).not.toBeNull();
    expect(shieldInst?.root.parent).toBe(parent);
    expect(shieldInst?.root.isWorldMatrixFrozen).toBe(true);

    const shieldMeshes = shieldInst?.root.getChildMeshes(false) ?? [];
    expect(shieldMeshes.length).toBeGreaterThanOrEqual(2);
    for (const mesh of shieldMeshes) {
      expect(mesh.isPickable).toBe(false);
      if (mesh.material instanceof StandardMaterial) {
        if (mesh.material.disableLighting) {
          expect(mesh.material.isFrozen).toBe(true);
        } else {
          expect(mesh.material.maxSimultaneousLights).toBeLessThanOrEqual(4);
          expect(mesh.material.isFrozen).toBe(false);
        }
      }
    }

    // Distant horizon titan defaults to maxSimultaneousLights <= 2
    const titanInst = catalog.instantiate("enemy-atlan-titan", {
      namePrefix: "test-titan",
      doNotInstantiate: true,
    });
    expect(titanInst).not.toBeNull();
    for (const mesh of titanInst?.root.getChildMeshes(false) ?? []) {
      if (mesh.material instanceof StandardMaterial && !mesh.material.disableLighting) {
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

    shieldInst?.dispose();
    titanInst?.dispose();
    parent.dispose();
    dynamicLight.dispose();
    catalog.dispose();

    // Post-dispose safety
    expect(await catalog.ensureAllLoaded()).toBe(0);
    expect(catalog.instantiate("vm-shield-saw")).toBeNull();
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
    expect(loaded).toBe(19);
    expect(catalog.isLoaded("vm-bfc")).toBe(false);
    expect(catalog.isLoaded("prop-brazier")).toBe(false);
    expect(catalog.isLoaded("vm-shield-saw")).toBe(true);
    expect(catalog.instantiate("vm-bfc")).toBeNull();

    catalog.dispose();
    scene.dispose();

    // Constructing against an already-disposed scene is a safe no-op
    const disposedCatalog = new HellbreakerModelCatalog(scene, {
      loader: createMockContainerLoader(),
    });
    expect(disposedCatalog.getTotalCount()).toBe(0);
    expect(await disposedCatalog.ensureAllLoaded()).toBe(0);
    expect(disposedCatalog.isLoaded("vm-shield-saw")).toBe(false);
    disposedCatalog.dispose();

    engine.dispose();
  });
});
