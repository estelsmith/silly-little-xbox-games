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

export interface MecchaModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
}

export class MecchaModelCatalog {
  private readonly assets = new Map<MecchaModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<MecchaModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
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
    if (isHeadless && !options.loader) {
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

  private async loadAll(): Promise<void> {
    await Promise.all(
      MECCHA_MODEL_IDS.map(async (id) => {
        const managed = this.assets.get(id);
        if (!managed) {
          return;
        }
        const ok = await managed.ensureLoaded();
        if (!ok || this.disposed) {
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

    if (this.disposed) {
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
