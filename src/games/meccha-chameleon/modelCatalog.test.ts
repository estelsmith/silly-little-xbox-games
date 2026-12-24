import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { MECCHA_MODEL_IDS, MecchaModelCatalog } from "./modelCatalog.ts";

describe("MecchaModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new MecchaModelCatalog(scene);

    expect(MECCHA_MODEL_IDS).toHaveLength(10);
    expect(catalog.getTotalModelCount()).toBe(10);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedModelCount()).toBe(0);

    for (const id of MECCHA_MODEL_IDS) {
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

  it("loads all 10 models with a mock loader, applies 4/2 light budgets, and instantiates cleanly", async () => {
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

    const catalog = new MecchaModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(catalog.getLoadedModelCount()).toBe(10);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    for (const id of MECCHA_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getAssetSpec(id);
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
});
