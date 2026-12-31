import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
import { runConcurrentQueue, type ConcurrentQueueHandle } from "../../shared/babylonLoading.ts";
import {
  createManagedModelAsset,
  type CompiledModelAsset,
  type ManagedModelAsset,
  type ModelContainerLoader,
  type ModelInstance,
  type ModelInstanceOptions,
} from "../../shared/modelAssets.ts";
import {
  ALARM_BOX_MODEL,
  BLOWTORCH_MODEL,
  DUMP_TRUCK_MODEL,
  ESCAPE_VAN_MODEL,
  EXTINGUISHER_MODEL,
  HEIST_TARGET_MODEL,
  PIPE_BOMB_MODEL,
  PROPANE_TANK_MODEL,
  SHOTGUN_MODEL,
  SLEDGEHAMMER_MODEL,
  SPORTS_CAR_MODEL,
  SPRAY_CAN_MODEL,
} from "./assets/models.generated.ts";
import type { TeardownModelId } from "./types.ts";

interface CatalogEntrySpec {
  readonly id: TeardownModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // First-person viewmodels, drivable/escape vehicles & hero targets (4-light budget)
  { id: "sledgehammer", asset: SLEDGEHAMMER_MODEL, maxSimultaneousLights: 4 },
  { id: "shotgun", asset: SHOTGUN_MODEL, maxSimultaneousLights: 4 },
  { id: "blowtorch", asset: BLOWTORCH_MODEL, maxSimultaneousLights: 4 },
  { id: "spray-can", asset: SPRAY_CAN_MODEL, maxSimultaneousLights: 4 },
  { id: "pipe-bomb", asset: PIPE_BOMB_MODEL, maxSimultaneousLights: 4 },
  { id: "extinguisher", asset: EXTINGUISHER_MODEL, maxSimultaneousLights: 4 },
  { id: "dump-truck", asset: DUMP_TRUCK_MODEL, maxSimultaneousLights: 4 },
  { id: "sports-car", asset: SPORTS_CAR_MODEL, maxSimultaneousLights: 4 },
  { id: "escape-van", asset: ESCAPE_VAN_MODEL, maxSimultaneousLights: 4 },
  { id: "heist-target", asset: HEIST_TARGET_MODEL, maxSimultaneousLights: 4 },
  // Repeated smaller yard props (lean 2-light budget)
  { id: "propane-tank", asset: PROPANE_TANK_MODEL, maxSimultaneousLights: 2 },
  { id: "alarm-box", asset: ALARM_BOX_MODEL, maxSimultaneousLights: 2 },
];

export const TEARDOWN_MODEL_IDS: readonly TeardownModelId[] = CATALOG_SPECS.map((spec) => spec.id);

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  disableLighting?: boolean;
}

function normalizeMaterialForScene(material: Material): void {
  const mat = material as PbrLikeMaterial;
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }
  if ("disableLighting" in mat && mat.disableLighting === true && !material.isFrozen) {
    material.freeze();
  }
}

export interface TeardownModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
  readonly autoLoad?: boolean;
}

export interface LoadTeardownModelsOptions {
  readonly concurrency?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly onModelLoaded?: (
    loaded: number,
    total: number,
    id: TeardownModelId,
    ok: boolean,
  ) => void;
}

function createSettledQueueHandle(completed: boolean): ConcurrentQueueHandle<TeardownModelId> {
  return {
    promise: Promise.resolve(completed),
    prioritize(): boolean {
      return false;
    },
    cancel(): void {},
    isDone(): boolean {
      return true;
    },
  };
}

export class TeardownModelCatalog {
  private readonly scene: Scene;
  private readonly assets = new Map<TeardownModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<TeardownModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly headlessNoLoader: boolean;
  private activeQueue: ConcurrentQueueHandle<TeardownModelId> | null = null;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: TeardownModelCatalogOptions = {}) {
    this.scene = scene;
    this.onAllLoaded = options.onAllLoaded;

    for (const spec of CATALOG_SPECS) {
      this.assets.set(
        spec.id,
        createManagedModelAsset(spec.asset, scene, {
          maxSimultaneousLights: spec.maxSimultaneousLights,
          ...(options.loader ? { loader: options.loader } : {}),
        }),
      );
    }

    // In headless NullEngine tests without a mock loader, short-circuit cleanly to procedural fallbacks
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    this.headlessNoLoader = isHeadless && !options.loader;
    if (options.autoLoad !== false) {
      if (this.headlessNoLoader) {
        this.ready = true;
        return;
      }
      void this.loadModels();
    }
  }

  areModelsReady(): boolean {
    return this.ready;
  }

  getLoadedModelCount(): number {
    return this.loadedIds.size;
  }

  getTotalModelCount(): number {
    return this.assets.size;
  }

  isLoaded(id: TeardownModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: TeardownModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  instantiate(id: TeardownModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
    if (this.disposed) {
      return null;
    }
    const managed = this.assets.get(id);
    if (!managed || !managed.isLoaded()) {
      return null;
    }
    const inst = managed.instantiate(options);
    if (inst) {
      for (const mesh of inst.root.getChildMeshes(false)) {
        mesh.isPickable = false;
      }
    }
    return inst;
  }

  private isInactive(): boolean {
    return this.disposed || this.scene.isDisposed;
  }

  loadModels(options: LoadTeardownModelsOptions = {}): ConcurrentQueueHandle<TeardownModelId> {
    if (this.isInactive()) {
      return createSettledQueueHandle(false);
    }
    if (this.ready) {
      return createSettledQueueHandle(true);
    }
    if (this.activeQueue && !this.activeQueue.isDone()) {
      return this.activeQueue;
    }
    if (this.headlessNoLoader) {
      this.ready = true;
      this.onAllLoaded?.();
      return createSettledQueueHandle(true);
    }

    const remaining = TEARDOWN_MODEL_IDS.filter((id) => !this.loadedIds.has(id));
    const rawHandle = runConcurrentQueue(
      remaining,
      async (id) => {
        const managed = this.assets.get(id);
        if (!managed || this.isInactive()) {
          return false;
        }
        const ok = await managed.ensureLoaded();
        if (!ok || this.isInactive()) {
          return false;
        }
        const container = managed.getContainer();
        if (container) {
          for (const mat of container.materials) {
            normalizeMaterialForScene(mat);
          }
          for (const mesh of container.meshes) {
            mesh.isPickable = false;
          }
        }
        this.loadedIds.add(id);
        return true;
      },
      {
        concurrency: options.concurrency ?? 6,
        alreadyLoaded: this.loadedIds.size,
        totalCount: TEARDOWN_MODEL_IDS.length,
        isInactive: () => this.isInactive(),
        ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
        ...(options.onModelLoaded ? { onItemLoaded: options.onModelLoaded } : {}),
      },
    );

    const wrappedPromise = rawHandle.promise.then((completed) => {
      if (this.activeQueue === wrappedHandle) {
        this.activeQueue = null;
      }
      if (!completed || this.isInactive()) {
        return false;
      }
      this.ready = true;
      this.onAllLoaded?.();
      return true;
    });

    const wrappedHandle: ConcurrentQueueHandle<TeardownModelId> = {
      promise: wrappedPromise,
      prioritize: (item) => rawHandle.prioritize(item),
      cancel: () => {
        rawHandle.cancel();
      },
      isDone: () => rawHandle.isDone(),
    };
    this.activeQueue = wrappedHandle;
    return wrappedHandle;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.activeQueue?.cancel();
    this.activeQueue = null;
    for (const managed of this.assets.values()) {
      managed.dispose();
    }
    this.assets.clear();
    this.loadedIds.clear();
  }
}
