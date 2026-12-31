import type { Light } from "@babylonjs/core/Lights/light";
import type { Material } from "@babylonjs/core/Materials/material";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import type { ConcurrentQueueHandle } from "../../shared/babylonLoading.ts";
import {
  ModelCatalog,
  type ModelCatalogLoadOptions,
  type ModelCatalogOptions,
  type ModelCatalogSpec,
} from "../../shared/modelCatalog.ts";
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

interface BarModelSpec extends ModelCatalogSpec<BarModelId> {
  /** Keep native glTF PBRMaterial for metallic/glass/emissive models so scene .env IBL gleams cleanly. */
  readonly preservePbr: boolean;
}

const CATALOG_SPECS: readonly BarModelSpec[] = [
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

export interface BarModelCatalogOptions extends Pick<
  ModelCatalogOptions<BarModelId>,
  "loader" | "autoLoad" | "onAllLoaded"
> {
  readonly initialLevelId?: LevelId;
}

export interface BarModelCatalogLoadOptions extends Omit<
  ModelCatalogLoadOptions<BarModelId>,
  "ids"
> {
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

/**
 * Keeps only the active level's models in memory. Readiness, totals and `onAllLoaded` all refer to
 * that level, not to the whole catalog.
 */
export class BarModelCatalog extends ModelCatalog<BarModelId, BarModelSpec> {
  private readonly lightObservers: Array<{
    readonly light: Light;
    readonly observer: Observer<boolean>;
  }> = [];
  private readonly onLevelLoaded: (() => void) | undefined;
  private activeLevelId: LevelId | null;
  /** Bumped on every level load or switch, so results of a superseded load are ignored. */
  private loadGeneration = 0;
  private levelReady: boolean;

  constructor(scene: Scene, options: BarModelCatalogOptions = {}) {
    super(scene, CATALOG_SPECS, {
      ...(options.loader ? { loader: options.loader } : {}),
      autoLoad: false,
      resolveAssetOptions: (spec) => ({
        optimizeTexturelessPbr: options.loader ? false : !spec.preservePbr,
      }),
      prepareContainer: (container) => {
        for (const mat of container.materials) {
          normalizeMaterialForScene(mat);
        }
      },
    });
    this.onLevelLoaded = options.onAllLoaded;
    this.activeLevelId = options.initialLevelId ?? null;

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

    this.levelReady = this.skipsRemoteLoads;
    if (!this.skipsRemoteLoads && options.autoLoad !== false) {
      this.loadActiveLevelAtOnce();
    }
  }

  /** True once every model of the active level has loaded or failed. */
  override isReady(): boolean {
    return this.levelReady;
  }

  override getTotalCount(): number {
    return this.getActiveLevelIds().length;
  }

  /**
   * Switches the active scenario, disposing unused level-exclusive containers from other
   * scenarios and lazily loading only the models needed for `levelId`.
   * Call AFTER disposing the previous level's environment & dynamic instances.
   */
  setActiveLevel(levelId: LevelId): void {
    if (this.isInactive()) {
      return;
    }
    this.activeLevelId = levelId;
    if (this.skipsRemoteLoads) {
      return;
    }

    // Unloading also discards fetches still in flight, so an inactive level never reaches VRAM
    const requiredSet = new Set<BarModelId>(LEVEL_MODEL_IDS[levelId]);
    for (const id of this.ids) {
      if (!requiredSet.has(id)) {
        this.unload(id);
      }
    }
    this.loadActiveLevelAtOnce();
  }

  /**
   * Starts a concurrency-limited progressive load of the active level's required models.
   * Safe to invoke when constructed with `autoLoad: false`; returns a cancellable handle
   * whose `promise` resolves after `isReady()` has been updated.
   */
  startActiveLevelLoad(
    options: BarModelCatalogLoadOptions = {},
  ): ConcurrentQueueHandle<BarModelId> {
    this.cancelLoads();
    const { notifyOnComplete, ...loadOptions } = options;
    const ids = this.getActiveLevelIds();
    if (this.isInactive()) {
      return this.load({ ids });
    }

    const generation = ++this.loadGeneration;
    const finish = (): void => {
      this.levelReady = true;
      if (notifyOnComplete !== false) {
        this.onLevelLoaded?.();
      }
    };
    if (this.skipsRemoteLoads || ids.every((id) => this.isLoaded(id))) {
      finish();
      return this.load({ ids });
    }

    this.levelReady = false;
    const queue = this.load({ ...loadOptions, ids });
    return {
      ...queue,
      promise: queue.promise.then((completed) => {
        if (!completed || generation !== this.loadGeneration) {
          return false;
        }
        finish();
        return true;
      }),
    };
  }

  /**
   * On-demand loader for an individual model (e.g., cross-level debug `equipWeapon`).
   */
  ensureModelLoaded(id: BarModelId): void {
    if (this.isLoaded(id)) {
      return;
    }
    const generation = this.loadGeneration;
    void this.ensureModel(id).then((loaded) => {
      if (loaded && !this.isInactive() && generation === this.loadGeneration) {
        this.onLevelLoaded?.();
      }
    });
  }

  override dispose(): void {
    this.loadGeneration += 1;
    for (const entry of this.lightObservers) {
      entry.light.onEnabledStateChangedObservable.remove(entry.observer);
    }
    this.lightObservers.length = 0;
    super.dispose();
  }

  private getActiveLevelIds(): readonly BarModelId[] {
    return this.activeLevelId ? LEVEL_MODEL_IDS[this.activeLevelId] : this.ids;
  }

  private loadActiveLevelAtOnce(): void {
    this.startActiveLevelLoad({ concurrency: this.getActiveLevelIds().length });
  }

  private markDynamicFxLitModelsDirty(): void {
    const dirtyMats = new Set<Material>();
    for (const id of this.ids) {
      if ((this.getSpec(id)?.maxSimultaneousLights ?? 0) <= 4) {
        continue;
      }
      for (const mat of this.getContainer(id)?.materials ?? []) {
        if (mat.isFrozen) {
          dirtyMats.add(mat);
        }
      }
    }
    markFrozenMaterialsLightDirty(this.scene, dirtyMats);
  }
}
