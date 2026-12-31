import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
import {
  ModelCatalog,
  type ModelCatalogOptions,
  type ModelCatalogSpec,
} from "../../shared/modelCatalog.ts";
import {
  AUTUMN_TREE_MODEL,
  CAMP_MACHETE_MODEL,
  GHOST_SLASHER_MODEL,
  HEDGE_ROW_MODEL,
  HUNTING_KNIFE_MODEL,
  JACK_O_LANTERN_MODEL,
  JASON_SLASHER_MODEL,
  KITCHEN_KNIFE_MODEL,
  PARK_BENCH_MODEL,
  RETRO_SEDAN_MODEL,
  STREET_LAMP_MODEL,
  SUBURBAN_HOUSE_A_MODEL,
  SUBURBAN_HOUSE_B_MODEL,
  SUBURBAN_HOUSE_OPEN_MODEL,
  THE_SHAPE_MODEL,
  TOWNSPERSON_COAT_MODEL,
  TOWNSPERSON_JACKET_MODEL,
  TOWNSPERSON_SWEATER_MODEL,
  WOODEN_FENCE_MODEL,
} from "./assets/models.generated.ts";

export type ShapeModelId =
  | "the-shape"
  | "jason-slasher"
  | "ghost-slasher"
  | "townsperson-jacket"
  | "townsperson-coat"
  | "townsperson-sweater"
  | "kitchen-knife"
  | "camp-machete"
  | "hunting-knife"
  | "suburban-house-a"
  | "suburban-house-b"
  | "suburban-house-open"
  | "retro-sedan"
  | "street-lamp"
  | "autumn-tree"
  | "hedge-row"
  | "jack-o-lantern"
  | "park-bench"
  | "wooden-fence";

const CATALOG_SPECS: readonly ModelCatalogSpec<ShapeModelId>[] = [
  // Articulated characters + first-person weapons (up to 6 lights: moon + hemi + 4 nearest streetlamps)
  { id: "the-shape", asset: THE_SHAPE_MODEL, maxSimultaneousLights: 6 },
  { id: "jason-slasher", asset: JASON_SLASHER_MODEL, maxSimultaneousLights: 6 },
  { id: "ghost-slasher", asset: GHOST_SLASHER_MODEL, maxSimultaneousLights: 6 },
  { id: "townsperson-jacket", asset: TOWNSPERSON_JACKET_MODEL, maxSimultaneousLights: 6 },
  { id: "townsperson-coat", asset: TOWNSPERSON_COAT_MODEL, maxSimultaneousLights: 6 },
  { id: "townsperson-sweater", asset: TOWNSPERSON_SWEATER_MODEL, maxSimultaneousLights: 6 },
  { id: "kitchen-knife", asset: KITCHEN_KNIFE_MODEL, maxSimultaneousLights: 6 },
  { id: "camp-machete", asset: CAMP_MACHETE_MODEL, maxSimultaneousLights: 6 },
  { id: "hunting-knife", asset: HUNTING_KNIFE_MODEL, maxSimultaneousLights: 6 },
  // Town architecture & cover props (capped to <= 4 simultaneous lights for WebView2 shader budget)
  { id: "suburban-house-a", asset: SUBURBAN_HOUSE_A_MODEL, maxSimultaneousLights: 4 },
  { id: "suburban-house-b", asset: SUBURBAN_HOUSE_B_MODEL, maxSimultaneousLights: 4 },
  { id: "suburban-house-open", asset: SUBURBAN_HOUSE_OPEN_MODEL, maxSimultaneousLights: 4 },
  { id: "retro-sedan", asset: RETRO_SEDAN_MODEL, maxSimultaneousLights: 4 },
  { id: "street-lamp", asset: STREET_LAMP_MODEL, maxSimultaneousLights: 3 },
  { id: "autumn-tree", asset: AUTUMN_TREE_MODEL, maxSimultaneousLights: 4 },
  { id: "hedge-row", asset: HEDGE_ROW_MODEL, maxSimultaneousLights: 4 },
  { id: "jack-o-lantern", asset: JACK_O_LANTERN_MODEL, maxSimultaneousLights: 3 },
  { id: "park-bench", asset: PARK_BENCH_MODEL, maxSimultaneousLights: 4 },
  { id: "wooden-fence", asset: WOODEN_FENCE_MODEL, maxSimultaneousLights: 4 },
];

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
}

function normalizeMaterialForScene(material: Material): void {
  const mat = material as PbrLikeMaterial;
  // Works safely with both PBRMaterial (linear range falloff for streetlamps) and converted StandardMaterial
  if ("usePhysicalLightFalloff" in mat && typeof mat.usePhysicalLightFalloff === "boolean") {
    mat.usePhysicalLightFalloff = false;
  }
  if (!mat.isFrozen) {
    mat.freeze();
  }
}

export class ShapeModelCatalog extends ModelCatalog<ShapeModelId> {
  constructor(
    scene: Scene,
    options: Pick<ModelCatalogOptions<ShapeModelId>, "loader" | "autoLoad" | "onAllLoaded"> = {},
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
