import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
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

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  maxSimultaneousLights?: number;
}

function normalizeMaterialForScene(material: Material): void {
  const mat = material as PbrLikeMaterial;
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }
  if ("maxSimultaneousLights" in mat && typeof mat.maxSimultaneousLights === "number") {
    mat.maxSimultaneousLights = MAX_SCENE_LIGHTS;
  }
}

export interface SquirrelModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
}

export class SquirrelModelCatalog {
  private readonly assets = new Map<SquirrelModelId, ManagedModelAsset>();
  private readonly onAllLoaded: (() => void) | undefined;
  private disposed = false;
  private ready = false;
  private loadedCount = 0;
  private loadPromise: Promise<void> | null = null;

  constructor(scene: Scene, options: SquirrelModelCatalogOptions = {}) {
    this.onAllLoaded = options.onAllLoaded;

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
    if (isHeadless && !options.loader) {
      this.ready = true;
      return;
    }

    void this.loadAll();
  }

  getTotalCount(): number {
    return this.assets.size;
  }

  getLoadedCount(): number {
    return this.loadedCount;
  }

  isReady(): boolean {
    return this.ready;
  }

  isLoaded(id: SquirrelModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  loadAll(): Promise<void> {
    if (this.disposed) {
      return Promise.resolve();
    }
    if (this.ready) {
      return Promise.resolve();
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }

    const entries = Array.from(this.assets.entries());
    this.loadPromise = Promise.all(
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
    ).then(() => {
      if (this.disposed) {
        return;
      }
      this.ready = true;
      this.onAllLoaded?.();
    });

    return this.loadPromise;
  }

  instantiate(
    id: SquirrelModelId,
    namePrefix: string,
    freezeWorldMatrix = false,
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
    this.loadPromise = null;
    for (const [, managed] of this.assets) {
      managed.dispose();
    }
    this.assets.clear();
  }
}
