import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import {
  PRIMAL_MODEL_IDS,
  PrimalModelCatalog,
  MAX_CONCURRENT_MODEL_LOADS,
  TIER1_STARTUP_MODEL_IDS,
  type ProgressiveModelLoadOptions,
} from "./modelCatalog.ts";
import type { PrimalModelId } from "./types.ts";

const METALLIC_LANDMARKS: ReadonlySet<PrimalModelId> = new Set([
  "alien-obelisk",
  "supply-beacon",
  "refining-forge",
  "smithy",
  "metal-pick",
  "metal-hatchet",
  "metal-pike",
  "crossbow",
]);

describe("PrimalModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader and exposes all 41 model specs and glTF animations", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);

    expect(PRIMAL_MODEL_IDS).toHaveLength(41);
    expect(catalog.getTotalCount()).toBe(41);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(0);

    for (const id of PRIMAL_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(false);
      expect(catalog.instantiate(id)).toBeNull();
      const spec = catalog.getAssetSpec(id);
      expect(spec?.id).toBe(id);
      expect(spec?.triangles).toBeGreaterThan(0);
      expect(spec?.bounds.width).toBeGreaterThan(0);
      expect(spec?.bounds.height).toBeGreaterThan(0);
      expect(spec?.bounds.depth).toBeGreaterThan(0);
    }

    // Verify compiled glTF animation metadata stays well-formed (rigged dinos expose Attack/Idle/Walk; static props stay empty)
    for (const id of PRIMAL_MODEL_IDS) {
      const spec = catalog.getAssetSpec(id);
      expect(catalog.getAnimationNames(id)).toEqual(spec?.animations ?? []);
    }
    expect(catalog.getAnimationNames("dodo")).toEqual(["Attack", "Idle", "Walk"]);
    expect(catalog.getAnimationNames("survivor-hands")).toEqual([]);
    expect(catalog.getAnimationNames("survivor")).toEqual([
      "Attack",
      "Idle",
      "Ride",
      "Run",
      "Swim",
      "Walk",
    ]);
    expect(catalog.getAnimationNames("palm-tree")).toEqual([]);
    expect(catalog.getAnimationNames("unknown-id" as PrimalModelId)).toEqual([]);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads all 41 models with a mock loader, enforces 4-light budgets, lifts metallic PBR response, and instantiates cleanly", async () => {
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

    const catalog = new PrimalModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(catalog.getLoadedCount()).toBe(41);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    for (const id of PRIMAL_MODEL_IDS) {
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
        expect(mat?.environmentIntensity).toBeCloseTo(1.22, 2);
        // Pure emissive crystal/plasma materials stay untouched
        expect(emMat?.roughness).toBeCloseTo(0.15, 5);
      } else {
        expect(mat?.environmentIntensity).toBeCloseTo(1.12, 2);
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
      "field-journal",
      "survivor-hands",
      "survivor",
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

    const catalog = new PrimalModelCatalog(scene, { loader: mockLoader, onAllLoaded });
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

    const catalog = new PrimalModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    expect(catalog.areModelsReady()).toBe(false);
    expect(resolvers).toHaveLength(MAX_CONCURRENT_MODEL_LOADS);

    // Resolve one model before scene disposal, then dispose the scene directly (without catalog.dispose())
    const firstDispose = vi.fn();
    resolvers[0]?.({
      materials: [],
      meshes: [],
      dispose: firstDispose,
    } as unknown as AssetContainer);
    await vi.waitFor(() => {
      expect(resolvers).toHaveLength(MAX_CONCURRENT_MODEL_LOADS + 1);
    });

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

    // Flush microtasks so worker pool settles without starting additional queued models
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(catalog.areModelsReady()).toBe(false);
    expect(onAllLoaded).not.toHaveBeenCalled();
    expect(catalog.instantiate("trex")).toBeNull();
    expect(mockLoader).toHaveBeenCalledTimes(MAX_CONCURRENT_MODEL_LOADS + 1);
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
    const catalog = new PrimalModelCatalog(scene, { loader: mockLoader, onAllLoaded });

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

    const catalog = new PrimalModelCatalog(scene, { loader: mockLoader });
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

  it("preserves full UV-textured PBRMaterials (albedo, normal bump, ORM metallic, emissive) across all 41 models with balanced IBL and 4-light support", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const createdTextures: RawTexture[] = [];
    const matsByUrl = new Map<string, PBRMaterial>();

    const makeDummyTex = (name: string): RawTexture => {
      const tex = RawTexture.CreateRGBATexture(new Uint8Array([128, 128, 255, 255]), 1, 1, scene);
      tex.name = name;
      createdTextures.push(tex);
      return tex;
    };

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const pbr = new PBRMaterial(`tex-pbr-${srcStr}`, targetScene);
      pbr.albedoTexture = makeDummyTex(`albedo-${srcStr}`);
      pbr.bumpTexture = makeDummyTex(`bump-${srcStr}`);
      pbr.metallicTexture = makeDummyTex(`orm-${srcStr}`);
      pbr.emissiveTexture = makeDummyTex(`emissive-${srcStr}`);
      pbr.emissiveColor = new Color3(1, 1, 1);
      pbr.albedoColor = new Color3(1, 1, 1);
      pbr.metallic = 1;
      pbr.roughness = 1;
      pbr.maxSimultaneousLights = 2;
      pbr.freeze();

      const mesh = new Mesh(`tex-mesh-${srcStr}`, targetScene);
      mesh.material = pbr;
      matsByUrl.set(srcStr, pbr);

      const container = {
        materials: [pbr],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          mesh.dispose();
          pbr.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new PrimalModelCatalog(scene, { loader: mockLoader });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    for (const id of PRIMAL_MODEL_IDS) {
      const spec = catalog.getAssetSpec(id);
      const pbr = spec ? matsByUrl.get(spec.url) : undefined;
      expect(pbr).toBeInstanceOf(PBRMaterial);
      expect(pbr?.albedoTexture).not.toBeNull();
      expect(pbr?.bumpTexture).not.toBeNull();
      expect(pbr?.metallicTexture).not.toBeNull();
      expect(pbr?.emissiveTexture).not.toBeNull();
      expect(pbr?.isFrozen).toBe(false);
      expect(pbr?.maxSimultaneousLights).toBe(4);
      expect(pbr?.usePhysicalLightFalloff).toBe(false);
      // ORM metallic/roughness multipliers remain 1.0 when metallicTexture is present
      expect(pbr?.metallic).toBe(1);
      expect(pbr?.roughness).toBe(1);
      expect(pbr?.environmentIntensity).toBeGreaterThanOrEqual(1.05);
      expect(pbr?.environmentIntensity).toBeLessThanOrEqual(1.22);
      if (id === "thatch-hut") {
        expect(pbr?.albedoColor.r).toBeLessThanOrEqual(0.841);
      }
    }

    catalog.dispose();
    for (const tex of createdTextures) {
      tex.dispose();
    }
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t !== scene.environmentBRDFTexture)).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("bounds concurrent model loads to MAX_CONCURRENT_MODEL_LOADS (6) and loads all 41 models cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    let activeLoads = 0;
    let peakActiveLoads = 0;
    const pendingResolvers: (() => void)[] = [];

    const mockLoader = vi.fn((_source: string | ArrayBufferView, _targetScene: Scene) => {
      activeLoads += 1;
      peakActiveLoads = Math.max(peakActiveLoads, activeLoads);
      return new Promise<AssetContainer>((resolve) => {
        pendingResolvers.push(() => {
          activeLoads -= 1;
          resolve({
            materials: [],
            meshes: [],
            dispose: vi.fn(),
          } as unknown as AssetContainer);
        });
      });
    });

    const catalog = new PrimalModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    expect(MAX_CONCURRENT_MODEL_LOADS).toBe(6);
    expect(activeLoads).toBe(MAX_CONCURRENT_MODEL_LOADS);
    expect(peakActiveLoads).toBe(MAX_CONCURRENT_MODEL_LOADS);

    // Drain in-flight loads wave by wave and verify concurrency never exceeds 6
    let safetyTicks = 0;
    while (!catalog.areModelsReady() && safetyTicks < 100) {
      safetyTicks += 1;
      const batch = pendingResolvers.splice(0, pendingResolvers.length);
      for (const finish of batch) {
        finish();
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      expect(activeLoads).toBeLessThanOrEqual(MAX_CONCURRENT_MODEL_LOADS);
    }

    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(41);
    expect(mockLoader).toHaveBeenCalledTimes(41);
    expect(peakActiveLoads).toBeLessThanOrEqual(MAX_CONCURRENT_MODEL_LOADS);
    expect(peakActiveLoads).toBe(MAX_CONCURRENT_MODEL_LOADS);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("marks pure flame/plasma/core/holo textured PBR emissives unlit & frozen while keeping regular hide/metal PBR materials lit", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const createdTextures: RawTexture[] = [];
    const matsByName = new Map<string, PBRMaterial>();

    const makeDummyTex = (name: string): RawTexture => {
      const tex = RawTexture.CreateRGBATexture(new Uint8Array([180, 120, 60, 255]), 1, 1, scene);
      tex.name = name;
      createdTextures.push(tex);
      return tex;
    };

    const makeTexturedPbr = (
      name: string,
      targetScene: Scene,
      opts: {
        emissiveColor?: Color3;
        emissiveIntensity?: number;
        withEmissiveTexture?: boolean;
      } = {},
    ): PBRMaterial => {
      const mat = new PBRMaterial(name, targetScene);
      mat.albedoTexture = makeDummyTex(`${name}-albedo`);
      mat.bumpTexture = makeDummyTex(`${name}-bump`);
      mat.metallicTexture = makeDummyTex(`${name}-orm`);
      mat.albedoColor = new Color3(1, 1, 1);
      mat.metallic = 1;
      mat.roughness = 1;
      mat.maxSimultaneousLights = 2;
      if (opts.withEmissiveTexture) {
        mat.emissiveTexture = makeDummyTex(`${name}-emissive`);
      }
      if (opts.emissiveColor) {
        mat.emissiveColor = opts.emissiveColor;
      }
      if (typeof opts.emissiveIntensity === "number") {
        mat.emissiveIntensity = opts.emissiveIntensity;
      }
      matsByName.set(name, mat);
      return mat;
    };

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const mats: PBRMaterial[] = [];

      if (srcStr.includes("campfire")) {
        mats.push(
          makeTexturedPbr("CampfireFlameGold", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 2.15,
            withEmissiveTexture: true,
          }),
          makeTexturedPbr("CampfireFlameOrange", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 1.55,
            withEmissiveTexture: true,
          }),
          makeTexturedPbr("CampfireEmberBed", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 1.45,
            withEmissiveTexture: true,
          }),
        );
      } else if (srcStr.includes("alien-obelisk")) {
        mats.push(
          makeTexturedPbr("ObeliskCoreIce", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 3.6,
            withEmissiveTexture: true,
          }),
          makeTexturedPbr("ObeliskEmeraldPlasma", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 2.2,
            withEmissiveTexture: true,
          }),
          makeTexturedPbr("ObeliskHull", targetScene),
          makeTexturedPbr("CoreHullMetal", targetScene),
        );
      } else if (srcStr.includes("supply-beacon")) {
        mats.push(
          makeTexturedPbr("BeaconCoreCyan", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 2.3,
            withEmissiveTexture: true,
          }),
        );
      } else if (srcStr.includes("field-journal")) {
        mats.push(
          makeTexturedPbr("NoteHoloCyan", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 1.1,
            withEmissiveTexture: true,
          }),
        );
      } else if (srcStr.includes("refining-forge")) {
        mats.push(
          makeTexturedPbr("ForgeMoltenHearth", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 2.6,
            withEmissiveTexture: true,
          }),
          makeTexturedPbr("ForgeBrick", targetScene),
        );
      } else if (srcStr.includes("smithy")) {
        mats.push(
          makeTexturedPbr("SmithyHotIngot", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 2.2,
            withEmissiveTexture: true,
          }),
          makeTexturedPbr("SmithyIron", targetScene),
        );
      } else if (srcStr.includes("tranq-bow")) {
        mats.push(
          makeTexturedPbr("BowTranqTipGreen", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 2.4,
            withEmissiveTexture: true,
          }),
        );
      } else if (srcStr.includes("trex")) {
        mats.push(
          makeTexturedPbr("RexHide", targetScene),
          makeTexturedPbr("RexEyeFieryAmber", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 1.4,
            withEmissiveTexture: true,
          }),
        );
      } else if (srcStr.includes("survivor-hands")) {
        mats.push(
          makeTexturedPbr("CodexCrystalMat", targetScene, {
            emissiveColor: new Color3(1, 1, 1),
            emissiveIntensity: 3.4,
            withEmissiveTexture: true,
          }),
          makeTexturedPbr("SurvivorSkinMat", targetScene),
          makeTexturedPbr("CodexBezelMat", targetScene),
        );
      }

      const container = {
        materials: mats,
        meshes: [],
        dispose: () => {
          for (const mat of mats) {
            mat.dispose();
          }
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new PrimalModelCatalog(scene, { loader: mockLoader });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    // Pure emissive flame/plasma/core/holo/molten PBR materials become unlit & frozen
    // while retaining their emissive & albedo textures for bloom/glow
    for (const emissiveName of [
      "CampfireFlameGold",
      "CampfireFlameOrange",
      "ObeliskCoreIce",
      "ObeliskEmeraldPlasma",
      "BeaconCoreCyan",
      "NoteHoloCyan",
      "ForgeMoltenHearth",
      "SmithyHotIngot",
      "BowTranqTipGreen",
      "CodexCrystalMat",
    ]) {
      const mat = matsByName.get(emissiveName);
      expect(mat, emissiveName).toBeDefined();
      expect(mat?.unlit, emissiveName).toBe(true);
      expect(mat?.isFrozen, emissiveName).toBe(true);
      expect(mat?.albedoTexture, emissiveName).not.toBeNull();
      expect(mat?.emissiveTexture, emissiveName).not.toBeNull();
    }

    // Regular textured hide/metal/brick/eye surfaces (and non-emissive "CoreHullMetal") remain lit
    for (const litName of [
      "ObeliskHull",
      "CoreHullMetal",
      "ForgeBrick",
      "SmithyIron",
      "RexHide",
      "RexEyeFieryAmber",
      "CampfireEmberBed",
      "SurvivorSkinMat",
      "CodexBezelMat",
    ]) {
      const mat = matsByName.get(litName);
      expect(mat, litName).toBeDefined();
      expect(mat?.unlit, litName).toBe(false);
      expect(mat?.isFrozen, litName).toBe(false);
      expect(mat?.maxSimultaneousLights, litName).toBe(4);
      expect(mat?.albedoTexture, litName).not.toBeNull();
      expect(mat?.bumpTexture, litName).not.toBeNull();
      expect(mat?.metallicTexture, litName).not.toBeNull();
    }

    catalog.dispose();
    for (const tex of createdTextures) {
      tex.dispose();
    }
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t !== scene.environmentBRDFTexture)).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("preserves single-mesh Hunyuan3D KTX2-style PBRMaterials (albedo, ORM metallic, bump, ambient) with 0 animationGroups and crisp IBL (1.12 organic / 1.22 metallic)", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const createdTextures: RawTexture[] = [];
    const matsByUrl = new Map<string, PBRMaterial>();

    const makeDummyTex = (name: string): RawTexture => {
      const tex = RawTexture.CreateRGBATexture(new Uint8Array([180, 160, 140, 255]), 1, 1, scene);
      tex.name = name;
      createdTextures.push(tex);
      return tex;
    };

    const hunyuanLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const pbr = new PBRMaterial("Material_0", targetScene);
      pbr.albedoTexture = makeDummyTex(`ktx2-albedo-${srcStr}`);
      pbr.metallicTexture = makeDummyTex(`ktx2-orm-${srcStr}`);
      pbr.bumpTexture = makeDummyTex(`ktx2-normal-${srcStr}`);
      pbr.ambientTexture = makeDummyTex(`ktx2-ao-${srcStr}`);
      pbr.albedoColor = new Color3(1, 1, 1);
      pbr.metallic = 1;
      pbr.roughness = 1;
      pbr.useRoughnessFromMetallicTextureGreen = true;
      pbr.useMetallnessFromMetallicTextureBlue = true;
      pbr.useAmbientOcclusionFromMetallicTextureRed = true;
      matsByUrl.set(srcStr, pbr);

      const sourceMesh = new Mesh("Dino_Body", targetScene);
      sourceMesh.material = pbr;
      sourceMesh.isPickable = true;
      targetScene.removeMesh(sourceMesh);

      const container = {
        materials: [pbr],
        meshes: [sourceMesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("__root__"), targetScene);
          const inst = sourceMesh.createInstance(nameFn("Dino_Body"));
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
          sourceMesh.dispose();
          pbr.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new PrimalModelCatalog(scene, { loader: hunyuanLoader });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(catalog.getLoadedCount()).toBe(41);

    for (const id of PRIMAL_MODEL_IDS) {
      const spec = catalog.getAssetSpec(id);
      const pbr = spec ? matsByUrl.get(spec.url) : undefined;
      expect(pbr, id).toBeInstanceOf(PBRMaterial);
      expect(pbr?.albedoTexture, id).not.toBeNull();
      expect(pbr?.metallicTexture, id).not.toBeNull();
      expect(pbr?.bumpTexture, id).not.toBeNull();
      expect(pbr?.ambientTexture, id).not.toBeNull();
      expect(pbr?.metallic, id).toBe(1);
      expect(pbr?.roughness, id).toBe(1);
      expect(pbr?.maxSimultaneousLights, id).toBe(4);
      expect(pbr?.unlit, id).toBe(false);
      expect(pbr?.isFrozen, id).toBe(false);
      expect(pbr?.environmentIntensity, id).toBeCloseTo(
        METALLIC_LANDMARKS.has(id) ? 1.22 : 1.12,
        2,
      );
    }

    // Single-mesh Hunyuan3D instances with 0 animationGroups instantiate and dispose cleanly
    for (const id of ["trex", "alien-obelisk", "stone-pick", "tranq-bow"] as const) {
      const inst = catalog.instantiate(id, { namePrefix: `hunyuan-${id}` });
      expect(inst).not.toBeNull();
      expect(inst?.animationGroups).toEqual([]);
      expect(inst?.root.getChildMeshes(false)).toHaveLength(1);
      expect(inst?.root.getChildMeshes(false)[0]?.isPickable).toBe(false);
      inst?.dispose();
    }

    catalog.dispose();
    for (const tex of createdTextures) {
      tex.dispose();
    }
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t !== scene.environmentBRDFTexture)).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("defers loading when autoLoad is false and streams all 41 models in bounded batches with frame yields and monotonic progress", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    let activeLoads = 0;
    let peakActiveLoads = 0;
    const matsByUrl = new Map<string, PBRMaterial>();
    const meshesByUrl = new Map<string, Mesh>();

    const mockLoader = vi.fn(
      (source: string | ArrayBufferView, targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          activeLoads += 1;
          peakActiveLoads = Math.max(peakActiveLoads, activeLoads);
          queueMicrotask(() => {
            const srcStr = typeof source === "string" ? source : "buf";
            const mat = new PBRMaterial(`prog-pbr-${srcStr}`, targetScene);
            mat.usePhysicalLightFalloff = true;
            mat.maxSimultaneousLights = 2;
            const mesh = new Mesh(`prog-mesh-${srcStr}`, targetScene);
            mesh.material = mat;
            mesh.isPickable = true;
            matsByUrl.set(srcStr, mat);
            meshesByUrl.set(srcStr, mesh);
            activeLoads -= 1;
            resolve({
              materials: [mat],
              meshes: [mesh],
              dispose: () => {
                mesh.dispose();
                mat.dispose();
              },
            } as unknown as AssetContainer);
          });
        }),
    );

    const catalog = new PrimalModelCatalog(scene, {
      loader: mockLoader,
      onAllLoaded,
      autoLoad: false,
    });

    // Zero loads start until loadProgressive() is explicitly invoked
    expect(mockLoader).not.toHaveBeenCalled();
    expect(catalog.areModelsReady()).toBe(false);
    expect(catalog.getLoadedCount()).toBe(0);
    expect(onAllLoaded).not.toHaveBeenCalled();

    const progressEvents: { loaded: number; total: number; id: PrimalModelId }[] = [];
    const yieldFrame = vi.fn(() => Promise.resolve());
    const options: ProgressiveModelLoadOptions = {
      batchSize: 3,
      yieldFrame,
      onModelLoaded: (loaded, total, id) => {
        progressEvents.push({ loaded, total, id });
      },
    };

    const ok = await catalog.loadProgressive(options);

    expect(ok).toBe(true);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(41);
    expect(mockLoader).toHaveBeenCalledTimes(41);
    expect(peakActiveLoads).toBe(3);
    expect(yieldFrame).toHaveBeenCalledTimes(Math.ceil(41 / 3) - 1);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    expect(progressEvents).toHaveLength(41);
    const reportedIds = new Set<PrimalModelId>();
    for (let i = 0; i < progressEvents.length; i += 1) {
      const ev = progressEvents[i];
      expect(ev?.loaded).toBe(i + 1);
      expect(ev?.total).toBe(41);
      if (ev) {
        reportedIds.add(ev.id);
      }
    }
    expect(reportedIds.size).toBe(41);

    for (const id of PRIMAL_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getAssetSpec(id);
      const mat = spec ? matsByUrl.get(spec.url) : undefined;
      const mesh = spec ? meshesByUrl.get(spec.url) : undefined;
      expect(mat?.usePhysicalLightFalloff).toBe(false);
      expect(mat?.maxSimultaneousLights).toBe(4);
      expect(mesh?.isPickable).toBe(false);
    }

    // Calling loadProgressive() again once ready is an idempotent no-op
    const secondOk = await catalog.loadProgressive(options);
    expect(secondOk).toBe(true);
    expect(mockLoader).toHaveBeenCalledTimes(41);
    expect(yieldFrame).toHaveBeenCalledTimes(Math.ceil(41 / 3) - 1);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    catalog.dispose();
    expect(await catalog.loadProgressive(options)).toBe(false);
    scene.dispose();
    engine.dispose();
  });

  it("deduplicates concurrent loadProgressive() calls into a single in-flight run", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const pendingResolvers: (() => void)[] = [];

    const mockLoader = vi.fn(
      (_source: string | ArrayBufferView, _targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          pendingResolvers.push(() => {
            resolve({
              materials: [],
              meshes: [],
              dispose: vi.fn(),
            } as unknown as AssetContainer);
          });
        }),
    );

    const catalog = new PrimalModelCatalog(scene, {
      loader: mockLoader,
      onAllLoaded,
      autoLoad: false,
    });

    const p1 = catalog.loadProgressive({ batchSize: 3 });
    const p2 = catalog.loadProgressive({ batchSize: 3 });

    expect(mockLoader).toHaveBeenCalledTimes(3);

    let safetyTicks = 0;
    while (pendingResolvers.length > 0 && safetyTicks < 50) {
      safetyTicks += 1;
      const batch = pendingResolvers.splice(0, pendingResolvers.length);
      for (const resolve of batch) {
        resolve();
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }

    const results = await Promise.all([p1, p2]);
    expect(results).toEqual([true, true]);
    expect(mockLoader).toHaveBeenCalledTimes(41);
    expect(catalog.areModelsReady()).toBe(true);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("cancels loadProgressive() cleanly and returns false when disposed mid-batch or during yieldFrame", async () => {
    // Case A: disposed while an in-flight batch is awaiting loader promises
    {
      const engine = new NullEngine();
      const scene = new Scene(engine);
      const onAllLoaded = vi.fn();
      const onModelLoaded = vi.fn();
      const yieldFrame = vi.fn(() => Promise.resolve());
      const resolvers: ((container: AssetContainer) => void)[] = [];

      const mockLoader = vi.fn(
        (_source: string | ArrayBufferView, _targetScene: Scene) =>
          new Promise<AssetContainer>((resolve) => {
            resolvers.push(resolve);
          }),
      );

      const catalog = new PrimalModelCatalog(scene, {
        loader: mockLoader,
        onAllLoaded,
        autoLoad: false,
      });

      const loadPromise = catalog.loadProgressive({
        batchSize: 3,
        yieldFrame,
        onModelLoaded,
      });
      expect(resolvers).toHaveLength(3);

      catalog.dispose();
      const lateDisposes: ReturnType<typeof vi.fn>[] = [];
      for (const resolve of resolvers) {
        const disposeFn = vi.fn();
        lateDisposes.push(disposeFn);
        resolve({
          materials: [],
          meshes: [],
          dispose: disposeFn,
        } as unknown as AssetContainer);
      }

      const ok = await loadPromise;
      expect(ok).toBe(false);
      expect(catalog.areModelsReady()).toBe(false);
      expect(mockLoader).toHaveBeenCalledTimes(3);
      expect(yieldFrame).not.toHaveBeenCalled();
      expect(onModelLoaded).not.toHaveBeenCalled();
      expect(onAllLoaded).not.toHaveBeenCalled();
      for (const disposeFn of lateDisposes) {
        expect(disposeFn).toHaveBeenCalledOnce();
      }

      scene.dispose();
      engine.dispose();
    }

    // Case B: disposed inside yieldFrame() between batches
    {
      const engine = new NullEngine();
      const scene = new Scene(engine);
      const onAllLoaded = vi.fn();
      const onModelLoaded = vi.fn();

      const mockLoader = vi.fn(() =>
        Promise.resolve({
          materials: [],
          meshes: [],
          dispose: vi.fn(),
        } as unknown as AssetContainer),
      );

      const catalog = new PrimalModelCatalog(scene, {
        loader: mockLoader,
        onAllLoaded,
        autoLoad: false,
      });

      const yieldFrame = vi.fn(() => {
        catalog.dispose();
        return Promise.resolve();
      });

      const ok = await catalog.loadProgressive({
        batchSize: 3,
        yieldFrame,
        onModelLoaded,
      });

      expect(ok).toBe(false);
      expect(catalog.areModelsReady()).toBe(false);
      expect(mockLoader).toHaveBeenCalledTimes(3);
      expect(onModelLoaded).toHaveBeenCalledTimes(3);
      expect(yieldFrame).toHaveBeenCalledOnce();
      expect(onAllLoaded).not.toHaveBeenCalled();

      scene.dispose();
      engine.dispose();
    }
  });

  it("completes loadProgressive() cleanly on headless NullEngine without a mock loader and honors disposal during yieldFrame", async () => {
    // Normal headless completion
    {
      const engine = new NullEngine();
      const scene = new Scene(engine);
      const onAllLoaded = vi.fn();
      const yieldFrame = vi.fn(() => Promise.resolve());

      const catalog = new PrimalModelCatalog(scene, {
        autoLoad: false,
        onAllLoaded,
      });

      expect(catalog.areModelsReady()).toBe(false);
      expect(onAllLoaded).not.toHaveBeenCalled();

      const ok = await catalog.loadProgressive({ yieldFrame });
      expect(ok).toBe(true);
      expect(catalog.areModelsReady()).toBe(true);
      expect(yieldFrame).toHaveBeenCalledOnce();
      expect(onAllLoaded).toHaveBeenCalledOnce();

      // Idempotent second call
      expect(await catalog.loadProgressive({ yieldFrame })).toBe(true);
      expect(yieldFrame).toHaveBeenCalledOnce();
      expect(onAllLoaded).toHaveBeenCalledOnce();

      catalog.dispose();
      scene.dispose();
      engine.dispose();
    }

    // Headless disposed during yieldFrame
    {
      const engine = new NullEngine();
      const scene = new Scene(engine);
      const onAllLoaded = vi.fn();

      const catalog = new PrimalModelCatalog(scene, {
        autoLoad: false,
        onAllLoaded,
      });

      const ok = await catalog.loadProgressive({
        yieldFrame: () => {
          catalog.dispose();
          return Promise.resolve();
        },
      });
      expect(ok).toBe(false);
      expect(catalog.areModelsReady()).toBe(false);
      expect(onAllLoaded).not.toHaveBeenCalled();

      scene.dispose();
      engine.dispose();
    }
  });

  it("clamps invalid batchSize values and completes progressively even if an individual model fails to load", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const progressLoaded: number[] = [];

    let callIndex = 0;
    const mockLoader = vi.fn(() => {
      callIndex += 1;
      if (callIndex === 1) {
        return Promise.reject(new Error("simulated fetch failure"));
      }
      return Promise.resolve({
        materials: [],
        meshes: [],
        dispose: vi.fn(),
      } as unknown as AssetContainer);
    });

    const catalog = new PrimalModelCatalog(scene, {
      loader: mockLoader,
      onAllLoaded,
      autoLoad: false,
    });

    const ok = await catalog.loadProgressive({
      batchSize: Number.NaN,
      onModelLoaded: (loaded) => {
        progressLoaded.push(loaded);
      },
    });

    expect(ok).toBe(true);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(40);
    expect(progressLoaded).toHaveLength(40);
    expect(progressLoaded[0]).toBe(1);
    expect(progressLoaded[39]).toBe(40);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("supports two-tier sliding-window streaming (ids + concurrency) and on-demand prioritize()", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    let activeLoads = 0;
    let peakActiveLoads = 0;
    const loadOrder: string[] = [];
    const resolvers = new Map<string, () => void>();

    const mockLoader = vi.fn(
      (source: string | ArrayBufferView, _targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          const url = typeof source === "string" ? source : "";
          loadOrder.push(url);
          activeLoads += 1;
          peakActiveLoads = Math.max(peakActiveLoads, activeLoads);
          resolvers.set(url, () => {
            activeLoads -= 1;
            resolve({
              materials: [],
              meshes: [],
              dispose: vi.fn(),
            } as unknown as AssetContainer);
          });
        }),
    );

    const catalog = new PrimalModelCatalog(scene, {
      loader: mockLoader,
      onAllLoaded,
      autoLoad: false,
    });

    const flushAll = async (): Promise<void> => {
      let safety = 0;
      while (resolvers.size > 0 && safety < 60) {
        safety += 1;
        const entries = Array.from(resolvers.entries());
        resolvers.clear();
        for (const [, done] of entries) {
          done();
        }
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
      }
    };

    // Tier 1: load only the 12 critical startup models with sliding-window concurrency 6
    const tier1Promise = catalog.loadProgressive({
      ids: TIER1_STARTUP_MODEL_IDS,
      concurrency: 6,
    });

    expect(peakActiveLoads).toBe(6);
    await flushAll();

    expect(await tier1Promise).toBe(true);
    expect(catalog.getLoadedCount()).toBe(TIER1_STARTUP_MODEL_IDS.length);
    expect(catalog.areModelsReady()).toBe(false);
    expect(onAllLoaded).not.toHaveBeenCalled();
    expect(catalog.getRemainingIds()).toHaveLength(
      PRIMAL_MODEL_IDS.length - TIER1_STARTUP_MODEL_IDS.length,
    );

    // Tier 2: stream remaining models with concurrency 2 and prioritize "survivor" to the front
    loadOrder.length = 0;
    peakActiveLoads = 0;
    const survivorUrl = catalog.getAssetSpec("survivor")?.url ?? "";
    const tier2Promise = catalog.loadProgressive({ concurrency: 2 });
    expect(peakActiveLoads).toBe(2);
    catalog.prioritize("survivor");

    await flushAll();

    expect(await tier2Promise).toBe(true);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(PRIMAL_MODEL_IDS.length);
    expect(onAllLoaded).toHaveBeenCalledOnce();
    // "survivor" is last in PRIMAL_MODEL_IDS, so prioritize() must pull it ahead into the 3rd slot
    expect(loadOrder.indexOf(survivorUrl)).toBe(2);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
