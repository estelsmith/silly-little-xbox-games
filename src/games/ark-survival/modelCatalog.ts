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
  ALIEN_OBELISK_MODEL,
  CAMPFIRE_MODEL,
  DILOPHOSAUR_MODEL,
  DODO_MODEL,
  PALM_TREE_MODEL,
  PARASAUR_MODEL,
  RAPTOR_MODEL,
  STONE_PICK_MODEL,
  SUPPLY_BEACON_MODEL,
  THATCH_HUT_MODEL,
  TREX_MODEL,
  TRIKE_MODEL,
} from "./assets/models.generated.ts";
import type { ArkModelId } from "./types.ts";

interface CatalogEntrySpec {
  readonly id: ArkModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // Hero dinosaurs (4-light budget: sun, hemi, campfire, torch)
  { id: "dodo", asset: DODO_MODEL, maxSimultaneousLights: 4 },
  { id: "dilophosaur", asset: DILOPHOSAUR_MODEL, maxSimultaneousLights: 4 },
  { id: "parasaur", asset: PARASAUR_MODEL, maxSimultaneousLights: 4 },
  { id: "trike", asset: TRIKE_MODEL, maxSimultaneousLights: 4 },
  { id: "raptor", asset: RAPTOR_MODEL, maxSimultaneousLights: 4 },
  { id: "trex", asset: TREX_MODEL, maxSimultaneousLights: 4 },
  // Iconic landmarks, placed structures & first-person tool (4-light budget)
  { id: "alien-obelisk", asset: ALIEN_OBELISK_MODEL, maxSimultaneousLights: 4 },
  { id: "supply-beacon", asset: SUPPLY_BEACON_MODEL, maxSimultaneousLights: 4 },
  { id: "campfire", asset: CAMPFIRE_MODEL, maxSimultaneousLights: 4 },
  { id: "thatch-hut", asset: THATCH_HUT_MODEL, maxSimultaneousLights: 4 },
  { id: "stone-pick", asset: STONE_PICK_MODEL, maxSimultaneousLights: 4 },
  // Repeated tropical foliage (lean 2-light shader cap)
  { id: "palm-tree", asset: PALM_TREE_MODEL, maxSimultaneousLights: 2 },
];

export const ARK_MODEL_IDS: readonly ArkModelId[] = CATALOG_SPECS.map((spec) => spec.id);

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

export interface ArkModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
}

/**
 * Manages asynchronous loading, light-budget capping, and instancing for all 12
 * compiled `.glb` models in `ark-survival`.
 */
export class ArkModelCatalog {
  private readonly scene: Scene;
  private readonly assets = new Map<ArkModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<ArkModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: ArkModelCatalogOptions = {}) {
    this.scene = scene;
    this.onAllLoaded = options.onAllLoaded;

    if (scene.isDisposed) {
      return;
    }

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
    if (isHeadless && !options.loader) {
      this.ready = true;
      return;
    }

    void this.loadAll();
  }

  areModelsReady(): boolean {
    return this.ready;
  }

  getLoadedCount(): number {
    return this.loadedIds.size;
  }

  getTotalCount(): number {
    return this.assets.size;
  }

  isLoaded(id: ArkModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: ArkModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  private isInactive(): boolean {
    return this.disposed || this.scene.isDisposed;
  }

  instantiate(id: ArkModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
    if (this.isInactive()) {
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
    if (this.isInactive()) {
      return;
    }

    await Promise.all(
      ARK_MODEL_IDS.map(async (id) => {
        if (this.isInactive()) {
          return;
        }
        const managed = this.assets.get(id);
        if (!managed) {
          return;
        }
        const ok = await managed.ensureLoaded();
        if (!ok || this.isInactive()) {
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

    if (this.isInactive()) {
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
