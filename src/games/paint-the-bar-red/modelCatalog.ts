import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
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
  BROKEN_BOTTLE_MODEL,
  CAFETERIA_TABLE_MODEL,
  CAFETERIA_TRAY_MODEL,
  DISCO_BALL_MODEL,
  DJ_BOOTH_MODEL,
  DUMBBELL_MODEL,
  KATANA_MODEL,
  KITCHEN_CLEAVER_MODEL,
  MACHETE_MODEL,
  MOOSE_HEAD_MODEL,
  NUNCHUCKS_MODEL,
  PIMP_CANE_MODEL,
  POLICE_BATON_MODEL,
  POOL_CUE_MODEL,
  POOL_TABLE_MODEL,
  STAGE_AMP_MODEL,
  WOODEN_CHAIR_MODEL,
} from "./assets/models.generated.ts";
import type { LevelId } from "./config.ts";

export type BarModelId =
  | "beer-bottle"
  | "broken-bottle"
  | "pool-cue"
  | "baseball-bat"
  | "kitchen-cleaver"
  | "machete"
  | "katana"
  | "pimp-cane"
  | "nunchucks"
  | "police-baton"
  | "cafeteria-tray"
  | "dumbbell"
  | "bar-stool"
  | "wooden-chair"
  | "pool-table"
  | "moose-head"
  | "stage-amp"
  | "disco-ball"
  | "dj-booth"
  | "cafeteria-table";

interface CatalogEntrySpec {
  readonly id: BarModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // First-person & pickupable weapons (4-light rig)
  { id: "beer-bottle", asset: BEER_BOTTLE_MODEL, maxSimultaneousLights: 4 },
  { id: "broken-bottle", asset: BROKEN_BOTTLE_MODEL, maxSimultaneousLights: 4 },
  { id: "pool-cue", asset: POOL_CUE_MODEL, maxSimultaneousLights: 4 },
  { id: "baseball-bat", asset: BASEBALL_BAT_MODEL, maxSimultaneousLights: 4 },
  { id: "kitchen-cleaver", asset: KITCHEN_CLEAVER_MODEL, maxSimultaneousLights: 4 },
  { id: "machete", asset: MACHETE_MODEL, maxSimultaneousLights: 4 },
  { id: "katana", asset: KATANA_MODEL, maxSimultaneousLights: 4 },
  { id: "pimp-cane", asset: PIMP_CANE_MODEL, maxSimultaneousLights: 4 },
  { id: "nunchucks", asset: NUNCHUCKS_MODEL, maxSimultaneousLights: 4 },
  { id: "police-baton", asset: POLICE_BATON_MODEL, maxSimultaneousLights: 4 },
  { id: "cafeteria-tray", asset: CAFETERIA_TRAY_MODEL, maxSimultaneousLights: 4 },
  { id: "dumbbell", asset: DUMBBELL_MODEL, maxSimultaneousLights: 4 },
  // Biker Bar, Disco & Prison furniture & iconic landmarks
  { id: "bar-stool", asset: BAR_STOOL_MODEL, maxSimultaneousLights: 4 },
  { id: "wooden-chair", asset: WOODEN_CHAIR_MODEL, maxSimultaneousLights: 4 },
  { id: "pool-table", asset: POOL_TABLE_MODEL, maxSimultaneousLights: 4 },
  { id: "moose-head", asset: MOOSE_HEAD_MODEL, maxSimultaneousLights: 4 },
  { id: "stage-amp", asset: STAGE_AMP_MODEL, maxSimultaneousLights: 4 },
  { id: "disco-ball", asset: DISCO_BALL_MODEL, maxSimultaneousLights: 4 },
  { id: "dj-booth", asset: DJ_BOOTH_MODEL, maxSimultaneousLights: 4 },
  { id: "cafeteria-table", asset: CAFETERIA_TABLE_MODEL, maxSimultaneousLights: 4 },
];

export const BAR_MODEL_IDS: readonly BarModelId[] = CATALOG_SPECS.map((spec) => spec.id);

const SHARED_LEVEL_MODEL_IDS: readonly BarModelId[] = [
  "beer-bottle",
  "broken-bottle",
  "pool-cue",
  "baseball-bat",
  "kitchen-cleaver",
  "machete",
  "katana",
  "bar-stool",
  "wooden-chair",
];

export const LEVEL_MODEL_IDS: Readonly<Record<LevelId, readonly BarModelId[]>> = {
  "biker-bar": [...SHARED_LEVEL_MODEL_IDS, "pool-table", "moose-head", "stage-amp"],
  disco: [...SHARED_LEVEL_MODEL_IDS, "pimp-cane", "nunchucks", "disco-ball", "dj-booth"],
  prison: [
    ...SHARED_LEVEL_MODEL_IDS,
    "police-baton",
    "cafeteria-tray",
    "dumbbell",
    "cafeteria-table",
  ],
};

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
}

function normalizeMaterialForScene(material: Material): void {
  const mat = material as PbrLikeMaterial;
  // Works safely for both PBRMaterial (disabling physical falloff to match Babylon linear range)
  // and StandardMaterial (auto-converted textureless glTF materials from shared/modelAssets.ts).
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }
  material.freeze();
}

export interface BarModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly initialLevelId?: LevelId;
  readonly onAllLoaded?: () => void;
}

export class BarModelCatalog {
  private readonly assets = new Map<BarModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<BarModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly headlessNoLoader: boolean;
  private activeLevelId: LevelId | null = null;
  private loadGeneration = 0;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: BarModelCatalogOptions = {}) {
    this.onAllLoaded = options.onAllLoaded;
    this.activeLevelId = options.initialLevelId ?? null;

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

    const initialIds = this.activeLevelId ? LEVEL_MODEL_IDS[this.activeLevelId] : BAR_MODEL_IDS;
    void this.loadModels(initialIds);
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
      }
    }

    const allAlreadyLoaded = requiredIds.every((id) => this.isLoaded(id));
    if (allAlreadyLoaded) {
      this.ready = true;
      this.onAllLoaded?.();
      return;
    }

    this.ready = false;
    void this.loadModels(requiredIds);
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
    const inst = managed.instantiate(options);
    if (inst) {
      for (const mesh of inst.root.getChildMeshes(false)) {
        mesh.isPickable = false;
      }
    }
    return inst;
  }

  private async loadSingle(
    id: BarModelId,
    managed: ManagedModelAsset,
    generation: number,
  ): Promise<boolean> {
    if (managed.isLoaded()) {
      this.loadedIds.add(id);
      return false;
    }
    const ok = await managed.ensureLoaded();
    if (!ok || this.disposed) {
      return false;
    }
    // If a level switch superseded this load and the model is no longer needed, release it
    if (generation !== this.loadGeneration) {
      const activeRequired = this.activeLevelId ? LEVEL_MODEL_IDS[this.activeLevelId] : null;
      if (activeRequired && !activeRequired.includes(id)) {
        managed.dispose();
        this.loadedIds.delete(id);
      }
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
    for (const [, managed] of this.assets) {
      managed.dispose();
    }
    this.assets.clear();
    this.loadedIds.clear();
  }
}
