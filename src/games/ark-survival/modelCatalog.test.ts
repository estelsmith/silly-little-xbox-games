import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { ARK_MODEL_IDS, ArkModelCatalog } from "./modelCatalog.ts";

describe("ArkModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);

    expect(ARK_MODEL_IDS).toHaveLength(12);
    expect(catalog.getTotalCount()).toBe(12);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(0);

    for (const id of ARK_MODEL_IDS) {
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

    const catalog = new ArkModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(catalog.getLoadedCount()).toBe(12);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    for (const id of ARK_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getAssetSpec(id);
      const mat = spec ? materialBySource.get(spec.url) : undefined;
      expect(mat?.usePhysicalLightFalloff).toBe(false);
      const expectedLights = id === "palm-tree" ? 2 : 4;
      expect(mat?.maxSimultaneousLights).toBe(expectedLights);
    }

    const inst = catalog.instantiate("trex", { namePrefix: "test-rex" });
    expect(inst).not.toBeNull();
    for (const mesh of inst?.root.getChildMeshes(false) ?? []) {
      expect(mesh.isPickable).toBe(false);
    }
    inst?.dispose();

    // Idempotent disposal blocks further instantiation
    catalog.dispose();
    catalog.dispose();
    expect(catalog.instantiate("trex")).toBeNull();

    scene.dispose();
    engine.dispose();
  });

  it("handles disposal before async load completes without invoking onAllLoaded", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const resolvers: ((c: AssetContainer) => void)[] = [];
    const mockLoader = vi.fn(
      (_source: string | ArrayBufferView, _targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const catalog = new ArkModelCatalog(scene, { loader: mockLoader, onAllLoaded });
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

  it("guards loadAll() and instantiate() against scene.isDisposed during in-flight async loads", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const resolvers: ((c: AssetContainer) => void)[] = [];
    const mockLoader = vi.fn(
      (_source: string | ArrayBufferView, _targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const catalog = new ArkModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    expect(catalog.areModelsReady()).toBe(false);
    expect(resolvers).toHaveLength(12);

    // Resolve one model before scene disposal, then dispose the scene directly (without catalog.dispose())
    const firstDispose = vi.fn();
    resolvers[0]?.({
      materials: [],
      meshes: [],
      dispose: firstDispose,
    } as unknown as AssetContainer);
    await Promise.resolve();

    scene.dispose();
    expect(scene.isDisposed).toBe(true);
    expect(catalog.instantiate("dodo")).toBeNull();

    // Resolve all remaining in-flight promises after scene disposal
    const lateDisposes: ReturnType<typeof vi.fn>[] = [];
    for (let i = 1; i < resolvers.length; i += 1) {
      const disposeFn = vi.fn();
      lateDisposes.push(disposeFn);
      resolvers[i]?.({
        materials: [],
        meshes: [],
        dispose: disposeFn,
      } as unknown as AssetContainer);
    }

    // Flush microtasks so Promise.all settles
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(catalog.areModelsReady()).toBe(false);
    expect(onAllLoaded).not.toHaveBeenCalled();
    expect(catalog.instantiate("trex")).toBeNull();
    for (const disposeFn of lateDisposes) {
      expect(disposeFn).toHaveBeenCalledOnce();
    }

    catalog.dispose();
    engine.dispose();
  });

  it("does not start loads when constructed with an already-disposed scene", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.dispose();

    const mockLoader = vi.fn();
    const onAllLoaded = vi.fn();
    const catalog = new ArkModelCatalog(scene, { loader: mockLoader, onAllLoaded });

    expect(mockLoader).not.toHaveBeenCalled();
    expect(onAllLoaded).not.toHaveBeenCalled();
    expect(catalog.areModelsReady()).toBe(false);
    expect(catalog.getLoadedCount()).toBe(0);

    catalog.dispose();
    engine.dispose();
  });
});
