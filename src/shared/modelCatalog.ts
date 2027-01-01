import type { Light } from "@babylonjs/core/Lights/light";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Scene } from "@babylonjs/core/scene";
import { runConcurrentQueue, type ConcurrentQueueHandle } from "./babylonLoading.ts";
import {
  createManagedModelAsset,
  type CompiledModelAsset,
  type ManagedModelAsset,
  type ManagedModelAssetOptions,
  type ModelContainerLoader,
  type ModelInstance,
  type ModelInstanceOptions,
} from "./modelAssets.ts";

const DEFAULT_LOAD_CONCURRENCY = 6;

export interface ModelCatalogSpec<Id extends string> {
  readonly id: Id;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

export interface ModelCatalogLoadOptions<Id extends string> {
  /** Models to load. Omit for a full pass over every model still missing. */
  readonly ids?: readonly Id[];
  /** Defaults to 6. */
  readonly concurrency?: number;
  readonly yieldFrame?: () => Promise<void>;
  /** Fires after each requested model settles, including failures (`ok === false`). */
  readonly onModelLoaded?: (loaded: number, total: number, id: Id, ok: boolean) => void;
}

export interface ModelCatalogOptions<
  Id extends string,
  Spec extends ModelCatalogSpec<Id> = ModelCatalogSpec<Id>,
> {
  readonly loader?: ModelContainerLoader;
  /** Defaults to true. Set false when a progressive startup drives `load()` itself. */
  readonly autoLoad?: boolean;
  /** Fires once, when every model has either loaded or failed. */
  readonly onAllLoaded?: () => void;
  /** Extra per-model asset options, such as `optimizeTexturelessPbr`. */
  readonly resolveAssetOptions?: (
    spec: Spec,
  ) => Omit<ManagedModelAssetOptions, "loader" | "maxSimultaneousLights">;
  /** Runs once per loaded container before the model counts as loaded. Apply game lighting here. */
  readonly prepareContainer?: (container: AssetContainer, spec: Spec) => void;
  /** Runs on every new instance after its meshes are marked non-pickable. */
  readonly prepareInstance?: (instance: ModelInstance, spec: Spec) => void;
}

interface CatalogEntry<Spec> {
  readonly spec: Spec;
  readonly managed: ManagedModelAsset;
}

/**
 * Owns a game's compiled `.glb` models: concurrent loading with progress and priority, one-time
 * material preparation, instancing, light resync, and disposal.
 *
 * Headless `NullEngine` tests without an injected loader never touch the network, so games keep
 * their synchronous procedural fallbacks there.
 */
export class ModelCatalog<
  Id extends string,
  Spec extends ModelCatalogSpec<Id> = ModelCatalogSpec<Id>,
> {
  readonly ids: readonly Id[];
  protected readonly scene: Scene;
  protected readonly skipsRemoteLoads: boolean;
  private readonly entries = new Map<Id, CatalogEntry<Spec>>();
  private readonly loadedIds = new Set<Id>();
  /** Models that finished loading or failed. The catalog is ready once this covers every model. */
  private readonly settledIds = new Set<Id>();
  private readonly preparedContainers = new WeakSet<AssetContainer>();
  private readonly activeQueues = new Set<ConcurrentQueueHandle<Id>>();
  private readonly options: ModelCatalogOptions<Id, Spec>;
  private fullPass: ConcurrentQueueHandle<Id> | null = null;
  private ready = false;
  private disposed = false;

  constructor(scene: Scene, specs: readonly Spec[], options: ModelCatalogOptions<Id, Spec> = {}) {
    this.scene = scene;
    this.options = options;
    this.ids = specs.map((spec) => spec.id);
    this.skipsRemoteLoads = !scene.getEngine().getRenderingCanvas() && !options.loader;

    if (scene.isDisposed) {
      return;
    }

    for (const spec of specs) {
      this.entries.set(spec.id, {
        spec,
        managed: createManagedModelAsset(spec.asset, scene, {
          ...options.resolveAssetOptions?.(spec),
          maxSimultaneousLights: spec.maxSimultaneousLights,
          ...(options.loader ? { loader: options.loader } : {}),
        }),
      });
    }

    if (options.autoLoad === false) {
      return;
    }
    if (this.skipsRemoteLoads) {
      this.ready = true;
      return;
    }
    this.load();
  }

  /** True once every model has loaded or failed (a failed model keeps its procedural fallback). */
  isReady(): boolean {
    return this.ready;
  }

  isLoaded(id: Id): boolean {
    return this.loadedIds.has(id) && (this.entries.get(id)?.managed.isLoaded() ?? false);
  }

  getLoadedCount(): number {
    return this.loadedIds.size;
  }

  getTotalCount(): number {
    return this.entries.size;
  }

  getRemainingIds(): Id[] {
    return this.ids.filter((id) => !this.loadedIds.has(id));
  }

  getSpec(id: Id): Spec | undefined {
    return this.entries.get(id)?.spec;
  }

  getContainer(id: Id): AssetContainer | null {
    return this.entries.get(id)?.managed.getContainer() ?? null;
  }

  /**
   * Loads the requested models, or every missing model when `ids` is omitted. Overlapping full
   * passes share one queue. The handle's promise resolves false when cancelled or disposed.
   */
  load(options: ModelCatalogLoadOptions<Id> = {}): ConcurrentQueueHandle<Id> {
    if (this.isInactive()) {
      return createSettledHandle(false);
    }
    const isFullPass = options.ids === undefined;
    if (isFullPass && this.ready) {
      return createSettledHandle(true);
    }
    if (isFullPass && this.fullPass) {
      return this.fullPass;
    }
    const requested = new Set(options.ids ?? this.ids);
    if (this.skipsRemoteLoads) {
      for (const id of requested) {
        this.settledIds.add(id);
      }
      this.markReadyIfSettled();
      return createSettledHandle(true);
    }

    const pending: Id[] = [];
    for (const id of requested) {
      if (this.entries.has(id) && !this.isLoaded(id)) {
        pending.push(id);
      }
    }

    const queue = runConcurrentQueue(pending, (id) => this.loadModel(id), {
      concurrency: options.concurrency ?? DEFAULT_LOAD_CONCURRENCY,
      alreadyLoaded: requested.size - pending.length,
      totalCount: requested.size,
      isInactive: () => this.isInactive(),
      ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
      ...(options.onModelLoaded ? { onItemLoaded: options.onModelLoaded } : {}),
    });

    const forget = (): void => {
      this.activeQueues.delete(handle);
      if (this.fullPass === handle) {
        this.fullPass = null;
      }
    };
    const handle: ConcurrentQueueHandle<Id> = {
      promise: queue.promise.finally(forget).then((completed) => {
        if (!completed || this.isInactive()) {
          return false;
        }
        this.markReadyIfSettled();
        return true;
      }),
      prioritize: (id) => queue.prioritize(id),
      cancel: () => {
        queue.cancel();
        forget();
      },
      isDone: () => queue.isDone(),
    };
    this.activeQueues.add(handle);
    if (isFullPass) {
      this.fullPass = handle;
    }
    return handle;
  }

  /** Loads one model on demand, outside any queue. Resolves true once it can be instantiated. */
  async ensureModel(id: Id): Promise<boolean> {
    if (this.isLoaded(id)) {
      return true;
    }
    const ok = await this.loadModel(id);
    if (!this.isInactive()) {
      this.markReadyIfSettled();
    }
    return ok;
  }

  /** Moves a still-queued model to the front of whichever queue holds it. */
  prioritize(id: Id): boolean {
    let moved = false;
    for (const queue of this.activeQueues) {
      moved = queue.prioritize(id) || moved;
    }
    return moved;
  }

  cancelLoads(): void {
    for (const queue of Array.from(this.activeQueues)) {
      queue.cancel();
    }
  }

  instantiate(id: Id, options: ModelInstanceOptions = {}): ModelInstance | null {
    const entry = this.entries.get(id);
    if (!entry || this.isInactive() || !this.isLoaded(id)) {
      return null;
    }
    const instance = entry.managed.instantiate(options);
    if (instance) {
      for (const mesh of instance.root.getChildMeshes(false)) {
        mesh.isPickable = false;
      }
      this.options.prepareInstance?.(instance, entry.spec);
    }
    return instance;
  }

  /**
   * Frees one model's container. Dispose its instances first. `load({ ids })` or `ensureModel()`
   * brings it back.
   */
  unload(id: Id): void {
    this.entries.get(id)?.managed.dispose();
    this.loadedIds.delete(id);
  }

  /**
   * Refreshes light lists on container source meshes. An `InstancedMesh` reads its lights from its
   * source mesh, which lives outside `scene.meshes`, so Babylon skips it when a light toggles.
   */
  resyncLights(light?: Light, id?: Id): void {
    if (this.isInactive()) {
      return;
    }
    if (id !== undefined) {
      resyncContainerLights(this.getContainer(id), light);
      return;
    }
    for (const entry of this.entries.values()) {
      resyncContainerLights(entry.managed.getContainer(), light);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cancelLoads();
    for (const entry of this.entries.values()) {
      entry.managed.dispose();
    }
    this.entries.clear();
    this.loadedIds.clear();
    this.settledIds.clear();
  }

  protected isInactive(): boolean {
    return this.disposed || this.scene.isDisposed;
  }

  private async loadModel(id: Id): Promise<boolean> {
    const entry = this.entries.get(id);
    if (!entry || this.skipsRemoteLoads || this.isInactive()) {
      return false;
    }
    let ok: boolean;
    try {
      ok = await entry.managed.ensureLoaded();
    } catch {
      ok = false;
    }
    if (this.isInactive()) {
      return false;
    }
    this.settledIds.add(id);
    const container = entry.managed.getContainer();
    if (!ok || !container) {
      return false;
    }
    if (!this.preparedContainers.has(container)) {
      for (const mesh of container.meshes) {
        mesh.isPickable = false;
      }
      this.options.prepareContainer?.(container, entry.spec);
      this.preparedContainers.add(container);
    }
    this.loadedIds.add(id);
    return true;
  }

  private markReadyIfSettled(): void {
    if (this.settledIds.size >= this.entries.size) {
      this.markReady();
    }
  }

  private markReady(): void {
    if (this.ready) {
      return;
    }
    this.ready = true;
    this.options.onAllLoaded?.();
  }
}

function createSettledHandle<Id extends string>(completed: boolean): ConcurrentQueueHandle<Id> {
  return runConcurrentQueue<Id>([], () => Promise.resolve(true), {
    isInactive: () => !completed,
  });
}

function resyncContainerLights(container: AssetContainer | null, light?: Light): void {
  if (!container) {
    return;
  }
  const disposeOnDisable = light ? !light.isEnabled() : false;
  for (const mesh of container.meshes) {
    if (light) {
      if (typeof mesh._resyncLightSource === "function") {
        mesh._resyncLightSource(light);
      }
    } else if (typeof mesh._resyncLightSources === "function") {
      mesh._resyncLightSources();
    }
    if (mesh instanceof Mesh) {
      for (const instance of mesh.instances) {
        if (typeof instance._markSubMeshesAsLightDirty === "function") {
          instance._markSubMeshesAsLightDirty(disposeOnDisable);
        }
      }
    }
  }
}
