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
  ATM_KIOSK_MODEL,
  CUKE_MACHINE_MODEL,
  DUMPSTER_MODEL,
  GROW_POT_RACK_MODEL,
  MIXING_STATION_MODEL,
  PACKAGING_STATION_MODEL,
  PINE_TREE_MODEL,
  PLANT_MATURE_MODEL,
  POLICE_CRUISER_MODEL,
  SKATEBOARD_MODEL,
  TRIM_SHEARS_MODEL,
  WATERING_CAN_MODEL,
} from "./assets/models.generated.ts";

export type ScheduleOneModelId =
  | "grow-pot-rack"
  | "plant-mature"
  | "watering-can"
  | "trim-shears"
  | "skateboard"
  | "mixing-station"
  | "packaging-station"
  | "cuke-machine"
  | "atm-kiosk"
  | "police-cruiser"
  | "dumpster"
  | "pine-tree";

interface CatalogEntrySpec {
  readonly id: ScheduleOneModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // Interior grow & station assets (4-light budget for purple LED + ambient + sun)
  { id: "grow-pot-rack", asset: GROW_POT_RACK_MODEL, maxSimultaneousLights: 4 },
  { id: "plant-mature", asset: PLANT_MATURE_MODEL, maxSimultaneousLights: 4 },
  { id: "mixing-station", asset: MIXING_STATION_MODEL, maxSimultaneousLights: 4 },
  { id: "packaging-station", asset: PACKAGING_STATION_MODEL, maxSimultaneousLights: 4 },
  // First-person tools & street gear (4-light budget)
  { id: "watering-can", asset: WATERING_CAN_MODEL, maxSimultaneousLights: 4 },
  { id: "trim-shears", asset: TRIM_SHEARS_MODEL, maxSimultaneousLights: 4 },
  { id: "skateboard", asset: SKATEBOARD_MODEL, maxSimultaneousLights: 4 },
  // Town landmarks & patrolling vehicle
  { id: "police-cruiser", asset: POLICE_CRUISER_MODEL, maxSimultaneousLights: 4 },
  { id: "cuke-machine", asset: CUKE_MACHINE_MODEL, maxSimultaneousLights: 3 },
  { id: "atm-kiosk", asset: ATM_KIOSK_MODEL, maxSimultaneousLights: 3 },
  // Distant / repeated street props (capped at 2 lights to keep fragment shader lean)
  { id: "dumpster", asset: DUMPSTER_MODEL, maxSimultaneousLights: 2 },
  { id: "pine-tree", asset: PINE_TREE_MODEL, maxSimultaneousLights: 2 },
];

export const SCHEDULE_ONE_MODEL_IDS: readonly ScheduleOneModelId[] = CATALOG_SPECS.map(
  (spec) => spec.id,
);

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

export interface ScheduleOneModelLoadOptions {
  readonly concurrency?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly onModelLoaded?: (
    loaded: number,
    total: number,
    id: ScheduleOneModelId,
    ok: boolean,
  ) => void;
}

export interface ScheduleOneModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly autoLoad?: boolean;
  readonly onAllLoaded?: () => void;
}

export class ScheduleOneModelCatalog {
  private readonly assets = new Map<ScheduleOneModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<ScheduleOneModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly headlessNoLoader: boolean;
  private activeQueue: ConcurrentQueueHandle<ScheduleOneModelId> | null = null;
  private loadPromise: Promise<boolean> | null = null;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: ScheduleOneModelCatalogOptions = {}) {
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

    // In headless NullEngine unit tests without a mock loader, stay synchronous with fallback meshes
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    this.headlessNoLoader = isHeadless && !options.loader;
    if (this.headlessNoLoader) {
      this.ready = true;
      return;
    }

    if (options.autoLoad !== false) {
      void this.loadAll();
    }
  }

  get totalCount(): number {
    return this.assets.size;
  }

  get loadedModelCount(): number {
    return this.loadedIds.size;
  }

  isReady(): boolean {
    return this.ready;
  }

  isLoaded(id: ScheduleOneModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: ScheduleOneModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  instantiate(id: ScheduleOneModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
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

  private isDisposed(): boolean {
    return this.disposed;
  }

  public loadAll(options: ScheduleOneModelLoadOptions = {}): Promise<boolean> {
    if (this.isDisposed()) {
      return Promise.resolve(false);
    }
    if (this.ready) {
      return Promise.resolve(true);
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }

    const remaining = SCHEDULE_ONE_MODEL_IDS.filter((id) => !this.loadedIds.has(id));
    const queue = runConcurrentQueue(
      remaining,
      async (id) => {
        const managed = this.assets.get(id);
        if (!managed || this.isDisposed()) {
          return false;
        }
        const ok = await managed.ensureLoaded();
        if (!ok || this.isDisposed()) {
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
        totalCount: this.assets.size,
        isInactive: () => this.isDisposed(),
        ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
        ...(options.onModelLoaded ? { onItemLoaded: options.onModelLoaded } : {}),
      },
    );

    this.activeQueue = queue;
    const promise = queue.promise.then((completed) => {
      if (this.activeQueue === queue) {
        this.activeQueue = null;
      }
      if (this.loadPromise === promise) {
        this.loadPromise = null;
      }
      if (this.isDisposed() || !completed) {
        return false;
      }
      this.ready = true;
      this.onAllLoaded?.();
      return true;
    });

    this.loadPromise = promise;
    return promise;
  }

  cancelLoad(): void {
    this.activeQueue?.cancel();
    this.activeQueue = null;
    this.loadPromise = null;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cancelLoad();
    for (const [, managed] of this.assets) {
      managed.dispose();
    }
    this.assets.clear();
    this.loadedIds.clear();
  }
}
