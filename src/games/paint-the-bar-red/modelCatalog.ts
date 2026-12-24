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

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
}

function normalizeMaterialForScene(material: Material): void {
  const mat = material as PbrLikeMaterial;
  // Match Babylon linear range falloff so warm bar canopy & zone accent lights illuminate cleanly
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }
}

export interface BarModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
}

export class BarModelCatalog {
  private readonly assets = new Map<BarModelId, ManagedModelAsset>();
  private readonly onAllLoaded: (() => void) | undefined;
  private disposed = false;
  private ready = false;
  private loadedCount = 0;

  constructor(scene: Scene, options: BarModelCatalogOptions = {}) {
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
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    if (isHeadless && !options.loader) {
      this.ready = true;
      return;
    }

    void this.loadAll();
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

  isLoaded(id: BarModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: BarModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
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

  private async loadAll(): Promise<void> {
    const entries = Array.from(this.assets.entries());
    await Promise.all(
      entries.map(async ([, managed]) => {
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
        this.loadedCount += 1;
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
    for (const [, managed] of this.assets) {
      managed.dispose();
    }
    this.assets.clear();
  }
}
