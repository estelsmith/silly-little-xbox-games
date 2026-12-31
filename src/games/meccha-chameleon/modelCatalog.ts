import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
import {
  ModelCatalog,
  type ModelCatalogOptions,
  type ModelCatalogSpec,
} from "../../shared/modelCatalog.ts";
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

const CATALOG_SPECS: readonly ModelCatalogSpec<MecchaModelId>[] = [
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

export class MecchaModelCatalog extends ModelCatalog<MecchaModelId> {
  constructor(
    scene: Scene,
    options: Pick<ModelCatalogOptions<MecchaModelId>, "loader" | "autoLoad" | "onAllLoaded"> = {},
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
