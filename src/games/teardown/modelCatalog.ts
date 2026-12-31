import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
import {
  ModelCatalog,
  type ModelCatalogOptions,
  type ModelCatalogSpec,
} from "../../shared/modelCatalog.ts";
import {
  ALARM_BOX_MODEL,
  BLOWTORCH_MODEL,
  DUMP_TRUCK_MODEL,
  ESCAPE_VAN_MODEL,
  EXTINGUISHER_MODEL,
  HEIST_TARGET_MODEL,
  PIPE_BOMB_MODEL,
  PROPANE_TANK_MODEL,
  SHOTGUN_MODEL,
  SLEDGEHAMMER_MODEL,
  SPORTS_CAR_MODEL,
  SPRAY_CAN_MODEL,
} from "./assets/models.generated.ts";
import type { TeardownModelId } from "./types.ts";

const CATALOG_SPECS: readonly ModelCatalogSpec<TeardownModelId>[] = [
  // First-person viewmodels, drivable/escape vehicles & hero targets (4-light budget)
  { id: "sledgehammer", asset: SLEDGEHAMMER_MODEL, maxSimultaneousLights: 4 },
  { id: "shotgun", asset: SHOTGUN_MODEL, maxSimultaneousLights: 4 },
  { id: "blowtorch", asset: BLOWTORCH_MODEL, maxSimultaneousLights: 4 },
  { id: "spray-can", asset: SPRAY_CAN_MODEL, maxSimultaneousLights: 4 },
  { id: "pipe-bomb", asset: PIPE_BOMB_MODEL, maxSimultaneousLights: 4 },
  { id: "extinguisher", asset: EXTINGUISHER_MODEL, maxSimultaneousLights: 4 },
  { id: "dump-truck", asset: DUMP_TRUCK_MODEL, maxSimultaneousLights: 4 },
  { id: "sports-car", asset: SPORTS_CAR_MODEL, maxSimultaneousLights: 4 },
  { id: "escape-van", asset: ESCAPE_VAN_MODEL, maxSimultaneousLights: 4 },
  { id: "heist-target", asset: HEIST_TARGET_MODEL, maxSimultaneousLights: 4 },
  // Repeated smaller yard props (lean 2-light budget)
  { id: "propane-tank", asset: PROPANE_TANK_MODEL, maxSimultaneousLights: 2 },
  { id: "alarm-box", asset: ALARM_BOX_MODEL, maxSimultaneousLights: 2 },
];

export const TEARDOWN_MODEL_IDS: readonly TeardownModelId[] = CATALOG_SPECS.map((spec) => spec.id);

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

export class TeardownModelCatalog extends ModelCatalog<TeardownModelId> {
  constructor(
    scene: Scene,
    options: Pick<ModelCatalogOptions<TeardownModelId>, "loader" | "autoLoad" | "onAllLoaded"> = {},
  ) {
    super(scene, CATALOG_SPECS, {
      ...options,
      prepareContainer: (container) => {
        for (const material of container.materials) {
          normalizeMaterialForScene(material);
        }
      },
    });
  }
}
