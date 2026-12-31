import type { Light } from "@babylonjs/core/Lights/light";
import type { Material } from "@babylonjs/core/Materials/material";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Observer } from "@babylonjs/core/Misc/observable";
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
  BAR_STOOL_MODEL,
  BASEBALL_BAT_MODEL,
  BEER_BOTTLE_MODEL,
  BEER_MUG_MODEL,
  BROKEN_BOTTLE_MODEL,
  BROKEN_CUE_MODEL,
  CAFETERIA_TABLE_MODEL,
  CAFETERIA_TRAY_MODEL,
  DARTBOARD_MODEL,
  DISCO_BALL_MODEL,
  DJ_BOOTH_MODEL,
  DUMBBELL_MODEL,
  JUKEBOX_MODEL,
  KATANA_MODEL,
  KITCHEN_CLEAVER_MODEL,
  LIQUOR_RACK_MODEL,
  MACHETE_MODEL,
  MOOSE_HEAD_MODEL,
  NUNCHUCKS_MODEL,
  PIMP_CANE_MODEL,
  PISTOL_MODEL,
  POLICE_BATON_MODEL,
  POOL_CUE_MODEL,
  POOL_TABLE_MODEL,
  SHOTGUN_MODEL,
  STAGE_AMP_MODEL,
  WOOD_LEG_MODEL,
  WOODEN_CHAIR_MODEL,
} from "./assets/models.generated.ts";
import type { LevelId } from "./config.ts";

export type BarModelId =
  | "beer-bottle"
  | "broken-bottle"
  | "pool-cue"
  | "broken-cue"
  | "wood-leg"
  | "baseball-bat"
  | "kitchen-cleaver"
  | "machete"
  | "katana"
  | "pimp-cane"
  | "nunchucks"
  | "police-baton"
  | "cafeteria-tray"
  | "dumbbell"
  | "shotgun"
  | "pistol"
  | "bar-stool"
  | "wooden-chair"
  | "pool-table"
  | "moose-head"
  | "stage-amp"
  | "disco-ball"
  | "dj-booth"
  | "cafeteria-table"
  | "jukebox"
  | "beer-mug"
  | "liquor-rack"
  | "dartboard";

interface CatalogEntrySpec {
  readonly id: BarModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
  /** Keep native glTF PBRMaterial for metallic/glass/emissive models so scene .env IBL gleams cleanly. */
  readonly preservePbr: boolean;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // First-person & pickupable dynamic weapons (6-light cap so berserkLight, fxFlashLight & disco LED bounce illuminate held weapons)
  { id: "beer-bottle", asset: BEER_BOTTLE_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "broken-bottle", asset: BROKEN_BOTTLE_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "pool-cue", asset: POOL_CUE_MODEL, maxSimultaneousLights: 6, preservePbr: false },
  { id: "broken-cue", asset: BROKEN_CUE_MODEL, maxSimultaneousLights: 6, preservePbr: false },
  { id: "wood-leg", asset: WOOD_LEG_MODEL, maxSimultaneousLights: 6, preservePbr: false },
  { id: "baseball-bat", asset: BASEBALL_BAT_MODEL, maxSimultaneousLights: 6, preservePbr: false },
  {
    id: "kitchen-cleaver",
    asset: KITCHEN_CLEAVER_MODEL,
    maxSimultaneousLights: 6,
    preservePbr: true,
  },
  { id: "machete", asset: MACHETE_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "katana", asset: KATANA_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "pimp-cane", asset: PIMP_CANE_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "nunchucks", asset: NUNCHUCKS_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "police-baton", asset: POLICE_BATON_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  {
    id: "cafeteria-tray",
    asset: CAFETERIA_TRAY_MODEL,
    maxSimultaneousLights: 6,
    preservePbr: true,
  },
  { id: "dumbbell", asset: DUMBBELL_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "shotgun", asset: SHOTGUN_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "pistol", asset: PISTOL_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "bar-stool", asset: BAR_STOOL_MODEL, maxSimultaneousLights: 6, preservePbr: false },
  { id: "wooden-chair", asset: WOODEN_CHAIR_MODEL, maxSimultaneousLights: 6, preservePbr: false },
  // Biker Bar, Disco & Prison static landmarks & furniture (6-light cap on shadow-receiving hero
  // landmarks so hardware InstancedMesh sharing stays enabled without material cloning; 4-light cap on secondary props)
  { id: "pool-table", asset: POOL_TABLE_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "moose-head", asset: MOOSE_HEAD_MODEL, maxSimultaneousLights: 4, preservePbr: false },
  { id: "stage-amp", asset: STAGE_AMP_MODEL, maxSimultaneousLights: 4, preservePbr: true },
  { id: "disco-ball", asset: DISCO_BALL_MODEL, maxSimultaneousLights: 4, preservePbr: true },
  { id: "dj-booth", asset: DJ_BOOTH_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  {
    id: "cafeteria-table",
    asset: CAFETERIA_TABLE_MODEL,
    maxSimultaneousLights: 6,
    preservePbr: true,
  },
  { id: "jukebox", asset: JUKEBOX_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "beer-mug", asset: BEER_MUG_MODEL, maxSimultaneousLights: 4, preservePbr: true },
  { id: "liquor-rack", asset: LIQUOR_RACK_MODEL, maxSimultaneousLights: 6, preservePbr: true },
  { id: "dartboard", asset: DARTBOARD_MODEL, maxSimultaneousLights: 4, preservePbr: false },
];

export const BAR_MODEL_IDS: readonly BarModelId[] = CATALOG_SPECS.map((spec) => spec.id);

const SHARED_LEVEL_MODEL_IDS: readonly BarModelId[] = [
  "beer-bottle",
  "broken-bottle",
  "pool-cue",
  "broken-cue",
  "wood-leg",
  "baseball-bat",
  "kitchen-cleaver",
  "machete",
  "katana",
  "bar-stool",
  "wooden-chair",
];

export const LEVEL_MODEL_IDS: Readonly<Record<LevelId, readonly BarModelId[]>> = {
  "biker-bar": [
    ...SHARED_LEVEL_MODEL_IDS,
    "shotgun",
    "pool-table",
    "moose-head",
    "stage-amp",
    "jukebox",
    "beer-mug",
    "liquor-rack",
    "dartboard",
  ],
  disco: [
    ...SHARED_LEVEL_MODEL_IDS,
    "pimp-cane",
    "nunchucks",
    "disco-ball",
    "dj-booth",
    "beer-mug",
    "liquor-rack",
  ],
  prison: [
    ...SHARED_LEVEL_MODEL_IDS,
    "police-baton",
    "cafeteria-tray",
    "dumbbell",
    "shotgun",
    "pistol",
    "cafeteria-table",
  ],
};

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  environmentIntensity?: number;
}

function normalizeMaterialForScene(material: Material): void {
  const mat = material as PbrLikeMaterial;
  // Works safely for both PBRMaterial (disabling physical falloff to match Babylon linear range
  // while preserving IBL environment sheen) and StandardMaterial (for matte deduplicated wood).
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }
  if ("environmentIntensity" in mat && typeof mat.environmentIntensity === "number") {
    mat.environmentIntensity = Math.max(mat.environmentIntensity, 1.0);
  }
  material.freeze();
}

const DYNAMIC_FX_LIGHT_NAMES = ["bar-berserk-fx-light", "bar-fx-flash-light"] as const;

export interface BarModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly initialLevelId?: LevelId;
  readonly autoLoad?: boolean;
  readonly onAllLoaded?: () => void;
}

export interface BarModelCatalogLoadOptions {
  readonly concurrency?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly onProgress?: (loaded: number, total: number, id: BarModelId, ok: boolean) => void;
  readonly notifyOnComplete?: boolean;
}

/**
 * Marks a set of frozen materials as light-dirty in a single O(N) pass over `scene.meshes`
 * instead of calling `mat.markDirty()` + `mat.markAsDirty(LightDirtyFlag)` per material
 * (which scans every scene mesh twice per material — O(M * N) — and spikes CPU ~38ms on FX light toggles).
 */
export function markFrozenMaterialsLightDirty(
  scene: Scene,
  materials: ReadonlySet<Material>,
): number {
  if (materials.size === 0) {
    return 0;
  }
  type SubMeshEntry = NonNullable<AbstractMesh["subMeshes"]>[number];
  let touchedSubMeshes = 0;
  for (const mesh of scene.meshes) {
    const subs = mesh.subMeshes as SubMeshEntry[] | undefined;
    if (mesh.isDisposed() || !subs || subs.length === 0) {
      continue;
    }
    const meshMat = mesh.material;
    if (!meshMat) {
      continue;
    }
    const meshMatMatches = materials.has(meshMat);
    if (!meshMatMatches && meshMat.getClassName() !== "MultiMaterial") {
      continue;
    }
    for (const subMesh of subs) {
      const wrappers = subMesh._drawWrappers;
      for (let passId = 0; passId < wrappers.length; passId += 1) {
        const drawWrapper = wrappers[passId];
        if (!drawWrapper) {
          continue;
        }
        const resolvedMat = meshMatMatches ? meshMat : subMesh.getMaterial(true, passId);
        if (!resolvedMat || !materials.has(resolvedMat)) {
          continue;
        }
        drawWrapper._wasPreviouslyReady = false;
        drawWrapper._wasPreviouslyUsingInstances = null;
        const defs = drawWrapper.defines;
        if (defs && typeof defs !== "string") {
          defs.markAsLightDirty();
        }
        touchedSubMeshes += 1;
      }
    }
  }
  if (touchedSubMeshes > 0) {
    scene.resetCachedMaterial();
  }
  return touchedSubMeshes;
}

export class BarModelCatalog {
  private readonly scene: Scene;
  private readonly assets = new Map<BarModelId, ManagedModelAsset>();
  private readonly specs = new Map<BarModelId, CatalogEntrySpec>();
  private readonly loadedIds = new Set<BarModelId>();
  private readonly normalizedIds = new Set<BarModelId>();
  private readonly lightObservers: Array<{
    readonly light: Light;
    readonly observer: Observer<boolean>;
  }> = [];
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly headlessNoLoader: boolean;
  private activeLevelId: LevelId | null = null;
  private activeQueue: ConcurrentQueueHandle<BarModelId> | null = null;
  private loadGeneration = 0;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: BarModelCatalogOptions = {}) {
    this.scene = scene;
    this.onAllLoaded = options.onAllLoaded;
    this.activeLevelId = options.initialLevelId ?? null;

    for (const spec of CATALOG_SPECS) {
      this.specs.set(spec.id, spec);
      this.assets.set(
        spec.id,
        createManagedModelAsset(spec.asset, scene, {
          maxSimultaneousLights: spec.maxSimultaneousLights,
          optimizeTexturelessPbr: options.loader ? false : !spec.preservePbr,
          ...(options.loader ? { loader: options.loader } : {}),
        }),
      );
    }

    for (const lightName of DYNAMIC_FX_LIGHT_NAMES) {
      const light = scene.getLightByName(lightName);
      if (!light) {
        continue;
      }
      const observer = light.onEnabledStateChangedObservable.add(() => {
        this.markDynamicFxLitModelsDirty();
      });
      this.lightObservers.push({ light, observer });
    }

    // In headless NullEngine unit tests without a mock loader, stay synchronous with fallback meshes
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    this.headlessNoLoader = isHeadless && !options.loader;
    if (this.headlessNoLoader) {
      this.ready = true;
      return;
    }

    if (options.autoLoad !== false) {
      const initialIds = this.activeLevelId ? LEVEL_MODEL_IDS[this.activeLevelId] : BAR_MODEL_IDS;
      void this.loadModels(initialIds);
    }
  }

  get totalCount(): number {
    return this.activeLevelId ? LEVEL_MODEL_IDS[this.activeLevelId].length : this.assets.size;
  }

  get loadedModelCount(): number {
    return this.loadedIds.size;
  }

  isReady(): boolean {
    return this.ready;
  }

  isLoaded(id: BarModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: BarModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  /**
   * Switches the active scenario, disposing unused level-exclusive containers from other
   * scenarios and lazily loading only the models needed for `levelId`.
   * Call AFTER disposing the previous level's environment & dynamic instances.
   */
  setActiveLevel(levelId: LevelId): void {
    if (this.disposed) {
      return;
    }
    this.activeQueue?.cancel();
    this.activeQueue = null;
    this.activeLevelId = levelId;
    if (this.headlessNoLoader) {
      this.ready = true;
      return;
    }

    const requiredIds = LEVEL_MODEL_IDS[levelId];
    const requiredSet = new Set<BarModelId>(requiredIds);

    // Dispose unused level-exclusive containers so inactive levels don't bloat VRAM
    for (const id of Array.from(this.loadedIds)) {
      if (!requiredSet.has(id)) {
        const managed = this.assets.get(id);
        managed?.dispose();
        this.loadedIds.delete(id);
        this.normalizedIds.delete(id);
      }
    }

    const allAlreadyLoaded = requiredIds.every((id) => this.isLoaded(id));
    if (allAlreadyLoaded) {
      this.loadGeneration += 1;
      for (const id of requiredIds) {
        const managed = this.assets.get(id);
        if (managed) {
          this.ensureContainerNormalized(id, managed);
          this.loadedIds.add(id);
        }
      }
      this.ready = true;
      this.onAllLoaded?.();
      return;
    }

    this.ready = false;
    void this.loadModels(requiredIds);
  }

  /**
   * Starts a concurrency-limited progressive load of the active level's required models.
   * Safe to invoke when constructed with `autoLoad: false`; returns a cancellable handle
   * whose `promise` resolves after `this.ready` has been updated.
   */
  startActiveLevelLoad(
    options: BarModelCatalogLoadOptions = {},
  ): ConcurrentQueueHandle<BarModelId> {
    this.activeQueue?.cancel();
    this.activeQueue = null;

    const ids = this.activeLevelId ? LEVEL_MODEL_IDS[this.activeLevelId] : BAR_MODEL_IDS;
    if (this.disposed) {
      return runConcurrentQueue<BarModelId>([], () => Promise.resolve(false), {
        isInactive: () => true,
      });
    }
    if (this.headlessNoLoader) {
      this.ready = true;
      if (options.notifyOnComplete !== false) {
        this.onAllLoaded?.();
      }
      return runConcurrentQueue<BarModelId>([], () => Promise.resolve(true), {
        totalCount: ids.length,
      });
    }

    const generation = ++this.loadGeneration;
    const pendingIds: BarModelId[] = [];
    let alreadyLoaded = 0;
    for (const id of ids) {
      const managed = this.assets.get(id);
      if (managed?.isLoaded()) {
        this.ensureContainerNormalized(id, managed);
        this.loadedIds.add(id);
        alreadyLoaded += 1;
      } else {
        pendingIds.push(id);
      }
    }

    if (pendingIds.length === 0) {
      this.ready = true;
      if (options.notifyOnComplete !== false) {
        this.onAllLoaded?.();
      }
      return runConcurrentQueue<BarModelId>([], () => Promise.resolve(true), {
        alreadyLoaded,
        totalCount: ids.length,
      });
    }

    this.ready = false;
    const queueHandle = runConcurrentQueue<BarModelId>(
      pendingIds,
      async (id) => {
        const managed = this.assets.get(id);
        if (!managed) {
          return false;
        }
        return this.loadSingle(id, managed, generation);
      },
      {
        concurrency: options.concurrency ?? 6,
        alreadyLoaded,
        totalCount: ids.length,
        isInactive: () => this.disposed || generation !== this.loadGeneration,
        yieldFrame: options.yieldFrame,
        onItemLoaded: options.onProgress,
      },
    );
    this.activeQueue = queueHandle;

    const completionPromise = queueHandle.promise.then((completed) => {
      if (this.activeQueue === queueHandle) {
        this.activeQueue = null;
      }
      if (!completed || this.disposed || generation !== this.loadGeneration) {
        return false;
      }
      this.ready = true;
      if (options.notifyOnComplete !== false) {
        this.onAllLoaded?.();
      }
      return true;
    });

    return {
      promise: completionPromise,
      prioritize: (id) => queueHandle.prioritize(id),
      cancel: () => {
        if (this.activeQueue === queueHandle) {
          this.activeQueue = null;
        }
        queueHandle.cancel();
      },
      isDone: () => queueHandle.isDone(),
    };
  }

  /**
   * On-demand loader for an individual model (e.g., cross-level debug `equipWeapon`).
   */
  ensureModelLoaded(id: BarModelId): void {
    if (this.disposed || this.headlessNoLoader || this.isLoaded(id)) {
      return;
    }
    const managed = this.assets.get(id);
    if (!managed) {
      return;
    }
    const gen = this.loadGeneration;
    void this.loadSingle(id, managed, gen).then((loaded) => {
      if (loaded && !this.disposed && gen === this.loadGeneration) {
        this.onAllLoaded?.();
      }
    });
  }

  instantiate(id: BarModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
    const managed = this.assets.get(id);
    if (!managed || !managed.isLoaded()) {
      return null;
    }
    this.ensureContainerNormalized(id, managed);
    const inst = managed.instantiate(options);
    if (inst) {
      for (const mesh of inst.root.getChildMeshes(false)) {
        mesh.isPickable = false;
      }
    }
    return inst;
  }

  private ensureContainerNormalized(id: BarModelId, managed: ManagedModelAsset): void {
    if (this.normalizedIds.has(id)) {
      return;
    }
    const container = managed.getContainer();
    if (!container) {
      return;
    }
    for (const mat of container.materials) {
      normalizeMaterialForScene(mat);
    }
    for (const mesh of container.meshes) {
      mesh.isPickable = false;
    }
    this.normalizedIds.add(id);
  }

  private markDynamicFxLitModelsDirty(): void {
    if (this.disposed) {
      return;
    }
    const dirtyMats = new Set<Material>();
    for (const id of this.loadedIds) {
      const spec = this.specs.get(id);
      if (!spec || spec.maxSimultaneousLights <= 4) {
        continue;
      }
      const container = this.assets.get(id)?.getContainer();
      if (!container) {
        continue;
      }
      for (const mat of container.materials) {
        if (mat.isFrozen) {
          dirtyMats.add(mat);
        }
      }
    }
    markFrozenMaterialsLightDirty(this.scene, dirtyMats);
  }

  private async loadSingle(
    id: BarModelId,
    managed: ManagedModelAsset,
    generation: number,
  ): Promise<boolean> {
    if (managed.isLoaded()) {
      this.ensureContainerNormalized(id, managed);
      this.loadedIds.add(id);
      return false;
    }
    const ok = await managed.ensureLoaded();
    if (!ok || this.disposed) {
      return false;
    }
    // If a level switch superseded this load, dispose unused exclusives or normalize retained shared models
    if (generation !== this.loadGeneration) {
      const activeRequired = this.activeLevelId ? LEVEL_MODEL_IDS[this.activeLevelId] : null;
      if (activeRequired && !activeRequired.includes(id)) {
        managed.dispose();
        this.loadedIds.delete(id);
        this.normalizedIds.delete(id);
      } else {
        this.ensureContainerNormalized(id, managed);
        this.loadedIds.add(id);
      }
      return false;
    }
    this.ensureContainerNormalized(id, managed);
    this.loadedIds.add(id);
    return true;
  }

  private async loadModels(ids: readonly BarModelId[]): Promise<void> {
    const generation = ++this.loadGeneration;
    await Promise.all(
      ids.map(async (id) => {
        const managed = this.assets.get(id);
        if (!managed) {
          return;
        }
        await this.loadSingle(id, managed, generation);
      }),
    );

    if (this.disposed || generation !== this.loadGeneration) {
      return;
    }
    this.ready = true;
    this.onAllLoaded?.();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.loadGeneration += 1;
    this.activeQueue?.cancel();
    this.activeQueue = null;
    for (const entry of this.lightObservers) {
      entry.light.onEnabledStateChangedObservable.remove(entry.observer);
    }
    this.lightObservers.length = 0;
    for (const [, managed] of this.assets) {
      managed.dispose();
    }
    this.assets.clear();
    this.specs.clear();
    this.loadedIds.clear();
    this.normalizedIds.clear();
  }
}
