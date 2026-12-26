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
  DEAD_PINE_MODEL,
  EXPLOSIVE_BARREL_MODEL,
  FLAMETHROWER_MODEL,
  HOLO_SHOTGUN_MODEL,
  MAVERICK_TRUCK_MODEL,
  OPERATOR_DRONE_MODEL,
  SLOB_BOSS_MODEL,
  SLUDGE_NEST_MODEL,
  SUPPLY_CRATE_MODEL,
  TACTICAL_HANDS_MODEL,
  TENDRIL_ARCH_MODEL,
  WINCH_PYLON_MODEL,
  WONDERBOY_BAT_MODEL,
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
}

export class ToxicModelCatalog {
  private readonly scene: Scene;
  private readonly assets = new Map<ToxicModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<ToxicModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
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
    if (isHeadless && !options.loader) {
      this.ready = true;
      return;
    }

    if (this.scene.isDisposed) {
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

  isLoaded(id: ToxicModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: ToxicModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  instantiate(id: ToxicModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
    if (this.disposed || this.scene.isDisposed) {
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

  private async loadAll(): Promise<void> {
    await Promise.all(
      TOXIC_MODEL_IDS.map(async (id) => {
        const managed = this.assets.get(id);
        if (!managed) {
          return;
        }
        const ok = await managed.ensureLoaded();
        if (!ok || this.disposed || this.scene.isDisposed) {
          return;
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
      }),
    );

    if (this.disposed || this.scene.isDisposed) {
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
