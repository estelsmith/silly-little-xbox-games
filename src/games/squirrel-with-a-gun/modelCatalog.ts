import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
import type { ConcurrentQueueHandle } from "../../shared/babylonLoading.ts";
import {
  ModelCatalog,
  type ModelCatalogLoadOptions,
  type ModelCatalogOptions,
  type ModelCatalogSpec,
} from "../../shared/modelCatalog.ts";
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

const CATALOG_SPECS: readonly ModelCatalogSpec<SquirrelModelId>[] = [
  { id: "squirrel", asset: SQUIRREL_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "agent", asset: AGENT_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "weapon-pistol", asset: WEAPON_PISTOL_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "weapon-smg", asset: WEAPON_SMG_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "weapon-shotgun", asset: WEAPON_SHOTGUN_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "weapon-rocket", asset: WEAPON_ROCKET_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "golden-acorn", asset: GOLDEN_ACORN_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "acorn", asset: ACORN_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "oak-tree", asset: OAK_TREE_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "trash-bin", asset: TRASH_BIN_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "boss-tank", asset: BOSS_TANK_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
];

export const CORE_MODEL_IDS: readonly SquirrelModelId[] = [
  "squirrel",
  "agent",
  "weapon-pistol",
  "weapon-smg",
  "weapon-shotgun",
  "weapon-rocket",
  "golden-acorn",
  "acorn",
  "trash-bin",
];

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  maxSimultaneousLights?: number;
}

function normalizeMaterialForScene(material: Material): void {
  if (material.isFrozen) {
    return;
  }
  const mat = material as PbrLikeMaterial;
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }
  if ("maxSimultaneousLights" in mat && typeof mat.maxSimultaneousLights === "number") {
    mat.maxSimultaneousLights = MAX_SCENE_LIGHTS;
  }
  material.freeze();
}

export class SquirrelModelCatalog extends ModelCatalog<SquirrelModelId> {
  private loadsInFlight = 0;
  private finishedLoad = false;

  constructor(
    scene: Scene,
    options: Pick<ModelCatalogOptions<SquirrelModelId>, "loader" | "autoLoad" | "onAllLoaded"> = {},
  ) {
    super(scene, CATALOG_SPECS, {
      ...options,
      // `load()` below counts loads in fields that do not exist until `super()` returns
      autoLoad: false,
      prepareContainer: (container) => {
        for (const material of container.materials) {
          normalizeMaterialForScene(material);
        }
      },
      prepareInstance: (instance) => {
        for (const mesh of instance.root.getChildMeshes(false)) {
          if (mesh.material) {
            normalizeMaterialForScene(mesh.material);
          }
        }
      },
    });
    if (options.autoLoad !== false) {
      this.load();
    }
  }

  /**
   * True when a requested batch has finished and nothing else is loading. Stage-exclusive models
   * stay unloaded until their stage, so waiting for every model would never end. Headless mounts
   * have nothing to wait for.
   */
  override isReady(): boolean {
    return this.skipsRemoteLoads || (this.finishedLoad && this.loadsInFlight === 0);
  }

  override load(
    options: ModelCatalogLoadOptions<SquirrelModelId> = {},
  ): ConcurrentQueueHandle<SquirrelModelId> {
    const handle = super.load(options);
    if (handle.isDone()) {
      this.finishedLoad ||= !this.isInactive();
      return handle;
    }
    this.loadsInFlight += 1;
    void handle.promise.then((completed) => {
      this.loadsInFlight -= 1;
      this.finishedLoad ||= completed;
    });
    return handle;
  }
}
