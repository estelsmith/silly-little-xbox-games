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
});
