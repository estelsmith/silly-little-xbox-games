import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
import {
  ModelCatalog,
  type ModelCatalogOptions,
  type ModelCatalogSpec,
} from "../../shared/modelCatalog.ts";
import {
  ATM_KIOSK_MODEL,
  CUKE_MACHINE_MODEL,
  DUMPSTER_MODEL,
  GROW_POT_RACK_MODEL,
  MIXING_STATION_MODEL,
  PACKAGING_STATION_MODEL,
  PINE_TREE_MODEL,
  PLANT_MATURE_MODEL,
  POLICE_CRUISER_MODEL,
  SKATEBOARD_MODEL,
  TRIM_SHEARS_MODEL,
  WATERING_CAN_MODEL,
} from "./assets/models.generated.ts";

export type ScheduleOneModelId =
  | "grow-pot-rack"
  | "plant-mature"
  | "watering-can"
  | "trim-shears"
  | "skateboard"
  | "mixing-station"
  | "packaging-station"
  | "cuke-machine"
  | "atm-kiosk"
  | "police-cruiser"
  | "dumpster"
  | "pine-tree";

const CATALOG_SPECS: readonly ModelCatalogSpec<ScheduleOneModelId>[] = [
  // Interior grow & station assets (4-light budget for purple LED + ambient + sun)
  { id: "grow-pot-rack", asset: GROW_POT_RACK_MODEL, maxSimultaneousLights: 4 },
  { id: "plant-mature", asset: PLANT_MATURE_MODEL, maxSimultaneousLights: 4 },
  { id: "mixing-station", asset: MIXING_STATION_MODEL, maxSimultaneousLights: 4 },
  { id: "packaging-station", asset: PACKAGING_STATION_MODEL, maxSimultaneousLights: 4 },
  // First-person tools & street gear (4-light budget)
  { id: "watering-can", asset: WATERING_CAN_MODEL, maxSimultaneousLights: 4 },
  { id: "trim-shears", asset: TRIM_SHEARS_MODEL, maxSimultaneousLights: 4 },
  { id: "skateboard", asset: SKATEBOARD_MODEL, maxSimultaneousLights: 4 },
  // Town landmarks & patrolling vehicle
  { id: "police-cruiser", asset: POLICE_CRUISER_MODEL, maxSimultaneousLights: 4 },
  { id: "cuke-machine", asset: CUKE_MACHINE_MODEL, maxSimultaneousLights: 3 },
  { id: "atm-kiosk", asset: ATM_KIOSK_MODEL, maxSimultaneousLights: 3 },
  // Distant / repeated street props (capped at 2 lights to keep fragment shader lean)
  { id: "dumpster", asset: DUMPSTER_MODEL, maxSimultaneousLights: 2 },
  { id: "pine-tree", asset: PINE_TREE_MODEL, maxSimultaneousLights: 2 },
];

export const SCHEDULE_ONE_MODEL_IDS: readonly ScheduleOneModelId[] = CATALOG_SPECS.map(
  (spec) => spec.id,
);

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

export class ScheduleOneModelCatalog extends ModelCatalog<ScheduleOneModelId> {
  constructor(
    scene: Scene,
    options: Pick<
      ModelCatalogOptions<ScheduleOneModelId>,
      "loader" | "autoLoad" | "onAllLoaded"
    > = {},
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
