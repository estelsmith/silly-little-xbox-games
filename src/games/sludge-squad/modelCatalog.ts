import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { runConcurrentQueue, type ConcurrentQueueHandle } from "../../shared/babylonLoading.ts";
import {
  createManagedModelAsset,
  type CompiledModelAsset,
  type ManagedModelAsset,
  type ModelContainerLoader,
  type ModelInstance,
  type ModelInstanceOptions,
} from "../../shared/modelAssets.ts";
import {
  ASSAULT_RIFLE_MODEL,
  BARRACKS_TERMINAL_MODEL,
  CLASS_LOCKER_MODEL,
  CLIFF_BOULDER_MODEL,
  COMMANDO_ASTRID_MODEL,
  COMMANDO_CATO_MODEL,
  COMMANDO_RUBY_MODEL,
  COMMANDO_WALTER_MODEL,
  DEAD_PINE_MODEL,
  EXPLOSIVE_BARREL_MODEL,
  EXTRACTION_CHOPPER_MODEL,
  FALLEN_LOG_MODEL,
  FLAMETHROWER_MODEL,
  FORT_AUTO_TURRET_MODEL,
  FORT_BARBED_WIRE_MODEL,
  FORT_FLOODLIGHT_MODEL,
  FORT_SHOCK_COIL_MODEL,
  FRAG_GRENADE_MODEL,
  HELIPAD_FLARE_MODEL,
  HOLO_SHOTGUN_MODEL,
  HUB_BARRACKS_MODEL,
  JERRY_CAN_MODEL,
  JERSEY_BARRIER_MODEL,
  LANDMARK_CHURCH_MODEL,
  MAVERICK_HMG_TURRET_MODEL,
  MAVERICK_TRUCK_MODEL,
  MIL_CRATE_CLUSTER_MODEL,
  MOSSY_BOULDER_MODEL,
  MOTEL_WING_MODEL,
  NPC_LEON_MODEL,
  OPERATOR_DRONE_MODEL,
  RANGE_TARGET_MODEL,
  SANDBAG_BUNKER_MODEL,
  SLOB_BOSS_MODEL,
  SLUDGE_NEST_CRATER_MODEL,
  SLUDGE_NEST_MODEL,
  SLUDGE_TENDRIL_ARCH_MODEL,
  SQUAD_RIFLE_MODEL,
  SQUAD_SHOTGUN_MODEL,
  SQUAD_SMG_MODEL,
  SUPPLY_CRATE_MODEL,
  TACTICAL_HANDS_MODEL,
  TENDRIL_ARCH_MODEL,
  THROWABLE_BAIT_MODEL,
  THROWABLE_MOLOTOV_MODEL,
  VEHICLE_AMBULANCE_MODEL,
  VEHICLE_CAB_INTERIOR_MODEL,
  VEHICLE_THUNDER_MODEL,
  VM_FIRE_AXE_MODEL,
  VM_KATANA_MODEL,
  VM_SIDEARM_MODEL,
  VM_SMG_MODEL,
  VM_SNIPER_MODEL,
  VM_THUMPER_MODEL,
  WINCH_PYLON_MODEL,
  WONDERBOY_BAT_MODEL,
  WRECKED_CAR_MODEL,
  ZOMBIE_GOON_MODEL,
  ZOMBIE_NUKER_MODEL,
  ZOMBIE_ROAMER_MODEL,
  ZOMBIE_SKUNK_MODEL,
  ZOMBIE_SNARE_MODEL,
  ZOMBIE_SPITTER_MODEL,
  ZOMBIE_SPRINTER_MODEL,
  ZOMBIE_STALKER_MODEL,
} from "./assets/models.generated.ts";
import type { ToxicModelId } from "./types.ts";

export type CatalogModelId =
  | ToxicModelId
  | "frag-grenade"
  | "motel-wing"
  | "cliff-boulder"
  | "sludge-tendril-arch"
  | "hub-barracks"
  | "mil-crate-cluster";

interface CatalogEntrySpec {
  readonly id: CatalogModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // Hero vehicle, FPS viewmodels, drone, boss, and Sludge Nests (4-light budget)
  { id: "maverick-truck", asset: MAVERICK_TRUCK_MODEL, maxSimultaneousLights: 4 },
  { id: "vehicle-thunder", asset: VEHICLE_THUNDER_MODEL, maxSimultaneousLights: 4 },
  { id: "vehicle-ambulance", asset: VEHICLE_AMBULANCE_MODEL, maxSimultaneousLights: 4 },
  { id: "assault-rifle", asset: ASSAULT_RIFLE_MODEL, maxSimultaneousLights: 4 },
  { id: "holo-shotgun", asset: HOLO_SHOTGUN_MODEL, maxSimultaneousLights: 4 },
  { id: "flamethrower", asset: FLAMETHROWER_MODEL, maxSimultaneousLights: 4 },
  { id: "wonderboy-bat", asset: WONDERBOY_BAT_MODEL, maxSimultaneousLights: 4 },
  { id: "vm-smg", asset: VM_SMG_MODEL, maxSimultaneousLights: 4 },
  { id: "vm-sniper", asset: VM_SNIPER_MODEL, maxSimultaneousLights: 4 },
  { id: "vm-sidearm", asset: VM_SIDEARM_MODEL, maxSimultaneousLights: 4 },
  { id: "vm-katana", asset: VM_KATANA_MODEL, maxSimultaneousLights: 4 },
  { id: "vm-fire-axe", asset: VM_FIRE_AXE_MODEL, maxSimultaneousLights: 4 },
  { id: "tactical-hands", asset: TACTICAL_HANDS_MODEL, maxSimultaneousLights: 4 },
  { id: "operator-drone", asset: OPERATOR_DRONE_MODEL, maxSimultaneousLights: 4 },
  { id: "slob-boss", asset: SLOB_BOSS_MODEL, maxSimultaneousLights: 4 },
  { id: "sludge-nest", asset: SLUDGE_NEST_MODEL, maxSimultaneousLights: 4 },
  // Skinned zombie horde: every kind has its own mesh, texture and Death / Death_B clips
  // Common horde zombies capped to 3 simultaneous lights (hemi + directional moon + 1 dynamic point light) for Xbox Series S perf
  { id: "zombie-roamer", asset: ZOMBIE_ROAMER_MODEL, maxSimultaneousLights: 3 },
  { id: "zombie-sprinter", asset: ZOMBIE_SPRINTER_MODEL, maxSimultaneousLights: 3 },
  { id: "zombie-nuker", asset: ZOMBIE_NUKER_MODEL, maxSimultaneousLights: 4 },
  { id: "zombie-spitter", asset: ZOMBIE_SPITTER_MODEL, maxSimultaneousLights: 3 },
  { id: "zombie-goon", asset: ZOMBIE_GOON_MODEL, maxSimultaneousLights: 4 },
  { id: "zombie-skunk", asset: ZOMBIE_SKUNK_MODEL, maxSimultaneousLights: 4 },
  { id: "zombie-snare", asset: ZOMBIE_SNARE_MODEL, maxSimultaneousLights: 3 },
  { id: "zombie-stalker", asset: ZOMBIE_STALKER_MODEL, maxSimultaneousLights: 3 },
  // Skinned commando squadmates (each with a WeaponSocket_R joint) & Outpost Hub scientist NPC (4-light PBR)
  { id: "commando-walter", asset: COMMANDO_WALTER_MODEL, maxSimultaneousLights: 4 },
  { id: "commando-ruby", asset: COMMANDO_RUBY_MODEL, maxSimultaneousLights: 4 },
  { id: "commando-cato", asset: COMMANDO_CATO_MODEL, maxSimultaneousLights: 4 },
  { id: "commando-astrid", asset: COMMANDO_ASTRID_MODEL, maxSimultaneousLights: 4 },
  { id: "npc-leon", asset: NPC_LEON_MODEL, maxSimultaneousLights: 4 },
  { id: "winch-pylon", asset: WINCH_PYLON_MODEL, maxSimultaneousLights: 2 },
  { id: "dead-pine", asset: DEAD_PINE_MODEL, maxSimultaneousLights: 2 },
  { id: "explosive-barrel", asset: EXPLOSIVE_BARREL_MODEL, maxSimultaneousLights: 2 },
  { id: "supply-crate", asset: SUPPLY_CRATE_MODEL, maxSimultaneousLights: 2 },
  { id: "tendril-arch", asset: TENDRIL_ARCH_MODEL, maxSimultaneousLights: 2 },
  // PS3 Outpost Hub & Sludge Valley set-dressing props
  { id: "wrecked-car", asset: WRECKED_CAR_MODEL, maxSimultaneousLights: 2 },
  { id: "sandbag-bunker", asset: SANDBAG_BUNKER_MODEL, maxSimultaneousLights: 2 },
  { id: "barracks-terminal", asset: BARRACKS_TERMINAL_MODEL, maxSimultaneousLights: 4 },
  { id: "range-target", asset: RANGE_TARGET_MODEL, maxSimultaneousLights: 2 },
  // Thrown / viewmodel ordnance prop (full 4-light PBR for crisp metallic highlights)
  { id: "frag-grenade", asset: FRAG_GRENADE_MODEL, maxSimultaneousLights: 4 },
  // Hero mounted weapon, rescue gunship, and Outpost Class Locker (4-light PBR)
  { id: "maverick-hmg-turret", asset: MAVERICK_HMG_TURRET_MODEL, maxSimultaneousLights: 4 },
  { id: "extraction-chopper", asset: EXTRACTION_CHOPPER_MODEL, maxSimultaneousLights: 4 },
  { id: "class-locker", asset: CLASS_LOCKER_MODEL, maxSimultaneousLights: 4 },
  // Helipad fortifications, flares, Jersey barriers, nest craters & valley scatter (lean 2-light StandardMaterial)
  { id: "helipad-flare", asset: HELIPAD_FLARE_MODEL, maxSimultaneousLights: 2 },
  { id: "fort-shock-coil", asset: FORT_SHOCK_COIL_MODEL, maxSimultaneousLights: 2 },
  { id: "fort-auto-turret", asset: FORT_AUTO_TURRET_MODEL, maxSimultaneousLights: 2 },
  { id: "fort-barbed-wire", asset: FORT_BARBED_WIRE_MODEL, maxSimultaneousLights: 2 },
  { id: "fort-floodlight", asset: FORT_FLOODLIGHT_MODEL, maxSimultaneousLights: 2 },
  { id: "jersey-barrier", asset: JERSEY_BARRIER_MODEL, maxSimultaneousLights: 2 },
  { id: "sludge-nest-crater", asset: SLUDGE_NEST_CRATER_MODEL, maxSimultaneousLights: 2 },
  { id: "mossy-boulder", asset: MOSSY_BOULDER_MODEL, maxSimultaneousLights: 2 },
  { id: "fallen-log", asset: FALLEN_LOG_MODEL, maxSimultaneousLights: 2 },
  // Monumental OP 02 Gothic Church hero landmark + Hunyuan3D organic world architecture/cliffs/arches (full 4-light PBR + IBL)
  { id: "landmark-church", asset: LANDMARK_CHURCH_MODEL, maxSimultaneousLights: 4 },
  { id: "motel-wing", asset: MOTEL_WING_MODEL, maxSimultaneousLights: 4 },
  { id: "cliff-boulder", asset: CLIFF_BOULDER_MODEL, maxSimultaneousLights: 4 },
  { id: "sludge-tendril-arch", asset: SLUDGE_TENDRIL_ARCH_MODEL, maxSimultaneousLights: 4 },
  { id: "hub-barracks", asset: HUB_BARRACKS_MODEL, maxSimultaneousLights: 4 },
  { id: "mil-crate-cluster", asset: MIL_CRATE_CLUSTER_MODEL, maxSimultaneousLights: 4 },
  // hardware
  { id: "vm-thumper", asset: VM_THUMPER_MODEL, maxSimultaneousLights: 4 },
  { id: "squad-rifle", asset: SQUAD_RIFLE_MODEL, maxSimultaneousLights: 3 },
  { id: "squad-shotgun", asset: SQUAD_SHOTGUN_MODEL, maxSimultaneousLights: 3 },
  { id: "squad-smg", asset: SQUAD_SMG_MODEL, maxSimultaneousLights: 3 },
  { id: "vehicle-cab-interior", asset: VEHICLE_CAB_INTERIOR_MODEL, maxSimultaneousLights: 4 },
  { id: "throwable-molotov", asset: THROWABLE_MOLOTOV_MODEL, maxSimultaneousLights: 4 },
  { id: "throwable-bait", asset: THROWABLE_BAIT_MODEL, maxSimultaneousLights: 4 },
  { id: "jerry-can", asset: JERRY_CAN_MODEL, maxSimultaneousLights: 2 },
];

/**
 * Ground speed (m/s) at which the planted foot of each `Walk` clip stays still, at scale 1 and
 * `speedRatio` 1. Play the clip at `groundSpeed / (stride * scale)` and the feet do not skate.
 * Measured from the skinned soles in the compiled GLBs; modelCatalog.test.ts re-measures them.
 */
export const MODEL_WALK_STRIDE_MPS: Readonly<Partial<Record<CatalogModelId, number>>> = {
  "zombie-roamer": 2.92,
  "zombie-sprinter": 5.6,
  "zombie-nuker": 3.57,
  "zombie-spitter": 3.4,
  "zombie-goon": 2.89,
  "zombie-skunk": 3.73,
  "zombie-snare": 3.76,
  "zombie-stalker": 3.06,
  "slob-boss": 4.23,
  "commando-walter": 5.09,
  "commando-ruby": 4.86,
  "commando-cato": 5.2,
  "commando-astrid": 4.81,
};

export const TOXIC_MODEL_IDS: readonly CatalogModelId[] = CATALOG_SPECS.map((spec) => spec.id);

/**
 * Tier-1 Outpost Hub & immediate player core models loaded behind the startup overlay.
 * Remaining operation/boss/vehicle/horde models stream in Tier-2 post-reveal.
 */
export const TIER1_HUB_MODEL_IDS: readonly CatalogModelId[] = [
  "hub-barracks",
  "barracks-terminal",
  "class-locker",
  "npc-leon",
  "range-target",
  "sandbag-bunker",
  "supply-crate",
  "mil-crate-cluster",
  "jersey-barrier",
  "explosive-barrel",
  "wrecked-car",
  "dead-pine",
  "mossy-boulder",
  "fallen-log",
  "cliff-boulder",
  "winch-pylon",
  "maverick-truck",
  "maverick-hmg-turret",
  "tactical-hands",
  "assault-rifle",
  "holo-shotgun",
  "wonderboy-bat",
  "frag-grenade",
  "commando-walter",
  "commando-ruby",
  "commando-cato",
  "commando-astrid",
];

/**
 * All 28 organic/hero/horde/commando/weapon/hands/world models that MUST retain their native
 * `PBRMaterial` and KTX2 textures.
 */
export const NATIVE_PBR_ORGANIC_IDS: ReadonlySet<CatalogModelId> = new Set<CatalogModelId>([
  "maverick-truck",
  "vehicle-thunder",
  "vehicle-ambulance",
  "landmark-church",
  "motel-wing",
  "cliff-boulder",
  "sludge-tendril-arch",
  "hub-barracks",
  "mil-crate-cluster",
  "zombie-roamer",
  "zombie-goon",
  "zombie-skunk",
  "zombie-nuker",
  "zombie-sprinter",
  "zombie-stalker",
  "zombie-spitter",
  "zombie-snare",
  "slob-boss",
  "commando-walter",
  "commando-ruby",
  "commando-cato",
  "commando-astrid",
  "npc-leon",
  "vm-smg",
  "assault-rifle",
  "holo-shotgun",
  "tactical-hands",
  "sandbag-bunker",
]);

const ORGANIC_MATTE_PBR_IDS: ReadonlySet<CatalogModelId> = new Set<CatalogModelId>([
  "motel-wing",
  "cliff-boulder",
  "hub-barracks",
  "mil-crate-cluster",
  "sandbag-bunker",
  "tactical-hands",
  "zombie-roamer",
  "zombie-goon",
  "zombie-skunk",
  "zombie-nuker",
  "zombie-sprinter",
  "zombie-stalker",
  "zombie-spitter",
  "zombie-snare",
  "slob-boss",
  "commando-walter",
  "commando-ruby",
  "commando-cato",
  "commando-astrid",
  "npc-leon",
]);

export const HORDE_AND_PROP_IDS: ReadonlySet<CatalogModelId> = new Set<CatalogModelId>([
  "dead-pine",
  "winch-pylon",
  "explosive-barrel",
  "supply-crate",
  "wrecked-car",
  "tendril-arch",
  "range-target",
  "helipad-flare",
  "fort-shock-coil",
  "fort-auto-turret",
  "fort-barbed-wire",
  "fort-floodlight",
  "jersey-barrier",
  "sludge-nest-crater",
  "mossy-boulder",
  "fallen-log",
  "jerry-can",
]);

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  disableLighting?: boolean;
  maxSimultaneousLights?: number;
  albedoColor?: Color3;
  albedoTexture?: BaseTexture | null;
  emissiveColor?: Color3;
  emissiveTexture?: BaseTexture | null;
  emissiveIntensity?: number;
  metallic?: number | null;
  roughness?: number | null;
  metallicTexture?: BaseTexture | null;
  ambientTexture?: BaseTexture | null;
  bumpTexture?: BaseTexture | null;
  invertNormalMapX?: boolean;
  invertNormalMapY?: boolean;
  disableBumpMap?: boolean;
  environmentIntensity?: number;
  useRadianceOcclusion?: boolean;
  useHorizonOcclusion?: boolean;
  enableSpecularAntiAliasing?: boolean;
  twoSidedLighting?: boolean;
  unlit?: boolean;
  alphaCutOff?: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value >= 1 ? 1 : value;
}

function linearChannelToSrgb(value: number, maxOut = 1): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value <= 0.0031308) {
    return Math.min(maxOut, 12.92 * value);
  }
  return Math.min(maxOut, 1.055 * Math.pow(value, 1 / 2.4) - 0.055);
}

function linearColorToSrgb(color: Color3, maxOut = 1): Color3 {
  return new Color3(
    linearChannelToSrgb(color.r, maxOut),
    linearChannelToSrgb(color.g, maxOut),
    linearChannelToSrgb(color.b, maxOut),
  );
}

function convertHordeOrPropPbrToStandard(
  pbr: PbrLikeMaterial,
  maxLights: number,
  scene: Scene,
): StandardMaterial {
  const std = new StandardMaterial(`${pbr.name || "horde-prop"}_lite`, scene);

  const albedoTex = pbr.albedoTexture ?? null;
  const albedoLinear = pbr.albedoColor ?? Color3.White();
  const albedoSrgb = linearColorToSrgb(albedoLinear, 1);
  const metallic = clamp01(pbr.metallic ?? 0);
  const roughness = clamp01(pbr.roughness ?? 0.55);

  if (albedoTex) {
    albedoTex.anisotropicFilteringLevel = 4;
    std.diffuseTexture = albedoTex;
    std.diffuseColor = albedoSrgb;
    if (albedoTex.hasAlpha && pbr.transparencyMode !== null && pbr.transparencyMode >= 1) {
      std.useAlphaFromDiffuseTexture = true;
      if (typeof pbr.alphaCutOff === "number" && Number.isFinite(pbr.alphaCutOff)) {
        std.alphaCutOff = pbr.alphaCutOff;
      }
    }
  } else {
    const diffuseScale = 1 - metallic * 0.32;
    std.diffuseColor = new Color3(
      clamp01(albedoSrgb.r * diffuseScale),
      clamp01(albedoSrgb.g * diffuseScale),
      clamp01(albedoSrgb.b * diffuseScale),
    );
  }

  // Calibrated dielectric roughness tiers: matte cloth/skin/stone never look rubbery/plastic,
  // satin metal/leather/damp rock catch subtle highlights, wet obsidian tar & arterial gore gleam crisply
  let specR: number;
  let specG: number;
  let specB: number;
  let specPower: number;
  if (roughness <= 0.28) {
    specR = 0.42;
    specG = 0.5;
    specB = 0.56;
    specPower = 64;
  } else if (roughness <= 0.72) {
    specR = 0.14;
    specG = 0.16;
    specB = 0.18;
    specPower = 24;
  } else {
    specR = 0.04;
    specG = 0.045;
    specB = 0.05;
    specPower = 10;
  }
  if (metallic > 0.2) {
    const metalBoost = metallic * 0.16;
    specR = Math.min(0.65, specR + metalBoost);
    specG = Math.min(0.68, specG + metalBoost);
    specB = Math.min(0.74, specB + metalBoost);
  }
  std.specularColor = new Color3(specR, specG, specB);
  std.specularPower = specPower;
  std.ambientColor = new Color3(0.28, 0.3, 0.32);

  const emissiveTex = pbr.emissiveTexture ?? null;
  const emissiveRaw = pbr.emissiveColor ?? Color3.Black();
  const emissiveIntensity =
    typeof pbr.emissiveIntensity === "number" && Number.isFinite(pbr.emissiveIntensity)
      ? Math.max(0, pbr.emissiveIntensity)
      : 1;

  if (emissiveTex) {
    emissiveTex.anisotropicFilteringLevel = 1;
    // Babylon adds emissiveColor + emissiveTexture; keep emissiveColor Black to prevent whiteout
    std.emissiveTexture = emissiveTex;
    std.emissiveColor = Color3.Black();
  } else {
    const emissiveScaled = new Color3(
      emissiveRaw.r * emissiveIntensity,
      emissiveRaw.g * emissiveIntensity,
      emissiveRaw.b * emissiveIntensity,
    );
    std.emissiveColor = linearColorToSrgb(emissiveScaled, 2.0);
  }

  const hasEmissive =
    emissiveTex !== null ||
    std.emissiveColor.r > 0.001 ||
    std.emissiveColor.g > 0.001 ||
    std.emissiveColor.b > 0.001;
  const maxAlbedo = Math.max(albedoLinear.r, albedoLinear.g, albedoLinear.b);
  const isUnlit = Boolean(pbr.unlit);
  const pureEmissive = !albedoTex && hasEmissive && maxAlbedo < 0.05;
  const brightEmissiveBeacon = !albedoTex && hasEmissive && emissiveIntensity >= 1.5;
  if (isUnlit || pureEmissive || brightEmissiveBeacon) {
    std.disableLighting = true;
    if (isUnlit && !hasEmissive && !albedoTex) {
      std.emissiveColor = albedoSrgb.clone();
    }
  } else if (!hasEmissive) {
    // Grounded ambient bounce fill prevents sandbags, crates, and barriers from crushing to pitch black in sunset/twilight
    const albedoLum = albedoTex
      ? 1
      : 0.45 + 0.55 * Math.max(albedoSrgb.r, albedoSrgb.g, albedoSrgb.b);
    const fillScale = 0.78 + 0.22 * albedoLum;
    std.emissiveColor = new Color3(0.055 * fillScale, 0.058 * fillScale, 0.062 * fillScale);
  }

  // Preserve tangent-space normal maps on lit converted horde/prop StandardMaterials (unlit drops bumpTexture)
  const bumpTex = pbr.bumpTexture ?? null;
  if (!std.disableLighting && bumpTex) {
    bumpTex.anisotropicFilteringLevel = 4;
    std.bumpTexture = bumpTex;
    std.bumpTexture.level = 0.85;
    std.useParallax = false;
    if (typeof pbr.invertNormalMapX === "boolean") {
      std.invertNormalMapX = pbr.invertNormalMapX;
    }
    if (typeof pbr.invertNormalMapY === "boolean") {
      std.invertNormalMapY = pbr.invertNormalMapY;
    }
  }

  std.alpha = clamp01(pbr.alpha);
  if (pbr.transparencyMode !== null) {
    std.transparencyMode = pbr.transparencyMode;
  }
  std.needDepthPrePass = pbr.needDepthPrePass;
  std.backFaceCulling = pbr.backFaceCulling && !pbr.twoSidedLighting;
  std.twoSidedLighting = !std.backFaceCulling;
  std.sideOrientation = pbr.sideOrientation;
  std.maxSimultaneousLights = std.disableLighting ? 0 : Math.min(2, maxLights);
  std.freeze();
  return std;
}

function collectReferencedTextures(mat: Material | null | undefined, out: Set<BaseTexture>): void {
  if (!mat) {
    return;
  }
  if (typeof mat.getActiveTextures === "function") {
    for (const tex of mat.getActiveTextures()) {
      out.add(tex);
    }
  }
  if (mat instanceof StandardMaterial) {
    if (mat.diffuseTexture) out.add(mat.diffuseTexture);
    if (mat.emissiveTexture) out.add(mat.emissiveTexture);
    if (mat.opacityTexture) out.add(mat.opacityTexture);
    if (mat.ambientTexture) out.add(mat.ambientTexture);
    if (mat.bumpTexture) out.add(mat.bumpTexture);
    if (mat.specularTexture) out.add(mat.specularTexture);
    if (mat.reflectionTexture) out.add(mat.reflectionTexture);
    if (mat.refractionTexture) out.add(mat.refractionTexture);
    if (mat.lightmapTexture) out.add(mat.lightmapTexture);
  }
}

function applyPbrTextureAnisotropy(mat: PbrLikeMaterial): void {
  if (mat.albedoTexture) {
    mat.albedoTexture.anisotropicFilteringLevel = 4;
  }
  if (mat.bumpTexture) {
    mat.bumpTexture.anisotropicFilteringLevel = 4;
  }
  if (mat.metallicTexture) {
    mat.metallicTexture.anisotropicFilteringLevel = 4;
  }
  if (mat.ambientTexture) {
    mat.ambientTexture.anisotropicFilteringLevel = 4;
  }
  if (typeof mat.getActiveTextures === "function") {
    for (const tex of mat.getActiveTextures()) {
      if (tex !== mat.emissiveTexture && tex.anisotropicFilteringLevel < 4) {
        tex.anisotropicFilteringLevel = 4;
      }
    }
  }
}

function normalizeMaterialForScene(
  material: Material,
  maxLights: number,
  isOrganicMatte = false,
): void {
  const mat = material as PbrLikeMaterial;
  const wasFrozen = material.isFrozen;
  if (wasFrozen) {
    material.unfreeze();
  }
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }
  if ("enableSpecularAntiAliasing" in mat) {
    mat.enableSpecularAntiAliasing = true;
  }
  if (typeof mat.maxSimultaneousLights === "number" && mat.maxSimultaneousLights > maxLights) {
    mat.maxSimultaneousLights = maxLights;
  }
  applyPbrTextureAnisotropy(mat);
  // Prevent glossy plastic specular on matte organic skin/cloth when roughness is scalar (not texture-driven)
  if (isOrganicMatte && !mat.metallicTexture && (mat.metallic ?? 0) <= 0.2) {
    if (typeof mat.roughness === "number") {
      if (mat.roughness < 0.45) {
        mat.roughness = 0.45;
      }
    } else if ("roughness" in mat) {
      mat.roughness = 0.65;
    }
  }
  material.freeze();
}

export interface ToxicModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
  readonly autoLoad?: boolean;
}

export interface ProgressiveModelLoadOptions {
  readonly ids?: readonly CatalogModelId[];
  readonly concurrency?: number;
  readonly batchSize?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly onModelLoaded?: (loaded: number, total: number, id: CatalogModelId) => void;
}

export interface BackgroundModelStreamOptions {
  readonly concurrency?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly onModelLoaded?: (loaded: number, total: number, id: CatalogModelId) => void;
}

export class ToxicModelCatalog {
  private readonly scene: Scene;
  private readonly assets = new Map<CatalogModelId, ManagedModelAsset>();
  private readonly optimizedContainers = new WeakSet<AssetContainer>();
  private readonly specById = new Map<CatalogModelId, CatalogEntrySpec>();
  private readonly convertedMaterials: StandardMaterial[] = [];
  private readonly loadedIds = new Set<CatalogModelId>();
  private readonly attemptedIds = new Set<CatalogModelId>();
  private readonly activeQueues = new Set<ConcurrentQueueHandle<CatalogModelId>>();
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly skipNetworkLoad: boolean;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: ToxicModelCatalogOptions = {}) {
    this.scene = scene;
    this.onAllLoaded = options.onAllLoaded;

    for (const spec of CATALOG_SPECS) {
      this.specById.set(spec.id, spec);
      this.assets.set(
        spec.id,
        createManagedModelAsset(spec.asset, scene, {
          maxSimultaneousLights: spec.maxSimultaneousLights,
          freezeMaterials: true,
          ...(options.loader ? { loader: options.loader } : {}),
        }),
      );
    }

    // In headless NullEngine tests without a mock loader, stay synchronous with procedural fallbacks
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    this.skipNetworkLoad = isHeadless && !options.loader;
    if (this.skipNetworkLoad) {
      if (options.autoLoad !== false) {
        this.ready = true;
      }
      return;
    }

    if (this.scene.isDisposed) {
      return;
    }

    if (options.autoLoad !== false) {
      void this.loadAll();
    }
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

  isLoaded(id: CatalogModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  areIdsLoaded(ids: readonly CatalogModelId[]): boolean {
    if (this.skipNetworkLoad) {
      return true;
    }
    return ids.every((id) => this.loadedIds.has(id));
  }

  getRemainingModelIds(exclude?: ReadonlySet<CatalogModelId>): CatalogModelId[] {
    return TOXIC_MODEL_IDS.filter((id) => !this.loadedIds.has(id) && !exclude?.has(id));
  }

  getAssetSpec(id: CatalogModelId): CompiledModelAsset | undefined {
    return this.specById.get(id)?.asset;
  }

  private isAborted(): boolean {
    return this.disposed || this.scene.isDisposed;
  }

  private checkAllLoadedAndNotify(): void {
    if (this.ready || this.isAborted()) {
      return;
    }
    if (this.attemptedIds.size >= this.assets.size) {
      this.ready = true;
      this.onAllLoaded?.();
    }
  }

  instantiate(id: CatalogModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
    if (this.isAborted()) {
      return null;
    }
    const managed = this.assets.get(id);
    if (!managed || !managed.isLoaded()) {
      return null;
    }
    const inst = managed.instantiate(options);
    if (inst) {
      const hasSkeletalRig = inst.skeletons.length > 0;
      for (const mesh of inst.root.getChildMeshes(false)) {
        mesh.isPickable = false;
        if (hasSkeletalRig || mesh.skeleton) {
          mesh.computeBonesUsingShaders = true;
          mesh.doNotSyncBoundingInfo = true;
        }
      }
    }
    return inst;
  }

  startBackgroundStream(
    ids?: readonly CatalogModelId[],
    options: BackgroundModelStreamOptions = {},
  ): ConcurrentQueueHandle<CatalogModelId> {
    if (this.isAborted()) {
      return {
        promise: Promise.resolve(false),
        prioritize(): boolean {
          return false;
        },
        cancel(): void {
          // Already aborted
        },
        isDone(): boolean {
          return true;
        },
      };
    }

    if (this.skipNetworkLoad) {
      if (!this.ready && (!ids || ids.length >= this.assets.size || ids.length === 0)) {
        this.ready = true;
        this.onAllLoaded?.();
      }
      return {
        promise: Promise.resolve(true),
        prioritize(): boolean {
          return false;
        },
        cancel(): void {
          // No-op in headless skip mode
        },
        isDone(): boolean {
          return true;
        },
      };
    }

    const targetIds = ids ? Array.from(new Set(ids)) : this.getRemainingModelIds();
    const pendingIds = targetIds.filter((id) => !this.loadedIds.has(id));
    if (pendingIds.length === 0) {
      this.checkAllLoadedAndNotify();
      return {
        promise: Promise.resolve(!this.isAborted()),
        prioritize(): boolean {
          return false;
        },
        cancel(): void {
          // Already complete
        },
        isDone(): boolean {
          return true;
        },
      };
    }

    const total = this.assets.size;
    let loadedCount = this.loadedIds.size;
    const rawHandle = runConcurrentQueue(pendingIds, (id) => this.loadSingleModel(id), {
      concurrency: options.concurrency ?? 4,
      alreadyLoaded: loadedCount,
      totalCount: total,
      isInactive: () => this.isAborted(),
      ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
      onItemLoaded: (_queueLoaded, queueTotal, id, ok) => {
        if (ok && !this.isAborted()) {
          loadedCount += 1;
          options.onModelLoaded?.(loadedCount, queueTotal, id);
        }
      },
    });
    this.activeQueues.add(rawHandle);

    const wrappedPromise = rawHandle.promise.then((completed) => {
      this.activeQueues.delete(rawHandle);
      if (completed && !this.isAborted()) {
        this.checkAllLoadedAndNotify();
      }
      return completed;
    });

    return {
      promise: wrappedPromise,
      prioritize(id: CatalogModelId): boolean {
        return rawHandle.prioritize(id);
      },
      cancel: (): void => {
        this.activeQueues.delete(rawHandle);
        rawHandle.cancel();
      },
      isDone(): boolean {
        return rawHandle.isDone();
      },
    };
  }

  async loadProgressive(options: ProgressiveModelLoadOptions = {}): Promise<boolean> {
    if (this.isAborted()) {
      return false;
    }

    if (this.skipNetworkLoad) {
      await options.yieldFrame?.();
      if (this.isAborted()) {
        return false;
      }
      if (!options.ids || options.ids.length >= this.assets.size) {
        this.ready = true;
        this.onAllLoaded?.();
      }
      return true;
    }

    const targetIds = options.ids ? Array.from(new Set(options.ids)) : TOXIC_MODEL_IDS;
    const total = targetIds.length;
    let completed = 0;
    const pendingIds: CatalogModelId[] = [];
    for (const id of targetIds) {
      if (this.loadedIds.has(id)) {
        completed += 1;
      } else {
        pendingIds.push(id);
      }
    }

    // Preserve explicit inter-batch frame yield cadence when callers specify legacy `batchSize` + `yieldFrame`
    if (
      options.batchSize !== undefined &&
      options.concurrency === undefined &&
      options.yieldFrame !== undefined
    ) {
      const batchSize = Number.isFinite(options.batchSize)
        ? Math.max(1, Math.floor(options.batchSize))
        : 3;

      for (let i = 0; i < pendingIds.length; i += batchSize) {
        if (this.isAborted()) {
          return false;
        }
        const batch = pendingIds.slice(i, i + batchSize);
        const batchHandle = runConcurrentQueue(batch, (id) => this.loadSingleModel(id), {
          concurrency: batchSize,
          alreadyLoaded: completed,
          totalCount: total,
          isInactive: () => this.isAborted(),
          onItemLoaded: (_queueLoaded, queueTotal, id, ok) => {
            if (ok && !this.isAborted()) {
              completed += 1;
              options.onModelLoaded?.(completed, queueTotal, id);
            }
          },
        });
        this.activeQueues.add(batchHandle);
        let batchOk: boolean;
        try {
          batchOk = await batchHandle.promise;
        } finally {
          this.activeQueues.delete(batchHandle);
        }
        if (!batchOk || this.isAborted()) {
          return false;
        }

        if (i + batchSize < pendingIds.length) {
          await options.yieldFrame();
          if (this.isAborted()) {
            return false;
          }
        }
      }

      if (this.isAborted()) {
        return false;
      }
      this.checkAllLoadedAndNotify();
      return true;
    }

    const concurrency = options.concurrency ?? options.batchSize ?? 6;
    const queueHandle = runConcurrentQueue(pendingIds, (id) => this.loadSingleModel(id), {
      concurrency,
      alreadyLoaded: completed,
      totalCount: total,
      isInactive: () => this.isAborted(),
      ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
      onItemLoaded: (_queueLoaded, queueTotal, id, ok) => {
        if (ok && !this.isAborted()) {
          completed += 1;
          options.onModelLoaded?.(completed, queueTotal, id);
        }
      },
    });
    this.activeQueues.add(queueHandle);
    let queueOk: boolean;
    try {
      queueOk = await queueHandle.promise;
    } finally {
      this.activeQueues.delete(queueHandle);
    }

    if (!queueOk || this.isAborted()) {
      return false;
    }

    this.checkAllLoadedAndNotify();
    return true;
  }

  private optimizeContainerMaterials(
    id: CatalogModelId,
    container: AssetContainer,
    maxLights: number,
  ): void {
    const isHordeOrProp = HORDE_AND_PROP_IDS.has(id) && !NATIVE_PBR_ORGANIC_IDS.has(id);
    if (!isHordeOrProp) {
      const isOrganicMatte = ORGANIC_MATTE_PBR_IDS.has(id);
      for (const mat of container.materials) {
        normalizeMaterialForScene(mat, maxLights, isOrganicMatte);
      }
      return;
    }

    const replacementMap = new Map<Material, StandardMaterial>();
    const oldPbrToDispose: PbrLikeMaterial[] = [];
    const candidateOrphanTextures = new Set<BaseTexture>();

    for (let i = 0; i < container.materials.length; i += 1) {
      const mat = container.materials[i];
      if (!mat) {
        continue;
      }
      if (mat.getClassName() === "PBRMaterial") {
        const pbr = mat as PbrLikeMaterial;
        collectReferencedTextures(mat, candidateOrphanTextures);
        const std = convertHordeOrPropPbrToStandard(pbr, maxLights, this.scene);
        // Detach transferred textures before disposing the source PBRMaterial
        pbr.albedoTexture = null;
        pbr.emissiveTexture = null;
        pbr.bumpTexture = null;
        replacementMap.set(mat, std);
        oldPbrToDispose.push(pbr);
        this.convertedMaterials.push(std);
        container.materials[i] = std;
      } else {
        normalizeMaterialForScene(mat, maxLights);
      }
    }

    if (replacementMap.size === 0) {
      return;
    }

    for (const mesh of container.meshes) {
      const current = mesh.material;
      if (current) {
        const replacement = replacementMap.get(current);
        if (replacement) {
          mesh.material = replacement;
        }
      }
    }

    if (Array.isArray(container.multiMaterials)) {
      for (const multiMat of container.multiMaterials) {
        for (let i = 0; i < multiMat.subMaterials.length; i += 1) {
          const sub = multiMat.subMaterials[i];
          if (sub) {
            const replacement = replacementMap.get(sub);
            if (replacement) {
              multiMat.subMaterials[i] = replacement;
            }
          }
        }
      }
    }

    for (const oldPbr of oldPbrToDispose) {
      oldPbr.dispose(false, false);
    }

    // Reclaim orphaned PBR textures (normal/bump, metallicRoughness, occlusion) no longer
    // referenced by any surviving material so decoded RGBA+mipmap VRAM is freed immediately.
    const liveTextures = new Set<BaseTexture>();
    for (const mat of container.materials) {
      collectReferencedTextures(mat, liveTextures);
    }
    if (Array.isArray(container.multiMaterials)) {
      for (const multiMat of container.multiMaterials) {
        for (const sub of multiMat.subMaterials) {
          collectReferencedTextures(sub, liveTextures);
        }
      }
    }
    for (const mesh of container.meshes) {
      collectReferencedTextures(mesh.material, liveTextures);
    }

    const disposedTextures = new Set<BaseTexture>();
    if (Array.isArray(container.textures)) {
      const retainedTextures: BaseTexture[] = [];
      for (const tex of container.textures) {
        if (liveTextures.has(tex)) {
          retainedTextures.push(tex);
        } else if (!disposedTextures.has(tex)) {
          disposedTextures.add(tex);
          tex.dispose();
        }
      }
      container.textures.length = 0;
      for (const tex of retainedTextures) {
        container.textures.push(tex);
      }
    }

    for (const tex of candidateOrphanTextures) {
      if (!liveTextures.has(tex) && !disposedTextures.has(tex)) {
        disposedTextures.add(tex);
        tex.dispose();
      }
    }
  }

  private async loadSingleModel(id: CatalogModelId): Promise<boolean> {
    const managed = this.assets.get(id);
    if (!managed) {
      return false;
    }
    const ok = await managed.ensureLoaded();
    if (this.isAborted()) {
      return false;
    }
    this.attemptedIds.add(id);
    if (!ok) {
      return false;
    }
    const container = managed.getContainer();
    const maxLights = this.specById.get(id)?.maxSimultaneousLights ?? 2;
    if (container && !this.optimizedContainers.has(container)) {
      this.optimizedContainers.add(container);
      this.optimizeContainerMaterials(id, container, maxLights);
      if (Array.isArray(container.animationGroups)) {
        for (const animGroup of container.animationGroups) {
          animGroup.stop();
        }
      }
      for (const mesh of container.meshes) {
        mesh.isPickable = false;
      }
    }
    this.loadedIds.add(id);
    return true;
  }

  private async loadAll(): Promise<void> {
    await Promise.all(TOXIC_MODEL_IDS.map((id) => this.loadSingleModel(id)));

    if (this.isAborted()) {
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
    for (const queue of this.activeQueues) {
      queue.cancel();
    }
    this.activeQueues.clear();
    for (const managed of this.assets.values()) {
      managed.dispose();
    }
    this.assets.clear();
    for (const mat of this.convertedMaterials) {
      if (!this.scene.isDisposed) {
        mat.dispose(false, false);
      }
    }
    this.convertedMaterials.length = 0;
    this.loadedIds.clear();
    this.attemptedIds.clear();
  }
}
