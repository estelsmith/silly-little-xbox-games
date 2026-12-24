import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { BAR_MODEL_IDS, BarModelCatalog } from "./modelCatalog.ts";

describe("BarModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new BarModelCatalog(scene);

    expect(catalog.totalCount).toBe(20);
    expect(BAR_MODEL_IDS).toHaveLength(20);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.loadedModelCount).toBe(0);

    for (const id of BAR_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(false);
      expect(catalog.instantiate(id)).toBeNull();
      const spec = catalog.getAssetSpec(id);
      expect(spec?.id).toBe(id);
      expect(spec?.triangles).toBeGreaterThan(0);
    }

    // Verify all 8 new Disco & Prison weapon/prop models are registered with valid bounds
    const newLevelModels = [
      "pimp-cane",
      "nunchucks",
      "police-baton",
      "cafeteria-tray",
      "dumbbell",
      "disco-ball",
      "dj-booth",
      "cafeteria-table",
    ] as const;
    for (const id of newLevelModels) {
      expect(BAR_MODEL_IDS).toContain(id);
      const spec = catalog.getAssetSpec(id);
      expect(spec?.bounds.width).toBeGreaterThan(0);
      expect(spec?.bounds.height).toBeGreaterThan(0);
      expect(spec?.bounds.depth).toBeGreaterThan(0);
    }

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads all 20 models with a mock container loader, normalizes PBR falloff, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const createdMaterials: PBRMaterial[] = [];

    const mockLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const mat = new PBRMaterial("mock-pbr", targetScene);
      mat.usePhysicalLightFalloff = true;
      createdMaterials.push(mat);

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

    const catalog = new BarModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    expect(catalog.loadedModelCount).toBe(20);
    expect(onAllLoaded).toHaveBeenCalledOnce();
    expect(createdMaterials).toHaveLength(20);
    for (const mat of createdMaterials) {
      expect(mat.usePhysicalLightFalloff).toBe(false);
      expect(mat.maxSimultaneousLights).toBe(4);
    }

    for (const id of BAR_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
    }

    const inst = catalog.instantiate("machete", { namePrefix: "test-machete" });
    expect(inst).not.toBeNull();
    for (const mesh of inst?.root.getChildMeshes(false) ?? []) {
      expect(mesh.isPickable).toBe(false);
    }
    inst?.dispose();

    // Idempotent dispose
    catalog.dispose();
    catalog.dispose();
    expect(catalog.instantiate("machete")).toBeNull();

    scene.dispose();
    engine.dispose();
  });

  it("handles disposal before async load completes without firing onAllLoaded", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const pendingResolvers: Array<(c: AssetContainer) => void> = [];
    const mockLoader = vi.fn(
      (_source: string | ArrayBufferView, _targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          pendingResolvers.push(resolve);
        }),
    );

    const catalog = new BarModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    expect(catalog.isReady()).toBe(false);

    catalog.dispose();
    for (const resolve of pendingResolvers) {
      const dummy = {
        materials: [],
        meshes: [],
        dispose: vi.fn(),
      } as unknown as AssetContainer;
      resolve(dummy);
    }

    await Promise.resolve();
    expect(onAllLoaded).not.toHaveBeenCalled();

    scene.dispose();
    engine.dispose();
  });
});
