import type { Material } from "@babylonjs/core/Materials/material";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance, ModelInstanceOptions } from "../../shared/modelAssets.ts";
import {
  ModelCatalog,
  type ModelCatalogOptions,
  type ModelCatalogSpec,
} from "../../shared/modelCatalog.ts";
import {
  ENEMY_ATLAN_TITAN_MODEL,
  ENEMY_HELL_KNIGHT_MODEL,
  ENEMY_IMP_STALKER_MODEL,
  ENEMY_MANCUBUS_MODEL,
  ENEMY_SHIELD_SOLDIER_MODEL,
  ENEMY_VAGARY_BOSS_MODEL,
  PICKUP_AMMO_MODEL,
  PICKUP_ARMOR_MODEL,
  PICKUP_ESSENCE_MODEL,
  PICKUP_GOLD_MODEL,
  PICKUP_HEALTH_MODEL,
  PICKUP_RUBY_MODEL,
  PICKUP_SHELLS_MODEL,
  PICKUP_SIGIL_MODEL,
  PICKUP_WRAITHSTONE_MODEL,
  PROP_BRAZIER_MODEL,
  PROP_GOTHIC_ARCH_MODEL,
  PROP_SENTINEL_SHRINE_MODEL,
  PROP_WAR_BANNER_MODEL,
  SLAYER_DIORAMA_MODEL,
  VM_ACCELERATOR_MODEL,
  VM_ATLAN_GAUNTLET_MODEL,
  VM_BFC_MODEL,
  VM_CHAINSHOT_MODEL,
  VM_COMBAT_SHOTGUN_MODEL,
  VM_IMPALER_MODEL,
  VM_MELEE_FLAIL_MODEL,
  VM_MELEE_GAUNTLET_MODEL,
  VM_SHIELD_SAW_MODEL,
  VM_SHREDDER_MODEL,
  VM_SUPER_SHOTGUN_MODEL,
} from "./assets/models.generated.ts";
import type { HellbreakerModelId } from "./types.ts";

const MAX_SCENE_LIGHTS = 4;
const DISTANT_SKYBOX_LIGHTS = 2;

const PBR_DIRECT_INTENSITY_MIN = 1.48;
const PBR_ENV_INTENSITY_MIN = 0.92;
const PBR_SPECULAR_INTENSITY_MIN = 1.05;

const CATALOG_SPECS: readonly ModelCatalogSpec<HellbreakerModelId>[] = [
  // Critical Tier-1 Title Vista & Wave 1 models first so default load ordering prioritizes Title & Wave 1
  { id: "slayer-diorama", asset: SLAYER_DIORAMA_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "prop-sentinel-shrine",
    asset: PROP_SENTINEL_SHRINE_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "prop-gothic-arch",
    asset: PROP_GOTHIC_ARCH_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "prop-brazier", asset: PROP_BRAZIER_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "prop-war-banner", asset: PROP_WAR_BANNER_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "enemy-atlan-titan",
    asset: ENEMY_ATLAN_TITAN_MODEL,
    maxSimultaneousLights: DISTANT_SKYBOX_LIGHTS,
  },
  { id: "vm-shield-saw", asset: VM_SHIELD_SAW_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "vm-combat-shotgun",
    asset: VM_COMBAT_SHOTGUN_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "vm-melee-gauntlet",
    asset: VM_MELEE_GAUNTLET_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "enemy-imp-stalker",
    asset: ENEMY_IMP_STALKER_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "enemy-shield-soldier",
    asset: ENEMY_SHIELD_SOLDIER_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "pickup-health", asset: PICKUP_HEALTH_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-armor", asset: PICKUP_ARMOR_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-shells", asset: PICKUP_SHELLS_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-gold", asset: PICKUP_GOLD_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  // Tier-2 background streaming models (Wave 2-5 enemies, later firearms/melees, rare pickups)
  {
    id: "vm-super-shotgun",
    asset: VM_SUPER_SHOTGUN_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "vm-accelerator", asset: VM_ACCELERATOR_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-chainshot", asset: VM_CHAINSHOT_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-shredder", asset: VM_SHREDDER_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-impaler", asset: VM_IMPALER_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-bfc", asset: VM_BFC_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-melee-flail", asset: VM_MELEE_FLAIL_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "vm-atlan-gauntlet",
    asset: VM_ATLAN_GAUNTLET_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "enemy-hell-knight",
    asset: ENEMY_HELL_KNIGHT_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "enemy-mancubus", asset: ENEMY_MANCUBUS_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "enemy-vagary-boss",
    asset: ENEMY_VAGARY_BOSS_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "pickup-ammo", asset: PICKUP_AMMO_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-ruby", asset: PICKUP_RUBY_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "pickup-wraithstone",
    asset: PICKUP_WRAITHSTONE_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "pickup-essence", asset: PICKUP_ESSENCE_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-sigil", asset: PICKUP_SIGIL_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
];

interface LightCappedPbrMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  disableLighting?: boolean;
  unlit?: boolean;
  maxSimultaneousLights?: number;
  directIntensity?: number;
  environmentIntensity?: number;
  specularIntensity?: number;
  ambientColor?: Color3;
}

function normalizeMaterialForScene(material: Material, maxLights: number): void {
  const mat = material as LightCappedPbrMaterial;
  const clamped = Math.max(1, Math.min(MAX_SCENE_LIGHTS, Math.floor(maxLights)));

  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }

  const isUnlit = mat.disableLighting === true || mat.unlit === true;
  if (!isUnlit) {
    if (material.isFrozen) {
      material.unfreeze();
    }
    if (typeof mat.maxSimultaneousLights === "number") {
      mat.maxSimultaneousLights = Math.min(mat.maxSimultaneousLights, clamped);
    }

    // Preserve packed PBR albedo/roughness/normal maps while lifting fire-vs-storm specular & shadow fill
    if (material.getClassName() === "PBRMaterial") {
      if (typeof mat.directIntensity === "number") {
        mat.directIntensity = Math.max(mat.directIntensity, PBR_DIRECT_INTENSITY_MIN);
      }
      if (typeof mat.environmentIntensity === "number") {
        mat.environmentIntensity = Math.max(mat.environmentIntensity, PBR_ENV_INTENSITY_MIN);
      }
      if (typeof mat.specularIntensity === "number") {
        mat.specularIntensity = Math.max(mat.specularIntensity, PBR_SPECULAR_INTENSITY_MIN);
      }
      if (mat.ambientColor) {
        const lum = mat.ambientColor.r + mat.ambientColor.g + mat.ambientColor.b;
        if (lum < 0.05) {
          mat.ambientColor.set(0.34, 0.38, 0.44);
        }
      }
    }
  } else if (!material.isFrozen) {
    material.freeze();
  }
}

export const MAX_CONCURRENT_MODEL_LOADS = 6;

/**
 * Critical Tier-1 models visible on the Title Screen vista and during Wave 1
 * Outer Viaduct combat. Loaded first behind the gothic loading overlay so the
 * game reaches a crisp, animated Title Screen & stutter-free Wave 1 quickly,
 * while Wave 2-5 enemies, later firearms/melees, and rare pickups stream
 * silently in the background via Tier 2.
 */
export const TIER1_STARTUP_MODEL_IDS: readonly HellbreakerModelId[] = [
  "slayer-diorama",
  "prop-sentinel-shrine",
  "prop-gothic-arch",
  "prop-brazier",
  "prop-war-banner",
  "enemy-atlan-titan",
  "vm-shield-saw",
  "vm-combat-shotgun",
  "vm-melee-gauntlet",
  "enemy-imp-stalker",
  "enemy-shield-soldier",
  "pickup-health",
  "pickup-armor",
  "pickup-shells",
  "pickup-gold",
];

interface HellbreakerInstanceOptions extends ModelInstanceOptions {
  readonly parent?: TransformNode;
}

/**
 * All 31 compiled `.glb` models with packed PBR material tuning and a light budget of at most 4.
 * Never loads by itself: `HellbreakerSceneController` streams Tier 1 behind the loading screen and
 * Tier 2 during play.
 */
export class HellbreakerModelCatalog extends ModelCatalog<HellbreakerModelId> {
  constructor(scene: Scene, options: Pick<ModelCatalogOptions<HellbreakerModelId>, "loader"> = {}) {
    super(scene, CATALOG_SPECS, {
      ...options,
      autoLoad: false,
      resolveAssetOptions: () => ({ optimizeTexturelessPbr: false }),
      prepareContainer: (container, spec) => {
        for (const material of container.materials) {
          normalizeMaterialForScene(material, spec.maxSimultaneousLights);
        }
        // Template skeletons are invisible, so their clips must not tick every frame
        if (Array.isArray(container.animationGroups)) {
          for (const group of container.animationGroups) {
            group.stop();
          }
        }
        for (const mesh of container.meshes) {
          if (typeof mesh._resyncLightSources === "function") {
            mesh._resyncLightSources();
          }
        }
      },
    });
    if (this.skipsRemoteLoads) {
      // Nothing will ever load here, so a full pass only marks the catalog ready
      this.load();
    }
  }

  override instantiate(
    id: HellbreakerModelId,
    options: HellbreakerInstanceOptions = {},
  ): ModelInstance | null {
    const { parent, maxSimultaneousLights, ...rest } = options;
    const requestedLights =
      maxSimultaneousLights === undefined
        ? undefined
        : Math.max(1, Math.min(MAX_SCENE_LIGHTS, Math.floor(maxSimultaneousLights)));
    const instance = super.instantiate(id, {
      ...rest,
      ...(requestedLights === undefined ? {} : { maxSimultaneousLights: requestedLights }),
    });
    if (!instance) {
      return null;
    }
    if (parent) {
      instance.root.parent = parent;
    }
    // A light override gives this instance its own cloned materials, which need the same tuning
    const lightCap = requestedLights ?? this.getSpec(id)?.maxSimultaneousLights ?? MAX_SCENE_LIGHTS;
    for (const mesh of instance.root.getChildMeshes(false)) {
      if (mesh.material) {
        normalizeMaterialForScene(mesh.material, lightCap);
      }
    }
    return instance;
  }
}
