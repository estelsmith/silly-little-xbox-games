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
  ASSAULT_RIFLE_MODEL,
  BARRACKS_TERMINAL_MODEL,
  DEAD_PINE_MODEL,
  EXPLOSIVE_BARREL_MODEL,
  FLAMETHROWER_MODEL,
  HOLO_SHOTGUN_MODEL,
  MAVERICK_TRUCK_MODEL,
  OPERATOR_DRONE_MODEL,
  RANGE_TARGET_MODEL,
  SANDBAG_BUNKER_MODEL,
  SLOB_BOSS_MODEL,
  SLUDGE_NEST_MODEL,
  SUPPLY_CRATE_MODEL,
  TACTICAL_HANDS_MODEL,
  TENDRIL_ARCH_MODEL,
  WINCH_PYLON_MODEL,
  WONDERBOY_BAT_MODEL,
  WRECKED_CAR_MODEL,
  ZOMBIE_NUKER_MODEL,
  ZOMBIE_ROAMER_MODEL,
  ZOMBIE_SPITTER_MODEL,
  ZOMBIE_SPRINTER_MODEL,
} from "./assets/models.generated.ts";
import type { ToxicModelId } from "./types.ts";

interface CatalogEntrySpec {
  readonly id: ToxicModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // Hero vehicle, FPS viewmodels, drone, boss, and Sludge Nests (4-light budget)
  { id: "maverick-truck", asset: MAVERICK_TRUCK_MODEL, maxSimultaneousLights: 4 },
  { id: "assault-rifle", asset: ASSAULT_RIFLE_MODEL, maxSimultaneousLights: 4 },
  { id: "holo-shotgun", asset: HOLO_SHOTGUN_MODEL, maxSimultaneousLights: 4 },
  { id: "flamethrower", asset: FLAMETHROWER_MODEL, maxSimultaneousLights: 4 },
  { id: "wonderboy-bat", asset: WONDERBOY_BAT_MODEL, maxSimultaneousLights: 4 },
  { id: "tactical-hands", asset: TACTICAL_HANDS_MODEL, maxSimultaneousLights: 4 },
  { id: "operator-drone", asset: OPERATOR_DRONE_MODEL, maxSimultaneousLights: 4 },
  { id: "slob-boss", asset: SLOB_BOSS_MODEL, maxSimultaneousLights: 4 },
  { id: "sludge-nest", asset: SLUDGE_NEST_MODEL, maxSimultaneousLights: 4 },
  // Articulated zombie horde & repeated valley props (lean 2–3 light shader budget)
  { id: "zombie-roamer", asset: ZOMBIE_ROAMER_MODEL, maxSimultaneousLights: 2 },
  { id: "zombie-sprinter", asset: ZOMBIE_SPRINTER_MODEL, maxSimultaneousLights: 2 },
  { id: "zombie-nuker", asset: ZOMBIE_NUKER_MODEL, maxSimultaneousLights: 2 },
  { id: "zombie-spitter", asset: ZOMBIE_SPITTER_MODEL, maxSimultaneousLights: 2 },
  { id: "winch-pylon", asset: WINCH_PYLON_MODEL, maxSimultaneousLights: 2 },
  { id: "dead-pine", asset: DEAD_PINE_MODEL, maxSimultaneousLights: 2 },
  { id: "explosive-barrel", asset: EXPLOSIVE_BARREL_MODEL, maxSimultaneousLights: 2 },
  { id: "supply-crate", asset: SUPPLY_CRATE_MODEL, maxSimultaneousLights: 3 },
  { id: "tendril-arch", asset: TENDRIL_ARCH_MODEL, maxSimultaneousLights: 2 },
  // PS3 Outpost Hub & Sludge Valley set-dressing props
  { id: "wrecked-car", asset: WRECKED_CAR_MODEL, maxSimultaneousLights: 2 },
  { id: "sandbag-bunker", asset: SANDBAG_BUNKER_MODEL, maxSimultaneousLights: 2 },
  { id: "barracks-terminal", asset: BARRACKS_TERMINAL_MODEL, maxSimultaneousLights: 4 },
  { id: "range-target", asset: RANGE_TARGET_MODEL, maxSimultaneousLights: 3 },
];

export const TOXIC_MODEL_IDS: readonly ToxicModelId[] = CATALOG_SPECS.map((spec) => spec.id);

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  disableLighting?: boolean;
}

function normalizeMaterialForScene(material: Material): void {
  if (material.isFrozen) {
    return;
  }
  const mat = material as PbrLikeMaterial;
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }
  material.freeze();
}

export interface ToxicModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
  readonly autoLoad?: boolean;
}

export interface ProgressiveModelLoadOptions {
  readonly batchSize?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly onModelLoaded?: (loaded: number, total: number, id: ToxicModelId) => void;
}

export class ToxicModelCatalog {
  private readonly scene: Scene;
  private readonly assets = new Map<ToxicModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<ToxicModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly skipNetworkLoad: boolean;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: ToxicModelCatalogOptions = {}) {
    this.scene = scene;
    this.onAllLoaded = options.onAllLoaded;

    for (const spec of CATALOG_SPECS) {
      this.assets.set(
        spec.id,
        createManagedModelAsset(spec.asset, scene, {
          maxSimultaneousLights: spec.maxSimultaneousLights,
          freezeMaterials: true,
          ...(options.loader ? { loader: options.loader } : {}),
        }),
      );
    }

    // In headless NullEngine tests without a mock loader, stay synchronous with procedural fallbacks
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    this.skipNetworkLoad = isHeadless && !options.loader;
    if (this.skipNetworkLoad) {
      if (options.autoLoad !== false) {
        this.ready = true;
      }
      return;
    }

    if (this.scene.isDisposed) {
      return;
    }

    if (options.autoLoad !== false) {
      void this.loadAll();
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

  isLoaded(id: ToxicModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: ToxicModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  private isAborted(): boolean {
    return this.disposed || this.scene.isDisposed;
  }

  instantiate(id: ToxicModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
    if (this.isAborted()) {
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

  async loadProgressive(options: ProgressiveModelLoadOptions = {}): Promise<boolean> {
    if (this.isAborted()) {
      return false;
    }

    if (this.skipNetworkLoad) {
      await options.yieldFrame?.();
      if (this.isAborted()) {
        return false;
      }
      this.ready = true;
      this.onAllLoaded?.();
      return true;
    }

    const rawBatchSize = options.batchSize ?? 3;
    const batchSize = Number.isFinite(rawBatchSize) ? Math.max(1, Math.floor(rawBatchSize)) : 3;
    const total = TOXIC_MODEL_IDS.length;
    let completed = this.loadedIds.size;
    const pendingIds = TOXIC_MODEL_IDS.filter((id) => !this.loadedIds.has(id));

    for (let i = 0; i < pendingIds.length; i += batchSize) {
      if (this.isAborted()) {
        return false;
      }

      const batch = pendingIds.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (id) => {
          const ok = await this.loadSingleModel(id);
          if (this.isAborted()) {
            return;
          }
          if (ok) {
            completed += 1;
            options.onModelLoaded?.(completed, total, id);
          }
        }),
      );

      if (this.isAborted()) {
        return false;
      }

      if (i + batchSize < pendingIds.length && options.yieldFrame) {
        await options.yieldFrame();
        if (this.isAborted()) {
          return false;
        }
      }
    }

    if (this.isAborted()) {
      return false;
    }

    this.ready = true;
    this.onAllLoaded?.();
    return true;
  }

  private async loadSingleModel(id: ToxicModelId): Promise<boolean> {
    const managed = this.assets.get(id);
    if (!managed) {
      return false;
    }
    const ok = await managed.ensureLoaded();
    if (!ok || this.isAborted()) {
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

  private async loadAll(): Promise<void> {
    await Promise.all(TOXIC_MODEL_IDS.map((id) => this.loadSingleModel(id)));

    if (this.isAborted()) {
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
    for (const managed of this.assets.values()) {
      managed.dispose();
    }
    this.assets.clear();
    this.loadedIds.clear();
  }
}
