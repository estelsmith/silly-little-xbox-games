import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { ARK_MODEL_IDS, ArkModelCatalog } from "./modelCatalog.ts";
import type { ArkModelId } from "./types.ts";

const METALLIC_LANDMARKS: ReadonlySet<ArkModelId> = new Set([
  "alien-obelisk",
  "supply-beacon",
  "refining-forge",
  "smithy",
  "metal-pick",
  "metal-hatchet",
]);

describe("ArkModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader and exposes all 35 model specs and glTF animations", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);

    expect(ARK_MODEL_IDS).toHaveLength(35);
    expect(catalog.getTotalCount()).toBe(35);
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

    // Verify compiled glTF keyframe animations on hero dinos
    expect(catalog.getAnimationNames("trex")).toContain("Roar");
    expect(catalog.getAnimationNames("dilophosaur")).toContain("FrillFlare");
    expect(catalog.getAnimationNames("pteranodon")).toContain("WingFlap");
    expect(catalog.getAnimationNames("raptor")).toContain("Stride");
    expect(catalog.getAnimationNames("trike")).toContain("Charge");
    expect(catalog.getAnimationNames("dodo")).toEqual([]);
    expect(catalog.getAnimationNames("unknown-id" as ArkModelId)).toEqual([]);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads all 35 models with a mock loader, enforces 4-light budgets, lifts metallic PBR response, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const materialBySource = new Map<string, PBRMaterial>();
    const emissiveBySource = new Map<string, PBRMaterial>();

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const mat = new PBRMaterial("mock-pbr", targetScene);
      mat.usePhysicalLightFalloff = true;
      mat.metallic = 0.85;
      mat.roughness = 0.18;
      mat.albedoColor = new Color3(0.03, 0.04, 0.05);
      mat.ambientColor = new Color3(0, 0, 0);
      const emissiveMat = new PBRMaterial("mock-emissive", targetScene);
      emissiveMat.emissiveColor = new Color3(0.2, 0.95, 0.75);
      emissiveMat.metallic = 0.1;
      emissiveMat.roughness = 0.15;

      const srcStr = typeof source === "string" ? source : "buf";
      materialBySource.set(srcStr, mat);
      emissiveBySource.set(srcStr, emissiveMat);

      const mesh = new Mesh("mock-mesh", targetScene);
      mesh.material = mat;
      mesh.isPickable = true;

      const container = {
        materials: [mat, emissiveMat],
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
          emissiveMat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new ArkModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(catalog.getLoadedCount()).toBe(35);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    for (const id of ARK_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getAssetSpec(id);
      const mat = spec ? materialBySource.get(spec.url) : undefined;
      const emMat = spec ? emissiveBySource.get(spec.url) : undefined;
      expect(mat?.usePhysicalLightFalloff).toBe(false);
      expect(mat?.maxSimultaneousLights).toBe(4);
      expect(mat?.isFrozen).toBe(false);

      if (id === "island-boulder") {
        // Sunlit coastal boulders keep high roughness so limestone facets never blow out neon-yellow
        expect(mat?.roughness).toBeGreaterThanOrEqual(0.88);
      }

      if (METALLIC_LANDMARKS.has(id)) {
        // Metallic landmarks, metal stations & tools get capped metallic, floored roughness & albedo lift
        expect(mat?.metallic).toBeLessThanOrEqual(0.36);
        expect(mat?.roughness).toBeGreaterThanOrEqual(0.36);
        expect(mat?.albedoColor.r).toBeGreaterThanOrEqual(0.11);
        expect(mat?.albedoColor.g).toBeGreaterThanOrEqual(0.14);
        expect(mat?.albedoColor.b).toBeGreaterThanOrEqual(0.19);
        expect(mat?.environmentIntensity).toBeGreaterThanOrEqual(1.25);
        // Pure emissive crystal/plasma materials stay untouched
        expect(emMat?.roughness).toBeCloseTo(0.15, 5);
      }
    }

    const inst = catalog.instantiate("trex", { namePrefix: "test-rex" });
    expect(inst).not.toBeNull();
    for (const mesh of inst?.root.getChildMeshes(false) ?? []) {
      expect(mesh.isPickable).toBe(false);
    }
    inst?.dispose();

    for (const newId of [
      "pteranodon",
      "stego",
      "anky",
      "carno",
      "megalodon",
      "wood-shelter",
      "mortar-pestle",
      "refining-forge",
      "smithy",
      "metal-pick",
      "metal-hatchet",
      "explorer-note",
    ] as const) {
      const newInst = catalog.instantiate(newId, { namePrefix: `test-${newId}` });
      expect(newInst).not.toBeNull();
      newInst?.dispose();
    }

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
    expect(resolvers).toHaveLength(35);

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

  it("normalizes thatch-hut straw luminance <= 0.72, unfreezes lit materials, softens island-boulder specular, and resyncs dynamic point lights", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const campfireLight = new PointLight("test-campfire-light", new Vector3(0, 2, 0), scene);
    campfireLight.setEnabled(false);

    const sourceMeshesByUrl = new Map<string, Mesh>();
    const matsByUrl = new Map<string, StandardMaterial>();

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const stdMat = new StandardMaterial("mock-std", targetScene);
      stdMat.diffuseColor = new Color3(0.95, 0.85, 0.55);
      stdMat.specularColor = new Color3(0.35, 0.35, 0.35);
      stdMat.specularPower = 32;
      stdMat.maxSimultaneousLights = 2;
      stdMat.freeze();

      const mesh = new Mesh("mock-source", targetScene);
      mesh.material = stdMat;
      // Simulate AssetContainer removing source mesh from scene.meshes
      targetScene.removeMesh(mesh);

      const srcStr = typeof source === "string" ? source : "buf";
      sourceMeshesByUrl.set(srcStr, mesh);
      matsByUrl.set(srcStr, stdMat);

      const container = {
        materials: [stdMat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const inst = mesh.createInstance(nameFn("Inst"));
          inst.parent = rootNode;
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              inst.dispose();
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          mesh.dispose();
          stdMat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new ArkModelCatalog(scene, { loader: mockLoader });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    const hutSpec = catalog.getAssetSpec("thatch-hut");
    const boulderSpec = catalog.getAssetSpec("island-boulder");
    const hutMat = hutSpec ? matsByUrl.get(hutSpec.url) : undefined;
    const boulderMat = boulderSpec ? matsByUrl.get(boulderSpec.url) : undefined;
    const hutSourceMesh = hutSpec ? sourceMeshesByUrl.get(hutSpec.url) : undefined;

    // Thatch hut materials are never frozen, support 4 lights, and clamp bright straw <= 0.72 max channel
    expect(hutMat?.isFrozen).toBe(false);
    expect(hutMat?.maxSimultaneousLights).toBe(4);
    expect(
      Math.max(
        hutMat?.diffuseColor.r ?? 0,
        hutMat?.diffuseColor.g ?? 0,
        hutMat?.diffuseColor.b ?? 0,
      ),
    ).toBeLessThanOrEqual(0.7201);
    expect(hutMat?.specularColor.r).toBeLessThanOrEqual(0.05);

    // Island boulder StandardMaterial specular is softened to prevent yellow daylight blowout
    expect(boulderMat?.isFrozen).toBe(false);
    expect(boulderMat?.maxSimultaneousLights).toBe(4);
    expect(boulderMat?.specularColor.r).toBeLessThanOrEqual(0.05);
    expect(boulderMat?.specularPower).toBe(12);

    // Instantiate thatch-hut while campfireLight is disabled -> source mesh lacks campfireLight
    const hutInst = catalog.instantiate("thatch-hut", { namePrefix: "hut-1" });
    expect(hutInst).not.toBeNull();
    expect(hutSourceMesh?.lightSources).not.toContain(campfireLight);

    // Enabling campfireLight alone skips AssetContainer meshes -> resyncContainerLights adds it cleanly
    campfireLight.setEnabled(true);
    expect(hutSourceMesh?.lightSources).not.toContain(campfireLight);
    catalog.resyncContainerLights(campfireLight);
    expect(hutSourceMesh?.lightSources).toContain(campfireLight);

    // Disabling campfireLight + resyncContainerLights removes it cleanly
    campfireLight.setEnabled(false);
    catalog.resyncContainerLights(campfireLight);
    expect(hutSourceMesh?.lightSources).not.toContain(campfireLight);

    // Full resync (no light arg) also picks up enabled lights
    campfireLight.setEnabled(true);
    catalog.resyncContainerLights();
    expect(hutSourceMesh?.lightSources).toContain(campfireLight);

    hutInst?.dispose();
    catalog.dispose();
    // Post-dispose resync is a safe no-op
    catalog.resyncContainerLights(campfireLight);
    campfireLight.dispose();
    scene.dispose();
    engine.dispose();
  });
});
