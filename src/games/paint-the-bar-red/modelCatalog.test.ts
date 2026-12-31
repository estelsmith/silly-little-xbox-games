import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi, type MockInstance } from "vitest";
import { installCanvasMock } from "../../../tests/helpers/canvasMock.ts";
import { WEAPON_IDS } from "./config.ts";
import { buildLevelEnvironment } from "./levelEnvironments.ts";
import { DISCO_LEVEL, getLevelDefinition, PRISON_LEVEL } from "./levels.ts";
import { BAR_MODEL_IDS, BarModelCatalog, LEVEL_MODEL_IDS } from "./modelCatalog.ts";

describe("BarModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new BarModelCatalog(scene);

    expect(catalog.getTotalCount()).toBe(28);
    expect(BAR_MODEL_IDS).toHaveLength(28);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(0);

    for (const id of BAR_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(false);
      expect(catalog.instantiate(id)).toBeNull();
      const spec = catalog.getSpec(id)?.asset;
      expect(spec?.id).toBe(id);
      expect(spec?.triangles).toBeGreaterThan(0);
    }

    // Verify all 8 new parity weapon & hero prop models are registered with valid bounds
    const newParityModels = [
      "broken-cue",
      "wood-leg",
      "shotgun",
      "pistol",
      "jukebox",
      "beer-mug",
      "liquor-rack",
      "dartboard",
    ] as const;
    for (const id of newParityModels) {
      expect(BAR_MODEL_IDS).toContain(id);
      const spec = catalog.getSpec(id)?.asset;
      expect(spec?.bounds.width).toBeGreaterThan(0);
      expect(spec?.bounds.height).toBeGreaterThan(0);
      expect(spec?.bounds.depth).toBeGreaterThan(0);
    }

    // Verify every BarModelId is assigned to at least one scenario in LEVEL_MODEL_IDS
    const coveredByLevels = new Set([
      ...LEVEL_MODEL_IDS["biker-bar"],
      ...LEVEL_MODEL_IDS.disco,
      ...LEVEL_MODEL_IDS.prison,
    ]);
    for (const id of BAR_MODEL_IDS) {
      expect(coveredByLevels.has(id)).toBe(true);
    }

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads all 28 models with a mock container loader, sets 6-light cap on weapons & shadow-receiving landmarks vs 4-light cap on secondary props, normalizes PBR falloff & IBL, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const createdBySource = new Map<string, PBRMaterial>();

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const mat = new PBRMaterial("mock-pbr", targetScene);
      mat.usePhysicalLightFalloff = true;
      createdBySource.set(typeof source === "string" ? source : "buf", mat);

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

    expect(catalog.getLoadedCount()).toBe(28);
    expect(onAllLoaded).toHaveBeenCalledOnce();
    expect(createdBySource.size).toBe(28);

    const sixLightIdSet = new Set<string>([
      ...WEAPON_IDS.filter((id) => id !== "fists"),
      "pool-table",
      "dj-booth",
      "cafeteria-table",
      "jukebox",
      "liquor-rack",
    ]);
    for (const id of BAR_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getSpec(id)?.asset;
      const mat = spec ? createdBySource.get(spec.url) : undefined;
      expect(mat).toBeDefined();
      expect(mat?.usePhysicalLightFalloff).toBe(false);
      expect(mat?.environmentIntensity).toBeGreaterThanOrEqual(1.0);
      expect(mat?.maxSimultaneousLights).toBe(sixLightIdSet.has(id) ? 6 : 4);
      expect(mat?.isFrozen).toBe(true);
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

  it("lazily loads level-exclusive models per active level, works with StandardMaterial, and disposes inactive exclusives", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const disposedUrls: string[] = [];
    const createdStdMats: StandardMaterial[] = [];

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const mat = new StandardMaterial("mock-std", targetScene);
      createdStdMats.push(mat);
      const mesh = new Mesh("mock-mesh", targetScene);
      mesh.material = mat;
      const srcStr = typeof source === "string" ? source : "buf";
      const container = {
        materials: [mat],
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
          disposedUrls.push(srcStr);
          mesh.dispose();
          mat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new BarModelCatalog(scene, {
      loader: mockLoader,
      initialLevelId: "biker-bar",
      onAllLoaded,
    });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    expect(catalog.getTotalCount()).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(catalog.getLoadedCount()).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(catalog.isLoaded("moose-head")).toBe(true);
    expect(catalog.isLoaded("jukebox")).toBe(true);
    expect(catalog.isLoaded("shotgun")).toBe(true);
    expect(catalog.isLoaded("disco-ball")).toBe(false);
    expect(catalog.isLoaded("cafeteria-table")).toBe(false);
    expect(catalog.isLoaded("pistol")).toBe(false);
    for (const mat of createdStdMats) {
      expect(mat.isFrozen).toBe(true);
    }

    // Switch to Disco -> disposes biker-bar exclusives & loads Disco exclusives (keeping shared beer-mug/liquor-rack)
    catalog.setActiveLevel("disco");
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    expect(catalog.isLoaded("moose-head")).toBe(false);
    expect(catalog.isLoaded("pool-table")).toBe(false);
    expect(catalog.isLoaded("jukebox")).toBe(false);
    expect(catalog.isLoaded("dartboard")).toBe(false);
    expect(catalog.isLoaded("disco-ball")).toBe(true);
    expect(catalog.isLoaded("dj-booth")).toBe(true);
    expect(catalog.isLoaded("pimp-cane")).toBe(true);
    expect(catalog.isLoaded("liquor-rack")).toBe(true);
    expect(catalog.getLoadedCount()).toBe(LEVEL_MODEL_IDS.disco.length);
    expect(disposedUrls.length).toBeGreaterThanOrEqual(5);

    // Switch to Prison -> disposes Disco exclusives & loads Prison exclusives (including shotgun & pistol)
    catalog.setActiveLevel("prison");
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    expect(catalog.isLoaded("disco-ball")).toBe(false);
    expect(catalog.isLoaded("liquor-rack")).toBe(false);
    expect(catalog.isLoaded("cafeteria-table")).toBe(true);
    expect(catalog.isLoaded("police-baton")).toBe(true);
    expect(catalog.isLoaded("shotgun")).toBe(true);
    expect(catalog.isLoaded("pistol")).toBe(true);
    expect(catalog.getLoadedCount()).toBe(LEVEL_MODEL_IDS.prison.length);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("normalizes retained shared models and clears isPickable across async level-switch races (P1-3)", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const pendingByUrl = new Map<string, Array<(c: AssetContainer) => void>>();
    const recordsByUrl = new Map<string, { mat: PBRMaterial; mesh: Mesh; disposed: boolean }>();

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const url = typeof source === "string" ? source : "buf";
      return new Promise<AssetContainer>((resolve) => {
        const list = pendingByUrl.get(url) ?? [];
        list.push(resolve);
        pendingByUrl.set(url, list);
      }).then(() => {
        const mat = new PBRMaterial(`race-pbr-${url}`, targetScene);
        mat.usePhysicalLightFalloff = true;
        mat.environmentIntensity = 0.25;
        const mesh = new Mesh(`race-mesh-${url}`, targetScene);
        mesh.material = mat;
        mesh.isPickable = true;
        const rec = { mat, mesh, disposed: false };
        recordsByUrl.set(url, rec);

        return {
          materials: [mat],
          meshes: [mesh],
          instantiateModelsToScene: (nameFn: (n: string) => string) => {
            const rootNode = new TransformNode(nameFn("Root"), targetScene);
            const childMesh = new Mesh(nameFn("Child"), targetScene);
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
            rec.disposed = true;
            mesh.dispose();
            mat.dispose();
          },
        } as unknown as AssetContainer;
      });
    });

    const catalog = new BarModelCatalog(scene, {
      loader: mockLoader,
      initialLevelId: "biker-bar",
    });

    // Switch rapidly to Disco while all Biker Bar loads (including shared beer-bottle) are still pending
    catalog.setActiveLevel("disco");

    // Resolve every queued load (both generation-1 and generation-2 promises)
    const resolveAllPending = (): void => {
      for (const [, resolvers] of pendingByUrl) {
        while (resolvers.length > 0) {
          const resolve = resolvers.shift();
          resolve?.({} as AssetContainer);
        }
      }
    };
    resolveAllPending();

    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    // Shared model (beer-bottle) was retained across the generation switch AND must be normalized + non-pickable
    const bottleUrl = catalog.getSpec("beer-bottle")?.asset.url ?? "";
    const bottleRec = recordsByUrl.get(bottleUrl);
    expect(bottleRec).toBeDefined();
    expect(bottleRec?.disposed).toBe(false);
    expect(bottleRec?.mat.usePhysicalLightFalloff).toBe(false);
    expect(bottleRec?.mat.environmentIntensity).toBeGreaterThanOrEqual(1.0);
    expect(bottleRec?.mat.isFrozen).toBe(true);
    expect(bottleRec?.mesh.isPickable).toBe(false);
    expect(catalog.isLoaded("beer-bottle")).toBe(true);

    // Biker-bar exclusive (moose-head) must have been disposed cleanly on generation mismatch
    const mooseUrl = catalog.getSpec("moose-head")?.asset.url ?? "";
    expect(recordsByUrl.get(mooseUrl)?.disposed).toBe(true);
    expect(catalog.isLoaded("moose-head")).toBe(false);

    // Switching back to Biker Bar reloads moose-head and normalizes the fresh container
    catalog.setActiveLevel("biker-bar");
    resolveAllPending();
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    const reloadedMoose = recordsByUrl.get(mooseUrl);
    expect(reloadedMoose?.disposed).toBe(false);
    expect(reloadedMoose?.mat.usePhysicalLightFalloff).toBe(false);
    expect(reloadedMoose?.mat.isFrozen).toBe(true);
    expect(reloadedMoose?.mesh.isPickable).toBe(false);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("shares hardware InstancedMesh without cloning materials on shadow-receiving static landmarks (P1-4)", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const instantiateCalls: Array<{ url: string; doNotInstantiate: boolean | undefined }> = [];
    const cloneSpies: Array<MockInstance<PBRMaterial["clone"]>> = [];

    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const url = typeof source === "string" ? source : "buf";
      const mat = new PBRMaterial(`inst-pbr-${url}`, targetScene);
      const cloneSpy = vi.spyOn(mat, "clone");
      cloneSpies.push(cloneSpy);
      const mesh = new Mesh(`inst-mesh-${url}`, targetScene);
      mesh.material = mat;

      const container = {
        materials: [mat],
        meshes: [mesh],
        instantiateModelsToScene: (
          nameFn: (n: string) => string,
          _cloneMaterials?: boolean,
          options?: { doNotInstantiate?: boolean },
        ) => {
          instantiateCalls.push({ url, doNotInstantiate: options?.doNotInstantiate });
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const childMesh = new Mesh(nameFn("Child"), targetScene);
          childMesh.parent = rootNode;
          childMesh.material = mat;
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

    const catalog = new BarModelCatalog(scene, {
      loader: mockLoader,
      initialLevelId: "prison",
    });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    // Prison spawns 6 shadow-receiving cafeteria tables; all 6 must use hardware instancing (doNotInstantiate: false)
    const prisonEnv = buildLevelEnvironment(PRISON_LEVEL, scene, catalog);
    const cafeteriaUrl = catalog.getSpec("cafeteria-table")?.asset.url ?? "";
    const cafeteriaCalls = instantiateCalls.filter((c) => c.url === cafeteriaUrl);
    expect(cafeteriaCalls).toHaveLength(6);
    for (const call of cafeteriaCalls) {
      expect(call.doNotInstantiate).toBe(false);
    }
    prisonEnv.dispose();

    // Switch to Biker Bar: 2 pool tables + 2 liquor racks + 1 jukebox all share instancing with 0 material clones
    instantiateCalls.length = 0;
    catalog.setActiveLevel("biker-bar");
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    const barEnv = buildLevelEnvironment(getLevelDefinition("biker-bar"), scene, catalog);
    const poolUrl = catalog.getSpec("pool-table")?.asset.url ?? "";
    const rackUrl = catalog.getSpec("liquor-rack")?.asset.url ?? "";
    const poolCalls = instantiateCalls.filter((c) => c.url === poolUrl);
    const rackCalls = instantiateCalls.filter((c) => c.url === rackUrl);
    expect(poolCalls).toHaveLength(2);
    expect(rackCalls).toHaveLength(2);
    for (const call of [...poolCalls, ...rackCalls]) {
      expect(call.doNotInstantiate).toBe(false);
    }
    for (const spy of cloneSpies) {
      expect(spy).not.toHaveBeenCalled();
    }

    barEnv.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("caps Disco active lights at <= 6 when Berserk + FX flash activate and dirties frozen maxLights: 6 materials cleanly (P1-1)", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    // Core 4 always-active lights + 2 disabled transient FX lights matching BarWorldRenderer
    new HemisphericLight("bar-hemi", new Vector3(0, 1, 0), scene);
    new DirectionalLight("bar-key", new Vector3(0, -1, 0), scene);
    new PointLight("bar-warm-light", new Vector3(0, 4, 0), scene);
    new PointLight("bar-zone-accent", new Vector3(0, 3, -2), scene);
    const berserkLight = new PointLight("bar-berserk-fx-light", new Vector3(0, 2, 0), scene);
    berserkLight.setEnabled(false);
    const fxFlashLight = new PointLight("bar-fx-flash-light", new Vector3(0, 2, 0), scene);
    fxFlashLight.setEnabled(false);

    const pbrByUrl = new Map<string, PBRMaterial>();
    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const url = typeof source === "string" ? source : "buf";
      const mat = new PBRMaterial(`fx-pbr-${url}`, targetScene);
      pbrByUrl.set(url, mat);
      const mesh = CreateBox(`fx-mesh-${url}`, { size: 0.5 }, targetScene);
      mesh.material = mat;
      return Promise.resolve({
        materials: [mat],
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
          mat.dispose();
        },
      } as unknown as AssetContainer);
    });

    const catalog = new BarModelCatalog(scene, {
      loader: mockLoader,
      initialLevelId: "disco",
    });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    const discoEnv = buildLevelEnvironment(DISCO_LEVEL, scene, catalog);
    const enabledCount = (): number => scene.lights.filter((l) => l.isEnabled()).length;
    const bounceLight = scene.getLightByName("disco-led-bounce-light");
    expect(bounceLight).not.toBeNull();
    expect(bounceLight?.isEnabled()).toBe(true);
    expect(enabledCount()).toBe(5);

    const floorMat = scene.getMaterialByName("disco-floor-surround");
    const ceilMat = scene.getMaterialByName("disco-ceil-dark");
    const djMat = pbrByUrl.get(catalog.getSpec("dj-booth")?.asset.url ?? "");
    const ballMat = pbrByUrl.get(catalog.getSpec("disco-ball")?.asset.url ?? "");
    expect(floorMat?.isFrozen).toBe(true);
    expect(ceilMat?.isFrozen).toBe(true);
    expect(djMat?.isFrozen).toBe(true);
    expect(ballMat?.isFrozen).toBe(true);

    if (!floorMat || !ceilMat || !djMat || !ballMat) {
      throw new Error("Expected Disco environment and model materials to exist");
    }
    const seedDrawWrapper = (mat: unknown): { _wasPreviouslyReady: boolean } | null => {
      for (const mesh of scene.meshes) {
        const subs = mesh.subMeshes as typeof mesh.subMeshes | undefined;
        if (mesh.material === mat && subs && subs.length > 0) {
          const sub = subs[0];
          const wrapper = sub?._getDrawWrapper(undefined, true);
          if (wrapper) {
            wrapper._wasPreviouslyReady = true;
            return wrapper;
          }
        }
      }
      return null;
    };
    const floorWrapper = seedDrawWrapper(floorMat);
    const ceilWrapper = seedDrawWrapper(ceilMat);
    const djWrapper = seedDrawWrapper(djMat);
    const ballWrapper = seedDrawWrapper(ballMat);
    expect(floorWrapper).not.toBeNull();
    expect(ceilWrapper).not.toBeNull();
    expect(djWrapper).not.toBeNull();
    expect(ballWrapper).not.toBeNull();

    // 1 FX light active -> 6 active lights (bounce stays enabled) & maxLights: 6 frozen mats dirty via O(N) pass without unfreezing
    berserkLight.setEnabled(true);
    expect(enabledCount()).toBe(6);
    expect(bounceLight?.isEnabled()).toBe(true);
    expect(floorWrapper?._wasPreviouslyReady).toBe(false);
    expect(djWrapper?._wasPreviouslyReady).toBe(false);
    expect(ceilWrapper?._wasPreviouslyReady).toBe(true);
    expect(ballWrapper?._wasPreviouslyReady).toBe(true);
    expect(floorMat.isFrozen).toBe(true);
    expect(djMat.isFrozen).toBe(true);

    // 2 FX lights active simultaneously -> bounce light yields synchronously so active lights stay <= 6 (never 7!)
    fxFlashLight.setEnabled(true);
    expect(enabledCount()).toBe(6);
    expect(bounceLight?.isEnabled()).toBe(false);

    // Turning off FX flash restores bounce light -> still 6 active lights
    fxFlashLight.setEnabled(false);
    expect(enabledCount()).toBe(6);
    expect(bounceLight?.isEnabled()).toBe(true);

    // Turning off Berserk returns to baseline 5 active lights
    berserkLight.setEnabled(false);
    expect(enabledCount()).toBe(5);
    expect(bounceLight?.isEnabled()).toBe(true);

    // Dispose cleans up observers cleanly (subsequent light toggles don't dirty disposed materials)
    discoEnv.dispose();
    catalog.dispose();
    if (floorWrapper) floorWrapper._wasPreviouslyReady = true;
    if (djWrapper) djWrapper._wasPreviouslyReady = true;
    berserkLight.setEnabled(true);
    expect(floorWrapper?._wasPreviouslyReady).toBe(true);
    expect(djWrapper?._wasPreviouslyReady).toBe(true);

    scene.dispose();
    engine.dispose();
  });

  it("deduplicates flare billboard materials and shares a single unit-plane geometry (P2-9)", () => {
    const restoreCanvas = installCanvasMock();
    const engine = new NullEngine();
    const fakeCanvas = document.createElement("canvas");
    vi.spyOn(engine, "getRenderingCanvas").mockReturnValue(fakeCanvas);
    const scene = new Scene(engine);
    const catalog = new BarModelCatalog(scene, {
      loader: () =>
        Promise.resolve({
          materials: [],
          meshes: [],
          dispose: vi.fn(),
        } as unknown as AssetContainer),
      initialLevelId: "disco",
    });

    try {
      const discoEnv = buildLevelEnvironment(DISCO_LEVEL, scene, catalog);
      const sconceFlares = [0, 1].map((idx) =>
        scene.getMeshByName(`disco-sconce-flare-${String(idx)}`),
      );
      for (const flare of sconceFlares) {
        expect(flare).not.toBeNull();
      }
      // Identical West wall sconces share 1 deduplicated StandardMaterial
      const sconceMats = new Set(sconceFlares.map((f) => f?.material));
      expect(sconceMats.size).toBe(1);

      // All Disco flare billboards share 1 unit-plane Geometry instance
      const allDiscoFlares = scene.meshes.filter(
        (m): m is Mesh =>
          m instanceof Mesh && (m.name.includes("flare") || m.name.includes("disco-ball-glint")),
      );
      expect(allDiscoFlares.length).toBeGreaterThanOrEqual(10);
      const uniqueGeometries = new Set(allDiscoFlares.map((m) => m.geometry));
      expect(uniqueGeometries.size).toBe(1);

      discoEnv.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    } finally {
      restoreCanvas();
    }
  });

  it("defers loading when autoLoad is false and runs concurrency-capped progressive queue with cancel support", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    let inFlight = 0;
    let peakInFlight = 0;
    const progressSnapshots: Array<{ loaded: number; total: number }> = [];

    const mockLoader = vi.fn(async (_source: string | ArrayBufferView, targetScene: Scene) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      const mat = new PBRMaterial("prog-pbr", targetScene);
      const mesh = new Mesh("prog-mesh", targetScene);
      mesh.material = mat;
      return {
        materials: [mat],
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
          mat.dispose();
        },
      } as unknown as AssetContainer;
    });

    const catalog = new BarModelCatalog(scene, {
      loader: mockLoader,
      initialLevelId: "biker-bar",
      autoLoad: false,
      onAllLoaded,
    });

    expect(catalog.isReady()).toBe(false);
    expect(catalog.getLoadedCount()).toBe(0);
    expect(mockLoader).not.toHaveBeenCalled();

    const queue = catalog.startActiveLevelLoad({
      concurrency: 3,
      notifyOnComplete: false,
      onModelLoaded: (loaded, total) => {
        progressSnapshots.push({ loaded, total });
      },
    });
    const completed = await queue.promise;

    expect(completed).toBe(true);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(peakInFlight).toBeLessThanOrEqual(3);
    expect(peakInFlight).toBeGreaterThanOrEqual(2);
    expect(progressSnapshots.length).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(progressSnapshots[progressSnapshots.length - 1]).toEqual({
      loaded: LEVEL_MODEL_IDS["biker-bar"].length,
      total: LEVEL_MODEL_IDS["biker-bar"].length,
    });
    expect(onAllLoaded).not.toHaveBeenCalled();

    // Re-invoking startActiveLevelLoad when already loaded completes immediately
    const alreadyDone = catalog.startActiveLevelLoad({ notifyOnComplete: true });
    expect(await alreadyDone.promise).toBe(true);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    catalog.dispose();

    // Calling startActiveLevelLoad after dispose resolves false cleanly
    const afterDispose = catalog.startActiveLevelLoad();
    expect(await afterDispose.promise).toBe(false);

    scene.dispose();
    engine.dispose();
  });

  it("cancels an in-flight startActiveLevelLoad queue cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const pendingResolvers: Array<(c: AssetContainer) => void> = [];

    const mockLoader = vi.fn(
      () =>
        new Promise<AssetContainer>((resolve) => {
          pendingResolvers.push(resolve);
        }),
    );

    const catalog = new BarModelCatalog(scene, {
      loader: mockLoader,
      initialLevelId: "biker-bar",
      autoLoad: false,
    });

    const queue = catalog.startActiveLevelLoad({ concurrency: 2 });
    expect(pendingResolvers.length).toBe(2);

    queue.cancel();
    for (const resolve of pendingResolvers) {
      resolve({
        materials: [],
        meshes: [],
        dispose: vi.fn(),
      } as unknown as AssetContainer);
    }

    expect(await queue.promise).toBe(false);
    expect(catalog.isReady()).toBe(false);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("abandons the old level's queue when the level changes mid-load, and is ready only for the new level", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const requestedUrls: string[] = [];
    const pending: Array<() => void> = [];
    const disposedUrls: string[] = [];
    const mockLoader = vi.fn((source: string | ArrayBufferView) => {
      const url = typeof source === "string" ? source : "buf";
      requestedUrls.push(url);
      return new Promise<AssetContainer>((resolve) => {
        pending.push(() => {
          resolve({
            materials: [],
            meshes: [],
            dispose: () => disposedUrls.push(url),
          } as unknown as AssetContainer);
        });
      });
    });
    const catalog = new BarModelCatalog(scene, {
      loader: mockLoader,
      initialLevelId: "biker-bar",
      autoLoad: false,
      onAllLoaded,
    });
    const urlOf = (id: (typeof BAR_MODEL_IDS)[number]): string =>
      catalog.getSpec(id)?.asset.url ?? "";

    // The first in-flight model is shared by both levels, the second belongs to the bar only
    const onModelLoaded = vi.fn();
    const oldQueue = catalog.startActiveLevelLoad({ concurrency: 12, onModelLoaded });
    expect(requestedUrls).toContain(urlOf("beer-bottle"));
    expect(requestedUrls).toContain(urlOf("shotgun"));
    expect(requestedUrls).not.toContain(urlOf("moose-head"));

    catalog.setActiveLevel("disco");
    expect(catalog.getTotalCount()).toBe(LEVEL_MODEL_IDS.disco.length);
    const lateDiscoLoad = pending.pop();
    for (const resolve of pending) {
      resolve();
    }
    expect(await oldQueue.promise).toBe(false);
    for (let i = 0; i < 20; i += 1) {
      await Promise.resolve();
    }

    // One disco model is still in flight, so nothing may be reported as ready yet
    expect(catalog.isReady()).toBe(false);
    expect(onAllLoaded).not.toHaveBeenCalled();
    expect(onModelLoaded).not.toHaveBeenCalled();
    expect(requestedUrls).not.toContain(urlOf("moose-head"));
    expect(catalog.isLoaded("shotgun")).toBe(false);
    expect(disposedUrls).toEqual([urlOf("shotgun")]);

    lateDiscoLoad?.();
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    expect(onAllLoaded).toHaveBeenCalledOnce();
    expect(catalog.getLoadedCount()).toBe(LEVEL_MODEL_IDS.disco.length);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
