import type { Material } from "@babylonjs/core/Materials/material";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import {
  ModelCatalog,
  type ModelCatalogOptions,
  type ModelCatalogSpec,
} from "../../shared/modelCatalog.ts";
import {
  ALIEN_OBELISK_MODEL,
  ANKY_MODEL,
  BERRY_BUSH_MODEL,
  BERRY_HANDFUL_MODEL,
  BOLA_ITEM_MODEL,
  CAMPFIRE_MODEL,
  CARNO_MODEL,
  COOKED_MEAT_MODEL,
  CROSSBOW_MODEL,
  DILOPHOSAUR_MODEL,
  DODO_MODEL,
  FIELD_JOURNAL_MODEL,
  ISLAND_BOULDER_MODEL,
  JUNGLE_TREE_MODEL,
  MEGALODON_MODEL,
  METAL_HATCHET_MODEL,
  METAL_PICK_MODEL,
  METAL_PIKE_MODEL,
  MORTAR_PESTLE_MODEL,
  PALM_TREE_MODEL,
  PARASAUR_MODEL,
  PTERANODON_MODEL,
  RAPTOR_MODEL,
  REFINING_FORGE_MODEL,
  SLINGSHOT_MODEL,
  SMITHY_MODEL,
  STEGO_MODEL,
  STONE_HATCHET_MODEL,
  STONE_PICK_MODEL,
  STORAGE_BOX_MODEL,
  SUPPLY_BEACON_MODEL,
  SURVIVOR_HANDS_MODEL,
  SURVIVOR_MODEL,
  THATCH_HUT_MODEL,
  TORCH_ITEM_MODEL,
  TRANQ_BOW_MODEL,
  TREX_MODEL,
  TRIKE_MODEL,
  WOODEN_CLUB_MODEL,
  WOODEN_SPEAR_MODEL,
  WOOD_SHELTER_MODEL,
} from "./assets/models.generated.ts";
import type { PrimalModelId } from "./types.ts";

const CATALOG_SPECS: readonly ModelCatalogSpec<PrimalModelId>[] = [
  // 11 Island dinosaurs (4-light budget: sun, hemi, campfire, torch)
  { id: "dodo", asset: DODO_MODEL, maxSimultaneousLights: 4 },
  { id: "dilophosaur", asset: DILOPHOSAUR_MODEL, maxSimultaneousLights: 4 },
  { id: "parasaur", asset: PARASAUR_MODEL, maxSimultaneousLights: 4 },
  { id: "trike", asset: TRIKE_MODEL, maxSimultaneousLights: 4 },
  { id: "raptor", asset: RAPTOR_MODEL, maxSimultaneousLights: 4 },
  { id: "trex", asset: TREX_MODEL, maxSimultaneousLights: 4 },
  { id: "pteranodon", asset: PTERANODON_MODEL, maxSimultaneousLights: 4 },
  { id: "stego", asset: STEGO_MODEL, maxSimultaneousLights: 4 },
  { id: "anky", asset: ANKY_MODEL, maxSimultaneousLights: 4 },
  { id: "carno", asset: CARNO_MODEL, maxSimultaneousLights: 4 },
  { id: "megalodon", asset: MEGALODON_MODEL, maxSimultaneousLights: 4 },
  // Iconic landmarks, ruins & placed structures/stations (4-light budget, full UV-PBR preserved)
  { id: "alien-obelisk", asset: ALIEN_OBELISK_MODEL, maxSimultaneousLights: 4 },
  { id: "supply-beacon", asset: SUPPLY_BEACON_MODEL, maxSimultaneousLights: 4 },
  { id: "field-journal", asset: FIELD_JOURNAL_MODEL, maxSimultaneousLights: 4 },
  { id: "campfire", asset: CAMPFIRE_MODEL, maxSimultaneousLights: 4 },
  { id: "thatch-hut", asset: THATCH_HUT_MODEL, maxSimultaneousLights: 4 },
  { id: "wood-shelter", asset: WOOD_SHELTER_MODEL, maxSimultaneousLights: 4 },
  { id: "storage-box", asset: STORAGE_BOX_MODEL, maxSimultaneousLights: 4 },
  { id: "mortar-pestle", asset: MORTAR_PESTLE_MODEL, maxSimultaneousLights: 4 },
  { id: "refining-forge", asset: REFINING_FORGE_MODEL, maxSimultaneousLights: 4 },
  { id: "smithy", asset: SMITHY_MODEL, maxSimultaneousLights: 4 },
  // ThinInstance-batched tropical foliage & rocks (4-light budget so boulders/palms/bushes catch warm campfire & torch light)
  { id: "palm-tree", asset: PALM_TREE_MODEL, maxSimultaneousLights: 4 },
  { id: "jungle-tree", asset: JUNGLE_TREE_MODEL, maxSimultaneousLights: 4 },
  { id: "island-boulder", asset: ISLAND_BOULDER_MODEL, maxSimultaneousLights: 4 },
  { id: "berry-bush", asset: BERRY_BUSH_MODEL, maxSimultaneousLights: 4 },
  // 14 held survival tools, weapons & foods shared by 1P and 3P (4-light budget, full UV-PBR preserved)
  { id: "stone-pick", asset: STONE_PICK_MODEL, maxSimultaneousLights: 4 },
  { id: "stone-hatchet", asset: STONE_HATCHET_MODEL, maxSimultaneousLights: 4 },
  { id: "metal-pick", asset: METAL_PICK_MODEL, maxSimultaneousLights: 4 },
  { id: "metal-hatchet", asset: METAL_HATCHET_MODEL, maxSimultaneousLights: 4 },
  { id: "wooden-spear", asset: WOODEN_SPEAR_MODEL, maxSimultaneousLights: 4 },
  { id: "wooden-club", asset: WOODEN_CLUB_MODEL, maxSimultaneousLights: 4 },
  { id: "slingshot", asset: SLINGSHOT_MODEL, maxSimultaneousLights: 4 },
  { id: "tranq-bow", asset: TRANQ_BOW_MODEL, maxSimultaneousLights: 4 },
  { id: "torch-item", asset: TORCH_ITEM_MODEL, maxSimultaneousLights: 4 },
  { id: "bola-item", asset: BOLA_ITEM_MODEL, maxSimultaneousLights: 4 },
  { id: "metal-pike", asset: METAL_PIKE_MODEL, maxSimultaneousLights: 4 },
  { id: "crossbow", asset: CROSSBOW_MODEL, maxSimultaneousLights: 4 },
  { id: "cooked-meat", asset: COOKED_MEAT_MODEL, maxSimultaneousLights: 4 },
  { id: "berry-handful", asset: BERRY_HANDFUL_MODEL, maxSimultaneousLights: 4 },
  // Sculpted 1P survivor hands & 17-bone rigged 3P organic survivor (4-light budget, full UV-PBR preserved)
  { id: "survivor-hands", asset: SURVIVOR_HANDS_MODEL, maxSimultaneousLights: 4 },
  { id: "survivor", asset: SURVIVOR_MODEL, maxSimultaneousLights: 4 },
];

export const PRIMAL_MODEL_IDS: readonly PrimalModelId[] = CATALOG_SPECS.map((spec) => spec.id);

/**
 * Critical Tier-1 models visible on the Title Screen and South Beach spawn.
 * Loaded first behind the loading overlay so the game becomes playable quickly,
 * while distant-biome dinos, non-starter tools, unbuilt structures, and the 3P
 * survivor stream silently in the background via Tier 2.
 */
export const TIER1_STARTUP_MODEL_IDS: readonly PrimalModelId[] = [
  "alien-obelisk",
  "palm-tree",
  "jungle-tree",
  "island-boulder",
  "berry-bush",
  "supply-beacon",
  "field-journal",
  "dodo",
  "parasaur",
  "dilophosaur",
  "survivor-hands",
  "stone-pick",
];

const METALLIC_LANDMARK_IDS: ReadonlySet<PrimalModelId> = new Set([
  "alien-obelisk",
  "supply-beacon",
  "refining-forge",
  "smithy",
  "metal-pick",
  "metal-hatchet",
  "metal-pike",
  "crossbow",
]);

const THATCH_MAX_ALBEDO_CHANNEL = 0.72;
const THATCH_TEXTURED_MAX_ALBEDO_CHANNEL = 0.84;
const PBR_ORGANIC_ENV_INTENSITY = 1.12;
const PBR_METALLIC_ENV_INTENSITY = 1.22;
const PURE_EMISSIVE_NAME_PATTERN = /flame|plasma|core|holo|crystal/i;
const PURE_EMISSIVE_INTENSITY_THRESHOLD = 1.5;

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  disableLighting?: boolean;
  unlit?: boolean;
  emissiveIntensity?: number;
  maxSimultaneousLights?: number;
  metallic?: number | null;
  roughness?: number | null;
  albedoColor?: Color3;
  diffuseColor?: Color3;
  specularColor?: Color3;
  specularPower?: number;
  ambientColor?: Color3;
  emissiveColor?: Color3;
  environmentIntensity?: number;
  albedoTexture?: unknown;
  bumpTexture?: unknown;
  metallicTexture?: unknown;
  emissiveTexture?: unknown;
  ambientTexture?: unknown;
  opacityTexture?: unknown;
}

function hasPbrSurfaceTextures(mat: PbrLikeMaterial): boolean {
  return Boolean(mat.albedoTexture || mat.bumpTexture || mat.metallicTexture || mat.ambientTexture);
}

function hasEmissiveEnabled(mat: PbrLikeMaterial): boolean {
  const em = mat.emissiveColor;
  const hasBrightColor = Boolean(em && Math.max(em.r, em.g, em.b) > 0.01);
  if (mat.emissiveTexture) {
    return !em || hasBrightColor;
  }
  return hasBrightColor;
}

function isPureEmissivePbr(mat: PbrLikeMaterial): boolean {
  if (!("unlit" in mat) || !hasEmissiveEnabled(mat)) {
    return false;
  }
  if (
    typeof mat.emissiveIntensity === "number" &&
    mat.emissiveIntensity >= PURE_EMISSIVE_INTENSITY_THRESHOLD
  ) {
    return true;
  }
  return PURE_EMISSIVE_NAME_PATTERN.test(mat.name);
}

function isPureEmissive(mat: PbrLikeMaterial): boolean {
  if (mat.disableLighting === true || mat.unlit === true) {
    return true;
  }
  if (isPureEmissivePbr(mat)) {
    return true;
  }
  // Lit PBR surfaces carrying albedo/normal/ORM maps with emissive circuit accents remain lit
  if (hasPbrSurfaceTextures(mat)) {
    return false;
  }
  const em = mat.emissiveColor;
  return Boolean(em && Math.max(em.r, em.g, em.b) > 0.35);
}

function clampColorMaxChannel(color: Color3, maxAllowed: number): void {
  const maxCh = Math.max(color.r, color.g, color.b);
  if (maxCh > maxAllowed && maxCh > 0) {
    const scale = maxAllowed / maxCh;
    color.set(color.r * scale, color.g * scale, color.b * scale);
  }
}

function normalizeMaterialForScene(material: Material, id: PrimalModelId): void {
  const mat = material as PbrLikeMaterial;
  const pureEmissivePbr = isPureEmissivePbr(mat);
  const emissiveOnly = pureEmissivePbr || isPureEmissive(mat);
  const hasOrmTexture = Boolean(mat.metallicTexture);
  const hasAlbedoTexture = Boolean(mat.albedoTexture);

  // Pure flame/plasma/core/holo PBR emissives skip 4-light directional/point shader work
  // and stay frozen while preserving their authored emissive texture + intensity glow.
  if (pureEmissivePbr) {
    if (material.isFrozen) {
      material.unfreeze();
    }
    mat.unlit = true;
    material.freeze();
    return;
  }

  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }

  // Keep lit 4-light model materials (including thatch-hut, campfire, foliage, dinos) unfrozen
  // so dynamic campfire/torch point lights always compile and bind cleanly at night.
  if (!emissiveOnly) {
    if (material.isFrozen) {
      material.unfreeze();
    }
    if (typeof mat.maxSimultaneousLights === "number" && mat.maxSimultaneousLights < 4) {
      mat.maxSimultaneousLights = 4;
    }
    if (typeof mat.environmentIntensity === "number") {
      mat.environmentIntensity = METALLIC_LANDMARK_IDS.has(id)
        ? PBR_METALLIC_ENV_INTENSITY
        : PBR_ORGANIC_ENV_INTENSITY;
    }
  }

  // Keep thatch-hut warm straw albedo normalized so night campfire light never clips yellow
  if (id === "thatch-hut" && !emissiveOnly) {
    const maxThatchCh = hasAlbedoTexture
      ? THATCH_TEXTURED_MAX_ALBEDO_CHANNEL
      : THATCH_MAX_ALBEDO_CHANNEL;
    if (mat.albedoColor) {
      clampColorMaxChannel(mat.albedoColor, maxThatchCh);
    }
    if (mat.diffuseColor) {
      clampColorMaxChannel(mat.diffuseColor, THATCH_MAX_ALBEDO_CHANNEL);
    }
    if (!hasOrmTexture && typeof mat.roughness === "number" && mat.roughness < 0.82) {
      mat.roughness = 0.82;
    }
    if (mat.specularColor) {
      mat.specularColor.set(0.05, 0.05, 0.05);
    }
  }

  // Keep untextured island boulders matte so sunlit coastal limestone facets never blow out neon-yellow
  if (id === "island-boulder" && !emissiveOnly) {
    if (!hasOrmTexture && typeof mat.roughness === "number" && mat.roughness < 0.88) {
      mat.roughness = 0.88;
    }
    if (mat.specularColor) {
      mat.specularColor.set(0.04, 0.04, 0.04);
    }
    if (typeof mat.specularPower === "number") {
      mat.specularPower = 12;
    }
  }

  // Lift textureless dark gunmetal/iron fallback response on metallic landmarks, metal stations & tools;
  // when UV-PBR ORM/albedo textures are embedded, preserve authored metallic/roughness & albedo maps intact.
  if (METALLIC_LANDMARK_IDS.has(id) && !emissiveOnly) {
    if (!hasOrmTexture) {
      if (typeof mat.metallic === "number" && mat.metallic > 0.36) {
        mat.metallic = 0.36;
      }
      if (typeof mat.roughness === "number" && mat.roughness < 0.36) {
        mat.roughness = 0.36;
      }
    }
    if (!hasAlbedoTexture && mat.albedoColor) {
      const maxCh = Math.max(mat.albedoColor.r, mat.albedoColor.g, mat.albedoColor.b);
      if (maxCh < 0.32) {
        mat.albedoColor.set(
          Math.max(mat.albedoColor.r, 0.115),
          Math.max(mat.albedoColor.g, 0.15),
          Math.max(mat.albedoColor.b, 0.195),
        );
      }
    }
    if (mat.diffuseColor) {
      const maxCh = Math.max(mat.diffuseColor.r, mat.diffuseColor.g, mat.diffuseColor.b);
      if (maxCh < 0.55) {
        mat.diffuseColor.set(
          Math.max(mat.diffuseColor.r, 0.34),
          Math.max(mat.diffuseColor.g, 0.41),
          Math.max(mat.diffuseColor.b, 0.48),
        );
      }
    }
    if (mat.ambientColor) {
      mat.ambientColor.set(
        Math.max(mat.ambientColor.r, 0.14),
        Math.max(mat.ambientColor.g, 0.18),
        Math.max(mat.ambientColor.b, 0.22),
      );
    }
  }

  if (
    (("disableLighting" in mat && mat.disableLighting === true) ||
      ("unlit" in mat && mat.unlit === true)) &&
    !material.isFrozen
  ) {
    material.freeze();
  }
}

/** The 41 compiled `.glb` models, lit for the island's four-light budget. */
export class PrimalModelCatalog extends ModelCatalog<PrimalModelId> {
  constructor(
    scene: Scene,
    options: Pick<ModelCatalogOptions<PrimalModelId>, "loader" | "autoLoad" | "onAllLoaded"> = {},
  ) {
    super(scene, CATALOG_SPECS, {
      ...options,
      resolveAssetOptions: () => ({ optimizeTexturelessPbr: false }),
      prepareContainer: (container, { id }) => {
        for (const material of container.materials) {
          normalizeMaterialForScene(material, id);
        }
        for (const mesh of container.meshes) {
          if (typeof mesh._resyncLightSources === "function") {
            mesh._resyncLightSources();
          }
        }
      },
    });
  }
}
