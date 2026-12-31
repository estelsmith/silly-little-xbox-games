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
  AUTUMN_TREE_MODEL,
  CAMP_MACHETE_MODEL,
  GHOST_SLASHER_MODEL,
  HEDGE_ROW_MODEL,
  HUNTING_KNIFE_MODEL,
  JACK_O_LANTERN_MODEL,
  JASON_SLASHER_MODEL,
  KITCHEN_KNIFE_MODEL,
  PARK_BENCH_MODEL,
  RETRO_SEDAN_MODEL,
  STREET_LAMP_MODEL,
  SUBURBAN_HOUSE_A_MODEL,
  SUBURBAN_HOUSE_B_MODEL,
  SUBURBAN_HOUSE_OPEN_MODEL,
  THE_SHAPE_MODEL,
  TOWNSPERSON_COAT_MODEL,
  TOWNSPERSON_JACKET_MODEL,
  TOWNSPERSON_SWEATER_MODEL,
  WOODEN_FENCE_MODEL,
} from "./assets/models.generated.ts";

export type ShapeModelId =
  | "the-shape"
  | "jason-slasher"
  | "ghost-slasher"
  | "townsperson-jacket"
  | "townsperson-coat"
  | "townsperson-sweater"
  | "kitchen-knife"
  | "camp-machete"
  | "hunting-knife"
  | "suburban-house-a"
  | "suburban-house-b"
  | "suburban-house-open"
  | "retro-sedan"
  | "street-lamp"
  | "autumn-tree"
  | "hedge-row"
  | "jack-o-lantern"
  | "park-bench"
  | "wooden-fence";

interface CatalogEntrySpec {
  readonly id: ShapeModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // Articulated characters + first-person weapons (up to 6 lights: moon + hemi + 4 nearest streetlamps)
  { id: "the-shape", asset: THE_SHAPE_MODEL, maxSimultaneousLights: 6 },
  { id: "jason-slasher", asset: JASON_SLASHER_MODEL, maxSimultaneousLights: 6 },
  { id: "ghost-slasher", asset: GHOST_SLASHER_MODEL, maxSimultaneousLights: 6 },
  { id: "townsperson-jacket", asset: TOWNSPERSON_JACKET_MODEL, maxSimultaneousLights: 6 },
  { id: "townsperson-coat", asset: TOWNSPERSON_COAT_MODEL, maxSimultaneousLights: 6 },
  { id: "townsperson-sweater", asset: TOWNSPERSON_SWEATER_MODEL, maxSimultaneousLights: 6 },
  { id: "kitchen-knife", asset: KITCHEN_KNIFE_MODEL, maxSimultaneousLights: 6 },
  { id: "camp-machete", asset: CAMP_MACHETE_MODEL, maxSimultaneousLights: 6 },
  { id: "hunting-knife", asset: HUNTING_KNIFE_MODEL, maxSimultaneousLights: 6 },
  // Town architecture & cover props (capped to <= 4 simultaneous lights for WebView2 shader budget)
  { id: "suburban-house-a", asset: SUBURBAN_HOUSE_A_MODEL, maxSimultaneousLights: 4 },
  { id: "suburban-house-b", asset: SUBURBAN_HOUSE_B_MODEL, maxSimultaneousLights: 4 },
  { id: "suburban-house-open", asset: SUBURBAN_HOUSE_OPEN_MODEL, maxSimultaneousLights: 4 },
  { id: "retro-sedan", asset: RETRO_SEDAN_MODEL, maxSimultaneousLights: 4 },
  { id: "street-lamp", asset: STREET_LAMP_MODEL, maxSimultaneousLights: 3 },
  { id: "autumn-tree", asset: AUTUMN_TREE_MODEL, maxSimultaneousLights: 4 },
  { id: "hedge-row", asset: HEDGE_ROW_MODEL, maxSimultaneousLights: 4 },
  { id: "jack-o-lantern", asset: JACK_O_LANTERN_MODEL, maxSimultaneousLights: 3 },
  { id: "park-bench", asset: PARK_BENCH_MODEL, maxSimultaneousLights: 4 },
  { id: "wooden-fence", asset: WOODEN_FENCE_MODEL, maxSimultaneousLights: 4 },
];

const LOAD_CONCURRENCY = 6;

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
}

function normalizeMaterialForScene(material: Material): void {
  const mat = material as PbrLikeMaterial;
  // Works safely with both PBRMaterial (linear range falloff for streetlamps) and converted StandardMaterial
  if ("usePhysicalLightFalloff" in mat && typeof mat.usePhysicalLightFalloff === "boolean") {
    mat.usePhysicalLightFalloff = false;
  }
  if (!mat.isFrozen) {
    mat.freeze();
  }
}

export interface ShapeModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
  readonly autoLoad?: boolean;
}

export interface ShapeModelCatalogLoadOptions {
  readonly concurrency?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly onModelLoaded?: (loaded: number, total: number, id: ShapeModelId, ok: boolean) => void;
}

export class ShapeModelCatalog {
  private readonly assets = new Map<ShapeModelId, ManagedModelAsset>();
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly headlessNoLoader: boolean;
  private activeQueue: ConcurrentQueueHandle<ShapeModelId> | null = null;
  private disposed = false;
  private ready = false;
  private loadedCount = 0;

  constructor(scene: Scene, options: ShapeModelCatalogOptions = {}) {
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
    this.headlessNoLoader = !scene.getEngine().getRenderingCanvas() && !options.loader;
    if (options.autoLoad !== false) {
      if (this.headlessNoLoader) {
        this.ready = true;
        return;
      }
      void this.loadAll();
    }
  }

  get totalCount(): number {
    return this.assets.size;
  }

  get loadedModelCount(): number {
    return this.loadedCount;
  }

  isReady(): boolean {
    return this.ready;
  }

  isLoaded(id: ShapeModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  instantiate(id: ShapeModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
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

  async loadAll(options: ShapeModelCatalogLoadOptions = {}): Promise<boolean> {
    if (this.disposed) {
      return false;
    }
    if (this.ready) {
      return true;
    }
    if (this.headlessNoLoader) {
      this.ready = true;
      this.onAllLoaded?.();
      return true;
    }
    if (this.activeQueue) {
      return this.activeQueue.promise;
    }

    const remainingIds: ShapeModelId[] = [];
    for (const [id, managed] of this.assets) {
      if (!managed.isLoaded()) {
        remainingIds.push(id);
      }
    }

    const handle = runConcurrentQueue(
      remainingIds,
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
        this.loadedCount += 1;
        return true;
      },
      {
        concurrency: options.concurrency ?? LOAD_CONCURRENCY,
        alreadyLoaded: this.loadedCount,
        totalCount: this.assets.size,
        isInactive: () => this.isDisposed(),
        ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
        ...(options.onModelLoaded
          ? {
              onItemLoaded: (loaded, total, id, ok) => {
                options.onModelLoaded?.(loaded, total, id, ok);
              },
            }
          : {}),
      },
    );
    this.activeQueue = handle;

    const completed = await handle.promise;
    if (this.activeQueue === handle) {
      this.activeQueue = null;
    }
    if (!completed || this.isDisposed()) {
      return false;
    }
    this.ready = true;
    this.onAllLoaded?.();
    return true;
  }

  cancelLoad(): void {
    this.activeQueue?.cancel();
    this.activeQueue = null;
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
  }
}
