import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
import { runConcurrentQueue, type ConcurrentQueueHandle } from "../../shared/babylonLoading.ts";
import {
  createManagedModelAsset,
  type CompiledModelAsset,
  type ManagedModelAsset,
  type ModelContainerLoader,
  type ModelInstance,
} from "../../shared/modelAssets.ts";
import {
  ACORN_MODEL,
  AGENT_MODEL,
  BOSS_TANK_MODEL,
  GOLDEN_ACORN_MODEL,
  OAK_TREE_MODEL,
  SQUIRREL_MODEL,
  TRASH_BIN_MODEL,
  WEAPON_PISTOL_MODEL,
  WEAPON_ROCKET_MODEL,
  WEAPON_SHOTGUN_MODEL,
  WEAPON_SMG_MODEL,
} from "./assets/models.generated.ts";

export type SquirrelModelId =
  | "squirrel"
  | "agent"
  | "weapon-pistol"
  | "weapon-smg"
  | "weapon-shotgun"
  | "weapon-rocket"
  | "golden-acorn"
  | "acorn"
  | "oak-tree"
  | "trash-bin"
  | "boss-tank";

const MAX_SCENE_LIGHTS = 2;

interface CatalogEntrySpec {
  readonly id: SquirrelModelId;
  readonly asset: CompiledModelAsset;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  { id: "squirrel", asset: SQUIRREL_MODEL },
  { id: "agent", asset: AGENT_MODEL },
  { id: "weapon-pistol", asset: WEAPON_PISTOL_MODEL },
  { id: "weapon-smg", asset: WEAPON_SMG_MODEL },
  { id: "weapon-shotgun", asset: WEAPON_SHOTGUN_MODEL },
  { id: "weapon-rocket", asset: WEAPON_ROCKET_MODEL },
  { id: "golden-acorn", asset: GOLDEN_ACORN_MODEL },
  { id: "acorn", asset: ACORN_MODEL },
  { id: "oak-tree", asset: OAK_TREE_MODEL },
  { id: "trash-bin", asset: TRASH_BIN_MODEL },
  { id: "boss-tank", asset: BOSS_TANK_MODEL },
];

export const CORE_MODEL_IDS: readonly SquirrelModelId[] = [
  "squirrel",
  "agent",
  "weapon-pistol",
  "weapon-smg",
  "weapon-shotgun",
  "weapon-rocket",
  "golden-acorn",
  "acorn",
  "trash-bin",
];

const ALL_MODEL_IDS: readonly SquirrelModelId[] = CATALOG_SPECS.map((spec) => spec.id);

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  maxSimultaneousLights?: number;
}

function normalizeMaterialForScene(material: Material): void {
  if (material.isFrozen) {
    return;
  }
  const mat = material as PbrLikeMaterial;
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }
  if ("maxSimultaneousLights" in mat && typeof mat.maxSimultaneousLights === "number") {
    mat.maxSimultaneousLights = MAX_SCENE_LIGHTS;
  }
  material.freeze();
}

export interface SquirrelModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly initialModels?: readonly SquirrelModelId[];
  readonly autoLoad?: boolean;
  readonly onAllLoaded?: () => void;
  readonly onModelsLoaded?: (loadedIds: readonly SquirrelModelId[]) => void;
}

export interface SquirrelModelLoadOptions {
  readonly concurrency?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly notifyModelsLoaded?: boolean;
  readonly onProgress?: (loaded: number, total: number, id: SquirrelModelId, ok: boolean) => void;
}

export class SquirrelModelCatalog {
  private readonly assets = new Map<SquirrelModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<SquirrelModelId>();
  private readonly pendingLoads = new Map<SquirrelModelId, Promise<boolean>>();
  private readonly activeQueues = new Set<ConcurrentQueueHandle<SquirrelModelId>>();
  private readonly isHeadlessNoLoader: boolean;
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly onModelsLoaded: ((loadedIds: readonly SquirrelModelId[]) => void) | undefined;
  private disposed = false;
  private initialLoaded = false;
  private allLoadedNotified = false;
  private loadAllPromise: Promise<void> | null = null;

  constructor(scene: Scene, options: SquirrelModelCatalogOptions = {}) {
    this.onAllLoaded = options.onAllLoaded;
    this.onModelsLoaded = options.onModelsLoaded;

    for (const spec of CATALOG_SPECS) {
      this.assets.set(
        spec.id,
        createManagedModelAsset(spec.asset, scene, {
          maxSimultaneousLights: MAX_SCENE_LIGHTS,
          ...(options.loader ? { loader: options.loader } : {}),
        }),
      );
    }

    // In headless NullEngine unit tests without a mock loader, stay synchronous with primitive fallbacks
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    this.isHeadlessNoLoader = isHeadless && !options.loader;
    if (this.isHeadlessNoLoader) {
      this.initialLoaded = true;
      return;
    }

    if (options.autoLoad === false) {
      return;
    }

    if (options.initialModels !== undefined) {
      void this.ensureModelsLoaded(options.initialModels).then(() => {
        if (this.disposed) {
          return;
        }
        this.initialLoaded = true;
        if (!this.allLoadedNotified) {
          this.allLoadedNotified = true;
          this.onAllLoaded?.();
        }
      });
    } else {
      void this.loadAll();
    }
  }

  getTotalCount(): number {
    return this.assets.size;
  }

  getLoadedCount(): number {
    return this.loadedIds.size;
  }

  isReady(): boolean {
    return this.initialLoaded && this.pendingLoads.size === 0 && this.activeQueues.size === 0;
  }

  isLoaded(id: SquirrelModelId): boolean {
    return this.loadedIds.has(id) && (this.assets.get(id)?.isLoaded() ?? false);
  }

  private loadSingleModel(id: SquirrelModelId): Promise<boolean> {
    if (this.disposed || this.isHeadlessNoLoader) {
      return Promise.resolve(false);
    }
    const managed = this.assets.get(id);
    if (!managed) {
      return Promise.resolve(false);
    }
    if (this.loadedIds.has(id) && managed.isLoaded()) {
      return Promise.resolve(true);
    }
    const existing = this.pendingLoads.get(id);
    if (existing) {
      return existing;
    }

    const promise = managed.ensureLoaded().then((ok) => {
      if (this.pendingLoads.get(id) === promise) {
        this.pendingLoads.delete(id);
      }
      if (!ok || this.disposed || !managed.isLoaded()) {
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
    });

    this.pendingLoads.set(id, promise);
    return promise;
  }

  startProgressiveLoad(
    ids: readonly SquirrelModelId[],
    options: SquirrelModelLoadOptions = {},
  ): ConcurrentQueueHandle<SquirrelModelId> {
    if (this.disposed || this.isHeadlessNoLoader) {
      if (!this.disposed && this.isHeadlessNoLoader) {
        this.initialLoaded = true;
      }
      return runConcurrentQueue([], () => Promise.resolve(true), {
        isInactive: () => this.disposed,
      });
    }

    const uniqueIds: SquirrelModelId[] = [];
    const seen = new Set<SquirrelModelId>();
    let alreadyLoaded = 0;
    const toLoad: SquirrelModelId[] = [];
    for (const id of ids) {
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      uniqueIds.push(id);
      if (this.isLoaded(id)) {
        alreadyLoaded += 1;
      } else {
        toLoad.push(id);
      }
    }

    const newlyLoaded: SquirrelModelId[] = [];
    let handleRef: ConcurrentQueueHandle<SquirrelModelId> | null = null;

    const rawHandle = runConcurrentQueue(
      toLoad,
      async (id) => {
        const wasLoaded = this.isLoaded(id);
        const ok = await this.loadSingleModel(id);
        if (ok && !wasLoaded && !this.disposed) {
          newlyLoaded.push(id);
        }
        return ok;
      },
      {
        concurrency: options.concurrency ?? 6,
        alreadyLoaded,
        totalCount: uniqueIds.length,
        isInactive: () => this.disposed,
        ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
        onItemLoaded: (loaded, total, id, ok) => {
          if (!this.disposed) {
            options.onProgress?.(loaded, total, id, ok);
          }
        },
      },
    );

    const wrappedPromise = rawHandle.promise.then((completed) => {
      if (handleRef) {
        this.activeQueues.delete(handleRef);
      }
      if (this.disposed || !completed) {
        return false;
      }
      this.initialLoaded = true;
      if (options.notifyModelsLoaded !== false && newlyLoaded.length > 0) {
        this.onModelsLoaded?.(newlyLoaded);
      }
      if (!this.allLoadedNotified) {
        this.allLoadedNotified = true;
        this.onAllLoaded?.();
      }
      return true;
    });

    const handle: ConcurrentQueueHandle<SquirrelModelId> = {
      promise: wrappedPromise,
      prioritize: (id) => rawHandle.prioritize(id),
      cancel: () => {
        rawHandle.cancel();
        this.activeQueues.delete(handle);
      },
      isDone: () => rawHandle.isDone(),
    };
    handleRef = handle;

    if (!rawHandle.isDone()) {
      this.activeQueues.add(handle);
    }
    return handle;
  }

  ensureModelsLoaded(
    ids: readonly SquirrelModelId[],
    options: SquirrelModelLoadOptions = {},
  ): Promise<void> {
    if (this.disposed || this.isHeadlessNoLoader || ids.length === 0) {
      return Promise.resolve();
    }
    const newlyLoaded: SquirrelModelId[] = [];
    let handleRef: ConcurrentQueueHandle<SquirrelModelId> | null = null;
    const rawHandle = runConcurrentQueue(
      ids,
      async (id) => {
        const wasLoaded = this.isLoaded(id);
        const ok = await this.loadSingleModel(id);
        if (ok && !wasLoaded && !this.disposed) {
          newlyLoaded.push(id);
        }
        return ok;
      },
      {
        concurrency: options.concurrency ?? 6,
        isInactive: () => this.disposed,
        ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
        onItemLoaded: (loaded, total, id, ok) => {
          if (!this.disposed) {
            options.onProgress?.(loaded, total, id, ok);
          }
        },
      },
    );

    const wrappedPromise = rawHandle.promise.then((completed) => {
      if (handleRef) {
        this.activeQueues.delete(handleRef);
      }
      if (
        !this.disposed &&
        completed &&
        options.notifyModelsLoaded !== false &&
        newlyLoaded.length > 0
      ) {
        this.onModelsLoaded?.(newlyLoaded);
      }
      return completed;
    });

    const handle: ConcurrentQueueHandle<SquirrelModelId> = {
      promise: wrappedPromise,
      prioritize: (id) => rawHandle.prioritize(id),
      cancel: () => {
        rawHandle.cancel();
        this.activeQueues.delete(handle);
      },
      isDone: () => rawHandle.isDone(),
    };
    handleRef = handle;

    if (!rawHandle.isDone()) {
      this.activeQueues.add(handle);
    }
    return wrappedPromise.then(() => undefined);
  }

  unloadModel(id: SquirrelModelId): void {
    if (this.disposed) {
      return;
    }
    const managed = this.assets.get(id);
    if (!managed) {
      return;
    }
    this.pendingLoads.delete(id);
    this.loadedIds.delete(id);
    managed.dispose();
  }

  loadAll(): Promise<void> {
    if (this.disposed || this.isHeadlessNoLoader) {
      return Promise.resolve();
    }
    if (this.loadAllPromise) {
      return this.loadAllPromise;
    }

    this.loadAllPromise = this.ensureModelsLoaded(ALL_MODEL_IDS).then(() => {
      this.loadAllPromise = null;
      if (this.disposed) {
        return;
      }
      this.initialLoaded = true;
      if (!this.allLoadedNotified) {
        this.allLoadedNotified = true;
        this.onAllLoaded?.();
      }
    });

    return this.loadAllPromise;
  }

  instantiate(
    id: SquirrelModelId,
    namePrefix: string,
    freezeWorldMatrix = false,
    doNotInstantiate?: boolean,
  ): ModelInstance | null {
    if (this.disposed) {
      return null;
    }
    const managed = this.assets.get(id);
    if (!managed || !managed.isLoaded()) {
      return null;
    }
    const inst = managed.instantiate({
      namePrefix,
      maxSimultaneousLights: MAX_SCENE_LIGHTS,
      freezeWorldMatrix,
      ...(doNotInstantiate !== undefined ? { doNotInstantiate } : {}),
    });
    if (inst) {
      for (const mesh of inst.root.getChildMeshes(false)) {
        mesh.isPickable = false;
        if (mesh.material) {
          normalizeMaterialForScene(mesh.material);
        }
      }
    }
    return inst;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const queue of this.activeQueues) {
      queue.cancel();
    }
    this.activeQueues.clear();
    this.loadAllPromise = null;
    this.pendingLoads.clear();
    this.loadedIds.clear();
    for (const [, managed] of this.assets) {
      managed.dispose();
    }
    this.assets.clear();
  }
}
