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
  BALLOON_CLUSTER_MODEL,
  CHANDELIER_MODEL,
  COAT_RACK_MODEL,
  FLUTED_COLUMN_MODEL,
  GRAND_PIANO_MODEL,
  HAY_BALE_MODEL,
  ORNATE_PAINTING_MODEL,
  PAINTED_SHOTGUN_MODEL,
  STUDIO_COW_MODEL,
  VELVET_ARMCHAIR_MODEL,
} from "./assets/models.generated.ts";
import type { MecchaModelId } from "./types.ts";

interface CatalogEntrySpec {
  readonly id: MecchaModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // Hero props & Seeker gear (4-light budget)
  { id: "painted-shotgun", asset: PAINTED_SHOTGUN_MODEL, maxSimultaneousLights: 4 },
  { id: "balloon-cluster", asset: BALLOON_CLUSTER_MODEL, maxSimultaneousLights: 4 },
  { id: "chandelier", asset: CHANDELIER_MODEL, maxSimultaneousLights: 4 },
  { id: "ornate-painting", asset: ORNATE_PAINTING_MODEL, maxSimultaneousLights: 4 },
  { id: "grand-piano", asset: GRAND_PIANO_MODEL, maxSimultaneousLights: 4 },
  { id: "velvet-armchair", asset: VELVET_ARMCHAIR_MODEL, maxSimultaneousLights: 4 },
  { id: "studio-cow", asset: STUDIO_COW_MODEL, maxSimultaneousLights: 4 },
  // Repeated / perimeter architectural props (lean 2-light budget)
  { id: "fluted-column", asset: FLUTED_COLUMN_MODEL, maxSimultaneousLights: 2 },
  { id: "hay-bale", asset: HAY_BALE_MODEL, maxSimultaneousLights: 2 },
  { id: "coat-rack", asset: COAT_RACK_MODEL, maxSimultaneousLights: 2 },
];

export const MECCHA_MODEL_IDS: readonly MecchaModelId[] = CATALOG_SPECS.map((spec) => spec.id);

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

export interface MecchaModelLoadProgressOptions {
  readonly concurrency?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly onModelLoaded?: (loaded: number, total: number, id: MecchaModelId, ok: boolean) => void;
}

export interface MecchaModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
  /** Defaults to true. Set false when progressive startup explicitly drives `loadAll()`. */
  readonly autoLoad?: boolean;
}

export class MecchaModelCatalog {
  private readonly assets = new Map<MecchaModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<MecchaModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly skipRemoteLoads: boolean;
  private activeLoadQueue: ConcurrentQueueHandle<MecchaModelId> | null = null;
  private loadPromise: Promise<boolean> | null = null;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: MecchaModelCatalogOptions = {}) {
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

    // In headless NullEngine unit tests without a mock loader, stay synchronous with procedural fallbacks
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    this.skipRemoteLoads = isHeadless && !options.loader;

    if (options.autoLoad === false) {
      return;
    }

    if (this.skipRemoteLoads) {
      this.ready = true;
      return;
    }

    void this.loadAll();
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

  isLoaded(id: MecchaModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: MecchaModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  instantiate(id: MecchaModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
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

  private isDisposed(): boolean {
    return this.disposed;
  }

  loadAll(options: MecchaModelLoadProgressOptions = {}): Promise<boolean> {
    if (this.isDisposed()) {
      return Promise.resolve(false);
    }
    if (this.ready) {
      return Promise.resolve(true);
    }
    if (this.skipRemoteLoads) {
      this.ready = true;
      this.onAllLoaded?.();
      return Promise.resolve(true);
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }

    const pendingIds = MECCHA_MODEL_IDS.filter((id) => !this.loadedIds.has(id));
    const handle = runConcurrentQueue<MecchaModelId>(
      pendingIds,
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

    this.activeLoadQueue = handle;
    const nextPromise = handle.promise.then((completed) => {
      if (this.activeLoadQueue === handle) {
        this.activeLoadQueue = null;
      }
      if (this.isDisposed() || !completed) {
        if (this.loadPromise === nextPromise) {
          this.loadPromise = null;
        }
        return false;
      }
      this.ready = true;
      this.onAllLoaded?.();
      return true;
    });
    this.loadPromise = nextPromise;
    return nextPromise;
  }

  cancelLoad(): void {
    this.activeLoadQueue?.cancel();
    this.activeLoadQueue = null;
    this.loadPromise = null;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cancelLoad();
    for (const managed of this.assets.values()) {
      managed.dispose();
    }
    this.assets.clear();
    this.loadedIds.clear();
  }
}
